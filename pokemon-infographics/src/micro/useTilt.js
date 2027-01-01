import { useRef } from "react";

// Velocity tilt (micro-interaction 8): cards lean in the direction the
// cursor is travelling (based on movement speed/velocity) and settle
// back flat when the pointer leaves.
//
// - Pointer move only; touch (pointerType "touch") is ignored so taps
//   and scroll never tilt anything.
// - Tilt is derived from cursor velocity (px per event, smoothed), not
//   from position, so the card reacts to how you move rather than
//   sitting at a fixed angle.
// - Hard capped at `max` degrees (default 6) and disabled entirely
//   under prefers-reduced-motion.
// - Writes --tx/--ty/... custom properties straight on the node: zero
//   React re-renders per mouse move. App.css reads them in a single
//   composed transform (with perspective on the parent).
//
// Usage:  const tilt = useTilt();
//         <div {...tilt} className="mode-card" style={{}}>
export default function useTilt(max = 6, smoothing = 0.18) {
  const ref = useRef(null);
  const last = useRef(null);

  const reset = () => {
    const el = ref.current;
    if (!el) return;
    last.current = null;
    el.style.setProperty("--tilt-x", "0deg");
    el.style.setProperty("--tilt-y", "0deg");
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

    const now = { x: event.clientX, y: event.clientY };
    const prev = last.current;
    last.current = now;
    if (!prev) return; // first move only seeds the tracker

    const vx = now.x - prev.x;
    const vy = now.y - prev.y;

    // Velocity -> degrees: horizontal motion tilts around Y, vertical
    // motion around X (inverted: cursor down = top leaning back).
    const targetY = Math.max(-max, Math.min(max, vx * smoothing));
    const targetX = Math.max(-max, Math.min(max, -vy * smoothing));

    // Smooth toward the target so jittery mice do not buzz.
    const currentX = parseFloat(el.style.getPropertyValue("--tilt-x")) || 0;
    const currentY = parseFloat(el.style.getPropertyValue("--tilt-y")) || 0;
    const ease = 0.35;

    el.style.setProperty(
      "--tilt-x",
      `${(currentX + (targetX - currentX) * ease).toFixed(2)}deg`,
    );
    el.style.setProperty(
      "--tilt-y",
      `${(currentY + (targetY - currentY) * ease).toFixed(2)}deg`,
    );
  };

  const onPointerLeave = reset;
  const onPointerDown = reset;

  return { ref, onPointerMove, onPointerLeave, onPointerDown };
}
