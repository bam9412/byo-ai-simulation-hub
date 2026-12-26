"use client";

import { useRef, useState } from "react";
import { joystickKnobOffset, joystickVector } from "../../lib/canyonHub/input";
import type { Vec2 } from "../../lib/canyonHub/movement";

type Props = { onMove: (v: Vec2) => void; size?: number };

// On-screen thumb stick for phones. Bottom-left, above the safe area. Reports a -1..1 vector.
export default function TouchJoystick({ onMove, size = 120 }: Props) {
  const base = useRef<HTMLDivElement>(null);
  const active = useRef<number | null>(null);
  const [knob, setKnob] = useState({ x: 0, y: 0 });
  const radius = size / 2;

  const update = (clientX: number, clientY: number) => {
    const rect = base.current?.getBoundingClientRect();
    if (!rect) return;
    const dx = clientX - (rect.left + rect.width / 2);
    const dy = clientY - (rect.top + rect.height / 2);
    const v = joystickVector(dx, dy, radius);
    setKnob(joystickKnobOffset(v, radius));
    onMove(v);
  };

  const end = (e: React.PointerEvent) => {
    if (active.current !== e.pointerId) return;
    active.current = null;
    setKnob({ x: 0, y: 0 });
    onMove({ x: 0, z: 0 });
  };

  return (
    <div
      ref={base}
      data-testid="hub-joystick"
      data-layout="joystick"
      aria-hidden="true"
      onPointerDown={(e) => {
        if (active.current !== null) return; // ignore a second finger
        e.preventDefault();
        active.current = e.pointerId;
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        update(e.clientX, e.clientY);
      }}
      onPointerMove={(e) => active.current === e.pointerId && update(e.clientX, e.clientY)}
      onPointerUp={end}
      onPointerCancel={end}
      style={{
        position: "absolute",
        left: "calc(16px + env(safe-area-inset-left))",
        bottom: "calc(20px + env(safe-area-inset-bottom))",
        width: size,
        height: size,
        borderRadius: "50%",
        background: "rgba(20, 14, 10, 0.35)",
        border: "2px solid rgba(255, 240, 220, 0.35)",
        touchAction: "none",
        pointerEvents: "auto",
        cursor: "grab",
        userSelect: "none",
        WebkitUserSelect: "none",
        WebkitTapHighlightColor: "transparent",
        zIndex: 20,
      }}
    >
      <div
        style={{
          position: "absolute",
          left: "50%",
          top: "50%",
          width: size * 0.42,
          height: size * 0.42,
          marginLeft: -(size * 0.21) + knob.x,
          marginTop: -(size * 0.21) + knob.y,
          borderRadius: "50%",
          background: "rgba(255, 236, 210, 0.75)",
        }}
      />
    </div>
  );
}
