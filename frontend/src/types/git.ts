export type GitStatusKind =
  | "modified"
  | "added"
  | "deleted"
  | "renamed"
  | "copied"
  | "typechanged"
  | "untracked"
  | "conflicted";

export interface GitStatusFile {
  readonly path: string;
  readonly oldPath?: string;
  readonly status: GitStatusKind;
  readonly staged: boolean;
  readonly unstaged: boolean;
  readonly indexStatus?: string;
  readonly worktreeStatus?: string;
}

export interface GitRepository {
  readonly available: boolean;
  readonly branch?: string;
  readonly head?: string;
  readonly upstream?: string;
  readonly detached?: boolean;
  readonly shallow?: boolean;
  readonly ahead?: number;
  readonly behind?: number;
  readonly dirty?: boolean;
  readonly subdirectory?: string;
  readonly updatedAt?: string;
}

export interface GitStatusResponse {
  readonly repository: GitRepository;
  readonly files: readonly GitStatusFile[];
  readonly total: number;
  readonly truncated?: boolean;
}

export interface GitDiffPart {
  readonly text: string;
  readonly bytes: number;
  readonly truncated: boolean;
}

export interface GitDiffResponse {
  readonly available: boolean;
  readonly path: string;
  readonly staged: GitDiffPart;
  readonly unstaged: GitDiffPart;
}

export interface GitCommit {
  readonly hash: string;
  readonly shortHash: string;
  readonly subject: string;
  readonly author: string;
  readonly date: string;
}

export interface GitCommitsResponse {
  readonly available: boolean;
  readonly limit: number;
  readonly commits: readonly GitCommit[];
}
