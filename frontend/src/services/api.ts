import type {
  BatchContentResponse,
  ContentResponse,
  ContentSearchResponse,
  DependencyGraph,
  FileDependenciesResponse,
  FileSymbolsResponse,
  GitCommitsResponse,
  GitDiffResponse,
  GitStatusResponse,
  IndexStatus,
  OpenProjectResponse,
  PickResult,
  ProjectExclusionsResponse,
  ProjectsResponse,
  SearchResponse,
  TreePage,
} from "../types";

export interface HealthResponse {
  readonly status: string;
  readonly version: string;
  readonly commit?: string;
  readonly buildDate?: string;
  readonly capabilities?: readonly string[];
}

export class ApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

const DEFAULT_TIMEOUT_MS = 6_000;

async function requestJson<T>(
  path: string,
  init?: RequestInit,
  timeoutMs = DEFAULT_TIMEOUT_MS,
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      ...init,
      headers: {
        "Content-Type": "application/json",
        ...(init?.headers ?? {}),
      },
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "TimeoutError") {
      throw new ApiError("Le serveur local ne répond pas.", 0);
    }
    throw new ApiError("Le serveur local est indisponible.", 0);
  }
  if (!response.ok) {
    let message = "Requête refusée (" + response.status + ").";
    try {
      const body = (await response.json()) as { error?: string };
      if (body.error) message = body.error;
    } catch {
      // Keep the status-based message.
    }
    throw new ApiError(message, response.status);
  }
  return (await response.json()) as T;
}

export function fetchHealth(): Promise<HealthResponse> {
  return requestJson<HealthResponse>("/api/health", undefined, 3_500);
}

export function fetchPreferences(): Promise<Record<string, unknown>> {
  return requestJson<Record<string, unknown>>("/api/preferences", undefined, 3_500);
}

export function savePreferences(values: Record<string, unknown>): Promise<unknown> {
  return requestJson<unknown>("/api/preferences", {
    method: "PUT",
    body: JSON.stringify(values),
  });
}

export function fetchProjects(): Promise<ProjectsResponse> {
  return requestJson<ProjectsResponse>("/api/v1/projects");
}

export function pickProjectFolder(): Promise<PickResult> {
  return requestJson<PickResult>(
    "/api/v1/projects/pick",
    { method: "POST", body: "{}" },
    300_000,
  );
}

export function openProject(token?: string, projectId?: string): Promise<OpenProjectResponse> {
  return requestJson<OpenProjectResponse>(
    "/api/v1/projects/open",
    {
      method: "POST",
      body: JSON.stringify(token ? { token } : { projectId }),
    },
    300_000,
  );
}

export async function revealFile(fileId: string): Promise<void> {
  let response: Response;
  try {
    response = await fetch(
      "/api/v1/files/" + encodeURIComponent(fileId) + "/reveal",
      { method: "POST", signal: AbortSignal.timeout(10_000) },
    );
  } catch {
    throw new ApiError("Le système de fichiers ne répond pas.", 0);
  }
  if (response.ok) return;
  let message = "Impossible d'ouvrir le dossier (" + response.status + ").";
  try {
    const body = (await response.json()) as { error?: string };
    if (body.error) message = body.error;
  } catch {
    // Keep the status-based message.
  }
  throw new ApiError(message, response.status);
}

export function fetchGitStatus(): Promise<GitStatusResponse> {
  return requestJson<GitStatusResponse>("/api/v1/git/status", undefined, 20_000);
}

export function fetchGitDiff(path: string): Promise<GitDiffResponse> {
  return requestJson<GitDiffResponse>(
    "/api/v1/git/file?path=" + encodeURIComponent(path),
    undefined,
    25_000,
  );
}

export function fetchGitCommits(limit = 20): Promise<GitCommitsResponse> {
  return requestJson<GitCommitsResponse>(
    "/api/v1/git/commits?limit=" + encodeURIComponent(String(limit)),
    undefined,
    20_000,
  );
}

export function fetchTreePage(offset: number, limit = 2_000): Promise<TreePage> {
  return requestJson<TreePage>(
    "/api/v1/tree?offset=" + encodeURIComponent(String(offset)) + "&limit=" + encodeURIComponent(String(limit)),
    undefined,
    30_000,
  );
}

export function fetchBatchContent(
  ids: readonly string[],
  maxLines = 40,
): Promise<BatchContentResponse> {
  return requestJson<BatchContentResponse>(
    "/api/v1/files/content",
    {
      method: "POST",
      body: JSON.stringify({ ids, maxLines }),
    },
    12_000,
  );
}

export function fetchFileContent(
  fileId: string,
  offset = 0,
  limit?: number,
): Promise<ContentResponse> {
  const query = new URLSearchParams({ offset: String(offset) });
  if (limit && limit > 0) query.set("limit", String(limit));
  return requestJson<ContentResponse>(
    "/api/v1/files/" + encodeURIComponent(fileId) + "/content?" + query.toString(),
    undefined,
    20_000,
  );
}

export function searchProject(
  query: string,
  extension: string,
  limit = 40,
): Promise<SearchResponse> {
  const params = new URLSearchParams({ q: query, limit: String(limit) });
  if (extension) params.set("ext", extension);
  return requestJson<SearchResponse>("/api/v1/search?" + params.toString(), undefined, 5_000);
}

export function searchContent(
  query: string,
  extension: string,
  options: { readonly regex?: boolean; readonly limit?: number } = {},
): Promise<ContentSearchResponse> {
  const params = new URLSearchParams({
    q: query,
    limit: String(options.limit ?? 50),
  });
  if (extension) params.set("ext", extension);
  if (options.regex) params.set("regex", "true");
  return requestJson<ContentSearchResponse>(
    "/api/v1/search/content?" + params.toString(),
    undefined,
    15_000,
  );
}

export function fetchFileSymbols(fileId: string): Promise<FileSymbolsResponse> {
  return requestJson<FileSymbolsResponse>("/api/v1/files/" + encodeURIComponent(fileId) + "/symbols", undefined, 8_000);
}

export function fetchFileDependencies(fileId: string): Promise<FileDependenciesResponse> {
  return requestJson<FileDependenciesResponse>(
    "/api/v1/files/" + encodeURIComponent(fileId) + "/dependencies",
    undefined,
    8_000,
  );
}

export function fetchDependencyGraph(
  fileId: string,
  direction: "out" | "in" | "both" = "both",
  depth = 1,
): Promise<DependencyGraph> {
  const params = new URLSearchParams({ focus: fileId, direction, depth: String(depth) });
  return requestJson<DependencyGraph>("/api/v1/graph/dependencies?" + params.toString(), undefined, 12_000);
}

export function fetchIndexStatus(): Promise<IndexStatus> {
  return requestJson<IndexStatus>("/api/v1/index/status", undefined, 5_000);
}

export function rebuildIndex(): Promise<IndexStatus> {
  return requestJson<IndexStatus>(
    "/api/v1/index/rebuild",
    { method: "POST", body: "{}" },
    10_000,
  );
}

export function refreshProject(): Promise<OpenProjectResponse> {
  return requestJson<OpenProjectResponse>(
    "/api/v1/refresh",
    { method: "POST", body: "{}" },
    300_000,
  );
}

export function saveProjectExclusions(
  projectId: string,
  patterns: readonly string[],
): Promise<ProjectExclusionsResponse> {
  return requestJson<ProjectExclusionsResponse>(
    "/api/v1/projects/" + encodeURIComponent(projectId) + "/exclusions",
    {
      method: "PUT",
      body: JSON.stringify({ patterns }),
    },
    300_000,
  );
}