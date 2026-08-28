import { createServerFn } from "@tanstack/react-start";
import { authMiddleware } from "@/lib/auth/middleware";
import { getSql } from "@/lib/db";
import { MAX_ARTIFACT_SIZE, MAX_CHUNK_SIZE, MAX_PROJECT_UPLOAD_SIZE, PLATFORMS } from "./constants";
import { detectPlatformFromName, guessMime, randomId, sanitizeFilename, sha256Hex } from "./crypto";
import { logActivity, rateLimit, requireActiveProfile, requireAdmin } from "./server-helpers";
import { buildZip } from "./zip";

function fail(code: string, message: string): never {
  const err = new Error(message);
  (err as Error & { code?: string }).code = code;
  throw err;
}

const TEMPLATES: Record<string, { files: { name: string; content: string }[]; type: string }> = {
  web: {
    type: "web",
    files: [
      {
        name: "index.html",
        content: `<!doctype html><html><head><meta charset="utf-8"><title>MieKunz App</title>
<style>body{font-family:system-ui;background:#07080c;color:#f7f8fb;display:grid;place-items:center;min-height:100vh;margin:0}h1{font-weight:600}</style>
</head><body><h1>Hello from MieKunz</h1></body></html>`,
      },
      { name: "README.md", content: "# Web App\n\nOpen index.html or serve this folder.\n" },
    ],
  },
  react: {
    type: "web",
    files: [
      { name: "package.json", content: `{"name":"miekunz-app","private":true,"scripts":{"dev":"vite","build":"vite build"},"dependencies":{"react":"^19.0.0","react-dom":"^19.0.0"},"devDependencies":{"vite":"^6.0.0"}}` },
      { name: "index.html", content: `<!doctype html><html><body><div id="root"></div><script type="module" src="/src/main.jsx"></script></body></html>` },
      { name: "src/main.jsx", content: `import { createRoot } from "react-dom/client";\ncreateRoot(document.getElementById("root")).render(<h1>MieKunz React</h1>);\n` },
    ],
  },
  electron: {
    type: "electron",
    files: [
      { name: "package.json", content: `{"name":"miekunz-desktop","main":"main.js","scripts":{"start":"electron ."}}` },
      { name: "main.js", content: `const { app, BrowserWindow } = require("electron");\napp.whenReady().then(() => { const w = new BrowserWindow({ width: 900, height: 640 }); w.loadFile("index.html"); });\n` },
      { name: "index.html", content: `<h1>MieKunz Desktop</h1>` },
    ],
  },
  flutter: {
    type: "flutter",
    files: [
      { name: "pubspec.yaml", content: "name: miekunz_app\ndescription: MieKunz Flutter starter\nversion: 1.0.0+1\n" },
      { name: "lib/main.dart", content: `import 'package:flutter/material.dart';\nvoid main() => runApp(const MaterialApp(home: Scaffold(body: Center(child: Text('MieKunz')))));\n` },
    ],
  },
  android: {
    type: "android",
    files: [
      { name: "app/src/main/AndroidManifest.xml", content: `<manifest package="com.miekunz.app"><application android:label="MieKunz"/></manifest>` },
      { name: "app/build.gradle", content: `android { namespace 'com.miekunz.app' compileSdk 35 defaultConfig { applicationId 'com.miekunz.app' minSdk 24 } }\n` },
    ],
  },
};

function runnerConfigured(): boolean {
  return Boolean(process.env.BUILD_RUNNER_URL?.trim() && process.env.BUILD_RUNNER_AUTH_SECRET?.trim());
}

export const platformStatus = createServerFn({ method: "GET" }).handler(async () => {
  const runner = runnerConfigured();
  return {
    runner,
    platforms: PLATFORMS.map((p) => ({
      id: p.id,
      label: p.label,
      status: p.id === "web" ? "available" : runner ? "configured" : "not_configured",
    })),
    maxArtifact: MAX_ARTIFACT_SIZE,
    maxProject: MAX_PROJECT_UPLOAD_SIZE,
  };
});

export const listMyApps = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const sql = await getSql();
    await requireActiveProfile(sql, context.userId);
    return sql<{
      id: string; name: string; slug: string; version: string; visibility: string; status: string;
      icon_data: string | null; project_type: string; updated_at: string; package_id: string;
    }>`
      select id, name, slug, version, visibility, status, icon_data, project_type, updated_at, package_id
      from app_projects where owner_id = ${context.userId}
      order by updated_at desc
    `;
  });

export const createAppProject = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((d: {
    name: string;
    packageId?: string;
    version?: string;
    description?: string;
    projectType?: string;
    visibility?: "public" | "private";
    template?: string;
    category?: string;
    repositoryId?: string | null;
  }) => d)
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await requireActiveProfile(sql, context.userId);
    if (!rateLimit(`app:${context.userId}`, 20, 60_000)) fail("RATE", "Too many apps.");
    const name = data.name.trim().slice(0, 80);
    if (name.length < 2) fail("INVALID", "App name is too short.");
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 48) || "app";
    const clash = await sql<{ c: number }>`
      select count(*)::int as c from app_projects where owner_id = ${context.userId} and slug = ${slug}
    `;
    if ((clash[0]?.c ?? 0) > 0) fail("TAKEN", "You already have an app with that name.");
    const id = randomId("app");
    const pkg = (data.packageId ?? `com.miekunz.${slug.replace(/-/g, "")}`).slice(0, 80);
    await sql`
      insert into app_projects (id, owner_id, name, slug, package_id, version, description, project_type, visibility, status, repository_id, category)
      values (${id}, ${context.userId}, ${name}, ${slug}, ${pkg}, ${data.version ?? "1.0.0"}, ${(data.description ?? "").slice(0, 800)}, ${data.projectType ?? "web"}, ${data.visibility === "public" ? "public" : "private"}, ${"draft"}, ${data.repositoryId ?? null}, ${data.category ?? "tools"})
    `;
    const tpl = TEMPLATES[data.template ?? ""] ?? TEMPLATES.web;
    if (tpl) {
      const zip = buildZip(
        tpl.files.map((f) => ({ name: f.name, data: new TextEncoder().encode(f.content) })),
      );
      const artId = randomId("art");
      const b64 = Buffer.from(zip).toString("base64");
      await sql`
        insert into app_artifacts (id, project_id, owner_id, platform, architecture, filename, mime_type, size_bytes, sha256, signed_status, status, wrap_format)
        values (${artId}, ${id}, ${context.userId}, ${"web"}, ${"any"}, ${"source.zip"}, ${"application/zip"}, ${zip.length}, ${sha256Hex(Buffer.from(zip))}, ${"unsigned"}, ${"ready"}, ${"zip"})
      `;
      const chunk = b64.match(/.{1,700000}/g) ?? [b64];
      for (let i = 0; i < chunk.length; i += 1) {
        await sql`
          insert into app_artifact_chunks (artifact_id, chunk_index, chunk_size, data)
          values (${artId}, ${i}, ${Buffer.from(chunk[i]!, "base64").length}, ${chunk[i]!})
        `;
      }
    }
    await logActivity(sql, context.userId, "app.create", "app", id);
    return { id, slug };
  });

export const getAppProject = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((d: { id: string }) => d)
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await requireActiveProfile(sql, context.userId);
    const rows = await sql<Record<string, unknown>>`
      select * from app_projects where id = ${data.id} limit 1
    `;
    const app = rows[0] as {
      id: string; owner_id: string; name: string; slug: string; package_id: string; version: string;
      build_number: number; description: string; icon_data: string | null; project_type: string;
      visibility: string; status: string; repository_id: string | null; category: string; license: string;
      created_at: string; updated_at: string;
    } | undefined;
    if (!app) fail("NOT_FOUND", "App not found.");
    if (app.owner_id !== context.userId) {
      const me = await sql<{ role: string }>`select role from profiles where user_id = ${context.userId}`;
      if (me[0]?.role !== "admin" && app.visibility !== "public") fail("FORBIDDEN", "Private app.");
    }
    const builds = await sql<{
      id: string; public_id: string; version: string; status: string; platforms: string; created_at: string;
      error_message: string | null; logs: string;
    }>`
      select id, public_id, version, status, platforms, created_at, error_message, logs
      from app_builds where project_id = ${data.id} order by created_at desc limit 20
    `;
    const artifacts = await sql<{
      id: string; platform: string; architecture: string; filename: string; size_bytes: number;
      sha256: string; signed_status: string; wrap_format: string; created_id: string | null;
    }>`
      select id, platform, architecture, filename, size_bytes, sha256, signed_status, wrap_format, release_id
      from app_artifacts where project_id = ${data.id} order by created_at desc
    `;
    const releases = await sql<{
      id: string; version: string; title: string; notes: string; visibility: string; published_at: string | null;
    }>`
      select id, version, title, notes, visibility, published_at from app_releases
      where project_id = ${data.id} order by created_at desc
    `;
    return { ...app, is_owner: app.owner_id === context.userId, builds, artifacts, releases };
  });

export const updateAppProject = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((d: {
    id: string;
    name?: string;
    description?: string;
    visibility?: "public" | "private";
    version?: string;
    iconData?: string | null;
    category?: string;
    license?: string;
    status?: string;
  }) => d)
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await requireActiveProfile(sql, context.userId);
    const app = await sql<{ id: string }>`
      select id from app_projects where id = ${data.id} and owner_id = ${context.userId}
    `;
    if (!app[0]) fail("NOT_FOUND", "App not found.");
    await sql`
      update app_projects set
        name = coalesce(${data.name ?? null}, name),
        description = coalesce(${data.description ?? null}, description),
        visibility = coalesce(${data.visibility ?? null}, visibility),
        version = coalesce(${data.version ?? null}, version),
        icon_data = coalesce(${data.iconData ?? null}, icon_data),
        category = coalesce(${data.category ?? null}, category),
        license = coalesce(${data.license ?? null}, license),
        status = coalesce(${data.status ?? null}, status),
        updated_at = now()
      where id = ${data.id}
    `;
    return { ok: true };
  });

export const beginArtifactUpload = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((d: {
    projectId: string;
    filename: string;
    size: number;
    platform?: string;
    architecture?: string;
    wrap?: "original" | "zip";
  }) => d)
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await requireActiveProfile(sql, context.userId);
    if (data.size > MAX_ARTIFACT_SIZE) fail("TOO_LARGE", `Artifact exceeds ${MAX_ARTIFACT_SIZE} bytes.`);
    const own = await sql<{ id: string }>`
      select id from app_projects where id = ${data.projectId} and owner_id = ${context.userId}
    `;
    if (!own[0]) fail("NOT_FOUND", "App not found.");
    const name = sanitizeFilename(data.filename);
    const platform = data.platform || detectPlatformFromName(name);
    const id = randomId("art");
    await sql`
      insert into app_artifacts (id, project_id, owner_id, platform, architecture, filename, mime_type, size_bytes, sha256, signed_status, status, wrap_format)
      values (${id}, ${data.projectId}, ${context.userId}, ${platform}, ${data.architecture ?? "any"}, ${name}, ${guessMime(name)}, ${data.size}, ${""}, ${"unsigned"}, ${"uploading"}, ${data.wrap ?? "original"})
    `;
    return { id, chunkSize: MAX_CHUNK_SIZE, platform };
  });

export const uploadArtifactChunk = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((d: { artifactId: string; index: number; data: string }) => d)
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await requireActiveProfile(sql, context.userId);
    const art = await sql<{ id: string }>`
      select id from app_artifacts where id = ${data.artifactId} and owner_id = ${context.userId}
    `;
    if (!art[0]) fail("NOT_FOUND", "Artifact not found.");
    const raw = Buffer.from(data.data, "base64");
    if (raw.length > MAX_CHUNK_SIZE + 16) fail("TOO_LARGE", "Chunk too large.");
    await sql`
      insert into app_artifact_chunks (artifact_id, chunk_index, chunk_size, data)
      values (${data.artifactId}, ${data.index}, ${raw.length}, ${data.data})
      on conflict (artifact_id, chunk_index) do update set data = excluded.data, chunk_size = excluded.chunk_size
    `;
    return { ok: true };
  });

export const completeArtifactUpload = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((d: { artifactId: string }) => d)
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await requireActiveProfile(sql, context.userId);
    const art = await sql<{ id: string; size_bytes: number; wrap_format: string; filename: string; project_id: string }>`
      select id, size_bytes, wrap_format, filename, project_id from app_artifacts
      where id = ${data.artifactId} and owner_id = ${context.userId}
    `;
    if (!art[0]) fail("NOT_FOUND", "Artifact not found.");
    const chunks = await sql<{ data: string; chunk_size: number }>`
      select data, chunk_size from app_artifact_chunks where artifact_id = ${data.artifactId} order by chunk_index
    `;
    const buf = Buffer.concat(chunks.map((c) => Buffer.from(c.data, "base64")));
    if (art[0].size_bytes && buf.length !== art[0].size_bytes) {
      await sql`delete from app_artifact_chunks where artifact_id = ${data.artifactId}`;
      await sql`update app_artifacts set status = ${"deleted"} where id = ${data.artifactId}`;
      fail("CORRUPT", "Artifact incomplete.");
    }
    let final = buf;
    let filename = art[0].filename;
    let mime = guessMime(filename);
    if (art[0].wrap_format === "zip") {
      const zip = buildZip([{ name: art[0].filename, data: new Uint8Array(buf) }]);
      final = Buffer.from(zip);
      filename = art[0].filename.replace(/\.[^.]+$/, "") + ".zip";
      mime = "application/zip";
    }
    const hash = sha256Hex(final);
    if (art[0].wrap_format === "zip") {
      await sql`delete from app_artifact_chunks where artifact_id = ${data.artifactId}`;
      const b64 = final.toString("base64");
      const parts = b64.match(/.{1,700000}/g) ?? [b64];
      for (let i = 0; i < parts.length; i += 1) {
        await sql`
          insert into app_artifact_chunks (artifact_id, chunk_index, chunk_size, data)
          values (${data.artifactId}, ${i}, ${Buffer.from(parts[i]!, "base64").length}, ${parts[i]!})
        `;
      }
    }
    await sql`
      update app_artifacts
      set status = ${"ready"}, sha256 = ${hash}, size_bytes = ${final.length}, filename = ${filename}, mime_type = ${mime}
      where id = ${data.artifactId}
    `;
    await sql`update app_projects set status = ${"ready"}, updated_at = now() where id = ${art[0].project_id}`;
    return { id: data.artifactId, sha256: hash, filename, size: final.length, wrapped: art[0].wrap_format === "zip" };
  });

export const startBuild = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((d: { projectId: string; platforms: string[]; profile?: string }) => d)
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await requireActiveProfile(sql, context.userId);
    const app = await sql<{
      id: string; version: string; build_number: number; name: string; project_type: string;
    }>`
      select id, version, build_number, name, project_type from app_projects
      where id = ${data.projectId} and owner_id = ${context.userId}
    `;
    if (!app[0]) fail("NOT_FOUND", "App not found.");
    const platforms = data.platforms.length ? data.platforms : ["web"];
    const id = randomId("job");
    const publicId = `build_${randomId()}`;
    const runner = runnerConfigured();
    const logs: string[] = [
      `[${new Date().toISOString()}] Job ${publicId} created`,
      `[${new Date().toISOString()}] Targets: ${platforms.join(", ")}`,
    ];
    let status = "queued";
    let error: string | null = null;

    const native = platforms.filter((p) => p !== "web");
    if (native.length && !runner) {
      logs.push(`[${new Date().toISOString()}] Native builder is not configured.`);
      logs.push(`[${new Date().toISOString()}] Set BUILD_RUNNER_URL + BUILD_RUNNER_AUTH_SECRET to enable ${native.join(", ")}.`);
    }

    if (platforms.includes("web") || (!runner && platforms.every((p) => p === "web"))) {
      logs.push(`[${new Date().toISOString()}] Packaging web artifact from project source…`);
      const existing = await sql<{ id: string }>`
        select id from app_artifacts where project_id = ${data.projectId} and platform = ${"web"} and status = ${"ready"}
        order by created_at desc limit 1
      `;
      if (existing[0]) {
        logs.push(`[${new Date().toISOString()}] Reusing existing web artifact ${existing[0].id}`);
        status = native.length && !runner ? "partial" : "success";
      } else {
        const zip = buildZip([
          {
            name: "index.html",
            data: new TextEncoder().encode(
              `<!doctype html><html><head><meta charset="utf-8"><title>${app[0].name}</title></head><body><h1>${app[0].name}</h1><p>Packaged by MieKunz App Builder.</p></body></html>`,
            ),
          },
        ]);
        const artId = randomId("art");
        await sql`
          insert into app_artifacts (id, project_id, build_id, owner_id, platform, architecture, filename, mime_type, size_bytes, sha256, signed_status, status, wrap_format)
          values (${artId}, ${data.projectId}, ${id}, ${context.userId}, ${"web"}, ${"any"}, ${`${app[0].name}.zip`}, ${"application/zip"}, ${zip.length}, ${sha256Hex(Buffer.from(zip))}, ${"unsigned"}, ${"ready"}, ${"zip"})
        `;
        const b64 = Buffer.from(zip).toString("base64");
        await sql`
          insert into app_artifact_chunks (artifact_id, chunk_index, chunk_size, data)
          values (${artId}, ${0}, ${zip.length}, ${b64})
        `;
        logs.push(`[${new Date().toISOString()}] Web zip packaged (${zip.length} bytes)`);
        status = native.length && !runner ? "partial" : "success";
      }
    }

    if (native.length && !runner) {
      error = "Native build targets are not configured. Web packaging completed where requested.";
      if (status !== "partial") status = "failed";
    } else if (native.length && runner) {
      logs.push(`[${new Date().toISOString()}] Dispatching to build runner…`);
      status = "queued";
    }

    logs.push(`[${new Date().toISOString()}] Status: ${status}`);
    await sql`
      insert into app_builds (id, public_id, project_id, owner_id, version, build_number, profile, status, platforms, logs, error_message, started_at, completed_at)
      values (${id}, ${publicId}, ${data.projectId}, ${context.userId}, ${app[0].version}, ${app[0].build_number}, ${data.profile ?? "release"}, ${status}, ${JSON.stringify(platforms)}, ${logs.join("\n")}, ${error}, now(), ${status === "queued" ? null : new Date().toISOString()})
    `;
    await sql`
      update app_projects set build_number = build_number + 1, status = ${status === "success" || status === "partial" ? "ready" : "building"}, updated_at = now()
      where id = ${data.projectId}
    `;
    return { id, publicId, status, logs: logs.join("\n"), error };
  });

export const getBuild = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((d: { id: string }) => d)
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await requireActiveProfile(sql, context.userId);
    const rows = await sql<Record<string, unknown>>`
      select * from app_builds where (id = ${data.id} or public_id = ${data.id}) and owner_id = ${context.userId} limit 1
    `;
    if (!rows[0]) fail("NOT_FOUND", "Build not found.");
    return rows[0];
  });

export const cancelBuild = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((d: { id: string }) => d)
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await requireActiveProfile(sql, context.userId);
    await sql`
      update app_builds
      set status = ${"cancelled"}, completed_at = now(), logs = logs || ${"\n[" + new Date().toISOString() + "] Cancelled by user"}
      where id = ${data.id} and owner_id = ${context.userId} and status in (${"queued"}, ${"preparing"}, ${"building"})
    `;
    return { ok: true };
  });

export const publishRelease = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((d: { projectId: string; version?: string; title?: string; notes?: string; artifactIds?: string[]; visibility?: "public" | "private" }) => d)
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await requireActiveProfile(sql, context.userId);
    const app = await sql<{ id: string; version: string; name: string }>`
      select id, version, name from app_projects where id = ${data.projectId} and owner_id = ${context.userId}
    `;
    if (!app[0]) fail("NOT_FOUND", "App not found.");
    const id = randomId("rel");
    const version = data.version ?? app[0].version;
    const vis = data.visibility === "public" ? "public" : "private";
    await sql`
      insert into app_releases (id, project_id, owner_id, version, title, notes, visibility, published_at)
      values (${id}, ${data.projectId}, ${context.userId}, ${version}, ${data.title ?? `${app[0].name} ${version}`}, ${(data.notes ?? "").slice(0, 4000)}, ${vis}, now())
    `;
    if (data.artifactIds?.length) {
      for (const aid of data.artifactIds) {
        await sql`
          update app_artifacts set release_id = ${id} where id = ${aid} and owner_id = ${context.userId}
        `;
      }
    } else {
      await sql`
        update app_artifacts set release_id = ${id}
        where project_id = ${data.projectId} and owner_id = ${context.userId} and status = ${"ready"} and release_id is null
      `;
    }
    await sql`
      update app_projects set status = ${"published"}, visibility = ${vis}, version = ${version}, updated_at = now()
      where id = ${data.projectId}
    `;
    return { id, version };
  });

export const getPublicApp = createServerFn({ method: "POST" })
  .validator((d: { slug: string }) => d)
  .handler(async ({ data }) => {
    const sql = await getSql();
    const rows = await sql<{
      id: string; owner_id: string; name: string; slug: string; version: string; description: string;
      icon_data: string | null; category: string; license: string; updated_at: string; visibility: string;
    }>`
      select id, owner_id, name, slug, version, description, icon_data, category, license, updated_at, visibility
      from app_projects where slug = ${data.slug} limit 1
    `;
    const app = rows[0];
    if (!app || app.visibility !== "public") fail("NOT_FOUND", "App not found.");
    const owner = await sql<{ username: string; display_name: string }>`
      select username, display_name from profiles where user_id = ${app.owner_id}
    `;
    const releases = await sql<{
      id: string; version: string; title: string; notes: string; published_at: string | null;
    }>`
      select id, version, title, notes, published_at from app_releases
      where project_id = ${app.id} and visibility = ${"public"}
      order by created_at desc
    `;
    const artifacts = await sql<{
      id: string; platform: string; architecture: string; filename: string; size_bytes: number;
      sha256: string; signed_status: string; wrap_format: string; release_id: string | null;
    }>`
      select a.id, a.platform, a.architecture, a.filename, a.size_bytes, a.sha256, a.signed_status, a.wrap_format, a.release_id
      from app_artifacts a
      join app_releases r on r.id = a.release_id
      where a.project_id = ${app.id} and r.visibility = ${"public"} and a.status = ${"ready"}
    `;
    const downloads = await sql<{ c: number }>`select count(*)::int as c from app_downloads where project_id = ${app.id}`;
    const ratings = await sql<{ s: number; c: number }>`
      select coalesce(sum(stars),0)::int as s, count(*)::int as c
      from ratings where resource_type = ${"app"} and resource_id = ${app.id}
    `;
    return {
      ...app,
      owner: owner[0] ?? { username: "unknown", display_name: "Unknown" },
      releases,
      artifacts,
      downloads: downloads[0]?.c ?? 0,
      ratingSum: ratings[0]?.s ?? 0,
      ratingCount: ratings[0]?.c ?? 0,
    };
  });

export const recordAppDownload = createServerFn({ method: "POST" })
  .validator((d: { artifactId: string }) => d)
  .handler(async ({ data }) => {
    const sql = await getSql();
    const art = await sql<{ id: string; project_id: string }>`
      select id, project_id from app_artifacts where id = ${data.artifactId} and status = ${"ready"}
    `;
    if (!art[0]) fail("NOT_FOUND", "Artifact not found.");
    await sql`
      insert into app_downloads (id, artifact_id, project_id)
      values (${randomId("dl")}, ${data.artifactId}, ${art[0].project_id})
    `;
    return { ok: true };
  });

export const reportApp = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator((d: { projectId: string; reason: string; details?: string }) => d)
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    await requireActiveProfile(sql, context.userId);
    await sql`
      insert into app_reports (id, project_id, reporter_id, reason, details)
      values (${randomId("rep")}, ${data.projectId}, ${context.userId}, ${data.reason.slice(0, 80)}, ${(data.details ?? "").slice(0, 1000)})
    `;
    return { ok: true };
  });

export const adminBuilders = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const sql = await getSql();
    await requireAdmin(sql, context.userId);
    const queued = await sql<{ c: number }>`select count(*)::int as c from app_builds where status = ${"queued"}`;
    const running = await sql<{ c: number }>`select count(*)::int as c from app_builds where status in (${"building"}, ${"preparing"})`;
    const failed = await sql<{ c: number }>`select count(*)::int as c from app_builds where status = ${"failed"}`;
    return {
      runner: runnerConfigured() ? "available" : "offline",
      queued: queued[0]?.c ?? 0,
      running: running[0]?.c ?? 0,
      failed: failed[0]?.c ?? 0,
    };
  });

export async function reconstructArtifact(id: string): Promise<{
  filename: string;
  mime: string;
  data: Buffer;
  ownerId: string;
  projectId: string;
} | null> {
  const sql = await getSql();
  const art = await sql<{
    filename: string; mime_type: string; owner_id: string; project_id: string; status: string;
  }>`select filename, mime_type, owner_id, project_id, status from app_artifacts where id = ${id}`;
  if (!art[0] || art[0].status !== "ready") return null;
  const chunks = await sql<{ data: string }>`
    select data from app_artifact_chunks where artifact_id = ${id} order by chunk_index
  `;
  if (!chunks.length) return null;
  return {
    filename: art[0].filename,
    mime: art[0].mime_type,
    data: Buffer.concat(chunks.map((c) => Buffer.from(c.data, "base64"))),
    ownerId: art[0].owner_id,
    projectId: art[0].project_id,
  };
}
