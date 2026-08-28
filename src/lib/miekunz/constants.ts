export const APP_NAME = "MieKunz";
export const APP_TAGLINE = "Store. Share. Organize.";

/** Conservative per-file cap. Easy to raise later. Enforced server-side. */
export const MAX_FILE_SIZE = 8 * 1024 * 1024;
export const MAX_CHUNK_SIZE = 512 * 1024;
export const MAX_AVATAR_SIZE = 256 * 1024;
export const MAX_PROJECT_UPLOAD_SIZE = 8 * 1024 * 1024;
export const MAX_ARTIFACT_SIZE = 8 * 1024 * 1024;
export const MAX_TEXT_FILE = 512 * 1024;

export const SHARE_TTL_OPTIONS = [
  { label: "1 minute", seconds: 60 },
  { label: "5 minutes", seconds: 5 * 60 },
  { label: "10 minutes", seconds: 10 * 60 },
  { label: "30 minutes", seconds: 30 * 60 },
  { label: "1 hour", seconds: 60 * 60 },
  { label: "6 hours", seconds: 6 * 60 * 60 },
  { label: "24 hours", seconds: 24 * 60 * 60 },
] as const;

export const PLATFORMS = [
  { id: "android", label: "Android", ext: [".apk", ".aab"] },
  { id: "ios", label: "iOS", ext: [".ipa"] },
  { id: "windows", label: "Windows", ext: [".exe", ".msi", ".zip"] },
  { id: "linux", label: "Linux", ext: [".AppImage", ".deb", ".rpm", ".tar.gz"] },
  { id: "macos", label: "macOS", ext: [".dmg", ".pkg", ".app"] },
  { id: "web", label: "Web", ext: [".zip"] },
] as const;

export type PlatformId = (typeof PLATFORMS)[number]["id"];

export const PREVIEWABLE_TEXT = new Set([
  "txt",
  "md",
  "json",
  "js",
  "ts",
  "tsx",
  "jsx",
  "html",
  "css",
  "py",
  "java",
  "cpp",
  "c",
  "h",
  "xml",
  "csv",
  "svg",
  "yml",
  "yaml",
  "toml",
  "sh",
  "rs",
  "go",
  "kt",
  "swift",
]);

export const PREVIEWABLE_IMAGE = new Set(["png", "jpg", "jpeg", "gif", "webp"]);

export const LANGUAGE_BY_EXT: Record<string, string> = {
  js: "JavaScript",
  ts: "TypeScript",
  tsx: "TypeScript",
  jsx: "JavaScript",
  py: "Python",
  rs: "Rust",
  go: "Go",
  java: "Java",
  kt: "Kotlin",
  swift: "Swift",
  c: "C",
  cpp: "C++",
  h: "C",
  css: "CSS",
  html: "HTML",
  json: "JSON",
  md: "Markdown",
  sh: "Shell",
  xml: "XML",
  yml: "YAML",
  yaml: "YAML",
};

/** SHA-256 of the bootstrap administrator email (lowercase). Not reversible from UI. */
export const ADMIN_EMAIL_SHA256 =
  "274f38ca2c96d9ec9af7bfadf0426d31c28f005e8d044c59d4d490066d7365e9";
