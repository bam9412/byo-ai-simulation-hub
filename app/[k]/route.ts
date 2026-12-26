import { COOKIE, checkAccess, cookieMaxAge, cookieSecure, makeToken, notFound404 } from "../../lib/auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// GET /<token> sets the session cookie and redirects to "/" (or "/setup" with ?next=setup).
export async function GET(req: Request, ctx: { params: Promise<{ k: string }> }) {
  const { k } = await ctx.params;
  if (!k || k.includes(".") || k.length > 200) return notFound404();
  if (!checkAccess(decodeURIComponent(k))) {
    await new Promise((resolve) => setTimeout(resolve, 300));
    return notFound404();
  }
  const next = new URL(req.url).searchParams.get("next") === "setup" ? "/setup" : "/";
  const secure = cookieSecure(req);
  const res = new Response(null, {
    status: 303,
    headers: {
      Location: next,
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
    },
  });
  const flags = [`${COOKIE}=${makeToken()}`, "Path=/", `Max-Age=${cookieMaxAge}`, "HttpOnly", "SameSite=Lax"];
  if (secure) flags.push("Secure");
  res.headers.append("Set-Cookie", flags.join("; "));
  return res;
}
