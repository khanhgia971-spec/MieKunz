import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import { FileUploader } from "@/components/files/Uploader";
import { ConfirmDialog, PromptDialog } from "@/components/ui/dialog";
import { ContextMenu, type MenuItem } from "@/components/ui/menu";
import { Stars } from "@/components/share/ShareBits";
import {
  closeIssue,
  createFolder,
  createIssue,
  createShare,
  createTextFile,
  deleteNode,
  getRepo,
  listAllRepoFiles,
  listIssues,
  listRepoTree,
  rateResource,
  renameNode,
  toggleStar,
  updateRepo,
} from "@/lib/miekunz/data";
import { LANGUAGE_BY_EXT } from "@/lib/miekunz/constants";
import { extOf } from "@/lib/miekunz/names";
import { formatBytes, timeAgo } from "@/lib/utils";

export const Route = createFileRoute("/app/repos/$id")({ component: RepoPage });

type Node = Awaited<ReturnType<typeof listAllRepoFiles>>[number];

function RepoPage() {
  const { id } = Route.useParams();
  const [repo, setRepo] = useState<Awaited<ReturnType<typeof getRepo>> | null>(null);
  const [nodes, setNodes] = useState<Node[]>([]);
  const [parent, setParent] = useState<string | null>(null);
  const [tab, setTab] = useState<"code" | "issues" | "settings">("code");
  const [menu, setMenu] = useState<{ x: number; y: number; node: Node } | null>(null);
  const [rename, setRename] = useState<{ id: string; name: string } | null>(null);
  const [del, setDel] = useState<Node | null>(null);
  const [newFile, setNewFile] = useState(false);
  const [fileName, setFileName] = useState("notes.md");
  const [fileBody, setFileBody] = useState("");
  const [folderName, setFolderName] = useState("");
  const [folderOpen, setFolderOpen] = useState(false);
  const [issues, setIssues] = useState<Awaited<ReturnType<typeof listIssues>>>([]);
  const [issueTitle, setIssueTitle] = useState("");
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(() => {
    void getRepo({ data: { id } })
      .then(setRepo)
      .catch((e: unknown) => setErr(e instanceof Error ? e.message : "Not found"));
    void listAllRepoFiles({ data: { repositoryId: id } }).then(setNodes);
    void listIssues({ data: { repositoryId: id } }).then(setIssues);
  }, [id]);
  useEffect(() => {
    load();
  }, [load]);

  const children = useMemo(
    () => nodes.filter((n) => (parent ? n.parent_id === parent : n.parent_id == null)),
    [nodes, parent],
  );
  const readme = nodes.find((n) => n.name.toLowerCase() === "readme.md" && n.kind === "file");
  const langs = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const n of nodes) {
      if (n.kind !== "file") continue;
      const lang = LANGUAGE_BY_EXT[extOf(n.name)];
      if (lang) counts[lang] = (counts[lang] ?? 0) + n.size_bytes;
    }
    const total = Object.values(counts).reduce((a, b) => a + b, 0) || 1;
    return Object.entries(counts).map(([k, v]) => ({ k, p: Math.round((v / total) * 100) }));
  }, [nodes]);

  if (err) return <p className="text-pink">{err}</p>;
  if (!repo) return <div className="h-40 animate-pulse rounded-[28px] bg-paper/5" />;

  const items = (node: Node): MenuItem[] => [
    {
      label: "Open",
      onSelect: () => {
        if (node.kind === "folder") setParent(node.id);
        else window.location.assign(`/app/files/${node.id}`);
      },
    },
    { label: "Download", disabled: node.kind !== "file", onSelect: () => window.open(`/api/dl/${node.id}`) },
    { label: "Rename", onSelect: () => setRename({ id: node.id, name: node.name }) },
    { label: "Delete", danger: true, onSelect: () => setDel(node) },
  ];

  return (
    <div onContextMenu={(e) => e.preventDefault()}>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-sm text-muted">
            {repo.owner_username} / <span className="text-paper">{repo.name}</span>
          </p>
          <h1 className="mt-1 font-kunz text-3xl">{repo.name}</h1>
          <p className="mt-2 max-w-xl text-sm text-muted">{repo.description || "No description"}</p>
          <div className="mt-3 flex flex-wrap gap-3 text-sm text-muted">
            <span>{repo.visibility}</span>
            <span>{repo.stars_count} stars</span>
            <span>
              {(repo.rating_count ? repo.rating_sum / repo.rating_count : 0).toFixed(1)} rating
            </span>
            <span>Updated {timeAgo(repo.updated_at)}</span>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className="rounded-xl border border-line px-3 py-2 text-sm"
            onClick={() => void toggleStar({ data: { type: "repo", id: repo.id } }).then(load)}
          >
            {repo.starred ? "Unstar" : "Star"}
          </button>
          <a href={`/api/repo-zip/${repo.id}`} className="rounded-xl bg-sky px-3 py-2 text-sm font-medium text-ink">
            Download ZIP
          </a>
          <button
            type="button"
            className="rounded-xl border border-line px-3 py-2 text-sm"
            onClick={() =>
              void createShare({
                data: { resourceType: "repo", resourceId: repo.id, permission: "view_download", ttlSeconds: 3600 },
              }).then((s) => navigator.clipboard.writeText(`${window.location.origin}/share/${s.token}`))
            }
          >
            Share
          </button>
        </div>
      </div>
      <div className="mt-4 flex items-center gap-3">
        <Stars
          value={repo.my_rating ?? 0}
          onChange={(n) => void rateResource({ data: { type: "repo", id: repo.id, stars: n } }).then(load)}
        />
        <span className="text-xs text-muted">Rate this public repository</span>
      </div>
      {langs.length ? (
        <div className="mt-4 flex h-2 overflow-hidden rounded-full">
          {langs.map((l) => (
            <div key={l.k} className="bg-sky" style={{ width: `${l.p}%`, opacity: 0.4 + l.p / 200 }} title={`${l.k} ${l.p}%`} />
          ))}
        </div>
      ) : null}
      <div className="mt-6 flex gap-2 text-sm">
        {(["code", "issues", "settings"] as const).map((t) => (
          <button
            key={t}
            type="button"
            className={`rounded-full px-3 py-1 ${tab === t ? "bg-paper/10 text-sky" : "text-muted"}`}
            onClick={() => setTab(t)}
          >
            {t}
          </button>
        ))}
      </div>
      {tab === "code" ? (
        <div className="mt-4 grid gap-4 lg:grid-cols-[1fr_280px]">
          <div>
            <div className="mb-3 flex flex-wrap gap-2">
              <button type="button" className="rounded-xl border border-line px-3 py-1.5 text-sm" onClick={() => setFolderOpen(true)}>
                New folder
              </button>
              <button type="button" className="rounded-xl border border-line px-3 py-1.5 text-sm" onClick={() => setNewFile(true)}>
                New file
              </button>
            </div>
            <FileUploader repositoryId={id} parentId={parent} visibility={repo.visibility as "public" | "private"} onDone={load} />
            <div className="glass mt-4 overflow-hidden rounded-[22px]">
              {parent ? (
                <button type="button" className="block w-full px-4 py-2 text-left text-sm text-muted" onClick={() => setParent(nodes.find((n) => n.id === parent)?.parent_id ?? null)}>
                  ..
                </button>
              ) : null}
              {children.map((n) => (
                <button
                  key={n.id}
                  type="button"
                  className="flex w-full items-center justify-between border-t border-line px-4 py-2 text-left text-sm hover:bg-paper/5"
                  onClick={() => (n.kind === "folder" ? setParent(n.id) : window.location.assign(`/app/files/${n.id}`))}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    setMenu({ x: e.clientX, y: e.clientY, node: n });
                  }}
                >
                  <span>{n.kind === "folder" ? `${n.name}/` : n.name}</span>
                  <span className="text-muted">{n.kind === "file" ? formatBytes(n.size_bytes) : ""}</span>
                </button>
              ))}
            </div>
            {readme ? (
              <div className="glass mt-4 rounded-[22px] p-5">
                <p className="text-xs uppercase tracking-wide text-muted">README.md</p>
                <a href={`/app/files/${readme.id}`} className="mt-2 inline-block text-sky">
                  Open README
                </a>
              </div>
            ) : null}
          </div>
          <aside className="glass h-fit rounded-[22px] p-4 text-sm">
            <p className="text-xs uppercase tracking-wide text-muted">About</p>
            <p className="mt-2">{repo.description || "No description"}</p>
            <p className="mt-4 text-muted">{repo.downloads_count} zip downloads</p>
          </aside>
        </div>
      ) : null}
      {tab === "issues" ? (
        <div className="mt-4">
          <div className="flex gap-2">
            <input value={issueTitle} onChange={(e) => setIssueTitle(e.target.value)} placeholder="Issue title" className="flex-1 rounded-xl border border-line bg-ink/40 px-3 py-2 text-sm" />
            <button
              type="button"
              className="rounded-xl bg-sky px-3 py-2 text-sm text-ink"
              onClick={() =>
                void createIssue({ data: { repositoryId: id, title: issueTitle } }).then(() => {
                  setIssueTitle("");
                  load();
                })
              }
            >
              Open issue
            </button>
          </div>
          <ul className="mt-4 space-y-2">
            {issues.map((i) => (
              <li key={i.id} className="glass flex items-center justify-between rounded-2xl p-3 text-sm">
                <span>
                  #{i.number} {i.title} <span className="text-muted">@{i.author}</span>
                </span>
                <button type="button" className="text-muted" onClick={() => void closeIssue({ data: { id: i.id, status: i.status === "open" ? "closed" : "open" } }).then(load)}>
                  {i.status}
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {tab === "settings" && repo.is_owner ? (
        <div className="glass mt-4 max-w-lg space-y-3 rounded-[22px] p-5">
          <button
            type="button"
            className="rounded-xl border border-line px-3 py-2 text-sm"
            onClick={() => void updateRepo({ data: { id: repo.id, visibility: repo.visibility === "public" ? "private" : "public" } }).then(load)}
          >
            Make {repo.visibility === "public" ? "private" : "public"}
          </button>
        </div>
      ) : null}
      {menu ? <ContextMenu x={menu.x} y={menu.y} items={items(menu.node)} onClose={() => setMenu(null)} /> : null}
      <PromptDialog open={!!rename} title="Rename" label="Name" value={rename?.name ?? ""} onChange={(v) => setRename((r) => (r ? { ...r, name: v } : r))} onCancel={() => setRename(null)} onSubmit={() => rename && void renameNode({ data: rename }).then(() => { setRename(null); load(); })} />
      <PromptDialog open={folderOpen} title="New folder" label="Name" value={folderName} onChange={setFolderName} onCancel={() => setFolderOpen(false)} submitLabel="Create" onSubmit={() => void createFolder({ data: { repositoryId: id, parentId: parent, name: folderName } }).then(() => { setFolderOpen(false); setFolderName(""); load(); })} />
      <PromptDialog
        open={newFile}
        title="New file"
        label="Filename"
        value={fileName}
        onChange={setFileName}
        onCancel={() => setNewFile(false)}
        submitLabel="Create"
        onSubmit={() =>
          void createTextFile({ data: { repositoryId: id, parentId: parent, name: fileName, content: fileBody, visibility: repo.visibility } }).then(() => {
            setNewFile(false);
            load();
          })
        }
      />
      {newFile ? (
        <textarea value={fileBody} onChange={(e) => setFileBody(e.target.value)} className="mt-3 w-full rounded-xl border border-line bg-ink/40 p-3 font-mono text-sm" placeholder="File contents" />
      ) : null}
      <ConfirmDialog open={!!del} title="Delete" body={`Delete ${del?.name}?`} danger confirmLabel="Delete" onCancel={() => setDel(null)} onConfirm={() => del && void deleteNode({ data: { id: del.id } }).then(() => { setDel(null); load(); })} />
    </div>
  );
}
