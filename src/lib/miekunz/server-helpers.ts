import { getSql } from "@/lib/db";
import { ADMIN_EMAIL_SHA256 } from "./constants";
import { randomId, sha256Hex } from "./crypto";

export type Sql = Awaited<ReturnType<typeof getSql>>;

export type ProfileRow = {
  user_id: string;
  username: string;
  display_name: string;
  bio: string;
  avatar_data: string | null;
  role: string;
  email_hash: string | null;
  created_at: string;
  banned_until: string | null;
  banned_reason: string | null;
  deleted_at: string | null;
};

export type AccessState =
  | { ok: true; profile: ProfileRow }
  | { ok: false; code: "BANNED" | "DELETED" | "EMAIL_BANNED"; until?: string | null; reason?: string | null };

export async function getAuthUser(
  sql: Sql,
  userId: string,
): Promise<{ email: string | null; name: string | null; image: string | null }> {
  const rows = await sql<{ email: string | null; name: string | null; image: string | null }>`
    select email, name, image from "user" where id = ${userId} limit 1
  `;
  return rows[0] ?? { email: null, name: null, image: null };
}

export async function uniqueUsername(sql: Sql, seed: string): Promise<string> {
  const base = seed
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, "")
    .slice(0, 18) || "user";
  for (let i = 0; i < 40; i += 1) {
    const candidate = i === 0 ? base : `${base}${i + 1}`;
    const hit = await sql<{ c: number }>`select count(*)::int as c from profiles where username = ${candidate}`;
    if ((hit[0]?.c ?? 0) === 0) return candidate;
  }
  return `${base}${randomId().slice(0, 6)}`;
}

export async function loadProfile(sql: Sql, userId: string): Promise<ProfileRow | null> {
  const rows = await sql<ProfileRow>`select * from profiles where user_id = ${userId} limit 1`;
  return rows[0] ?? null;
}

export async function ensureProfileRow(sql: Sql, userId: string): Promise<AccessState> {
  const auth = await getAuthUser(sql, userId);
  const email = auth.email?.trim().toLowerCase() ?? "";
  const emailHash = email ? sha256Hex(email) : null;

  if (emailHash) {
    const banned = await sql<{ reason: string }>`
      select reason from banned_emails where email_hash = ${emailHash} limit 1
    `;
    if (banned[0]) {
      return { ok: false, code: "EMAIL_BANNED", reason: banned[0].reason };
    }
  }

  let profile = await loadProfile(sql, userId);
  if (!profile) {
    const username = await uniqueUsername(
      sql,
      (email.split("@")[0] || auth.name || "user").replace(/[^a-zA-Z0-9_]+/g, ""),
    );
    const display = auth.name?.trim() || username;
    const role = emailHash && emailHash === ADMIN_EMAIL_SHA256 ? "admin" : "user";
    await sql`
      insert into profiles (user_id, username, display_name, bio, avatar_data, role, email_hash)
      values (${userId}, ${username}, ${display}, ${""}, ${auth.image}, ${role}, ${emailHash})
    `;
    profile = await loadProfile(sql, userId);
  } else if (emailHash && profile.email_hash !== emailHash) {
    await sql`update profiles set email_hash = ${emailHash} where user_id = ${userId}`;
    profile = { ...profile, email_hash: emailHash };
  }

  if (!profile) return { ok: false, code: "DELETED" };

  if (profile.deleted_at) {
    return { ok: false, code: "DELETED", reason: profile.banned_reason };
  }

  if (profile.banned_until) {
    const until = new Date(profile.banned_until).getTime();
    if (Number.isFinite(until) && until <= Date.now()) {
      await sql`
        update profiles set banned_until = null, banned_reason = null where user_id = ${userId}
      `;
      profile = { ...profile, banned_until: null, banned_reason: null };
    } else if (Number.isFinite(until) && until > Date.now()) {
      return {
        ok: false,
        code: "BANNED",
        until: profile.banned_until,
        reason: profile.banned_reason,
      };
    }
  }

  if (emailHash === ADMIN_EMAIL_SHA256 && profile.role !== "admin") {
    await sql`update profiles set role = ${"admin"} where user_id = ${userId}`;
    profile = { ...profile, role: "admin" };
  }

  return { ok: true, profile };
}

export async function requireActiveProfile(sql: Sql, userId: string): Promise<ProfileRow> {
  const state = await ensureProfileRow(sql, userId);
  if (!state.ok) {
    const err = new Error(state.code);
    (err as Error & { status?: number }).status = 403;
    throw err;
  }
  return state.profile;
}

export async function requireAdmin(sql: Sql, userId: string): Promise<ProfileRow> {
  const profile = await requireActiveProfile(sql, userId);
  if (profile.role !== "admin") {
    const err = new Error("FORBIDDEN");
    (err as Error & { status?: number }).status = 403;
    throw err;
  }
  return profile;
}

export async function canReadResource(
  sql: Sql,
  opts: {
    ownerId: string;
    visibility: string;
    viewerId?: string | null;
    sharePermission?: string | null;
  },
): Promise<boolean> {
  if (opts.visibility === "public") return true;
  if (opts.viewerId && opts.viewerId === opts.ownerId) return true;
  if (opts.viewerId) {
    const admin = await sql<{ role: string }>`
      select role from profiles where user_id = ${opts.viewerId} limit 1
    `;
    if (admin[0]?.role === "admin") return true;
  }
  if (opts.sharePermission) return true;
  return false;
}

const rateBuckets = (globalThis as typeof globalThis & {
  __mkRate__?: Map<string, { n: number; t: number }>;
}).__mkRate__ ?? new Map<string, { n: number; t: number }>();
(globalThis as typeof globalThis & { __mkRate__?: Map<string, { n: number; t: number }> }).__mkRate__ =
  rateBuckets;

export function rateLimit(key: string, max: number, windowMs: number): boolean {
  const now = Date.now();
  const cur = rateBuckets.get(key);
  if (!cur || now - cur.t > windowMs) {
    rateBuckets.set(key, { n: 1, t: now });
    return true;
  }
  if (cur.n >= max) return false;
  cur.n += 1;
  return true;
}

export async function logActivity(
  sql: Sql,
  actorId: string | null,
  action: string,
  resourceType?: string,
  resourceId?: string,
) {
  await sql`
    insert into activity_logs (id, actor_id, action, resource_type, resource_id)
    values (${randomId("act")}, ${actorId}, ${action}, ${resourceType ?? null}, ${resourceId ?? null})
  `;
}
