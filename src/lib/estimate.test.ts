import { describe, expect, it } from "vitest";
import { dailyTotals, estimateWatchTimes, heatmapCounts, stackSeries } from "./estimate";
import { categoryName } from "./categories";
import { estimateKey, estimateLength, listUnavailable } from "./unavailable";
import { extractVideoId, mergeHistories, parseHistory } from "./parse";
import type { HistoryEntry, MetaMap } from "./types";

const e = (id: string, iso: string): HistoryEntry => ({ videoId: id, title: id, channel: "c", time: new Date(iso) });
const meta: MetaMap = {
  a: { durationSec: 600, categoryId: "1", categoryTitle: "Music", channelTitle: "c" },
  b: { durationSec: 600, categoryId: "1", categoryTitle: "Music", channelTitle: "c" },
};

describe("estimateWatchTimes", () => {
  it("次の動画までの間隔で打ち切る", () => {
    const r = estimateWatchTimes([e("a", "2024-01-01T00:00:00Z"), e("b", "2024-01-01T00:05:00Z")], meta);
    expect(r[0]!.watchSec).toBe(300);
    expect(r[1]!.watchSec).toBe(600);
  });
  it("unavailable な動画は null 扱い", () => {
    const m: MetaMap = { x: { durationSec: 0, categoryId: "", categoryTitle: "", channelTitle: "", unavailable: true } };
    const [r] = estimateWatchTimes([e("x", "2024-01-01T00:00:00Z")], m);
    expect(r!.watchSec).toBeNull();
    expect(r!.category).toBe("(不明)");
  });
  it("メタ情報が無ければ null", () => {
    expect(estimateWatchTimes([e("x", "2024-01-01T00:00:00Z")], meta)[0]!.watchSec).toBeNull();
  });
});

describe("parse", () => {
  it("videoId を抽出し、動画以外を除外する", () => {
    expect(extractVideoId("https://www.youtube.com/watch?v=abc")).toBe("abc");
    const r = parseHistory([
      { header: "YouTube", title: "Watched foo", titleUrl: "https://www.youtube.com/watch?v=abc", time: "2024-01-01T00:00:00Z" },
      { header: "YouTube Music", title: "Watched bar", titleUrl: "https://music.youtube.com/watch?v=zzz", time: "2024-01-01T00:00:00Z" },
      { header: "YouTube", title: "Visited post", time: "2024-01-01T00:00:00Z" },
    ]);
    expect(r).toHaveLength(1);
    expect(r[0]!.title).toBe("foo");
  });
});

describe("heatmapCounts", () => {
  it("曜日×時間で集計する", () => {
    const [it] = estimateWatchTimes([e("a", "2024-01-01T12:00:00")], meta);
    expect(heatmapCounts([it!], false)[new Date("2024-01-01T12:00:00").getDay()]![12]).toBe(1);
  });
});

describe("mergeHistories", () => {
  it("重複を除き時刻昇順に合算する", () => {
    const r = mergeHistories(
      [e("a", "2024-01-02T00:00:00Z"), e("b", "2024-01-01T00:00:00Z")],
      [e("a", "2024-01-02T00:00:00Z"), e("c", "2024-01-03T00:00:00Z")],
    );
    expect(r.map((x) => x.videoId)).toEqual(["b", "a", "c"]);
  });
});

describe("dailyTotals / stackSeries", () => {
  const items = estimateWatchTimes(
    [e("a", "2024-01-01T10:00:00"), e("b", "2024-01-01T10:20:00"), e("a", "2024-01-03T10:00:00")],
    meta,
  );
  it("日付ごとに集計する", () => {
    expect(dailyTotals(items, false).get("2024-01-01")).toBe(2);
  });
  it("空の日を 0 で埋めて積み上げ用データを作る", () => {
    const s = stackSeries(items, (i) => i.category, "day");
    expect(s.rows).toHaveLength(3);
    expect(s.rows[1]!["Music"]).toBe(0);
  });
});

describe("categoryName", () => {
  it("ID そのままの名前は辞書で補う", () => {
    expect(categoryName("29", "29")).toBe("非営利団体と社会活動");
    expect(categoryName("20", "ゲーム")).toBe("ゲーム");
    expect(categoryName("999", "")).toBe("999");
  });
});

describe("listUnavailable", () => {
  it("手がかり付きで新しい順に返す", () => {
    const m: MetaMap = { x: { durationSec: 0, categoryId: "", categoryTitle: "", channelTitle: "", unavailable: true } };
    const h: HistoryEntry[] = [
      { videoId: "x", title: "https://www.youtube.com/watch?v=x", channel: "(不明)", time: new Date("2024-01-01") },
      { videoId: "x", title: "foo", channel: "ch", time: new Date("2024-02-01") },
      { videoId: "a", title: "ok", channel: "c", time: new Date("2024-03-01") },
    ];
    const r = listUnavailable(h, m);
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ videoId: "x", count: 2, title: "foo", channel: "ch" });
    expect(r[0]!.prev).toMatchObject({ videoId: "x" }); // 直前の視聴（ここでは同じ動画の 1 月分）
    expect(r[0]!.next).toMatchObject({ videoId: "a", title: "ok", channel: "c" });
  });
});

describe("estimateLength", () => {
  it("直前の終了予定と直後の開始から長さを推測する", () => {
    const t = (iso: string) => new Date(iso);
    const r = estimateLength({
      lastTime: t("2024-01-01T00:10:00Z"),
      prev: { videoId: "p", title: null, channel: null, gapSec: 600, time: t("2024-01-01T00:00:00Z"), durationSec: 600 },
      next: { videoId: "n", title: null, channel: null, gapSec: 300, time: t("2024-01-01T00:15:00Z"), durationSec: null },
    });
    expect(r.upperSec).toBe(300);
    expect(r.fromPrevEndSec).toBe(300);
    expect(r.chained).toBe(true);
  });
  it("直前を途中離脱していれば fromPrevEnd は null", () => {
    const t = (iso: string) => new Date(iso);
    const r = estimateLength({
      lastTime: t("2024-01-01T00:05:00Z"),
      prev: { videoId: "p", title: null, channel: null, gapSec: 300, time: t("2024-01-01T00:00:00Z"), durationSec: 3600 },
      next: { videoId: "n", title: null, channel: null, gapSec: 300, time: t("2024-01-01T00:10:00Z"), durationSec: null },
    });
    expect(r.fromPrevEndSec).toBeNull();
    expect(r.chained).toBe(false);
  });
});

describe("estimateKey", () => {
  it("不明は null、連続再生なら前の終了から、それ以外は上限", () => {
    expect(estimateKey({ upperSec: null, fromPrevEndSec: null, chained: false })).toBeNull();
    expect(estimateKey({ upperSec: 4 * 3600, fromPrevEndSec: null, chained: false })).toBeNull();
    expect(estimateKey({ upperSec: 300, fromPrevEndSec: 280, chained: true })).toBe(280);
    expect(estimateKey({ upperSec: 300, fromPrevEndSec: 280, chained: false })).toBe(300);
  });
});

describe("source tagging", () => {
  it("parseHistory がファイル名を付け、合算しても残る", () => {
    const raw = (id: string, t: string) => ({ header: "YouTube", title: "Watched x", titleUrl: `https://www.youtube.com/watch?v=${id}`, time: t });
    const a = parseHistory([raw("a", "2024-01-01T00:00:00Z")], "main.json");
    const b = parseHistory([raw("a", "2024-01-01T00:00:00Z"), raw("b", "2024-01-02T00:00:00Z")], "brand.json");
    const m = mergeHistories(a, b);
    expect(m.map((x) => x.source)).toEqual(["main.json", "brand.json"]); // 重複は先のファイルに付く
  });
});

describe("estimateWatchTimes: 長さ 0（ライブ等）", () => {
  const live: MetaMap = { l: { durationSec: 0, categoryId: "20", categoryTitle: "ゲーム", channelTitle: "c" }, ...meta };
  it("次の動画までの間隔で推定し、最大 3 時間で打ち切る", () => {
    const r = estimateWatchTimes([e("l", "2024-01-01T00:00:00Z"), e("a", "2024-01-01T00:10:00Z")], live);
    expect(r[0]!.watchSec).toBe(600);
    const r2 = estimateWatchTimes([e("l", "2024-01-01T00:00:00Z"), e("a", "2024-01-01T09:00:00Z")], live);
    expect(r2[0]!.watchSec).toBe(3 * 3600);
  });
  it("直後が無ければ不明（null）、0 時間にはしない", () => {
    expect(estimateWatchTimes([e("l", "2024-01-01T00:00:00Z")], live)[0]!.watchSec).toBeNull();
  });
});

describe("stackSeries: 大量データ", () => {
  it("20 万件でも例外にならない", () => {
    const many: HistoryEntry[] = Array.from({ length: 200_000 }, (_, i) => e("a", new Date(2024, 0, 1, 0, 0, i).toISOString()));
    const items = estimateWatchTimes(many, meta);
    expect(() => stackSeries(items, (i) => i.category, "month")).not.toThrow();
  });
});
