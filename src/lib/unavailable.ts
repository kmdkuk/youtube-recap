import type { HistoryEntry, MetaMap } from "./types";

export interface UnavailableRow {
  videoId: string;
  count: number;
  lastTime: Date;
  /** 履歴にタイトルが残っていれば入る（URL のままの場合は null） */
  title: string | null;
  /** 履歴にチャンネル名が残っていれば入る */
  channel: string | null;
  channelUrl?: string;
}

/** 削除・非公開などで API が返さなかった動画を、履歴に残っている手がかり付きで集める（新しい順） */
export function listUnavailable(history: HistoryEntry[], meta: MetaMap): UnavailableRow[] {
  const byId = new Map<string, UnavailableRow>();
  for (const e of history) {
    if (!meta[e.videoId]?.unavailable) continue;
    const row = byId.get(e.videoId) ?? { videoId: e.videoId, count: 0, lastTime: e.time, title: null, channel: null };
    row.count++;
    if (e.time >= row.lastTime) row.lastTime = e.time;
    if (!row.title && e.title && !/^https?:\/\//.test(e.title)) row.title = e.title;
    if (!row.channel && e.channel && e.channel !== "(不明)") {
      row.channel = e.channel;
      row.channelUrl = e.channelUrl;
    }
    byId.set(e.videoId, row);
  }
  return [...byId.values()].sort((a, b) => b.lastTime.getTime() - a.lastTime.getTime());
}
