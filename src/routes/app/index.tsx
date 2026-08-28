import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { formatBytes } from "@/lib/utils";
import { Mascot } from "@/components/brand/Mascot";
import { isCfWorkerAuth } from "@/lib/auth/cf-auth";

export const Route = createFileRoute("/app/")({ component: Home });

type Dash = {
  storage: number;
  repos: number;
  files: number;
  apps: number;
  shares: number;
  maxFileSize: number;
};

async function loadDash(): Promise<Dash> {
  const worker = await isCfWorkerAuth();
  if (worker) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 5000);
    try {
      const res = await fetch("/api/auth/me", { credentials: "include", signal: ctrl.signal });
      const j = await res.json();
      const stats = j?.data?.stats || {};
      return {
        storage: stats.storageUsed ?? 0,
        repos: stats.repos ?? 0,
        files: stats.files ?? 0,
        apps: 0,
        shares: stats.shares ?? 0,
        maxFileSize: 8 * 1024 * 1024,
      };
    } finally {
      clearTimeout(t);
    }
  }
  const { getDashboard } = await import("@/lib/miekunz/data");
  const data = await Promise.race([
    getDashboard(),
    new Promise<null>((r) => setTimeout(() => r(null), 4000)),
  ]);
  if (!data) {
    return { storage: 0, repos: 0, files: 0, apps: 0, shares: 0, maxFileSize: 8 * 1024 * 1024 };
  }
  return data as Dash;
}

function Home() {
  const [data, setData] = useState<Dash | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const safety = window.setTimeout(() => {
      if (!cancelled && !data) {
        setData({ storage: 0, repos: 0, files: 0, apps: 0, shares: 0, maxFileSize: 8 * 1024 * 1024 });
      }
    }, 5000);
    loadDash()
      .then((d) => {
        if (!cancelled) setData(d);
      })
      .catch((e: unknown) => {
        if (!cancelled) {
          setErr(e instanceof Error ? e.message : "Failed to load");
          setData({ storage: 0, repos: 0, files: 0, apps: 0, shares: 0, maxFileSize: 8 * 1024 * 1024 });
        }
      })
      .finally(() => window.clearTimeout(safety));
    return () => {
      cancelled = true;
      window.clearTimeout(safety);
    };
  }, []);

  if (!data) {
    return (
      <div className="flex flex-col items-center gap-3 py-16">
        <Mascot className="h-10 w-10 opacity-70" />
        <div className="h-40 w-full max-w-lg animate-pulse rounded-[28px] bg-paper/5" />
      </div>
    );
  }

  const cards = [
    { label: "Storage used", value: formatBytes(data.storage) },
    { label: "Repositories", value: String(data.repos) },
    { label: "Files", value: String(data.files) },
    { label: "Apps", value: String(data.apps) },
    { label: "Live shares", value: String(data.shares) },
  ];

  return (
    <div>
      <h1 className="font-kunz text-3xl tracking-tight">Overview</h1>
      <p className="mt-1 text-sm text-muted">Max upload {formatBytes(data.maxFileSize)} per file.</p>
      {err ? <p className="mt-2 text-sm text-pink">{err}</p> : null}
      <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {cards.map((c) => (
          <div key={c.label} className="glass rounded-[22px] p-4">
            <p className="text-xs uppercase tracking-wide text-muted">{c.label}</p>
            <p className="mt-2 font-kunz text-2xl">{c.value}</p>
          </div>
        ))}
      </div>
      <div className="mt-8 grid gap-4 sm:grid-cols-2">
        <Link to="/app/repos" className="glass rounded-[22px] p-5 transition hover:bg-paper/5">
          <p className="font-kunz text-lg">Repositories</p>
          <p className="mt-1 text-sm text-muted">Create and manage code repos</p>
        </Link>
        <Link to="/app/files" className="glass rounded-[22px] p-5 transition hover:bg-paper/5">
          <p className="font-kunz text-lg">Files</p>
          <p className="mt-1 text-sm text-muted">Upload, preview, download</p>
        </Link>
        <Link to="/app/share" className="glass rounded-[22px] p-5 transition hover:bg-paper/5">
          <p className="font-kunz text-lg">Share</p>
          <p className="mt-1 text-sm text-muted">Temporary codes + QR</p>
        </Link>
        <Link to="/app/discover" className="glass rounded-[22px] p-5 transition hover:bg-paper/5">
          <p className="font-kunz text-lg">Discover</p>
          <p className="mt-1 text-sm text-muted">Browse public content</p>
        </Link>
      </div>
    </div>
  );
}
