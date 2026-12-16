// Explicit fixture/live configuration. Live mode refuses to start with missing settings;
// fixtures are never silently substituted for live results.
import { z } from "zod";
import { Mode } from "./contracts.ts";

export type Config = {
  mode: "fixture" | "live";
  github: { token: string | null; anonymous: boolean };
  model: { provider: "openai" | "anthropic"; baseUrl: string; name: string; apiKey: string | null } | null;
  strategy: "deterministic" | "model" | "semantic";
  budget: { githubRequests: number; modelCalls: number; seconds: number };
  dataDir: string;
};

export class ConfigError extends Error {
  missing: string[];
  constructor(missing: string[], message: string) {
    super(message);
    this.missing = missing;
  }
}

const int = (v: string | undefined, d: number, max: number) => {
  const n = v ? Number.parseInt(v, 10) : d;
  return Number.isFinite(n) && n > 0 ? Math.min(n, max) : d;
};

export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  const mode = Mode.catch("fixture").parse(env.MANTH_MODE ?? "fixture");
  const budget = {
    githubRequests: int(env.MANTH_MAX_GITHUB_REQUESTS, 60, 500),
    modelCalls: int(env.MANTH_MAX_MODEL_CALLS, 16, 100),
    seconds: int(env.MANTH_MAX_RUN_SECONDS, 180, 1800),
  };
  const dataDir = env.MANTH_DATA_DIR || ".data/pglite";
  if (mode === "live" && env.MANTH_STRATEGY !== "deterministic" && env.MANTH_STRATEGY !== "model") {
    budget.githubRequests = int(env.MANTH_MAX_GITHUB_REQUESTS, 120, 500);
    budget.modelCalls = int(env.MANTH_MAX_MODEL_CALLS, 40, 100);
    budget.seconds = int(env.MANTH_MAX_RUN_SECONDS, 420, 1800);
  }
  if (mode === "fixture") {
    return { mode, github: { token: null, anonymous: false }, model: null, strategy: "deterministic", budget, dataDir };
  }
  const missing: string[] = [];
  const token = env.GITHUB_TOKEN?.trim();
  if (!token) missing.push("GITHUB_TOKEN");
  const strategy = env.MANTH_STRATEGY === "deterministic" ? "deterministic" : env.MANTH_STRATEGY === "model" ? "model" : "semantic";
  const provider = env.MODEL_PROVIDER === "anthropic" ? "anthropic" : "openai";
  const baseUrl = env.MODEL_BASE_URL?.trim();
  const name = env.MODEL_NAME?.trim();
  if (strategy !== "deterministic" && !baseUrl) missing.push("MODEL_BASE_URL");
  if (strategy !== "deterministic" && !name) missing.push("MODEL_NAME");
  if (baseUrl && !z.string().url().safeParse(baseUrl).success) missing.push("MODEL_BASE_URL (not a URL)");
  if (missing.length) {
    throw new ConfigError(missing, `Live mode needs ${missing.join(", ")}. Set them in .env.local or use MANTH_MODE=fixture.`);
  }
  const anonymous = token === "anonymous";
  return {
    mode,
    github: { token: anonymous ? null : token!, anonymous },
    model: strategy !== "deterministic" ? { provider, baseUrl: baseUrl!.replace(/\/+$/, ""), name: name!, apiKey: env.MODEL_API_KEY?.trim() || null } : null,
    strategy,
    budget,
    dataDir,
  };
}

/** Public, secret-free description of configuration for the UI and health check. */
export function describeConfig(env: Record<string, string | undefined> = process.env) {
  try {
    const c = loadConfig(env);
    return {
      ok: true as const,
      mode: c.mode,
      github: c.mode === "fixture" ? "recorded fixture" : c.github.anonymous ? "anonymous (60 requests/hour, no code search)" : "token configured",
      model: c.model ? `${c.model.name} (${c.strategy})` : "none (deterministic strategy)",
      budget: c.budget,
    };
  } catch (e) {
    if (e instanceof ConfigError) return { ok: false as const, mode: "live" as const, missing: e.missing, message: e.message };
    throw e;
  }
}
