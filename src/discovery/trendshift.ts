// Trendshift (trendshift.io) as a momentum source. Reads only public topic pages, which its robots.txt
// allows (/api/ is disallowed and never touched). Honest user agent, validated topic slugs, size cap,
// one-hour cache in provider_cache. Every repository found here is re-read from GitHub before use;
// Trendshift data itself is never redistributed beyond the repository name and a link back.
import type { Db } from "../core/db.ts";
import { FullName } from "../core/contracts.ts";

export const TRENDSHIFT_TOPICS = [
  "3d-generation", "agent-sandbox", "ai-agent", "ai-chat", "ai-coding", "ai-image", "ai-infrastructure", "ai-memory", "ai-skills", "ai-translation",
  "ai-video", "audio-production", "authentication", "backup", "browser-automation", "bundler", "ci-cd", "cms", "data-streaming", "data-visualization",
  "digital-human", "document-parsing", "document-processing", "embedded", "emulator", "file-manager", "file-sharing", "game", "game-engine",
  "home-automation", "image-editing", "image-recognition", "job-search", "kubernetes", "language-model", "llm-evaluation", "llm-gateway",
  "llm-inference", "llm-training", "mcp", "media-downloader", "messaging-bot", "monitoring", "music-player", "online-store", "pentesting", "proxy",
  "rag", "robotics", "search-engine", "speech-to-text", "static-analysis", "text-to-speech", "trading-bot", "ui-components", "ui-framework",
  "vector-database", "video-editing", "voice-agent", "vpn", "web-scraping", "workflow-automation",
] as const;

export type TrendRepo = { repo: string; description: string | null; language: string | null; stars: number; created: string | null; topic: string };

const SLUG = /^[a-z0-9-]{2,40}$/;
const MAX_BYTES = 2_500_000;
const TTL_MS = 60 * 60 * 1000;

/** Parse the repository records embedded in a Trendshift topic page. */
export function parseTopicPage(html: string, topic: string): TrendRepo[] {
  const out: TrendRepo[] = [];
  const re = /\\"full_name\\":\\"([^\\"]{3,140})\\",\\"description\\":(null|\\"((?:[^\\"\\\\]|\\\\.)*)\\"),\\"language\\":(null|\\"([^\\"]*)\\"),\\"watchers\\":(\d+)[\s\S]{0,80}?\\"created_at\\":(null|\\"([^\\"]*)\\")/g;
  for (const m of html.matchAll(re)) {
    const name = m[1]!;
    if (!FullName.safeParse(name).success) continue;
    const desc = m[3] !== undefined ? m[3].replace(/\\\\u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16))).replace(/\\\\(.)/g, "$1") : null;
    out.push({ repo: name, description: desc ? desc.slice(0, 300) : null, language: m[5] ?? null, stars: Number(m[6]) || 0, created: m[8] ?? null, topic });
    if (out.length >= 25) break;
  }
  return out;
}

export async function fetchTopic(db: Db, topic: string, fetchImpl: typeof fetch = fetch): Promise<TrendRepo[]> {
  if (!SLUG.test(topic) || !(TRENDSHIFT_TOPICS as readonly string[]).includes(topic)) throw new Error(`Unknown Trendshift topic ${topic}`);
  const key = `trendshift:topic:${topic}`;
  const [hit] = await db.query<{ body: TrendRepo[]; fetched_at: string }>("SELECT body, fetched_at FROM provider_cache WHERE key = $1", [key]);
  if (hit && Date.now() - Date.parse(hit.fetched_at) < TTL_MS) return hit.body;
  const res = await fetchImpl(`https://trendshift.io/topics/${topic}`, {
    headers: { "User-Agent": "manth-local/0.1 (open-source repository discovery; reads public topic pages, cached hourly)" },
    redirect: "error",
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`Trendshift returned ${res.status}`);
  const text = await res.text();
  if (text.length > MAX_BYTES) throw new Error("Trendshift page exceeded size cap");
  const repos = parseTopicPage(text, topic);
  await db.query(
    "INSERT INTO provider_cache (key, body, fetched_at) VALUES ($1,$2,now()) ON CONFLICT (key) DO UPDATE SET body = EXCLUDED.body, fetched_at = now()",
    [key, JSON.stringify(repos)],
  );
  return repos;
}
