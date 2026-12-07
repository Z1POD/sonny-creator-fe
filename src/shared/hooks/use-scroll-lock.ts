import { useEffect } from "react";

let locks = 0;
let previous = "";

/**
 * Freezes the page behind a modal while `active` (reference counted, so stacked modals unlock in the right order).
 * Radix dialogs/sheets already do this; use it for any hand-built modal so every sheet behaves the same.
 */
export function useScrollLock(active = true) {
  useEffect(() => {
    if (!active) return;
    if (locks++ === 0) {
      previous = document.body.style.overflow;
      document.body.style.overflow = "hidden";
    }
    return () => {
      if (--locks === 0) document.body.style.overflow = previous;
    };
  }, [active]);
}
