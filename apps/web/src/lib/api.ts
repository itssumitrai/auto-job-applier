/** Error returned by the Hub's REST API (`{ error, message, issues? }`). */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly issues: { path: (string | number)[]; message: string }[] = [],
  ) {
    super(message);
    this.name = "ApiError";
  }
}

/**
 * Same-origin fetch to the Hub. The Hub authenticates the UI with an HttpOnly cookie (or the Vite proxy in dev);
 * the `x-aja-request` header is required on writes so other local sites can't forge requests.
 */
export async function api<T>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const { json, headers, ...rest } = init;
  const res = await fetch(path, {
    credentials: "same-origin",
    ...rest,
    headers: {
      "x-aja-request": "1",
      ...(json !== undefined ? { "content-type": "application/json" } : {}),
      ...headers,
    },
    body: json !== undefined ? JSON.stringify(json) : rest.body,
  });
  if (res.status === 204) return undefined as T;
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiError(res.status, body.error ?? "http_error", body.message ?? `HTTP ${res.status}`, body.issues);
  }
  return body as T;
}

/** Human-readable message for any thrown error, including field-level validation issues. */
export function errorMessage(error: unknown): string {
  if (error instanceof ApiError && error.issues.length > 0) {
    return error.issues.map((i) => (i.path.length ? `${i.path.join(".")}: ${i.message}` : i.message)).join("; ");
  }
  return error instanceof Error ? error.message : String(error);
}
