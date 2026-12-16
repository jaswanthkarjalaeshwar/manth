// Read-only public GitHub adapter. Fixed endpoint templates on api.github.com only; every
// identifier is validated before a request and every response is schema-checked after it.
import { z } from "zod";
import { type Developer, type Repository } from "../core/contracts.ts";
import { GITHUB_API, MAX_FILE_BYTES, assertFullName, assertLogin, assertPath, assertSha } from "../core/safety.ts";

export type TransportResponse = { status: number; body: unknown; headers: Record<string, string> };
export type Transport = { kind: "live" | "fixture"; get(pathQuery: string): Promise<TransportResponse> };

export type GitHubErrorCode = "not_found" | "quota" | "budget" | "malformed" | "too_large" | "network" | "not_in_fixture" | "rejected";
export class GitHubError extends Error {
  code: GitHubErrorCode;
  constructor(code: GitHubErrorCode, message: string) {
    super(message);
    this.code = code;
  }
}

const MAX_BODY_CHARS = 8_000_000; // GitHub's own recursive tree cap is about 7 MB

export function liveTransport(token: string | null, fetchImpl: typeof fetch = fetch): Transport {
  return {
    kind: "live",
    async get(pathQuery) {
      if (!pathQuery.startsWith("/") || pathQuery.includes("//") || pathQuery.includes("..")) throw new GitHubError("rejected", "unsafe request path");
      const url = new URL(GITHUB_API + pathQuery);
      if (url.origin !== GITHUB_API) throw new GitHubError("rejected", "host not allowed");
      let res: Response | undefined;
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          res = await fetchImpl(url, {
            headers: {
              Accept: "application/vnd.github+json",
              "X-GitHub-Api-Version": "2022-11-28",
              "User-Agent": "manth-local",
              ...(token ? { Authorization: `Bearer ${token}` } : {}),
            },
            redirect: "error",
            signal: AbortSignal.timeout(15_000),
          });
          if (res.status >= 500 && attempt === 0) continue; // one bounded retry on server errors
          break;
        } catch (e) {
          if (attempt === 1) throw new GitHubError("network", `GitHub request failed: ${(e as Error).message}`);
        }
      }
      if (!res) throw new GitHubError("network", "no response");
      const headers: Record<string, string> = {};
      for (const k of ["x-ratelimit-remaining", "x-ratelimit-limit", "x-ratelimit-reset", "x-ratelimit-resource"]) {
        const v = res.headers.get(k);
        if (v) headers[k] = v;
      }
      const text = await res.text();
      if (text.length > MAX_BODY_CHARS) throw new GitHubError("too_large", "response exceeded size cap");
      let body: unknown = null;
      try {
        body = text ? JSON.parse(text) : null;
      } catch {
        throw new GitHubError("malformed", "response was not JSON");
      }
      return { status: res.status, body, headers };
    },
  };
}

/** Wraps a transport and records every successful response for deterministic replay. */
export function recordingTransport(inner: Transport, sink: Map<string, TransportResponse>): Transport {
  return {
    kind: inner.kind,
    async get(pathQuery) {
      const r = await inner.get(pathQuery);
      sink.set(pathQuery, { status: r.status, body: r.body, headers: {} });
      return r;
    },
  };
}

export function fixtureTransport(recorded: Record<string, TransportResponse>): Transport {
  return {
    kind: "fixture",
    async get(pathQuery) {
      const r = recorded[pathQuery];
      if (!r) throw new GitHubError("not_in_fixture", `Not in recorded fixture: ${pathQuery}`);
      return structuredClone(r);
    },
  };
}

// ---- response schemas (only the fields Manth uses) ----
const RepoJson = z.object({
  id: z.number().int().positive(),
  full_name: z.string(),
  description: z.string().nullable().optional(),
  default_branch: z.string().max(255),
  language: z.string().nullable().optional(),
  license: z.object({ spdx_id: z.string().nullable().optional() }).nullable().optional(),
  stargazers_count: z.number().int().nonnegative(),
  pushed_at: z.string().nullable().optional(),
  created_at: z.string().nullable().optional(),
  archived: z.boolean().optional(),
  fork: z.boolean().optional(),
  topics: z.array(z.string()).optional(),
});
const UserJson = z.object({ id: z.number().int().positive(), login: z.string(), type: z.string().optional(), contributions: z.number().optional() });
const TreeJson = z.object({
  sha: z.string(),
  truncated: z.boolean().optional(),
  tree: z.array(z.object({ path: z.string(), type: z.string(), size: z.number().optional() })),
});
const ContentJson = z.object({ type: z.literal("file"), size: z.number(), encoding: z.string().optional(), content: z.string().optional(), sha: z.string() });
const BranchJson = z.object({ commit: z.object({ sha: z.string() }) });

function toRepository(j: z.infer<typeof RepoJson>): Repository {
  const spdx = j.license?.spdx_id;
  return {
    id: j.id,
    fullName: assertFullName(j.full_name),
    description: j.description ? j.description.slice(0, 500) : null,
    defaultBranch: j.default_branch,
    language: j.language ?? null,
    license: spdx && spdx !== "NOASSERTION" ? spdx : null,
    stars: j.stargazers_count,
    pushedAt: j.pushed_at ?? null,
    createdAt: j.created_at ?? null,
    archived: j.archived ?? false,
    fork: j.fork ?? false,
    topics: (j.topics ?? []).slice(0, 30).map((t) => t.slice(0, 60)),
  };
}

export type Usage = { requests: number; remaining: number | null; resetAt: number | null; quotaExceeded: boolean };

export class GitHubClient {
  usage: Usage = { requests: 0, remaining: null, resetAt: null, quotaExceeded: false };
  private t: Transport;
  private opts: { maxRequests: number };
  constructor(t: Transport, opts: { maxRequests: number }) {
    this.t = t;
    this.opts = opts;
  }

  get kind() {
    return this.t.kind;
  }

  private async get(pathQuery: string, schema: z.ZodTypeAny): Promise<unknown> {
    if (this.usage.requests >= this.opts.maxRequests) throw new GitHubError("budget", "GitHub request budget for this run is spent");
    this.usage.requests++;
    const r = await this.t.get(pathQuery);
    const rem = r.headers["x-ratelimit-remaining"];
    if (rem !== undefined) this.usage.remaining = Number(rem);
    const reset = r.headers["x-ratelimit-reset"];
    if (reset) this.usage.resetAt = Number(reset);
    if ((r.status === 403 || r.status === 429) && (rem === "0" || r.status === 429)) {
      this.usage.quotaExceeded = true;
      throw new GitHubError("quota", "GitHub rate limit reached");
    }
    if (r.status === 404 || r.status === 451) throw new GitHubError("not_found", `Not found: ${pathQuery}`);
    if (r.status !== 200) throw new GitHubError("network", `GitHub returned ${r.status}`);
    const parsed = schema.safeParse(r.body);
    if (!parsed.success) throw new GitHubError("malformed", "GitHub response did not match the expected shape");
    return parsed.data;
  }

  /** Search public repositories. `risingSince` (YYYY-MM-DD) restricts to projects created after that date, ranked by stars. */
  async searchRepos(query: string, opts: { language?: string; limit: number; risingSince?: string }): Promise<Repository[]> {
    const words = query
      .toLowerCase()
      .replace(/[^a-z0-9 ._-]/g, " ")
      .split(/\s+/)
      .filter((w) => w.length > 1)
      .slice(0, 6);
    if (!words.length) throw new GitHubError("rejected", "empty query");
    let q = words.join(" ");
    if (opts.language && /^[A-Za-z0-9+#. -]{1,30}$/.test(opts.language)) q += ` language:${opts.language.toLowerCase().replace(/\s+/g, "-")}`;
    if (opts.risingSince && /^\d{4}-\d{2}-\d{2}$/.test(opts.risingSince)) q += ` created:>${opts.risingSince}`;
    const limit = Math.min(Math.max(opts.limit, 1), 10);
    const sort = opts.risingSince ? "&sort=stars&order=desc" : "";
    const body = (await this.get(`/search/repositories?q=${encodeURIComponent(q)}&per_page=${limit}${sort}`, z.object({ items: z.array(RepoJson) }))) as {
      items: z.infer<typeof RepoJson>[];
    };
    return body.items.slice(0, limit).map(toRepository);
  }

  async getRepo(fullName: string): Promise<Repository> {
    assertFullName(fullName);
    return toRepository((await this.get(`/repos/${fullName}`, RepoJson)) as z.infer<typeof RepoJson>);
  }

  async getContributors(fullName: string, limit: number): Promise<(Developer & { contributions: number })[]> {
    assertFullName(fullName);
    const n = Math.min(Math.max(limit, 1), 10);
    const body = (await this.get(`/repos/${fullName}/contributors?per_page=${n}`, z.array(UserJson))) as z.infer<typeof UserJson>[];
    return body
      .filter((u) => u.type === "User" && !u.login.endsWith("[bot]"))
      .slice(0, n)
      .map((u) => ({ id: u.id, login: assertLogin(u.login), contributions: u.contributions ?? 0 }));
  }

  async getUserRepos(login: string, limit: number): Promise<Repository[]> {
    assertLogin(login);
    const n = Math.min(Math.max(limit, 1), 30);
    const body = (await this.get(`/users/${login}/repos?type=owner&sort=pushed&per_page=${n}`, z.array(RepoJson))) as z.infer<typeof RepoJson>[];
    return body.slice(0, n).map(toRepository);
  }

  async getHeadSha(fullName: string, branch: string): Promise<string> {
    assertFullName(fullName);
    if (!/^[A-Za-z0-9._/-]{1,255}$/.test(branch) || branch.includes("..")) throw new GitHubError("rejected", "invalid branch");
    const body = (await this.get(`/repos/${fullName}/branches/${encodeURIComponent(branch)}`, BranchJson)) as z.infer<typeof BranchJson>;
    return assertSha(body.commit.sha);
  }

  async getTree(fullName: string, sha: string): Promise<{ paths: { path: string; size: number }[]; truncated: boolean }> {
    assertFullName(fullName);
    assertSha(sha);
    const body = (await this.get(`/repos/${fullName}/git/trees/${sha}?recursive=1`, TreeJson)) as z.infer<typeof TreeJson>;
    const paths = body.tree
      .filter((e) => e.type === "blob")
      .slice(0, 4000)
      .flatMap((e) => (RepoPathOk(e.path) ? [{ path: e.path, size: e.size ?? 0 }] : []));
    return { paths, truncated: !!body.truncated || body.tree.length > 4000 };
  }

  async readFile(fullName: string, sha: string, path: string): Promise<{ text: string; size: number }> {
    assertFullName(fullName);
    assertSha(sha);
    assertPath(path);
    const enc = path.split("/").map(encodeURIComponent).join("/");
    const body = (await this.get(`/repos/${fullName}/contents/${enc}?ref=${sha}`, ContentJson)) as z.infer<typeof ContentJson>;
    if (body.size > MAX_FILE_BYTES) throw new GitHubError("too_large", `File is ${body.size} bytes; cap is ${MAX_FILE_BYTES}`);
    if (body.encoding !== "base64" || body.content === undefined) throw new GitHubError("malformed", "unexpected file encoding");
    const text = Buffer.from(body.content, "base64").toString("utf8");
    if (text.includes("\u0000")) throw new GitHubError("rejected", "binary file");
    return { text, size: body.size };
  }
}

function RepoPathOk(p: string) {
  try {
    assertPath(p);
    return true;
  } catch {
    return false;
  }
}
