"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import BotAvatar from "./BotAvatar";
import ContextSyncButtons from "./ContextSyncButtons";
import type { ChatMessage } from "../lib/chat";
import { chatEnterAction, chatLineBreakAction, composerKeyCode } from "../lib/chat-input";
import { formatWhen } from "../lib/format";
import { awaitingChatReply, chatPollMs } from "../lib/poll";
import { rosterById } from "../lib/roster";
import { PALETTE } from "../lib/themeCanyon";
import { TZ } from "../lib/tz";

function dayKey(iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return "";
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(ms));
}

function dayLabel(iso: string): string {
  const key = dayKey(iso);
  if (!key) return "";
  const nowKey = dayKey(new Date().toISOString());
  const yestKey = dayKey(new Date(Date.now() - 86_400_000).toISOString());
  if (key === nowKey) return "Today";
  if (key === yestKey) return "Yesterday";
  const ms = Date.parse(iso);
  return new Intl.DateTimeFormat("en-US", {
    timeZone: TZ,
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(new Date(ms));
}

export default function ChatThread({
  botId,
  botName,
  phone,
  readOnly = false,
}: {
  botId: string;
  botName: string;
  phone: boolean;
  readOnly?: boolean;
}) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loading, setLoading] = useState(true);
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

  const spot = rosterById(botId);
  const awaiting = awaitingChatReply(messages);

  const pull = useCallback(async () => {
    try {
      const response = await fetch(`/api/chat?botId=${encodeURIComponent(botId)}`, { cache: "no-store" });
      if (!response.ok) throw new Error(String(response.status));
      const body = await response.json();
      setMessages(Array.isArray(body.messages) ? body.messages : []);
      setError("");
    } catch {
      setError("Couldn't reload this chat. The last thread is still showing.");
    } finally {
      setLoading(false);
    }
  }, [botId]);

  useEffect(() => {
    setLoading(true);
    setMessages([]);
    setError("");
    stick.current = true;
  }, [botId]);

  useEffect(() => {
    let timer = 0;
    let cancelled = false;
    const runPull = async () => {
      if (cancelled || document.visibilityState === "hidden") return;
      await pull();
    };
    const arm = () => {
      window.clearTimeout(timer);
      timer = 0;
      if (cancelled || document.visibilityState === "hidden") return;
      timer = window.setTimeout(() => {
        void runPull().finally(() => {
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
      void runPull().finally(() => {
        if (!cancelled) arm();
      });
    };
    document.addEventListener("visibilitychange", onVis);
    if (document.visibilityState !== "hidden") {
      void runPull();
      arm();
    }
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [botId, awaiting, pull]);

  useEffect(() => {
    if (!stick.current) return;
    const node = scroller.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [messages, loading]);

  async function send(event: { preventDefault(): void }) {
    event.preventDefault();
    if (readOnly) return;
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
      await pull();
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

  const byId = new Map(messages.map((m) => [m.id, m]));

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "var(--space-2)", height: "100%", minHeight: phone ? 240 : 340 }}>
      <p style={{ margin: 0, color: PALETTE.text3, fontSize: "var(--text-xs)", lineHeight: 1.4, flex: "0 0 auto" }}>
        Private thread with {botName}.{" "}
        {spot?.inbox === "poll"
          ? "Messages stay queued until Sol polls in."
          : "Checks every ~10s while awaiting a reply, ~40s otherwise."}
      </p>
      <ContextSyncButtons botId={botId} botName={botName} disabled={readOnly} />

      <div
        ref={scroller}
        onScroll={(event) => {
          const node = event.currentTarget;
          stick.current = node.scrollHeight - node.scrollTop - node.clientHeight < 40;
        }}
        style={{
          flex: 1,
          minHeight: 0,
          display: "flex",
          flexDirection: "column",
          gap: "var(--space-2)",
          overflowY: "auto",
          paddingRight: 4,
        }}
      >
        {loading && (
          <div style={{ display: "grid", gap: "var(--space-2)", paddingTop: 4 }} aria-label="Loading chat messages">
            <div className="outpost-skeleton" style={{ height: 48, width: "74%" }} />
            <div className="outpost-skeleton" style={{ height: 42, width: "62%", justifySelf: "end" }} />
            <div className="outpost-skeleton" style={{ height: 56, width: "80%" }} />
          </div>
        )}

        {!loading && messages.length === 0 && (
          <div
            style={{
              background: PALETTE.card,
              borderRadius: "var(--radius-md)",
              padding: "var(--space-4)",
              color: PALETTE.text2,
              fontSize: "var(--text-sm)",
              textAlign: "center",
              border: `1px dashed ${PALETTE.divider}`,
            }}
          >
            No messages yet. Send a line below to start the thread with {botName}.
          </div>
        )}

        {!loading &&
          messages.map((message, index) => {
            const mine = message.role === "user";
            const prev = index > 0 ? messages[index - 1] : null;
            const prevDay = prev ? dayKey(prev.at) : "";
            const curDay = dayKey(message.at);
            const showDay = curDay && curDay !== prevDay;
            const grouped = !showDay && prev?.role === message.role;
            const repliedMsg = message.inReplyTo ? byId.get(message.inReplyTo) : undefined;
            const isLast = index === messages.length - 1;

            return (
              <div key={message.id} style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                {showDay && (
                  <div
                    style={{
                      alignSelf: "center",
                      fontSize: "var(--text-xs)",
                      color: PALETTE.text3,
                      background: PALETTE.card,
                      borderRadius: "var(--radius-pill)",
                      padding: "2px 10px",
                      margin: "6px 0 2px",
                    }}
                  >
                    {dayLabel(message.at)}
                  </div>
                )}

                <div
                  style={{
                    display: "flex",
                    gap: "var(--space-2)",
                    alignItems: "flex-end",
                    alignSelf: mine ? "flex-end" : "flex-start",
                    maxWidth: "92%",
                  }}
                >
                  {!mine && spot && (
                    <div style={{ width: 28, height: 28, flex: "0 0 28px" }}>
                      {!grouped && <BotAvatar spot={spot} size={28} />}
                    </div>
                  )}

                  <div style={{ minWidth: 0 }}>
                    {!grouped && (
                      <div
                        className="tabular"
                        style={{
                          fontSize: "var(--text-xs)",
                          color: PALETTE.text3,
                          marginBottom: 2,
                          textAlign: mine ? "right" : "left",
                        }}
                      >
                        {mine ? "You" : botName} · {formatWhen(message.at)}
                      </div>
                    )}
                    <div
                      style={{
                        whiteSpace: "pre-wrap",
                        overflowWrap: "anywhere",
                        lineHeight: 1.42,
                        fontSize: "var(--text-sm)",
                        background: mine ? PALETTE.bubbleUser : PALETTE.bubbleBot,
                        border: `1px solid ${PALETTE.divider}`,
                        borderRadius: "var(--radius-lg)",
                        borderBottomRightRadius: mine ? 4 : "var(--radius-lg)",
                        borderBottomLeftRadius: mine ? "var(--radius-lg)" : 4,
                        padding: "8px 12px",
                      }}
                    >
                      {repliedMsg && (
                        <div
                          className="truncate"
                          style={{
                            fontSize: "var(--text-xs)",
                            color: PALETTE.text3,
                            borderLeft: `2px solid ${PALETTE.selected}`,
                            paddingLeft: 6,
                            marginBottom: 4,
                            maxWidth: 240,
                          }}
                        >
                          ↩ {repliedMsg.text}
                        </div>
                      )}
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
                    {mine && isLast && awaiting && (
                      <div className="tabular" style={{ fontSize: "var(--text-xs)", color: PALETTE.text3, textAlign: "right", marginTop: 2 }}>
                        {spot?.inbox === "poll" ? "Queued · awaiting Sol" : "Sent · awaiting reply"}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
      </div>

      {error && (
        <div
          role="alert"
          style={{
            background: "var(--bg-banner-err)",
            color: "var(--ink-banner-err)",
            borderRadius: "var(--radius-md)",
            padding: "8px 10px",
            fontSize: "var(--text-xs)",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: "var(--space-2)",
            flex: "0 0 auto",
          }}
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={() => void pull()}
            style={{
              font: "inherit",
              fontWeight: 700,
              minHeight: 34,
              padding: "4px 10px",
              borderRadius: "var(--radius-pill)",
              border: 0,
              background: PALETTE.control,
              color: PALETTE.text,
              cursor: "pointer",
              flex: "0 0 auto",
            }}
          >
            Retry
          </button>
        </div>
      )}

      {!readOnly && (
        <form onSubmit={send} style={{ display: "flex", gap: "var(--space-2)", alignItems: "flex-end", flex: "0 0 auto", paddingTop: 2 }}>
          <textarea
            ref={inputRef}
            data-testid="chat-input"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={onDraftKeyDown}
            onCompositionStart={onCompositionStart}
            onCompositionEnd={onCompositionEnd}
            placeholder={`Message ${botName}`}
            aria-label={`Message ${botName}`}
            enterKeyHint="send"
            rows={2}
            maxLength={4000}
            style={{
              flex: 1,
              font: "inherit",
              fontSize: 16,
              lineHeight: 1.35,
              padding: "8px 10px",
              borderRadius: "var(--radius-md)",
              border: `1px solid ${PALETTE.selected}`,
              background: PALETTE.input,
              color: PALETTE.text,
              resize: "none",
            }}
          />
          <button
            type="submit"
            disabled={sending || !draft.trim()}
            style={{
              font: "inherit",
              fontWeight: 700,
              fontSize: "var(--text-sm)",
              minHeight: 44,
              minWidth: 64,
              padding: "0 14px",
              borderRadius: "var(--radius-pill)",
              border: 0,
              background: PALETTE.primaryBg,
              color: PALETTE.primaryInk,
              cursor: sending || !draft.trim() ? "not-allowed" : "pointer",
              opacity: sending || !draft.trim() ? 0.55 : 1,
            }}
          >
            {sending ? "…" : "Send"}
          </button>
        </form>
      )}
    </div>
  );
}
