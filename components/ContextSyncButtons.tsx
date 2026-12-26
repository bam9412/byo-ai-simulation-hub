"use client";

import { useEffect, useState, type CSSProperties } from "react";

type SyncAction = "pull_from_chat" | "send_to_chat";
type Status = { kind: "idle" | "loading" | "sent" | "error"; text: string };

// "Pull from chat" / "Send to chat" buttons for one bot thread. Hidden when the bot has no webhook.
export default function ContextSyncButtons({ botId, botName, disabled = false }: { botId: string; botName: string; disabled?: boolean }) {
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [busy, setBusy] = useState<SyncAction | null>(null);
  const [status, setStatus] = useState<Status>({ kind: "idle", text: "" });

  useEffect(() => {
    let cancelled = false;
    setConfigured(null);
    setStatus({ kind: "idle", text: "" });
    fetch("/api/context-sync?botId=" + encodeURIComponent(botId), { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((body) => {
        if (!cancelled) setConfigured(!!body?.configured);
      })
      .catch(() => {
        if (!cancelled) setConfigured(false);
      });
    return () => {
      cancelled = true;
    };
  }, [botId]);

  useEffect(() => {
    if (status.kind !== "sent") return;
    const t = window.setTimeout(() => setStatus({ kind: "idle", text: "" }), 6000);
    return () => window.clearTimeout(t);
  }, [status]);

  if (!configured || disabled) return null;

  async function run(action: SyncAction) {
    if (busy) return;
    setBusy(action);
    setStatus({ kind: "loading", text: action === "pull_from_chat" ? "Asking " + botName + " for recent chat…" : "Sending board thread to " + botName + "…" });
    try {
      const response = await fetch("/api/context-sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ botId, action }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok || !body.ok) {
        setStatus({ kind: "error", text: body.error || "The sync request was not sent." });
        return;
      }
      setStatus({
        kind: "sent",
        text:
          action === "pull_from_chat"
            ? "Asked " + botName + " to post recent chat here."
            : "Sent " + (body.count ?? 0) + " board message(s) to " + botName + ".",
      });
    } catch {
      setStatus({ kind: "error", text: "Could not reach the board. Nothing was sent." });
    } finally {
      setBusy(null);
    }
  }

  const buttonStyle: CSSProperties = {
    font: "inherit",
    fontWeight: 700,
    fontSize: 12,
    minHeight: 34,
    padding: "4px 12px",
    borderRadius: 999,
    border: "1px solid var(--border-strong, #3b3b3d)",
    background: "var(--bg-control, #2c2c2e)",
    color: "var(--ink-primary, #fff)",
    cursor: busy ? "not-allowed" : "pointer",
    opacity: busy ? 0.6 : 1,
  };

  return (
    <div data-testid="context-sync" style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8, flex: "0 0 auto" }}>
      <button type="button" data-testid="pull-from-chat" disabled={!!busy} onClick={() => void run("pull_from_chat")} style={buttonStyle} title={"Ask " + botName + " to post its last 10 non-sensitive private-chat messages here"}>
        {busy === "pull_from_chat" ? "Pulling…" : "Pull from chat"}
      </button>
      <button type="button" data-testid="send-to-chat" disabled={!!busy} onClick={() => void run("send_to_chat")} style={buttonStyle} title={"Send the last 10 non-sensitive board messages to " + botName + "'s private chat"}>
        {busy === "send_to_chat" ? "Sending…" : "Send to chat"}
      </button>
      {status.text && (
        <span role="status" aria-live="polite" style={{ fontSize: 12, color: status.kind === "error" ? "var(--danger, #ff4d5e)" : "var(--ink-muted, #8d8d8d)" }}>
          {status.text}
        </span>
      )}
    </div>
  );
}
