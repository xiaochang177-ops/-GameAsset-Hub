// Port：GithubGateway（architecture.md §3 collector 依赖）。实现见 adapters/github。

import type { RepoSummary, TreeEntry } from '../types.ts';

export interface SearchPage {
  items: RepoSummary[];
  totalCount: number;
  incompleteResults: boolean;
}

export interface ReadmeFile {
  path: string;       // 实际命中路径（README.md / readme_zh.md ...）
  content: string;    // UTF-8 文本
}

export interface GithubGateway {
  /** GET /search/repositories —— 分页由调用方按页驱动（per_page≤100，搜索限流独立） */
  searchRepositories(q: string, opts?: { page?: number; perPage?: number }): Promise<SearchPage>;
  /** README 策略近似：GET /search/code?q={kw} in:file filename:README.md → 去重 full_name（需 token；未认证降级） */
  searchReadmeMentions(kw: string, opts?: { page?: number; perPage?: number }): Promise<string[]>;
  getRepository(fullName: string): Promise<RepoSummary | null>;
  getReadme(fullName: string): Promise<ReadmeFile | null>;
  /** path 省略时探测根目录常见 LICENSE 文件名 */
  getLicenseFile(fullName: string, path?: string): Promise<ReadmeFile | null>;
  /** git trees recursive=1；truncated 时返回部分并置 truncated=true */
  getTreeRecursive(fullName: string, branch: string): Promise<{ entries: TreeEntry[]; truncated: boolean } | null>;
}
