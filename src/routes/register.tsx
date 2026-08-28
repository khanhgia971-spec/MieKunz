import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { LogoMark, Mascot } from "@/components/brand/Mascot";
import { signIn } from "@/lib/auth/client";
import { cfRegister, prefetchCfAuth } from "@/lib/auth/cf-auth";

export const Route = createFileRoute("/register")({ component: Register });

function GoogleIcon() {
  return (
    <svg className="h-5 w-5" viewBox="0 0 24 24" aria-hidden>
      <path fill="#EA4335" d="M12 10.2v3.6h5.1c-.2 1.2-1.5 3.5-5.1 3.5-3.1 0-5.6-2.5-5.6-5.6S8.9 6.1 12 6.1c1.8 0 3 .7 3.7 1.4l2.5-2.4C16.7 3.7 14.5 2.7 12 2.7 6.9 2.7 2.7 6.9 2.7 12S6.9 21.3 12 21.3c5.2 0 8.6-3.6 8.6-8.7 0-.6-.1-1-.1-1.4H12z" />
      <path fill="#34A853" d="M3.9 14.3l3-2.3C7.6 14.4 9.6 15.8 12 15.8c1.3 0 2.5-.4 3.4-1.2l3.1 2.4C16.9 18.6 14.7 19.8 12 19.8c-3.7 0-6.9-2.4-8.1-5.5z" opacity=".9" />
      <path fill="#4A90E2" d="M20.6 12.2c0-.6-.1-1-.1-1.4H12v3.6h5.1c-.3 1.2-1 2.2-1.9 2.9l3.1 2.4c1.8-1.7 2.9-4.2 2.9-7.5z" />
      <path fill="#FBBC05" d="M6.9 12c0-.7.1-1.4.3-2L4 7.6C3.3 9 2.9 10.4 2.9 12s.4 3 1.1 4.4l3-2.3c-.2-.6-.3-1.3-.3-2.1z" />
    </svg>
  );
}

function GitHubIcon() {
  return (
    <svg className="h-5 w-5" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
      <path d="M12 2C6.48 2 2 6.58 2 12.26c0 4.52 2.87 8.35 6.84 9.71.5.1.68-.22.68-.48 0-.24-.01-.87-.01-1.71-2.78.62-3.37-1.37-3.37-1.37-.45-1.18-1.11-1.5-1.11-1.5-.91-.64.07-.63.07-.63 1 .07 1.53 1.06 1.53 1.06.89 1.56 2.34 1.11 2.91.85.09-.66.35-1.11.63-1.37-2.22-.26-4.56-1.14-4.56-5.07 0-1.12.39-2.03 1.03-2.75-.1-.26-.45-1.31.1-2.73 0 0 .84-.27 2.75 1.05A9.3 9.3 0 0 1 12 6.8c.85 0 1.71.12 2.51.34 1.91-1.32 2.75-1.05 2.75-1.05.55 1.42.2 2.47.1 2.73.64.72 1.03 1.63 1.03 2.75 0 3.94-2.34 4.81-4.57 5.07.36.32.68.94.68 1.9 0 1.37-.01 2.47-.01 2.81 0 .26.18.58.69.48A10.03 10.03 0 0 0 22 12.26C22 6.58 17.52 2 12 2z" />
    </svg>
  );
}

function Register() {
  const nav = useNavigate();
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    prefetchCfAuth();
  }, []);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setError(null);
    const u = username.trim().toLowerCase();
    if (u.length < 3) return setError("Username must be at least 3 characters.");
    if (!/^[a-z0-9_]+$/.test(u)) return setError("Username: a-z, 0-9, _ only.");
    if (password.length < 8) return setError("Password must be at least 8 characters.");
    if (password !== confirm) return setError("Passwords do not match.");

    setBusy(true); // instant feedback
    try {
      const res = await cfRegister({
        username: u,
        email: email.trim().toLowerCase(),
        password,
        display_name: username.trim(),
      });
      if (res.error && res.error !== "__NOT_CF__") {
        setError(res.error);
        return;
      }
      if (!res.error) {
        window.location.href = "/app";
        return;
      }
      const { authClient } = await import("@/lib/auth/client");
      const { error: err } = await authClient.signUp.email({
        email: email.trim(),
        password,
        name: username.trim(),
      });
      if (err) {
        setError(err.message ?? "Could not create account.");
        return;
      }
      void nav({ to: "/app" });
    } catch (err: any) {
      setError(err?.message || "Registration failed. Try again.");
    } finally {
      setBusy(false);
    }
  }

  function onOAuth(provider: "google" | "github") {
    if (busy) return;
    setBusy(true);
    window.location.href = `/api/auth/oauth/${provider}`;
    setTimeout(() => {
      try {
        const id = provider === "google" ? "grok-google" : "grok-github";
        void signIn(id, { callbackURL: "/app" });
      } catch {
        setError(`${provider === "google" ? "Google" : "GitHub"} is not configured. Set OAuth secrets.`);
        setBusy(false);
      }
    }, 800);
  }

  return (
    <main className="grid min-h-screen place-items-center bg-ink px-4 text-paper">
      <div className="glass w-full max-w-sm rounded-[28px] p-6">
        <div className="mb-6 flex items-center gap-2">
          <Mascot className="h-9 w-9" />
          <LogoMark />
        </div>
        <h1 className="font-kunz text-2xl">Create your MieKunz account</h1>
        <form className="mt-5 space-y-3" onSubmit={onSubmit}>
          <label className="block text-sm text-muted">
            Username
            <input
              required
              autoComplete="username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="mt-1 w-full rounded-xl border border-line bg-ink/50 px-3 py-2 text-paper outline-none focus:border-sky"
            />
          </label>
          <label className="block text-sm text-muted">
            Email
            <input
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="mt-1 w-full rounded-xl border border-line bg-ink/50 px-3 py-2 text-paper outline-none focus:border-sky"
            />
          </label>
          <label className="block text-sm text-muted">
            Password
            <input
              type="password"
              required
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="mt-1 w-full rounded-xl border border-line bg-ink/50 px-3 py-2 text-paper outline-none focus:border-sky"
            />
          </label>
          <label className="block text-sm text-muted">
            Confirm password
            <input
              type="password"
              required
              autoComplete="new-password"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              className="mt-1 w-full rounded-xl border border-line bg-ink/50 px-3 py-2 text-paper outline-none focus:border-sky"
            />
          </label>
          {error ? <p className="text-sm text-pink">{error}</p> : null}
          <button
            type="submit"
            disabled={busy}
            className="w-full rounded-xl bg-sky py-2.5 text-sm font-medium text-ink transition active:scale-[0.98] disabled:opacity-60"
          >
            {busy ? "Creating…" : "Create account"}
          </button>
        </form>

        <div className="my-5 flex items-center gap-3">
          <div className="h-px flex-1 bg-line" />
          <span className="text-xs text-muted">or</span>
          <div className="h-px flex-1 bg-line" />
        </div>

        <div className="space-y-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => onOAuth("google")}
            className="flex w-full items-center justify-center gap-2 rounded-xl border border-line bg-paper/5 py-2.5 text-sm transition hover:bg-paper/10 active:scale-[0.98] disabled:opacity-50"
          >
            <GoogleIcon />
            Continue with Google
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => onOAuth("github")}
            className="flex w-full items-center justify-center gap-2 rounded-xl border border-line bg-paper/5 py-2.5 text-sm transition hover:bg-paper/10 active:scale-[0.98] disabled:opacity-50"
          >
            <GitHubIcon />
            Continue with GitHub
          </button>
        </div>

        <p className="mt-5 text-center text-sm text-muted">
          Already have an account?{" "}
          <Link to="/login" className="text-sky hover:underline">
            Login
          </Link>
        </p>
      </div>
    </main>
  );
}
