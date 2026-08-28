import { useRef, useState } from "react";
import { MAX_CHUNK_SIZE, MAX_FILE_SIZE } from "@/lib/miekunz/constants";
import { abortUpload, beginUpload, completeUpload, uploadChunk } from "@/lib/miekunz/data";
import { formatBytes } from "@/lib/utils";

async function sha256File(file: File): Promise<string> {
  const buf = await file.arrayBuffer();
  const hash = await crypto.subtle.digest("SHA-256", buf);
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function FileUploader({
  repositoryId,
  parentId,
  visibility = "private",
  onDone,
}: {
  repositoryId?: string | null;
  parentId?: string | null;
  visibility?: "public" | "private";
  onDone: () => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [jobs, setJobs] = useState<
    { name: string; pct: number; speed: string; error?: string; done?: boolean }[]
  >([]);
  const cancelled = useRef(new Set<number>());

  async function run(files: FileList | File[]) {
    const list = [...files];
    setJobs(list.map((f) => ({ name: f.name, pct: 0, speed: "starting" })));
    cancelled.current.clear();
    for (let i = 0; i < list.length; i += 1) {
      const file = list[i]!;
      if (file.size > MAX_FILE_SIZE) {
        setJobs((j) => j.map((x, k) => (k === i ? { ...x, error: `Max ${formatBytes(MAX_FILE_SIZE)}` } : x)));
        continue;
      }
      const started = Date.now();
      let uploaded = 0;
      try {
        const begin = await beginUpload({
          data: {
            name: file.name,
            size: file.size,
            mime: file.type,
            repositoryId,
            parentId,
            visibility,
          },
        });
        const chunkSize = begin.chunkSize || MAX_CHUNK_SIZE;
        let index = 0;
        for (let offset = 0; offset < file.size; offset += chunkSize) {
          if (cancelled.current.has(i)) {
            await abortUpload({ data: { fileId: begin.id } });
            setJobs((j) => j.map((x, k) => (k === i ? { ...x, error: "Cancelled" } : x)));
            break;
          }
          const blob = file.slice(offset, offset + chunkSize);
          const buf = await blob.arrayBuffer();
          const bytes = new Uint8Array(buf);
          let binary = "";
          for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]!);
          const b64 = btoa(binary);
          await uploadChunk({ data: { fileId: begin.id, index, data: b64 } });
          uploaded += blob.size;
          index += 1;
          const dt = (Date.now() - started) / 1000;
          const speed = dt > 0 ? `${formatBytes(uploaded / dt)}/s` : "";
          const pct = Math.round((uploaded / file.size) * 100);
          setJobs((j) => j.map((x, k) => (k === i ? { ...x, pct, speed } : x)));
        }
        if (cancelled.current.has(i)) continue;
        const hash = await sha256File(file);
        await completeUpload({ data: { fileId: begin.id, sha256: hash } });
        setJobs((j) => j.map((x, k) => (k === i ? { ...x, pct: 100, done: true, speed: "saved" } : x)));
      } catch (err) {
        setJobs((j) =>
          j.map((x, k) => (k === i ? { ...x, error: err instanceof Error ? err.message : "Upload failed" } : x)),
        );
      }
    }
    onDone();
  }

  return (
    <div>
      <div
        className="glass-soft flex min-h-36 cursor-pointer flex-col items-center justify-center rounded-[22px] border-dashed px-4 py-8 text-center"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          if (e.dataTransfer.files.length) void run(e.dataTransfer.files);
        }}
        onClick={() => inputRef.current?.click()}
        onKeyDown={(e) => {
          if (e.key === "Enter") inputRef.current?.click();
        }}
        role="button"
        tabIndex={0}
      >
        <p className="font-medium">Drop files here</p>
        <p className="mt-1 text-sm text-muted">or browse — max {formatBytes(MAX_FILE_SIZE)} each</p>
        <input
          ref={inputRef}
          type="file"
          multiple
          className="hidden"
          onChange={(e) => {
            if (e.target.files?.length) void run(e.target.files);
            e.target.value = "";
          }}
        />
      </div>
      <ul className="mt-3 space-y-2">
        {jobs.map((job, i) => (
          <li key={`${job.name}-${i}`} className="glass-soft rounded-2xl p-3">
            <div className="flex items-center justify-between gap-3 text-sm">
              <span className="truncate">{job.name}</span>
              {job.error ? (
                <span className="text-pink">{job.error}</span>
              ) : (
                <span className="text-muted">
                  {job.pct}% · {job.speed}
                </span>
              )}
            </div>
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-paper/10">
              <div className="h-full bg-sky" style={{ width: `${job.pct}%` }} />
            </div>
            {!job.done && !job.error ? (
              <button
                type="button"
                className="mt-2 text-xs text-muted hover:text-paper"
                onClick={() => cancelled.current.add(i)}
              >
                Cancel
              </button>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}
