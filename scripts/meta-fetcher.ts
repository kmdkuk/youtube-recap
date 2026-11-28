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

type FetchLike = (url: string) => Promise<Response>;
const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** 通信エラー・429・5xx・レート制限(403)は指数バックオフで再試行し、クォータ超過などは即座に失敗させる */
async function getJson<T>(url: string, fetchImpl: FetchLike, sleep: (ms: number) => Promise<void>, maxAttempts = 4): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    let res: Response;
    try {
      res = await fetchImpl(url);
    } catch (e) {
      if (attempt >= maxAttempts) throw new Error(`通信に失敗しました: ${e instanceof Error ? e.message : String(e)}`);
      await sleep(1000 * 2 ** (attempt - 1));
      continue;
    }
    if (res.ok) return (await res.json()) as T;
    const body = await res.text();
    const retryable = res.status === 429 || res.status >= 500 || (res.status === 403 && /rateLimitExceeded|userRateLimitExceeded/.test(body));
    if (!retryable || attempt >= maxAttempts) throw new Error(`videos: ${res.status} ${body}`);
    await sleep(1000 * 2 ** (attempt - 1));
  }
}

export interface FetchOptions {
  ids: string[];
  key: string;
  store: MetaStore;
  /** 取得対象の件数が確定したとき、および 1 バッチ終わるごとに呼ばれる */
  onProgress?: (done: number, total: number) => void;
  /** テスト用に差し替え可能 */
  fetchImpl?: FetchLike;
  sleep?: (ms: number) => Promise<void>;
  now?: number;
}

/**
 * 取得が必要な動画（未保存、または取得不可と判定してから一定期間経ったもの）だけを取得し、
 * 50 件ごとに変更行だけを SQLite へ保存する（途中で止まっても再開できる）。
 * API が返さなかった動画（削除・非公開など）は unavailable＋確認時刻つきで保存し、期間内は再取得しない。
 */
export async function fetchMeta({ ids, key, store, onProgress, fetchImpl = fetch, sleep = defaultSleep, now }: FetchOptions): Promise<void> {
  const todo = store.missing([...new Set(ids)], now);
  onProgress?.(0, todo.length);
  for (let i = 0; i < todo.length; i += 50) {
    const batch = todo.slice(i, i + 50);
    const params = new URLSearchParams({ part: "snippet,contentDetails", id: batch.join(","), maxResults: "50", key });
    const { items } = await getJson<{ items: VideoItem[] }>(`${API}/videos?${params}`, fetchImpl, sleep);
    const got = new Map(items.map((v) => [v.id, v]));
    const rows: MetaRow[] = batch.map((id) => {
      const v = got.get(id);
      return v
        ? { id, durationSec: parseDuration(v.contentDetails.duration), categoryId: v.snippet.categoryId, channelTitle: v.snippet.channelTitle }
        : { id, durationSec: 0, categoryId: "", channelTitle: "", unavailable: true };
    });
    store.upsert(rows, now);
    onProgress?.(Math.min(i + 50, todo.length), todo.length);
  }
}
