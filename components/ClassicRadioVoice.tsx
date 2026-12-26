"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { VoiceClient } from "../lib/canyonHub/voiceClient";
import { loadClientId } from "../lib/canyonHub/presence2d";

// Shared Radio voice chat for the 2D Classic board (PS5-friendly: plain buttons, no WebGL/Gamepad API).
// Uses the same VoiceClient + /api/canyon/voice signaling as the 3D hub, so 2D and 3D players share one Radio room.
// Always Radio mode: every voice peer hears everyone at full volume, whatever 3D proximity settings others use locally.
const BTN: React.CSSProperties = { minHeight: 40, padding: "6px 12px", fontSize: 15, fontWeight: 800, background: "rgba(24,18,12,0.88)", color: "#fff6ea", border: "2px solid rgba(255,255,255,0.55)", borderRadius: 10, cursor: "pointer", touchAction: "manipulation" };

export default function ClassicRadioVoice({ top = 78 }: { top?: number }) {
  const client = useRef<VoiceClient | null>(null);
  const busy = useRef(false);
  const [joined, setJoined] = useState(false);
  const [muted, setMuted] = useState(false);
  const [status, setStatus] = useState("Off");
  const [speaking, setSpeaking] = useState(false);
  const [remoteSpeaking, setRemoteSpeaking] = useState(0);

  useEffect(() => () => { const c = client.current; client.current = null; void c?.leave(true); }, []);

  const join = useCallback(async () => {
    if (client.current || busy.current) return;
    busy.current = true;
    setStatus("Connecting…");
    let id = "";
    try { id = loadClientId(); } catch { id = "c2d_" + Math.random().toString(36).slice(2) + Date.now().toString(36); }
    const c = new VoiceClient(id, { status: setStatus, speaking: (local, remotes) => { setSpeaking(local); setRemoteSpeaking(remotes.size); } });
    client.current = c;
    try {
      c.setMode("radio");
      await c.join();
      if (client.current !== c) { await c.leave(); return; }
      c.setMode("radio");
      setJoined(true);
      setMuted(false);
    } catch (error) {
      if (client.current === c) client.current = null;
      await c.leave().catch(() => {});
      setJoined(false);
      setStatus(error instanceof Error ? error.message : "Voice unavailable");
    } finally { busy.current = false; }
  }, []);

  const leave = useCallback(async () => {
    const c = client.current;
    client.current = null;
    await c?.leave();
    setJoined(false);
    setMuted(false);
    setSpeaking(false);
    setRemoteSpeaking(0);
    setStatus("Off");
  }, []);

  const toggleMute = () => { const next = !muted; setMuted(next); client.current?.setMuted(next); };

  return (
    <div data-testid="classic-radio-voice" style={{ position: "absolute", top, right: 10, zIndex: 20, display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 4 }}>
      <div style={{ display: "flex", gap: 6 }}>
        <button type="button" data-testid="classic-radio-toggle" onClick={() => void (joined ? leave() : join())} style={{ ...BTN, background: joined ? "#2f6b3a" : BTN.background as string, boxShadow: speaking ? "0 0 0 3px #7cffb2" : undefined }}>
          {joined ? "📻 Radio: On" : "📻 Join Radio"}
        </button>
        {joined && (
          <button type="button" data-testid="classic-radio-mute" onClick={toggleMute} aria-pressed={muted} style={{ ...BTN, background: muted ? "#8a2a1f" : BTN.background as string }}>
            {muted ? "Unmute mic" : "Mute mic"}
          </button>
        )}
      </div>
      {status !== "Off" && (
        <div data-testid="classic-radio-status" style={{ padding: "3px 8px", borderRadius: 8, background: "rgba(20,20,20,0.75)", color: remoteSpeaking ? "#7cffb2" : "#fff6ea", fontSize: 12, fontWeight: 700, maxWidth: 260, textAlign: "right" }}>
          {status}{remoteSpeaking ? " · " + remoteSpeaking + " talking" : ""}
        </div>
      )}
    </div>
  );
}
