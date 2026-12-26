"use client";

import { useEffect, useRef, useState } from "react";
import { ROSTER } from "../lib/roster";
import { voiceCaptionText, pickVoiceLine } from "../lib/voiceBank";
import { clipExists, speakText } from "../lib/speech";
import { BYO_PROVIDERS } from "../lib/byoAi";
import { readByoConfig, saveByoConfig, type ByoClientConfig } from "../lib/byoClient";
import BugReportForm from "./BugReportForm";

type Task = { id: string; text: string; done: boolean };
type Link = { id: string; title: string; url: string };
type Tab = "notes" | "tasks" | "timer" | "links" | "crew" | "ai" | "bug";

const K = { notes: "outposthub:tools:notes", tasks: "outposthub:tools:tasks", links: "outposthub:tools:links" };

function load<T>(key: string, fallback: T): T {
  try { const raw = localStorage.getItem(key); return raw ? (JSON.parse(raw) as T) : fallback; } catch { return fallback; }
}
function save(key: string, value: unknown) { try { localStorage.setItem(key, JSON.stringify(value)); } catch {} }
const uid = () => Math.random().toString(36).slice(2, 10);

const TABS: [Tab, string][] = [["notes", "Notes"], ["tasks", "Checklist"], ["timer", "Timer"], ["links", "Links"], ["crew", "Crew"], ["ai", "AI"], ["bug", "Bug Report"]];

const panel: React.CSSProperties = { position: "fixed", top: 0, right: 0, bottom: 0, width: "min(380px, 100vw)", zIndex: 60, background: "rgba(16,20,26,0.96)", color: "#eef2f6", borderLeft: "1px solid rgba(255,255,255,0.14)", boxShadow: "-8px 0 30px rgba(0,0,0,0.45)", display: "flex", flexDirection: "column", fontFamily: "system-ui, sans-serif" };
const btn: React.CSSProperties = { font: "inherit", fontSize: 13, fontWeight: 600, borderRadius: 8, border: "1px solid rgba(255,255,255,0.18)", background: "rgba(255,255,255,0.08)", color: "#eef2f6", padding: "6px 10px", cursor: "pointer", minHeight: 36 };
const input: React.CSSProperties = { font: "inherit", fontSize: 14, borderRadius: 8, border: "1px solid rgba(255,255,255,0.18)", background: "rgba(0,0,0,0.35)", color: "#eef2f6", padding: "8px 10px", width: "100%", boxSizing: "border-box" };

export default function HubTools() {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<Tab>("notes");
  const [ready, setReady] = useState(false);
  const [notes, setNotes] = useState("");
  const [tasks, setTasks] = useState<Task[]>([]);
  const [taskDraft, setTaskDraft] = useState("");
  const [links, setLinks] = useState<Link[]>([]);
  const [linkTitle, setLinkTitle] = useState("");
  const [linkUrl, setLinkUrl] = useState("");
  const [minutes, setMinutes] = useState(25);
  const [left, setLeft] = useState(25 * 60);
  const [running, setRunning] = useState(false);
  const [crew, setCrew] = useState(ROSTER[0]?.slug || "vance");
  const [crewLine, setCrewLine] = useState("");
  const [ai, setAi] = useState<ByoClientConfig>(readByoConfig());
  const [aiSaved, setAiSaved] = useState(false);
  const endRef = useRef(0);

  useEffect(() => {
    setNotes(load<string>(K.notes, ""));
    setTasks(load<Task[]>(K.tasks, []));
    setLinks(load<Link[]>(K.links, []));
    setAi(readByoConfig());
    setReady(true);
  }, []);
  useEffect(() => { if (ready) save(K.notes, notes); }, [notes, ready]);
  useEffect(() => { if (ready) save(K.tasks, tasks); }, [tasks, ready]);
  useEffect(() => { if (ready) save(K.links, links); }, [links, ready]);

  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => {
      const remain = Math.max(0, Math.round((endRef.current - Date.now()) / 1000));
      setLeft(remain);
      if (remain === 0) {
        setRunning(false);
        speakText("Focus timer finished.", "echo");
        try { if (typeof Notification !== "undefined" && Notification.permission === "granted") new Notification("Focus timer finished"); } catch {}
      }
    }, 250);
    return () => window.clearInterval(id);
  }, [running]);

  const startTimer = () => { endRef.current = Date.now() + left * 1000; setRunning(true); };
  const resetTimer = (m = minutes) => { setRunning(false); setLeft(Math.max(1, m) * 60); };

  const sayCrew = async (category: string) => {
    const pick = pickVoiceLine(crew, category);
    const text = voiceCaptionText(crew, pick);
    const name = ROSTER.find((r) => r.slug === crew)?.name || crew;
    setCrewLine(name + ": " + text);
    const url = "/voices/" + crew + "/" + pick + ".mp3";
    if (await clipExists(url)) {
      const a = new Audio(url);
      void a.play().catch(() => speakText(text, crew));
    } else {
      speakText(text, crew);
    }
  };

  const addTask = () => { const t = taskDraft.trim(); if (!t) return; setTasks((p) => [...p, { id: uid(), text: t.slice(0, 200), done: false }]); setTaskDraft(""); };
  const addLink = () => {
    let u = linkUrl.trim();
    if (!u) return;
    if (!/^https?:\/\//i.test(u)) u = "https://" + u;
    try { new URL(u); } catch { return; }
    setLinks((p) => [...p, { id: uid(), title: (linkTitle.trim() || u).slice(0, 80), url: u }]);
    setLinkTitle(""); setLinkUrl("");
  };

  const mm = String(Math.floor(left / 60)).padStart(2, "0");
  const ss = String(left % 60).padStart(2, "0");

  return (
    <>
      <button type="button" data-testid="hub-tools-button" aria-expanded={open} aria-label="Hub Tools" onClick={() => setOpen((v) => !v)}
        style={{ ...btn, position: "fixed", right: 10, bottom: "calc(84px + env(safe-area-inset-bottom))", zIndex: 59, background: "rgba(20,28,38,0.92)", boxShadow: "0 2px 10px rgba(0,0,0,0.4)" }}>
        Hub Tools
      </button>
      {open && (
        <aside data-testid="hub-tools-panel" role="dialog" aria-label="Hub Tools" style={panel}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "12px 14px", borderBottom: "1px solid rgba(255,255,255,0.12)" }}>
            <strong style={{ letterSpacing: "0.06em" }}>HUB TOOLS</strong>
            <span style={{ fontSize: 11, opacity: 0.7 }}>{ai.enabled ? "AI: " + ai.provider : "Offline mode"}</span>
            <button type="button" onClick={() => setOpen(false)} aria-label="Close Hub Tools" style={btn}>Close</button>
          </div>
          <div role="tablist" style={{ display: "flex", flexWrap: "wrap", gap: 4, padding: "8px 10px" }}>
            {TABS.map(([id, label]) => (
              <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)} style={{ ...btn, background: tab === id ? "#e8eef5" : btn.background, color: tab === id ? "#10141a" : "#eef2f6" }}>{label}</button>
            ))}
          </div>
          <div style={{ padding: "6px 14px 16px", overflowY: "auto", flex: 1, display: "flex", flexDirection: "column", gap: 10 }}>
            {tab === "notes" && (
              <>
                <label htmlFor="hub-notes" style={{ fontSize: 13, opacity: 0.8 }}>Quick notes (saved in this browser)</label>
                <textarea id="hub-notes" data-testid="hub-notes" value={notes} onChange={(e) => setNotes(e.target.value.slice(0, 20000))} placeholder="Jot something down…" style={{ ...input, minHeight: 260, resize: "vertical" }} />
              </>
            )}
            {tab === "tasks" && (
              <>
                <form onSubmit={(e) => { e.preventDefault(); addTask(); }} style={{ display: "flex", gap: 6 }}>
                  <input aria-label="New task" value={taskDraft} onChange={(e) => setTaskDraft(e.target.value)} placeholder="Add a task…" style={input} />
                  <button type="submit" style={btn}>Add</button>
                </form>
                <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 6 }}>
                  {tasks.map((t) => (
                    <li key={t.id} style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <input type="checkbox" checked={t.done} aria-label={"Done: " + t.text} onChange={() => setTasks((p) => p.map((x) => x.id === t.id ? { ...x, done: !x.done } : x))} />
                      <span style={{ flex: 1, textDecoration: t.done ? "line-through" : "none", opacity: t.done ? 0.6 : 1 }}>{t.text}</span>
                      <button type="button" aria-label={"Delete " + t.text} onClick={() => setTasks((p) => p.filter((x) => x.id !== t.id))} style={btn}>×</button>
                    </li>
                  ))}
                  {tasks.length === 0 && <li style={{ opacity: 0.6, fontSize: 13 }}>No tasks yet.</li>}
                </ul>
                {tasks.some((t) => t.done) && <button type="button" onClick={() => setTasks((p) => p.filter((x) => !x.done))} style={btn}>Clear completed</button>}
              </>
            )}
            {tab === "timer" && (
              <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 12 }}>
                <div data-testid="hub-timer" className="tabular" style={{ fontSize: 56, fontVariantNumeric: "tabular-nums", fontWeight: 700 }}>{mm}:{ss}</div>
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap", justifyContent: "center" }}>
                  {[5, 15, 25, 45].map((m) => <button key={m} type="button" onClick={() => { setMinutes(m); resetTimer(m); }} style={btn}>{m} min</button>)}
                </div>
                <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 13 }}>Custom minutes
                  <input type="number" min={1} max={180} value={minutes} onChange={(e) => { const m = Math.max(1, Math.min(180, Number(e.target.value) || 1)); setMinutes(m); resetTimer(m); }} style={{ ...input, width: 80 }} />
                </label>
                <div style={{ display: "flex", gap: 6 }}>
                  {!running ? <button type="button" onClick={startTimer} style={{ ...btn, background: "#7ee787", color: "#0b1a0e" }}>Start</button> : <button type="button" onClick={() => setRunning(false)} style={btn}>Pause</button>}
                  <button type="button" onClick={() => resetTimer()} style={btn}>Reset</button>
                </div>
              </div>
            )}
            {tab === "links" && (
              <>
                <form onSubmit={(e) => { e.preventDefault(); addLink(); }} style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                  <input aria-label="Link title" value={linkTitle} onChange={(e) => setLinkTitle(e.target.value)} placeholder="Title (optional)" style={input} />
                  <div style={{ display: "flex", gap: 6 }}>
                    <input aria-label="Link URL" value={linkUrl} onChange={(e) => setLinkUrl(e.target.value)} placeholder="https://example.com" style={input} />
                    <button type="submit" style={btn}>Add</button>
                  </div>
                </form>
                <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 6 }}>
                  {links.map((l) => (
                    <li key={l.id} style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <a href={l.url} target="_blank" rel="noopener noreferrer" style={{ flex: 1, color: "#8fd0ea", overflowWrap: "anywhere" }}>{l.title}</a>
                      <button type="button" aria-label={"Delete " + l.title} onClick={() => setLinks((p) => p.filter((x) => x.id !== l.id))} style={btn}>×</button>
                    </li>
                  ))}
                  {links.length === 0 && <li style={{ opacity: 0.6, fontSize: 13 }}>No links yet.</li>}
                </ul>
              </>
            )}
            {tab === "crew" && (
              <>
                <label style={{ fontSize: 13, opacity: 0.8 }}>Crew banter and voice triggers</label>
                <select aria-label="Crew member" value={crew} onChange={(e) => setCrew(e.target.value)} style={input}>
                  {ROSTER.map((r) => <option key={r.slug} value={r.slug}>{r.name} · {r.role}</option>)}
                </select>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                  {["greeting", "idle", "working", "done", "taunt"].map((c) => <button key={c} type="button" onClick={() => void sayCrew(c)} style={btn}>{c[0].toUpperCase() + c.slice(1)}</button>)}
                </div>
                {crewLine && <p data-testid="hub-crew-line" style={{ margin: 0, padding: 10, borderRadius: 8, background: "rgba(255,255,255,0.06)" }}>{crewLine}</p>}
                <p style={{ fontSize: 12, opacity: 0.7, margin: 0 }}>Plays a pre-rendered clip when one is installed, otherwise speaks the line with your browser's voice.</p>
              </>
            )}
            {tab === "ai" && (
              <form onSubmit={(e) => { e.preventDefault(); saveByoConfig(ai); setAiSaved(true); window.setTimeout(() => setAiSaved(false), 2000); }} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                <label style={{ display: "flex", gap: 8, alignItems: "center" }}>
                  <input type="checkbox" checked={ai.enabled} onChange={(e) => setAi({ ...ai, enabled: e.target.checked })} />
                  Enable live AI chat (off = Offline mode)
                </label>
                <label style={{ fontSize: 13 }}>Provider
                  <select value={ai.provider} onChange={(e) => setAi({ ...ai, provider: e.target.value as ByoClientConfig["provider"] })} style={input}>
                    {BYO_PROVIDERS.map((p) => <option key={p} value={p}>{p}</option>)}
                  </select>
                </label>
                <label style={{ fontSize: 13 }}>{ai.provider === "ollama" ? "Ollama URL" : "Base URL (optional)"}
                  <input value={ai.baseUrl} onChange={(e) => setAi({ ...ai, baseUrl: e.target.value })} placeholder={ai.provider === "ollama" ? "http://127.0.0.1:11434" : "Leave blank for the provider default"} style={input} />
                </label>
                <label style={{ fontSize: 13 }}>Model (optional)
                  <input value={ai.model} onChange={(e) => setAi({ ...ai, model: e.target.value })} placeholder="Provider default" style={input} />
                </label>
                {ai.provider !== "ollama" && (
                  <label style={{ fontSize: 13 }}>API key
                    <input type="password" autoComplete="off" value={ai.apiKey} onChange={(e) => setAi({ ...ai, apiKey: e.target.value })} style={input} />
                  </label>
                )}
                <button type="submit" style={{ ...btn, background: "#8fd0ea", color: "#0b1620" }}>{aiSaved ? "Saved" : "Save AI settings"}</button>
                <p style={{ fontSize: 12, opacity: 0.7, margin: 0 }}>Settings stay in this browser only. Keys are sent to this hub's own server with each chat request so it can call your chosen provider, and are never stored on the server.</p>
              </form>
            )}
            {tab === "bug" && <BugReportForm />}
          </div>
        </aside>
      )}
    </>
  );
}
