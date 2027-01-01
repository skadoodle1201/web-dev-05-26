import { useEffect, useRef, useState } from "react";

// Toggle squash (micro-interaction 4): returns true for `duration` ms
// after `value` changes, so the caller can add a short squash class and
// let a keyframe animation run once.
//
// The first render never squashes (the initial value is recorded without
// firing), so static renders are byte-identical to before.
export default function useSquash(value, duration = 260) {
  const [squashing, setSquashing] = useState(false);
  const previous = useRef(value);
  const timer = useRef(null);

  useEffect(() => {
    if (previous.current === value) return undefined;
    previous.current = value;

    setSquashing(true);
    timer.current = setTimeout(() => setSquashing(false), duration);
    return () => clearTimeout(timer.current);
  }, [value, duration]);

  return squashing;
}
