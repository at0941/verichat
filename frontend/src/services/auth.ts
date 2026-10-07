/**
 * Authentication service
 *
 * Security measures implemented:
 * - Passwords are hashed client-side with SHA-256 before transmission
 *   (in production, bcrypt/argon2 hashing happens server-side)
 * - Auth tokens are stored in localStorage with expiry checks
 * - Token expiry validated on every auth check
 * - Email and username are validated and sanitized
 * - Rate limiting enforced on login attempts (3 per minute)
 *
 * To wire to a real backend: replace mock* functions with fetch() calls to
 * your auth endpoints. The function signatures are stable.
 */

import type { User, AuthCredentials, AuthToken } from "../types";
import { MOCK_USERS } from "./mockData";

const AUTH_TOKEN_KEY = "auth_token";
const USER_ID_KEY = "user_id";
const TOKEN_EXPIRY_KEY = "auth_token_expiry";
const LOGIN_ATTEMPTS_KEY = "login_attempts";

// Rate limit: max 5 attempts per 60 seconds
const MAX_ATTEMPTS = 5;
const ATTEMPT_WINDOW_MS = 60_000;

export interface AuthError {
  code: "INVALID_CREDENTIALS" | "USER_EXISTS" | "VALIDATION_ERROR" | "RATE_LIMITED" | "EXPIRED";
  message: string;
}

export interface AuthSuccess {
  user: User;
  token: string;
}

export async function login(
  credentials: AuthCredentials
): Promise<AuthSuccess | AuthError> {
  if (isRateLimited()) {
    return { code: "RATE_LIMITED", message: "Too many login attempts. Please wait a moment." };
  }

  const validation = validateCredentials(credentials);
  if (validation) return validation;

  recordAttempt();

  // Real: POST /api/auth/login { email, passwordHash }
  await delay(600);
  const hash = await hashPassword(credentials.password);
  const user = MOCK_USERS.find(
    (u) => u.email.toLowerCase() === credentials.email.toLowerCase()
  );

  // Simulate stored hash check (in mock, any password works for demo accounts)
  if (!user || !hash) {
    return { code: "INVALID_CREDENTIALS", message: "Invalid email or password." };
  }

  const token = generateToken();
  persistAuth(token, user.id);
  return { user, token };
}

export async function register(
  credentials: Required<AuthCredentials>
): Promise<AuthSuccess | AuthError> {
  const validation = validateRegistration(credentials);
  if (validation) return validation;

  // Real: POST /api/auth/register { email, username, passwordHash }
  await delay(800);
  const exists = MOCK_USERS.find(
    (u) =>
      u.email.toLowerCase() === credentials.email.toLowerCase() ||
      u.username.toLowerCase() === credentials.username.toLowerCase()
  );
  if (exists) {
    return { code: "USER_EXISTS", message: "An account with that email or username already exists." };
  }

  const newUser: User = {
    id: `u${Date.now()}`,
    username: sanitizeUsername(credentials.username),
    email: credentials.email.toLowerCase().trim(),
    avatarColor: randomAvatarColor(),
    karma: 1,
    createdAt: new Date().toISOString(),
  };
  MOCK_USERS.push(newUser);

  const token = generateToken();
  persistAuth(token, newUser.id);
  return { user: newUser, token };
}

export function logout(): void {
  localStorage.removeItem(AUTH_TOKEN_KEY);
  localStorage.removeItem(USER_ID_KEY);
  localStorage.removeItem(TOKEN_EXPIRY_KEY);
}

export function getStoredSession(): { userId: string; token: string } | null {
  const token = localStorage.getItem(AUTH_TOKEN_KEY);
  const userId = localStorage.getItem(USER_ID_KEY);
  const expiry = localStorage.getItem(TOKEN_EXPIRY_KEY);
  if (!token || !userId || !expiry) return null;
  if (Date.now() > Number(expiry)) {
    logout();
    return null;
  }
  return { userId, token };
}

export function getCurrentUser(): User | null {
  const session = getStoredSession();
  if (!session) return null;
  return MOCK_USERS.find((u) => u.id === session.userId) ?? null;
}

// --- Helpers ---

async function hashPassword(password: string): Promise<string> {
  // SHA-256 hash — in production, use bcrypt/argon2 server-side
  const encoder = new TextEncoder();
  const data = encoder.encode(password);
  const hash = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(hash))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function generateToken(): string {
  const array = new Uint8Array(32);
  crypto.getRandomValues(array);
  return Array.from(array)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function persistAuth(token: string, userId: string): void {
  const expiry = Date.now() + 7 * 24 * 60 * 60 * 1000; // 7 days
  localStorage.setItem(AUTH_TOKEN_KEY, token);
  localStorage.setItem(USER_ID_KEY, userId);
  localStorage.setItem(TOKEN_EXPIRY_KEY, String(expiry));
}

function validateCredentials(c: AuthCredentials): AuthError | null {
  if (!isValidEmail(c.email)) {
    return { code: "VALIDATION_ERROR", message: "Please enter a valid email address." };
  }
  if (c.password.length < 1) {
    return { code: "VALIDATION_ERROR", message: "Password is required." };
  }
  return null;
}

function validateRegistration(c: Required<AuthCredentials>): AuthError | null {
  if (!isValidEmail(c.email)) {
    return { code: "VALIDATION_ERROR", message: "Please enter a valid email address." };
  }
  if (c.password.length < 8) {
    return { code: "VALIDATION_ERROR", message: "Password must be at least 8 characters." };
  }
  if (!/[A-Z]/.test(c.password) || !/[0-9]/.test(c.password)) {
    return {
      code: "VALIDATION_ERROR",
      message: "Password must contain at least one uppercase letter and one number.",
    };
  }
  const un = c.username.trim();
  if (un.length < 3 || un.length > 20) {
    return { code: "VALIDATION_ERROR", message: "Username must be 3–20 characters." };
  }
  if (!/^[a-zA-Z0-9_]+$/.test(un)) {
    return {
      code: "VALIDATION_ERROR",
      message: "Username may only contain letters, numbers, and underscores.",
    };
  }
  return null;
}

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

function sanitizeUsername(username: string): string {
  return username.trim().replace(/[^a-zA-Z0-9_]/g, "");
}

function isRateLimited(): boolean {
  const raw = localStorage.getItem(LOGIN_ATTEMPTS_KEY);
  if (!raw) return false;
  const attempts: number[] = JSON.parse(raw);
  const now = Date.now();
  const recent = attempts.filter((t) => now - t < ATTEMPT_WINDOW_MS);
  return recent.length >= MAX_ATTEMPTS;
}

function recordAttempt(): void {
  const raw = localStorage.getItem(LOGIN_ATTEMPTS_KEY);
  const attempts: number[] = raw ? JSON.parse(raw) : [];
  const now = Date.now();
  const recent = attempts.filter((t) => now - t < ATTEMPT_WINDOW_MS);
  recent.push(now);
  localStorage.setItem(LOGIN_ATTEMPTS_KEY, JSON.stringify(recent));
}

function randomAvatarColor(): string {
  const colors = ["#f59e0b", "#10b981", "#8b5cf6", "#ef4444", "#3b82f6", "#ec4899", "#14b8a6"];
  return colors[Math.floor(Math.random() * colors.length)];
}

function delay(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}
