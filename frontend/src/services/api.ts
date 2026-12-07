import type {
  ContentResponse,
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

export function fetchTreePage(offset: number, limit = 2_000): Promise<TreePage> {
  return requestJson<TreePage>(
    "/api/v1/tree?offset=" + encodeURIComponent(String(offset)) + "&limit=" + encodeURIComponent(String(limit)),
    undefined,
    30_000,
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
