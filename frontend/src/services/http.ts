/**
 * Shared HTTP client for the Django API.
 *
 * Auth is an HttpOnly cookie the browser sends automatically, so nothing
 * secret is ever stored in JS. Django requires the CSRF token (from the
 * readable `csrftoken` cookie) to be echoed back in a header on every
 * state-changing request. In dev, Vite proxies /api to Django, so all
 * requests are same-origin.
 */

import type { ApiResult } from "../types";

const BASE_URL = import.meta.env.VITE_API_BASE_URL ?? "";
const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

export interface RequestOptions {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  /** Sent as JSON. */
  json?: unknown;
  /** Sent as multipart (file uploads); the browser sets the boundary header. */
  form?: FormData;
}

/** GET once on app load so Django sets the csrftoken cookie. */
export async function ensureCsrfCookie(): Promise<void> {
  if (!readCookie("csrftoken")) {
    await fetch(`${BASE_URL}/api/auth/csrf/`, { credentials: "same-origin" });
  }
}

export async function apiFetch<T>(path: string, options: RequestOptions = {}): Promise<ApiResult<T>> {
  const method = options.method ?? "GET";
  const headers: Record<string, string> = { Accept: "application/json" };
  let body: BodyInit | undefined;

  if (options.json !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(options.json);
  } else if (options.form) {
    body = options.form;
  }

  if (!SAFE_METHODS.has(method)) {
    headers["X-CSRFToken"] = readCookie("csrftoken") ?? "";
  }

  let res: Response;
  try {
    res = await fetch(`${BASE_URL}${path}`, { method, headers, body, credentials: "same-origin" });
  } catch {
    return failure("NETWORK_ERROR", "Can't reach the server. Check your connection and try again.");
  }

  // 204 No Content (logout, delete) has no body to parse.
  const payload = res.status === 204 ? null : await res.json().catch(() => null);

  if (!res.ok) {
    return failure(String(res.status), errorMessage(payload, res.statusText), fieldErrors(payload));
  }
  return { data: payload as T, error: null };
}

// --- Helpers ---

function failure(code: string, message: string, fields?: Record<string, string>) {
  return { data: null, error: { code, message, fields } };
}

/**
 * DRF errors come as {"detail": "..."} or {"field": ["msg", ...], ...}.
 * Returns one human-readable message for a banner/toast.
 */
function errorMessage(payload: unknown, fallback: string): string {
  if (payload && typeof payload === "object") {
    const obj = payload as Record<string, unknown>;
    if (typeof obj.detail === "string") return obj.detail;
    const first = Object.values(obj)[0];
    if (Array.isArray(first) && typeof first[0] === "string") return first[0];
  }
  return fallback || "Something went wrong.";
}

/** Per-field messages ({"email": "An account with that email already exists."}) for inline form errors. */
function fieldErrors(payload: unknown): Record<string, string> | undefined {
  if (!payload || typeof payload !== "object") return undefined;
  const fields: Record<string, string> = {};
  for (const [key, value] of Object.entries(payload as Record<string, unknown>)) {
    if (key !== "detail" && Array.isArray(value) && typeof value[0] === "string") fields[key] = value[0];
  }
  return Object.keys(fields).length ? fields : undefined;
}

function readCookie(name: string): string | null {
  const match = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`));
  return match ? decodeURIComponent(match[1]) : null;
}
