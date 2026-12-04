# Mobile: tapping an input makes the sheet/page jump

## What was wrong

On phones, tapping a field (quick add, bills, goals, chat…) made the sheet or the page jump up instead of staying put.

## Cause

1. **vaul drawer defaults** (`vaul` 1.1.2, used by every mobile sheet through `ResponsiveModal`):
   - `repositionInputs` is on by default. On every keyboard/viewport change it writes inline `bottom`/`height` on the sheet.
   - It remembers the first keyboard height forever, because the drawer root stays mounted.
   - It flips state when the number keypad swaps with the full keyboard.
   - On iOS it runs a scroll-lock hack (`scrollTo(0,0)`, moving the input 2000px). In the installed PWA the body isn't pinned, so the page itself jumps.
2. **`autoFocus` in sheets** opened the keyboard while the sheet was still sliding in, so iOS panned the page.
3. **Quick-add date field was 14px**, so iOS Safari zoomed in on focus and stayed zoomed.
4. **Ask Oink chat:**
   - it scrolled the whole window on every streamed token, even while you were reading or typing
   - the composer sat 96px above the bottom while the keyboard was up
5. **The fixed bottom nav** rode up on top of the keyboard in some Android browsers.

## What changed

- `src/components/ui/responsive-modal.tsx`:
  - `repositionInputs={false}` and `handleOnly` on `Drawer.Root`
  - the bar is now a real `Drawer.Handle` (you drag the sheet by the handle; tapping fields never drags it)
  - the inner scroller got `min-h-0 overscroll-contain`
- `src/lib/use-sheet-autofocus.ts` (new): autofocus only on desktop (≥768px). Used in the 12 sheet forms:
  - `accounts-manager`, `saved-views`, `categories-manager`, `quick-add-form`
  - `bills-view`, `budgets-view`, `debts-view` ×2, `goals-view` ×2
  - `app-lock-settings`, `recovery-codes-card`
- `src/components/ledger/quick-add-form.tsx`:
  - date field `text-body-sm` → `text-body` (16px)
  - `focus({ preventScroll: true })` for the operator buttons and the AI-draft focus
- `src/lib/use-typing-flag.ts` (new): on touch devices, sets `data-typing` on `<html>` while a text field is focused.
  - `globals.css`: new `typing:` variant.
  - `bottom-nav.tsx`: calls the hook; nav is `typing:hidden`.
  - `assistant-chat.tsx`: composer is `typing:bottom-2`.
- `src/components/assistant/assistant-chat.tsx`: auto-scroll only when you're already near the bottom; sending a message re-enables it.

## Verification

- `npm run typecheck`: clean.
- `eslint src/components src/lib`: clean.
- `npm test`: 17 files, 100 tests passed.

## Not verified

- **Not run in a browser.** `.env.local` points at a hosted Neon DB, not a local Docker DB, and the global rules say not to run the app against it without asking.
- **Real iPhone/Android keyboard behaviour** can only be checked on a device. Please try on the iPhone Home Screen app and in Safari:
  1. Open quick add, type an amount, tap Note, then tap the date.
  2. Open Ask Oink and type.
- `maximumScale` was deliberately NOT set (keeps pinch-zoom for accessibility).

## Deploy notes

Front-end only. No env, DB or API changes.
