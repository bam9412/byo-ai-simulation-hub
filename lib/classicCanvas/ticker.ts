// Live bot activity ticker lines for the 2D Classic board (TV-readable corner feed).
// Drafted by Sol (qwen2.5-coder:14b), then fixed: sort by activity time (not text),
// include the bot name, keep bots without activity after those with activity.

export type TickerBot = { name: string; status?: string; work?: string; activity?: { time: string; text: string }[] };

function clean(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

export function buildTickerLines(bots: TickerBot[], max = 6): string[] {
  const rows: { name: string; text: string; time: string }[] = [];
  for (const bot of bots) {
    let text = "";
    let time = "";
    if (bot.activity && bot.activity.length > 0) {
      const latest = bot.activity.reduce((a, b) => (b.time > a.time ? b : a));
      text = latest.text || "";
      time = latest.time || "";
    }
    if (!clean(text) && bot.work) text = bot.work;
    if (!clean(text) && bot.status) text = bot.status;
    text = clean(text);
    if (!text) continue;
    if (text.length > 64) text = text.slice(0, 61).trimEnd() + "...";
    rows.push({ name: bot.name, text, time });
  }
  rows.sort((a, b) => {
    if (!a.time && !b.time) return 0;
    if (!a.time) return 1;
    if (!b.time) return -1;
    return b.time.localeCompare(a.time);
  });
  return rows.slice(0, Math.max(0, max)).map((r) => r.name + ": " + r.text);
}
