import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

export function sha256Hex(input: string | Buffer): string {
  return createHash("sha256").update(input).digest("hex");
}

export function randomId(prefix = ""): string {
  const body = randomBytes(12).toString("hex");
  return prefix ? `${prefix}_${body}` : body;
}

export function randomToken(): string {
  // 20 bytes → 32 char base32-ish (hex is fine and long enough to resist guessing)
  return randomBytes(24).toString("base64url");
}

export function hashToken(token: string): string {
  return sha256Hex(token);
}

export function safeEqualHex(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

export function extOf(name: string): string {
  const i = name.lastIndexOf(".");
  return i >= 0 ? name.slice(i + 1).toLowerCase() : "";
}

export function sanitizeFilename(name: string): string {
  const base = name.replace(/\\/g, "/").split("/").pop() ?? "file";
  const cleaned = base.replace(/[^\w.\- ()[\]]+/g, "_").replace(/^\.+/, "_");
  return cleaned.slice(0, 180) || "file";
}

export function guessMime(name: string): string {
  const ext = extOf(name);
  const map: Record<string, string> = {
    txt: "text/plain",
    md: "text/markdown",
    json: "application/json",
    js: "text/javascript",
    ts: "text/plain",
    tsx: "text/plain",
    jsx: "text/plain",
    html: "text/plain",
    css: "text/css",
    py: "text/x-python",
    svg: "image/svg+xml",
    png: "image/png",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    gif: "image/gif",
    webp: "image/webp",
    pdf: "application/pdf",
    zip: "application/zip",
    apk: "application/vnd.android.package-archive",
    aab: "application/octet-stream",
    ipa: "application/octet-stream",
    exe: "application/vnd.microsoft.portable-executable",
    msi: "application/x-msi",
    dmg: "application/x-apple-diskimage",
    deb: "application/vnd.debian.binary-package",
    rpm: "application/x-rpm",
  };
  return map[ext] ?? "application/octet-stream";
}

export function detectPlatformFromName(name: string): string {
  const lower = name.toLowerCase();
  if (lower.endsWith(".apk") || lower.endsWith(".aab")) return "android";
  if (lower.endsWith(".ipa")) return "ios";
  if (lower.endsWith(".exe") || lower.endsWith(".msi")) return "windows";
  if (lower.endsWith(".appimage") || lower.endsWith(".deb") || lower.endsWith(".rpm"))
    return "linux";
  if (lower.endsWith(".dmg") || lower.endsWith(".pkg")) return "macos";
  if (lower.endsWith(".zip")) return "web";
  return "web";
}
