import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Countdown, QrCard, QrScanner } from "@/components/share/ShareBits";
import { SHARE_TTL_OPTIONS } from "@/lib/miekunz/constants";
import { createShare, listMyFiles, listMyRepos, listMyShares, peekShare, revokeShare } from "@/lib/miekunz/data";
import { listMyApps } from "@/lib/miekunz/apps";

export const Route = createFileRoute("/app/share")({ component: SharePage });

function SharePage() {
  const nav = useNavigate();
  const [mode, setMode] = useState<"create" | "redeem">("create");
  const [files, setFiles] = useState<Awaited<ReturnType<typeof listMyFiles>>>([]);
  const [repos, setRepos] = useState<Awaited<ReturnType<typeof listMyRepos>>>([]);
  const [apps, setApps] = useState<Awaited<ReturnType<typeof listMyApps>>>([]);
  const [shares, setShares] = useState<Awaited<ReturnType<typeof listMyShares>>>([]);
  const [target, setTarget] = useState("");
  const [perm, setPerm] = useState<"view" | "download" | "view_download">("view_download");
  const [ttl, setTtl] = useState(600);
  const [made, setMade] = useState<{ token: string; expiresAt: string } | null>(null);
  const [code, setCode] = useState("");
  const [scan, setScan] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    void listMyFiles({ data: {} }).then(setFiles);
    void listMyRepos().then(setRepos);
    void listMyApps().then(setApps);
    void listMyShares().then(setShares);
  }, []);

  async function generate() {
    const [type, id] = target.split(":");
    if (!type || !id) return setMsg("Select a file, repository, or app.");
    const s = await createShare({
      data: { resourceType: type as "file" | "repo" | "app", resourceId: id, permission: perm, ttlSeconds: ttl },
    });
    setMade({ token: s.token, expiresAt: s.expiresAt });
    void listMyShares().then(setShares);
  }

  async function redeem(token: string) {
    const r = await peekShare({ data: { token } });
    if (!r.ok) return setMsg(r.message);
    void nav({ to: "/share/$token", params: { token } });
  }

  const origin = typeof window !== "undefined" ? window.location.origin : "";

  return (
    <div>
      <h1 className="font-kunz text-3xl">Share</h1>
      <div className="mt-4 flex gap-2">
        <button type="button" className={`rounded-full px-4 py-1.5 text-sm ${mode === "create" ? "bg-sky text-ink" : "border border-line"}`} onClick={() => setMode("create")}>
          Create share
        </button>
        <button type="button" className={`rounded-full px-4 py-1.5 text-sm ${mode === "redeem" ? "bg-sky text-ink" : "border border-line"}`} onClick={() => setMode("redeem")}>
          Redeem share
        </button>
      </div>
      {mode === "create" ? (
        <div className="glass mt-6 max-w-xl space-y-3 rounded-[28px] p-5">
          <label className="block text-sm text-muted">
            Target
            <select value={target} onChange={(e) => setTarget(e.target.value)} className="mt-1 w-full rounded-xl border border-line bg-ink/40 px-3 py-2 text-paper">
              <option value="">Select…</option>
              {files.filter((f) => f.kind === "file").map((f) => (
                <option key={f.id} value={`file:${f.id}`}>
                  File · {f.name}
                </option>
              ))}
              {repos.map((r) => (
                <option key={r.id} value={`repo:${r.id}`}>
                  Repo · {r.name}
                </option>
              ))}
              {apps.map((a) => (
                <option key={a.id} value={`app:${a.id}`}>
                  App · {a.name}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-sm text-muted">
            Access
            <select value={perm} onChange={(e) => setPerm(e.target.value as typeof perm)} className="mt-1 w-full rounded-xl border border-line bg-ink/40 px-3 py-2">
              <option value="view">View</option>
              <option value="download">Download only</option>
              <option value="view_download">View + Download</option>
            </select>
          </label>
          <label className="block text-sm text-muted">
            Expiration
            <select value={ttl} onChange={(e) => setTtl(Number(e.target.value))} className="mt-1 w-full rounded-xl border border-line bg-ink/40 px-3 py-2">
              {SHARE_TTL_OPTIONS.map((o) => (
                <option key={o.seconds} value={o.seconds}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
          <button type="button" className="rounded-xl bg-sky px-4 py-2 text-sm font-medium text-ink" onClick={() => void generate()}>
            Generate code
          </button>
          {made ? (
            <div className="pt-4">
              <p className="font-mono text-xl break-all">{made.token}</p>
              <div className="mt-2 flex gap-2">
                <button type="button" className="text-sm text-sky" onClick={() => void navigator.clipboard.writeText(made.token)}>
                  Copy code
                </button>
                <button type="button" className="text-sm text-sky" onClick={() => void navigator.clipboard.writeText(`${origin}/d/${made.token}`)}>
                  Copy link
                </button>
              </div>
              <p className="mt-3 text-sm">
                Expires in <Countdown expiresAt={made.expiresAt} />
              </p>
              <div className="mt-4">
                <QrCard value={`${origin}/d/${made.token}`} />
              </div>
            </div>
          ) : null}
        </div>
      ) : (
        <div className="glass mt-6 max-w-xl space-y-3 rounded-[28px] p-5">
          <label className="block text-sm text-muted">
            Enter share code
            <input value={code} onChange={(e) => setCode(e.target.value)} className="mt-1 w-full rounded-xl border border-line bg-ink/40 px-3 py-2 font-mono" />
          </label>
          <div className="flex gap-2">
            <button type="button" className="rounded-xl bg-sky px-4 py-2 text-sm text-ink" onClick={() => void redeem(code)}>
              Open share
            </button>
            <button type="button" className="rounded-xl border border-line px-4 py-2 text-sm" onClick={() => setScan((s) => !s)}>
              Scan QR
            </button>
          </div>
          {scan ? <QrScanner onCode={(c) => void redeem(c)} /> : null}
        </div>
      )}
      {msg ? <p className="mt-3 text-sm text-pink">{msg}</p> : null}
      <h2 className="mt-10 font-medium">Your shares</h2>
      <ul className="mt-3 space-y-2">
        {shares.map((s) => (
          <li key={s.id} className="glass flex items-center justify-between rounded-2xl p-3 text-sm">
            <span>
              {s.token_prefix}… · {s.resource_type} ·{" "}
              {s.revoked_at ? "revoked" : <Countdown expiresAt={s.expires_at} />}
            </span>
            {!s.revoked_at ? (
              <button type="button" className="text-pink" onClick={() => void revokeShare({ data: { id: s.id } }).then(() => listMyShares().then(setShares))}>
                Revoke
              </button>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}
