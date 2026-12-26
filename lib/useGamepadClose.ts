"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Controller close helper: while any panel is open, a fresh press of gamepad
 * button 1 (B / Circle) or button 8 (Back / Select) calls onClose.
 * Returns true while a gamepad is connected so the UI can show a "B to close" hint.
 */
export function useGamepadClose(opts: { anyOpen: boolean; onClose: () => void }): boolean {
  const anyOpenRef = useRef(opts.anyOpen);
  const closeRef = useRef(opts.onClose);
  anyOpenRef.current = opts.anyOpen;
  closeRef.current = opts.onClose;
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    let frame = 0;
    let prevB = false, prevBack = false, wasConnected = false;
    const tick = () => {
      const pads = typeof navigator !== "undefined" && navigator.getGamepads ? navigator.getGamepads() : [];
      let pad: Gamepad | null = null;
      for (let i = 0; i < pads.length; i++) if (pads[i]) { pad = pads[i]; break; }
      const nowConnected = Boolean(pad);
      if (nowConnected !== wasConnected) { wasConnected = nowConnected; setConnected(nowConnected); }
      const down = (i: number) => Boolean(pad?.buttons[i]?.pressed || (pad?.buttons[i]?.value ?? 0) > 0.5);
      const b = down(1), back = down(8);
      if (anyOpenRef.current && ((b && !prevB) || (back && !prevBack))) closeRef.current();
      prevB = b; prevBack = back;
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, []);

  return connected;
}
