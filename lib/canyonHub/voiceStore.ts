export type VoiceKind = "offer" | "answer" | "ice";
export type VoiceMessage = { from: string; kind: VoiceKind; data: unknown };
export type VoicePeer = { clientId: string; joinedAt: number; lastSeen: number };
export type VoiceStore = { peers: Map<string, VoicePeer>; queues: Map<string, VoiceMessage[]> };
export const VOICE_TTL_MS = 30_000;
export const VOICE_PEER_LIMIT = 8;
export const VOICE_QUEUE_LIMIT = 64;
export const VOICE_MAX_BYTES = 16 * 1024;
export const VOICE_ID_RE = /^[A-Za-z0-9_-]{8,64}$/;
const validKind = (v: unknown): v is VoiceKind => v === "offer" || v === "answer" || v === "ice";
export function createVoiceStore(): VoiceStore { return { peers: new Map(), queues: new Map() }; }
export function voiceStore(): VoiceStore {
  const root = globalThis as typeof globalThis & { __outpostVoice?: VoiceStore };
  return (root.__outpostVoice ??= createVoiceStore());
}
export function pruneVoice(store: VoiceStore, now = Date.now()): void {
  for (const [id, peer] of store.peers) if (now - peer.lastSeen > VOICE_TTL_MS) { store.peers.delete(id); store.queues.delete(id); }
}
export function joinVoice(store: VoiceStore, clientId: string, now = Date.now()): { ok: boolean; peers: string[] } {
  if (!VOICE_ID_RE.test(clientId)) throw new Error("Invalid clientId"); pruneVoice(store, now);
  if (!store.peers.has(clientId) && store.peers.size >= VOICE_PEER_LIMIT) return { ok: false, peers: [] };
  const old = store.peers.get(clientId); store.peers.set(clientId, { clientId, joinedAt: old?.joinedAt ?? now, lastSeen: now });
  return { ok: true, peers: [...store.peers.keys()].filter(id => id !== clientId) };
}
export function leaveVoice(store: VoiceStore, clientId: string): void {
  store.peers.delete(clientId); store.queues.delete(clientId);
  for (const [id, queue] of store.queues) store.queues.set(id, queue.filter(m => m.from !== clientId));
}
export function signalVoice(store: VoiceStore, from: string, to: string, kind: unknown, data: unknown, now = Date.now()): "ok" | "not-found" {
  if (!VOICE_ID_RE.test(from) || !VOICE_ID_RE.test(to)) throw new Error("Invalid peer id");
  if (from === to) throw new Error("Cannot signal yourself");
  if (!validKind(kind)) throw new Error("Invalid signal kind");
  if (!(typeof data === "string" || (data !== null && typeof data === "object" && !Array.isArray(data)))) throw new Error("Invalid signal data");
  if (new TextEncoder().encode(JSON.stringify(data)).byteLength > VOICE_MAX_BYTES) throw new Error("Signal data too large");
  pruneVoice(store, now); const sender = store.peers.get(from); if (!sender) return "not-found"; sender.lastSeen = now;
  const recipient = store.peers.get(to); if (!recipient) return "not-found"; recipient.lastSeen = now;
  const queue = store.queues.get(to) ?? []; if (kind === "ice" && queue.filter(m => m.from === from && m.kind === "ice").length >= 32) return "ok";
  queue.push({ from, kind, data }); if (queue.length > VOICE_QUEUE_LIMIT) queue.splice(0, queue.length - VOICE_QUEUE_LIMIT); store.queues.set(to, queue); return "ok";
}
export function pollVoice(store: VoiceStore, clientId: string, now = Date.now()): { messages: VoiceMessage[]; peers: string[] } {
  if (!VOICE_ID_RE.test(clientId)) throw new Error("Invalid clientId"); pruneVoice(store, now);
  const peer = store.peers.get(clientId); if (!peer) return { messages: [], peers: [] }; peer.lastSeen = now;
  const messages = store.queues.get(clientId) ?? []; store.queues.delete(clientId);
  return { messages, peers: [...store.peers.keys()].filter(id => id !== clientId) };
}
