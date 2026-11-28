import type { HistoryEntry, MetaMap } from "./types";

/** 前後に見ていた動画（手がかり用） */
export interface Neighbor {
  videoId: string;
  title: string | null;
  channel: string | null;
  /** 取得不可動画を開いた時刻との差（秒、常に正） */
  gapSec: number;
  time: Date;
  /** メタ情報から分かる動画の長さ（取得不可・未取得なら null） */
  durationSec: number | null;
}

export interface LengthEstimate {
  /** 開いてから直後の動画を開くまで。長さの上限の目安 */
  upperSec: number | null;
  /** 直前の動画の終了予定（開いた時刻＋長さ）から直後の動画を開くまで。連続再生ならこちらが近い */
  fromPrevEndSec: number | null;
  /** 開いた時刻が直前の動画の終了予定とほぼ一致（連続再生・自動再生の可能性） */
  chained: boolean;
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
  estimate: LengthEstimate;
}

const hasTitle = (t: string) => !!t && !/^https?:\/\//.test(t);

function neighbor(e: HistoryEntry | undefined, base: Date, meta: MetaMap): Neighbor | null {
  if (!e) return null;
  const m = meta[e.videoId];
  return {
    time: e.time,
    durationSec: m && !m.unavailable ? m.durationSec : null,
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
    const row = byId.get(e.videoId) ?? { videoId: e.videoId, count: 0, lastTime: e.time, title: null, channel: null, prev: null, next: null, estimate: { upperSec: null, fromPrevEndSec: null, chained: false } };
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
    row.prev = neighbor(history[i - 1], row.lastTime, meta);
    row.next = neighbor(history[i + 1], row.lastTime, meta);
    row.estimate = estimateLength(row);
  }
  return [...byId.values()].sort((a, b) => b.lastTime.getTime() - a.lastTime.getTime());
}

/**
 * 消えた動画の長さを前後の視聴時刻から推測する。
 * 次の動画を開く時刻は「この動画を見終わった時刻」以降なので、上限の目安になる。
 * 連続再生なら「直前の動画の終了予定 → 直後の動画の開始」がほぼそのまま長さになる。
 */
export function estimateLength(row: Pick<UnavailableRow, "lastTime" | "prev" | "next">): LengthEstimate {
  const { lastTime, prev, next } = row;
  const upperSec = next ? (next.time.getTime() - lastTime.getTime()) / 1000 : null;
  const prevEnd = prev && prev.durationSec !== null ? prev.time.getTime() + prev.durationSec * 1000 : null;
  const raw = prevEnd !== null && next ? (next.time.getTime() - prevEnd) / 1000 : null;
  return {
    upperSec,
    fromPrevEndSec: raw !== null && raw >= 0 ? raw : null, // 負なら直前の動画を途中で離脱している
    chained: prevEnd !== null && Math.abs(lastTime.getTime() - prevEnd) <= 30_000,
  };
}

/** これ以上空いていると長さの推測は当てにならない（秒） */
export const LONG_GAP_SEC = 3 * 3600;

/** 表示・ソートに使う推定の長さ[秒]。不明（直後なし・長時間空き）は null */
export function estimateKey(e: LengthEstimate): number | null {
  if (e.upperSec === null || e.upperSec > LONG_GAP_SEC) return null;
  return e.chained && e.fromPrevEndSec !== null ? e.fromPrevEndSec : e.upperSec;
}
