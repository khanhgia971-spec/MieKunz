import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { LogoMark, Mascot } from "@/components/brand/Mascot";
import { Countdown, QrCard } from "@/components/share/ShareBits";
import { getPublicFile, peekShare } from "@/lib/miekunz/data";
import { formatBytes } from "@/lib/utils";

export const Route = createFileRoute("/d/$code")({ component: DownloadPage });

function DownloadPage() {
  const { code } = Route.useParams();
  const [state, setState] = useState<{
    title: string;
    size: number | null;
    expiresAt?: string;
    permission?: string;
    href: string;
    message?: string;
    ok: boolean;
  } | null>(null);

  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      const peeked = await peekShare({ data: { token: code } }).catch(() => null);
      if (peeked && peeked.ok) {
        const href =
          peeked.resourceType === "file"
            ? `/api/dl/${peeked.resourceId}?token=${encodeURIComponent(code)}`
            : peeked.resourceType === "repo"
              ? `/api/repo-zip/${peeked.resourceId}?token=${encodeURIComponent(code)}`
              : `/apps/${peeked.resourceId}`;
        if (!cancelled)
          setState({
            ok: true,
            title: peeked.title,
            size: peeked.size,
            expiresAt: peeked.expiresAt,
            permission: peeked.permission,
            href,
          });
        return;
      }
      if (peeked && !peeked.ok) {
        if (!cancelled) setState({ ok: false, title: peeked.message, size: null, href: "#", message: peeked.message });
        return;
      }
      try {
        const file = await getPublicFile({ data: { id: code } });
        if (!cancelled)
          setState({
            ok: true,
            title: file.name,
            size: file.size_bytes,
            href: `/api/dl/${file.id}`,
            permission: "view_download",
          });
      } catch {
        if (!cancelled) setState({ ok: false, title: "Invalid share code.", size: null, href: "#", message: "Invalid share code." });
      }
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [code]);

  if (!state) {
    return (
      <main className="grid min-h-screen place-items-center bg-ink text-paper">
        <div className="h-24 w-64 animate-pulse rounded-[28px] bg-paper/10" />
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-ink px-4 py-10 text-paper">
      <div className="mx-auto flex max-w-lg flex-col items-center">
        <Link to="/" className="mb-8 flex items-center gap-2">
          <Mascot className="h-10 w-10" />
          <LogoMark />
        </Link>
        <div className="glass w-full rounded-[32px] p-8 text-center">
          {!state.ok ? (
            <>
              <h1 className="font-kunz text-2xl">{state.message}</h1>
              <Link to="/" className="mt-6 inline-block text-sky">
                Back to MieKunz
              </Link>
            </>
          ) : (
            <>
              <p className="text-xs uppercase tracking-[0.2em] text-muted">Download</p>
              <h1 className="mt-3 break-all font-kunz text-3xl">{state.title}</h1>
              {state.size != null ? <p className="mt-2 text-muted">{formatBytes(state.size)}</p> : null}
              {state.expiresAt ? (
                <p className="mt-4 text-sm">
                  Link expires in <Countdown expiresAt={state.expiresAt} />
                </p>
              ) : null}
              <p className="mt-3 text-xs text-muted">
                Files are untrusted. Scan locally before opening. MieKunz does not execute uploads.
              </p>
              {state.permission !== "view" ? (
                <a href={state.href} className="mt-6 inline-block rounded-full bg-sky px-8 py-3 text-sm font-medium text-ink">
                  Download
                </a>
              ) : (
                <p className="mt-6 text-sm text-muted">View only — download is not enabled on this share.</p>
              )}
              <div className="mt-8">
                <QrCard value={typeof window !== "undefined" ? window.location.href : ""} />
              </div>
            </>
          )}
        </div>
      </div>
    </main>
  );
}
