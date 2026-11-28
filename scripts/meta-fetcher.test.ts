import { describe, expect, it } from "vitest";
import { fetchMeta } from "./meta-fetcher";
import { MetaStore, RECHECK_AFTER_SEC } from "./meta-store";

const item = (id: string) => ({ id, snippet: { categoryId: "20", channelTitle: "ch" }, contentDetails: { duration: "PT1M" } });
const ok = (items: unknown[]) => new Response(JSON.stringify({ items }), { status: 200 });
const noSleep = async () => {};

describe("fetchMeta", () => {
  it("一時的な失敗は再試行して成功する", async () => {
    const store = new MetaStore(":memory:");
    let calls = 0;
    const fetchImpl = async () => {
      calls++;
      if (calls === 1) throw new Error("network down");
      if (calls === 2) return new Response("oops", { status: 503 });
      return ok([item("a")]);
    };
    await fetchMeta({ ids: ["a"], key: "k", store, fetchImpl, sleep: noSleep });
    expect(calls).toBe(3);
    expect(store.since(0).rows["a"]).toMatchObject({ durationSec: 60 });
  });

  it("クォータ超過は再試行せず失敗し、取得済みの分は保存されている", async () => {
    const store = new MetaStore(":memory:");
    const ids = Array.from({ length: 60 }, (_, i) => `v${String(i).padStart(10, "0")}`);
    let calls = 0;
    const fetchImpl = async () => {
      calls++;
      return calls === 1 ? ok(ids.slice(0, 50).map(item)) : new Response('{"error":{"errors":[{"reason":"quotaExceeded"}]}}', { status: 403 });
    };
    await expect(fetchMeta({ ids, key: "k", store, fetchImpl, sleep: noSleep })).rejects.toThrow("403");
    expect(calls).toBe(2);
    expect(store.count()).toBe(50);
  });

  it("取得不可は期間内なら再取得せず、期間を過ぎたら再確認して復活できる", async () => {
    const store = new MetaStore(":memory:");
    const t0 = 1_000_000;
    let calls = 0;
    let available = false;
    const fetchImpl = async () => { calls++; return ok(available ? [item("x")] : []); };
    await fetchMeta({ ids: ["x"], key: "k", store, fetchImpl, sleep: noSleep, now: t0 });
    expect(store.since(0).rows["x"]).toMatchObject({ unavailable: true });

    await fetchMeta({ ids: ["x"], key: "k", store, fetchImpl, sleep: noSleep, now: t0 + RECHECK_AFTER_SEC - 10 });
    expect(calls).toBe(1); // まだ期間内

    available = true;
    await fetchMeta({ ids: ["x"], key: "k", store, fetchImpl, sleep: noSleep, now: t0 + RECHECK_AFTER_SEC + 10 });
    expect(calls).toBe(2);
    expect(store.since(0).rows["x"]).toMatchObject({ durationSec: 60 });
    expect(store.since(0).rows["x"]?.unavailable).toBeUndefined();
  });
});
