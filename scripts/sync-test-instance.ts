import http from "node:http";

// Tiny HTTP wrapper that serves the Milestone 4 route handlers, so the two-instance test can run
// a real main server-mode instance (:43217) and a real backup-mode instance (:43218) without a Next build.
import { GET as chatGet } from "../app/api/chat/route";
import { POST as adminChatPost, GET as adminChatGet } from "../app/api/admin/chat/route";
import { POST as adminDataPost } from "../app/api/admin/data/route";
import { GET as syncStatus } from "../app/api/sync/status/route";
import { POST as syncPush } from "../app/api/sync/push/route";
import { GET as pendingGet, POST as pendingPost } from "../app/api/sync/pending/route";
import { GET as videoGet, PUT as videoPut } from "../app/api/sync/video/route";

type Handler = (req: Request) => Promise<Response> | Response;

const routes: Record<string, Record<string, Handler>> = {
  "/api/admin/chat": { GET: adminChatGet, POST: adminChatPost },
  "/api/admin/data": { POST: adminDataPost },
  "/api/sync/status": { GET: syncStatus },
  "/api/sync/push": { POST: syncPush },
  "/api/sync/pending": { GET: pendingGet, POST: pendingPost },
  "/api/sync/video": { GET: videoGet, PUT: videoPut },
};
void chatGet;

const port = Number(process.env.PORT || "43217");
const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url || "/", "http://127.0.0.1:" + port);
    const handler = routes[url.pathname]?.[req.method || "GET"];
    if (!handler) {
      res.writeHead(404).end("Not found");
      return;
    }
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const body = chunks.length ? Buffer.concat(chunks) : undefined;
    const headers = new Headers();
    for (const [k, v] of Object.entries(req.headers)) if (typeof v === "string") headers.set(k, v);
    const request = new Request(url, {
      method: req.method,
      headers,
      body: body && req.method !== "GET" && req.method !== "HEAD" ? body : undefined,
    });
    const response = await handler(request);
    const out = Buffer.from(await response.arrayBuffer());
    const outHeaders: Record<string, string> = {};
    response.headers.forEach((v, k) => (outHeaders[k] = v));
    res.writeHead(response.status, outHeaders).end(out);
  } catch (err) {
    res.writeHead(500).end(String(err));
  }
});
server.listen(port, "127.0.0.1", () => console.log("ready " + port));
