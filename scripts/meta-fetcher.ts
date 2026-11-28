import { MetaStore, type MetaRow } from "./meta-store";

const API = "https://www.googleapis.com/youtube/v3";

/** ISO 8601 duration (PT1H2M3S, P1DT2H) → 秒 */
export function parseDuration(iso: string): number {
  const m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(iso);
  if (!m) return 0;
  const [d, h, mi, s] = m.slice(1).map((v) => Number(v ?? 0)) as [number, number, number, number];
  return d * 86400 + h * 3600 + mi * 60 + s;
}

interface VideoItem {
  id: string;
  snippet: { categoryId: string; channelTitle: string };
  contentDetails: { duration: string };
}

async function listVideos(key: string, ids: string[]): Promise<VideoItem[]> {
  const params = new URLSearchParams({ part: "snippet,contentDetails", id: ids.join(","), maxResults: "50", key });
  const res = await fetch(`${API}/videos?${params}`);
  if (!res.ok) throw new Error(`videos: ${res.status} ${await res.text()}`);
  return ((await res.json()) as { items: VideoItem[] }).items;
}

export interface FetchOptions {
  ids: string[];
  key: string;
  store: MetaStore;
  /** 取得対象（未保存）の件数が確定したとき、および 1 バッチ終わるごとに呼ばれる */
  onProgress?: (done: number, total: number) => void;
}

/**
 * 未保存の動画だけ取得し、50 件ごとに変更行だけを SQLite へ保存する（途中で止まっても再開できる）。
 * API が返さなかった動画（削除・非公開など）は unavailable として保存し、次回以降は再取得しない。
 */
export async function fetchMeta({ ids, key, store, onProgress }: FetchOptions): Promise<void> {
  const todo = store.missing([...new Set(ids)]);
  onProgress?.(0, todo.length);
  for (let i = 0; i < todo.length; i += 50) {
    const batch = todo.slice(i, i + 50);
    const items = await listVideos(key, batch);
    const got = new Map(items.map((v) => [v.id, v]));
    const rows: MetaRow[] = batch.map((id) => {
      const v = got.get(id);
      return v
        ? { id, durationSec: parseDuration(v.contentDetails.duration), categoryId: v.snippet.categoryId, channelTitle: v.snippet.channelTitle }
        : { id, durationSec: 0, categoryId: "", channelTitle: "", unavailable: true };
    });
    store.upsert(rows);
    onProgress?.(Math.min(i + 50, todo.length), todo.length);
  }
}
