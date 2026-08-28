import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import {
  beginArtifactUpload,
  completeArtifactUpload,
  getAppProject,
  platformStatus,
  publishRelease,
  startBuild,
  updateAppProject,
  uploadArtifactChunk,
} from "@/lib/miekunz/apps";
import { MAX_CHUNK_SIZE } from "@/lib/miekunz/constants";
import { formatBytes } from "@/lib/utils";

export const Route = createFileRoute("/app/builder/$id")({ component: AppProject });

function AppProject() {
  const { id } = Route.useParams();
  const [app, setApp] = useState<Awaited<ReturnType<typeof getAppProject>> | null>(null);
  const [status, setStatus] = useState<Awaited<ReturnType<typeof platformStatus>> | null>(null);
  const [targets, setTargets] = useState<string[]>(["web"]);
  const [wrap, setWrap] = useState<"original" | "zip">("original");
  const [logs, setLogs] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const load = useCallback(() => {
    void getAppProject({ data: { id } }).then(setApp);
  }, [id]);
  useEffect(() => {
    load();
    void platformStatus().then(setStatus);
  }, [load]);

  async function uploadArtifact(file: File) {
    const begin = await beginArtifactUpload({
      data: { projectId: id, filename: file.name, size: file.size, wrap },
    });
    const chunkSize = begin.chunkSize || MAX_CHUNK_SIZE;
    let index = 0;
    for (let offset = 0; offset < file.size; offset += chunkSize) {
      const blob = file.slice(offset, offset + chunkSize);
      const buf = await blob.arrayBuffer();
      const bytes = new Uint8Array(buf);
      let s = "";
      for (let i = 0; i < bytes.length; i += 1) s += String.fromCharCode(bytes[i]!);
      await uploadArtifactChunk({ data: { artifactId: begin.id, index, data: btoa(s) } });
      index += 1;
    }
    const done = await completeArtifactUpload({ data: { artifactId: begin.id } });
    setMsg(`Saved ${done.filename} (${formatBytes(done.size)})${done.wrapped ? " wrapped as zip" : " original format"}`);
    load();
  }

  if (!app) return <div className="h-32 animate-pulse rounded-[22px] bg-paper/5" />;

  return (
    <div>
      <h1 className="font-kunz text-3xl">{app.name}</h1>
      <p className="text-sm text-muted">
        {app.package_id} · v{app.version} ({app.build_number}) · {app.visibility}
      </p>
      <div className="mt-4 flex flex-wrap gap-2">
        <button
          type="button"
          className="rounded-xl border border-line px-3 py-2 text-sm"
          onClick={() => void updateAppProject({ data: { id, visibility: app.visibility === "public" ? "private" : "public" } }).then(load)}
        >
          Make {app.visibility === "public" ? "private" : "public"}
        </button>
        <button
          type="button"
          className="rounded-xl bg-sky px-3 py-2 text-sm font-medium text-ink"
          onClick={() =>
            void startBuild({ data: { projectId: id, platforms: targets } }).then((b) => {
              setLogs(String(b.logs ?? ""));
              setMsg(`Build ${b.publicId}: ${b.status}${b.error ? ` — ${b.error}` : ""}`);
              load();
            })
          }
        >
          Build app
        </button>
        <button
          type="button"
          className="rounded-xl border border-line px-3 py-2 text-sm"
          onClick={() => void publishRelease({ data: { projectId: id, visibility: app.visibility as "public" | "private" } }).then(load)}
        >
          Publish release
        </button>
      </div>
      <div className="mt-4 flex flex-wrap gap-2 text-sm">
        {status?.platforms.map((p) => (
          <label key={p.id} className="flex items-center gap-2 rounded-full border border-line px-3 py-1">
            <input
              type="checkbox"
              checked={targets.includes(p.id)}
              onChange={(e) =>
                setTargets((t) => (e.target.checked ? [...t, p.id] : t.filter((x) => x !== p.id)))
              }
            />
            {p.label}
            <span className="text-xs text-muted">{p.status.replace("_", " ")}</span>
          </label>
        ))}
      </div>
      <div className="glass mt-6 rounded-[22px] p-5">
        <h2 className="font-medium">Upload finished app</h2>
        <p className="mt-1 text-sm text-muted">
          IPA stays IPA, APK stays APK — or wrap into a zip. Native compile requires a configured builder.
        </p>
        <label className="mt-3 flex items-center gap-2 text-sm">
          <input type="radio" checked={wrap === "original"} onChange={() => setWrap("original")} />
          Keep original format
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="radio" checked={wrap === "zip"} onChange={() => setWrap("zip")} />
          Wrap in zip
        </label>
        <input
          type="file"
          className="mt-3 block"
          onChange={(e) => e.target.files?.[0] && void uploadArtifact(e.target.files[0])}
        />
      </div>
      {msg ? <p className="mt-3 text-sm text-sky">{msg}</p> : null}
      {logs ? <pre className="mt-4 max-h-64 overflow-auto rounded-2xl bg-ink/60 p-4 text-xs">{logs}</pre> : null}
      <h2 className="mt-8 font-medium">Artifacts</h2>
      <ul className="mt-2 space-y-2">
        {app.artifacts.map((a) => (
          <li key={a.id} className="glass flex items-center justify-between rounded-2xl p-3 text-sm">
            <span>
              {a.filename} · {a.platform}/{a.architecture} · {formatBytes(a.size_bytes)} · {a.wrap_format}
            </span>
            <a href={`/api/artifact/${a.id}`} className="text-sky">
              Download
            </a>
          </li>
        ))}
      </ul>
      <h2 className="mt-8 font-medium">Build history</h2>
      <ul className="mt-2 space-y-2 text-sm">
        {app.builds.map((b) => (
          <li key={b.id} className="glass rounded-2xl p-3">
            {b.public_id} · {b.version} · {b.status} · {b.platforms}
            {b.error_message ? <p className="text-pink">{b.error_message}</p> : null}
          </li>
        ))}
      </ul>
    </div>
  );
}
