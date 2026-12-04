# AI: keep downloaded models, remove Ollama, add a free cloud option

## What was asked

- Ollama isn't used, so remove it.
- The free AI should work on all devices, iPhone included.
- Downloaded models were "not retained".

## Causes found for "model not kept"

1. **The installed check depended on f16 detection** (`ai-settings.tsx`). The panel looked for only one weight format (q4f16 _or_ q4f32), chosen by that visit's GPU check. If the check came out differently (iOS, battery saver, another GPU), a downloaded model showed as "Download" and not "In use".
2. **The service worker could delete the model.** On activation, `public/sw.js` deleted every cache whose name didn't start with `oink-v1`, and WebLLM keeps its weights in the caches `webllm/model`, `webllm/config` and `webllm/wasm`. It only ran when a new SW activated (the first install, or any future SW change), but each such activation wiped the model.
3. **iPhone storage:**
   - Safari and the Home Screen app have separate storage, so a model downloaded in one isn't in the other.
   - Safari tabs can also evict storage.
   - This can't be fixed in code; the settings note now says it plainly.
4. **Many phones have no WebGPU**, so on-device AI can't run on them at all. The cloud option covers those.

## What changed

- **Service worker** (`public/sw.js`):
  - only deletes old `oink-*` caches, never `webllm/*`
  - VERSION bumped to `oink-v2`
  - static cache capped at 150 entries
- **Installed check** (`src/components/assistant/ai-settings.tsx`):
  - both weight formats count as installed (`webllmVariants()` in `domain/models.ts`)
  - "In use" matches the model, not the exact id
  - the iPhone note is clearer
- **Ollama removed from:**
  - `models.ts` (types, model list, URL helpers)
  - `use-assistant.ts`
  - `ai-settings.tsx` (`OllamaPanel`)
  - `assistant-store.ts`
  - `csp.ts` (localhost connect only in dev now)
  - the privacy page, FAQ (`site.ts`), `llms.ts` and README
- **Saved settings:** the store's persist version went 1 → 2. `migrateAssistantPrefs()` moves `provider: "ollama"` to `"cloud"`. If cloud isn't configured, settings switch it back to "This device".
- **Free cloud AI (new):**
  - `src/app/api/assistant/chat/route.ts`, a POST route:
    - signed-in users only (401 otherwise); cross-origin calls get 403
    - zod-validated (≤16 messages, ≤24k chars, ≤800 tokens)
    - 20 requests/min per user, kept in memory per server instance
    - streams plain text
    - upstream errors become 429/502/503 without echoing the provider's body
  - `src/modules/assistant/application/cloud-chat.ts`: schema, rate limiter, OpenAI-compatible streaming call. If the provider rejects JSON mode, it retries once without it.
  - `src/modules/assistant/domain/sse.ts`: parser for the event stream.
  - `src/modules/assistant/infrastructure/cloud.ts`: browser-side provider.
  - `src/shared/env.ts` and `.env.example`, all optional; an empty value counts as unset:
    - `AI_API_KEY`
    - `AI_BASE_URL` (default: Gemini's OpenAI-compatible endpoint)
    - `AI_MODEL` (default `gemini-2.5-flash-lite`)
  - The settings page passes `cloudAvailable` to `AiSettings`. The "This device | Cloud (free)" switch only shows when a key is set. The cloud panel says what gets sent.
  - The chat header says "free cloud AI" or "private, on your device".

## Verification

- `npm run typecheck`: clean.
- `eslint`: clean on the changed folders.
- `npm test`: 18 files, 107 tests passed. New tests cover the stream parser, request limits, rate limiter, JSON-mode retry, error mapping without leaking the upstream body, the prefs migration and both weight formats.

## Not verified

- **No real cloud call was made.** No key is configured, and calling a live provider is up to you. To try it:
  1. Put a free key in `.env.local` as `AI_API_KEY=...`.
  2. Restart the app.
  3. Go to Settings → AI → Cloud (free), then open Ask Oink.
- **No browser run.** The app's DB is a hosted Neon DB, so running it needs your OK.
- **On-device download persistence on a real iPhone/Android** wasn't checked.
- **Free-tier note:** Google's free Gemini tier may use prompts to improve its products. Groq or another OpenAI-compatible provider can be used through `AI_BASE_URL`/`AI_MODEL` instead.

## Ollama file

Deleted `src/modules/assistant/infrastructure/ollama.ts` with the user's yes (2026-12-04). It is tracked in git, so `git checkout -- src/modules/assistant/infrastructure/ollama.ts` restores it.

## Follow-up (same day): cloud AI got 403 behind a proxy

- **Problem:** the chat route compared the browser's `Origin` with `new URL(request.url).origin`. Behind nginx or Docker, Next can see `http://localhost:3000` while the browser sends `https://yourdomain`, so every cloud request would be refused.
- **Fix:** new `isSameOrigin(headers)` in `src/modules/assistant/application/cloud-chat.ts` compares the Origin's host with `x-forwarded-host` (else `host`), the same thing Next's server-action check does. `src/app/api/assistant/chat/route.ts` uses it. No Origin header → allowed (sign-in is still required); `Origin: null` or another site → 403.
- **Tests:** `cloud-chat.test.ts` "same-origin check" (own host, proxied host, no Origin, other site, `null`).
- **Behind your own proxy,** make sure it forwards `Host` or `X-Forwarded-Host` (nginx: `proxy_set_header Host $host;`). Vercel does this already.
- Verified with the full `npm test` (132 passed), typecheck, lint and `npm run build`. A real cloud call still hasn't been made.

## Deploy notes

- Optional env vars: `AI_API_KEY`, `AI_BASE_URL`, `AI_MODEL`. No DB changes.
- After deploying, the new service worker (`oink-v2`) activates on the next visit.
