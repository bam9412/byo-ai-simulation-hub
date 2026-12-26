"use client";

import { useEffect, useState } from "react";
import { ROSTER } from "../../lib/roster";

type Status = { configured: boolean; bots: { id: string; configured: boolean }[] };

function WebhookFields(props: {
  url: string;
  setUrl: (value: string) => void;
  secret: string;
  setSecret: (value: string) => void;
  header: string;
  setHeader: (value: string) => void;
  box: React.CSSProperties;
}) {
  return (
    <>
      <label style={{ fontSize: 13 }}>
        Webhook URL
        <input style={props.box} value={props.url} onChange={(event) => props.setUrl(event.target.value)} placeholder="https://…" autoComplete="off" required />
      </label>
      <label style={{ fontSize: 13 }}>
        Sender key
        <input style={props.box} type="password" value={props.secret} onChange={(event) => props.setSecret(event.target.value)} autoComplete="off" required />
      </label>
      <details>
        <summary style={{ fontSize: 13, color: "#8d8d8d", cursor: "pointer" }}>Header name</summary>
        <label style={{ fontSize: 13, display: "block", marginTop: 8 }}>
          Header for the key (default Authorization: Bearer)
          <input style={props.box} value={props.header} onChange={(event) => props.setHeader(event.target.value)} />
        </label>
      </details>
    </>
  );
}

export default function SetupForm() {
  const [url, setUrl] = useState("");
  const [secret, setSecret] = useState("");
  const [header, setHeader] = useState("Authorization");
  const [state, setState] = useState<"idle" | "saving" | "done" | "error">("idle");
  const [msg, setMsg] = useState("");
  const [status, setStatus] = useState<Status | null>(null);
  const [botState, setBotState] = useState<Record<string, "idle" | "saving" | "done" | "error">>({});
  const [botMsg, setBotMsg] = useState<Record<string, string>>({});

  function load() {
    fetch("/api/setup", { cache: "no-store" })
      .then((response) => response.json())
      .then((body) => setStatus({ configured: !!body.configured, bots: Array.isArray(body.bots) ? body.bots : [] }))
      .catch(() => {});
  }

  useEffect(() => { load(); }, []);

  const configuredFor = (id: string) => !!status?.bots.find((bot) => bot.id === id)?.configured;

  async function saveDefault(event: React.FormEvent) {
    event.preventDefault();
    setState("saving");
    setMsg("");
    try {
      const response = await fetch("/api/setup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url, key: secret, header }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok || !body.ok) {
        setState("error");
        setMsg(body.error || `Error ${response.status}`);
        return;
      }
      setSecret("");
      setUrl("");
      setState("done");
      load();
    } catch {
      setState("error");
      setMsg("Could not reach the server");
    }
  }

  async function saveBot(event: React.FormEvent<HTMLFormElement>, botId: string) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    setBotState((prev) => ({ ...prev, [botId]: "saving" }));
    setBotMsg((prev) => ({ ...prev, [botId]: "" }));
    try {
      const response = await fetch("/api/setup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          botId,
          url: String(data.get("url") || ""),
          key: String(data.get("key") || ""),
          header: String(data.get("header") || "Authorization"),
        }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok || !body.ok) {
        setBotState((prev) => ({ ...prev, [botId]: "error" }));
        setBotMsg((prev) => ({ ...prev, [botId]: body.error || `Error ${response.status}` }));
        return;
      }
      form.reset();
      setBotState((prev) => ({ ...prev, [botId]: "done" }));
      load();
    } catch {
      setBotState((prev) => ({ ...prev, [botId]: "error" }));
      setBotMsg((prev) => ({ ...prev, [botId]: "Could not reach the server" }));
    }
  }

  const box: React.CSSProperties = {
    width: "100%",
    marginTop: 6,
    padding: "12px 12px",
    borderRadius: 10,
    border: "1px solid #3b3b3d",
    background: "#141414",
    color: "#fff",
    fontSize: 16,
    boxSizing: "border-box",
  };

  return (
    <main style={{ maxWidth: 640, margin: "32px auto", padding: "0 20px 64px", fontFamily: "system-ui, sans-serif", color: "#fff" }}>
      <p style={{ letterSpacing: "0.14em", fontSize: 12, color: "#e15a4a", margin: 0 }}>OUTPOST HUB</p>
      <h1 style={{ fontSize: 28, margin: "8px 0" }}>Connect each bot</h1>
      <p style={{ color: "#c8c8c8", fontSize: 15, lineHeight: 1.5 }}>
        Save a webhook URL and sender key for a bot to wake that bot directly. A bot without its own pair uses the default below.
        Keys stay in private storage and are never shown again.
      </p>

      <section style={{ marginTop: 22, padding: 16, borderRadius: 16, background: "#1e1e1e" }}>
        <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "baseline" }}>
          <h2 style={{ fontSize: 18, margin: 0 }}>Default webhook</h2>
          <StatusChip on={!!status?.configured} label={status?.configured ? "Configured" : "Not configured"} />
        </div>
        <p style={{ color: "#9a9a9a", fontSize: 13, lineHeight: 1.45 }}>Fallback for any bot that does not have its own. This is the routine on Vance.</p>
        <form onSubmit={saveDefault} style={{ display: "grid", gap: 12 }}>
          <WebhookFields url={url} setUrl={setUrl} secret={secret} setSecret={setSecret} header={header} setHeader={setHeader} box={box} />
          <button disabled={state === "saving"} style={saveButton}>{state === "saving" ? "Saving…" : "Save default"}</button>
        </form>
        {state === "done" && <p style={{ color: "#2ecc71" }}>Default saved. <a href="/" style={{ color: "#fff" }}>Open the outpost</a></p>}
        {state === "error" && <p style={{ color: "#ff4d5e" }}>{msg}</p>}
      </section>

      <div style={{ display: "grid", gap: 14, marginTop: 18 }}>
        {ROSTER.map((spot) => {
          const own = configuredFor(spot.id);
          const phase = botState[spot.id] || "idle";
          return (
            <section key={spot.id} style={{ padding: 16, borderRadius: 16, background: "#1e1e1e", borderLeft: `4px solid ${spot.base === "red" ? "#e15a4a" : "#4c86e8"}` }}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "baseline" }}>
                <h2 style={{ fontSize: 18, margin: 0 }}>{spot.name}</h2>
                <StatusChip on={own} label={own ? "Configured" : "Uses default"} />
              </div>
              <p style={{ color: "#9a9a9a", fontSize: 13, marginTop: 4 }}>{spot.role}</p>
              <form onSubmit={(event) => saveBot(event, spot.id)} style={{ display: "grid", gap: 12 }}>
                <label style={{ fontSize: 13 }}>
                  Webhook URL
                  <input name="url" style={box} placeholder="https://…" autoComplete="off" required />
                </label>
                <label style={{ fontSize: 13 }}>
                  Sender key
                  <input name="key" type="password" style={box} autoComplete="off" required />
                </label>
                <details>
                  <summary style={{ fontSize: 13, color: "#8d8d8d", cursor: "pointer" }}>Header name</summary>
                  <label style={{ fontSize: 13, display: "block", marginTop: 8 }}>
                    Header for the key (default Authorization: Bearer)
                    <input name="header" style={box} defaultValue="Authorization" />
                  </label>
                </details>
                <button disabled={phase === "saving"} style={saveButton}>{phase === "saving" ? "Saving…" : `Save ${spot.name}`}</button>
              </form>
              {phase === "done" && <p style={{ color: "#2ecc71" }}>{spot.name} is connected. The key is not shown again.</p>}
              {phase === "error" && <p style={{ color: "#ff4d5e" }}>{botMsg[spot.id]}</p>}
            </section>
          );
        })}
      </div>
    </main>
  );
}

function StatusChip({ on, label }: { on: boolean; label: string }) {
  return (
    <span style={{ fontSize: 12, fontWeight: 700, borderRadius: 999, padding: "4px 8px", background: on ? "#17301f" : "#2c2c2e", color: on ? "#2ecc71" : "#c8c8c8", whiteSpace: "nowrap" }}>
      {label}
    </span>
  );
}

const saveButton: React.CSSProperties = {
  padding: "12px 14px",
  borderRadius: 999,
  border: 0,
  background: "#fff",
  color: "#14110e",
  fontSize: 15,
  fontWeight: 700,
  cursor: "pointer",
};
