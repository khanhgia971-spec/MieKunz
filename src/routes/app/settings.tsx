import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { authClient } from "@/lib/auth/client";
import { getSessionSnapshot, updateMyProfile } from "@/lib/miekunz/data";

export const Route = createFileRoute("/app/settings")({ component: Settings });

function Settings() {
  const [displayName, setDisplayName] = useState("");
  const [username, setUsername] = useState("");
  const [bio, setBio] = useState("");
  const [avatar, setAvatar] = useState<string | null>(null);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    void getSessionSnapshot().then((s) => {
      if (!s.profile) return;
      setDisplayName(s.profile.display_name);
      setUsername(s.profile.username);
      setBio(s.profile.bio);
      setAvatar(s.profile.avatar_data);
    });
  }, []);

  function onAvatar(file: File) {
    const reader = new FileReader();
    reader.onload = () => setAvatar(String(reader.result));
    reader.readAsDataURL(file);
  }

  async function saveProfile() {
    setErr(null);
    try {
      await updateMyProfile({ data: { displayName, username, bio, avatarData: avatar } });
      await authClient.updateUser({ name: displayName, image: avatar ?? undefined });
      setMsg("Profile saved.");
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Could not save");
    }
  }

  async function savePassword() {
    setErr(null);
    const { error } = await authClient.changePassword({ currentPassword: current, newPassword: next, revokeOtherSessions: true });
    if (error) setErr(error.message ?? "Could not change password");
    else {
      setMsg("Password updated.");
      setCurrent("");
      setNext("");
    }
  }

  return (
    <div className="max-w-lg">
      <h1 className="font-kunz text-3xl">Settings</h1>
      <div className="glass mt-6 space-y-3 rounded-[28px] p-5">
        <p className="text-sm text-muted">Avatar</p>
        {avatar ? <img src={avatar} alt="" className="h-20 w-20 rounded-full object-cover" /> : null}
        <input type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => e.target.files?.[0] && onAvatar(e.target.files[0])} />
        <label className="block text-sm text-muted">
          Display name
          <input value={displayName} onChange={(e) => setDisplayName(e.target.value)} className="mt-1 w-full rounded-xl border border-line bg-ink/40 px-3 py-2" />
        </label>
        <label className="block text-sm text-muted">
          Username
          <input value={username} onChange={(e) => setUsername(e.target.value)} className="mt-1 w-full rounded-xl border border-line bg-ink/40 px-3 py-2" />
        </label>
        <label className="block text-sm text-muted">
          Bio
          <textarea value={bio} onChange={(e) => setBio(e.target.value)} className="mt-1 w-full rounded-xl border border-line bg-ink/40 px-3 py-2" />
        </label>
        <button type="button" className="rounded-xl bg-sky px-4 py-2 text-sm font-medium text-ink" onClick={() => void saveProfile()}>
          Save profile
        </button>
      </div>
      <div className="glass mt-6 space-y-3 rounded-[28px] p-5">
        <h2 className="font-medium">Password</h2>
        <input type="password" placeholder="Current password" value={current} onChange={(e) => setCurrent(e.target.value)} className="w-full rounded-xl border border-line bg-ink/40 px-3 py-2" />
        <input type="password" placeholder="New password" value={next} onChange={(e) => setNext(e.target.value)} className="w-full rounded-xl border border-line bg-ink/40 px-3 py-2" />
        <button type="button" className="rounded-xl border border-line px-4 py-2 text-sm" onClick={() => void savePassword()}>
          Update password
        </button>
      </div>
      {msg ? <p className="mt-3 text-sm text-sky">{msg}</p> : null}
      {err ? <p className="mt-3 text-sm text-pink">{err}</p> : null}
    </div>
  );
}
