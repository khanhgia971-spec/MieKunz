import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { getDashboard, getSessionSnapshot, listMyRepos } from "@/lib/miekunz/data";
import { listMyApps } from "@/lib/miekunz/apps";
import { formatBytes } from "@/lib/utils";

export const Route = createFileRoute("/app/profile")({ component: Profile });

function Profile() {
  const [snap, setSnap] = useState<Awaited<ReturnType<typeof getSessionSnapshot>> | null>(null);
  const [dash, setDash] = useState<Awaited<ReturnType<typeof getDashboard>> | null>(null);
  const [repos, setRepos] = useState<Awaited<ReturnType<typeof listMyRepos>>>([]);
  const [apps, setApps] = useState<Awaited<ReturnType<typeof listMyApps>>>([]);
  useEffect(() => {
    void getSessionSnapshot().then(setSnap);
    void getDashboard().then(setDash);
    void listMyRepos().then(setRepos);
    void listMyApps().then(setApps);
  }, []);
  const p = snap?.profile;
  if (!p) return <div className="h-32 animate-pulse rounded-[22px] bg-paper/5" />;
  return (
    <div>
      <div className="flex items-center gap-4">
        {p.avatar_data ? (
          <img src={p.avatar_data} alt="" className="h-16 w-16 rounded-full object-cover" />
        ) : (
          <div className="grid h-16 w-16 place-items-center rounded-full bg-paper/10 text-xl">{p.display_name[0]}</div>
        )}
        <div>
          <h1 className="font-kunz text-3xl">{p.display_name}</h1>
          <p className="text-muted">@{p.username}</p>
        </div>
      </div>
      <p className="mt-4 max-w-xl text-sm text-muted">{p.bio || "No bio yet."}</p>
      <p className="mt-2 text-sm text-muted">{dash ? `${formatBytes(dash.storage)} used · ${dash.files} files` : ""}</p>
      <Link to="/app/settings" className="mt-4 inline-block text-sm text-sky">
        Edit profile
      </Link>
      <h2 className="mt-8 font-medium">Public repositories</h2>
      <ul className="mt-2 space-y-2">
        {repos.filter((r) => r.visibility === "public").map((r) => (
          <li key={r.id}>
            <Link to="/app/repos/$id" params={{ id: r.id }} className="text-sky">
              {r.name}
            </Link>
          </li>
        ))}
      </ul>
      <h2 className="mt-8 font-medium">Apps</h2>
      <ul className="mt-2 space-y-2">
        {apps.map((a) => (
          <li key={a.id}>
            <Link to="/app/builder/$id" params={{ id: a.id }}>
              {a.name} v{a.version}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
