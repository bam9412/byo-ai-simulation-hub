"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { readByoConfig } from "../lib/byoClient";
import { speakText } from "../lib/speech";
import ChatThreadCanyon from "./ChatThreadCanyon";
import ChatThreadClassic from "./ChatThread";

type Mode = "free" | "real";
type Turn = { role: "user" | "bot"; text: string; translation?: string; engine?: "ai" | "offline"; audio?: string | null };

type SpeechRec = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onend: (() => void) | null;
  onerror: (() => void) | null;
  start: () => void;
  stop: () => void;
};

function speechCtor(): (new () => SpeechRec) | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: new () => SpeechRec; webkitSpeechRecognition?: new () => SpeechRec };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

const pill = (active: boolean, accent: string): React.CSSProperties => ({
  flex: 1,
  font: "inherit",
  fontSize: 13,
  fontWeight: 700,
  minHeight: 44,
  padding: "6px 10px",
  borderRadius: 12,
  border: active ? `2px solid ${accent}` : "1px solid rgba(255,255,255,0.18)",
  background: active ? accent : "rgba(255,255,255,0.06)",
  color: active ? "#0d1117" : "#e6e1d8",
  cursor: "pointer",
  lineHeight: 1.2,
});

export default function TalkPanel({ botId, botName, phone, readOnly, variant }: { botId: string; botName: string; phone: boolean; readOnly?: boolean; variant: "canyon" | "classic" }) {
  const [mode, setMode] = useState<Mode>("free");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [muted, setMuted] = useState(false);
  const [listening, setListening] = useState(false);
  const [canDictate, setCanDictate] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const lastAudio = useRef<string | null>(null);
  const recRef = useRef<SpeechRec | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const mutedRef = useRef(muted);
  mutedRef.current = muted;

  useEffect(() => {
    setCanDictate(Boolean(speechCtor()));
    try { setMuted(localStorage.getItem("outposthub:talkMuted") === "1"); } catch {}
    return () => {
      audioRef.current?.pause();
      try { recRef.current?.stop(); } catch {}
    };
  }, []);

  useEffect(() => {
    setTurns([]);
    setError("");
    setDraft("");
    audioRef.current?.pause();
  }, [botId]);

  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [turns, busy]);

  const playAudio = useCallback((src: string | null) => {
    if (!src) return;
    lastAudio.current = src;
    if (mutedRef.current) return;
    if (!audioRef.current) audioRef.current = new Audio();
    audioRef.current.src = src;
    void audioRef.current.play().catch(() => {});
  }, []);

  const send = useCallback(async () => {
    const message = draft.trim();
    if (!message || busy) return;
    setDraft("");
    setError("");
    setBusy(true);
    const history = turns.slice(-8).map((t) => ({ role: t.role, text: t.text }));
    setTurns((prev) => [...prev, { role: "user", text: message }]);
    try {
      const res = await fetch("/api/canyon/talk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ botId, message, history, ai: readByoConfig() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) throw new Error(data.error || "Talk failed");
      const audio = data.audioBase64 ? `data:audio/mpeg;base64,${data.audioBase64}` : null;
      setTurns((prev) => [...prev, { role: "bot", text: data.reply, translation: data.translation, engine: data.engine, audio }]);
      if (audio) playAudio(audio);
      else if (!mutedRef.current) speakText(String(data.reply || ""), String(data.slug || ""));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Talk failed");
    } finally {
      setBusy(false);
    }
  }, [botId, busy, draft, playAudio, turns]);

  const dictate = useCallback(() => {
    const Ctor = speechCtor();
    if (!Ctor) return;
    if (listening) {
      try { recRef.current?.stop(); } catch {}
      return;
    }
    const rec = new Ctor();
    rec.lang = "en-US";
    rec.interimResults = false;
    rec.continuous = false;
    rec.onresult = (e) => {
      const text = e.results?.[0]?.[0]?.transcript || "";
      if (text) setDraft((d) => (d ? d + " " : "") + text);
    };
    rec.onend = () => setListening(false);
    rec.onerror = () => setListening(false);
    recRef.current = rec;
    setListening(true);
    try { rec.start(); } catch { setListening(false); }
  }, [listening]);

  const toggleMute = () => {
    setMuted((m) => {
      const next = !m;
      try { localStorage.setItem("outposthub:talkMuted", next ? "1" : "0"); } catch {}
      if (next) audioRef.current?.pause();
      return next;
    });
  };

  const Chat = variant === "canyon" ? ChatThreadCanyon : ChatThreadClassic;

  return (
    <div data-testid="talk-panel" style={{ display: "flex", flexDirection: "column", gap: 8, flex: 1, minHeight: 0 }}>
      <div role="radiogroup" aria-label="Talk mode" style={{ display: "flex", gap: 6 }}>
        <button type="button" role="radio" aria-checked={mode === "free"} data-testid="talk-mode-free" onClick={() => setMode("free")} style={pill(mode === "free", "#7ee787")}>
          Free (Sol)
          <div style={{ fontSize: 10, fontWeight: 600, opacity: 0.85 }}>crew banter · works offline</div>
        </button>
        <button type="button" role="radio" aria-checked={mode === "real"} data-testid="talk-mode-real" onClick={() => { setMode("real"); audioRef.current?.pause(); }} style={pill(mode === "real", "#ffb454")}>
          Board Chat
          <div style={{ fontSize: 10, fontWeight: 600, opacity: 0.85 }}>saved board thread</div>
        </button>
      </div>

      {mode === "real" ? (
        <div style={{ display: "flex", flexDirection: "column", flex: 1, minHeight: 0, gap: 6 }}>
          <div style={{ fontSize: 12, color: "#ffb454" }}>Board Chat: messages are saved to the {botName} thread on this server.</div>
          <Chat botId={botId} botName={botName} phone={phone} {...(variant === "canyon" ? { readOnly } : {})} />
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", flex: 1, minHeight: 0, gap: 6 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6, fontSize: 12, color: "#7ee787" }}>
            <span>Crew banter: offline pre-written lines, or live chat if you enabled an AI model in Hub Tools.</span>
            <span style={{ display: "flex", gap: 4 }}>
              <button type="button" onClick={() => playAudio(lastAudio.current)} aria-label="Replay last reply" title="Replay" style={{ ...pill(false, "#7ee787"), flex: "0 0 auto", minHeight: 32, padding: "4px 8px" }}>↻</button>
              <button type="button" onClick={toggleMute} aria-pressed={muted} aria-label={muted ? "Unmute replies" : "Mute replies"} title={muted ? "Unmute" : "Mute"} style={{ ...pill(false, "#7ee787"), flex: "0 0 auto", minHeight: 32, padding: "4px 8px" }}>{muted ? "🔇" : "🔊"}</button>
            </span>
          </div>
          <div ref={listRef} style={{ flex: 1, minHeight: 80, overflowY: "auto", display: "flex", flexDirection: "column", gap: 6, padding: "4px 2px" }}>
            {turns.length === 0 && <div style={{ fontSize: 13, opacity: 0.7 }}>Say hi to {botName}. Replies are spoken out loud.</div>}
            {turns.map((t, i) => (
              <div key={i} style={{ alignSelf: t.role === "user" ? "flex-end" : "flex-start", maxWidth: "88%", background: t.role === "user" ? "#2b4a6f" : "#1c2430", color: "#f4f7fb", borderRadius: 12, padding: "7px 10px", fontSize: 13, lineHeight: 1.4 }}>
                {t.role === "bot" && <strong>{botName}. </strong>}
                {t.text}
                {t.translation && <div style={{ opacity: 0.8, fontStyle: "italic", marginTop: 2 }}>{t.translation}</div>}
                {t.role === "bot" && t.engine === "offline" && <div style={{ opacity: 0.7, fontSize: 11, marginTop: 2 }}>Offline banter</div>}
                {t.role === "bot" && t.audio && (
                  <button type="button" onClick={() => playAudio(t.audio!)} aria-label="Play this reply" style={{ marginLeft: 6, background: "transparent", border: "none", color: "#7ee787", cursor: "pointer", fontSize: 13 }}>▶</button>
                )}
              </div>
            ))}
            {busy && <div style={{ fontSize: 12, opacity: 0.75 }}>{botName} is thinking…</div>}
            {error && <div style={{ fontSize: 12, color: "#ff7b72" }}>{error}</div>}
          </div>
          <form
            onSubmit={(e) => { e.preventDefault(); void send(); }}
            style={{ display: "flex", gap: 6, alignItems: "flex-end" }}
          >
            <textarea
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void send(); }
              }}
              rows={1}
              maxLength={400}
              placeholder={`Talk to ${botName}…`}
              aria-label={`Talk to ${botName}`}
              style={{ flex: 1, resize: "none", font: "inherit", fontSize: 14, padding: "10px 12px", borderRadius: 12, border: "1px solid rgba(255,255,255,0.18)", background: "rgba(0,0,0,0.25)", color: "#f4f7fb", minHeight: 44 }}
            />
            {canDictate && (
              <button type="button" onClick={dictate} aria-pressed={listening} aria-label="Dictate" title="Speak" style={{ ...pill(listening, "#7ee787"), flex: "0 0 auto", width: 46 }}>🎤</button>
            )}
            <button type="submit" disabled={busy || !draft.trim()} style={{ ...pill(true, "#7ee787"), flex: "0 0 auto", opacity: busy || !draft.trim() ? 0.6 : 1 }}>Send</button>
          </form>
        </div>
      )}
    </div>
  );
}
