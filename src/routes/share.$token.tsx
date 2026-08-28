import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { LogoMark, Mascot } from "@/components/brand/Mascot";
import { Countdown } from "@/components/share/ShareBits";
import { consumeShare } from "@/lib/miekunz/data";

export const Route = createFileRoute("/share/$token")({ component: ShareView });

function ShareView() {
  const { token } = Route.useParams();
  const [res, setRes] = useState<Awaited<ReturnType<typeof consumeShare>> | null>(null);
  useEffect(() => {
    void consumeShare({ data: { token } }).then(setRes);
  }, [token]);
  if (!res) return <main className="grid min-h-screen place-items-center bg-ink text-paper">Loading…</main>;
  if (!res.ok) {
    return (
      <main className="grid min-h-screen place-items-center bg-ink px-4 text-paper">
        <div className="glass max-w-md rounded-[28px] p-8 text-center">
          <Mascot className="mx-auto h-14 w-14" />
          <h1 className="mt-4 font-kunz text-2xl">{res.message}</h1>
          <Link to="/" className="mt-6 inline-block text-sky">
            Back to MieKunz
          </Link>
        </div>
      </main>
    );
  }
  const href =
    res.resourceType === "file"
      ? `/d/${token}`
      : res.resourceType === "repo"
        ? `/api/repo-zip/${res.resourceId}?token=${encodeURIComponent(token)}`
        : `/d/${token}`;
  return (
    <main className="grid min-h-screen place-items-center bg-ink px-4 text-paper">
      <div className="glass max-w-md rounded-[28px] p-8 text-center">
        <LogoMark />
        <h1 className="mt-4 font-kunz text-2xl">{res.title}</h1>
        <p className="mt-2 text-sm text-muted">
          Expires in <Countdown expiresAt={res.expiresAt} serverNow={res.serverNow} />
        </p>
        <Link to="/d/$code" params={{ code: token }} className="mt-6 inline-block rounded-full bg-sky px-6 py-2 text-sm font-medium text-ink">
          Continue
        </Link>
        {res.permission !== "view" ? (
          <a href={href} className="mt-3 block text-sm text-sky">
            Direct download
          </a>
        ) : null}
      </div>
    </main>
  );
}
