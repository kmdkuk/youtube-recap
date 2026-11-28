import type { HistoryEntry, MetaMap } from "./types";

/** 前後に見ていた動画（手がかり用） */
export interface Neighbor {
  videoId: string;
  title: string | null;
  channel: string | null;
  /** 取得不可動画を開いた時刻との差（秒、常に正） */
  gapSec: number;
}

export interface UnavailableRow {
  videoId: string;
  count: number;
  lastTime: Date;
  /** 履歴にタイトルが残っていれば入る（URL のままの場合は null） */
  title: string | null;
  /** 履歴にチャンネル名が残っていれば入る */
  channel: string | null;
  channelUrl?: string;
  /** 最後に見たときの直前・直後の視聴（履歴の最初/最後なら null） */
  prev: Neighbor | null;
  next: Neighbor | null;
}

const hasTitle = (t: string) => !!t && !/^https?:\/\//.test(t);

function neighbor(e: HistoryEntry | undefined, base: Date): Neighbor | null {
  if (!e) return null;
  return {
    videoId: e.videoId,
    title: hasTitle(e.title) ? e.title : null,
    channel: e.channel && e.channel !== "(不明)" ? e.channel : null,
    gapSec: Math.abs(e.time.getTime() - base.getTime()) / 1000,
  };
}

/**
 * 削除・非公開などで API が返さなかった動画を、履歴に残っている手がかり付きで集める（新しい順）。
 * history は時刻昇順であること（parseHistory / mergeHistories の出力）。
 */
export function listUnavailable(history: HistoryEntry[], meta: MetaMap): UnavailableRow[] {
  const byId = new Map<string, UnavailableRow>();
  const lastIdx = new Map<string, number>();
  history.forEach((e, i) => {
    if (!meta[e.videoId]?.unavailable) return;
    const row = byId.get(e.videoId) ?? { videoId: e.videoId, count: 0, lastTime: e.time, title: null, channel: null, prev: null, next: null };
    row.count++;
    if (e.time >= row.lastTime) {
      row.lastTime = e.time;
      lastIdx.set(e.videoId, i);
    }
    if (!row.title && hasTitle(e.title)) row.title = e.title;
    if (!row.channel && e.channel && e.channel !== "(不明)") {
      row.channel = e.channel;
      row.channelUrl = e.channelUrl;
    }
    byId.set(e.videoId, row);
  });
  for (const [id, row] of byId) {
    const i = lastIdx.get(id) ?? 0;
    row.prev = neighbor(history[i - 1], row.lastTime);
    row.next = neighbor(history[i + 1], row.lastTime);
  }
  return [...byId.values()].sort((a, b) => b.lastTime.getTime() - a.lastTime.getTime());
}
