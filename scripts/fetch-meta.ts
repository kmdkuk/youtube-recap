/**
 * CLI 版: watch-history.json から動画 ID を集めてメタ情報を SQLite に保存する。
 * 通常は `npm run dev` のバックグラウンド取得を使えば不要。
 * 使い方: npm run fetch-meta -- <watch-history.json> [DB default: data/meta.sqlite]
 */
import { readFileSync } from "node:fs";
import { parseHistory } from "../src/lib/parse";
import { fetchMeta } from "./meta-fetcher";
import { MetaStore } from "./meta-store";

const key = process.env.YOUTUBE_API_KEY;
const [input, dbPath = "data/meta.sqlite"] = process.argv.slice(2);
if (!key) throw new Error("YOUTUBE_API_KEY が未設定です（.env を作成してください）");
if (!input) throw new Error("使い方: npm run fetch-meta -- <watch-history.json> [db]");

const store = new MetaStore(dbPath);
const imported = store.importJson("data/meta.json");
if (imported) console.log(`旧 data/meta.json から ${imported} 件を取り込みました`);
const ids = parseHistory(JSON.parse(readFileSync(input, "utf8"))).map((e) => e.videoId);
await fetchMeta({ ids, key, store, onProgress: (done, total) => console.log(`${done} / ${total}`) });
console.log(`完了: ${dbPath}（${store.count()} 件）`);
store.close();
