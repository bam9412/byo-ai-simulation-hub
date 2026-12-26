"use client";

import { useEffect, useRef, useState } from "react";
import type { ChatMessage } from "../lib/chat";
import ContextSyncButtons from "./ContextSyncButtons";
import { chatEnterAction, chatLineBreakAction, composerKeyCode } from "../lib/chat-input";
import { formatWhen } from "../lib/format";
import { awaitingChatReply, chatPollMs } from "../lib/poll";
import { PALETTE } from "../lib/theme";

export default function ChatThread({ botId, botName, phone }: { botId: string; botName: string; phone: boolean }) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const stick = useRef(true);
  const inflight = useRef(false);
  const sendRef = useRef<(event: { preventDefault(): void }) => void>(() => {});
  const composing = useRef(false);
  const trailing = useRef(false);
  const shiftEnter = useRef(false);
  const composeToken = useRef(0);

  const awaiting = awaitingChatReply(messages);
  useEffect(() => {
    let timer = 0;
    let cancelled = false;
    const pull = async () => {
      if (cancelled || document.visibilityState === "hidden") return;
      try {
        const response = await fetch(`/api/chat?botId=${encodeURIComponent(botId)}`, { cache: "no-store" });
        if (!response.ok) throw new Error(String(response.status));
        const body = await response.json();
        if (cancelled) return;
        setMessages(Array.isArray(body.messages) ? body.messages : []);
        setError("");
      } catch {
        if (!cancelled) setError("Couldn't reload this chat. The last thread is still showing.");
      }
    };
    const arm = () => {
      window.clearTimeout(timer);
      timer = 0;
      if (cancelled || document.visibilityState === "hidden") return;
      timer = window.setTimeout(() => {
        void pull().finally(() => {
          if (!cancelled) arm();
        });
      }, chatPollMs(awaiting));
    };
    const onVis = () => {
      if (document.visibilityState === "hidden") {
        window.clearTimeout(timer);
        timer = 0;
        return;
      }
      void pull().finally(() => {
        if (!cancelled) arm();
      });
    };
    document.addEventListener("visibilitychange", onVis);
    if (document.visibilityState !== "hidden") {
      void pull();
      arm();
    }
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [botId, awaiting]);

  useEffect(() => {
    if (!stick.current) return;
    const node = scroller.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [messages]);

  async function send(event: { preventDefault(): void }) {
    event.preventDefault();
    const text = draft;
    if (!text.trim() || sending || inflight.current) return;
    inflight.current = true;
    setSending(true);
    setError("");
    try {
      const response = await fetch("/api/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: "chat", botId, text }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok || !body.ok) {
        setError(body.error || "The message was not sent.");
        return;
      }
      setDraft("");
      stick.current = true;
      const response2 = await fetch(`/api/chat?botId=${encodeURIComponent(botId)}`, { cache: "no-store" });
      if (response2.ok) {
        const next = await response2.json();
        setMessages(Array.isArray(next.messages) ? next.messages : []);
      }
    } catch {
      setError("Could not reach the server. Nothing was sent.");
    } finally {
      inflight.current = false;
      setSending(false);
    }
  }
  sendRef.current = send;

  useEffect(() => {
    const node = inputRef.current;
    if (!node) return;
    // React's onBeforeInput does not observe insertLineBreak. Android's on-screen
    // Enter often arrives as a native beforeinput instead of a plain Enter keydown.
    const onBefore = (event: InputEvent) => {
      const action = chatLineBreakAction({
        inputType: event.inputType,
        shiftEnter: shiftEnter.current,
        composing: composing.current,
        trailing: trailing.current,
      });
      if (action === "ignore") return;
      shiftEnter.current = false;
      if (action === "allow") return;
      if (action === "swallow") {
        event.preventDefault();
        return;
      }
      void sendRef.current(event);
    };
    node.addEventListener("beforeinput", onBefore);
    return () => node.removeEventListener("beforeinput", onBefore);
  }, []);

  function onCompositionStart() {
    composing.current = true;
    trailing.current = false;
    composeToken.current += 1;
  }

  function onCompositionEnd() {
    composing.current = false;
    trailing.current = true;
    const token = composeToken.current;
    window.setTimeout(() => {
      if (composeToken.current === token) trailing.current = false;
    }, 0);
  }

  function onDraftKeyDown(event: React.KeyboardEvent<HTMLTextAreaElement>) {
    const action = chatEnterAction({
      key: event.key,
      shiftKey: event.shiftKey,
      isComposing: event.nativeEvent.isComposing,
      keyCode: composerKeyCode(event),
      composing: composing.current,
      trailing: trailing.current,
    });
    if (action === "break") {
      shiftEnter.current = true;
      return;
    }
    if (event.key === "Enter") shiftEnter.current = false;
    if (action === "swallow") {
      event.preventDefault();
      return;
    }
    if (action === "send") void send(event);
  }

  return (
    <div style={{ display: "grid", gap: 8, minHeight: phone ? 280 : 360 }}>
      <p style={{ margin: 0, color: PALETTE.text3, fontSize: 12, lineHeight: 1.4 }}>
        This thread is between you and {botName}. Private details belong here, not on the canyon cards. After you send, the board checks for a reply about every 10 seconds. Otherwise it checks about every 40 seconds. A hidden tab does not check.
      </p>
      <ContextSyncButtons botId={botId} botName={botName} />
      <div
        ref={scroller}
        onScroll={(event) => {
          const node = event.currentTarget;
          stick.current = node.scrollHeight - node.scrollTop - node.clientHeight < 40;
        }}
        style={{ display: "flex", flexDirection: "column", gap: 8, maxHeight: phone ? 320 : 420, overflow: "auto", paddingRight: 2 }}
      >
        {messages.length === 0 && <p style={{ margin: 0, color: PALETTE.text2 }}>No messages yet.</p>}
        {messages.map((message) => {
          const mine = message.role === "user";
          return (
            <div key={message.id} style={{ alignSelf: mine ? "flex-end" : "flex-start", maxWidth: "92%" }}>
              <div style={{ fontSize: 11, color: PALETTE.text3, marginBottom: 2, textAlign: mine ? "right" : "left" }}>
                {mine ? "You" : botName} · {formatWhen(message.at)}
              </div>
              <div style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere", lineHeight: 1.4, background: mine ? "#3a1a2c" : PALETTE.card, borderRadius: 14, padding: "8px 10px" }}>
                {message.text}
                {message.videoId && (
                  <video
                    controls
                    playsInline
                    preload="metadata"
                    aria-label={`Video attached to ${mine ? "your" : `${botName}'s`} message`}
                    src={`/api/video/${encodeURIComponent(message.videoId)}`}
                    style={{ display: "block", width: "min(100%, 420px)", maxHeight: 320, marginTop: message.text ? 8 : 0, borderRadius: 10, background: "#000" }}
                  />
                )}
              </div>
            </div>
          );
        })}
      </div>
      <form onSubmit={send} style={{ display: "flex", gap: 8, alignItems: "flex-end" }}>
        <textarea
          ref={inputRef}
          data-testid="chat-input"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={onDraftKeyDown}
          onCompositionStart={onCompositionStart}
          onCompositionEnd={onCompositionEnd}
          placeholder={`Message ${botName}`}
          enterKeyHint="send"
          rows={2}
          maxLength={4000}
          style={{ flex: 1, font: "inherit", fontSize: 16, lineHeight: 1.35, padding: "8px 10px", borderRadius: 12, border: `1px solid ${PALETTE.selected}`, background: "#141414", color: "#fff", resize: "vertical" }}
        />
        <button disabled={sending || !draft.trim()} style={{ font: "inherit", fontWeight: 700, fontSize: 14, minHeight: 44, padding: "0 14px", borderRadius: 999, border: 0, background: "#fff", color: "#14110e", cursor: "pointer" }}>
          {sending ? "…" : "Send"}
        </button>
      </form>
      {error && <p style={{ margin: 0, color: PALETTE.danger, fontSize: 13 }}>{error}</p>}
    </div>
  );
}
