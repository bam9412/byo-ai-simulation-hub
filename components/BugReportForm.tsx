"use client";

import { useEffect, useState } from "react";
import { BUG_CATEGORIES, DESCRIPTION_MAX, CONTACT_MAX, TITLE_MAX, type BugCategory } from "../lib/bugReport";

const btn: React.CSSProperties = { font: "inherit", fontSize: 13, fontWeight: 600, borderRadius: 8, border: "1px solid rgba(255,255,255,0.18)", background: "rgba(255,255,255,0.08)", color: "#eef2f6", padding: "6px 10px", cursor: "pointer", minHeight: 36 };
const input: React.CSSProperties = { font: "inherit", fontSize: 14, borderRadius: 8, border: "1px solid rgba(255,255,255,0.18)", background: "rgba(0,0,0,0.35)", color: "#eef2f6", padding: "8px 10px", width: "100%", boxSizing: "border-box" };
const labelStyle: React.CSSProperties = { fontSize: 13, opacity: 0.85 };

function browserFamily(ua: string): string {
  if (/PlayStation/i.test(ua)) return "PlayStation browser";
  if (/Edg\//.test(ua)) return "Edge";
  if (/SamsungBrowser/i.test(ua)) return "Samsung Internet";
  if (/Firefox\//.test(ua)) return "Firefox";
  if (/Chrome\/|CriOS/.test(ua)) return "Chrome";
  if (/Safari\//.test(ua)) return "Safari";
  return "Other";
}

function detectViewMode(): string {
  try {
    const hub = document.querySelector("[data-testid='canyon-hub-3d']");
    if (hub) {
      const theme = hub.getAttribute("data-theme");
      return theme === "orbital" ? "3D Orbital Station" : "3D Canyon";
    }
    if (document.querySelector("[data-testid='classic-canvas'], canvas")) return "2D Classic";
  } catch {}
  return "Unknown";
}

type Result =
  | { kind: "sent"; issueNumber?: number; issueUrl?: string }
  | { kind: "fallback"; issueUrl: string }
  | { kind: "error"; message: string };

export default function BugReportForm({ source }: { source?: string }) {
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState<BugCategory>("Bug / Glitch");
  const [description, setDescription] = useState("");
  const [contact, setContact] = useState("");
  const [website, setWebsite] = useState("");
  const [includeDiag, setIncludeDiag] = useState(true);
  const [diag, setDiag] = useState({ viewMode: "", viewport: "", browser: "" });
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);

  useEffect(() => {
    setDiag({
      viewMode: detectViewMode(),
      viewport: `${window.innerWidth}x${window.innerHeight}`,
      browser: browserFamily(navigator.userAgent || ""),
    });
  }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (!title.trim()) { setResult({ kind: "error", message: "Please add a short summary." }); return; }
    if (!description.trim()) { setResult({ kind: "error", message: "Please describe what happened." }); return; }
    setBusy(true);
    setResult(null);
    try {
      const res = await fetch("/api/bug-report", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: title.trim(),
          category,
          description: description.trim(),
          contact: contact.trim(),
          website,
          diagnostics: includeDiag ? { ...diag, viewMode: source && diag.viewMode === "Unknown" ? source : diag.viewMode } : undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        setResult({ kind: "error", message: data.error || "Could not send the report. Please try again." });
      } else if (data.mode === "fallback" && data.issueUrl) {
        setResult({ kind: "fallback", issueUrl: data.issueUrl });
      } else {
        setResult({ kind: "sent", issueNumber: data.issueNumber, issueUrl: data.issueUrl });
        setTitle(""); setDescription(""); setContact("");
      }
    } catch {
      setResult({ kind: "error", message: "Network error. Please check your connection and try again." });
    } finally {
      setBusy(false);
    }
  };

  if (result?.kind === "sent") {
    return (
      <div data-testid="bug-report-sent" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <p style={{ margin: 0 }}>Thanks! Your report was received{result.issueNumber ? ` as #${result.issueNumber}` : ""}.</p>
        <button type="button" style={btn} onClick={() => setResult(null)}>Send another report</button>
      </div>
    );
  }

  return (
    <form data-testid="bug-report-form" onSubmit={submit} style={{ display: "flex", flexDirection: "column", gap: 8 }} onKeyDown={(e) => e.stopPropagation()}>
      <p style={{ margin: 0, fontSize: 12, opacity: 0.75 }}>Tell us what broke or what you would like added. Reports are reviewed in batches.</p>
      <label htmlFor="bug-title" style={labelStyle}>Short summary (required)</label>
      <input id="bug-title" data-testid="bug-title" value={title} maxLength={TITLE_MAX} required onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Joystick stuck after closing chat" style={input} />

      <span style={labelStyle}>Category</span>
      <div role="radiogroup" aria-label="Category" style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
        {BUG_CATEGORIES.map((c) => (
          <button key={c} type="button" role="radio" aria-checked={category === c} onClick={() => setCategory(c)}
            style={{ ...btn, background: category === c ? "#e8eef5" : btn.background, color: category === c ? "#10141a" : "#eef2f6" }}>{c}</button>
        ))}
      </div>

      <label htmlFor="bug-description" style={labelStyle}>What happened / steps to reproduce (required)</label>
      <textarea id="bug-description" data-testid="bug-description" value={description} maxLength={DESCRIPTION_MAX} required onChange={(e) => setDescription(e.target.value)} placeholder="What were you doing, and what went wrong?" style={{ ...input, minHeight: 130, resize: "vertical" }} />
      <span style={{ fontSize: 11, opacity: 0.6, textAlign: "right" }}>{description.length}/{DESCRIPTION_MAX}</span>

      <label htmlFor="bug-contact" style={labelStyle}>Contact / handle (optional)</label>
      <input id="bug-contact" data-testid="bug-contact" value={contact} maxLength={CONTACT_MAX} onChange={(e) => setContact(e.target.value)} placeholder="Only if you want a reply" style={input} />

      {/* Honeypot: hidden from people, catches simple bots. */}
      <div aria-hidden="true" style={{ position: "absolute", left: "-10000px", width: 1, height: 1, overflow: "hidden" }}>
        <label htmlFor="bug-website">Website</label>
        <input id="bug-website" name="website" type="text" tabIndex={-1} autoComplete="off" value={website} onChange={(e) => setWebsite(e.target.value)} />
      </div>

      <label style={{ display: "flex", gap: 8, alignItems: "flex-start", fontSize: 13 }}>
        <input type="checkbox" data-testid="bug-diagnostics" checked={includeDiag} onChange={(e) => setIncludeDiag(e.target.checked)} style={{ marginTop: 3 }} />
        <span>Include view mode &amp; browser size{includeDiag && diag.viewport ? <span style={{ display: "block", fontSize: 11, opacity: 0.7 }}>{diag.viewMode} · {diag.viewport} · {diag.browser}</span> : null}</span>
      </label>

      {result?.kind === "error" && <p role="alert" data-testid="bug-report-error" style={{ margin: 0, color: "#ffb4a8", fontSize: 13 }}>{result.message}</p>}
      {result?.kind === "fallback" && (
        <div data-testid="bug-report-fallback" style={{ display: "flex", flexDirection: "column", gap: 6, padding: 10, borderRadius: 8, background: "rgba(255,255,255,0.06)", fontSize: 13 }}>
          <span>One more step: open your pre-filled report on GitHub and press <strong>Submit new issue</strong> (a free GitHub account is needed).</span>
          <a href={result.issueUrl} target="_blank" rel="noopener noreferrer" style={{ ...btn, textAlign: "center", textDecoration: "none", background: "#7ee787", color: "#0b1a0e" }}>Open pre-filled report on GitHub</a>
        </div>
      )}

      <button type="submit" data-testid="bug-report-submit" disabled={busy} style={{ ...btn, background: "#8fd0ea", color: "#0b1620", opacity: busy ? 0.7 : 1 }}>{busy ? "Sending…" : "Send report"}</button>
    </form>
  );
}
