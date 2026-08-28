/**
 * MieKunz — Cloudflare Worker (D1-only, NO R2)
 * Full production-style API: auth, repos, chunked files, real share tokens + server expiry.
 * Assets (SPA) served via ASSETS binding. run_worker_first = ["/api/*"]
 */
const COOKIE = "mk_session";
const MAX_FILE_SIZE = 8 * 1024 * 1024;      // 8 MB
const CHUNK_SIZE = 512 * 1024;               // 512 KB conservative for D1
const SESSION_DAYS = 14;

function json(data, status = 200, extra = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", ...extra },
  });
}
function ok(data, extra) {
  return json({ success: true, data, error: null }, 200, extra);
}
function fail(code, message, status = 400) {
  return json({ success: false, data: null, error: { code, message } }, status);
}

function cookieSet(value, maxAge) {
  const parts = [`${COOKIE}=${value}`, "Path=/", "HttpOnly", "Secure", "SameSite=Lax"];
  if (maxAge != null) parts.push(`Max-Age=${maxAge}`);
  return parts.join("; ");
}
function cookieClear() {
  return `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;
}

async function sha256Hex(input) {
  const data = typeof input === "string" ? new TextEncoder().encode(input) : input;
  const hash = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function hashPassword(password) {
  const salt = crypto.randomUUID().replace(/-/g, "");
  const hex = await sha256Hex(`${salt}:${password}`);
  return `${salt}$${hex}`;
}

async function verifyPassword(password, stored) {
  const [salt, hex] = String(stored || "").split("$");
  if (!salt || !hex) return false;
  return (await sha256Hex(`${salt}:${password}`)) === hex;
}

function randomToken(bytes = 32) {
  const a = new Uint8Array(bytes);
  crypto.getRandomValues(a);
  return [...a].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function id() {
  return crypto.randomUUID();
}

async function ensureSchema(db) {
  // Idempotent D1 (SQLite) schema — chunked storage, real shares, sessions
  const stmts = [
    `CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      username TEXT NOT NULL UNIQUE COLLATE NOCASE,
      email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      password_hash TEXT,
      display_name TEXT,
      bio TEXT DEFAULT '',
      role TEXT NOT NULL DEFAULT 'user',
      storage_used INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    )`,
    `CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      expires_at INTEGER NOT NULL,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    )`,
    `CREATE TABLE IF NOT EXISTS repositories (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL,
      name TEXT NOT NULL,
      slug TEXT NOT NULL,
      description TEXT DEFAULT '',
      visibility TEXT NOT NULL DEFAULT 'private',
      star_count INTEGER NOT NULL DEFAULT 0,
      download_count INTEGER NOT NULL DEFAULT 0,
      rating_sum INTEGER NOT NULL DEFAULT 0,
      rating_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      UNIQUE(owner_id, slug)
    )`,
    `CREATE TABLE IF NOT EXISTS files (
      id TEXT PRIMARY KEY,
      owner_id TEXT NOT NULL,
      repository_id TEXT,
      parent_folder_id TEXT,
      name TEXT NOT NULL,
      original_name TEXT NOT NULL,
      mime_type TEXT DEFAULT 'application/octet-stream',
      size_bytes INTEGER NOT NULL DEFAULT 0,
      sha256 TEXT,
      visibility TEXT NOT NULL DEFAULT 'private',
      status TEXT NOT NULL DEFAULT 'pending',
      download_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    )`,
    `CREATE TABLE IF NOT EXISTS file_chunks (
      file_id TEXT NOT NULL,
      chunk_index INTEGER NOT NULL,
      chunk_size INTEGER NOT NULL,
      data TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      PRIMARY KEY (file_id, chunk_index)
    )`,
    `CREATE TABLE IF NOT EXISTS share_tokens (
      id TEXT PRIMARY KEY,
      resource_type TEXT NOT NULL,
      resource_id TEXT NOT NULL,
      owner_id TEXT NOT NULL,
      token_hash TEXT NOT NULL UNIQUE,
      token_prefix TEXT NOT NULL,
      permission TEXT NOT NULL DEFAULT 'view_download',
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      expires_at INTEGER NOT NULL,
      revoked_at INTEGER,
      max_uses INTEGER,
      used_count INTEGER NOT NULL DEFAULT 0
    )`,
    `CREATE TABLE IF NOT EXISTS ratings (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      resource_type TEXT NOT NULL,
      resource_id TEXT NOT NULL,
      stars INTEGER NOT NULL,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      UNIQUE(user_id, resource_type, resource_id)
    )`,
    `CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id)`,
    `CREATE INDEX IF NOT EXISTS idx_repos_owner ON repositories(owner_id)`,
    `CREATE INDEX IF NOT EXISTS idx_files_owner ON files(owner_id)`,
    `CREATE INDEX IF NOT EXISTS idx_files_repo ON files(repository_id)`,
    `CREATE INDEX IF NOT EXISTS idx_chunks_file ON file_chunks(file_id)`,
    `CREATE INDEX IF NOT EXISTS idx_share_expires ON share_tokens(expires_at)`,
    `CREATE INDEX IF NOT EXISTS idx_share_prefix ON share_tokens(token_prefix)`,
  ];
  for (const s of stmts) {
    await db.prepare(s).run();
  }
}

async function getUserFromSession(db, request) {
  const raw = request.headers.get("Cookie") || "";
  const m = raw.match(new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]+)`));
  if (!m) return null;
  const token = m[1];
  const row = await db.prepare("SELECT user_id, expires_at FROM sessions WHERE token = ?").bind(token).first();
  if (!row || row.expires_at < Date.now()) {
    if (row) await db.prepare("DELETE FROM sessions WHERE token = ?").bind(token).run();
    return null;
  }
  const user = await db.prepare("SELECT id, username, email, role, display_name, storage_used, created_at FROM users WHERE id = ?").bind(row.user_id).first();
  return user || null;
}

async function requireUser(db, request) {
  const user = await getUserFromSession(db, request);
  if (!user) throw { code: "UNAUTHORIZED", message: "Login required.", status: 401 };
  return user;
}

async function bootstrapAdmin(db, env) {
  if (!env.ADMIN_EMAIL) return;
  const email = String(env.ADMIN_EMAIL).toLowerCase().trim();
  const existing = await db.prepare("SELECT id, role FROM users WHERE email = ?").bind(email).first();
  if (existing) {
    if (existing.role !== "admin") {
      await db.prepare("UPDATE users SET role = 'admin' WHERE id = ?").bind(existing.id).run();
    }
    return;
  }
  if (!env.ADMIN_PASSWORD) return;
  const hash = await hashPassword(String(env.ADMIN_PASSWORD));
  const uid = id();
  const username = "admin_" + (await sha256Hex(email)).slice(0, 8);
  await db.prepare(
    "INSERT INTO users (id, username, email, password_hash, display_name, role) VALUES (?, ?, ?, ?, ?, 'admin')"
  ).bind(uid, username, email, hash, "Administrator").run();
}

async function handleApi(request, env) {
  const url = new URL(request.url);
  const path = url.pathname;
  const db = env.DB1;
  if (!db) return fail("NO_D1", "D1 binding DB1 is not configured. Run wrangler d1 create + update wrangler.toml.", 503);

  await ensureSchema(db);
  await bootstrapAdmin(db, env);

  // ---------- Health ----------
  if (path === "/api/health") {
    return ok({ name: "MieKunz", storage: "D1-chunked", maxFileSize: MAX_FILE_SIZE, chunkSize: CHUNK_SIZE });
  }

  // ---------- Auth ----------
  if (path === "/api/auth/register" && request.method === "POST") {
    const body = await request.json().catch(() => ({}));
    const username = String(body.username || "").trim().toLowerCase();
    const email = String(body.email || "").trim().toLowerCase();
    const password = String(body.password || "");
    if (!/^[a-z0-9_]{3,24}$/.test(username)) return fail("INVALID_USERNAME", "Username 3-24 chars, a-z 0-9 _");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail("INVALID_EMAIL", "Invalid email");
    if (password.length < 8) return fail("WEAK_PASSWORD", "Password min 8 characters");
    const exists = await db.prepare("SELECT id FROM users WHERE email = ? OR username = ?").bind(email, username).first();
    if (exists) return fail("DUPLICATE", "Email or username already taken", 409);
    const uid = id();
    const hash = await hashPassword(password);
    await db.prepare(
      "INSERT INTO users (id, username, email, password_hash, display_name) VALUES (?, ?, ?, ?, ?)"
    ).bind(uid, username, email, hash, body.display_name || username).run();
    const token = randomToken(32);
    const expires = Date.now() + SESSION_DAYS * 86400 * 1000;
    await db.prepare("INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)").bind(token, uid, expires).run();
    return ok({ user: { id: uid, username, email, role: "user" } }, { "Set-Cookie": cookieSet(token, SESSION_DAYS * 86400) });
  }

  if (path === "/api/auth/login" && request.method === "POST") {
    const body = await request.json().catch(() => ({}));
    const email = String(body.email || "").trim().toLowerCase();
    const password = String(body.password || "");
    const user = await db.prepare("SELECT * FROM users WHERE email = ?").bind(email).first();
    if (!user || !(await verifyPassword(password, user.password_hash))) {
      return fail("INVALID_CREDENTIALS", "Invalid email or password", 401);
    }
    const token = randomToken(32);
    const expires = Date.now() + SESSION_DAYS * 86400 * 1000;
    await db.prepare("INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)").bind(token, user.id, expires).run();
    return ok(
      { user: { id: user.id, username: user.username, email: user.email, role: user.role, display_name: user.display_name } },
      { "Set-Cookie": cookieSet(token, SESSION_DAYS * 86400) }
    );
  }

  if (path === "/api/auth/logout" && request.method === "POST") {
    const raw = request.headers.get("Cookie") || "";
    const m = raw.match(new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]+)`));
    if (m) await db.prepare("DELETE FROM sessions WHERE token = ?").bind(m[1]).run();
    return ok({ loggedOut: true }, { "Set-Cookie": cookieClear() });
  }

  if (path === "/api/auth/me" || path === "/api/cf/me") {
    const user = await getUserFromSession(db, request);
    if (!user) return fail("UNAUTHORIZED", "Not logged in", 401);
    const repos = await db.prepare("SELECT COUNT(*) AS n FROM repositories WHERE owner_id = ?").bind(user.id).first();
    const files = await db.prepare("SELECT COUNT(*) AS n FROM files WHERE owner_id = ? AND status = 'ready'").bind(user.id).first();
    const shares = await db.prepare("SELECT COUNT(*) AS n FROM share_tokens WHERE owner_id = ? AND (revoked_at IS NULL) AND expires_at > ?").bind(user.id, Date.now()).first();
    return ok({
      user,
      stats: { repos: repos?.n ?? 0, files: files?.n ?? 0, shares: shares?.n ?? 0, storageUsed: user.storage_used },
    });
  }

  // ---------- Repositories ----------
  if (path === "/api/repos" && request.method === "GET") {
    const user = await getUserFromSession(db, request);
    const mine = url.searchParams.get("mine") === "1";
    if (mine) {
      if (!user) return fail("UNAUTHORIZED", "Login required", 401);
      const rows = await db.prepare("SELECT * FROM repositories WHERE owner_id = ? ORDER BY updated_at DESC").bind(user.id).all();
      return ok({ repositories: rows.results || [] });
    }
    const rows = await db.prepare("SELECT * FROM repositories WHERE visibility = 'public' ORDER BY updated_at DESC LIMIT 50").all();
    return ok({ repositories: rows.results || [] });
  }

  if (path === "/api/repos" && request.method === "POST") {
    const user = await requireUser(db, request);
    const body = await request.json().catch(() => ({}));
    const name = String(body.name || "").trim();
    if (!name || name.length > 64) return fail("INVALID_NAME", "Repository name required (max 64)");
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "repo";
    const visibility = body.visibility === "public" ? "public" : "private";
    const rid = id();
    try {
      await db.prepare(
        "INSERT INTO repositories (id, owner_id, name, slug, description, visibility) VALUES (?, ?, ?, ?, ?, ?)"
      ).bind(rid, user.id, name, slug, String(body.description || ""), visibility).run();
    } catch (e) {
      return fail("DUPLICATE_SLUG", "You already have a repository with this name", 409);
    }
    return ok({ id: rid, name, slug, visibility });
  }

  if (path.startsWith("/api/repos/") && request.method === "GET") {
    const rid = path.split("/")[3];
    const repo = await db.prepare("SELECT * FROM repositories WHERE id = ?").bind(rid).first();
    if (!repo) return fail("NOT_FOUND", "Repository not found", 404);
    const user = await getUserFromSession(db, request);
    if (repo.visibility === "private" && (!user || (user.id !== repo.owner_id && user.role !== "admin"))) {
      return fail("FORBIDDEN", "Private repository", 403);
    }
    const files = await db.prepare("SELECT id, name, original_name, mime_type, size_bytes, visibility, download_count, status, created_at FROM files WHERE repository_id = ? AND status = 'ready' ORDER BY name").bind(rid).all();
    return ok({ repository: repo, files: files.results || [] });
  }

  // ---------- Files (chunked) ----------
  if (path === "/api/files/upload" && request.method === "POST") {
    const user = await requireUser(db, request);
    const body = await request.json().catch(() => ({}));
    const name = String(body.name || body.original_name || "file").slice(0, 255);
    const original_name = String(body.original_name || name).slice(0, 255);
    const mime = String(body.mime_type || body.mime || "application/octet-stream");
    const b64 = String(body.data || body.content || "");
    const repository_id = body.repository_id || null;

    // base64 → bytes
    let binary;
    try {
      const raw = atob(b64.includes(",") ? b64.split(",")[1] : b64);
      binary = new Uint8Array(raw.length);
      for (let i = 0; i < raw.length; i++) binary[i] = raw.charCodeAt(i);
    } catch {
      return fail("INVALID_DATA", "Invalid base64 file data");
    }
    if (binary.byteLength > MAX_FILE_SIZE) {
      return fail("FILE_TOO_LARGE", `Max file size is ${MAX_FILE_SIZE} bytes`, 413);
    }
    if (binary.byteLength === 0) return fail("EMPTY_FILE", "File is empty");

    const fileId = id();
    const sha = await sha256Hex(binary.buffer);
    await db.prepare(
      `INSERT INTO files (id, owner_id, repository_id, name, original_name, mime_type, size_bytes, sha256, status, visibility)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)`
    ).bind(fileId, user.id, repository_id, name, original_name, mime, binary.byteLength, sha, body.visibility === "public" ? "public" : "private").run();

    // Chunk and store
    let offset = 0;
    let index = 0;
    while (offset < binary.byteLength) {
      const end = Math.min(offset + CHUNK_SIZE, binary.byteLength);
      const slice = binary.subarray(offset, end);
      // Store as base64 in TEXT column (D1 BLOB support varies; TEXT is reliable)
      let chunkB64 = "";
      for (let i = 0; i < slice.length; i++) chunkB64 += String.fromCharCode(slice[i]);
      chunkB64 = btoa(chunkB64);
      await db.prepare(
        "INSERT INTO file_chunks (file_id, chunk_index, chunk_size, data) VALUES (?, ?, ?, ?)"
      ).bind(fileId, index, slice.length, chunkB64).run();
      offset = end;
      index++;
    }

    await db.prepare("UPDATE files SET status = 'ready' WHERE id = ?").bind(fileId).run();
    await db.prepare("UPDATE users SET storage_used = storage_used + ? WHERE id = ?").bind(binary.byteLength, user.id).run();

    return ok({
      id: fileId,
      name,
      original_name,
      size_bytes: binary.byteLength,
      sha256: sha,
      chunks: index,
    });
  }

  if (path.startsWith("/api/files/") && path.endsWith("/download") && request.method === "GET") {
    const fileId = path.split("/")[3];
    const file = await db.prepare("SELECT * FROM files WHERE id = ? AND status = 'ready'").bind(fileId).first();
    if (!file) return fail("NOT_FOUND", "File not found", 404);
    const user = await getUserFromSession(db, request);
    if (file.visibility === "private" && (!user || (user.id !== file.owner_id && user.role !== "admin"))) {
      return fail("FORBIDDEN", "Private file", 403);
    }
    const chunks = await db.prepare("SELECT chunk_index, data FROM file_chunks WHERE file_id = ? ORDER BY chunk_index ASC").bind(fileId).all();
    if (!chunks.results || chunks.results.length === 0) return fail("CORRUPT", "Missing chunks", 500);

    // Reconstruct
    const parts = [];
    let total = 0;
    for (const c of chunks.results) {
      const bin = atob(c.data);
      const arr = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
      parts.push(arr);
      total += arr.length;
    }
    const out = new Uint8Array(total);
    let pos = 0;
    for (const p of parts) {
      out.set(p, pos);
      pos += p.length;
    }

    await db.prepare("UPDATE files SET download_count = download_count + 1 WHERE id = ?").bind(fileId).run();

    return new Response(out, {
      status: 200,
      headers: {
        "Content-Type": file.mime_type || "application/octet-stream",
        "Content-Disposition": `attachment; filename="${file.original_name.replace(/"/g, "")}"`,
        "Content-Length": String(out.byteLength),
        "X-Content-SHA256": file.sha256 || "",
      },
    });
  }

  if (path === "/api/files" && request.method === "GET") {
    const user = await requireUser(db, request);
    const rows = await db.prepare(
      "SELECT id, name, original_name, mime_type, size_bytes, visibility, download_count, status, repository_id, created_at FROM files WHERE owner_id = ? AND status = 'ready' ORDER BY updated_at DESC"
    ).bind(user.id).all();
    return ok({ files: rows.results || [] });
  }

  // ---------- Share (real tokens + server expiry) ----------
  if (path === "/api/share" && request.method === "POST") {
    const user = await requireUser(db, request);
    const body = await request.json().catch(() => ({}));
    const resource_type = body.resource_type === "repository" ? "repository" : "file";
    const resource_id = String(body.resource_id || "");
    if (!resource_id) return fail("MISSING_RESOURCE", "resource_id required");

    // Ownership check
    if (resource_type === "file") {
      const f = await db.prepare("SELECT owner_id FROM files WHERE id = ?").bind(resource_id).first();
      if (!f || f.owner_id !== user.id) return fail("FORBIDDEN", "Not your file", 403);
    } else {
      const r = await db.prepare("SELECT owner_id FROM repositories WHERE id = ?").bind(resource_id).first();
      if (!r || r.owner_id !== user.id) return fail("FORBIDDEN", "Not your repository", 403);
    }

    const seconds = Math.min(7 * 86400, Math.max(60, Number(body.seconds || body.minutes * 60 || 300)));
    const permission = ["view", "view_download", "download"].includes(body.permission) ? body.permission : "view_download";
    const rawToken = randomToken(24); // long enough, not sequential
    const tokenHash = await sha256Hex(rawToken);
    const prefix = rawToken.slice(0, 8);
    const sid = id();
    const expires_at = Date.now() + seconds * 1000;

    await db.prepare(
      `INSERT INTO share_tokens (id, resource_type, resource_id, owner_id, token_hash, token_prefix, permission, expires_at, max_uses)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(sid, resource_type, resource_id, user.id, tokenHash, prefix, permission, expires_at, body.max_uses || null).run();

    return ok({
      id: sid,
      token: rawToken,
      token_prefix: prefix,
      expires_at,
      expires_in_seconds: seconds,
      permission,
      share_url: `${url.origin}/share/${rawToken}`,
    });
  }

  if (path.startsWith("/api/share/") && request.method === "GET") {
    const rawToken = path.split("/")[3];
    if (!rawToken || rawToken.length < 16) return fail("INVALID_TOKEN", "Invalid share code");
    const tokenHash = await sha256Hex(rawToken);
    const share = await db.prepare("SELECT * FROM share_tokens WHERE token_hash = ?").bind(tokenHash).first();
    if (!share) return fail("INVALID_TOKEN", "Invalid share code", 404);

    // Server-side expiry (authoritative)
    if (share.revoked_at) return fail("REVOKED", "This share link is no longer available.", 410);
    if (Date.now() >= share.expires_at) return fail("EXPIRED", "This share link has expired.", 410);
    if (share.max_uses != null && share.used_count >= share.max_uses) return fail("MAX_USES", "Share use limit reached.", 410);

    await db.prepare("UPDATE share_tokens SET used_count = used_count + 1 WHERE id = ?").bind(share.id).run();

    let resource = null;
    if (share.resource_type === "file") {
      resource = await db.prepare("SELECT id, name, original_name, mime_type, size_bytes, download_count FROM files WHERE id = ? AND status = 'ready'").bind(share.resource_id).first();
    } else {
      resource = await db.prepare("SELECT id, name, slug, description, visibility FROM repositories WHERE id = ?").bind(share.resource_id).first();
    }
    if (!resource) return fail("RESOURCE_GONE", "Shared resource no longer exists", 404);

    return ok({
      share: {
        id: share.id,
        resource_type: share.resource_type,
        permission: share.permission,
        expires_at: share.expires_at,
        remaining_ms: Math.max(0, share.expires_at - Date.now()),
      },
      resource,
    });
  }

  if (path.startsWith("/api/share/") && path.endsWith("/revoke") && request.method === "POST") {
    const user = await requireUser(db, request);
    const sid = path.split("/")[3];
    const share = await db.prepare("SELECT * FROM share_tokens WHERE id = ?").bind(sid).first();
    if (!share || share.owner_id !== user.id) return fail("FORBIDDEN", "Not your share", 403);
    await db.prepare("UPDATE share_tokens SET revoked_at = ? WHERE id = ?").bind(Date.now(), sid).run();
    return ok({ revoked: true });
  }

  // ---------- Discover (public) ----------
  if (path === "/api/discover" && request.method === "GET") {
    const q = (url.searchParams.get("q") || "").trim().toLowerCase();
    let repos, files;
    if (q) {
      repos = await db.prepare("SELECT id, name, slug, description, star_count, download_count, rating_sum, rating_count, updated_at FROM repositories WHERE visibility = 'public' AND (lower(name) LIKE ? OR lower(description) LIKE ?) ORDER BY updated_at DESC LIMIT 30")
        .bind(`%${q}%`, `%${q}%`).all();
      files = await db.prepare("SELECT id, name, original_name, size_bytes, mime_type, download_count, created_at FROM files WHERE visibility = 'public' AND status = 'ready' AND (lower(name) LIKE ? OR lower(original_name) LIKE ?) ORDER BY created_at DESC LIMIT 30")
        .bind(`%${q}%`, `%${q}%`).all();
    } else {
      repos = await db.prepare("SELECT id, name, slug, description, star_count, download_count, rating_sum, rating_count, updated_at FROM repositories WHERE visibility = 'public' ORDER BY updated_at DESC LIMIT 30").all();
      files = await db.prepare("SELECT id, name, original_name, size_bytes, mime_type, download_count, created_at FROM files WHERE visibility = 'public' AND status = 'ready' ORDER BY created_at DESC LIMIT 30").all();
    }
    return ok({ repositories: repos.results || [], files: files.results || [] });
  }

  // ---------- Admin ----------
  if (path === "/api/admin/stats" && request.method === "GET") {
    const user = await requireUser(db, request);
    if (user.role !== "admin") return fail("FORBIDDEN", "Admin only", 403);
    const u = await db.prepare("SELECT COUNT(*) AS n FROM users").first();
    const r = await db.prepare("SELECT COUNT(*) AS n FROM repositories").first();
    const f = await db.prepare("SELECT COUNT(*) AS n FROM files WHERE status = 'ready'").first();
    const s = await db.prepare("SELECT COUNT(*) AS n FROM share_tokens WHERE expires_at > ? AND revoked_at IS NULL").bind(Date.now()).first();
    const storage = await db.prepare("SELECT SUM(size_bytes) AS total FROM files WHERE status = 'ready'").first();
    return ok({
      users: u?.n ?? 0,
      repositories: r?.n ?? 0,
      files: f?.n ?? 0,
      activeShares: s?.n ?? 0,
      storageBytes: storage?.total ?? 0,
    });
  }


  // ---------- OAuth (Google / GitHub) ----------
  if (path.startsWith("/api/auth/oauth/") && request.method === "GET") {
    const provider = path.split("/")[4]; // google | github
    if (provider !== "google" && provider !== "github") {
      return fail("INVALID_PROVIDER", "Use google or github");
    }
    const clientId = provider === "google" ? env.GOOGLE_CLIENT_ID : env.GITHUB_CLIENT_ID;
    const clientSecret = provider === "google" ? env.GOOGLE_CLIENT_SECRET : env.GITHUB_CLIENT_SECRET;
    if (!clientId || !clientSecret) {
      return new Response(
        `<!DOCTYPE html><html><body style="font-family:system-ui;background:#07080c;color:#f5f5f7;display:grid;place-items:center;min-height:100vh">
        <div style="max-width:28rem;padding:1.5rem;border:1px solid #2a2d36;border-radius:1rem">
          <h1 style="font-size:1.25rem">OAuth not configured</h1>
          <p style="opacity:.7;margin-top:.75rem">Set secrets then redeploy:</p>
          <pre style="margin-top:1rem;font-size:12px;opacity:.85">npx wrangler secret put ${provider === "google" ? "GOOGLE_CLIENT_ID" : "GITHUB_CLIENT_ID"}
npx wrangler secret put ${provider === "google" ? "GOOGLE_CLIENT_SECRET" : "GITHUB_CLIENT_SECRET"}</pre>
          <p style="margin-top:1rem"><a href="/login" style="color:#7cc8ff">← Back to login</a></p>
        </div></body></html>`,
        { status: 501, headers: { "content-type": "text/html; charset=utf-8" } },
      );
    }
    const redirectUri = `${url.origin}/api/auth/oauth/${provider}/callback`;
    const state = randomToken(16);
    // store state briefly in a cookie
    const stateCookie = `mk_oauth_state=${state}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=600`;
    let authUrl;
    if (provider === "google") {
      authUrl = `https://accounts.google.com/o/oauth2/v2/auth?client_id=${encodeURIComponent(clientId)}&redirect_uri=${encodeURIComponent(redirectUri)}&response_type=code&scope=${encodeURIComponent("openid email profile")}&state=${state}&access_type=online&prompt=select_account`;
    } else {
      authUrl = `https://github.com/login/oauth/authorize?client_id=${encodeURIComponent(clientId)}&redirect_uri=${encodeURIComponent(redirectUri)}&scope=${encodeURIComponent("read:user user:email")}&state=${state}`;
    }
    return new Response(null, {
      status: 302,
      headers: { Location: authUrl, "Set-Cookie": stateCookie },
    });
  }

  if (path.match(/^\/api\/auth\/oauth\/(google|github)\/callback$/) && request.method === "GET") {
    const provider = path.split("/")[4];
    const code = url.searchParams.get("code");
    const state = url.searchParams.get("state");
    const cookies = request.headers.get("Cookie") || "";
    const m = cookies.match(/(?:^|;\s*)mk_oauth_state=([^;]+)/);
    if (!code || !state || !m || m[1] !== state) {
      return fail("OAUTH_STATE", "Invalid OAuth state. Try again.", 400);
    }
    const clientId = provider === "google" ? env.GOOGLE_CLIENT_ID : env.GITHUB_CLIENT_ID;
    const clientSecret = provider === "google" ? env.GOOGLE_CLIENT_SECRET : env.GITHUB_CLIENT_SECRET;
    const redirectUri = `${url.origin}/api/auth/oauth/${provider}/callback`;
    if (!clientId || !clientSecret) return fail("OAUTH_CONFIG", "OAuth secrets missing", 501);

    let accessToken = "";
    let email = "";
    let name = "";
    let providerUserId = "";

    if (provider === "google") {
      const tokRes = await fetch("https://oauth2.googleapis.com/token", {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          code,
          client_id: clientId,
          client_secret: clientSecret,
          redirect_uri: redirectUri,
          grant_type: "authorization_code",
        }),
      });
      const tok = await tokRes.json();
      if (!tok.access_token) return fail("OAUTH_TOKEN", tok.error_description || "Google token failed", 400);
      accessToken = tok.access_token;
      const ui = await fetch("https://www.googleapis.com/oauth2/v2/userinfo", {
        headers: { Authorization: `Bearer ${accessToken}` },
      }).then((r) => r.json());
      email = String(ui.email || "").toLowerCase();
      name = String(ui.name || ui.given_name || "user");
      providerUserId = String(ui.id || "");
    } else {
      const tokRes = await fetch("https://github.com/login/oauth/access_token", {
        method: "POST",
        headers: { "content-type": "application/json", Accept: "application/json" },
        body: JSON.stringify({
          client_id: clientId,
          client_secret: clientSecret,
          code,
          redirect_uri: redirectUri,
        }),
      });
      const tok = await tokRes.json();
      if (!tok.access_token) return fail("OAUTH_TOKEN", tok.error_description || "GitHub token failed", 400);
      accessToken = tok.access_token;
      const ui = await fetch("https://api.github.com/user", {
        headers: { Authorization: `Bearer ${accessToken}`, "User-Agent": "MieKunz" },
      }).then((r) => r.json());
      providerUserId = String(ui.id || "");
      name = String(ui.name || ui.login || "user");
      email = String(ui.email || "").toLowerCase();
      if (!email) {
        const emails = await fetch("https://api.github.com/user/emails", {
          headers: { Authorization: `Bearer ${accessToken}`, "User-Agent": "MieKunz" },
        }).then((r) => r.json());
        const primary = Array.isArray(emails) ? emails.find((e) => e.primary && e.verified) || emails[0] : null;
        email = String(primary?.email || `${providerUserId}@users.noreply.github.com`).toLowerCase();
      }
    }

    if (!email) return fail("OAUTH_EMAIL", "Could not read email from provider", 400);

    let user = await db.prepare("SELECT * FROM users WHERE email = ?").bind(email).first();
    if (!user) {
      const uid = id();
      const base = (name || "user").toLowerCase().replace(/[^a-z0-9_]/g, "").slice(0, 16) || "user";
      let username = base;
      let n = 0;
      while (await db.prepare("SELECT id FROM users WHERE username = ?").bind(username).first()) {
        n += 1;
        username = `${base}${n}`;
      }
      await db.prepare(
        "INSERT INTO users (id, username, email, password_hash, display_name) VALUES (?, ?, ?, NULL, ?)"
      ).bind(uid, username, email, name).run();
      user = await db.prepare("SELECT * FROM users WHERE id = ?").bind(uid).first();
    }

    const token = randomToken(32);
    const expires = Date.now() + SESSION_DAYS * 86400 * 1000;
    await db.prepare("INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)").bind(token, user.id, expires).run();

    const headers = new Headers();
    headers.set("Location", "/app");
    headers.append("Set-Cookie", cookieSet(token, SESSION_DAYS * 86400));
    headers.append("Set-Cookie", "mk_oauth_state=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0");
    return new Response(null, { status: 302, headers });
  }

  // Legacy aliases for older frontend
  if (path === "/api/cf/register" && request.method === "POST") {
    // redirect logic by re-calling (simple)
    const newReq = new Request(new URL("/api/auth/register", request.url), { method: "POST", headers: request.headers, body: request.body });
    return handleApi(newReq, env);
  }
  if (path === "/api/cf/login" && request.method === "POST") {
    const newReq = new Request(new URL("/api/auth/login", request.url), { method: "POST", headers: request.headers, body: request.body });
    return handleApi(newReq, env);
  }

  return fail("NOT_FOUND", "Unknown API route", 404);
}

function stripRedirect(res) {
  const headers = new Headers(res.headers);
  headers.delete("location");
  headers.delete("Location");
  return new Response(res.body, { status: res.ok ? res.status : 200, headers });
}

async function serveAssets(env, request) {
  if (!env.ASSETS) {
    return new Response("MieKunz worker up — ASSETS binding missing.", { status: 500 });
  }
  const incoming = new Request(request.url, {
    method: request.method === "HEAD" ? "HEAD" : "GET",
    headers: request.headers,
    redirect: "manual",
  });
  let res = await env.ASSETS.fetch(incoming);
  if (res.status >= 300 && res.status < 400) {
    const loc = res.headers.get("Location") || res.headers.get("location") || "/";
    const next = new URL(loc, request.url);
    if (next.origin === new URL(request.url).origin) {
      res = await env.ASSETS.fetch(new Request(next.toString(), { method: "GET", headers: request.headers, redirect: "manual" }));
    }
  }
  if (res.status >= 300 && res.status < 400) return stripRedirect(res);
  return res;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/")) {
      try {
        return await handleApi(request, env);
      } catch (e) {
        if (e && e.code) return fail(e.code, e.message, e.status || 400);
        return fail("INTERNAL", "Something went wrong", 500);
      }
    }
    return serveAssets(env, request);
  },
};
