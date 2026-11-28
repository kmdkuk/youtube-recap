import type { IncomingMessage } from "node:http";
import { defineConfig, loadEnv, type Plugin } from "vite";
import { fetchMeta } from "./scripts/meta-fetcher";
import { MetaStore } from "./scripts/meta-store";

const DB = "data/meta.sqlite";
const LEGACY_JSON = "data/meta.json"; // 旧形式。初回だけ読み取って取り込む（変更・削除はしない）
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
 * 開発サーバーに /api/meta/* を生やし、.env の YOUTUBE_API_KEY でメタ情報をバックグラウンド取得して
 * SQLite（data/meta.sqlite）に保存する。キーはサーバー内に留まりブラウザへは渡さない。
 *  - GET  /api/meta/status        取得の進捗
 *  - GET  /api/meta/since?rev=N   rev より新しい行だけ返す（差分取得）
 *  - POST /api/meta/start         { ids } のうち未保存のものを取得開始
 */
function metaApi(key: string): Plugin {
  const job: Job = { running: false, done: 0, total: 0, error: null };
  /** 取得中に追加で依頼された ID（実行中のジョブが終わったあと続けて処理する） */
  const pending = new Set<string>();
  return {
    name: "meta-api",
    configureServer(server) {
      const store = new MetaStore(DB);
      const imported = store.importJson(LEGACY_JSON);
      if (imported) server.config.logger.info(`meta: ${LEGACY_JSON} から ${imported} 件を ${DB} に取り込みました`);
      server.httpServer?.on("close", () => store.close());

      server.middlewares.use("/api/meta", async (req, res) => {
        const send = (code: number, body: unknown) => {
          res.statusCode = code;
          res.setHeader("content-type", "application/json");
          res.end(JSON.stringify(body));
        };
        const url = new URL(req.url ?? "/", "http://localhost");
        if (req.method === "GET" && url.pathname === "/status") return send(200, { keyConfigured: !!key, ...job });
        if (req.method === "GET" && url.pathname === "/since") return send(200, store.since(Number(url.searchParams.get("rev")) || 0));
        if (req.method === "POST" && url.pathname === "/start") {
          if (!key) return send(400, { error: "YOUTUBE_API_KEY が未設定です" });
          let ids: string[];
          try {
            const body = JSON.parse(await readBody(req)) as { ids?: unknown };
            ids = Array.isArray(body.ids) ? body.ids.filter((i): i is string => typeof i === "string" && ID_RE.test(i)) : [];
          } catch {
            return send(400, { error: "invalid body" });
          }
          ids.forEach((id) => pending.add(id));
          if (job.running) return send(200, { started: false, queued: true }); // 実行中なら、終わったあとに続けて処理する
          Object.assign(job, { running: true, done: 0, total: 0, error: null });
          void (async () => {
            try {
              while (pending.size) {
                const batch = [...pending];
                pending.clear();
                await fetchMeta({ ids: batch, key, store, onProgress: (done, total) => Object.assign(job, { done, total }) });
              }
            } catch (e) {
              pending.clear();
              job.error = e instanceof Error ? e.message : String(e);
            } finally {
              job.running = false;
            }
          })();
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
