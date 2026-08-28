import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Modal } from "@/components/ui/dialog";
import { createAppProject, listMyApps, platformStatus } from "@/lib/miekunz/apps";

export const Route = createFileRoute("/app/builder")({ component: Builder });

function Builder() {
  const [apps, setApps] = useState<Awaited<ReturnType<typeof listMyApps>>>([]);
  const [status, setStatus] = useState<Awaited<ReturnType<typeof platformStatus>> | null>(null);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [pkg, setPkg] = useState("");
  const [type, setType] = useState("web");
  const [template, setTemplate] = useState("web");
  const load = () => void listMyApps().then(setApps);
  useEffect(() => {
    load();
    void platformStatus().then(setStatus);
  }, []);
  return (
    <div>
      <div className="flex items-center justify-between">
        <h1 className="font-kunz text-3xl">App Builder</h1>
        <div className="flex gap-2">
          <Link to="/app/apps" className="rounded-xl border border-line px-3 py-2 text-sm">
            Upload app
          </Link>
          <button type="button" className="rounded-xl bg-sky px-3 py-2 text-sm font-medium text-ink" onClick={() => setOpen(true)}>
            Create app
          </button>
        </div>
      </div>
      <div className="mt-4 flex flex-wrap gap-2 text-xs">
        {status?.platforms.map((p) => (
          <span key={p.id} className="rounded-full border border-line px-3 py-1">
            {p.label} · {p.status.replace("_", " ")}
          </span>
        ))}
      </div>
      <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {apps.map((a) => (
          <Link key={a.id} to="/app/builder/$id" params={{ id: a.id }} className="glass rounded-[22px] p-4">
            <p className="font-medium">{a.name}</p>
            <p className="text-sm text-muted">
              v{a.version} · {a.project_type} · {a.visibility}
            </p>
          </Link>
        ))}
      </div>
      <Modal open={open} onClose={() => setOpen(false)} title="New app project">
        <label className="block text-sm text-muted">
          App name
          <input value={name} onChange={(e) => setName(e.target.value)} className="mt-1 w-full rounded-xl border border-line bg-ink/40 px-3 py-2" />
        </label>
        <label className="mt-3 block text-sm text-muted">
          Package / bundle ID
          <input value={pkg} onChange={(e) => setPkg(e.target.value)} placeholder="com.example.app" className="mt-1 w-full rounded-xl border border-line bg-ink/40 px-3 py-2" />
        </label>
        <label className="mt-3 block text-sm text-muted">
          Project type
          <select value={type} onChange={(e) => setType(e.target.value)} className="mt-1 w-full rounded-xl border border-line bg-ink/40 px-3 py-2">
            <option value="web">Web</option>
            <option value="react">React</option>
            <option value="electron">Electron</option>
            <option value="flutter">Flutter</option>
            <option value="android">Android native</option>
          </select>
        </label>
        <label className="mt-3 block text-sm text-muted">
          Template
          <select value={template} onChange={(e) => setTemplate(e.target.value)} className="mt-1 w-full rounded-xl border border-line bg-ink/40 px-3 py-2">
            <option value="web">Empty web app</option>
            <option value="react">React app</option>
            <option value="electron">Electron app</option>
            <option value="flutter">Flutter app</option>
            <option value="android">Android app</option>
          </select>
        </label>
        <button
          type="button"
          className="mt-4 w-full rounded-xl bg-sky py-2 text-sm font-medium text-ink"
          onClick={() =>
            void createAppProject({ data: { name, packageId: pkg || undefined, projectType: type, template } }).then(() => {
              setOpen(false);
              load();
            })
          }
        >
          Create
        </button>
      </Modal>
    </div>
  );
}
