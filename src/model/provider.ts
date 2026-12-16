// Small model provider adapter. Two wire formats: OpenAI-compatible chat completions (DeepSeek, OpenAI,
// Ollama, OpenRouter...) and Anthropic Messages. No model IDs are hardcoded; configuration is environmental.
// Calls return structured JSON validated by zod; the caller owns budget accounting.
import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";

export type ModelConfig = { provider: "openai" | "anthropic"; baseUrl: string; name: string; apiKey: string | null };
export type JsonCall = <T>(args: { system: string; user: string; schema: z.ZodType<T>; maxTokens?: number }) => Promise<{ data: T; tokens: number | null; promptChars: number }>;

export class ModelError extends Error {}

/** Extracts the first JSON object or array from model text (handles fenced blocks and prose around it). */
export function extractJson(text: string): unknown {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const body = fenced ? fenced[1]! : text;
  const start = body.search(/[[{]/);
  if (start < 0) throw new ModelError("Model returned no JSON");
  const open = body[start]!;
  const close = open === "{" ? "}" : "]";
  let depth = 0;
  let inStr = false;
  for (let i = start; i < body.length; i++) {
    const c = body[i]!;
    if (inStr) {
      if (c === "\\") i++;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') inStr = true;
    else if (c === open) depth++;
    else if (c === close && --depth === 0) return JSON.parse(body.slice(start, i + 1));
  }
  throw new ModelError("Model returned incomplete JSON");
}

export function jsonCaller(cfg: ModelConfig, fetchImpl: typeof fetch = fetch): JsonCall {
  let jsonMode = true; // OpenAI-compatible JSON mode; switched off if the provider rejects it
  return async ({ system, user, schema, maxTokens = 1500 }) => {
    let lastErr: unknown;
    for (let attempt = 0; attempt < 2; attempt++) {
      const nudge = attempt ? "\n\nYour previous reply was not valid JSON for the schema. Reply with JSON only." : "";
      let out: { text: string; tokens: number | null };
      try {
        out = await complete(cfg, system, user + nudge, maxTokens, fetchImpl, jsonMode);
      } catch (e) {
        if (jsonMode && e instanceof ModelError && /returned 400/.test(e.message)) {
          jsonMode = false;
          out = await complete(cfg, system, user + nudge, maxTokens, fetchImpl, false);
        } else throw e;
      }
      const { text, tokens } = out;
      try {
        const parsed = schema.safeParse(extractJson(text));
        if (parsed.success) return { data: parsed.data, tokens, promptChars: system.length + user.length };
        lastErr = new ModelError(`Model JSON did not match schema: ${parsed.error.issues[0]?.message}`);
      } catch (e) {
        lastErr = e;
      }
    }
    throw lastErr instanceof Error ? lastErr : new ModelError("Model call failed");
  };
}

async function complete(cfg: ModelConfig, system: string, user: string, maxTokens: number, fetchImpl: typeof fetch, jsonMode = false) {
  if (cfg.provider === "anthropic") return completeAnthropic(cfg, system, user);
  const base = cfg.baseUrl.replace(/\/+$/, "");
  const res = await fetchImpl(`${base}/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(cfg.apiKey ? { Authorization: `Bearer ${cfg.apiKey}` } : {}) },
    // Reasoning models spend tokens thinking before they answer, so leave generous room for the reply.
    body: JSON.stringify({
      model: cfg.name,
      max_tokens: Math.max(maxTokens, 8000),
      temperature: 0.1,
      ...(jsonMode ? { response_format: { type: "json_object" } } : {}),
      messages: [{ role: "system", content: system }, { role: "user", content: user }],
    }),
    signal: AbortSignal.timeout(90_000),
  });
  if (!res.ok) {
    // Never echo the response body: providers sometimes reflect request headers.
    throw new ModelError(res.status === 401 || res.status === 403 ? "Model provider rejected the API key" : res.status === 429 ? "Model provider rate limit reached" : `Model provider returned ${res.status}`);
  }
  const j = (await res.json()) as Record<string, any>;
  return { text: String(j.choices?.[0]?.message?.content ?? ""), tokens: (j.usage?.total_tokens as number | undefined) ?? null };
}

// Claude through the official SDK. Current Claude models think adaptively and reject sampling parameters,
// so no temperature is sent and max_tokens leaves room for thinking. Server-side fallback is enabled so a
// safety decline on the primary model is retried on a fallback model inside the same call.
const anthropicClients = new Map<string, Anthropic>();
async function completeAnthropic(cfg: ModelConfig, system: string, user: string) {
  const key = `${cfg.baseUrl}|${cfg.apiKey ?? ""}`;
  let client = anthropicClients.get(key);
  if (!client) {
    const base = cfg.baseUrl.replace(/\/+$/, "").replace(/\/v1$/, "");
    client = new Anthropic({ apiKey: cfg.apiKey ?? undefined, baseURL: base || undefined, timeout: 120_000, maxRetries: 2 });
    anthropicClients.set(key, client);
  }
  try {
    const msg = await client.beta.messages.create({
      model: cfg.name,
      max_tokens: 16000,
      system,
      messages: [{ role: "user", content: user }],
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
    });
    if (msg.stop_reason === "refusal") throw new ModelError("The model declined this request");
    const text = msg.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
    return { text, tokens: msg.usage.input_tokens + msg.usage.output_tokens };
  } catch (e) {
    if (e instanceof ModelError) throw e;
    if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) throw new ModelError("Model provider rejected the API key");
    if (e instanceof Anthropic.RateLimitError) throw new ModelError("Model provider rate limit reached");
    if (e instanceof Anthropic.NotFoundError) throw new ModelError(`Model ${cfg.name} was not found for this key`);
    if (e instanceof Anthropic.APIConnectionError) throw new ModelError("Could not reach the model provider");
    if (e instanceof Anthropic.APIError) throw new ModelError(`Model provider returned ${e.status ?? "an error"}`);
    throw e;
  }
}
