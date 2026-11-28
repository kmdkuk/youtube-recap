import type { IncomingMessage } from "node:http";
import { defineConfig, loadEnv, type Plugin } from "vite";
import { fetchMeta, readCache } from "./scripts/meta-fetcher";

const CACHE = "data/meta.json";
const ID_RE = /^[\w-]{11}$/;

interface Job { running: boolean; done: number; total: number; error: string | null }

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let s = "";
    req.on("data", (c) => (s += c));
    req.on("end", () => resolve(s));
    req.on("error", reject);
  });
}

/**
 * 開発サーバーに /api/meta/* を生やし、.env の YOUTUBE_API_KEY でメタ情報を
 * バックグラウンド取得する。キーはサーバー内に留まりブラウザへは渡さない。
 */
function metaApi(key: string): Plugin {
  const job: Job = { running: false, done: 0, total: 0, error: null };
  return {
    name: "meta-api",
    configureServer(server) {
      server.middlewares.use("/api/meta", async (req, res) => {
        const send = (code: number, body: unknown) => {
          res.statusCode = code;
          res.setHeader("content-type", "application/json");
          res.end(JSON.stringify(body));
        };
        const path = req.url?.split("?")[0] ?? "/";
        if (req.method === "GET" && path === "/status") return send(200, { keyConfigured: !!key, ...job });
        if (req.method === "GET" && path === "/") return send(200, readCache(CACHE));
        if (req.method === "POST" && path === "/start") {
          if (!key) return send(400, { error: "YOUTUBE_API_KEY が未設定です" });
          if (job.running) return send(200, { started: false });
          let ids: string[];
          try {
            const body = JSON.parse(await readBody(req)) as { ids?: unknown };
            ids = Array.isArray(body.ids) ? body.ids.filter((i): i is string => typeof i === "string" && ID_RE.test(i)) : [];
          } catch {
            return send(400, { error: "invalid body" });
          }
          Object.assign(job, { running: true, done: 0, total: 0, error: null });
          fetchMeta({
            ids,
            key,
            cachePath: CACHE,
            onProgress: (done, total) => Object.assign(job, { done, total }),
          })
            .catch((e: unknown) => { job.error = e instanceof Error ? e.message : String(e); })
            .finally(() => { job.running = false; });
          return send(200, { started: true });
        }
        send(404, { error: "not found" });
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  return { plugins: [metaApi(env.YOUTUBE_API_KEY ?? "")] };
});
