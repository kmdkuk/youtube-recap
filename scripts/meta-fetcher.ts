import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { categoryName } from "../src/lib/categories";
import type { MetaMap } from "../src/lib/types";

const API = "https://www.googleapis.com/youtube/v3";

/** ISO 8601 duration (PT1H2M3S, P1DT2H) → 秒 */
export function parseDuration(iso: string): number {
  const m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(iso);
  if (!m) return 0;
  const [d, h, mi, s] = m.slice(1).map((v) => Number(v ?? 0)) as [number, number, number, number];
  return d * 86400 + h * 3600 + mi * 60 + s;
}

async function api<T>(key: string, path: string, params: Record<string, string>): Promise<T> {
  const res = await fetch(`${API}/${path}?${new URLSearchParams({ ...params, key })}`);
  if (!res.ok) throw new Error(`${path}: ${res.status} ${await res.text()}`);
  return (await res.json()) as T;
}

interface VideoItem {
  id: string;
  snippet: { categoryId: string; channelTitle: string };
  contentDetails: { duration: string };
}

export function readCache(cachePath: string): MetaMap {
  return existsSync(cachePath) ? (JSON.parse(readFileSync(cachePath, "utf8")) as MetaMap) : {};
}

export interface FetchOptions {
  ids: string[];
  key: string;
  cachePath: string;
  /** 取得対象（未キャッシュ）の件数が確定したとき、および 1 バッチ終わるごとに呼ばれる */
  onProgress?: (done: number, total: number) => void;
}

/** 未キャッシュの動画だけ取得し、バッチごとに cachePath へ保存する（途中再開可能）。 */
export async function fetchMeta({ ids, key, cachePath, onProgress }: FetchOptions): Promise<MetaMap> {
  const meta = readCache(cachePath);
  const todo = [...new Set(ids)].filter((id) => !meta[id]);
  onProgress?.(0, todo.length);
  if (todo.length === 0) return meta;

  const cats = await api<{ items: { id: string; snippet: { title: string } }[] }>(key, "videoCategories", {
    part: "snippet",
    regionCode: "JP",
    hl: "ja",
  });
  const catName = new Map(cats.items.map((c) => [c.id, c.snippet.title]));

  for (let i = 0; i < todo.length; i += 50) {
    const res = await api<{ items: VideoItem[] }>(key, "videos", {
      part: "snippet,contentDetails",
      id: todo.slice(i, i + 50).join(","),
      maxResults: "50",
    });
    for (const v of res.items) {
      meta[v.id] = {
        durationSec: parseDuration(v.contentDetails.duration),
        categoryId: v.snippet.categoryId,
        categoryTitle: categoryName(v.snippet.categoryId, catName.get(v.snippet.categoryId) ?? ""),
        channelTitle: v.snippet.channelTitle,
      };
    }
    // API が返さなかった ID（削除・非公開）は印を付けて保存し、次回以降の再取得を避ける
    for (const id of todo.slice(i, i + 50)) {
      meta[id] ??= { durationSec: 0, categoryId: "", categoryTitle: "", channelTitle: "", unavailable: true };
    }
    mkdirSync(dirname(cachePath), { recursive: true });
    writeFileSync(cachePath, JSON.stringify(meta));
    onProgress?.(Math.min(i + 50, todo.length), todo.length);
  }
  return meta;
}
