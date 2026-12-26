// GithubGateway 的 HTTP 实现（adapters/github）。API 规则（github-api skill §1–§5）：
// Accept + X-GitHub-Api-Version 头、Bearer token 可选、ETag 条件请求（304 不计限流）、
// Link next 分页由调用方驱动、403/429 Retry-After 退避经 RateGate、搜索资源独立计频。

import type { GithubGateway, ReadmeFile, SearchPage } from '../../src/core/ports/github-gateway.js';
import type { RepoSummary, TreeEntry } from '../../src/core/types.js';
import type { RateGate, RateResource } from '../../src/modules/collector/rate-limiter.js';
import { computeBackoff } from '../../src/modules/collector/rate-limiter.js';

export interface HttpGithubGatewayOptions {
  token?: string | null;
  baseUrl?: string;               // 默认 https://api.github.com
  fetchImpl?: typeof globalThis.fetch;
  gate?: RateGate;                // 提供时：并发闸+配额等待+Retry-After 退避
  maxRetries?: number;            // 403/429 重试上限，默认 5
}

interface RawResponse {
  status: number;
  headers: Record<string, string | undefined>;
  json: unknown;
  retryAfterSec?: number;
}

function mapRepo(r: Record<string, unknown>): RepoSummary {
  const lic = r.license as Record<string, unknown> | null | undefined;
  return {
    fullName: String(r.full_name),
    description: (r.description as string | null) ?? null,
    stars: Number(r.stargazers_count ?? 0),
    forks: Number(r.forks_count ?? 0),
    topics: Array.isArray(r.topics) ? (r.topics as string[]) : [],
    language: (r.language as string | null) ?? null,
    pushedAt: String(r.pushed_at ?? ''),
    updatedAt: String(r.updated_at ?? ''),
    htmlUrl: String(r.html_url),
    sizeKb: Number(r.size ?? 0),
    licenseSpdx: (lic?.spdx_id as string | undefined) ?? null,
    isFork: Boolean(r.fork),
    defaultBranch: String(r.default_branch ?? 'HEAD'),
    archived: Boolean(r.archived),
  };
}

export class HttpGithubGateway implements GithubGateway {
  private readonly base: string;
  private readonly fetchImpl: typeof globalThis.fetch;
  private readonly etags = new Map<string, string>();
  private readonly opts: HttpGithubGatewayOptions;

  constructor(opts: HttpGithubGatewayOptions = {}) {
    this.opts = opts;
    this.base = opts.baseUrl ?? 'https://api.github.com';
    this.fetchImpl = opts.fetchImpl ?? globalThis.fetch;
  }

  /** code search 需认证；未认证时 README 策略降级（R5 登记由调用方负责） */
  get supportsCodeSearch(): boolean { return Boolean(this.opts.token); }

  private async raw(pathWithQuery: string, resource: RateResource): Promise<RawResponse> {
    const doFetch = async (): Promise<RawResponse> => {
      const headers: Record<string, string> = {
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'gameasset-hub-collector/0.1',
      };
      if (this.opts.token) headers.Authorization = `Bearer ${this.opts.token}`;
      const cached = this.etags.get(pathWithQuery);
      if (cached) headers['If-None-Match'] = cached;
      const res = await this.fetchImpl(`${this.base}${pathWithQuery}`, { headers });
      const rh: Record<string, string | undefined> = {};
      res.headers.forEach((v, k) => { rh[k] = v; });
      if (res.status === 304) {
        return { status: 200, headers: rh, json: JSON.parse(this.cachedBody(pathWithQuery) ?? '{}') };
      }
      const text = await res.text();
      let json: unknown = null;
      try { json = text ? JSON.parse(text) : null; } catch { json = null; }
      const etag = rh.etag;
      if (etag && res.ok) { this.etags.set(pathWithQuery, etag); this.bodies?.set(pathWithQuery, text); }
      const ra = rh['retry-after'];
      return {
        status: res.status, headers: rh, json,
        ...(ra !== undefined && !Number.isNaN(Number(ra)) ? { retryAfterSec: Number(ra) } : {}),
      };
    };
    if (!this.opts.gate) return doFetch();
    let attempt = 0;
    for (;;) {
      attempt++;
      const res = await this.opts.gate.run(resource, doFetch);
      this.opts.gate.noteHeaders(resource, res.headers);
      if ((res.status === 403 || res.status === 429) && attempt < (this.opts.maxRetries ?? 5)) {
        if (res.retryAfterSec !== undefined) this.opts.gate.noteRetryAfter(res.retryAfterSec);
        await this.opts.gate.pause(computeBackoff(attempt)); // 二次限流：指数退避+抖动，不并发轰炸
        continue;
      }
      return res;
    }
  }

  // 304 缓存体（条件请求命中时复用上次正文）
  private bodies = new Map<string, string>();
  private cachedBody(key: string): string | undefined { return this.bodies.get(key); }

  private qs(params: Record<string, string | number | undefined>): string {
    const sp = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v !== undefined) sp.set(k, String(v));
    const s = sp.toString();
    return s ? `?${s}` : '';
  }

  async searchRepositories(q: string, opts: { page?: number; perPage?: number } = {}): Promise<SearchPage> {
    const path = `/search/repositories${this.qs({ q, page: opts.page ?? 1, per_page: Math.min(opts.perPage ?? 30, 100) })}`;
    const res = await this.raw(path, 'search');
    if (res.status >= 400) throw new Error(`search failed ${res.status}: ${JSON.stringify(res.json).slice(0, 200)}`);
    const j = res.json as { items?: Array<Record<string, unknown>>; total_count?: number; incomplete_results?: boolean };
    return {
      items: (j.items ?? []).map(mapRepo),
      totalCount: Number(j.total_count ?? 0),
      incompleteResults: Boolean(j.incomplete_results),
    };
  }

  async searchReadmeMentions(kw: string, opts: { page?: number; perPage?: number } = {}): Promise<string[]> {
    if (!this.supportsCodeSearch) return []; // 降级：调用方登记 collect.degraded
    const path = `/search/code${this.qs({ q: `${kw} in:file filename:README.md`, page: opts.page ?? 1, per_page: Math.min(opts.perPage ?? 30, 100) })}`;
    const res = await this.raw(path, 'search');
    if (res.status >= 400) throw new Error(`code search failed ${res.status}`);
    const j = res.json as { items?: Array<{ repository?: { full_name?: string } }> };
    const names = new Set<string>();
    for (const it of j.items ?? []) {
      const fn = it.repository?.full_name;
      if (fn) names.add(fn);
    }
    return [...names];
  }

  async getRepository(fullName: string): Promise<RepoSummary | null> {
    const res = await this.raw(`/repos/${fullName}`, 'core');
    if (res.status === 404) return null;
    if (res.status >= 400) throw new Error(`getRepo failed ${res.status}`);
    return mapRepo(res.json as Record<string, unknown>);
  }

  async getReadme(fullName: string): Promise<ReadmeFile | null> {
    const res = await this.raw(`/repos/${fullName}/readme`, 'core');
    if (res.status === 404) return null;
    if (res.status >= 400) throw new Error(`readme failed ${res.status}`);
    const j = res.json as { path?: string; content?: string; encoding?: string };
    if (!j.content) return null;
    const content = j.encoding === 'base64'
      ? Buffer.from(j.content.replace(/\n/g, ''), 'base64').toString('utf8')
      : j.content;
    return { path: j.path ?? 'README.md', content };
  }

  async getLicenseFile(fullName: string, path?: string): Promise<ReadmeFile | null> {
    if (path) {
      const res = await this.raw(`/repos/${fullName}/contents/${encodeURI(path)}`, 'core');
      if (res.status === 404) return null;
      if (res.status >= 400) throw new Error(`license file failed ${res.status}`);
      const j = res.json as { path?: string; content?: string; encoding?: string };
      const content = j.encoding === 'base64'
        ? Buffer.from((j.content ?? '').replace(/\n/g, ''), 'base64').toString('utf8')
        : (j.content ?? '');
      return { path: j.path ?? path, content };
    }
    // 根许可单端点：GET /repos/{o}/{r}/license（含 base64 正文）
    const res = await this.raw(`/repos/${fullName}/license`, 'core');
    if (res.status === 404) return null;
    if (res.status >= 400) throw new Error(`license failed ${res.status}`);
    const j = res.json as { path?: string; content?: string; encoding?: string };
    const content = j.encoding === 'base64'
      ? Buffer.from((j.content ?? '').replace(/\n/g, ''), 'base64').toString('utf8')
      : (j.content ?? '');
    return { path: j.path ?? 'LICENSE', content };
  }

  async getTreeRecursive(fullName: string, branch: string): Promise<{ entries: TreeEntry[]; truncated: boolean } | null> {
    const res = await this.raw(`/repos/${fullName}/git/trees/${encodeURIComponent(branch)}?recursive=1`, 'core');
    if (res.status === 404 || res.status === 409) return null; // 空仓/无该分支
    if (res.status >= 400) throw new Error(`tree failed ${res.status}`);
    const j = res.json as { tree?: TreeEntry[]; truncated?: boolean };
    return { entries: j.tree ?? [], truncated: Boolean(j.truncated) };
  }
}
