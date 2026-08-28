import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { PREVIEWABLE_IMAGE, PREVIEWABLE_TEXT } from "@/lib/miekunz/constants";
import { createShare, getFile, saveTextFile, setFileVisibility } from "@/lib/miekunz/data";
import { formatBytes } from "@/lib/utils";
import { extOf } from "@/lib/miekunz/names";
import { Countdown, QrCard } from "@/components/share/ShareBits";

export const Route = createFileRoute("/app/files/$id")({ component: FilePage });

function FilePage() {
  const { id } = Route.useParams();
  const [file, setFile] = useState<Awaited<ReturnType<typeof getFile>> | null>(null);
  const [content, setContent] = useState("");
  const [dirty, setDirty] = useState(false);
  const [share, setShare] = useState<{ token: string; expiresAt: string } | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    void getFile({ data: { id } })
      .then((f) => {
        setFile(f);
        setContent(f.content_text ?? "");
      })
      .catch((e: unknown) => setErr(e instanceof Error ? e.message : "Not found"));
  }, [id]);

  if (err) return <p className="text-pink">{err}</p>;
  if (!file) return <div className="h-40 animate-pulse rounded-[28px] bg-paper/5" />;
  const ext = extOf(file.name);
  const isText = PREVIEWABLE_TEXT.has(ext);
  const isImage = PREVIEWABLE_IMAGE.has(ext);

  return (
    <div>
      <Link to="/app/files" className="text-sm text-muted hover:text-paper">
        ← Files
      </Link>
      <div className="mt-3 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-kunz text-3xl">{file.name}</h1>
          <p className="mt-1 text-sm text-muted">
            {formatBytes(file.size_bytes)} · {file.visibility} · {file.download_count} downloads
            {dirty ? " · unsaved" : ""}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <a href={`/api/dl/${file.id}`} className="rounded-xl bg-sky px-3 py-2 text-sm font-medium text-ink">
            Download
          </a>
          {file.is_owner ? (
            <button
              type="button"
              className="rounded-xl border border-line px-3 py-2 text-sm"
              onClick={() =>
                void setFileVisibility({
                  data: { id: file.id, visibility: file.visibility === "public" ? "private" : "public" },
                }).then(() => setFile({ ...file, visibility: file.visibility === "public" ? "private" : "public" }))
              }
            >
              {file.visibility === "public" ? "Make private" : "Make public"}
            </button>
          ) : null}
          <button
            type="button"
            className="rounded-xl border border-line px-3 py-2 text-sm"
            onClick={() =>
              void createShare({
                data: { resourceType: "file", resourceId: file.id, permission: "view_download", ttlSeconds: 600 },
              }).then((s) => setShare({ token: s.token, expiresAt: s.expiresAt }))
            }
          >
            Temporary share
          </button>
        </div>
      </div>
      <div className="mt-6 glass rounded-[28px] p-4">
        {isImage ? (
          <img src={`/api/preview/${file.id}`} alt={file.name} className="max-h-[70vh] rounded-2xl" />
        ) : isText ? (
          <div>
            <textarea
              value={content}
              onChange={(e) => {
                setContent(e.target.value);
                setDirty(true);
              }}
              className="min-h-[50vh] w-full rounded-2xl bg-ink/50 p-4 font-mono text-sm"
            />
            {file.is_owner ? (
              <button
                type="button"
                className="mt-3 rounded-xl bg-sky px-4 py-2 text-sm font-medium text-ink"
                onClick={() =>
                  void saveTextFile({ data: { id: file.id, content } }).then(() => setDirty(false))
                }
              >
                Save
              </button>
            ) : null}
          </div>
        ) : (
          <div className="py-10 text-center text-muted">
            Preview unavailable
            <div className="mt-3">
              <a href={`/api/dl/${file.id}`} className="text-sky">
                Download file
              </a>
            </div>
          </div>
        )}
      </div>
      {share ? (
        <div className="glass mt-6 rounded-[28px] p-5">
          <p className="text-sm text-muted">Share code</p>
          <p className="mt-1 font-mono text-xl">{share.token}</p>
          <p className="mt-2 text-sm">
            Expires in <Countdown expiresAt={share.expiresAt} />
          </p>
          <div className="mt-4">
            <QrCard value={`${typeof window !== "undefined" ? window.location.origin : ""}/d/${share.token}`} />
          </div>
        </div>
      ) : null}
    </div>
  );
}
