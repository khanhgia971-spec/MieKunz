import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { createAppProject, listMyApps } from "@/lib/miekunz/apps";
import { FileUploader } from "@/components/files/Uploader";

export const Route = createFileRoute("/app/apps")({ component: AppsHome });

function AppsHome() {
  const [apps, setApps] = useState<Awaited<ReturnType<typeof listMyApps>>>([]);
  const [name, setName] = useState("");
  useEffect(() => {
    void listMyApps().then(setApps);
  }, []);
  return (
    <div>
      <h1 className="font-kunz text-3xl">My Apps</h1>
      <p className="mt-2 text-sm text-muted">Upload a finished binary, or send source into App Builder.</p>
      <div className="glass mt-6 rounded-[22px] p-5">
        <h2 className="font-medium">Quick create + upload source zip</h2>
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="App name" className="mt-3 w-full rounded-xl border border-line bg-ink/40 px-3 py-2" />
        <button
          type="button"
          className="mt-3 rounded-xl bg-sky px-4 py-2 text-sm text-ink"
          onClick={() =>
            name &&
            void createAppProject({ data: { name, template: "web" } }).then(() => listMyApps().then(setApps))
          }
        >
          Create project
        </button>
        <div className="mt-4">
          <p className="mb-2 text-sm text-muted">Or drop files into your personal Files, then attach from the project page.</p>
          <FileUploader onDone={() => undefined} />
        </div>
      </div>
      <div className="mt-6 grid gap-3 sm:grid-cols-2">
        {apps.map((a) => (
          <Link key={a.id} to="/app/builder/$id" params={{ id: a.id }} className="glass rounded-[22px] p-4">
            <p className="font-medium">{a.name}</p>
            <p className="text-sm text-muted">
              v{a.version} · {a.status} · {a.visibility}
            </p>
          </Link>
        ))}
      </div>
    </div>
  );
}
