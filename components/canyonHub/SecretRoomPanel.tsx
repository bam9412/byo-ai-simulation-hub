"use client";

import { useCallback, useEffect, useState } from "react";
import SecretShellTerminal from "./SecretShellTerminal";

type Props = { onClose: () => void };
type Msg = { role: "user" | "assistant"; content: string };
type Tab = "chat" | "terminal";
type ShellStatus = {
  allowed: boolean;
  configured: boolean;
  unlocked: boolean;
  idleTimeoutMs: number;
};

export default function SecretRoomPanel({ onClose }: Props) {
  const [unlocked, setUnlocked] = useState<boolean | null>(null);
  const [pin, setPin] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [draft, setDraft] = useState("");
  const [tab, setTab] = useState<Tab>("chat");
  const [shellStatus, setShellStatus] = useState<ShellStatus | null>(null);
  const [shellPin, setShellPin] = useState("");
  const [shellError, setShellError] = useState("");
  const [shellBusy, setShellBusy] = useState(false);

  const loadShellStatus = useCallback(async () => {
    try {
      const r = await fetch("/api/canyon/secret/shell", { cache: "no-store" });
      if (!r.ok) {
        setShellStatus({ allowed: false, configured: false, unlocked: false, idleTimeoutMs: 600000 });
        setTab("chat");
        return;
      }
      const d = await r.json();
      setShellStatus({
        allowed: Boolean(d.allowed),
        configured: Boolean(d.configured),
        unlocked: Boolean(d.unlocked),
        idleTimeoutMs: typeof d.idleTimeoutMs === "number" ? d.idleTimeoutMs : 600000,
      });
      if (!d.allowed) {
        setTab("chat");
      }
    } catch {
      setShellStatus({ allowed: false, configured: false, unlocked: false, idleTimeoutMs: 600000 });
      setTab("chat");
    }
  }, []);

  useEffect(() => {
    fetch("/api/canyon/secret", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : { unlocked: false }))
      .then((d) => setUnlocked(Boolean(d.unlocked)))
      .catch(() => setUnlocked(false));
  }, []);

  useEffect(() => {
    if (unlocked) {
      void loadShellStatus();
    } else {
      setShellStatus(null);
      setTab("chat");
    }
  }, [unlocked, loadShellStatus]);

  const submitPin = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const r = await fetch("/api/canyon/secret", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pin }),
      });
      const d = await r.json().catch(() => ({}));
      if (r.ok && d.unlocked) setUnlocked(true);
      else setError(d.error || "Wrong PIN");
    } catch {
      setError("Could not reach the board");
    } finally {
      setPin("");
      setBusy(false);
    }
  };

  const submitShellPin = async (e: React.FormEvent) => {
    e.preventDefault();
    setShellBusy(true);
    setShellError("");
    try {
      const r = await fetch("/api/canyon/secret/shell", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pin: shellPin }),
      });
      const d = await r.json().catch(() => ({}));
      if (r.ok && d.unlocked) {
        setShellStatus((prev) => ({
          allowed: true,
          configured: true,
          unlocked: true,
          idleTimeoutMs: typeof d.idleTimeoutMs === "number" ? d.idleTimeoutMs : prev?.idleTimeoutMs ?? 600000,
        }));
      } else {
        setShellError(d.error || "Wrong shell PIN");
      }
    } catch {
      setShellError("Could not reach the board");
    } finally {
      setShellPin("");
      setShellBusy(false);
    }
  };

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = draft.trim();
    if (!text || busy) return;
    const next: Msg[] = [...messages, { role: "user", content: text }];
    setMessages(next);
    setDraft("");
    setBusy(true);
    try {
      const r = await fetch("/api/canyon/secret/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: next }),
      });
      const d = await r.json().catch(() => ({}));
      if (r.status === 404) setUnlocked(false);
      setMessages([...next, { role: "assistant", content: r.ok ? d.text || "(empty reply)" : d.error || "Sol did not answer" }]);
    } catch {
      setMessages([...next, { role: "assistant", content: "Could not reach Sol" }]);
    } finally {
      setBusy(false);
    }
  };

  const lock = async () => {
    await fetch("/api/canyon/secret/shell", { method: "DELETE" }).catch(() => undefined);
    await fetch("/api/canyon/secret", { method: "DELETE" }).catch(() => undefined);
    setUnlocked(false);
    setShellStatus(null);
    setMessages([]);
    setTab("chat");
  };

  const onShellLocked = useCallback((reason?: string) => {
    setShellStatus((prev) => (prev ? { ...prev, unlocked: false } : prev));
    if (reason === "idle") {
      setShellError("Shell auto-locked after 10 minutes of inactivity.");
    }
  }, []);

  const showTerminalTab = Boolean(unlocked && shellStatus?.allowed);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Secret room"
      data-testid="secret-room"
      style={{
        position: "absolute",
        inset: 0,
        zIndex: 30,
        background: "rgba(8, 6, 10, 0.92)",
        color: "#e8e2f0",
        display: "flex",
        flexDirection: "column",
        padding: "calc(12px + env(safe-area-inset-top)) 14px calc(12px + env(safe-area-inset-bottom))",
        fontFamily: "system-ui, sans-serif",
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <strong>Sol&apos;s workshop</strong>
          {showTerminalTab && (
            <div role="tablist" style={{ display: "flex", gap: 6 }}>
              <button
                type="button"
                role="tab"
                aria-selected={tab === "chat"}
                onClick={() => setTab("chat")}
                style={tab === "chat" ? activeTabBtn : btn}
              >
                Sol Chat
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === "terminal"}
                data-testid="secret-terminal-tab"
                onClick={() => setTab("terminal")}
                style={tab === "terminal" ? activeTabBtn : btn}
              >
                Terminal
              </button>
            </div>
          )}
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          {unlocked && (
            <button type="button" onClick={lock} style={btn}>
              Lock
            </button>
          )}
          <button type="button" onClick={onClose} style={btn}>
            Leave
          </button>
        </div>
      </div>

      {unlocked === null && <p>Checking…</p>}

      {unlocked === false && (
        <form onSubmit={submitPin} style={{ margin: "auto", display: "grid", gap: 10, width: "min(320px, 100%)" }}>
          <label htmlFor="secret-pin">Enter PIN</label>
          <input
            id="secret-pin"
            type="password"
            inputMode="numeric"
            autoComplete="off"
            value={pin}
            onChange={(e) => setPin(e.target.value)}
            style={{ fontSize: 22, letterSpacing: 6, padding: 10, minHeight: 48, borderRadius: 10, border: "1px solid #5a4d70", background: "#15111c", color: "#fff" }}
          />
          {error && <div role="alert" style={{ color: "#ff9b9b" }}>{error}</div>}
          <button type="submit" disabled={busy || pin.length < 4} style={{ ...btn, minHeight: 48 }}>
            Unlock
          </button>
        </form>
      )}

      {unlocked && tab === "chat" && (
        <>
          <div style={{ flex: 1, overflowY: "auto", display: "flex", flexDirection: "column", gap: 8, padding: "12px 0" }}>
            {messages.length === 0 && (
              <p style={{ opacity: 0.7 }}>Private line to Sol&apos;s local model. Nothing here is saved to the board.</p>
            )}
            {messages.map((m, i) => (
              <div
                key={i}
                style={{
                  alignSelf: m.role === "user" ? "flex-end" : "flex-start",
                  maxWidth: "85%",
                  padding: "8px 12px",
                  borderRadius: 14,
                  whiteSpace: "pre-wrap",
                  background: m.role === "user" ? "#3d3356" : "#221c2c",
                }}
              >
                {m.content}
              </div>
            ))}
          </div>
          <form onSubmit={send} style={{ display: "flex", gap: 8 }}>
            <input
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="Talk to Sol"
              style={{ flex: 1, minHeight: 44, padding: "8px 12px", borderRadius: 12, border: "1px solid #5a4d70", background: "#15111c", color: "#fff", fontSize: 16 }}
            />
            <button type="submit" disabled={busy} style={{ ...btn, minHeight: 44 }}>
              Send
            </button>
          </form>
        </>
      )}

      {unlocked && tab === "terminal" && shellStatus?.allowed && (
        <>
          {!shellStatus.configured && (
            <div style={{ margin: "auto", maxWidth: 460, display: "grid", gap: 10, padding: 16, borderRadius: 12, border: "1px solid #6b537f", background: "#181322" }}>
              <strong>Shell PIN not configured</strong>
              <p style={{ margin: 0, opacity: 0.85, lineHeight: 1.5 }}>
                The main server terminal requires a second dedicated PIN (<code>CANYON_SHELL_PIN_HASH</code>) before it can unlock.
              </p>
              <p style={{ margin: 0, opacity: 0.85, lineHeight: 1.5 }}>
                Run this on the main server (or via SSH from your local machine):
              </p>
              <pre style={{ margin: 0, padding: 10, borderRadius: 8, background: "#0d0a12", overflowX: "auto", fontSize: 13 }}>
                .//scripts/set-shell-pin.sh
              </pre>
            </div>
          )}

          {shellStatus.configured && !shellStatus.unlocked && (
            <form onSubmit={submitShellPin} style={{ margin: "auto", display: "grid", gap: 10, width: "min(340px, 100%)" }}>
              <label htmlFor="secret-shell-pin">Enter Shell PIN (second PIN)</label>
              <input
                id="secret-shell-pin"
                type="password"
                inputMode="numeric"
                autoComplete="off"
                value={shellPin}
                onChange={(e) => setShellPin(e.target.value)}
                style={{ fontSize: 22, letterSpacing: 6, padding: 10, minHeight: 48, borderRadius: 10, border: "1px solid #5a4d70", background: "#15111c", color: "#fff" }}
              />
              {shellError && <div role="alert" style={{ color: "#ff9b9b" }}>{shellError}</div>}
              <button type="submit" disabled={shellBusy || shellPin.length < 4} style={{ ...btn, minHeight: 48 }}>
                Unlock Terminal
              </button>
            </form>
          )}

          {shellStatus.configured && shellStatus.unlocked && (
            <SecretShellTerminal idleTimeoutMs={shellStatus.idleTimeoutMs} onLocked={onShellLocked} />
          )}
        </>
      )}
    </div>
  );
}

const btn: React.CSSProperties = {
  padding: "6px 12px",
  borderRadius: 10,
  border: "1px solid #5a4d70",
  background: "#2a2336",
  color: "#f1ecf8",
  cursor: "pointer",
};

const activeTabBtn: React.CSSProperties = {
  ...btn,
  borderColor: "#a685e2",
  background: "#453666",
  color: "#ffffff",
};
