import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { ConfirmDialog, Modal, PromptDialog } from "@/components/ui/dialog";
import { createRepo, deleteRepo, listMyRepos } from "@/lib/miekunz/data";
import { timeAgo } from "@/lib/utils";

export const Route = createFileRoute("/app/repos")({ component: ReposPage });

function ReposPage() {
  const [rows, setRows] = useState<Awaited<ReturnType<typeof listMyRepos>>>([]);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [desc, setDesc] = useState("");
  const [vis, setVis] = useState<"private" | "public">("private");
  const [del, setDel] = useState<string | null>(null);
  const load = () => void listMyRepos().then(setRows);
  useEffect(() => {
    load();
  }, []);
  return (
    <div>
      <div className="flex items-center justify-between">
        <h1 className="font-kunz text-3xl">Repositories</h1>
        <button type="button" className="rounded-xl bg-sky px-4 py-2 text-sm font-medium text-ink" onClick={() => setOpen(true)}>
          New repository
        </button>
      </div>
      <ul className="mt-6 space-y-3">
        {rows.length === 0 ? <p className="text-sm text-muted">No repositories yet.</p> : null}
        {rows.map((r) => (
          <li key={r.id} className="glass flex items-center justify-between rounded-[22px] p-4">
            <Link to="/app/repos/$id" params={{ id: r.id }} className="min-w-0">
              <p className="font-medium">{r.name}</p>
              <p className="truncate text-sm text-muted">
                {r.visibility} · {r.stars_count} stars · {timeAgo(r.updated_at)}
              </p>
            </Link>
            <button type="button" className="text-sm text-pink" onClick={() => setDel(r.id)}>
              Delete
            </button>
          </li>
        ))}
      </ul>
      <Modal open={open} onClose={() => setOpen(false)} title="Create repository">
        <label className="block text-sm text-muted">
          Name
          <input value={name} onChange={(e) => setName(e.target.value)} className="mt-1 w-full rounded-xl border border-line bg-ink/40 px-3 py-2 text-paper" />
        </label>
        <label className="mt-3 block text-sm text-muted">
          Description
          <textarea value={desc} onChange={(e) => setDesc(e.target.value)} className="mt-1 w-full rounded-xl border border-line bg-ink/40 px-3 py-2 text-paper" />
        </label>
        <label className="mt-3 flex items-center gap-2 text-sm">
          <input type="checkbox" checked={vis === "public"} onChange={(e) => setVis(e.target.checked ? "public" : "private")} />
          Public
        </label>
        <button
          type="button"
          className="mt-4 w-full rounded-xl bg-sky py-2 text-sm font-medium text-ink"
          onClick={() =>
            void createRepo({ data: { name, description: desc, visibility: vis } }).then(() => {
              setOpen(false);
              setName("");
              setDesc("");
              load();
            })
          }
        >
          Create
        </button>
      </Modal>
      <ConfirmDialog
        open={!!del}
        title="Delete repository"
        body="This removes the tree and files in this repository."
        danger
        confirmLabel="Delete"
        onCancel={() => setDel(null)}
        onConfirm={() => {
          if (!del) return;
          void deleteRepo({ data: { id: del } }).then(() => {
            setDel(null);
            load();
          });
        }}
      />
    </div>
  );
}
