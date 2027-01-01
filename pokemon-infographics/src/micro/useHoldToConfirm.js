import { useCallback, useEffect, useRef, useState } from "react";

// Hold to confirm (micro-interaction 9) - destructive actions only.
//
// Two ways to confirm, so nobody is stuck:
//   1. press and hold for `duration` ms (a fill sweeps the button),
//   2. or click/activate twice (first press arms, second confirms) -
//      this is also the keyboard path: Enter/Space activates the button
//      exactly like a click, so a keyboard user never needs to "hold".
//
// State machine kept in refs; `armed`/`holding` state exists only to
// render. The trailing click after a completed hold is swallowed so the
// action cannot fire twice. A quick release never confirms on its own.
//
// Returns { holding, armed, holdProps } where holdProps spreads onto a
// native <button> (adds pointer + click handlers).
export default function useHoldToConfirm(
  onConfirm,
  { duration = 1200, armWindow = 4000 } = {},
) {
  const [holding, setHolding] = useState(false);
  const [armed, setArmed] = useState(false);

  const timerRef = useRef(null);
  const armTimerRef = useRef(null);
  const holdingRef = useRef(false);
  const armedRef = useRef(false);
  const swallowRef = useRef(false);
  const confirmRef = useRef(onConfirm);

  useEffect(() => {
    confirmRef.current = onConfirm;
  }, [onConfirm]);

  useEffect(
    () => () => {
      if (timerRef.current) clearTimeout(timerRef.current);
      if (armTimerRef.current) clearTimeout(armTimerRef.current);
    },
    [],
  );

  const clearHold = () => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    holdingRef.current = false;
    setHolding(false);
  };

  const disarm = useCallback(() => {
    if (armTimerRef.current) clearTimeout(armTimerRef.current);
    armTimerRef.current = null;
    armedRef.current = false;
    setArmed(false);
  }, []);

  const confirm = useCallback(
    (fromHold) => {
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = null;
      holdingRef.current = false;
      setHolding(false);
      if (armTimerRef.current) clearTimeout(armTimerRef.current);
      armTimerRef.current = null;
      armedRef.current = false;
      setArmed(false);
      // The browser fires a click right after the pointerup that ended a
      // completed hold - swallow exactly that one.
      if (fromHold) swallowRef.current = true;
      confirmRef.current();
    },
    [],
  );

  const onPointerDown = (event) => {
    if (event.button !== 0) return;
    swallowRef.current = false;
    if (holdingRef.current) return;
    holdingRef.current = true;
    setHolding(true);
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => confirm(true), duration);
  };

  const endHold = () => {
    // Released before the duration: do nothing here - the click that
    // follows decides between arming and confirming.
    if (holdingRef.current) clearHold();
  };

  const onClick = (event) => {
    if (swallowRef.current) {
      swallowRef.current = false;
      return;
    }
    if (armedRef.current) {
      confirm(false);
      return;
    }
    // First activation arms instead of firing; a second activation
    // within armWindow confirms. This is also the keyboard path.
    armedRef.current = true;
    setArmed(true);
    if (armTimerRef.current) clearTimeout(armTimerRef.current);
    armTimerRef.current = setTimeout(disarm, armWindow);
  };

  const holdProps = {
    onPointerDown,
    onPointerUp: endHold,
    onPointerLeave: endHold,
    onPointerCancel: endHold,
    onClick,
  };

  return { holding, armed, holdProps };
}
