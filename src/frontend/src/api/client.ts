const API_BASE = "/api";

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code?: string,
    public readonly detail?: string
  ) {
    super(message);
    this.name = "ApiError";
  }
}

async function executeRequest<T>(
  path: string,
  options?: RequestInit,
  preferDetail = false
): Promise<T> {
  const url = `${API_BASE}${path}`;
  let response: Response;
  try {
    response = await fetch(url, {
      headers: {
        "Content-Type": "application/json",
        ...options?.headers,
      },
      ...options,
    });
  } catch (cause) {
    if (options?.signal?.aborted) throw cause;
    throw new Error(
      `Network error: unable to connect to ${url}. Is the backend server running?`
    );
  }

  if (!response.ok) {
    let body: Record<string, unknown> = {};
    try {
      const value: unknown = await response.json();
      if (value && typeof value === "object") body = value as Record<string, unknown>;
    } catch {
      // response body is not JSON
    }
    const code = typeof body.error === "string" ? body.error : undefined;
    const detail = typeof body.message === "string" ? body.message : undefined;
    const message = preferDetail
      ? detail ?? code ?? `HTTP ${response.status} ${response.statusText}`
      : code ?? detail ?? `HTTP ${response.status} ${response.statusText}`;
    throw new ApiError(message, response.status, code, detail);
  }

  if (response.status === 204) return undefined as T;
  return response.json();
}

async function request<T>(
  path: string,
  options?: RequestInit
): Promise<T> {
  return executeRequest<T>(path, options, false);
}

export async function requestDetailed<T>(
  path: string,
  options?: RequestInit
): Promise<T> {
  return executeRequest<T>(path, options, true);
}

export async function get<T>(path: string, options?: RequestInit): Promise<T> {
  return request<T>(path, { ...options, method: "GET" });
}

export async function post<T>(path: string, body?: unknown): Promise<T> {
  return request<T>(path, {
    method: "POST",
    body: body ? JSON.stringify(body) : undefined,
  });
}

export async function put<T>(path: string, body?: unknown): Promise<T> {
  return request<T>(path, {
    method: "PUT",
    body: body ? JSON.stringify(body) : undefined,
  });
}

export async function del<T>(path: string): Promise<T> {
  return request<T>(path, { method: "DELETE" });
}
