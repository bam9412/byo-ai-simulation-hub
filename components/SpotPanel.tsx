"use client";

import { useState } from "react";
import ChatThread from "./ChatThread";
import TalkPanel from "./TalkPanel";
import { formatLeft, formatWhen } from "../lib/format";
import { PALETTE, STATUS_COLOR } from "../lib/theme";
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
    <div style={{ width: 58, height: 58, borderRadius: "50%", background: `conic-gradient(${color} ${pct * 360}deg, #2c2c2e 0)`, display: "grid", placeItems: "center", flex: "0 0 auto" }}>
      <div style={{ width: 42, height: 42, borderRadius: "50%", background: "#1e1e1e", display: "grid", placeItems: "center", fontSize: 11, fontWeight: 700 }}>
        {current ?? "—"}/{target}
      </div>
    </div>
  );
}

function btn(bg: string, color = "#fff"): React.CSSProperties {
  return {
    font: "inherit",
    fontSize: 13,
    fontWeight: 700,
    padding: "8px 10px",
    borderRadius: 999,
    border: "1px solid transparent",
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
  const [askFor, setAskFor] = useState<string | null>(null);
  const [ask, setAsk] = useState("");
  const [note, setNote] = useState("");
  const sample = bot.sample || !bot.stored;
  const locked = !!props.refresh && props.refresh.until > props.now && (props.refresh.phase === "waiting" || props.refresh.phase === "limited" || props.refresh.phase === "sending" || props.refresh.phase === "done");
  const left = props.refresh ? Math.max(0, props.refresh.until - props.now) : 0;
  let refreshLabel = `Refresh ${bot.name} only`;
  if (props.refresh?.phase === "sending") refreshLabel = "Sending the request…";
  else if (props.refresh?.phase === "waiting" || props.refresh?.phase === "limited" || (props.refresh?.phase === "done" && left > 0)) {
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
      style={{
        position: "absolute",
        zIndex: 20,
        right: 0,
        bottom: 0,
        top: props.phone ? "auto" : 0,
        left: props.phone ? 0 : "auto",
        width: props.phone ? "auto" : "min(420px, 34vw)",
        height: props.phone ? "62%" : "auto",
        background: PALETTE.panel,
        color: PALETTE.text,
        borderLeft: props.phone ? "none" : `1px solid ${PALETTE.divider}`,
        borderTop: props.phone ? `1px solid ${PALETTE.divider}` : "none",
        borderTopLeftRadius: props.phone ? 18 : 0,
        borderTopRightRadius: props.phone ? 18 : 0,
        boxShadow: "0 12px 40px rgba(0,0,0,0.35)",
        display: "flex",
        flexDirection: "column",
        backdropFilter: "blur(16px)",
        paddingBottom: "env(safe-area-inset-bottom)",
      }}
    >
      <header style={{ padding: "14px 14px 8px", display: "flex", gap: 10, alignItems: "flex-start" }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
            <span style={{ width: 8, height: 8, borderRadius: 99, background: STATUS_COLOR[bot.status] || STATUS_COLOR.active }} />
            <strong style={{ fontSize: 20 }}>{bot.name}</strong>
            {sample && <span style={{ fontSize: 11, fontWeight: 800, letterSpacing: "0.08em", color: "#1a1208", background: "#f5a623", borderRadius: 999, padding: "2px 7px" }}>SAMPLE</span>}
          </div>
          <div style={{ color: PALETTE.text2, fontSize: 13, marginTop: 2 }}>
            {bot.role} · {bot.base === "red" ? "Red team" : "Blue team"} · {bot.status}
          </div>
        </div>
        <button onClick={props.onClose} aria-label="Close spot" style={{ ...btn(PALETTE.control), width: 36, height: 36, padding: 0 }}>✕</button>
      </header>
      <div style={{ padding: "0 14px 10px" }}>
        <button data-testid="panel-refresh" disabled={locked} onClick={props.onRefresh} style={{ ...btn(locked ? PALETTE.control : "#fff", locked ? "#fff" : "#14110e"), width: "100%", minHeight: 44 }}>
          ⟳ {refreshLabel}
        </button>
        {props.refresh?.phase === "error" && <p style={{ color: PALETTE.danger, fontSize: 13, margin: "8px 0 0" }}>{props.refresh.error}</p>}
        <p style={{ color: PALETTE.text3, fontSize: 12, margin: "8px 0 0", lineHeight: 1.4 }}>
          This asks the webhook for {bot.name} only. It does not change the spot by itself. Revision {bot.revision || "—"} · {formatWhen(bot.updatedAt)}
          {bot.stored ? "" : " · not stored yet"}
        </p>
      </div>
      <div style={{ display: "flex", gap: 6, padding: "0 14px 8px", overflowX: "auto" }}>
        {TABS.filter((tab) => tab.id !== "talk" || props.talkEnabled !== false).map((tab) => (
          <button key={tab.id} onClick={() => props.onTab(tab.id)} style={{ ...btn(props.tab === tab.id ? "#fff" : PALETTE.control, props.tab === tab.id ? "#14110e" : "#fff"), whiteSpace: "nowrap" }}>
            {tab.label}
            {tab.id === "approvals" && bot.pending.length ? ` ${bot.pending.length}` : ""}
          </button>
        ))}
      </div>
      <div style={{ overflow: "auto", padding: "4px 14px 18px", display: "grid", gap: 10 }}>
        {props.tab === "now" && (
          <>
            <p style={{ margin: 0, lineHeight: 1.45 }}>{bot.work || "No current line yet."}</p>
            {bot.next && <p style={{ margin: 0, color: PALETTE.text2, lineHeight: 1.45 }}>Next: {bot.next}</p>}
            {bot.goal && (
              <div style={{ display: "flex", gap: 12, alignItems: "center", background: PALETTE.card, borderRadius: 14, padding: 12 }}>
                <Ring current={bot.goal.current} target={bot.goal.target} color={bot.base === "red" ? PALETTE.red : PALETTE.blue} />
                <div>
                  <strong>{bot.goal.label}</strong>
                  {bot.goal.due && <div style={{ color: PALETTE.text3, fontSize: 12 }}>Due {bot.goal.due}</div>}
                  <div style={{ color: PALETTE.text2, fontSize: 13 }}>{bot.usagePct}% of the week for this spot</div>
                </div>
              </div>
            )}
            {bot.lines.length > 0 && (
              <ul style={{ margin: 0, paddingLeft: 18, color: PALETTE.text2 }}>
                {bot.lines.map((line) => <li key={line}>{line}</li>)}
              </ul>
            )}
            <RoutineList bot={bot} queued={props.queued} onQueue={queue} />
            <NoteBox bot={bot} note={note} setNote={setNote} onQueue={queue} />
          </>
        )}
        {props.tab === "tasks" && <TaskList bot={bot} queued={props.queued} onQueue={queue} onClearTask={props.onClearTask} />}
        {props.tab === "approvals" && (
          <>
            <p style={{ margin: 0, color: PALETTE.text3, fontSize: 12, lineHeight: 1.4 }}>Approve, reject, and ask only add a line to the tray. Send hands that line to the webhook.</p>
            {bot.pending.length === 0 && <p style={{ color: PALETTE.text2 }}>Nothing is waiting on you here.</p>}
            {bot.pending.map((item) => {
              const sent = props.sent[item.id];
              const queued = props.queued[item.id];
              return (
                <article key={item.id} style={{ background: PALETTE.card, border: `1px solid ${PALETTE.accent}`, borderRadius: 14, padding: 12 }}>
                  <p style={{ margin: "0 0 6px", lineHeight: 1.4 }}>{item.what}</p>
                  <p style={{ margin: 0, color: PALETTE.text3, fontSize: 12 }}>Since {item.since}</p>
                  {sent && <p style={{ color: PALETTE.success, margin: "8px 0 0" }}>Sent to the bot. This spot changes when its refresh writes a new revision.</p>}
                  {!sent && queued && <p style={{ color: PALETTE.warning, margin: "8px 0 0" }}>Queued in the tray.</p>}
                  {!sent && !queued && (
                    <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 10 }}>
                      <button style={btn(PALETTE.success, "#06210f")} onClick={() => queue(`Approved — ${bot.name} [${bot.id}]: ${item.what} [${item.id}]`, item.id, `Approve · ${bot.name}`)}>Approve</button>
                      <button style={btn(PALETTE.danger)} onClick={() => queue(`Rejected — ${bot.name} [${bot.id}]: ${item.what} [${item.id}]`, item.id, `Reject · ${bot.name}`)}>Reject</button>
                      <button style={btn(PALETTE.control)} onClick={() => setAskFor(askFor === item.id ? null : item.id)}>Ask</button>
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
                      <input value={ask} onChange={(event) => setAsk(event.target.value)} placeholder="Question for this bot" style={{ flex: 1, font: "inherit", fontSize: 16, padding: "8px 10px", borderRadius: 10, border: `1px solid ${PALETTE.selected}`, background: "#141414", color: "#fff" }} />
                      <button style={btn("#fff", "#14110e")}>Queue</button>
                    </form>
                  )}
                </article>
              );
            })}
          </>
        )}
        {props.tab === "chat" && <ChatThread botId={bot.id} botName={bot.name} phone={props.phone} />}
        {props.tab === "talk" && props.talkEnabled !== false && <TalkPanel botId={bot.id} botName={bot.name} phone={props.phone} variant="classic" />}
        {props.tab === "activity" && (
          <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 8 }}>
            {bot.activity.length === 0 && <li style={{ color: PALETTE.text2 }}>No activity stored for this spot.</li>}
            {bot.activity.map((item, index) => (
              <li key={`${item.time}-${index}`} style={{ background: PALETTE.card, borderRadius: 12, padding: "10px 12px" }}>
                <div style={{ color: PALETTE.text3, fontSize: 12 }}>{item.time}</div>
                <div style={{ lineHeight: 1.4 }}>{item.text}</div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </aside>
  );
}

function TaskList(props: { bot: BotView; queued: Record<string, boolean>; onQueue: (line: string, key: string, label: string) => void; onClearTask: (botId: string, index?: number, all?: boolean) => void }) {
  const groups: Array<{ state: TaskItem["state"]; label: string; color: string }> = [
    { state: "doing", label: "In progress", color: PALETTE.accentText },
    { state: "todo", label: "To do", color: PALETTE.warning },
    { state: "done", label: "Done", color: PALETTE.success },
  ];
  return (
    <>
      <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: 8 }}><button type="button" style={btn(PALETTE.control)} onClick={() => props.onClearTask(props.bot.id, undefined, true)}>Clear all tasks</button></div>
      {groups.map((group) => {
        const tasks = props.bot.tasks.filter((task) => task.state === group.state);
        if (!tasks.length) return null;
        return (
          <section key={group.state}>
            <h3 style={{ margin: "0 0 6px", fontSize: 13, color: group.color }}>{group.label}</h3>
            <div style={{ display: "grid", gap: 6 }}>
              {tasks.map((task) => {
                const taskIndex = props.bot.tasks.indexOf(task);
                const key = `${props.bot.id}:${task.text}`;
                return (
                  <div key={key} style={{ background: PALETTE.card, borderRadius: 12, padding: "8px 10px", display: "flex", gap: 8, alignItems: "center" }}>
                    <div style={{ flex: 1 }}>
                      <div style={{ textDecoration: task.state === "done" ? "line-through" : "none", color: task.state === "done" ? PALETTE.text3 : PALETTE.text }}>{task.text}</div>
                      {task.owner && <div style={{ color: PALETTE.text3, fontSize: 12 }}>{task.owner}</div>}
                    </div>
                    {task.state !== "done" && (
                      <button
                        disabled={!!props.queued[key]}
                        style={btn(PALETTE.control)}
                        onClick={() => props.onQueue(`What's the status? — ${props.bot.name} [${props.bot.id}]: ${task.text}`, key, `Status · ${props.bot.name}`)}
                      >
                        {props.queued[key] ? "Queued" : "Status?"}
                      </button>
                    )}
                    <button type="button" style={btn(PALETTE.control)} onClick={() => props.onClearTask(props.bot.id, taskIndex)}>Clear</button>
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

function RoutineList(props: { bot: BotView; queued: Record<string, boolean>; onQueue: (line: string, key: string, label: string) => void }) {
  if (!props.bot.routines.length) return <p style={{ margin: 0, color: PALETTE.text3, fontSize: 13 }}>No routines stored for this spot.</p>;
  return (
    <div style={{ display: "grid", gap: 8 }}>
      {props.bot.routines.map((routine) => (
        <RoutineCard key={routine.id} bot={props.bot} routine={routine} queued={props.queued} onQueue={props.onQueue} />
      ))}
      <p style={{ margin: 0, color: PALETTE.text3, fontSize: 12, lineHeight: 1.4 }}>Pause, run, and cancel only queue a request. Anything that deletes waits for a yes in chat.</p>
    </div>
  );
}

function RoutineCard(props: { bot: BotView; routine: RoutineItem; queued: Record<string, boolean>; onQueue: (line: string, key: string, label: string) => void }) {
  const { bot, routine } = props;
  const actions: Array<{ label: string; verb: string }> = [
    { label: routine.state === "paused" ? "Resume" : "Pause", verb: routine.state === "paused" ? "Resume task" : "Pause task" },
    { label: "Run now", verb: "Run now" },
    { label: "Cancel", verb: "Cancel task" },
  ];
  return (
    <article style={{ background: PALETTE.card, borderRadius: 12, padding: 10 }}>
      <strong>{routine.name}</strong>
      <div style={{ color: PALETTE.text2, fontSize: 13 }}>{routine.schedule} · {routine.state}{routine.lastResult === "fail" ? " · last run failed" : routine.lastResult === "ok" ? " · last run ok" : ""}</div>
      {routine.note && <div style={{ color: PALETTE.text3, fontSize: 12, marginTop: 4 }}>{routine.note}</div>}
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 8 }}>
        {actions.map((action) => {
          const key = `${routine.id}:${action.verb}`;
          return (
            <button
              key={action.verb}
              disabled={!!props.queued[key]}
              style={btn(action.verb === "Cancel task" ? "#3a1a1d" : PALETTE.control, action.verb === "Cancel task" ? "#ffb4bc" : "#fff")}
              onClick={() => props.onQueue(`${action.verb} — ${bot.name} [${bot.id}]: ${routine.name} [${routine.id}]`, key, `${action.label} · ${bot.name}`)}
            >
              {props.queued[key] ? "Queued" : action.label}
            </button>
          );
        })}
      </div>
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
      <input value={props.note} onChange={(event) => props.setNote(event.target.value)} placeholder={`Note to ${props.bot.name}`} style={{ flex: 1, font: "inherit", fontSize: 16, padding: "8px 10px", borderRadius: 10, border: `1px solid ${PALETTE.selected}`, background: "#141414", color: "#fff" }} />
      <button style={btn("#fff", "#14110e")}>Queue</button>
    </form>
  );
}
