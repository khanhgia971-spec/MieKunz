import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { discover } from "@/lib/miekunz/data";
import { formatBytes, timeAgo } from "@/lib/utils";

export const Route = createFileRoute("/app/discover")({ component: Discover });

function Discover() {
  const [q, setQ] = useState("");
  const [kind, setKind] = useState<"all" | "repos" | "files" | "apps" | "people">("all");
  const [data, setData] = useState<Awaited<ReturnType<typeof discover>> | null>(null);
  useEffect(() => {
    const t = window.setTimeout(() => {
      void discover({ data: { q, kind } }).then(setData);
    }, 200);
    return () => window.clearTimeout(t);
  }, [q, kind]);
  return (
    <div>
      <h1 className="font-kunz text-3xl">Discover</h1>
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search public repos, files, apps, people" className="mt-4 w-full rounded-xl border border-line bg-ink/40 px-3 py-2" />
      <div className="mt-3 flex flex-wrap gap-2 text-sm">
        {(["all", "repos", "files", "apps", "people"] as const).map((k) => (
          <button key={k} type="button" className={`rounded-full px-3 py-1 ${kind === k ? "bg-sky text-ink" : "border border-line"}`} onClick={() => setKind(k)}>
            {k}
          </button>
        ))}
      </div>
      {!data ? <div className="mt-6 h-32 animate-pulse rounded-[22px] bg-paper/5" /> : null}
      {data?.repos.length ? (
        <section className="mt-6">
          <h2 className="font-medium">Repositories</h2>
          <ul className="mt-2 space-y-2">
            {data.repos.map((r) => (
              <li key={r.id} className="glass rounded-2xl p-4">
                <Link to="/u/$username" params={{ username: r.owner_username }} className="text-sky">
                  {r.owner_username}
                </Link>
                <span className="text-muted"> / </span>
                <Link to="/app/repos/$id" params={{ id: r.id }}>
                  {r.name}
                </Link>
                <p className="text-sm text-muted">{r.description} · {r.stars_count} stars · {timeAgo(r.updated_at)}</p>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {data?.files.length ? (
        <section className="mt-6">
          <h2 className="font-medium">Files</h2>
          <ul className="mt-2 space-y-2">
            {data.files.map((f) => (
              <li key={f.id} className="glass flex justify-between rounded-2xl p-4 text-sm">
                <Link to="/d/$code" params={{ code: f.id }}>{f.name}</Link>
                <span className="text-muted">{formatBytes(f.size_bytes)}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {data?.apps.length ? (
        <section className="mt-6">
          <h2 className="font-medium">Apps</h2>
          <div className="mt-2 grid gap-3 sm:grid-cols-2">
            {data.apps.map((a) => (
              <Link key={a.id} to="/apps/$slug" params={{ slug: a.slug }} className="glass rounded-2xl p-4">
                <p className="font-medium">{a.name}</p>
                <p className="text-sm text-muted">v{a.version} · {a.owner_username}</p>
              </Link>
            ))}
          </div>
        </section>
      ) : null}
      {data?.people.length ? (
        <section className="mt-6">
          <h2 className="font-medium">People</h2>
          <ul className="mt-2 space-y-2">
            {data.people.map((p) => (
              <li key={p.username}>
                <Link to="/u/$username" params={{ username: p.username }} className="text-sky">
                  @{p.username}
                </Link>
                <span className="text-muted"> {p.display_name}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
