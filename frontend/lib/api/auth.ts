import { apiRequest } from "@/lib/api/client";
import type { LoginInput } from "@/lib/api/types";
import { normalizeAuthSession } from "@/lib/auth/session";

type BackendAuthResponse = {
  token: string;
  user: {
    id?: string;
    _id?: string;
    name?: string;
    email?: string;
    username?: string;
    role?: "admin" | "employee";
    businessId?: string;
    createdAt?: string;
  };
};

// Kept across logout, shared by tabs of the same profile. Never used as a credential.
function getBrowserId() {
  const key = "POS-Milan-browser-id";
  const existing = localStorage.getItem(key);
  if (existing && /^[a-f0-9]{32}$/.test(existing)) return existing;
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  const id = Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
  localStorage.setItem(key, id);
  return id;
}

export async function login(payload: LoginInput) {
  // Serialize concurrent logins from two tabs, including first-time ID creation.
  if (navigator.locks) return navigator.locks.request("milan-login", () => signIn(payload));
  return signIn(payload);
}

async function signIn(payload: LoginInput) {
  const response = await apiRequest<BackendAuthResponse>("/auth/login", {
    method: "POST",
    body: { ...payload, browserId: getBrowserId() },
    auth: false,
  });

  return normalizeAuthSession(response);
}

export function getLoginStatus() {
  return apiRequest<{ available: boolean }>("/auth/login-status", { auth: false });
}
