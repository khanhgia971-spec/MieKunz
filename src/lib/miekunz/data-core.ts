import { getSql } from "@/lib/db";
import { LANGUAGE_BY_EXT, MAX_FILE_SIZE, MAX_TEXT_FILE } from "./constants";
import { extOf, sha256Hex } from "./crypto";
import { buildZip } from "./zip";

export function fail(code: string, message: string): never {
  const err = new Error(message);
  (err as Error & { code?: string }).code = code;
  throw err;
}

export async function reconstructFile(fileId: string): Promise<{
  name: string;
  mime: string;
  data: Buffer;
  ownerId: string;
  visibility: string;
} | null> {
  const sql = await getSql();
  const file = await sql<{
    name: string; mime_type: string; owner_id: string; visibility: string; content_text: string | null; status: string;
  }>`select name, mime_type, owner_id, visibility, content_text, status from files where id = ${fileId} limit 1`;
  if (!file[0] || file[0].status !== "complete") return null;
  if (file[0].content_text != null && file[0].content_text.length > 0) {
    return {
      name: file[0].name,
      mime: file[0].mime_type,
      data: Buffer.from(file[0].content_text, "utf8"),
      ownerId: file[0].owner_id,
      visibility: file[0].visibility,
    };
  }
  const chunks = await sql<{ data: string }>`
    select data from file_chunks where file_id = ${fileId} order by chunk_index asc
  `;
  if (!chunks.length) return null;
  return {
    name: file[0].name,
    mime: file[0].mime_type,
    data: Buffer.concat(chunks.map((c) => Buffer.from(c.data, "base64"))),
    ownerId: file[0].owner_id,
    visibility: file[0].visibility,
  };
}

export async function zipRepository(repoId: string): Promise<{ name: string; data: Uint8Array } | null> {
  const sql = await getSql();
  const repo = await sql<{ name: string; slug: string }>`select name, slug from repositories where id = ${repoId}`;
  if (!repo[0]) return null;
  const files = await sql<{
    id: string; parent_id: string | null; name: string; kind: string; content_text: string | null;
  }>`select id, parent_id, name, kind, content_text from files where repository_id = ${repoId}`;
  const byId = new Map(files.map((f) => [f.id, f]));
  const pathOf = (id: string): string => {
    const parts: string[] = [];
    let cur: string | null = id;
    const guard = new Set<string>();
    while (cur && !guard.has(cur)) {
      guard.add(cur);
      const n = byId.get(cur);
      if (!n) break;
      parts.unshift(n.name);
      cur = n.parent_id;
    }
    return parts.join("/");
  };
  const entries: { name: string; data: Uint8Array }[] = [];
  for (const f of files) {
    if (f.kind !== "file") continue;
    const rec = await reconstructFile(f.id);
    const data = rec?.data ?? (f.content_text ? Buffer.from(f.content_text) : Buffer.from(""));
    entries.push({ name: `${repo[0].slug}/${pathOf(f.id)}`, data: new Uint8Array(data) });
  }
  if (!entries.length) {
    entries.push({ name: `${repo[0].slug}/README.md`, data: new TextEncoder().encode(`# ${repo[0].name}\n`) });
  }
  return { name: `${repo[0].slug}.zip`, data: buildZip(entries) };
}

export { LANGUAGE_BY_EXT, MAX_FILE_SIZE, MAX_TEXT_FILE, extOf, sha256Hex };
