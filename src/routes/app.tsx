import { createFileRoute, Outlet } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { AppShell } from "@/components/layout/AppShell";
import { Mascot } from "@/components/brand/Mascot";
import { RedirectToSignIn } from "@/lib/auth/gates";
import { signOut } from "@/lib/auth/client";
import { useCurrentUserState } from "@/lib/auth/use-current-user";
import { cfMe, isCfWorkerAuth } from "@/lib/auth/cf-auth";

export const Route = createFileRoute("/app")({ component: AppGate });

function AppGate() {
  const { user, isPending } = useCurrentUserState();
  const [ready, setReady] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (isPending) return;
    if (!user) {
      setReady(true);
      return;
    }
    let cancelled = false;
    const safety = window.setTimeout(() => {
      if (!cancelled) setReady(true);
    }, 2800);

    (async () => {
      try {
        const worker = await isCfWorkerAuth();
        if (cancelled) return;
        if (worker) {
          await cfMe(); // refresh cookie session quietly
          if (!cancelled) setReady(true);
          return;
        }
        const { getSessionSnapshot } = await import("@/lib/miekunz/data");
        const snap = await Promise.race([
          getSessionSnapshot(),
          new Promise<null>((r) => setTimeout(() => r(null), 2200)),
        ]);
        if (cancelled) return;
        if (snap && (snap as any).access && (snap as any).access !== "OK") {
          setErr((snap as any).reason || "Account restricted");
        }
        setReady(true);
      } catch {
        if (!cancelled) setReady(true);
      } finally {
        window.clearTimeout(safety);
      }
    })();

    return () => {
      cancelled = true;
      window.clearTimeout(safety);
    };
  }, [isPending, user]);

  if (isPending || !ready) {
    return (
      <div className="grid min-h-screen place-items-center bg-ink text-paper">
        <div className="flex flex-col items-center gap-3">
          <Mascot className="h-12 w-12 opacity-80" />
          <div className="h-2 w-32 animate-pulse rounded-full bg-paper/15" />
          <p className="text-xs text-muted">Loading MieKunz…</p>
        </div>
      </div>
    );
  }

  if (!user) return <RedirectToSignIn />;

  if (err) {
    return (
      <div className="grid min-h-screen place-items-center bg-ink px-4 text-paper">
        <div className="glass max-w-md rounded-[28px] p-6 text-center">
          <Mascot className="mx-auto h-12 w-12" />
          <h1 className="mt-4 font-kunz text-xl">Account locked</h1>
          <p className="mt-2 text-sm text-muted">{err}</p>
          <button
            type="button"
            className="mt-6 rounded-xl border border-line px-4 py-2 text-sm"
            onClick={() => signOut("/")}
          >
            Sign out
          </button>
        </div>
      </div>
    );
  }

  const username =
    user.displayName?.replace(/\s+/g, "_").toLowerCase() ||
    user.primaryEmail?.split("@")[0] ||
    undefined;

  return (
    <AppShell isAdmin={user.role === "admin"} username={username}>
      <Outlet />
    </AppShell>
  );
}
