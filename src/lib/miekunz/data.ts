import { createServerFn } from "@tanstack/react-start";
import { authMiddleware } from "@/lib/auth/middleware";
import { getSql } from "@/lib/db";
import {
  LANGUAGE_BY_EXT,
  MAX_AVATAR_SIZE,
  MAX_CHUNK_SIZE,
  MAX_FILE_SIZE,
  MAX_TEXT_FILE,
} from "./constants";
import {
  extOf,
  guessMime,
  hashToken,
  randomId,
  randomToken,
  sanitizeFilename,
  sha256Hex,
} from "./crypto";
import {
  canReadResource,
  ensureProfileRow,
  loadProfile,
  logActivity,
  rateLimit,
  requireActiveProfile,
  requireAdmin,
  type ProfileRow,
} from "./server-helpers";
import { fail, reconstructFile, zipRepository } from "./data-core";


export const getSessionSnapshot = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const sql = await getSql();
    const state = await ensureProfileRow(sql, context.userId);
    if (!state.ok) {
      return {
        access: state.code,
        until: state.until ?? null,
        reason: state.reason ?? null,
        profile: null as ProfileRow | null,
      };
    }
    return { access: "OK" as const, until: null, reason: null, profile: state.profile };
  });

export const checkEmailAllowed = createServerFn({ method: "POST" })
  .validator((d: { email: string }) => d)
  .handler(async ({ data }) => {
    const email = data.email.trim().toLowerCase();
    if (!email) return { allowed: false, reason: "Enter an email." };
    const sql = await getSql();
    const hash = sha256Hex(email);
    const hit = await sql<{ reason: string }>`
      select reason from banned_emails where email_hash = ${hash} limit 1
    `;
    if (hit[0]) return { allowed: false, reason: "This email cannot be used." };
    return { allowed: true, reason: null as string | null };
  });

export const updateMyProfile = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((d: { displayName?: string; bio?: string; username?: string; avatarData?: string | null }) => d)
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const profile = await requireActiveProfile(sql, context.userId);
    let username = profile.username;
    if (data.username && data.username !== profile.username) {
      const next = data.username.toLowerCase().replace(/[^a-z0-9_]/g, "").slice(0, 24);
      if (next.length < 3) fail("INVALID", "Username must be at least 3 characters.");
      const taken = await sql<{ c: number }>`
        select count(*)::int as c from profiles where username = ${next} and user_id <> ${context.userId}
      `;
      if ((taken[0]?.c ?? 0) > 0) fail("TAKEN", "That username is taken.");
      username = next;
    }
    if (data.avatarData && data.avatarData.length > MAX_AVATAR_SIZE * 1.4) {
      fail("TOO_LARGE", "Avatar is too large. Use a smaller image.");
    }
    const display = (data.displayName ?? profile.display_name).trim().slice(0, 48) || profile.display_name;
    const bio = (data.bio ?? profile.bio).slice(0, 280);
    const avatar = data.avatarData === undefined ? profile.avatar_data : data.avatarData;
    await sql`
      update profiles
      set username = ${username}, display_name = ${display}, bio = ${bio}, avatar_data = ${avatar}
      where user_id = ${context.userId}
    `;
    return loadProfile(sql, context.userId);
  });

export const getDashboard = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const sql = await getSql();
    await requireActiveProfile(sql, context.userId);
    const [repos, files, storage, shares, apps] = await Promise.all([
      sql<{ c: number }>`select count(*)::int as c from repositories where owner_id = ${context.userId}`,
      sql<{ c: number }>`select count(*)::int as c from files where owner_id = ${context.userId} and kind = ${"file"}`,
      sql<{ s: number }>`select coalesce(sum(size_bytes),0)::int as s from files where owner_id = ${context.userId}`,
      sql<{ c: number }>`
        select count(*)::int as c from share_tokens
        where owner_id = ${context.userId} and revoked_at is null and expires_at > now()
      `,
      sql<{ c: number }>`select count(*)::int as c from app_projects where owner_id = ${context.userId}`,
    ]);
    const recentRepos = await sql<{
      id: string; name: string; slug: string; visibility: string; updated_at: string; stars_count: number;
    }>`
      select id, name, slug, visibility, updated_at, stars_count
      from repositories where owner_id = ${context.userId}
      order by updated_at desc limit 6
    `;
    const recentFiles = await sql<{
      id: string; name: string; size_bytes: number; mime_type: string; updated_at: string; visibility: string;
    }>`
      select id, name, size_bytes, mime_type, updated_at, visibility
      from files where owner_id = ${context.userId} and kind = ${"file"}
      order by updated_at desc limit 8
    `;
    return {
      repos: repos[0]?.c ?? 0,
      files: files[0]?.c ?? 0,
      storage: storage[0]?.s ?? 0,
      shares: shares[0]?.c ?? 0,
      apps: apps[0]?.c ?? 0,
      recentRepos,
      recentFiles,
      maxFileSize: MAX_FILE_SIZE,
    };
  });

export const listMyRepos = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const sql = await getSql();
    await requireActiveProfile(sql, context.userId);
    return sql<{
      id: string; name: string; slug: string; description: string; visibility: string;
      stars_count: number; downloads_count: number; rating_sum: number; rating_count: number;
      created_at: string; updated_at: string;
    }>`
      select id, name, slug, description, visibility, stars_count, downloads_count,
             rating_sum, rating_count, created_at, updated_at
      from repositories where owner_id = ${context.userId}
      order by updated_at desc
    `;
  });

export const createRepo = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((d: { name: string; description?: string; visibility?: "public" | "private" }) => d)
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const profile = await requireActiveProfile(sql, context.userId);
    if (!rateLimit(`repo:${context.userId}`, 20, 60_000)) fail("RATE", "Too many repositories. Wait a moment.");
    const name = data.name.trim().slice(0, 80);
    if (name.length < 2) fail("INVALID", "Repository name is too short.");
    const slug = name.toLowerCase().replace(/[^a-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48) || "repo";
    const exists = await sql<{ c: number }>`
      select count(*)::int as c from repositories where owner_id = ${context.userId} and slug = ${slug}
    `;
    if ((exists[0]?.c ?? 0) > 0) fail("TAKEN", "You already have a repository with that name.");
    const id = randomId("repo");
    const vis = data.visibility === "public" ? "public" : "private";
    await sql`
      insert into repositories (id, owner_id, name, slug, description, visibility)
      values (${id}, ${context.userId}, ${name}, ${slug}, ${(data.description ?? "").slice(0, 400)}, ${vis})
    `;
    const readme = `# ${name}\n\n${data.description ?? "A MieKunz repository."}\n`;
    const fileId = randomId("file");
    await sql`
      insert into files (id, owner_id, repository_id, parent_id, name, original_name, kind, mime_type, size_bytes, sha256, visibility, status, content_text)
      values (${fileId}, ${context.userId}, ${id}, ${null}, ${"README.md"}, ${"README.md"}, ${"file"}, ${"text/markdown"}, ${readme.length}, ${sha256Hex(readme)}, ${vis}, ${"complete"}, ${readme})
    `;
    await logActivity(sql, context.userId, "repo.create", "repo", id);
    return { id, slug, owner: profile.username };
  });

export const updateRepo = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((d: { id: string; name?: string; description?: string; visibility?: "public" | "private" }) => d)
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await requireActiveProfile(sql, context.userId);
    const rows = await sql<{ id: string }>`
      select id from repositories where id = ${data.id} and owner_id = ${context.userId}
    `;
    if (!rows[0]) fail("NOT_FOUND", "Repository not found.");
    if (data.name) {
      const name = data.name.trim().slice(0, 80);
      const slug = name.toLowerCase().replace(/[^a-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48);
      await sql`update repositories set name = ${name}, slug = ${slug}, updated_at = now() where id = ${data.id}`;
    }
    if (data.description !== undefined) {
      await sql`update repositories set description = ${data.description.slice(0, 400)}, updated_at = now() where id = ${data.id}`;
    }
    if (data.visibility) {
      await sql`update repositories set visibility = ${data.visibility}, updated_at = now() where id = ${data.id}`;
      await sql`update files set visibility = ${data.visibility} where repository_id = ${data.id} and owner_id = ${context.userId}`;
    }
    return { ok: true };
  });

export const deleteRepo = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((d: { id: string }) => d)
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await requireActiveProfile(sql, context.userId);
    const files = await sql<{ id: string }>`
      select id from files where repository_id = ${data.id} and owner_id = ${context.userId}
    `;
    for (const f of files) {
      await sql`delete from file_chunks where file_id = ${f.id}`;
    }
    await sql`delete from files where repository_id = ${data.id} and owner_id = ${context.userId}`;
    await sql`delete from issues where repository_id = ${data.id}`;
    await sql`delete from repositories where id = ${data.id} and owner_id = ${context.userId}`;
    return { ok: true };
  });

export const getRepo = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((d: { id?: string; owner?: string; slug?: string }) => d)
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await requireActiveProfile(sql, context.userId);
    const rows = data.id
      ? await sql<Record<string, unknown>>`
          select r.*, p.username as owner_username, p.display_name as owner_display
          from repositories r join profiles p on p.user_id = r.owner_id
          where r.id = ${data.id} limit 1
        `
      : await sql<Record<string, unknown>>`
          select r.*, p.username as owner_username, p.display_name as owner_display
          from repositories r join profiles p on p.user_id = r.owner_id
          where p.username = ${data.owner ?? ""} and r.slug = ${data.slug ?? ""} limit 1
        `;
    const repo = rows[0] as {
      id: string; owner_id: string; name: string; slug: string; description: string; visibility: string;
      stars_count: number; downloads_count: number; rating_sum: number; rating_count: number;
      created_at: string; updated_at: string; owner_username: string; owner_display: string;
    } | undefined;
    if (!repo) fail("NOT_FOUND", "Repository not found.");
    const allowed = await canReadResource(sql, {
      ownerId: repo.owner_id,
      visibility: repo.visibility,
      viewerId: context.userId,
    });
    if (!allowed) fail("FORBIDDEN", "This repository is private.");
    const star = await sql<{ c: number }>`
      select count(*)::int as c from stars
      where user_id = ${context.userId} and resource_type = ${"repo"} and resource_id = ${repo.id}
    `;
    const rating = await sql<{ stars: number }>`
      select stars from ratings
      where user_id = ${context.userId} and resource_type = ${"repo"} and resource_id = ${repo.id}
    `;
    return {
      ...repo,
      starred: (star[0]?.c ?? 0) > 0,
      my_rating: rating[0]?.stars ?? null,
      is_owner: repo.owner_id === context.userId,
    };
  });

export const listRepoTree = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((d: { repositoryId: string; parentId?: string | null }) => d)
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await requireActiveProfile(sql, context.userId);
    const repo = await sql<{ owner_id: string; visibility: string }>`
      select owner_id, visibility from repositories where id = ${data.repositoryId} limit 1
    `;
    if (!repo[0]) fail("NOT_FOUND", "Repository not found.");
    const allowed = await canReadResource(sql, {
      ownerId: repo[0].owner_id,
      visibility: repo[0].visibility,
      viewerId: context.userId,
    });
    if (!allowed) fail("FORBIDDEN", "This repository is private.");
    const parent = data.parentId ?? null;
    return parent
      ? await sql<{
          id: string; name: string; kind: string; size_bytes: number; mime_type: string;
          updated_at: string; download_count: number; visibility: string;
        }>`
          select id, name, kind, size_bytes, mime_type, updated_at, download_count, visibility
          from files where repository_id = ${data.repositoryId} and parent_id = ${parent}
          order by kind desc, name asc
        `
      : await sql<{
          id: string; name: string; kind: string; size_bytes: number; mime_type: string;
          updated_at: string; download_count: number; visibility: string;
        }>`
          select id, name, kind, size_bytes, mime_type, updated_at, download_count, visibility
          from files where repository_id = ${data.repositoryId} and parent_id is null
          order by kind desc, name asc
        `;
  });

export const listAllRepoFiles = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((d: { repositoryId: string }) => d)
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await requireActiveProfile(sql, context.userId);
    const repo = await sql<{ owner_id: string; visibility: string }>`
      select owner_id, visibility from repositories where id = ${data.repositoryId}
    `;
    if (!repo[0]) fail("NOT_FOUND", "Repository not found.");
    const allowed = await canReadResource(sql, {
      ownerId: repo[0].owner_id,
      visibility: repo[0].visibility,
      viewerId: context.userId,
    });
    if (!allowed) fail("FORBIDDEN", "This repository is private.");
    return sql<{
      id: string; parent_id: string | null; name: string; kind: string; size_bytes: number; mime_type: string;
    }>`
      select id, parent_id, name, kind, size_bytes, mime_type
      from files where repository_id = ${data.repositoryId}
      order by kind desc, name asc
    `;
  });

export const createFolder = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((d: { repositoryId?: string | null; parentId?: string | null; name: string }) => d)
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await requireActiveProfile(sql, context.userId);
    const name = sanitizeFilename(data.name);
    if (!name) fail("INVALID", "Folder name required.");
    const id = randomId("dir");
    await sql`
      insert into files (id, owner_id, repository_id, parent_id, name, original_name, kind, mime_type, size_bytes, visibility, status)
      values (${id}, ${context.userId}, ${data.repositoryId ?? null}, ${data.parentId ?? null}, ${name}, ${name}, ${"folder"}, ${"inode/directory"}, ${0}, ${"private"}, ${"complete"})
    `;
    if (data.repositoryId) {
      await sql`update repositories set updated_at = now() where id = ${data.repositoryId} and owner_id = ${context.userId}`;
    }
    return { id, name };
  });

export const createTextFile = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((d: { repositoryId?: string | null; parentId?: string | null; name: string; content: string; visibility?: string }) => d)
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await requireActiveProfile(sql, context.userId);
    const name = sanitizeFilename(data.name);
    const content = data.content.slice(0, MAX_TEXT_FILE);
    if (content.length > MAX_FILE_SIZE) fail("TOO_LARGE", `File exceeds ${MAX_FILE_SIZE} bytes.`);
    const id = randomId("file");
    const vis = data.visibility === "public" ? "public" : "private";
    await sql`
      insert into files (id, owner_id, repository_id, parent_id, name, original_name, kind, mime_type, size_bytes, sha256, visibility, status, content_text)
      values (${id}, ${context.userId}, ${data.repositoryId ?? null}, ${data.parentId ?? null}, ${name}, ${name}, ${"file"}, ${guessMime(name)}, ${content.length}, ${sha256Hex(content)}, ${vis}, ${"complete"}, ${content})
    `;
    return { id };
  });

export const beginUpload = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((d: {
    name: string; size: number; mime?: string; repositoryId?: string | null; parentId?: string | null; visibility?: string;
  }) => d)
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await requireActiveProfile(sql, context.userId);
    if (!rateLimit(`up:${context.userId}`, 40, 60_000)) fail("RATE", "Upload rate limit reached.");
    if (data.size > MAX_FILE_SIZE) fail("TOO_LARGE", `Maximum file size is ${MAX_FILE_SIZE} bytes.`);
    const name = sanitizeFilename(data.name);
    const id = randomId("file");
    const vis = data.visibility === "public" ? "public" : "private";
    await sql`
      insert into files (id, owner_id, repository_id, parent_id, name, original_name, kind, mime_type, size_bytes, visibility, status)
      values (${id}, ${context.userId}, ${data.repositoryId ?? null}, ${data.parentId ?? null}, ${name}, ${name}, ${"file"}, ${data.mime || guessMime(name)}, ${data.size}, ${vis}, ${"uploading"})
    `;
    return { id, chunkSize: MAX_CHUNK_SIZE, maxFileSize: MAX_FILE_SIZE };
  });

export const uploadChunk = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((d: { fileId: string; index: number; data: string }) => d)
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await requireActiveProfile(sql, context.userId);
    const file = await sql<{ id: string; status: string }>`
      select id, status from files where id = ${data.fileId} and owner_id = ${context.userId}
    `;
    if (!file[0] || file[0].status === "failed") fail("NOT_FOUND", "Upload session not found.");
    const raw = Buffer.from(data.data, "base64");
    if (raw.length > MAX_CHUNK_SIZE + 16) fail("TOO_LARGE", "Chunk too large.");
    await sql`
      insert into file_chunks (file_id, chunk_index, chunk_size, data)
      values (${data.fileId}, ${data.index}, ${raw.length}, ${data.data})
      on conflict (file_id, chunk_index) do update set chunk_size = excluded.chunk_size, data = excluded.data
    `;
    return { ok: true, index: data.index, size: raw.length };
  });

export const completeUpload = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((d: { fileId: string; sha256?: string }) => d)
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await requireActiveProfile(sql, context.userId);
    const file = await sql<{ id: string; size_bytes: number; repository_id: string | null }>`
      select id, size_bytes, repository_id from files where id = ${data.fileId} and owner_id = ${context.userId}
    `;
    if (!file[0]) fail("NOT_FOUND", "File not found.");
    const chunks = await sql<{ chunk_index: number; chunk_size: number; data: string }>`
      select chunk_index, chunk_size, data from file_chunks where file_id = ${data.fileId} order by chunk_index asc
    `;
    const total = chunks.reduce((s, c) => s + c.chunk_size, 0);
    if (file[0].size_bytes > 0 && total !== file[0].size_bytes) {
      await sql`delete from file_chunks where file_id = ${data.fileId}`;
      await sql`update files set status = ${"failed"} where id = ${data.fileId}`;
      fail("CORRUPT", "Upload incomplete. File was not saved.");
    }
    const buf = Buffer.concat(chunks.map((c) => Buffer.from(c.data, "base64")));
    const hash = sha256Hex(buf);
    if (data.sha256 && data.sha256 !== hash) {
      await sql`delete from file_chunks where file_id = ${data.fileId}`;
      await sql`update files set status = ${"failed"} where id = ${data.fileId}`;
      fail("CORRUPT", "Integrity check failed. File was not saved.");
    }
    const nameRow = await sql<{ name: string }>`select name from files where id = ${data.fileId}`;
    const ext = extOf(nameRow[0]?.name ?? "");
    let contentText: string | null = null;
    if (LANGUAGE_BY_EXT[ext] || ext === "txt" || ext === "md" || ext === "json") {
      if (buf.length <= MAX_TEXT_FILE) contentText = buf.toString("utf8");
    }
    await sql`
      update files set status = ${"complete"}, sha256 = ${hash}, size_bytes = ${buf.length}, content_text = ${contentText}, updated_at = now()
      where id = ${data.fileId}
    `;
    if (file[0].repository_id) {
      await sql`update repositories set updated_at = now() where id = ${file[0].repository_id}`;
    }
    return { id: data.fileId, sha256: hash, size: buf.length };
  });

export const abortUpload = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((d: { fileId: string }) => d)
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await sql`delete from file_chunks where file_id = ${data.fileId}`;
    await sql`delete from files where id = ${data.fileId} and owner_id = ${context.userId} and status = ${"uploading"}`;
    return { ok: true };
  });

export const listMyFiles = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((d: { parentId?: string | null; q?: string }) => d)
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await requireActiveProfile(sql, context.userId);
    const parent = data.parentId ?? null;
    const q = data.q?.trim();
    if (q) {
      const like = `%${q.replace(/%/g, "")}%`;
      return sql<{
        id: string; name: string; kind: string; size_bytes: number; mime_type: string;
        visibility: string; download_count: number; updated_at: string; parent_id: string | null;
      }>`
        select id, name, kind, size_bytes, mime_type, visibility, download_count, updated_at, parent_id
        from files
        where owner_id = ${context.userId} and repository_id is null and name ilike ${like}
        order by kind desc, updated_at desc
        limit 80
      `;
    }
    return parent
      ? await sql<{
          id: string; name: string; kind: string; size_bytes: number; mime_type: string;
          visibility: string; download_count: number; updated_at: string; parent_id: string | null;
        }>`
          select id, name, kind, size_bytes, mime_type, visibility, download_count, updated_at, parent_id
          from files
          where owner_id = ${context.userId} and repository_id is null and parent_id = ${parent}
          order by kind desc, name asc
        `
      : await sql<{
          id: string; name: string; kind: string; size_bytes: number; mime_type: string;
          visibility: string; download_count: number; updated_at: string; parent_id: string | null;
        }>`
          select id, name, kind, size_bytes, mime_type, visibility, download_count, updated_at, parent_id
          from files
          where owner_id = ${context.userId} and repository_id is null and parent_id is null
          order by kind desc, name asc
        `;
  });

export const getFile = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((d: { id: string }) => d)
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await requireActiveProfile(sql, context.userId);
    const rows = await sql<{
      id: string; owner_id: string; repository_id: string | null; parent_id: string | null;
      name: string; original_name: string; kind: string; mime_type: string; size_bytes: number;
      sha256: string | null; visibility: string; download_count: number; status: string;
      content_text: string | null; created_at: string; updated_at: string;
    }>`select * from files where id = ${data.id} limit 1`;
    const file = rows[0];
    if (!file) fail("NOT_FOUND", "File not found.");
    const allowed = await canReadResource(sql, {
      ownerId: file.owner_id,
      visibility: file.visibility,
      viewerId: context.userId,
    });
    if (!allowed) fail("FORBIDDEN", "You cannot view this file.");
    return { ...file, is_owner: file.owner_id === context.userId };
  });

export const getPublicFile = createServerFn({ method: "POST" })
  .validator((d: { id: string }) => d)
  .handler(async ({ data }) => {
    const sql = await getSql();
    const rows = await sql<{
      id: string; name: string; size_bytes: number; mime_type: string; visibility: string; download_count: number;
    }>`
      select id, name, size_bytes, mime_type, visibility, download_count
      from files where id = ${data.id} and visibility = ${"public"} and kind = ${"file"} and status = ${"complete"}
      limit 1
    `;
    if (!rows[0]) fail("NOT_FOUND", "File not found.");
    return rows[0];
  });

export const renameNode = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((d: { id: string; name: string }) => d)
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await requireActiveProfile(sql, context.userId);
    const name = sanitizeFilename(data.name);
    await sql`
      update files set name = ${name}, original_name = ${name}, updated_at = now()
      where id = ${data.id} and owner_id = ${context.userId}
    `;
    return { ok: true, name };
  });

export const moveNode = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((d: { id: string; parentId: string | null }) => d)
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await requireActiveProfile(sql, context.userId);
    if (data.parentId === data.id) fail("INVALID", "Cannot move a folder into itself.");
    await sql`
      update files set parent_id = ${data.parentId}, updated_at = now()
      where id = ${data.id} and owner_id = ${context.userId}
    `;
    return { ok: true };
  });

export const deleteNode = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((d: { id: string }) => d)
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await requireActiveProfile(sql, context.userId);
    const node = await sql<{ id: string; kind: string }>`
      select id, kind from files where id = ${data.id} and owner_id = ${context.userId}
    `;
    if (!node[0]) fail("NOT_FOUND", "Not found.");
    const ids = [data.id];
    if (node[0].kind === "folder") {
      const children = await sql<{ id: string }>`
        select id from files where parent_id = ${data.id} and owner_id = ${context.userId}
      `;
      for (const c of children) ids.push(c.id);
    }
    for (const id of ids) {
      await sql`delete from file_chunks where file_id = ${id}`;
      await sql`delete from files where id = ${id} and owner_id = ${context.userId}`;
    }
    return { ok: true };
  });

export const setFileVisibility = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((d: { id: string; visibility: "public" | "private" }) => d)
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await requireActiveProfile(sql, context.userId);
    await sql`
      update files set visibility = ${data.visibility}, updated_at = now()
      where id = ${data.id} and owner_id = ${context.userId}
    `;
    return { ok: true };
  });

export const saveTextFile = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((d: { id: string; content: string }) => d)
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await requireActiveProfile(sql, context.userId);
    const content = data.content.slice(0, MAX_TEXT_FILE);
    await sql`
      update files
      set content_text = ${content}, size_bytes = ${content.length}, sha256 = ${sha256Hex(content)}, updated_at = now()
      where id = ${data.id} and owner_id = ${context.userId}
    `;
    return { ok: true };
  });

export const toggleStar = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((d: { type: "repo" | "file" | "app"; id: string }) => d)
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await requireActiveProfile(sql, context.userId);
    const existing = await sql<{ c: number }>`
      select count(*)::int as c from stars
      where user_id = ${context.userId} and resource_type = ${data.type} and resource_id = ${data.id}
    `;
    if ((existing[0]?.c ?? 0) > 0) {
      await sql`delete from stars where user_id = ${context.userId} and resource_type = ${data.type} and resource_id = ${data.id}`;
      if (data.type === "repo") {
        await sql`update repositories set stars_count = greatest(stars_count - 1, 0) where id = ${data.id}`;
      }
      return { starred: false };
    }
    await sql`
      insert into stars (user_id, resource_type, resource_id)
      values (${context.userId}, ${data.type}, ${data.id})
    `;
    if (data.type === "repo") {
      await sql`update repositories set stars_count = stars_count + 1 where id = ${data.id}`;
    }
    return { starred: true };
  });

export const rateResource = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((d: { type: "repo" | "file" | "app"; id: string; stars: number; review?: string }) => d)
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await requireActiveProfile(sql, context.userId);
    const stars = Math.min(5, Math.max(1, Math.round(data.stars)));
    if (!rateLimit(`rate:${context.userId}`, 30, 60_000)) fail("RATE", "Slow down.");
    if (data.type === "repo") {
      const repo = await sql<{ visibility: string }>`select visibility from repositories where id = ${data.id}`;
      if (!repo[0] || repo[0].visibility !== "public") fail("FORBIDDEN", "Only public items can be rated.");
    }
    if (data.type === "app") {
      const app = await sql<{ visibility: string }>`select visibility from app_projects where id = ${data.id}`;
      if (!app[0] || app[0].visibility !== "public") fail("FORBIDDEN", "Only public items can be rated.");
    }
    const prev = await sql<{ stars: number }>`
      select stars from ratings where user_id = ${context.userId} and resource_type = ${data.type} and resource_id = ${data.id}
    `;
    const review = (data.review ?? "").slice(0, 500);
    if (prev[0]) {
      await sql`
        update ratings set stars = ${stars}, review = ${review}, updated_at = now()
        where user_id = ${context.userId} and resource_type = ${data.type} and resource_id = ${data.id}
      `;
      if (data.type === "repo") {
        await sql`update repositories set rating_sum = rating_sum - ${prev[0].stars} + ${stars} where id = ${data.id}`;
      }
    } else {
      await sql`
        insert into ratings (user_id, resource_type, resource_id, stars, review)
        values (${context.userId}, ${data.type}, ${data.id}, ${stars}, ${review})
      `;
      if (data.type === "repo") {
        await sql`update repositories set rating_sum = rating_sum + ${stars}, rating_count = rating_count + 1 where id = ${data.id}`;
      }
    }
    return { ok: true, stars };
  });

export const createShare = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((d: {
    resourceType: "file" | "repo" | "app"; resourceId: string;
    permission: "view" | "download" | "view_download"; ttlSeconds: number; maxUses?: number | null;
  }) => d)
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await requireActiveProfile(sql, context.userId);
    if (!rateLimit(`share:${context.userId}`, 30, 60_000)) fail("RATE", "Too many share codes.");
    const ttl = Math.min(24 * 3600, Math.max(60, data.ttlSeconds));
    const token = randomToken();
    const id = randomId("shr");
    const expires = new Date(Date.now() + ttl * 1000).toISOString();
    await sql`
      insert into share_tokens (id, token_hash, token_prefix, resource_type, resource_id, owner_id, permission, expires_at, max_uses)
      values (${id}, ${hashToken(token)}, ${token.slice(0, 4)}, ${data.resourceType}, ${data.resourceId}, ${context.userId}, ${data.permission}, ${expires}, ${data.maxUses ?? null})
    `;
    return { id, token, expiresAt: expires, permission: data.permission };
  });

export const listMyShares = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const sql = await getSql();
    await requireActiveProfile(sql, context.userId);
    return sql<{
      id: string; token_prefix: string; resource_type: string; resource_id: string;
      permission: string; created_at: string; expires_at: string; revoked_at: string | null;
      used_count: number; max_uses: number | null;
    }>`
      select id, token_prefix, resource_type, resource_id, permission, created_at, expires_at, revoked_at, used_count, max_uses
      from share_tokens where owner_id = ${context.userId}
      order by created_at desc limit 50
    `;
  });

export const revokeShare = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((d: { id: string }) => d)
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await requireActiveProfile(sql, context.userId);
    await sql`
      update share_tokens set revoked_at = now()
      where id = ${data.id} and owner_id = ${context.userId} and revoked_at is null
    `;
    return { ok: true };
  });

export const peekShare = createServerFn({ method: "POST" })
  .validator((d: { token: string }) => d)
  .handler(async ({ data }) => {
    const sql = await getSql();
    if (!rateLimit(`peek:${data.token.slice(0, 8)}`, 20, 60_000)) {
      return { ok: false as const, code: "RATE", message: "Too many attempts." };
    }
    const hash = hashToken(data.token.trim());
    const rows = await sql<{
      id: string; resource_type: string; resource_id: string; permission: string;
      expires_at: string; revoked_at: string | null; used_count: number; max_uses: number | null;
    }>`select * from share_tokens where token_hash = ${hash} limit 1`;
    const row = rows[0];
    if (!row) return { ok: false as const, code: "INVALID", message: "Invalid share code." };
    if (row.revoked_at) return { ok: false as const, code: "REVOKED", message: "This share link is no longer available." };
    if (new Date(row.expires_at).getTime() <= Date.now()) {
      return { ok: false as const, code: "EXPIRED", message: "This share link has expired." };
    }
    if (row.max_uses != null && row.used_count >= row.max_uses) {
      return { ok: false as const, code: "LIMIT", message: "This share link has reached its use limit." };
    }
    let title = "Shared item";
    let size: number | null = null;
    if (row.resource_type === "file") {
      const f = await sql<{ name: string; size_bytes: number }>`select name, size_bytes from files where id = ${row.resource_id}`;
      if (!f[0]) return { ok: false as const, code: "MISSING", message: "The shared file no longer exists." };
      title = f[0].name;
      size = f[0].size_bytes;
    } else if (row.resource_type === "repo") {
      const r = await sql<{ name: string }>`select name from repositories where id = ${row.resource_id}`;
      if (!r[0]) return { ok: false as const, code: "MISSING", message: "The shared repository no longer exists." };
      title = r[0].name;
    } else if (row.resource_type === "app") {
      const a = await sql<{ name: string }>`select name from app_projects where id = ${row.resource_id}`;
      if (!a[0]) return { ok: false as const, code: "MISSING", message: "The shared app no longer exists." };
      title = a[0].name;
    }
    return {
      ok: true as const,
      code: "OK",
      message: "",
      id: row.id,
      resourceType: row.resource_type,
      resourceId: row.resource_id,
      permission: row.permission,
      expiresAt: row.expires_at,
      title,
      size,
      serverNow: new Date().toISOString(),
    };
  });

export const consumeShare = createServerFn({ method: "POST" })
  .validator((d: { token: string }) => d)
  .handler(async ({ data }) => {
    const sql = await getSql();
    const peeked = await peekShare({ data: { token: data.token } });
    if (!peeked.ok) return peeked;
    await sql`
      update share_tokens set used_count = used_count + 1
      where id = ${peeked.id} and revoked_at is null and expires_at > now()
    `;
    return peeked;
  });

export const discover = createServerFn({ method: "POST" })
  .validator((d: { q?: string; kind?: "all" | "repos" | "files" | "apps" | "people"; sort?: string; page?: number }) => d)
  .handler(async ({ data }) => {
    const sql = await getSql();
    const q = (data.q ?? "").trim().replace(/%/g, "").slice(0, 80);
    const like = q ? `%${q}%` : "%";
    const page = Math.max(0, data.page ?? 0);
    const sort = data.sort ?? "newest";
    const kind = data.kind ?? "all";
    const repos =
      kind === "all" || kind === "repos"
        ? sort === "stars"
          ? await sql<{
              id: string; name: string; slug: string; description: string; stars_count: number;
              downloads_count: number; rating_sum: number; rating_count: number; updated_at: string; owner_username: string;
            }>`
              select r.id, r.name, r.slug, r.description, r.stars_count, r.downloads_count,
                     r.rating_sum, r.rating_count, r.updated_at, p.username as owner_username
              from repositories r join profiles p on p.user_id = r.owner_id
              where r.visibility = ${"public"} and (r.name ilike ${like} or r.description ilike ${like} or p.username ilike ${like})
              order by r.stars_count desc limit 24 offset ${page * 24}
            `
          : await sql<{
              id: string; name: string; slug: string; description: string; stars_count: number;
              downloads_count: number; rating_sum: number; rating_count: number; updated_at: string; owner_username: string;
            }>`
              select r.id, r.name, r.slug, r.description, r.stars_count, r.downloads_count,
                     r.rating_sum, r.rating_count, r.updated_at, p.username as owner_username
              from repositories r join profiles p on p.user_id = r.owner_id
              where r.visibility = ${"public"} and (r.name ilike ${like} or r.description ilike ${like} or p.username ilike ${like})
              order by r.updated_at desc limit 24 offset ${page * 24}
            `
        : [];
    const files =
      kind === "all" || kind === "files"
        ? await sql<{
            id: string; name: string; size_bytes: number; mime_type: string; download_count: number; updated_at: string;
          }>`
            select id, name, size_bytes, mime_type, download_count, updated_at
            from files
            where visibility = ${"public"} and kind = ${"file"} and name ilike ${like}
            order by updated_at desc
            limit 24 offset ${page * 24}
          `
        : [];
    const apps =
      kind === "all" || kind === "apps"
        ? await sql<{
            id: string; name: string; slug: string; description: string; version: string; category: string;
            icon_data: string | null; updated_at: string; owner_username: string;
          }>`
            select a.id, a.name, a.slug, a.description, a.version, a.category, a.icon_data, a.updated_at, p.username as owner_username
            from app_projects a
            join profiles p on p.user_id = a.owner_id
            where a.visibility = ${"public"} and a.status in (${"published"}, ${"ready"})
              and (a.name ilike ${like} or a.description ilike ${like})
            order by a.updated_at desc
            limit 24 offset ${page * 24}
          `
        : [];
    const people =
      kind === "people"
        ? await sql<{ username: string; display_name: string; bio: string; avatar_data: string | null }>`
            select username, display_name, bio, avatar_data from profiles
            where deleted_at is null and (username ilike ${like} or display_name ilike ${like})
            order by created_at desc limit 24
          `
        : [];
    return { repos, files, apps, people };
  });

export const getPublicProfile = createServerFn({ method: "POST" })
  .validator((d: { username: string }) => d)
  .handler(async ({ data }) => {
    const sql = await getSql();
    const rows = await sql<ProfileRow>`
      select * from profiles where username = ${data.username} and deleted_at is null limit 1
    `;
    const profile = rows[0];
    if (!profile) fail("NOT_FOUND", "User not found.");
    const repos = await sql<{
      id: string; name: string; slug: string; description: string; stars_count: number; updated_at: string;
    }>`
      select id, name, slug, description, stars_count, updated_at
      from repositories where owner_id = ${profile.user_id} and visibility = ${"public"}
      order by updated_at desc
    `;
    const files = await sql<{ id: string; name: string; size_bytes: number; updated_at: string }>`
      select id, name, size_bytes, updated_at from files
      where owner_id = ${profile.user_id} and visibility = ${"public"} and kind = ${"file"} and repository_id is null
      order by updated_at desc limit 20
    `;
    const apps = await sql<{ id: string; name: string; slug: string; version: string; icon_data: string | null }>`
      select id, name, slug, version, icon_data from app_projects
      where owner_id = ${profile.user_id} and visibility = ${"public"}
      order by updated_at desc
    `;
    return {
      username: profile.username,
      displayName: profile.display_name,
      bio: profile.bio,
      avatar: profile.avatar_data,
      createdAt: profile.created_at,
      repos,
      files,
      apps,
    };
  });

export const listIssues = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((d: { repositoryId: string }) => d)
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await requireActiveProfile(sql, context.userId);
    return sql<{
      id: string; number: number; title: string; body: string; status: string; created_at: string; author: string;
    }>`
      select i.id, i.number, i.title, i.body, i.status, i.created_at, p.username as author
      from issues i join profiles p on p.user_id = i.author_id
      where i.repository_id = ${data.repositoryId}
      order by i.number desc
    `;
  });

export const createIssue = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((d: { repositoryId: string; title: string; body?: string }) => d)
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await requireActiveProfile(sql, context.userId);
    const title = data.title.trim().slice(0, 160);
    if (!title) fail("INVALID", "Title required.");
    const n = await sql<{ n: number }>`
      select coalesce(max(number),0)::int as n from issues where repository_id = ${data.repositoryId}
    `;
    const number = (n[0]?.n ?? 0) + 1;
    const id = randomId("iss");
    await sql`
      insert into issues (id, repository_id, author_id, number, title, body)
      values (${id}, ${data.repositoryId}, ${context.userId}, ${number}, ${title}, ${(data.body ?? "").slice(0, 4000)})
    `;
    return { id, number };
  });

export const closeIssue = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((d: { id: string; status: "open" | "closed" }) => d)
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await requireActiveProfile(sql, context.userId);
    await sql`update issues set status = ${data.status} where id = ${data.id}`;
    return { ok: true };
  });

export const adminOverview = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const sql = await getSql();
    await requireAdmin(sql, context.userId);
    const [users, repos, files, storage, shares, apps, banned] = await Promise.all([
      sql<{ c: number }>`select count(*)::int as c from profiles where deleted_at is null`,
      sql<{ c: number }>`select count(*)::int as c from repositories`,
      sql<{ c: number }>`select count(*)::int as c from files where kind = ${"file"}`,
      sql<{ s: number }>`select coalesce(sum(size_bytes),0)::int as s from files`,
      sql<{ c: number }>`select count(*)::int as c from share_tokens where revoked_at is null and expires_at > now()`,
      sql<{ c: number }>`select count(*)::int as c from app_projects`,
      sql<{ c: number }>`select count(*)::int as c from profiles where banned_until is not null and banned_until > now()`,
    ]);
    return {
      users: users[0]?.c ?? 0,
      repos: repos[0]?.c ?? 0,
      files: files[0]?.c ?? 0,
      storage: storage[0]?.s ?? 0,
      shares: shares[0]?.c ?? 0,
      apps: apps[0]?.c ?? 0,
      banned: banned[0]?.c ?? 0,
    };
  });

export const adminListUsers = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((d: { q?: string }) => d)
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await requireAdmin(sql, context.userId);
    const q = `%${(data.q ?? "").replace(/%/g, "")}%`;
    return sql<{
      user_id: string; username: string; display_name: string; role: string; created_at: string;
      banned_until: string | null; banned_reason: string | null; deleted_at: string | null; email: string | null;
    }>`
      select p.user_id, p.username, p.display_name, p.role, p.created_at, p.banned_until, p.banned_reason, p.deleted_at, u.email
      from profiles p
      left join "user" u on u.id = p.user_id
      where p.username ilike ${q} or p.display_name ilike ${q} or coalesce(u.email,'') ilike ${q}
      order by p.created_at desc
      limit 100
    `;
  });

export const adminLockUser = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((d: { userId: string; minutes: number; reason?: string }) => d)
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await requireAdmin(sql, context.userId);
    if (data.userId === context.userId) fail("INVALID", "You cannot lock your own account.");
    const minutes = Math.max(1, Math.min(60 * 24 * 30, data.minutes));
    const until = new Date(Date.now() + minutes * 60_000).toISOString();
    await sql`
      update profiles
      set banned_until = ${until}, banned_reason = ${(data.reason ?? "Locked by administrator").slice(0, 200)}
      where user_id = ${data.userId}
    `;
    await logActivity(sql, context.userId, "admin.lock", "user", data.userId);
    return { ok: true, until };
  });

export const adminUnlockUser = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((d: { userId: string }) => d)
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await requireAdmin(sql, context.userId);
    await sql`update profiles set banned_until = null, banned_reason = null where user_id = ${data.userId}`;
    return { ok: true };
  });

export const adminDeleteUser = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((d: { userId: string; reason?: string }) => d)
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await requireAdmin(sql, context.userId);
    if (data.userId === context.userId) fail("INVALID", "You cannot delete your own account.");
    const auth = await sql<{ email: string | null }>`select email from "user" where id = ${data.userId}`;
    const email = auth[0]?.email?.trim().toLowerCase();
    if (email) {
      await sql`
        insert into banned_emails (email_hash, reason)
        values (${sha256Hex(email)}, ${(data.reason ?? "Account removed").slice(0, 200)})
        on conflict (email_hash) do update set reason = excluded.reason
      `;
    }
    await sql`
      update profiles
      set deleted_at = now(), banned_reason = ${(data.reason ?? "Account removed").slice(0, 200)}, role = ${"user"}
      where user_id = ${data.userId}
    `;
    await logActivity(sql, context.userId, "admin.delete", "user", data.userId);
    return { ok: true };
  });

export const adminListReports = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const sql = await getSql();
    await requireAdmin(sql, context.userId);
    return sql<{
      id: string; project_id: string; reason: string; details: string; status: string; created_at: string;
    }>`select id, project_id, reason, details, status, created_at from app_reports order by created_at desc limit 50`;
  });

export const adminHideApp = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((d: { id: string; visibility: "public" | "private" }) => d)
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await requireAdmin(sql, context.userId);
    await sql`update app_projects set visibility = ${data.visibility} where id = ${data.id}`;
    return { ok: true };
  });
