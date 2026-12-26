// Shared validation + formatting for in-app bug reports (POST /api/bug-report).
// Pure helpers so the route and its unit tests share the same rules.

export const BUG_CATEGORIES = ["Bug / Glitch", "3D / Visual", "Mobile / Controls", "AI / Voice", "Suggestion"] as const;
export type BugCategory = (typeof BUG_CATEGORIES)[number];

export const TITLE_MAX = 120;
export const DESCRIPTION_MAX = 1500;
export const CONTACT_MAX = 60;
export const DEFAULT_REPO = "bam9412/byo-ai-simulation-hub";

export const RATE_LIMIT_MAX = 3;
export const RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000;

export type BugDiagnostics = {
  viewMode?: string;
  viewport?: string;
  browser?: string;
};

export type BugReportInput = {
  title: string;
  category: BugCategory;
  description: string;
  contact: string;
  diagnostics: BugDiagnostics | null;
};

export type ParseResult = {
  ok: boolean;
  honeypot: boolean;
  error?: string;
  value?: BugReportInput;
};

const str = (v: unknown) => (typeof v === "string" ? v : "");
// Strip control characters except newlines/tabs in the description.
const clean = (v: string) => v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "");

export function parseBugReport(body: unknown): ParseResult {
  if (!body || typeof body !== "object" || Array.isArray(body)) return { ok: false, honeypot: false, error: "Invalid request body." };
  const b = body as Record<string, unknown>;
  // Honeypot: real users never see or fill "website". Bots that do are silently dropped.
  if (str(b.website).trim() !== "") return { ok: true, honeypot: true };

  const title = clean(str(b.title)).replace(/\s+/g, " ").trim();
  const description = clean(str(b.description)).trim();
  const contact = clean(str(b.contact)).replace(/\s+/g, " ").trim();
  const rawCategory = str(b.category).trim();
  const category = (BUG_CATEGORIES as readonly string[]).includes(rawCategory) ? (rawCategory as BugCategory) : "Bug / Glitch";

  if (!title) return { ok: false, honeypot: false, error: "Please add a short summary." };
  if (title.length > TITLE_MAX) return { ok: false, honeypot: false, error: `Summary must be ${TITLE_MAX} characters or fewer.` };
  if (!description) return { ok: false, honeypot: false, error: "Please describe what happened." };
  if (description.length > DESCRIPTION_MAX) return { ok: false, honeypot: false, error: `Description must be ${DESCRIPTION_MAX} characters or fewer.` };
  if (contact.length > CONTACT_MAX) return { ok: false, honeypot: false, error: `Contact must be ${CONTACT_MAX} characters or fewer.` };

  let diagnostics: BugDiagnostics | null = null;
  if (b.diagnostics && typeof b.diagnostics === "object" && !Array.isArray(b.diagnostics)) {
    const d = b.diagnostics as Record<string, unknown>;
    diagnostics = {
      viewMode: clean(str(d.viewMode)).slice(0, 40).trim() || undefined,
      viewport: clean(str(d.viewport)).slice(0, 20).trim() || undefined,
      browser: clean(str(d.browser)).slice(0, 40).trim() || undefined,
    };
    if (!diagnostics.viewMode && !diagnostics.viewport && !diagnostics.browser) diagnostics = null;
  }
  return { ok: true, honeypot: false, value: { title, category, description, contact, diagnostics } };
}

export function issueTitle(r: BugReportInput): string {
  return `[In-App Bug Report] ${r.category}: ${r.title}`;
}

export function issueBody(r: BugReportInput): string {
  const lines = [
    "### What happened / steps to reproduce",
    "",
    r.description,
    "",
    "### Details",
    "",
    `- **Category:** ${r.category}`,
    `- **Reporter:** ${r.contact || "_(not provided)_"}`,
  ];
  if (r.diagnostics) {
    lines.push("", "### Diagnostics (non-personal)", "");
    if (r.diagnostics.viewMode) lines.push(`- **View mode:** ${r.diagnostics.viewMode}`);
    if (r.diagnostics.viewport) lines.push(`- **Viewport:** ${r.diagnostics.viewport}`);
    if (r.diagnostics.browser) lines.push(`- **Browser:** ${r.diagnostics.browser}`);
  }
  lines.push("", "_Submitted from the in-app Bug Report terminal._");
  return lines.join("\n");
}

export function fallbackIssueUrl(repo: string, r: BugReportInput): string {
  const q = new URLSearchParams({ title: issueTitle(r), body: issueBody(r), labels: "user-report" });
  return `https://github.com/${repo}/issues/new?${q.toString()}`;
}

export function safeRepo(raw: string | undefined): string {
  const v = (raw || "").trim();
  return /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(v) ? v : DEFAULT_REPO;
}

export function clientIp(headers: Headers): string {
  const fwd = headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0].trim() || "unknown";
  return headers.get("x-real-ip")?.trim() || "unknown";
}

/** Simple in-memory sliding-window limiter (per server instance). */
export function createRateLimiter(max = RATE_LIMIT_MAX, windowMs = RATE_LIMIT_WINDOW_MS) {
  const hits = new Map<string, number[]>();
  return {
    check(ip: string, now = Date.now()): boolean {
      const recent = (hits.get(ip) || []).filter((t) => now - t < windowMs);
      if (recent.length >= max) {
        hits.set(ip, recent);
        return false;
      }
      recent.push(now);
      hits.set(ip, recent);
      if (hits.size > 5000) {
        for (const [k, v] of hits) if (!v.some((t) => now - t < windowMs)) hits.delete(k);
      }
      return true;
    },
    reset() {
      hits.clear();
    },
  };
}
