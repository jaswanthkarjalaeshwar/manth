// Deterministic, lexical capability extraction. Output is editable by the builder and labeled
// "inferred"; capabilities the builder adds are "explicit". No model is needed for this step.
import type { Requirement } from "../core/contracts.ts";

type Rule = { test: RegExp; capability: string; keywords: string[] };

const RULES: Rule[] = [
  { test: /\b(memory|memories|remember|recall|long[- ]term)\b/i, capability: "Long-term agent memory", keywords: ["memory", "recall", "agent"] },
  { test: /\b(mcp|model context protocol)\b/i, capability: "MCP server", keywords: ["mcp", "server", "tool"] },
  { test: /\b(sqlite|local[- ]first|offline|embedded database)\b/i, capability: "Local storage with SQLite", keywords: ["sqlite", "storage", "local"] },
  { test: /\b(rag|retriev\w*|semantic search|vector|embedding\w*)\b/i, capability: "Retrieval over documents", keywords: ["retrieval", "embedding", "vector"] },
  { test: /\b(eval\w*|benchmark\w*|grad(e|er|ing)|judge)\b/i, capability: "LLM evaluation harness", keywords: ["eval", "benchmark", "llm"] },
  { test: /\b(tool[- ]?call\w*|function[- ]call\w*|agent loop|tool use)\b/i, capability: "Tool-calling agent loop", keywords: ["agent", "tools", "loop"] },
  { test: /\b(command palette|cmdk|command menu)\b/i, capability: "Command palette UI", keywords: ["command", "palette", "menu"] },
  { test: /\b(markdown editor|rich text|wysiwyg)\b/i, capability: "Rich text or Markdown editor", keywords: ["editor", "markdown", "text"] },
  { test: /\b(chart\w*|graph view|visuali[sz]\w*)\b/i, capability: "Data visualization", keywords: ["chart", "visualization", "graph"] },
  { test: /\b(auth\w*|login|sign[- ]in|session\w*)\b/i, capability: "Authentication", keywords: ["auth", "session", "login"] },
  { test: /\b(queue|background job\w*|scheduler|cron|worker)\b/i, capability: "Background job queue", keywords: ["queue", "job", "worker"] },
  { test: /\b(scrap\w*|crawl\w*)\b/i, capability: "Web crawling", keywords: ["crawler", "scraper", "crawl"] },
  { test: /\b(pdf\w*|document pars\w*|ocr)\b/i, capability: "Document parsing", keywords: ["pdf", "parser", "document"] },
  { test: /\b(transcri\w*|speech|whisper|voice)\b/i, capability: "Speech to text", keywords: ["speech", "transcription", "audio"] },
  { test: /\b(tree[- ]sitter|ast|code pars\w*|static analysis)\b/i, capability: "Source code parsing", keywords: ["parser", "ast", "syntax"] },
  { test: /\b(diff\w*|patch\w*)\b/i, capability: "Text diffing", keywords: ["diff", "patch"] },
  { test: /\b(rate limit\w*|throttl\w*)\b/i, capability: "Rate limiting", keywords: ["rate", "limit", "throttle"] },
  { test: /\b(cli|command[- ]line|terminal)\b/i, capability: "Command-line interface", keywords: ["cli", "terminal", "command"] },
];

const STOP = new Set(
  "a an and or the for of to in on with that this it its is are be by from as at into via using use uses lets let i we you my our app tool tools build building want need like make should can will which who their them they so then than also just simple small".split(
    " ",
  ),
);

const LANGS: [RegExp, string][] = [
  [/\btypescript\b|\bts\b/i, "TypeScript"],
  [/\bjavascript\b|\bnode(\.js)?\b/i, "JavaScript"],
  [/\bpython\b/i, "Python"],
  [/\brust\b/i, "Rust"],
  [/\bgo(lang)?\b(?! to)/i, "Go"],
];

export function detectLanguage(idea: string): string | undefined {
  return LANGS.find(([re]) => re.test(idea))?.[1];
}

let counter = 0;
const rid = () => `req_${Date.now().toString(36)}${(counter++).toString(36)}`;

export function extractRequirements(idea: string, max = 3): Requirement[] {
  const hits = RULES.map((r) => ({ r, at: idea.search(r.test) })).filter((h) => h.at >= 0);
  // RULES order expresses domain priority; first match becomes "must".
  const reqs: Requirement[] = hits.slice(0, max).map(({ r }, i) => ({
    id: rid(),
    capability: r.capability,
    keywords: r.keywords,
    constraints: [],
    priority: i === 0 ? "must" : "should",
    origin: "inferred",
    status: "active",
  }));
  if (reqs.length) return reqs;
  const words = idea
    .toLowerCase()
    .replace(/[^a-z0-9 -]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 2 && !STOP.has(w));
  const top = [...new Set(words)].slice(0, 3);
  if (!top.length) return [];
  return [{ id: rid(), capability: capitalize(top.join(" ")), keywords: top, constraints: [], priority: "must", origin: "inferred", status: "active" }];
}

/** A capability typed by the builder. Keywords derived from its own words. */
export function explicitRequirement(capability: string): Requirement {
  const words = capability
    .toLowerCase()
    .replace(/[^a-z0-9 -]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 1 && !STOP.has(w));
  const keywords = [...new Set(words)].slice(0, 4);
  return {
    id: rid(),
    capability: capability.trim().slice(0, 120),
    keywords: keywords.length ? keywords : [capability.trim().toLowerCase().slice(0, 40)],
    constraints: [],
    priority: "should",
    origin: "explicit",
    status: "active",
  };
}

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
