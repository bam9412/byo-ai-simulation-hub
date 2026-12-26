import {
  clientIp,
  createRateLimiter,
  fallbackIssueUrl,
  issueBody,
  issueTitle,
  parseBugReport,
  safeRepo,
  type BugReportInput,
} from "../../../lib/bugReport";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const headers = { "Cache-Control": "no-store" };
const limiter = createRateLimiter();

// Test hook: clears the in-memory per-IP rate limit.
export function __resetBugReportRateLimit() {
  limiter.reset();
}

async function createGithubIssue(repo: string, token: string, r: BugReportInput) {
  const url = `https://api.github.com/repos/${repo}/issues`;
  const base = { title: issueTitle(r), body: issueBody(r) };
  const post = (payload: Record<string, unknown>) =>
    fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/vnd.github+json",
        "Content-Type": "application/json",
        "User-Agent": "byo-ai-simulation-hub-bug-report",
        "X-GitHub-Api-Version": "2022-11-28",
      },
      body: JSON.stringify(payload),
    });
  let res = await post({ ...base, labels: ["user-report"] });
  // 422 can mean the label doesn't exist on the repo yet: retry without labels.
  if (res.status === 422) res = await post(base);
  if (!res.ok) return null;
  const data = (await res.json().catch(() => null)) as { number?: number; html_url?: string } | null;
  if (!data || typeof data.number !== "number") return null;
  return { issueNumber: data.number, issueUrl: data.html_url || `https://github.com/${repo}/issues/${data.number}` };
}

// Public in-app bug reports. body: { title, category, description, contact?, website? (honeypot), diagnostics? }
export async function POST(req: Request) {
  let body: unknown = null;
  try {
    body = await req.json();
  } catch {
    body = null;
  }
  const parsed = parseBugReport(body);
  if (!parsed.ok) return Response.json({ ok: false, error: parsed.error }, { status: 400, headers });
  if (parsed.honeypot) return Response.json({ ok: true, mode: "accepted" }, { headers });

  if (!limiter.check(clientIp(req.headers))) {
    return Response.json(
      { ok: false, error: "Too many reports from this connection. Please try again in a few minutes." },
      { status: 429, headers },
    );
  }

  const repo = safeRepo(process.env.BUG_REPORT_GITHUB_REPO);
  const token = (process.env.BUG_REPORT_GITHUB_TOKEN || "").trim();
  const r = parsed.value!;

  if (token) {
    try {
      const created = await createGithubIssue(repo, token, r);
      if (created) return Response.json({ ok: true, mode: "github", ...created }, { headers });
    } catch {
      // fall through to the pre-filled GitHub link
    }
  }
  return Response.json({ ok: true, mode: "fallback", issueUrl: fallbackIssueUrl(repo, r) }, { headers });
}
