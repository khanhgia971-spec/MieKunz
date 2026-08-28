import { useEffect, useMemo, useRef, useState } from "react";
import { qrSvg } from "@/lib/miekunz/qr";

export function Countdown({ expiresAt, serverNow }: { expiresAt: string; serverNow?: string }) {
  const offset = useMemo(() => {
    if (!serverNow) return 0;
    return new Date(serverNow).getTime() - Date.now();
  }, [serverNow]);
  const [now, setNow] = useState(() => Date.now() + offset);
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now() + offset), 250);
    return () => window.clearInterval(t);
  }, [offset]);
  const left = Math.max(0, new Date(expiresAt).getTime() - now);
  if (left <= 0) return <span className="font-medium text-pink">EXPIRED</span>;
  const s = Math.floor(left / 1000);
  const hh = String(Math.floor(s / 3600)).padStart(2, "0");
  const mm = String(Math.floor((s % 3600) / 60)).padStart(2, "0");
  const ss = String(s % 60).padStart(2, "0");
  return (
    <span className="font-mono tabular-nums text-sky">
      {hh}:{mm}:{ss}
    </span>
  );
}

export function QrCard({ value }: { value: string }) {
  const svg = useMemo(() => qrSvg(value, 220), [value]);
  return (
    <div
      className="inline-block rounded-2xl bg-paper p-3"
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}

export function QrScanner({ onCode }: { onCode: (code: string) => void }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    let stream: MediaStream | null = null;
    let stop = false;
    const run = async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
        if (!videoRef.current) return;
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
        const Detector = (window as Window & { BarcodeDetector?: new (o: { formats: string[] }) => { detect: (s: ImageBitmapSource) => Promise<{ rawValue: string }[]> } }).BarcodeDetector;
        if (!Detector) {
          setErr("Camera is on. This browser cannot decode QR — enter the code manually, or upload a photo.");
          return;
        }
        const det = new Detector({ formats: ["qr_code"] });
        const tick = async () => {
          if (stop || !videoRef.current) return;
          try {
            const codes = await det.detect(videoRef.current);
            const raw = codes[0]?.rawValue;
            if (raw) {
              const token = raw.split("/share/")[1] ?? raw.split("/d/")[1] ?? raw;
              onCode(token.replace(/[^A-Za-z0-9_-]/g, ""));
              return;
            }
          } catch {
            /* keep scanning */
          }
          requestAnimationFrame(() => void tick());
        };
        void tick();
      } catch {
        setErr("Camera access unavailable. Enter the code manually.");
      }
    };
    void run();
    return () => {
      stop = true;
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [onCode]);
  return (
    <div>
      <video ref={videoRef} className="w-full rounded-2xl bg-ink" playsInline muted />
      {err ? <p className="mt-2 text-sm text-muted">{err}</p> : null}
    </div>
  );
}

export function Stars({
  value,
  onChange,
}: {
  value: number;
  onChange?: (n: number) => void;
}) {
  return (
    <div className="flex gap-1" role="radiogroup" aria-label="Rating">
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          type="button"
          aria-label={`${n} star${n > 1 ? "s" : ""}`}
          className={`text-lg ${n <= value ? "text-sky" : "text-paper/25"}`}
          onClick={() => onChange?.(n)}
          disabled={!onChange}
        >
          ★
        </button>
      ))}
    </div>
  );
}
