# expense-tracker bugfix — read this first

## 1. Goal

No ticket (practice project). User asked (2026-12-04):

- fix mobile input jumping
- remove Ollama
- make free AI work (keep downloaded models, add a free cloud fallback)
- fix other bugs

Plan: `C:\Users\Glophics\.claude\plans\calm-floating-unicorn.md` (sections A–E).

## 2. User's rules

- No commits or pushes unless the user asks. Stage nothing.
- Leave `save_context.md` (the user's own change) alone.
- No new npm deps. No DB migrations.
- Ask before any delete.
- Do not run the app: `.env.local` points at a hosted Neon DB. The user said "don't run it" (2026-12-04).
- Browser checks use Brave via Browser MCP only.

## 3. Where

- Repo: `C:\Users\Glophics\Desktop\projects\past time\expense-tracker`, branch `development`, last commit `7cf82bb`.

## 4. Current state (2026-12-04, all uncommitted)

- Ours:
  - mobile: `responsive-modal.tsx`, the 10 forms with sheet autoFocus, `quick-add-form.tsx`, `bottom-nav.tsx`, `assistant-chat.tsx`, `globals.css`, new `src/lib/use-sheet-autofocus.ts` and `src/lib/use-typing-flag.ts`
  - AI: `sw.js`, `src/modules/assistant/**` (new `cloud-chat.ts`, `sse.ts`, `cloud.ts`; deleted `ollama.ts`), `ai-settings.tsx`, `use-assistant.ts`, `assistant-store.ts`, `env.ts`, new `src/app/api/assistant/chat/route.ts`, settings page, privacy page, `csp.ts`, `site.ts`, `llms.ts`, `README.md`, `.env.example`
  - bugs: ledger/planning use-cases, schemas, repositories, `csv-import.ts`, `amount-expression.ts`, `time.ts` (`toHm`), `transaction-row.tsx`, `import-wizard.tsx`, plus tests
  - second pass (fixes 15–17 + origin): `debts.use-cases.ts`, `drizzle-ledger.repository.ts` (purge), `transaction-query.ts`, `assistant/domain/prompts.ts`, `cloud-chat.ts` (`isSameOrigin`), chat `route.ts`, tests, `.gitignore`, `.prettierignore`
  - `docs/2026-12-04/*`, `docs/context/`, `graphify-out/` (now git-ignored)
- Not ours: `save_context.md`.
- No containers involved.

## 5. Done

- Mobile input jump: `docs/2026-12-04/mobile-input-jump/README.md`
- AI (models kept, Ollama removed, free cloud added): `docs/2026-12-04/ai-on-device-cloud/README.md`
- Bugs E1–E14: `docs/2026-12-04/bug-sweep/README.md`
- Second pass (debt stays settled after trash, purged payment counts again, lenient dates, cloud AI 403 behind a proxy): same README "Follow-ups" + `ai-on-device-cloud/README.md` "Follow-up".
- Ask Oink stays on money topics (prompt rule + per-turn reminder + instant decline + server-side rule on cloud) and opens at the newest message: `docs/2026-12-04/ai-chat-scope-scroll/README.md`.
- Full CI set passes (last run after the chat fix: 136 tests): typecheck, lint, `format:check`, `npm test` (19 files, 132 tests), `drizzle-kit check`, `npm run build` (DATABASE_URL overridden to a dead local address).

## 6. Decisions + approvals

- AI = WebLLM + free OpenAI-compatible cloud (env `AI_API_KEY`/`AI_BASE_URL`/`AI_MODEL`, default Gemini). User chose this.
- Deleting `src/modules/assistant/infrastructure/ollama.ts`: approved and done 2026-12-04 (git-tracked, restorable).
- Running the app against Neon: NOT approved.
- Commits: not approved (user asked only for a commit message, 2026-12-04).
- Second-pass plan (fixes 15–17, origin, ignore `graphify-out/`) approved 2026-12-04: `C:\Users\Glophics\.claude\plans\check-the-latest-doc-gentle-hinton.md`.
- User plans to deploy after this.

## 7. Next steps

1. User commits (stage by exact path; not `docs/2026-12-04`, `docs/context`, `save_context.md`) and deploys.
2. User tests on a phone: quick-add sheet, Ask Oink, AI download persistence. For cloud, set `AI_API_KEY`.
3. Optional: user runs `docs/2026-12-04/bug-sweep/fee-rows-trashed-alone.sql` step 1 to see if any hidden fee rows exist.

## 8. Traps already hit

- vaul `repositionInputs` defaults to true.
- `sw.js` used to delete `webllm/*` caches.
- On iOS, Safari and the Home Screen app keep separate storage.
- `sed` replacements containing `&` get mangled; use Python for edits.

## 9. Local data changed

None (no DB touched).

## 10. SQL + deploy

- No SQL. New env vars are optional.
- The SW version is bumped to `oink-v2`.
- The first edit or resume of an auto-post bill writes "skipped" rows for its past 60 days.

## 11. Not verified

- No browser or app run.
- No real cloud AI call.
- Real iPhone/Android keyboard behaviour.
- The three SQL changes (debt `paidSql`, `softDelete`, purge deleting `debt_payments`) are checked by typecheck + build only.
- Ask Oink scroll-on-open and off-topic declines in a real browser/model.
- Cloud AI behind the real production proxy (needs `Host`/`X-Forwarded-Host` forwarded).

## 12. Read order

This file → the three READMEs above → the plan file.
