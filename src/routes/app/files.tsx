import { createFileRoute, Link } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import { FileUploader } from "@/components/files/Uploader";
import { ConfirmDialog, PromptDialog } from "@/components/ui/dialog";
import { ContextMenu, type MenuItem } from "@/components/ui/menu";
import {
  createFolder,
  createShare,
  deleteNode,
  listMyFiles,
  renameNode,
  setFileVisibility,
} from "@/lib/miekunz/data";
import { formatBytes, timeAgo } from "@/lib/utils";

export const Route = createFileRoute("/app/files")({ component: FilesPage });

type Row = Awaited<ReturnType<typeof listMyFiles>>[number];

function FilesPage() {
  const [parent, setParent] = useState<string | null>(null);
  const [trail, setTrail] = useState<{ id: string | null; name: string }[]>([{ id: null, name: "Files" }]);
  const [rows, setRows] = useState<Row[]>([]);
  const [q, setQ] = useState("");
  const [menu, setMenu] = useState<{ x: number; y: number; row: Row } | null>(null);
  const [rename, setRename] = useState<{ id: string; name: string } | null>(null);
  const [del, setDel] = useState<Row | null>(null);
  const [folderOpen, setFolderOpen] = useState(false);
  const [folderName, setFolderName] = useState("");
  const [toast, setToast] = useState<string | null>(null);

  const load = useCallback(() => {
    void listMyFiles({ data: { parentId: parent, q: q || undefined } }).then(setRows);
  }, [parent, q]);
  useEffect(() => {
    load();
  }, [load]);

  function openFolder(row: Row) {
    setParent(row.id);
    setTrail((t) => [...t, { id: row.id, name: row.name }]);
  }

  const menuItems = (row: Row): MenuItem[] => [
    {
      label: "Open",
      onSelect: () => {
        if (row.kind === "folder") openFolder(row);
        else window.location.assign(`/app/files/${row.id}`);
      },
    },
    { label: "Download", onSelect: () => window.open(`/api/dl/${row.id}`, "_blank"), disabled: row.kind !== "file" },
    {
      label: "Share",
      onSelect: () => {
        void createShare({
          data: { resourceType: "file", resourceId: row.id, permission: "view_download", ttlSeconds: 600 },
        }).then((s) => {
          const url = `${window.location.origin}/d/${s.token}`;
          void navigator.clipboard.writeText(url);
          setToast("Share link copied");
        });
      },
    },
    { label: "Rename", onSelect: () => setRename({ id: row.id, name: row.name }) },
    {
      label: row.visibility === "public" ? "Make private" : "Make public",
      onSelect: () =>
        void setFileVisibility({
          data: { id: row.id, visibility: row.visibility === "public" ? "private" : "public" },
        }).then(load),
    },
    { label: "Delete", danger: true, onSelect: () => setDel(row) },
  ];

  return (
    <div onContextMenu={(e) => e.preventDefault()}>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-kunz text-3xl">Files</h1>
          <nav className="mt-2 flex flex-wrap gap-1 text-sm text-muted">
            {trail.map((t, i) => (
              <button
                key={`${t.id}-${i}`}
                type="button"
                className="hover:text-paper"
                onClick={() => {
                  setParent(t.id);
                  setTrail(trail.slice(0, i + 1));
                }}
              >
                {t.name}
                {i < trail.length - 1 ? " /" : ""}
              </button>
            ))}
          </nav>
        </div>
        <div className="flex gap-2">
          <button type="button" className="rounded-xl border border-line px-3 py-2 text-sm" onClick={() => setFolderOpen(true)}>
            New folder
          </button>
        </div>
      </div>
      <input
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Search files"
        className="mt-4 w-full rounded-xl border border-line bg-ink/40 px-3 py-2 text-sm"
      />
      <div className="mt-4">
        <FileUploader parentId={parent} onDone={load} />
      </div>
      <div className="mt-6 overflow-hidden rounded-[22px] border border-line">
        <div className="hidden grid-cols-12 bg-paper/5 px-4 py-2 text-xs uppercase tracking-wide text-muted md:grid">
          <span className="col-span-5">Name</span>
          <span className="col-span-2">Type</span>
          <span className="col-span-2">Size</span>
          <span className="col-span-2">Updated</span>
          <span>Vis</span>
        </div>
        {rows.length === 0 ? (
          <p className="px-4 py-10 text-sm text-muted">Nothing here yet.</p>
        ) : (
          rows.map((row) => (
            <div
              key={row.id}
              className="grid grid-cols-1 gap-1 border-t border-line px-4 py-3 text-sm md:grid-cols-12 md:items-center"
              onContextMenu={(e) => {
                e.preventDefault();
                setMenu({ x: e.clientX, y: e.clientY, row });
              }}
              onDoubleClick={() => (row.kind === "folder" ? openFolder(row) : window.location.assign(`/app/files/${row.id}`))}
            >
              <div className="col-span-5 truncate">
                {row.kind === "folder" ? (
                  <button type="button" className="text-sky" onClick={() => openFolder(row)}>
                    {row.name}
                  </button>
                ) : (
                  <Link to="/app/files/$id" params={{ id: row.id }} className="hover:text-sky">
                    {row.name}
                  </Link>
                )}
              </div>
              <span className="col-span-2 text-muted">{row.kind}</span>
              <span className="col-span-2 text-muted">{row.kind === "file" ? formatBytes(row.size_bytes) : "—"}</span>
              <span className="col-span-2 text-muted">{timeAgo(row.updated_at)}</span>
              <span className="text-muted">{row.visibility}</span>
            </div>
          ))
        )}
      </div>
      {menu ? <ContextMenu x={menu.x} y={menu.y} items={menuItems(menu.row)} onClose={() => setMenu(null)} /> : null}
      <PromptDialog
        open={!!rename}
        title="Rename"
        label="New name"
        value={rename?.name ?? ""}
        onChange={(v) => setRename((r) => (r ? { ...r, name: v } : r))}
        onCancel={() => setRename(null)}
        onSubmit={() => {
          if (!rename) return;
          void renameNode({ data: rename }).then(() => {
            setRename(null);
            load();
          });
        }}
      />
      <PromptDialog
        open={folderOpen}
        title="New folder"
        label="Folder name"
        value={folderName}
        onChange={setFolderName}
        onCancel={() => setFolderOpen(false)}
        submitLabel="Create"
        onSubmit={() => {
          void createFolder({ data: { parentId: parent, name: folderName } }).then(() => {
            setFolderOpen(false);
            setFolderName("");
            load();
          });
        }}
      />
      <ConfirmDialog
        open={!!del}
        title="Delete"
        body={`Delete ${del?.name}? This cannot be undone.`}
        confirmLabel="Delete"
        danger
        onCancel={() => setDel(null)}
        onConfirm={() => {
          if (!del) return;
          void deleteNode({ data: { id: del.id } }).then(() => {
            setDel(null);
            load();
          });
        }}
      />
      {toast ? (
        <button type="button" className="glass fixed bottom-20 left-1/2 z-40 -translate-x-1/2 rounded-full px-4 py-2 text-sm md:bottom-6" onClick={() => setToast(null)}>
          {toast}
        </button>
      ) : null}
    </div>
  );
}
