import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { LogoMark, Mascot } from "@/components/brand/Mascot";
import { getPublicProfile } from "@/lib/miekunz/data";

export const Route = createFileRoute("/u/$username")({ component: PublicProfile });

function PublicProfile() {
  const { username } = Route.useParams();
  const [data, setData] = useState<Awaited<ReturnType<typeof getPublicProfile>> | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    void getPublicProfile({ data: { username } })
      .then(setData)
      .catch((e: unknown) => setErr(e instanceof Error ? e.message : "Not found"));
  }, [username]);
  return (
    <main className="min-h-screen bg-ink px-4 py-10 text-paper">
      <div className="mx-auto max-w-3xl">
        <Link to="/" className="flex items-center gap-2">
          <Mascot className="h-8 w-8" />
          <LogoMark />
        </Link>
        {err ? <p className="mt-10 text-pink">{err}</p> : null}
        {data ? (
          <div className="mt-10">
            <h1 className="font-kunz text-4xl">{data.displayName}</h1>
            <p className="text-muted">@{data.username}</p>
            <p className="mt-4 text-sm">{data.bio}</p>
            <h2 className="mt-8 font-medium">Repositories</h2>
            <ul className="mt-2 space-y-2">
              {data.repos.map((r) => (
                <li key={r.id} className="glass rounded-2xl p-4">
                  <p>{r.name}</p>
                  <p className="text-sm text-muted">{r.description}</p>
                </li>
              ))}
            </ul>
            <h2 className="mt-8 font-medium">Apps</h2>
            <ul className="mt-2 space-y-2">
              {data.apps.map((a) => (
                <li key={a.id}>
                  <Link to="/apps/$slug" params={{ slug: a.slug }} className="text-sky">
                    {a.name}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    </main>
  );
}
