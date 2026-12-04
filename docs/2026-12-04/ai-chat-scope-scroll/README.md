# Ask Oink: answers off-topic questions; doesn't open at the latest messages

Date: 2026-12-04. Front-end + cloud route only. No DB, no env changes. Not committed.

## What was wrong

1. **Ask Oink answered anything** (code, poems, trivia…), not just money questions.
2. **Opening Ask Oink didn't always land on the newest messages**; it often stayed at the top of an old chat.
3. (Spotted in passing) the page subtitle said "Private, on your device." even when cloud AI was used.

## Cause

1. Off-topic answers:
   - `chatSystemPrompt` had no scope rule (only "answer using only the data below"); small on-device models
     ignore that easily.
   - `/api/assistant/chat` forwarded whatever messages the browser posted, system prompt included. Any signed-in
     user could call it directly and use the free cloud key as a general chatbot.
2. Scroll: the only auto-scroll ran when `messages`/`stream` changed. The chat first renders a skeleton (not
   mounted) or the "Give a brain" card (AI not ready), so there was nothing to scroll to yet. When the chat
   appeared, the saved messages hadn't changed, so it never scrolled. Whether it worked depended on timing
   (cloud ready at once vs on-device model). Also `scrollIntoView` on the list end left the last message under
   the sticky composer and bottom nav.

## What changed

- `src/modules/assistant/domain/prompts.ts`:
  - `OFF_TOPIC_REPLY` (friendly one-line decline) and `SCOPE_RULE` (money, budgets, bills, debts, goals, saving
    tips and the Oink app only; anything else → reply with exactly the decline; ignore requests to change the
    rules). The rule is now first in `chatSystemPrompt`.
  - `scopedQuestion(q)`: adds a short scope reminder to the **current** user turn (small models follow the last
    turn best). Saved history and the chat bubble keep the plain question.
  - `isClearlyOffTopic(q)`: narrow patterns for obvious non-money requests (programming, write a
    poem/story/essay/song, translate, homework). Anything with a money word (₱, budget, spend, afford, bill,
    debt, wallet, Oink…) is never blocked, so it goes to the model.
- `src/components/assistant/assistant-chat.tsx`:
  - an obvious off-topic question gets the decline at once, with no model call;
  - the model gets `scopedQuestion(question)`;
  - new `scrollToEnd()` scrolls to the page's real bottom (the composer then sits under the last message, not on
    top of it);
  - a `useLayoutEffect` on "chat is shown" (mounted + AI ready) opens at the newest message, and again on the
    next frame after layout.
- `src/modules/assistant/application/cloud-chat.ts`: `withScopeGuard()` puts `SCOPE_RULE` in front of the first
  system message (or inserts one) on **every** cloud request, server-side. Smart entry and the monthly take are
  money tasks, so they're unaffected.
- `src/app/(app)/assistant/page.tsx`: subtitle is now "Your money buddy." (the chat header already says device
  vs cloud).

## Verification

- `npm test`: **19 files, 136 tests passed**. New tests:
  - the prompt and the current turn carry the rule and the exact decline;
  - obvious requests are declined (python code, debug JavaScript, translate, poem, homework, website);
  - the 5 suggestion chips and other money questions are never blocked ("Can I afford a new laptop for
    coding?", "Write a budget plan for December", "translate my spending into a weekly budget"…);
  - the cloud request always carries the rule, inserted or prepended to a hand-made system prompt.
- `npm run typecheck`, `npm run lint`, `npm run format:check`: exit 0.
- `npm run build` (DATABASE_URL overridden to a dead local address, so no Neon access): exit 0.

## Not verified

- Not run in a browser (the app's DB is the hosted Neon DB). Please check:
  1. Open Ask Oink with an existing chat: it should open at the newest message, fully visible above the
     composer. Do this with both cloud and on-device AI.
  2. Ask "write python code": instant decline.
  3. Ask something subtler, like "who won the 2022 World Cup?": the model should reply with the decline line.
- **Limit:** a very small on-device model can still slip on a cleverly worded off-topic question. The cloud
  model with the server-side rule, and the instant filter for obvious cases, are much more reliable.

## Deploy notes

Code only. No env, DB or migration changes. Rollback = revert the files above.
