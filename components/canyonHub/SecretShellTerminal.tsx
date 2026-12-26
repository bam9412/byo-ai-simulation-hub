"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import "@xterm/xterm/css/xterm.css";

type Props = {
  idleTimeoutMs: number;
  onLocked: (reason?: string) => void;
};

type ConnState = "connecting" | "connected" | "closed" | "error";

export default function SecretShellTerminal({ idleTimeoutMs, onLocked }: Props) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const termRef = useRef<any>(null);
  const fitRef = useRef<any>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const idleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [connState, setConnState] = useState<ConnState>("connecting");
  const [statusNote, setStatusNote] = useState("Connecting to main server shell...");
  const [sessionSeq, setSessionSeq] = useState(0);

  const clearIdleTimer = useCallback(() => {
    if (idleTimerRef.current) {
      clearTimeout(idleTimerRef.current);
      idleTimerRef.current = null;
    }
  }, []);

  const handleLock = useCallback(
    async (reason = "manual") => {
      clearIdleTimer();
      if (wsRef.current) {
        try {
          wsRef.current.close();
        } catch {}
        wsRef.current = null;
      }
      await fetch("/api/canyon/secret/shell", { method: "DELETE" }).catch(() => undefined);
      onLocked(reason);
    },
    [clearIdleTimer, onLocked],
  );

  const resetIdleTimer = useCallback(() => {
    clearIdleTimer();
    if (idleTimeoutMs > 0) {
      idleTimerRef.current = setTimeout(() => {
        void handleLock("idle");
      }, idleTimeoutMs);
    }
  }, [clearIdleTimer, handleLock, idleTimeoutMs]);

  useEffect(() => {
    let disposed = false;
    let resizeObserver: ResizeObserver | null = null;
    let onDataDispose: { dispose: () => void } | null = null;

    async function start() {
      const el = containerRef.current;
      if (!el) return;
      setConnState("connecting");
      setStatusNote("Connecting to main server shell...");

      const [{ Terminal }, { FitAddon }] = await Promise.all([
        import("@xterm/xterm"),
        import("@xterm/addon-fit"),
      ]);
      if (disposed || !containerRef.current) return;

      const term = new Terminal({
        cursorBlink: true,
        fontSize: 13,
        fontFamily: "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace",
        scrollback: 2000,
        theme: {
          background: "#0d0a12",
          foreground: "#efeaf7",
          cursor: "#c5a3ff",
          selectionBackground: "#443661",
        },
      });
      const fit = new FitAddon();
      term.loadAddon(fit);
      term.open(el);
      try {
        fit.fit();
      } catch {}
      term.focus();

      termRef.current = term;
      fitRef.current = fit;

      const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
      const cols = term.cols || 80;
      const rows = term.rows || 24;
      const wsUrl =
        proto +
        "//" +
        window.location.host +
        "/api/canyon/secret/shell/ws?cols=" +
        encodeURIComponent(String(cols)) +
        "&rows=" +
        encodeURIComponent(String(rows));

      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;

      const sendResize = () => {
        try {
          fit.fit();
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: "resize", cols: term.cols, rows: term.rows }));
          }
        } catch {}
      };

      ws.onopen = () => {
        if (disposed) return;
        setConnState("connected");
        setStatusNote("Connected (local user)");
        resetIdleTimer();
        sendResize();
        term.focus();
      };

      ws.onmessage = (ev) => {
        if (disposed) return;
        try {
          const msg = JSON.parse(String(ev.data));
          if (msg.type === "output" && typeof msg.data === "string") {
            term.write(msg.data);
          } else if (msg.type === "exit") {
            term.writeln("\r\n[shell exited with code " + String(msg.code ?? 0) + "]");
            setConnState("closed");
            setStatusNote("Shell exited. Click Restart to open a new session.");
          } else if (msg.type === "locked") {
            void handleLock(msg.reason || "idle");
          }
        } catch {}
      };

      ws.onerror = () => {
        if (disposed) return;
        setConnState("error");
        setStatusNote("Connection error. Check private :7020 access or unlock again.");
      };

      ws.onclose = (ev) => {
        if (disposed) return;
        clearIdleTimer();
        if (ev.code === 4001) {
          void handleLock("idle");
          return;
        }
        if (ev.code === 4002) {
          onLocked("manual");
          return;
        }
        setConnState((prev) => (prev === "error" ? prev : "closed"));
        setStatusNote("Session closed.");
      };

      onDataDispose = term.onData((data: string) => {
        if (ws.readyState === WebSocket.OPEN) {
          resetIdleTimer();
          ws.send(JSON.stringify({ type: "input", data }));
        }
      });

      if (typeof ResizeObserver !== "undefined") {
        resizeObserver = new ResizeObserver(() => sendResize());
        resizeObserver.observe(el);
      }
    }

    void start();

    return () => {
      disposed = true;
      clearIdleTimer();
      if (resizeObserver) resizeObserver.disconnect();
      if (onDataDispose) onDataDispose.dispose();
      if (wsRef.current) {
        try {
          wsRef.current.close();
        } catch {}
        wsRef.current = null;
      }
      if (termRef.current) {
        try {
          termRef.current.dispose();
        } catch {}
        termRef.current = null;
      }
      fitRef.current = null;
    };
  }, [sessionSeq, clearIdleTimer, handleLock, onLocked, resetIdleTimer]);

  const handleClear = () => {
    termRef.current?.clear();
    termRef.current?.focus();
  };

  const handleRestart = () => {
    setSessionSeq((n) => n + 1);
  };

  const idleMinutes = Math.max(1, Math.round(idleTimeoutMs / 60000));

  return (
    <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column", gap: 8, paddingTop: 10 }}>
      <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 8, fontSize: 13 }}>
        <span style={{ opacity: 0.85 }}>
          {statusNote} · Auto-locks after {idleMinutes}m idle
        </span>
        <div style={{ display: "flex", gap: 8 }}>
          <button type="button" onClick={handleClear} style={toolBtn}>
            Clear
          </button>
          <button type="button" onClick={handleRestart} style={toolBtn}>
            Restart
          </button>
          <button type="button" onClick={() => void handleLock("manual")} style={{ ...toolBtn, borderColor: "#8a4f63", background: "#3c1f2b" }}>
            Lock Shell
          </button>
        </div>
      </div>
      <div
        ref={containerRef}
        data-testid="secret-shell-terminal"
        onClick={() => termRef.current?.focus()}
        style={{
          flex: 1,
          minHeight: 260,
          borderRadius: 10,
          border: connState === "connected" ? "1px solid #4c6f5c" : "1px solid #5a4d70",
          background: "#0d0a12",
          padding: 6,
          overflow: "hidden",
        }}
      />
    </div>
  );
}

const toolBtn: React.CSSProperties = {
  padding: "5px 10px",
  borderRadius: 8,
  border: "1px solid #5a4d70",
  background: "#2a2336",
  color: "#f1ecf8",
  cursor: "pointer",
  fontSize: 13,
};
