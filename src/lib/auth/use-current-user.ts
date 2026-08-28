import { useEffect, useState } from "react";
import { authClient, authEnabled } from "./client";
import { cfMe, type CfUser } from "./cf-auth";

/** Normalized user shape used across the app, auth on or off. */
export type AppUser = {
  id: string;
  displayName: string | null;
  primaryEmail: string | null;
  profileImageUrl: string | null;
  isDevFallback: boolean;
  role?: string;
};

export const DEV_USER: AppUser = {
  id: "dev-user",
  displayName: "Dev User",
  primaryEmail: "dev@example.com",
  profileImageUrl: null,
  isDevFallback: true,
};

export type CurrentUserState = {
  user: AppUser | null;
  isPending: boolean;
};

function mapCf(u: CfUser): AppUser {
  return {
    id: u.id,
    displayName: u.display_name || u.username || null,
    primaryEmail: u.email || null,
    profileImageUrl: null,
    isDevFallback: false,
    role: u.role,
  };
}

/**
 * Session with hard timeout. Never stays pending forever.
 * On Cloudflare Worker: uses /api/auth/me (fast).
 * Otherwise: better-auth useSession.
 */
export function useCurrentUserState(): CurrentUserState {
  if (!authEnabled) return { user: DEV_USER, isPending: false };

  // CF path (detect once, then poll me)
  const [cf, setCf] = useState<{ tried: boolean; user: AppUser | null }>({
    tried: false,
    user: null,
  });

  useEffect(() => {
    let cancelled = false;
    const t = window.setTimeout(() => {
      // Safety: if still not resolved in 4s, force not-pending
      if (!cancelled) setCf((s) => (s.tried ? s : { tried: true, user: null }));
    }, 4000);

    (async () => {
      try {
        const { user } = await cfMe();
        if (cancelled) return;
        if (user) {
          setCf({ tried: true, user: mapCf(user) });
          return;
        }
      } catch {
        /* ignore */
      }
      if (!cancelled) setCf({ tried: true, user: null });
    })();

    return () => {
      cancelled = true;
      window.clearTimeout(t);
    };
  }, []);

  // If CF already resolved a user, use it
  if (cf.tried && cf.user) {
    return { user: cf.user, isPending: false };
  }

  // better-auth fallback (local)
  // eslint-disable-next-line react-hooks/rules-of-hooks
  const session = authClient.useSession();
  const baUser = session.data?.user;

  // Prefer CF result when tried; otherwise better-auth, but cap pending
  if (cf.tried) {
    // CF said no user — still allow better-auth if it has one
    if (baUser) {
      return {
        user: {
          id: baUser.id,
          displayName: baUser.name ?? null,
          primaryEmail: baUser.email ?? null,
          profileImageUrl: baUser.image ?? null,
          isDevFallback: false,
        },
        isPending: false,
      };
    }
    return { user: null, isPending: false };
  }

  // Still waiting on CF probe
  return {
    user: baUser
      ? {
          id: baUser.id,
          displayName: baUser.name ?? null,
          primaryEmail: baUser.email ?? null,
          profileImageUrl: baUser.image ?? null,
          isDevFallback: false,
        }
      : null,
    isPending: session.isPending && !cf.tried,
  };
}

export function useCurrentUser(): AppUser | null {
  return useCurrentUserState().user;
}
