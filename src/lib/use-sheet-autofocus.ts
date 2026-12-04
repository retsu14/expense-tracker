import { useMediaQuery } from "./use-media-query";

// On phones, autofocus inside a sheet opens the keyboard while the sheet is
// still sliding in, and iOS pans the whole page to reach the field. Only
// autofocus where the sheet is a centered desktop dialog.
export function useSheetAutoFocus() {
  return useMediaQuery("(min-width: 768px)");
}
