import { createFileRoute, Link } from "@tanstack/react-router";
import { LogoMark, Mascot } from "@/components/brand/Mascot";

export const Route = createFileRoute("/$")({ component: NotFound });

function NotFound() {
  return (
    <main className="grid min-h-screen place-items-center bg-ink px-4 text-paper">
      <div className="text-center">
        <Mascot className="mx-auto h-16 w-16" />
        <LogoMark className="mt-3 text-2xl" />
        <h1 className="mt-8 font-kunz text-5xl">404</h1>
        <p className="mt-3 text-muted">This page wandered into the glass fog.</p>
        <Link to="/" className="mt-6 inline-block rounded-full bg-sky px-5 py-2 text-sm font-medium text-ink">
          Back to MieKunz
        </Link>
      </div>
    </main>
  );
}
