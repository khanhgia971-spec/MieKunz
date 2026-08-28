/**
 * Fast Cloudflare Worker auth client.
 * Talks only to /api/auth/* on the same origin (the peak worker.js).
 * Never hangs: every call has a short timeout.
 */

const TIMEOUT_MS = 6000;
const HEALTH_TIMEOUT_MS = 1200;

export type CfUser = {
  id: string;
  username: string;
  email: string;
  role: string;
  display_name?: string | null;
};

async function fetchJson(path: string, init?: RequestInit, timeout = TIMEOUT_MS): Promise<{ ok: boolean; status: number; data: any }> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeout);
  try {
    const res = await fetch(path, {
      ...init,
      credentials: "include",
      signal: ctrl.signal,
      headers: {
        "content-type": "application/json",
        ...(init?.headers || {}),
      },
    });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok && data?.success !== false, status: res.status, data };
  } catch (e: any) {
    if (e?.name === "AbortError") {
      return { ok: false, status: 408, data: { error: { code: "TIMEOUT", message: "Request timed out" } } };
    }
    return { ok: false, status: 0, data: { error: { code: "NETWORK", message: e?.message || "Network error" } } };
  } finally {
    clearTimeout(t);
  }
}

export async function cfRegister(input: {
  username: string;
  email: string;
  password: string;
  display_name?: string;
}): Promise<{ user?: CfUser; error?: string }> {
  const { ok, data, status } = await fetchJson("/api/auth/register", {
    method: "POST",
    body: JSON.stringify(input),
  });
  if (status === 404 || status === 503) return { error: "__NOT_CF__" };
  if (!ok) return { error: data?.error?.message || "Could not create account" };
  return { user: data?.data?.user };
}

export async function cfLogin(input: {
  email: string;
  password: string;
}): Promise<{ user?: CfUser; error?: string }> {
  // Hit login DIRECTLY — no health probe first (instant feel)
  const { ok, data, status } = await fetchJson("/api/auth/login", {
    method: "POST",
    body: JSON.stringify(input),
  });
  if (status === 404 || status === 503) return { error: "__NOT_CF__" };
  if (!ok) return { error: data?.error?.message || "Invalid email or password" };
  return { user: data?.data?.user };
}

export async function cfLogout(): Promise<void> {
  await fetchJson("/api/auth/logout", { method: "POST" });
}

export async function cfMe(): Promise<{ user: CfUser | null; pending: boolean }> {
  const { ok, status, data } = await fetchJson("/api/auth/me", undefined, 4000);
  if (status === 408 || status === 0 || status === 404) return { user: null, pending: false };
  if (!ok || status === 401) return { user: null, pending: false };
  return { user: data?.data?.user || null, pending: false };
}

let _workerReady: boolean | null = null;
let _probePromise: Promise<boolean> | null = null;

export async function isCfWorkerAuth(): Promise<boolean> {
  if (_workerReady != null) return _workerReady;
  if (_probePromise) return _probePromise;
  _probePromise = (async () => {
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), HEALTH_TIMEOUT_MS);
      const res = await fetch("/api/health", { signal: ctrl.signal, credentials: "include" });
      clearTimeout(t);
      const j = await res.json().catch(() => ({}));
      _workerReady = Boolean(j?.data?.storage === "D1-chunked" || j?.data?.name === "MieKunz" || j?.success);
    } catch {
      _workerReady = false;
    }
    return _workerReady!;
  })();
  return _probePromise;
}

/** Kick off health probe in background on page load (don't block clicks). */
export function prefetchCfAuth() {
  void isCfWorkerAuth();
}
