import type { HistoryEntry, MetaMap, WatchedItem } from "./types";

/**
 * 視聴時間の上限推定。
 * 「開いた動画を全編見た」と仮定しつつ、次の動画を開くまでの時間で打ち切る。
 * entries は時刻昇順であること。
 */
export function estimateWatchTimes(entries: HistoryEntry[], meta: MetaMap): WatchedItem[] {
  return entries.map((e, i) => {
    const m = meta[e.videoId];
    const usable = m && !m.unavailable ? m : undefined;
    const next = entries[i + 1];
    let watchSec: number | null = null;
    if (usable) {
      watchSec = usable.durationSec;
      if (next) {
        const gap = (next.time.getTime() - e.time.getTime()) / 1000;
        watchSec = Math.min(watchSec, Math.max(gap, 0));
      }
    }
    return { ...e, watchSec, category: usable?.categoryTitle ?? "(不明)" };
  });
}

export function heatmapCounts(items: WatchedItem[], weighted: boolean): number[][] {
  const grid = Array.from({ length: 7 }, () => Array<number>(24).fill(0));
  for (const it of items) {
    const row = grid[it.time.getDay()]!;
    row[it.time.getHours()]! += weighted ? (it.watchSec ?? 0) / 3600 : 1;
  }
  return grid;
}

export function sumBy(items: WatchedItem[], key: (i: WatchedItem) => string): { key: string; hours: number }[] {
  const m = new Map<string, number>();
  for (const it of items) m.set(key(it), (m.get(key(it)) ?? 0) + (it.watchSec ?? 0) / 3600);
  return [...m].map(([key, hours]) => ({ key, hours })).sort((a, b) => b.hours - a.hours);
}
