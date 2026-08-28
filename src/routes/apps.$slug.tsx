import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { LogoMark, Mascot } from "@/components/brand/Mascot";
import { Stars } from "@/components/share/ShareBits";
import { getPublicApp } from "@/lib/miekunz/apps";
import { rateResource } from "@/lib/miekunz/data";
import { formatBytes } from "@/lib/utils";

export const Route = createFileRoute("/apps/$slug")({ component: PublicApp });

function PublicApp() {
  const { slug } = Route.useParams();
  const [app, setApp] = useState<Awaited<ReturnType<typeof getPublicApp>> | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    void getPublicApp({ data: { slug } })
      .then(setApp)
      .catch((e: unknown) => setErr(e instanceof Error ? e.message : "Not found"));
  }, [slug]);
  return (
    <main className="min-h-screen bg-ink px-4 py-10 text-paper">
      <div className="mx-auto max-w-3xl">
        <Link to="/" className="flex items-center gap-2">
          <Mascot className="h-8 w-8" />
          <LogoMark />
        </Link>
        {err ? <p className="mt-10 text-pink">{err}</p> : null}
        {app ? (
          <div className="mt-10">
            <h1 className="font-kunz text-4xl">{app.name}</h1>
            <p className="text-muted">
              by {app.owner.display_name} · v{app.version} · {app.category} · {app.license}
            </p>
            <p className="mt-4 max-w-xl text-sm">{app.description}</p>
            <div className="mt-4 flex items-center gap-3">
              <Stars
                value={app.ratingCount ? Math.round(app.ratingSum / app.ratingCount) : 0}
                onChange={(n) => void rateResource({ data: { type: "app", id: app.id, stars: n } })}
              />
              <span className="text-sm text-muted">{app.downloads} downloads</span>
            </div>
            <h2 className="mt-8 font-medium">Downloads</h2>
            <ul className="mt-3 space-y-2">
              {app.artifacts.map((a) => (
                <li key={a.id} className="glass flex items-center justify-between rounded-2xl p-4 text-sm">
                  <div>
                    <p>
                      {a.platform} · {a.architecture} · {a.filename}
                    </p>
                    <p className="text-muted">
                      {formatBytes(a.size_bytes)} · SHA-256 {a.sha256.slice(0, 16)}… · {a.signed_status} · {a.wrap_format}
                    </p>
                  </div>
                  <a href={`/api/artifact/${a.id}`} className="rounded-full bg-sky px-4 py-2 text-ink">
                    Download
                  </a>
                </li>
              ))}
            </ul>
            <h2 className="mt-8 font-medium">Releases</h2>
            <ul className="mt-2 space-y-3">
              {app.releases.map((r) => (
                <li key={r.id} className="glass rounded-2xl p-4">
                  <p className="font-medium">
                    {r.title} · {r.version}
                  </p>
                  <p className="text-sm text-muted whitespace-pre-wrap">{r.notes}</p>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    </main>
  );
}
