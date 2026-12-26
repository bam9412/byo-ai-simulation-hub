"use client";

import { useState } from "react";
import BotAvatar from "./BotAvatar";
import TalkPanel from "./TalkPanel";
import ChatThread from "./ChatThreadCanyon";
import { formatLeft, formatWhen } from "../lib/format";
import { rosterById } from "../lib/roster";
import { PALETTE, STATUS_COLOR } from "../lib/themeCanyon";
import type { BotView, RoutineItem, TaskItem } from "../lib/types";

export type PanelTab = "now" | "tasks" | "approvals" | "activity" | "chat" | "talk";
export type RefreshUi = {
  phase: "idle" | "sending" | "waiting" | "limited" | "done" | "error";
  sig: string;
  until: number;
  error?: string;
};

const TABS: Array<{ id: PanelTab; label: string }> = [
  { id: "chat", label: "Chat" },
  { id: "talk", label: "Talk" },
  { id: "now", label: "Now" },
  { id: "tasks", label: "Tasks" },
  { id: "approvals", label: "Approvals" },
  { id: "activity", label: "Activity" },
];

function Ring({ current, target, color }: { current: number | null; target: number; color: string }) {
  const pct = target > 0 && current != null ? Math.max(0, Math.min(1, current / target)) : 0;
  return (
    <div
      className="tabular"
      style={{
        width: 58,
        height: 58,
        borderRadius: "50%",
        background: `conic-gradient(${color} ${pct * 360}deg, var(--bg-control) 0)`,
        display: "grid",
        placeItems: "center",
        flex: "0 0 auto",
      }}
    >
      <div
        style={{
          width: 42,
          height: 42,
          borderRadius: "50%",
          background: PALETTE.card,
          display: "grid",
          placeItems: "center",
          fontSize: "var(--text-xs)",
          fontWeight: 700,
        }}
      >
        {current ?? "—"}/{target}
      </div>
    </div>
  );
}

function btn(bg: string, color: string = PALETTE.text): React.CSSProperties {
  return {
    font: "inherit",
    fontSize: "var(--text-sm)",
    fontWeight: 700,
    minHeight: 40,
    padding: "8px 12px",
    borderRadius: "var(--radius-pill)",
    border: `1px solid ${PALETTE.divider}`,
    background: bg,
    color,
    cursor: "pointer",
  };
}

export default function SpotPanel(props: {
  bot: BotView;
  phone: boolean;
  tab: PanelTab;
  now: number;
  speaking?: boolean;
  readOnly?: boolean;
  refresh?: RefreshUi;
  sent: Record<string, boolean>;
  queued: Record<string, boolean>;
  onTab: (tab: PanelTab) => void;
  onClose: () => void;
  onRefresh: () => void;
  onQueue: (line: string, key: string, label: string) => void;
  onClearTask: (botId: string, index?: number, all?: boolean) => void;
  /** Talk tab (Free Sol banter vs Real Bot chat). Hidden on the PS5 canvas fallback. */
  talkEnabled?: boolean;
}) {
  const { bot } = props;
  const spot = rosterById(bot.id);
  const [askFor, setAskFor] = useState<string | null>(null);
  const [ask, setAsk] = useState("");
  const [note, setNote] = useState("");
  const sample = bot.sample || !bot.stored;
  const locked =
    props.readOnly ||
    (!!props.refresh &&
      props.refresh.until > props.now &&
      (props.refresh.phase === "waiting" ||
        props.refresh.phase === "limited" ||
        props.refresh.phase === "sending" ||
        props.refresh.phase === "done"));
  const left = props.refresh ? Math.max(0, props.refresh.until - props.now) : 0;
  let refreshLabel = `Refresh ${bot.name} only`;
  if (props.readOnly) refreshLabel = "Backup mode (read-only)";
  else if (props.refresh?.phase === "sending") refreshLabel = "Sending the request…";
  else if (
    props.refresh?.phase === "waiting" ||
    props.refresh?.phase === "limited" ||
    (props.refresh?.phase === "done" && left > 0)
  ) {
    refreshLabel = `${props.refresh.phase === "done" ? "New revision loaded" : "Requested"} · again in ${formatLeft(left)}`;
  } else if (props.refresh?.phase === "error") refreshLabel = "Try the refresh again";

  const queue = (line: string, key: string, label: string) => {
    props.onQueue(line, key, label);
    setAskFor(null);
    setAsk("");
  };

  return (
    <aside
      data-testid="spot-panel"
      role="dialog"
      aria-label={`${bot.name} spot details`}
      className={props.phone ? "outpost-sheet-enter" : "outpost-panel-enter"}
      style={{
        position: "absolute",
        zIndex: 20,
        right: 0,
        bottom: 0,
        top: props.phone ? "auto" : 0,
        left: props.phone ? 0 : "auto",
        width: props.phone ? "auto" : "min(430px, 36vw)",
        height: props.phone ? "72dvh" : "auto",
        background: PALETTE.panel,
        color: PALETTE.text,
        borderLeft: props.phone ? "none" : `1px solid ${PALETTE.divider}`,
        borderTop: props.phone ? `1px solid ${PALETTE.divider}` : "none",
        borderTopLeftRadius: props.phone ? "var(--radius-xl)" : 0,
        borderTopRightRadius: props.phone ? "var(--radius-xl)" : 0,
        boxShadow: "var(--shadow-panel)",
        display: "flex",
        flexDirection: "column",
        backdropFilter: "blur(16px)",
        paddingBottom: "env(safe-area-inset-bottom)",
      }}
    >
      {props.phone && (
        <div style={{ display: "grid", placeItems: "center", paddingTop: 8, flex: "0 0 auto" }}>
          <div style={{ width: 40, height: 4, borderRadius: 99, background: PALETTE.selected }} />
        </div>
      )}

      <header style={{ padding: "12px 14px 8px", display: "flex", gap: "var(--space-3)", alignItems: "center", flex: "0 0 auto" }}>
        {spot && <BotAvatar spot={spot} size={40} speaking={props.speaking} />}
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
            <span style={{ width: 8, height: 8, borderRadius: 99, background: STATUS_COLOR[bot.status] || STATUS_COLOR.active, flex: "0 0 auto" }} />
            <strong style={{ fontSize: "var(--text-lg)" }}>{bot.name}</strong>
            {sample && (
              <span style={{ fontSize: "var(--text-xs)", fontWeight: 800, letterSpacing: "0.06em", color: "var(--ink-banner-warn)", background: "var(--bg-banner-warn)", borderRadius: "var(--radius-pill)", padding: "2px 7px" }}>
                SAMPLE
              </span>
            )}
          </div>
          <div className="truncate" style={{ color: PALETTE.text2, fontSize: "var(--text-sm)", marginTop: 1 }}>
            {bot.role} · {bot.base === "red" ? "Red team" : "Blue team"} · {bot.status}
          </div>
        </div>
        <button
          type="button"
          onClick={props.onClose}
          aria-label="Close spot"
          style={{ ...btn(PALETTE.control), width: 44, height: 44, padding: 0, flex: "0 0 auto", display: "grid", placeItems: "center" }}
        >
          ✕
        </button>
      </header>

      <div style={{ padding: "0 14px 10px", flex: "0 0 auto" }}>
        <button
          type="button"
          data-testid="panel-refresh"
          disabled={locked}
          onClick={props.onRefresh}
          className="tabular"
          style={{
            ...btn(locked ? PALETTE.control : PALETTE.primaryBg, locked ? PALETTE.text : PALETTE.primaryInk),
            width: "100%",
            minHeight: 44,
            opacity: locked ? 0.72 : 1,
          }}
        >
          ⟳ {refreshLabel}
        </button>
        {props.refresh?.phase === "error" && (
          <p style={{ color: PALETTE.danger, fontSize: "var(--text-sm)", margin: "8px 0 0" }}>{props.refresh.error}</p>
        )}
        <p className="tabular" style={{ color: PALETTE.text3, fontSize: "var(--text-xs)", margin: "6px 0 0", lineHeight: 1.4 }}>
          {spot?.inbox === "poll"
            ? "Queues a refresh check for Sol."
            : `Asks the webhook for ${bot.name} only.`}{" "}
          Rev {bot.revision || "—"} · {formatWhen(bot.updatedAt)}
          {bot.stored ? "" : " · not stored yet"}
        </p>
      </div>

      <div role="tablist" aria-label="Spot sections" style={{ display: "flex", gap: 6, padding: "0 14px 8px", overflowX: "auto", flex: "0 0 auto" }}>
        {TABS.filter((tab) => tab.id !== "talk" || props.talkEnabled !== false).map((tab) => {
          const active = props.tab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => props.onTab(tab.id)}
              style={{
                ...btn(active ? PALETTE.primaryBg : PALETTE.control, active ? PALETTE.primaryInk : PALETTE.text),
                minHeight: 44,
                whiteSpace: "nowrap",
              }}
            >
              {tab.label}
              {tab.id === "approvals" && bot.pending.length ? ` ${bot.pending.length}` : ""}
            </button>
          );
        })}
      </div>

      <div
        style={{
          flex: 1,
          minHeight: 0,
          overflowY: props.tab === "chat" || props.tab === "talk" ? "hidden" : "auto",
          padding: "4px 14px 14px",
          display: "flex",
          flexDirection: "column",
          gap: "var(--space-3)",
        }}
      >
        {props.tab === "now" && (
          <>
            <p style={{ margin: 0, lineHeight: 1.45, fontSize: "var(--text-base)" }}>{bot.work || "No current line yet."}</p>
            {bot.next && <p style={{ margin: 0, color: PALETTE.text2, lineHeight: 1.45, fontSize: "var(--text-sm)" }}>Next: {bot.next}</p>}
            {bot.goal && (
              <div style={{ display: "flex", gap: 12, alignItems: "center", background: PALETTE.card, borderRadius: "var(--radius-lg)", padding: "var(--space-3)", border: `1px solid ${PALETTE.divider}` }}>
                <Ring current={bot.goal.current} target={bot.goal.target} color={bot.base === "red" ? PALETTE.red : PALETTE.blue} />
                <div style={{ minWidth: 0 }}>
                  <strong>{bot.goal.label}</strong>
                  {bot.goal.due && <div className="tabular" style={{ color: PALETTE.text3, fontSize: "var(--text-xs)" }}>Due {bot.goal.due}</div>}
                  <div className="tabular" style={{ color: PALETTE.text2, fontSize: "var(--text-sm)" }}>{bot.usagePct}% of the week for this spot</div>
                </div>
              </div>
            )}
            {bot.lines.length > 0 && (
              <ul style={{ margin: 0, paddingLeft: 18, color: PALETTE.text2, fontSize: "var(--text-sm)", display: "grid", gap: 4 }}>
                {bot.lines.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            )}
            <RoutineList bot={bot} queued={props.queued} onQueue={queue} readOnly={props.readOnly} />
            {!props.readOnly && <NoteBox bot={bot} note={note} setNote={setNote} onQueue={queue} />}
          </>
        )}

        {props.tab === "tasks" && <TaskList bot={bot} queued={props.queued} onQueue={queue} readOnly={props.readOnly} onClearTask={props.onClearTask} />}

        {props.tab === "approvals" && (
          <>
            <p style={{ margin: 0, color: PALETTE.text3, fontSize: "var(--text-xs)", lineHeight: 1.4 }}>
              Approve, reject, and ask only add a line to the tray. Send hands that line to the webhook.
            </p>
            {bot.pending.length === 0 && (
              <div style={{ background: PALETTE.card, borderRadius: "var(--radius-md)", padding: "var(--space-4)", color: PALETTE.text2, fontSize: "var(--text-sm)", textAlign: "center", border: `1px dashed ${PALETTE.divider}` }}>
                Nothing is waiting on you here.
              </div>
            )}
            {bot.pending.map((item) => {
              const sent = props.sent[item.id];
              const queued = props.queued[item.id];
              return (
                <article key={item.id} style={{ background: PALETTE.card, border: `1px solid ${PALETTE.accent}`, borderRadius: "var(--radius-lg)", padding: "var(--space-3)" }}>
                  <p style={{ margin: "0 0 6px", lineHeight: 1.4, fontSize: "var(--text-sm)" }}>{item.what}</p>
                  <p className="tabular" style={{ margin: 0, color: PALETTE.text3, fontSize: "var(--text-xs)" }}>Since {item.since}</p>
                  {sent && <p style={{ color: PALETTE.success, margin: "8px 0 0", fontSize: "var(--text-sm)" }}>Sent to the bot. This spot changes when its refresh writes a new revision.</p>}
                  {!sent && queued && <p style={{ color: PALETTE.warning, margin: "8px 0 0", fontSize: "var(--text-sm)" }}>Queued in the tray.</p>}
                  {!sent && !queued && !props.readOnly && (
                    <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 10 }}>
                      <button type="button" style={btn(PALETTE.success, "#06210f")} onClick={() => queue(`Approved — ${bot.name} [${bot.id}]: ${item.what} [${item.id}]`, item.id, `Approve · ${bot.name}`)}>Approve</button>
                      <button type="button" style={btn(PALETTE.danger, "#1b0609")} onClick={() => queue(`Rejected — ${bot.name} [${bot.id}]: ${item.what} [${item.id}]`, item.id, `Reject · ${bot.name}`)}>Reject</button>
                      <button type="button" style={btn(PALETTE.control)} onClick={() => setAskFor(askFor === item.id ? null : item.id)}>Ask</button>
                    </div>
                  )}
                  {askFor === item.id && (
                    <form
                      onSubmit={(event) => {
                        event.preventDefault();
                        if (!ask.trim()) return;
                        queue(`Question — ${bot.name} [${bot.id}]: ${item.what} [${item.id}] — ${ask.trim()}`, item.id, `Question · ${bot.name}`);
                      }}
                      style={{ display: "flex", gap: 6, marginTop: 8 }}
                    >
                      <input
                        value={ask}
                        onChange={(event) => setAsk(event.target.value)}
                        placeholder="Question for this bot"
                        style={{ flex: 1, font: "inherit", fontSize: 16, padding: "8px 10px", borderRadius: "var(--radius-sm)", border: `1px solid ${PALETTE.selected}`, background: PALETTE.input, color: PALETTE.text }}
                      />
                      <button type="submit" style={btn(PALETTE.primaryBg, PALETTE.primaryInk)}>Queue</button>
                    </form>
                  )}
                </article>
              );
            })}
          </>
        )}

        {props.tab === "chat" && <ChatThread botId={bot.id} botName={bot.name} phone={props.phone} readOnly={props.readOnly} />}
        {props.tab === "talk" && props.talkEnabled !== false && <TalkPanel botId={bot.id} botName={bot.name} phone={props.phone} readOnly={props.readOnly} variant="canyon" />}

        {props.tab === "activity" && (
          <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: "var(--space-2)" }}>
            {bot.activity.length === 0 && (
              <li style={{ background: PALETTE.card, borderRadius: "var(--radius-md)", padding: "var(--space-4)", color: PALETTE.text2, fontSize: "var(--text-sm)", textAlign: "center", border: `1px dashed ${PALETTE.divider}` }}>
                No activity stored for this spot yet.
              </li>
            )}
            {bot.activity.map((item, index) => (
              <li key={`${item.time}-${index}`} style={{ background: PALETTE.card, borderRadius: "var(--radius-md)", padding: "10px 12px", border: `1px solid ${PALETTE.divider}` }}>
                <div className="tabular" style={{ color: PALETTE.text3, fontSize: "var(--text-xs)" }}>{item.time}</div>
                <div style={{ lineHeight: 1.4, fontSize: "var(--text-sm)" }}>{item.text}</div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </aside>
  );
}

function TaskList(props: { bot: BotView; queued: Record<string, boolean>; onQueue: (line: string, key: string, label: string) => void; readOnly?: boolean; onClearTask: (botId: string, index?: number, all?: boolean) => void }) {
  const groups: Array<{ state: TaskItem["state"]; label: string; color: string }> = [
    { state: "doing", label: "In progress", color: PALETTE.accentText },
    { state: "todo", label: "To do", color: PALETTE.warning },
    { state: "done", label: "Done", color: PALETTE.success },
  ];
  if (props.bot.tasks.length === 0) {
    return (
      <div>
        {!props.readOnly && <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: 8 }}><button type="button" style={btn(PALETTE.control)} onClick={() => props.onClearTask(props.bot.id, undefined, true)}>Clear all tasks</button></div>}
        <div style={{ background: PALETTE.card, borderRadius: "var(--radius-md)", padding: "var(--space-4)", color: PALETTE.text2, fontSize: "var(--text-sm)", textAlign: "center", border: `1px dashed ${PALETTE.divider}` }}>No tasks stored for this spot yet.</div>
      </div>
    );
  }
  return (
    <>
      {!props.readOnly && <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: 8 }}><button type="button" style={btn(PALETTE.control)} onClick={() => props.onClearTask(props.bot.id, undefined, true)}>Clear all tasks</button></div>}
      {groups.map((group) => {
        const tasks = props.bot.tasks.filter((task) => task.state === group.state);
        if (!tasks.length) return null;
        return (
          <section key={group.state}>
            <h3 style={{ margin: "0 0 6px", fontSize: "var(--text-sm)", color: group.color }}>{group.label}</h3>
            <div style={{ display: "grid", gap: 6 }}>
              {tasks.map((task) => {
                const taskIndex = props.bot.tasks.indexOf(task);
                const key = `${props.bot.id}:${task.text}`;
                return (
                  <div key={key} style={{ background: PALETTE.card, borderRadius: "var(--radius-md)", padding: "8px 10px", display: "flex", gap: 8, alignItems: "center", border: `1px solid ${PALETTE.divider}` }}>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: "var(--text-sm)", textDecoration: task.state === "done" ? "line-through" : "none", color: task.state === "done" ? PALETTE.text3 : PALETTE.text }}>{task.text}</div>
                      {task.owner && <div style={{ color: PALETTE.text3, fontSize: "var(--text-xs)" }}>{task.owner}</div>}
                    </div>
                    {task.state !== "done" && !props.readOnly && (
                      <button
                        type="button"
                        disabled={!!props.queued[key]}
                        style={btn(PALETTE.control)}
                        onClick={() => props.onQueue(`What's the status? — ${props.bot.name} [${props.bot.id}]: ${task.text}`, key, `Status · ${props.bot.name}`)}
                      >
                        {props.queued[key] ? "Queued" : "Status?"}
                      </button>
                    )}
                    {!props.readOnly && <button type="button" style={btn(PALETTE.control)} onClick={() => props.onClearTask(props.bot.id, taskIndex)}>Clear</button>}
                  </div>
                );
              })}
            </div>
          </section>
        );
      })}
    </>
  );
}

function RoutineList(props: { bot: BotView; queued: Record<string, boolean>; onQueue: (line: string, key: string, label: string) => void; readOnly?: boolean }) {
  if (!props.bot.routines.length) return <p style={{ margin: 0, color: PALETTE.text3, fontSize: "var(--text-sm)" }}>No routines stored for this spot.</p>;
  return (
    <div style={{ display: "grid", gap: "var(--space-2)" }}>
      {props.bot.routines.map((routine) => (
        <RoutineCard key={routine.id} bot={props.bot} routine={routine} queued={props.queued} onQueue={props.onQueue} readOnly={props.readOnly} />
      ))}
      <p style={{ margin: 0, color: PALETTE.text3, fontSize: "var(--text-xs)", lineHeight: 1.4 }}>
        Pause, run, and cancel only queue a request. Anything that deletes waits for a yes in chat.
      </p>
    </div>
  );
}

function RoutineCard(props: { bot: BotView; routine: RoutineItem; queued: Record<string, boolean>; onQueue: (line: string, key: string, label: string) => void; readOnly?: boolean }) {
  const { bot, routine } = props;
  const actions: Array<{ label: string; verb: string }> = [
    { label: routine.state === "paused" ? "Resume" : "Pause", verb: routine.state === "paused" ? "Resume task" : "Pause task" },
    { label: "Run now", verb: "Run now" },
    { label: "Cancel", verb: "Cancel task" },
  ];
  return (
    <article style={{ background: PALETTE.card, borderRadius: "var(--radius-md)", padding: "10px 12px", border: `1px solid ${PALETTE.divider}` }}>
      <strong style={{ fontSize: "var(--text-sm)" }}>{routine.name}</strong>
      <div className="tabular" style={{ color: PALETTE.text2, fontSize: "var(--text-xs)" }}>
        {routine.schedule} · {routine.state}
        {routine.lastResult === "fail" ? " · last run failed" : routine.lastResult === "ok" ? " · last run ok" : ""}
      </div>
      {routine.note && <div style={{ color: PALETTE.text3, fontSize: "var(--text-xs)", marginTop: 4 }}>{routine.note}</div>}
      {!props.readOnly && (
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 8 }}>
          {actions.map((action) => {
            const key = `${routine.id}:${action.verb}`;
            return (
              <button
                key={action.verb}
                type="button"
                disabled={!!props.queued[key]}
                style={btn(action.verb === "Cancel task" ? "var(--bg-banner-err)" : PALETTE.control, action.verb === "Cancel task" ? "var(--ink-banner-err)" : PALETTE.text)}
                onClick={() => props.onQueue(`${action.verb} — ${bot.name} [${bot.id}]: ${routine.name} [${routine.id}]`, key, `${action.label} · ${bot.name}`)}
              >
                {props.queued[key] ? "Queued" : action.label}
              </button>
            );
          })}
        </div>
      )}
    </article>
  );
}

function NoteBox(props: { bot: BotView; note: string; setNote: (value: string) => void; onQueue: (line: string, key: string, label: string) => void }) {
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (!props.note.trim()) return;
        props.onQueue(`Note — ${props.bot.name} [${props.bot.id}]: ${props.note.trim()}`, `note-${props.bot.id}-${props.note.trim()}`, `Note · ${props.bot.name}`);
        props.setNote("");
      }}
      style={{ display: "flex", gap: 6 }}
    >
      <input
        value={props.note}
        onChange={(event) => props.setNote(event.target.value)}
        placeholder={`Note to ${props.bot.name}`}
        aria-label={`Note to ${props.bot.name}`}
        style={{
          flex: 1,
          font: "inherit",
          fontSize: 16,
          padding: "8px 10px",
          borderRadius: "var(--radius-sm)",
          border: `1px solid ${PALETTE.selected}`,
          background: PALETTE.input,
          color: PALETTE.text,
        }}
      />
      <button type="submit" style={btn(PALETTE.primaryBg, PALETTE.primaryInk)}>Queue</button>
    </form>
  );
}
