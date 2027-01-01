import { useRef } from "react";

// Magnetic button (micro-interaction 6): the button leans a few pixels
// toward the cursor while it is over it, and springs back on leave.
//
// - Mouse/pen only: touch pointers (pointerType "touch") are ignored so
//   taps never shift the target.
// - Hard capped at `max` px (default 6) so a click always still lands.
// - Disabled under prefers-reduced-motion.
// - Writes --mx/--my CSS custom properties straight on the node: zero
//   React re-renders per mouse move. App.css composes those vars into
//   the existing .btn transform (hover lift included).
//
// Usage:  const magnetic = useMagnetic();
//         <button {...magnetic} className="btn btn-primary" ...>
export default function useMagnetic(max = 6) {
  const ref = useRef(null);

  const setOffset = (x, y) => {
    const el = ref.current;
    if (!el) return;
    el.style.setProperty("--mx", `${x}px`);
    el.style.setProperty("--my", `${y}px`);
  };

  const onPointerMove = (event) => {
    if (event.pointerType === "touch") return;
    if (
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      return;
    }

    const el = ref.current;
    if (!el) return;

    const rect = el.getBoundingClientRect();
    const halfW = rect.width / 2 || 1;
    const halfH = rect.height / 2 || 1;
    const dx = ((event.clientX - (rect.left + halfW)) / halfW) * max;
    const dy = ((event.clientY - (rect.top + halfH)) / halfH) * max;

    setOffset(
      Math.max(-max, Math.min(max, dx)),
      Math.max(-max, Math.min(max, dy)),
    );
  };

  const onPointerLeave = () => setOffset(0, 0);
  const onPointerDown = () => setOffset(0, 0);

  return { ref, onPointerMove, onPointerLeave, onPointerDown };
}
