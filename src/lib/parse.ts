import type { HistoryEntry } from "./types";

interface RawEntry {
  header?: string;
  title?: string;
  titleUrl?: string;
  subtitles?: { name?: string; url?: string }[];
  time?: string;
}

export function extractVideoId(url: string | undefined): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    if (u.hostname === "youtu.be") return u.pathname.slice(1) || null;
    return u.searchParams.get("v");
  } catch {
    return null;
  }
}

/** watch-history.json を解析する。YouTube Music・投稿・広告など動画 ID の無い行は除外。 */
export function parseHistory(json: unknown, source?: string): HistoryEntry[] {
  if (!Array.isArray(json)) throw new Error("watch-history.json の形式が不正です（配列ではありません）");
  const out: HistoryEntry[] = [];
  for (const raw of json as RawEntry[]) {
    if (raw.header && raw.header !== "YouTube") continue;
    const videoId = extractVideoId(raw.titleUrl);
    if (!videoId || !raw.time) continue;
    const time = new Date(raw.time);
    if (Number.isNaN(time.getTime())) continue;
    out.push({
      videoId,
      title: (raw.title ?? "").replace(/^(Watched|視聴済み)\s*/, ""),
      channel: raw.subtitles?.[0]?.name ?? "(不明)",
      channelUrl: raw.subtitles?.[0]?.url,
      time,
      source,
    });
  }
  return out.sort((a, b) => a.time.getTime() - b.time.getTime());
}

/** 複数アカウント分の履歴を合算する。同一動画・同一時刻の重複は除き、時刻昇順で返す。 */
export function mergeHistories(...lists: HistoryEntry[][]): HistoryEntry[] {
  const seen = new Set<string>();
  const out: HistoryEntry[] = [];
  for (const e of lists.flat()) {
    const k = `${e.videoId}@${e.time.getTime()}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(e);
  }
  return out.sort((a, b) => a.time.getTime() - b.time.getTime());
}
