import { categoryName } from "./categories";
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
    return { ...e, watchSec, category: usable ? categoryName(usable.categoryId, usable.categoryTitle) : "(不明)" };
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

/** ローカル日付の YYYY-MM-DD */
export function dateKey(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** 日付ごとの合計（weighted なら推定視聴時間[h]、そうでなければ動画数） */
export function dailyTotals(items: WatchedItem[], weighted: boolean): Map<string, number> {
  const m = new Map<string, number>();
  for (const it of items) {
    const k = dateKey(it.time);
    m.set(k, (m.get(k) ?? 0) + (weighted ? (it.watchSec ?? 0) / 3600 : 1));
  }
  return m;
}

export type Bucket = "day" | "week" | "month";

function bucketStart(d: Date, b: Bucket): Date {
  const r = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  if (b === "week") r.setDate(r.getDate() - r.getDay());
  if (b === "month") r.setDate(1);
  return r;
}

function nextBucket(d: Date, b: Bucket): Date {
  const r = new Date(d);
  if (b === "day") r.setDate(r.getDate() + 1);
  else if (b === "week") r.setDate(r.getDate() + 7);
  else r.setMonth(r.getMonth() + 1);
  return r;
}

export interface StackData {
  keys: string[];
  rows: ({ date: Date } & Record<string, number | Date>)[];
}

/**
 * 期間ごと（日/週/月）× キー（チャンネル/カテゴリ）の視聴時間[h]。
 * 上位 topN 以外は「その他」にまとめ、データの無い期間は 0 で埋める。
 */
export function stackSeries(
  items: WatchedItem[],
  key: (i: WatchedItem) => string,
  bucket: Bucket,
  topN = 8,
  /** 凡例の項目・色・時間軸を固定するための母集団。省略時は items 自身。絞り込んでも見た目が安定する */
  universe: WatchedItem[] = items,
): StackData {
  const uni = universe.filter((i) => i.watchSec !== null);
  if (uni.length === 0) return { keys: [], rows: [] };
  const top = sumBy(uni, key).slice(0, topN).map((r) => r.key);
  const topSet = new Set(top);
  const hasOther = uni.some((i) => !topSet.has(key(i)));
  const keys = hasOther ? [...top, "その他"] : top;

  const acc = new Map<number, Record<string, number>>();
  for (const it of items) {
    if (it.watchSec === null) continue;
    const t = bucketStart(it.time, bucket).getTime();
    const k = topSet.has(key(it)) ? key(it) : "その他";
    const row = acc.get(t) ?? {};
    row[k] = (row[k] ?? 0) + (it.watchSec ?? 0) / 3600;
    acc.set(t, row);
  }
  const times = uni.map((i) => bucketStart(i.time, bucket).getTime());
  const [t0, t1] = [Math.min(...times), Math.max(...times)];
  const rows: StackData["rows"] = [];
  for (let d = new Date(t0); d.getTime() <= t1; d = nextBucket(d, bucket)) {
    const v = acc.get(d.getTime()) ?? {};
    rows.push({ date: new Date(d), ...Object.fromEntries(keys.map((k) => [k, v[k] ?? 0])) } as StackData["rows"][number]);
  }
  return { keys, rows };
}
