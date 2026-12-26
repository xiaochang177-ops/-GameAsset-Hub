/* API 客户端：默认走契约 mock（后端未就绪）；联调阶段设 VITE_API_BASE 或 localStorage gh-api-mode='live' 切真实 /api/v1。 */

import { mockHandle } from './mock';
import type {
  Asset, CollectTask, CollectionSummary, DownloadJob, EventRow, ExportResult, Paged,
  PackDetail, PackSummary, ProjectDetail, ProjectSummary, RepoCandidate, ReviewItem,
  SearchFacets, SettingsPayload, StatsPayload, TaskProgress,
} from './types';

const MODE_KEY = 'gh-api-mode';

export function apiMode(): 'mock' | 'live' {
  if (import.meta.env.VITE_API_BASE) return 'live';
  try { return localStorage.getItem(MODE_KEY) === 'live' ? 'live' : 'mock'; } catch { return 'mock'; }
}

export function setApiMode(mode: 'mock' | 'live'): void {
  try { localStorage.setItem(MODE_KEY, mode); } catch { /* ignore */ }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  if (apiMode() === 'live') {
    const res = await fetch(`/api/v1${path}`, {
      method,
      headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) {
      let message = `HTTP ${res.status}`;
      try { const j = (await res.json()) as { error?: { message?: string } }; if (j.error?.message) message = j.error.message; } catch { /* ignore */ }
      throw new Error(message);
    }
    return (res.status === 204 ? null : await res.json()) as T;
  }
  return mockHandle({ method, path: `/api/v1${path}`, body }) as Promise<T>;
}

const qs = (params: Record<string, string | number | boolean | null | undefined>) => {
  const u = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== null && v !== undefined && v !== '') u.set(k, String(v));
  const s = u.toString();
  return s ? `?${s}` : '';
};

export const api = {
  // discover
  repos: (q: string, cursor?: string | null) =>
    request<Paged<RepoCandidate>>('GET', `/github/repos${qs({ q, cursor })}`),
  // tasks
  listTasks: () => request<CollectTask[]>('GET', '/tasks'),
  getTask: (id: number) => request<CollectTask>('GET', `/tasks/${id}`),
  createTask: (params: CollectTask['params']) => request<CollectTask>('POST', '/tasks', params),
  cancelTask: (id: number) => request<CollectTask | null>('POST', `/tasks/${id}/cancel`),
  retryTask: (id: number, stage?: string) => request<CollectTask | null>('POST', `/tasks/${id}/retry`, stage ? { stage } : {}),
  // assets
  listAssets: (f: { type?: string; tag?: string; license?: string; repo?: string; sort?: string; star?: boolean; cursor?: string | null } = {}) =>
    request<Paged<Asset>>('GET', `/assets${qs(f)}`),
  getAsset: (id: number) => request<Asset>('GET', `/assets/${id}`),
  patchAsset: (id: number, b: { tags?: string[]; starred?: boolean }) => request<Asset>('PATCH', `/assets/${id}`, b),
  deleteAsset: (id: number) => request<{ ok: boolean }>('DELETE', `/assets/${id}`),
  search: (q: string, facets = 'type,license') =>
    request<{ items: Asset[]; nextCursor: string | null; total?: number; facets: SearchFacets }>('GET', `/search${qs({ q, facets })}`),
  // licenses
  reviewQueue: () => request<ReviewItem[]>('GET', '/licenses/review-queue'),
  setAttribution: (licId: number, b: { note?: string; spdx?: string | null }) =>
    request<unknown>('POST', `/licenses/${licId}/attribution`, b),
  // downloads（契约缺口：architecture §5 暂无该组端点，mock 先行，联调确认）
  listDownloads: () => request<DownloadJob[]>('GET', '/downloads'),
  downloadAction: (id: number, act: 'pause' | 'resume' | 'cancel') => request<DownloadJob | null>('POST', `/downloads/${id}/${act}`),
  // packs
  listPacks: () => request<PackSummary[]>('GET', '/packs'),
  getPack: (id: number) => request<PackDetail>('GET', `/packs/${id}`),
  createPack: (b: { name: string; description?: string; assetIds: number[] }) => request<PackDetail>('POST', '/packs', b),
  deletePack: (id: number) => request<{ ok: boolean }>('DELETE', `/packs/${id}`),
  setPackItems: (id: number, assetIds: number[]) => request<PackDetail>('PUT', `/packs/${id}/items`, { assetIds }),
  // projects
  listProjects: () => request<ProjectSummary[]>('GET', '/projects'),
  getProject: (id: number) => request<ProjectDetail>('GET', `/projects/${id}`),
  createProject: (b: { name: string; description?: string; engine?: string }) => request<ProjectDetail>('POST', '/projects', b),
  deleteProject: (id: number) => request<{ ok: boolean }>('DELETE', `/projects/${id}`),
  setProjectItems: (id: number, assetIds: number[], mode: 'add' | 'remove' = 'add') =>
    request<ProjectDetail>('PUT', `/projects/${id}/items`, { assetIds, mode }),
  projectLicenseSummary: (id: number) => request<{ by: number; undoc: number } | null>('GET', `/projects/${id}/license-summary`),
  // collections
  listCollections: () => request<CollectionSummary[]>('GET', '/collections'),
  createCollection: (name: string) => request<CollectionSummary>('POST', '/collections', { name }),
  setCollectionItems: (id: number, assetIds: number[]) => request<CollectionSummary>('PUT', `/collections/${id}/items`, { assetIds }),
  // export / settings / stats / events / system
  exportAssets: (b: { assetIds: number[]; format: 'csv' | 'json'; copyFiles?: boolean; targetDir?: string }) =>
    request<ExportResult>('POST', '/export', b),
  getSettings: () => request<SettingsPayload>('GET', '/settings'),
  putSettings: (b: Partial<SettingsPayload>) => request<SettingsPayload>('PUT', '/settings', b),
  stats: () => request<StatsPayload>('GET', '/stats'),
  events: (kind?: string, cursor?: string | null) => request<Paged<EventRow>>('GET', `/events${qs({ kind, cursor })}`),
  health: () => request<{ ok: boolean; mode?: string }>('GET', '/health'),
  backup: () => request<{ ok: boolean; file: string }>('POST', '/system/backup'),
};

export type { TaskProgress };
