import { Link, useRouterState } from "@tanstack/react-router";
import {
  AppWindow,
  Compass,
  Folder,
  GitBranch,
  Home,
  QrCode,
  Settings,
  Shield,
  User,
} from "lucide-react";
import { LogoMark, Mascot } from "@/components/brand/Mascot";
import { UserButton } from "@/lib/auth/gates";
import { cn } from "@/lib/utils";

const NAV = [
  { to: "/app", label: "Home", icon: Home },
  { to: "/app/repos", label: "Repositories", icon: GitBranch },
  { to: "/app/files", label: "Files", icon: Folder },
  { to: "/app/builder", label: "App Builder", icon: AppWindow },
  { to: "/app/apps", label: "Apps", icon: AppWindow },
  { to: "/app/share", label: "Share", icon: QrCode },
  { to: "/app/discover", label: "Discover", icon: Compass },
  { to: "/app/profile", label: "Profile", icon: User },
  { to: "/app/settings", label: "Settings", icon: Settings },
];

export function AppShell({
  children,
  isAdmin,
  username,
}: {
  children: React.ReactNode;
  isAdmin?: boolean;
  username?: string;
}) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const items = isAdmin ? [...NAV, { to: "/app/admin", label: "Admin", icon: Shield }] : NAV;
  return (
    <div className="min-h-screen bg-ink text-paper">
      <div className="pointer-events-none fixed inset-0 bg-[radial-gradient(circle_at_top_left,rgb(126_200_255/0.16),transparent_32%),radial-gradient(circle_at_80%_0%,rgb(255_143_184/0.12),transparent_28%)]" />
      <header className="sticky top-0 z-30 border-b border-line bg-ink/70 backdrop-blur-xl">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-4">
          <Link to="/app" className="flex items-center gap-2">
            <Mascot className="h-8 w-8" />
            <LogoMark className="text-xl" />
          </Link>
          <div className="flex items-center gap-3">
            {username ? <span className="hidden text-sm text-muted sm:inline">@{username}</span> : null}
            <UserButton />
          </div>
        </div>
      </header>
      <div className="mx-auto flex max-w-6xl gap-6 px-4 py-6 pb-24 md:pb-8">
        <nav className="hidden w-52 shrink-0 md:block">
          <ul className="glass sticky top-24 space-y-1 rounded-[22px] p-2">
            {items.map((item) => {
              const active = item.to === "/app" ? pathname === "/app" : pathname.startsWith(item.to);
              const Icon = item.icon;
              return (
                <li key={item.to}>
                  <Link
                    to={item.to}
                    className={cn(
                      "flex items-center gap-2 rounded-xl px-3 py-2 text-sm",
                      active ? "bg-paper/10 text-sky" : "text-muted hover:text-paper",
                    )}
                  >
                    <Icon className="h-4 w-4" />
                    {item.label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
        <main className="min-w-0 flex-1">{children}</main>
      </div>
      <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-ink/85 backdrop-blur-xl md:hidden">
        <ul className="grid grid-cols-5">
          {NAV.slice(0, 5).map((item) => {
            const Icon = item.icon;
            const active = item.to === "/app" ? pathname === "/app" : pathname.startsWith(item.to);
            return (
              <li key={item.to}>
                <Link
                  to={item.to}
                  className={cn(
                    "flex flex-col items-center gap-1 py-2 text-[10px]",
                    active ? "text-sky" : "text-muted",
                  )}
                >
                  <Icon className="h-5 w-5" />
                  {item.label.split(" ")[0]}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </div>
  );
}
