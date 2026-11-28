import { describe, expect, it } from "vitest";
import { MetaStore } from "./meta-store";

describe("MetaStore", () => {
  it("保存・未保存判定・差分取得ができる", () => {
    const s = new MetaStore(":memory:");
    expect(s.missing(["a", "b"])).toEqual(["a", "b"]);
    const r1 = s.upsert([{ id: "a", durationSec: 60, categoryId: "20", channelTitle: "ch" }]);
    const r2 = s.upsert([{ id: "b", durationSec: 0, categoryId: "", channelTitle: "", unavailable: true }]);
    expect(r2).toBe(r1 + 1);
    expect(s.missing(["a", "b", "c"])).toEqual(["c"]); // 取得不可も保存済み扱い
    const all = s.since(0);
    expect(all.rev).toBe(r2);
    expect(all.rows["a"]).toMatchObject({ durationSec: 60, categoryTitle: "ゲーム", channelTitle: "ch" });
    expect(all.rows["b"]).toMatchObject({ unavailable: true });
    expect(Object.keys(s.since(r1).rows)).toEqual(["b"]); // 差分のみ
  });
  it("既存行は更新される", () => {
    const s = new MetaStore(":memory:");
    s.upsert([{ id: "a", durationSec: 1, categoryId: "29", channelTitle: "x" }]);
    s.upsert([{ id: "a", durationSec: 2, categoryId: "29", channelTitle: "x" }]);
    expect(s.count()).toBe(1);
    expect(s.since(0).rows["a"]).toMatchObject({ durationSec: 2, categoryTitle: "非営利団体と社会活動" });
  });
});
