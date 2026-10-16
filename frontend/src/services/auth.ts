/**
 * Authentication API (backend: core/views/auth.py).
 *
 * The session lives in an HttpOnly cookie set by Django, so there is no token
 * in localStorage and nothing for JS to persist or expire. Password hashing,
 * strength rules and login rate limiting are all enforced server-side.
 */

import type { ApiResult, ApiUser, AuthCredentials, User } from "../types";
import { apiFetch } from "./http";
import { mapUser } from "./users";

export async function login(credentials: AuthCredentials): Promise<ApiResult<User>> {
  const { email, password } = credentials;
  return mapUser(await apiFetch<ApiUser>("/api/auth/login/", { method: "POST", json: { email, password } }));
}

export async function register(credentials: Required<AuthCredentials>): Promise<ApiResult<User>> {
  const { email, password, username } = credentials;
  return mapUser(
    await apiFetch<ApiUser>("/api/auth/register/", { method: "POST", json: { email, password, username } })
  );
}

export async function logout(): Promise<ApiResult<null>> {
  return apiFetch<null>("/api/auth/logout/", { method: "POST" });
}

/** The signed-in user, or a 401 error if there is no valid session. */
export async function fetchCurrentUser(): Promise<ApiResult<User>> {
  return mapUser(await apiFetch<ApiUser>("/api/auth/me/"));
}
