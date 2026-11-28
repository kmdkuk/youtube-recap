/**
 * watch-history.json から動画 ID を集め、YouTube Data API v3 で
 * 長さ・カテゴリ・チャンネル名を取得して meta.json に保存する（差分キャッシュ対応）。
 *
 * 使い方: npm run fetch-meta -- <watch-history.json> [出力先 default: data/meta.json]
 * API キーは環境変数 YOUTUBE_API_KEY（.env）から読む。
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { parseHistory } from "../src/lib/parse";
import type { MetaMap } from "../src/lib/types";

const API = "https://www.googleapis.com/youtube/v3";
const key = process.env.YOUTUBE_API_KEY;
const [input, output = "data/meta.json"] = process.argv.slice(2);

if (!key) throw new Error("YOUTUBE_API_KEY が未設定です（.env を作成してください）");
if (!input) throw new Error("使い方: npm run fetch-meta -- <watch-history.json> [output]");

/** ISO 8601 duration (PT1H2M3S, P1DT2H) → 秒 */
export function parseDuration(iso: string): number {
  const m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(iso);
  if (!m) return 0;
  const [d, h, mi, s] = m.slice(1).map((v) => Number(v ?? 0)) as [number, number, number, number];
  return d * 86400 + h * 3600 + mi * 60 + s;
}

async function api<T>(path: string, params: Record<string, string>): Promise<T> {
  const url = `${API}/${path}?${new URLSearchParams({ ...params, key: key! })}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${path}: ${res.status} ${await res.text()}`);
  return (await res.json()) as T;
}

interface VideoItem {
  id: string;
  snippet: { categoryId: string; channelTitle: string };
  contentDetails: { duration: string };
}

async function main() {
  const entries = parseHistory(JSON.parse(readFileSync(input!, "utf8")));
  const ids = [...new Set(entries.map((e) => e.videoId))];
  const meta: MetaMap = existsSync(output) ? JSON.parse(readFileSync(output, "utf8")) : {};
  const todo = ids.filter((id) => !meta[id]);
  console.log(`動画 ${ids.length} 件中、未取得 ${todo.length} 件（クォータ目安: ${Math.ceil(todo.length / 50)} units）`);

  const cats = await api<{ items: { id: string; snippet: { title: string } }[] }>("videoCategories", {
    part: "snippet",
    regionCode: "JP",
    hl: "ja",
  });
  const catName = new Map(cats.items.map((c) => [c.id, c.snippet.title]));

  for (let i = 0; i < todo.length; i += 50) {
    const batch = todo.slice(i, i + 50);
    const res = await api<{ items: VideoItem[] }>("videos", {
      part: "snippet,contentDetails",
      id: batch.join(","),
      maxResults: "50",
    });
    for (const v of res.items) {
      meta[v.id] = {
        durationSec: parseDuration(v.contentDetails.duration),
        categoryId: v.snippet.categoryId,
        categoryTitle: catName.get(v.snippet.categoryId) ?? v.snippet.categoryId,
        channelTitle: v.snippet.channelTitle,
      };
    }
    console.log(`  ${Math.min(i + 50, todo.length)} / ${todo.length}`);
    // 途中で落ちても再開できるよう都度保存
    mkdirSync(dirname(output), { recursive: true });
    writeFileSync(output, JSON.stringify(meta));
  }
  const missing = ids.filter((id) => !meta[id]).length;
  console.log(`完了: ${output}（削除・非公開などで取得できなかった動画: ${missing} 件）`);
}

await main();
