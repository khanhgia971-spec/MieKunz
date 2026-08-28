import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { ConfirmDialog, Modal } from "@/components/ui/dialog";
import { Countdown } from "@/components/share/ShareBits";
import { adminDeleteUser, adminListUsers, adminLockUser, adminOverview, adminUnlockUser } from "@/lib/miekunz/data";
import { adminBuilders } from "@/lib/miekunz/apps";
import { formatBytes } from "@/lib/utils";

export const Route = createFileRoute("/app/admin")({ component: Admin });

function Admin() {
  const [stats, setStats] = useState<Awaited<ReturnType<typeof adminOverview>> | null>(null);
  const [users, setUsers] = useState<Awaited<ReturnType<typeof adminListUsers>>>([]);
  const [q, setQ] = useState("");
  const [builders, setBuilders] = useState<Awaited<ReturnType<typeof adminBuilders>> | null>(null);
  const [lock, setLock] = useState<{ userId: string; name: string } | null>(null);
  const [minutes, setMinutes] = useState(60);
  const [reason, setReason] = useState("");
  const [del, setDel] = useState<{ userId: string; name: string } | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = () => {
    void adminOverview()
      .then(setStats)
      .catch((e: unknown) => setErr(e instanceof Error ? e.message : "Forbidden"));
    void adminListUsers({ data: { q } }).then(setUsers).catch(() => undefined);
    void adminBuilders().then(setBuilders).catch(() => undefined);
  };
  useEffect(() => {
    load();
  }, [q]);

  if (err) return <p className="text-pink">{err}</p>;
  if (!stats) return <div className="h-32 animate-pulse rounded-[22px] bg-paper/5" />;

  return (
    <div>
      <h1 className="font-kunz text-3xl">Admin</h1>
      <div className="mt-6 grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {[
          ["Users", stats.users],
          ["Repos", stats.repos],
          ["Files", stats.files],
          ["Storage", formatBytes(stats.storage)],
          ["Shares", stats.shares],
          ["Locked", stats.banned],
        ].map(([k, v]) => (
          <div key={k} className="glass rounded-[22px] p-4">
            <p className="text-xs text-muted">{k}</p>
            <p className="mt-1 font-kunz text-xl">{v}</p>
          </div>
        ))}
      </div>
      {builders ? (
        <p className="mt-4 text-sm text-muted">
          Build runner: {builders.runner} · queued {builders.queued} · running {builders.running} · failed {builders.failed}
        </p>
      ) : null}
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search users" className="mt-6 w-full rounded-xl border border-line bg-ink/40 px-3 py-2" />
      <div className="mt-4 overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="text-xs uppercase text-muted">
            <tr>
              <th className="py-2">User</th>
              <th>Email</th>
              <th>Role</th>
              <th>Status</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.user_id} className="border-t border-line">
                <td className="py-2">
                  {u.display_name}
                  <div className="text-xs text-muted">@{u.username}</div>
                </td>
                <td className="text-muted">{u.email ?? "—"}</td>
                <td>{u.role}</td>
                <td>
                  {u.deleted_at ? (
                    "removed"
                  ) : u.banned_until && new Date(u.banned_until).getTime() > Date.now() ? (
                    <span>
                      locked <Countdown expiresAt={u.banned_until} />
                    </span>
                  ) : (
                    "active"
                  )}
                </td>
                <td className="space-x-2 text-right">
                  {u.banned_until ? (
                    <button type="button" className="text-sky" onClick={() => void adminUnlockUser({ data: { userId: u.user_id } }).then(load)}>
                      Unlock
                    </button>
                  ) : (
                    <button type="button" className="text-sky" onClick={() => setLock({ userId: u.user_id, name: u.username })}>
                      Lock
                    </button>
                  )}
                  <button type="button" className="text-pink" onClick={() => setDel({ userId: u.user_id, name: u.username })}>
                    Delete
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Modal open={!!lock} onClose={() => setLock(null)} title={`Lock @${lock?.name ?? ""}`}>
        <label className="block text-sm text-muted">
          Duration (minutes)
          <input type="number" min={1} value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} className="mt-1 w-full rounded-xl border border-line bg-ink/40 px-3 py-2" />
        </label>
        <label className="mt-3 block text-sm text-muted">
          Reason
          <input value={reason} onChange={(e) => setReason(e.target.value)} className="mt-1 w-full rounded-xl border border-line bg-ink/40 px-3 py-2" />
        </label>
        <button
          type="button"
          className="mt-4 rounded-xl bg-pink px-4 py-2 text-sm font-medium text-ink"
          onClick={() =>
            lock &&
            void adminLockUser({ data: { userId: lock.userId, minutes, reason } }).then(() => {
              setLock(null);
              load();
            })
          }
        >
          Lock account
        </button>
      </Modal>
      <ConfirmDialog
        open={!!del}
        title="Remove account"
        body="This email will be blocked from creating a new account."
        danger
        confirmLabel="Delete"
        onCancel={() => setDel(null)}
        onConfirm={() =>
          del &&
          void adminDeleteUser({ data: { userId: del.userId } }).then(() => {
            setDel(null);
            load();
          })
        }
      />
    </div>
  );
}
