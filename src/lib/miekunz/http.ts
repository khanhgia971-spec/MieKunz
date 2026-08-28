import { getSql } from "@/lib/db";
import { hashToken } from "./crypto";
import { reconstructArtifact } from "./apps";
import { reconstructFile, zipRepository } from "./data-core";
import { canReadResource } from "./server-helpers";
import { getSessionUser } from "@/lib/auth/verify.server";

async function shareOk(token: string | null, resourceType: string, resourceId: string, needDownload: boolean) {
  if (!token) return false;
  const sql = await getSql();
  const rows = await sql<{
    permission: string;
    expires_at: string;
    revoked_at: string | null;
    resource_type: string;
    resource_id: string;
    max_uses: number | null;
    used_count: number;
  }>`select * from share_tokens where token_hash = ${hashToken(token)} limit 1`;
  const row = rows[0];
  if (!row) return false;
  if (row.revoked_at) return false;
  if (new Date(row.expires_at).getTime() <= Date.now()) return false;
  if (row.max_uses != null && row.used_count >= row.max_uses) return false;
  if (row.resource_type !== resourceType || row.resource_id !== resourceId) return false;
  if (needDownload && row.permission === "view") return false;
  return true;
}

export async function fileDownloadResponse(id: string, request: Request, inline = false) {
  const url = new URL(request.url);
  const token = url.searchParams.get("token");
  const rec = await reconstructFile(id);
  if (!rec) return new Response("Not found", { status: 404 });
  const user = await getSessionUser();
  const sql = await getSql();
  const shared = await shareOk(token, "file", id, !inline);
  const allowed = await canReadResource(sql, {
    ownerId: rec.ownerId,
    visibility: rec.visibility,
    viewerId: user?.id,
    sharePermission: shared ? "ok" : null,
  });
  if (!allowed && !shared) return new Response("Forbidden", { status: 403 });
  if (!inline) {
    await sql`update files set download_count = download_count + 1 where id = ${id}`;
  }
  const mime = inline && rec.mime.startsWith("text") ? rec.mime : rec.mime;
  const safeMime = rec.name.endsWith(".html") || rec.name.endsWith(".svg") || rec.name.endsWith(".js")
    ? "text/plain; charset=utf-8"
    : mime;
  return new Response(new Uint8Array(rec.data), {
    headers: {
      "Content-Type": inline ? safeMime : rec.mime || "application/octet-stream",
      "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="${rec.name.replace(/"/g, "")}"`,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
    },
  });
}

export async function repoZipResponse(id: string, request: Request) {
  const url = new URL(request.url);
  const token = url.searchParams.get("token");
  const sql = await getSql();
  const repo = await sql<{ owner_id: string; visibility: string; slug: string }>`
    select owner_id, visibility, slug from repositories where id = ${id}
  `;
  if (!repo[0]) return new Response("Not found", { status: 404 });
  const user = await getSessionUser();
  const shared = await shareOk(token, "repo", id, true);
  const allowed = await canReadResource(sql, {
    ownerId: repo[0].owner_id,
    visibility: repo[0].visibility,
    viewerId: user?.id,
    sharePermission: shared ? "ok" : null,
  });
  if (!allowed && !shared) return new Response("Forbidden", { status: 403 });
  const zip = await zipRepository(id);
  if (!zip) return new Response("Empty", { status: 404 });
  await sql`update repositories set downloads_count = downloads_count + 1 where id = ${id}`;
  return new Response(new Uint8Array(zip.data), {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="${zip.name}"`,
      "X-Content-Type-Options": "nosniff",
    },
  });
}

export async function artifactDownloadResponse(id: string, request: Request) {
  const rec = await reconstructArtifact(id);
  if (!rec) return new Response("Not found", { status: 404 });
  const sql = await getSql();
  const app = await sql<{ visibility: string; owner_id: string }>`
    select visibility, owner_id from app_projects where id = ${rec.projectId}
  `;
  const user = await getSessionUser();
  const url = new URL(request.url);
  const token = url.searchParams.get("token");
  const shared = await shareOk(token, "app", rec.projectId, true);
  const allowed = await canReadResource(sql, {
    ownerId: rec.ownerId,
    visibility: app[0]?.visibility ?? "private",
    viewerId: user?.id,
    sharePermission: shared ? "ok" : null,
  });
  if (!allowed && !shared) return new Response("Forbidden", { status: 403 });
  await sql`
    insert into app_downloads (id, artifact_id, project_id, user_id)
    values (${crypto.randomUUID()}, ${id}, ${rec.projectId}, ${user?.id ?? null})
  `;
  return new Response(new Uint8Array(rec.data), {
    headers: {
      "Content-Type": rec.mime || "application/octet-stream",
      "Content-Disposition": `attachment; filename="${rec.filename.replace(/"/g, "")}"`,
      "X-Content-Type-Options": "nosniff",
    },
  });
}
