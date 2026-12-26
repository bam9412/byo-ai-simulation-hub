"use client";

import { useEffect, useState } from "react";
import HubTools from "./HubTools";
import OutpostApp from "./OutpostApp";
import OutpostAppCanyon from "./OutpostAppCanyon";
import type { Dashboard } from "../lib/types";
import { isPlayStationBrowser } from "../lib/classicCanvas/ps5Controls";

const KEY = "outposthub:view";
export default function ViewShell({ initial, canyon, hub }: { initial: Dashboard; canyon: boolean; hub: boolean }) {
  const [classic, setClassic] = useState(!canyon);
  useEffect(() => {
    if (!canyon) { setClassic(true); return; }
    // PS5 browser: open the 2D Classic board (pure-2D canvas) instead of the 3D hub.
    try { if (isPlayStationBrowser(navigator.userAgent, window.location.search)) { setClassic(true); return; } } catch {}
    try { setClassic(localStorage.getItem(KEY) === "classic"); } catch { setClassic(false); }
  }, [canyon]);
  const choose = (value: boolean) => { setClassic(value); try { localStorage.setItem(KEY, value ? "classic" : "hub"); } catch {} };
  return <>{classic ? <OutpostApp initial={initial} onSwitchToHub={canyon ? () => choose(false) : undefined} /> : <OutpostAppCanyon initial={initial} hub={hub} onSwitchToClassic={() => choose(true)} />}<HubTools /></>;
}
