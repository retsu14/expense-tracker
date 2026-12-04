import { useEffect } from "react";

const NON_TEXT = new Set([
  "button",
  "checkbox",
  "color",
  "file",
  "hidden",
  "image",
  "radio",
  "range",
  "reset",
  "submit",
]);

function isTextField(el: Element | null): boolean {
  if (!el) return false;
  if (el instanceof HTMLTextAreaElement) return !el.readOnly;
  if (el instanceof HTMLInputElement) return !el.readOnly && !NON_TEXT.has(el.type);
  return el instanceof HTMLElement && el.isContentEditable;
}

// Sets data-typing on <html> while a text field has focus on a touch device,
// i.e. while the on-screen keyboard is up. CSS uses it to hide the fixed
// bottom nav and drop sticky composers so they don't ride on the keyboard.
export function useTypingFlag() {
  useEffect(() => {
    if (!window.matchMedia("(pointer: coarse)").matches) return;
    const root = document.documentElement;
    const sync = () => {
      if (isTextField(document.activeElement)) root.dataset.typing = "";
      else delete root.dataset.typing;
    };
    // focus moving between two fields fires focusout before focusin
    const onOut = () => {
      requestAnimationFrame(sync);
    };
    document.addEventListener("focusin", sync);
    document.addEventListener("focusout", onOut);
    sync();
    return () => {
      document.removeEventListener("focusin", sync);
      document.removeEventListener("focusout", onOut);
      delete root.dataset.typing;
    };
  }, []);
}
