# Threat model and control evidence

Scope: the local, single-user MVP as implemented on 2026-12-16. This is a review record, not a security certification.

## Assets

GitHub token (fine-grained, public read-only), model API key, the builder's private ideas and run history (local PGlite in `.data/`), integrity of evidence shown to the builder and exported to agents.

## Trust boundaries

1. Browser to local API (`src/server/api.ts`): unauthenticated, loopback only.
2. Worker to api.github.com (`src/github/client.ts`): fixed endpoint templates.
3. Worker to model provider (`src/model/provider.ts`): repository content leaves the machine inside prompts.
4. Public repository content into the broker, the model and the UI: always untrusted.

## Threats, controls, evidence

| Threat | Control (file) | Test |
|---|---|---|
| Indirect prompt injection in source or descriptions | Repository text reaches the model only inside `<untrusted>` tags; tool allowlist and zod schemas; model output validated; model can only pick repos it was shown and paths in the pinned tree (`broker.ts`, `semantic.ts`) | discovery.test.ts "rejects prompt-injected, unknown, malformed and out-of-run actions"; semantic.test.ts "cannot add repositories it was never shown" |
| Forged evidence | Evidence created only by the host after reading a file at a resolved SHA; recommendations require host-verified evidence; model claims attached, labelled as judgment | discovery.test.ts e2e and "never recommended"; semantic.test.ts |
| SSRF / arbitrary fetch | Only `https://api.github.com` with fixed path templates; redirects refused; identifiers validated; rendered links limited to `https://github.com` | discovery.test.ts "never requests a host other than api.github.com"; foundation.test.ts safe links |
| Path traversal | `RepoPath` contract; tree membership check before reads | foundation.test.ts; discovery.test.ts adversarial identifiers |
| Oversized content / decompression | 64 KB file cap, 8 MB body cap, no archives processed | discovery.test.ts "rejects malformed provider data, oversized files" |
| XSS / unsafe markup | React text rendering only (no `dangerouslySetInnerHTML`); Markdown export escapes `<`; CSP `default-src 'self'`, `frame-ancestors 'none'`, no remote images | security.test.ts "escapes markup in exported Markdown" |
| Credential exfiltration | Keys only in git-ignored `.env.local`, read server-side; never passed to the model or tools; provider error bodies never echoed; redaction of secret-like strings in excerpts | security.test.ts "never echoes provider error bodies", "redacts secret-like strings"; scripts/secret-scan.mjs |
| DNS rebinding / CSRF on the local API | Host header must be loopback; cross-origin writes refused; 32 KB body cap; server binds 127.0.0.1 | security.test.ts "local network boundary" |
| Quota exhaustion / runaway cost | Per-run caps on GitHub requests, model calls and seconds, enforced before every call; quota errors stop the run as partial | discovery.test.ts budget, model budget, recorded real quota failure |
| Executing hostile code | Nothing discovered is cloned, installed or run; static reads only | Architecture; no code path exists |
| Supply chain | Pinned exact versions with lockfile; npm audit 0 vulnerabilities (2026-12-16) | `npm audit` |
| Cross-tenant leaks | Not applicable locally (single user). Required before any shared deployment | Recorded as a release blocker in OPERATIONS.md |

## Not run, with reason

- Gitleaks and OSV-Scanner: not installed; they are separate downloads. `scripts/secret-scan.mjs` and `npm audit` are the local floor.
- Authentication, authorization and tenant isolation tests: no accounts exist in the local MVP. Public deployment of the searching app is blocked until they do. The recorded demo below is the exception.
- A third-party model provider receives repository excerpts and the idea text. That is disclosed in the README; use a local model if ideas are confidential.

## The public demo

The website is not the searching app. It shows recorded searches from 16 December 2026 and holds no keys, no database and no visitor data.

| Risk | Control (file) | Test |
|---|---|---|
| Someone starts a search or reads private routes | Only listed pages exist, everything else answers 404 (`src/proxy.ts`, `src/demo/mode.ts`); `guard()` refuses every request in demo mode as a second lock | demo.test.ts "only knows its own pages", "closes every private route" |
| A live version goes online by mistake | Any deployment on Vercel is the demo, whatever `MANTH_MODE` says | demo.test.ts "is always on when Vercel serves it" |
| The picture route is used as an open proxy | Only projects and people from the recorded searches | demo.test.ts "serves the recorded searches and nothing else" |

## Residual risks

1. Model judgments can be wrong; they are labelled as judgments and never alter verification.
2. Lexical verification without a model is weak (a keyword in CSS counts).
3. `npm run dev` exposes Next.js dev tooling on loopback; use `npm start` for anything beyond development.
