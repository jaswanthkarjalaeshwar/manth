// Host-side safety helpers: identifier validation, URL construction, redaction, size caps.
import { createHash } from "node:crypto";
import { FullName, Login, RepoPath, SHA } from "./contracts.ts";

export const GITHUB_API = "https://api.github.com";
export const MAX_FILE_BYTES = 64_000;
export const MAX_EXCERPT_CHARS = 1_200;

export function assertFullName(v: unknown): string {
  return FullName.parse(v);
}
export function assertLogin(v: unknown): string {
  return Login.parse(v);
}
export function assertPath(v: unknown): string {
  return RepoPath.parse(v);
}
export function assertSha(v: unknown): string {
  return SHA.parse(v);
}

/** Builds the only kind of external link Manth renders for evidence: a commit-pinned github.com blob. */
export function pinnedBlobUrl(fullName: string, sha: string, path: string, lines?: [number, number] | null) {
  assertFullName(fullName);
  assertSha(sha);
  assertPath(path);
  const encPath = path.split("/").map(encodeURIComponent).join("/");
  const anchor = lines ? `#L${lines[0]}-L${lines[1]}` : "";
  return `https://github.com/${fullName}/blob/${sha}/${encPath}${anchor}`;
}
export function repoUrl(fullName: string) {
  return `https://github.com/${assertFullName(fullName)}`;
}
export function userUrl(login: string) {
  return `https://github.com/${assertLogin(login)}`;
}

/** Only https github.com links may be rendered as anchors. */
export function isSafeExternalUrl(u: string): boolean {
  try {
    const url = new URL(u);
    return url.protocol === "https:" && url.hostname === "github.com" && !url.username && !url.password;
  } catch {
    return false;
  }
}

const SECRET_PATTERNS: RegExp[] = [
  /gh[pousr]_[A-Za-z0-9]{20,}/g,
  /github_pat_[A-Za-z0-9_]{20,}/g,
  /sk-[A-Za-z0-9_-]{20,}/g,
  /AKIA[0-9A-Z]{16}/g,
  /xox[abprs]-[A-Za-z0-9-]{10,}/g,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g,
  /\b(api[_-]?key|secret|password|token)\b(\s*[:=]\s*)(["'])[^"'\n]{8,}\3/gi,
];
export function redact(text: string): string {
  let out = text;
  for (const p of SECRET_PATTERNS) {
    out = out.replace(p, (m, k?: string, sep?: string, q?: string) => (k && sep !== undefined && q ? `${k}${sep}${q}[redacted]${q}` : "[redacted]"));
  }
  return out;
}

export function sha256(text: string) {
  return createHash("sha256").update(text).digest("hex");
}

/** Strip control characters and cap length; content stays plain text, never markup. */
export function cleanText(text: string, max: number) {
  // eslint-disable-next-line no-control-regex
  return text.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").slice(0, max);
}

export function classifyPath(path: string): "code" | "test" | "docs" | "manifest" {
  const p = path.toLowerCase();
  const base = p.split("/").pop() ?? p;
  if (["package.json", "pyproject.toml", "requirements.txt", "cargo.toml", "go.mod", "setup.py", "setup.cfg"].includes(base)) return "manifest";
  if (/(^|\/)(tests?|__tests__|spec)\//.test(p) || /(\.|_)(test|spec)\.[a-z]+$/.test(base) || base.startsWith("test_")) return "test";
  if (/\.(md|mdx|rst|txt)$/.test(base) || p.startsWith("docs/")) return "docs";
  return "code";
}

export function newId(prefix: string) {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
}
