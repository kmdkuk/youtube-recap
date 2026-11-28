/**
 * CLI 版: watch-history.json から動画 ID を集めて meta.json を作る。
 * 通常は `npm run dev` のバックグラウンド取得を使えば不要。
 * 使い方: npm run fetch-meta -- <watch-history.json> [出力先 default: data/meta.json]
 */
import { readFileSync } from "node:fs";
import { parseHistory } from "../src/lib/parse";
import { fetchMeta } from "./meta-fetcher";

const key = process.env.YOUTUBE_API_KEY;
const [input, output = "data/meta.json"] = process.argv.slice(2);
if (!key) throw new Error("YOUTUBE_API_KEY が未設定です（.env を作成してください）");
if (!input) throw new Error("使い方: npm run fetch-meta -- <watch-history.json> [output]");

const ids = parseHistory(JSON.parse(readFileSync(input, "utf8"))).map((e) => e.videoId);
await fetchMeta({
  ids,
  key,
  cachePath: output,
  onProgress: (done, total) => console.log(`${done} / ${total}`),
});
console.log(`完了: ${output}`);
