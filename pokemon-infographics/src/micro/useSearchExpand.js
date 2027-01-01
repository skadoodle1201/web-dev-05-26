import { useState } from "react";

// Expand/collapse search field behavior (micro-interaction 1).
//
// The field sits collapsed as a small icon-sized control while it is empty
// and unfocused, widens smoothly into a full input on focus, and collapses
// again on Escape or on blur when empty.
//
// Escape handling is cooperative: the FIRST Escape while expanded only
// collapses the field (and stops the key event, so a surrounding dialog
// does not close at the same time); a second Escape bubbles through to
// whatever existing handler listens (e.g. Picker's window-level close).
//
// Returns:
//   expanded  - current visual state, for the className
//   expand    - programmatic expand (used when typing into a collapsed field)
//   inputProps- onFocus / onBlur / onKeyDown to spread onto the input
export default function useSearchExpand({ initialExpanded = false } = {}) {
  const [expanded, setExpanded] = useState(initialExpanded);

  const expand = () => setExpanded(true);

  const inputProps = {
    onFocus: () => setExpanded(true),
    onBlur: (event) => {
      if (!event.currentTarget.value) setExpanded(false);
    },
    onKeyDown: (event) => {
      if (event.key === "Escape" && expanded) {
        // First Escape collapses the field only; let the next one reach
        // the dialog's own Escape-to-close listener.
        event.stopPropagation();
        setExpanded(false);
      }
    },
  };

  return { expanded, expand, inputProps };
}
