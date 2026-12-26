// Client-side presence sync for the 2D boards (regular Classic + PS5 canvas fallback).
// Talks to the same /api/canyon/presence HTTP JSON endpoint as the 3D hub, using HUB
// coordinates on the wire. Plain fetch only (PS5 WebKit safe).

import { ARMOR_COLORS } from "./presence";
import { mapShot, type CoordSpace, type ShotVec } from "./coordMap";

export type NetShot = ShotVec & { id: string; t: number };
export type RemotePlayer = {
  clientId: string; name: string; color: string; x: number; y: number; z: number; yaw: number;
  moving: boolean; holstered?: boolean; shots?: NetShot[];
  hp?: number; maxHp?: number; down?: boolean; respawns?: number; hits?: number;
};
export type SelfState = { hp: number; maxHp: number; down: boolean; respawns: number; hits: number };

export type LocalState = { x: number; z: number; yaw: number; moving: boolean };

export type PresenceSync = {
  clientId: string;
  identity: { name: string; color: string };
  /** Queue a local shot given in LOCAL space coordinates. */
  /** Queue a local shot given in LOCAL space coordinates. Returns the shot id + hub-space shot for hit checks. */
  addShot: (shot: ShotVec) => { id: string; hub: NetShot };
  /** Report that one of our shots hit a remote player (server validates). */
  claimHit: (shotId: string, targetId: string) => void;
  stop: () => void;
};

function randomId(): string {
  let s = "";
  try {
    const c = (window as unknown as { crypto?: Crypto }).crypto;
    if (c && typeof c.getRandomValues === "function") {
      const a = new Uint8Array(12); c.getRandomValues(a);
      for (let i = 0; i < a.length; i++) s += (a[i] % 36).toString(36);
    }
  } catch { /* fall through */ }
  while (s.length < 16) s += Math.floor(Math.random() * 36).toString(36);
  return "p2d" + s.slice(0, 20);
}

export function loadClientId(): string {
  try {
    let id = sessionStorage.getItem("outpost.canyon.clientId");
    if (!id || !/^[A-Za-z0-9_-]{8,64}$/.test(id)) { id = randomId(); sessionStorage.setItem("outpost.canyon.clientId", id); }
    return id;
  } catch { return randomId(); }
}

export function loadIdentity(): { name: string; color: string } {
  const fallback = { name: "Pilot", color: ARMOR_COLORS[0] as string };
  try {
    const saved = JSON.parse(localStorage.getItem("outpost.canyon.identity") || "null");
    if (saved && typeof saved.name === "string" && (ARMOR_COLORS as readonly string[]).indexOf(saved.color) >= 0) {
      return { name: Array.from(saved.name as string).slice(0, 20).join("") || "Pilot", color: saved.color };
    }
  } catch { /* ignore */ }
  return fallback;
}

/**
 * Start syncing. `space` is the local board's coordinate space; local state and shots are
 * converted to hub space before sending, and remote players are delivered in hub space.
 */
export function startPresenceSync(opts: {
  space: CoordSpace;
  intervalMs: number;
  getLocal: () => LocalState;
  toHub: (x: number, z: number) => { x: number; z: number };
  yawToHub: (yaw: number) => number;
  onRemote: (players: RemotePlayer[], online: number, you?: SelfState) => void;
}): PresenceSync {
  const clientId = loadClientId();
  const identity = loadIdentity();
  let stopped = false, busy = false, seq = 0;
  let pending: NetShot[] = [];
  let pendingHits: { shot: string; target: string }[] = [];

  const send = () => {
    if (stopped || busy) return;
    busy = true;
    const l = opts.getLocal();
    const p = opts.toHub(l.x, l.z);
    const now = Date.now();
    const shots = pending.filter((s) => now - s.t < 2500).slice(-8);
    const sentHits = pendingHits.length;
    pending = shots;
    const body = JSON.stringify({
      clientId, name: identity.name, color: identity.color,
      x: p.x, y: 0, z: p.z, yaw: opts.yawToHub(l.yaw), moving: !!l.moving, holstered: false, shots, hits: pendingHits.slice(-8),
    });
    fetch("/api/canyon/presence", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (stopped || !data) return;
        pendingHits = pendingHits.slice(sentHits);
        opts.onRemote(Array.isArray(data.players) ? data.players : [], Number(data.online) || 1, data.you);
      })
      .catch(() => { /* offline: keep last snapshot */ })
      .then(() => { busy = false; });
  };

  const timer = window.setInterval(send, opts.intervalMs);
  send();

  const leave = () => {
    const body = JSON.stringify({ clientId, leave: true });
    try {
      if (navigator.sendBeacon && navigator.sendBeacon("/api/canyon/presence", new Blob([body], { type: "application/json" }))) return;
    } catch { /* fall back to fetch */ }
    try { void fetch("/api/canyon/presence?leave=1", { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body, keepalive: true }).catch(() => {}); } catch { /* ignore */ }
  };
  window.addEventListener("pagehide", leave);

  return {
    clientId,
    identity,
    claimHit: (shotId, targetId) => { pendingHits = pendingHits.concat([{ shot: shotId, target: targetId }]).slice(-8); },
    addShot: (shot) => {
      const h = mapShot(shot, opts.space, "hub");
      seq++;
      const id = (clientId.slice(0, 12) + "_" + Date.now().toString(36) + "_" + seq.toString(36)).replace(/[^A-Za-z0-9_-]/g, "").slice(0, 40);
      const net: NetShot = { id, ox: h.ox, oy: h.oy, oz: h.oz, dx: h.dx, dy: h.dy, dz: h.dz, t: Date.now() };
      pending = pending.concat([net]).slice(-8);
      return { id, hub: net };
    },
    stop: () => {
      if (stopped) return;
      stopped = true;
      window.clearInterval(timer);
      window.removeEventListener("pagehide", leave);
      leave();
    },
  };
}
