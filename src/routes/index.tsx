import { createFileRoute, Link } from "@tanstack/react-router";
import { LogoMark, Mascot } from "@/components/brand/Mascot";
import { SignedIn, SignedOut } from "@/lib/auth/gates";

export const Route = createFileRoute("/")({ component: Landing });

function Landing() {
  return (
    <main className="relative min-h-screen overflow-hidden bg-ink text-paper">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_20%_0%,rgb(126_200_255/0.2),transparent_34%),radial-gradient(circle_at_90%_10%,rgb(255_143_184/0.16),transparent_30%)]" />
      <header className="relative mx-auto flex max-w-5xl items-center justify-between px-6 py-6">
        <div className="flex items-center gap-2">
          <Mascot className="h-9 w-9" />
          <LogoMark />
        </div>
        <div className="flex gap-3">
          <SignedOut>
            <Link to="/login" className="rounded-full px-4 py-2 text-sm text-muted hover:text-paper">
              Login
            </Link>
            <Link to="/register" className="rounded-full bg-sky px-4 py-2 text-sm font-medium text-ink">
              Get Started
            </Link>
          </SignedOut>
          <SignedIn>
            <Link to="/app" className="rounded-full bg-sky px-4 py-2 text-sm font-medium text-ink">
              Open app
            </Link>
          </SignedIn>
        </div>
      </header>
      <section className="relative mx-auto max-w-5xl px-6 pb-24 pt-16">
        <div className="flex flex-col items-start gap-8 md:flex-row md:items-center">
          <div className="max-w-xl">
            <p className="text-sm uppercase tracking-[0.2em] text-sky">Repositories + Files + Temporary Sharing</p>
            <h1 className="mt-4 font-kunz text-5xl leading-[1.05] tracking-tight md:text-7xl">
              Store.
              <br />
              Share.
              <br />
              Organize.
            </h1>
            <p className="mt-6 max-w-md text-muted">
              MieKunz is a quiet glass studio for files, git-style repositories, installable apps, and
              share codes that actually expire.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link to="/register" className="rounded-full bg-paper px-5 py-2.5 text-sm font-medium text-ink">
                Get Started
              </Link>
              <Link to="/login" className="rounded-full border border-line px-5 py-2.5 text-sm">
                Login
              </Link>
            </div>
          </div>
          <div className="glass relative ml-auto w-full max-w-sm rounded-[32px] p-6">
            <Mascot className="absolute -right-4 -top-6 h-20 w-20" />
            <p className="text-sm text-muted">Temporary share</p>
            <p className="mt-2 font-mono text-2xl tracking-widest">K7mP…xQ2</p>
            <p className="mt-4 text-sm text-sky">Expires in 00:04:59</p>
            <div className="mt-6 h-28 rounded-2xl bg-paper/90" />
          </div>
        </div>
      </section>
    </main>
  );
}
