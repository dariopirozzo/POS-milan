import {
  clearStoredAuthSession,
  getStoredAuthSession,
} from "@/lib/auth/session";

export class ApiError extends Error {
  status: number;
  details: unknown;

  constructor(message: string, status: number, details?: unknown) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.details = details;
  }
}

function getErrorMessage(path: string, status: number, errorBody: unknown) {
  if (typeof errorBody === "object" && errorBody !== null && "message" in errorBody) {
    const message = (errorBody as { message?: unknown }).message;

    if (typeof message === "string" && message.trim()) {
      return message;
    }
  }

  if (typeof errorBody === "string" && errorBody.trim()) {
    return errorBody;
  }

  return `API request failed (${status}) for ${path}`;
}

type RequestOptions = {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  signal?: AbortSignal;
  auth?: boolean;
  headers?: HeadersInit;
  timeoutMs?: number;
  responseType?: "json" | "blob";
};

let hasHandledExpiredSession = false;

export function getApiBaseUrl() {
  const baseUrl = process.env.NEXT_PUBLIC_API_URL?.trim();

  if (!baseUrl) {
    throw new Error("NEXT_PUBLIC_API_URL no está configurada");
  }

  return baseUrl;
}

function handleExpiredSession() {
  if (typeof window === "undefined" || hasHandledExpiredSession) {
    return;
  }

  hasHandledExpiredSession = true;
  const currentPath = `${window.location.pathname}${window.location.search}`;
  const isLoginRoute = window.location.pathname.startsWith("/login");
  clearStoredAuthSession();

  if (!isLoginRoute) {
    const nextParam = encodeURIComponent(currentPath || "/dashboard");
    window.location.replace(`/login?next=${nextParam}&reason=session-expired`);
  }
}

export async function apiRequest<T>(
  path: string,
  options: RequestOptions = {},
): Promise<T> {
  return apiRequestInternal<T>(path, options);
}

async function apiRequestInternal<T>(
  path: string,
  options: RequestOptions,
): Promise<T> {
  const baseUrl = getApiBaseUrl();
  const normalizedBase = baseUrl.endsWith("/") ? baseUrl.slice(0, -1) : baseUrl;
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  const url = `${normalizedBase}${normalizedPath}`;

  const authSession = options.auth === false ? null : getStoredAuthSession();
  const timeoutMs = options.timeoutMs ?? 15000;
  const isFormData = options.body instanceof FormData;
  const isBinary = options.body instanceof Blob;
  const headers = new Headers(options.headers);
  const requestBody: BodyInit | undefined =
    options.body == null
      ? undefined
      : isFormData || isBinary
        ? (options.body as FormData | Blob)
        : JSON.stringify(options.body);

  if (!isFormData && !isBinary) {
    headers.set("Content-Type", "application/json");
  }

  if (authSession?.token) {
    headers.set("Authorization", `Bearer ${authSession.token}`);
  }

  const controller = new AbortController();
  const externalSignal = options.signal;
  const cancelRequest = () => controller.abort(externalSignal?.reason);
  const timeoutReason = new DOMException("Se agotó el tiempo de espera de la solicitud.", "TimeoutError");

  externalSignal?.throwIfAborted();
  externalSignal?.addEventListener("abort", cancelRequest, { once: true });
  const timeoutId = timeoutMs > 0 ? setTimeout(() => controller.abort(timeoutReason), timeoutMs) : undefined;

  try {
    const response = await fetch(url, {
      method: options.method ?? "GET",
      headers,
      body: requestBody,
      signal: controller.signal,
      cache: "no-store",
      credentials: "include",
    });

    if (response.status === 204) return undefined as T;

    if (options.responseType === "blob" && response.ok) return (await response.blob()) as T;

    const contentType = response.headers.get("content-type") ?? "";
    const body = await response.text();

    if (!response.ok) {
      let errorBody: unknown = body;
      if (contentType.includes("application/json")) {
        try {
          errorBody = JSON.parse(body);
        } catch {
          // Keep the original response text if the error body is not valid JSON.
        }
      }

      if (authSession?.token && response.status === 401 && getStoredAuthSession()?.token === authSession.token) {
        handleExpiredSession();
      }

      throw new ApiError(getErrorMessage(path, response.status, errorBody), response.status, errorBody);
    }

    return (contentType.includes("application/json") ? JSON.parse(body) : body) as T;
  } catch (error) {
    if (controller.signal.reason === timeoutReason) {
      throw new Error(timeoutReason.message);
    }
    throw error;
  } finally {
    clearTimeout(timeoutId);
    externalSignal?.removeEventListener("abort", cancelRequest);
  }
}
