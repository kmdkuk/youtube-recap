import "./style.css";
import { drawBars, drawCalendar, drawHeatmap, drawStack } from "./charts";
import { dailyTotals, estimateWatchTimes, heatmapCounts, stackSeries, sumBy, type Bucket } from "./lib/estimate";
import { mergeHistories, parseHistory } from "./lib/parse";
import type { HistoryEntry, MetaMap, WatchedItem } from "./lib/types";

const app = document.getElementById("app")!;
app.innerHTML = `
<main>
  <h1>YouTube Recap</h1>
  <div class="drop" id="drop">
    <p>watch-history.json をここにドロップ、または選択（複数ファイル可。ブランドアカウント分などは追加でドロップすると合算されます）</p>
    <input type="file" id="files" accept=".json" multiple />
    <p class="note">ファイルはブラウザ内だけで処理され、外部には送信されません。動画の長さ・カテゴリは、アップロード後に <code>.env</code> の API キーを使ってバックグラウンドで取得されます（<code>data/meta.json</code> にキャッシュ）。meta.json を手動で一緒にドロップすることもできます。</p>
  </div>
  <p id="msg" class="note"></p>
  <div id="result" hidden>
    <div id="filters" class="filters"></div>
    <div class="stats" id="stats"></div>
    <h2>年間カレンダー
      <select id="calYear"></select>
      <select id="calMode"><option value="count">動画数</option><option value="hours">推定視聴時間</option></select>
    </h2>
    <div id="calendar"></div>
    <h2>視聴時間の推移
      <select id="stackBy"><option value="channel">チャンネル別</option><option value="category">カテゴリ別</option></select>
      <select id="stackBucket"><option value="day">日</option><option value="week">週</option><option value="month">月</option></select>
    </h2>
    <div id="stack"></div>
    <h2>時間帯 × 曜日 <select id="mode"><option value="count">動画数</option><option value="hours">推定視聴時間</option></select></h2>
    <div id="heat"></div>
    <h2>チャンネル別 視聴時間（上位）</h2><div id="byChannel"></div>
    <h2>カテゴリ別 視聴時間</h2><div id="byCategory"></div>
    <p class="note">視聴時間は「開いた動画を全編見た」前提の上限推定で、次の動画を開いた時刻で打ち切っています。</p>
  </div>
</main>`;

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
let history: HistoryEntry[] | null = null;
let meta: MetaMap = {};
const filter: { channel?: string; category?: string } = {};

const channelOf = (i: WatchedItem): string => {
  const m = meta[i.videoId];
  return m && !m.unavailable ? m.channelTitle : i.channel;
};

/** 現在の絞り込みを適用する。skip を指定すると、その軸の絞り込みは無視する（一覧を残して切替えやすくするため）。 */
const applyFilter = (xs: WatchedItem[], skip?: "channel" | "category"): WatchedItem[] =>
  xs.filter(
    (i) =>
      (skip === "channel" || !filter.channel || channelOf(i) === filter.channel) &&
      (skip === "category" || !filter.category || i.category === filter.category),
  );

/** 同じ項目をもう一度クリックすると解除 */
const toggle = (axis: "channel" | "category") => (key: string) => {
  if (filter[axis] === key) delete filter[axis];
  else filter[axis] = key;
  render();
};

async function load(files: FileList | File[]): Promise<void> {
  for (const f of Array.from(files)) {
    try {
      const json: unknown = JSON.parse(await f.text());
      if (Array.isArray(json)) history = mergeHistories(history ?? [], parseHistory(json));
      else meta = json as MetaMap;
    } catch (err) {
      $("msg").textContent = `${f.name}: ${(err as Error).message}`;
      return;
    }
  }
  render();
  if (history) void startBackgroundFetch(history);
}

let fetchNote = "";

/** サーバー(.env の API キー)にメタ情報取得をバックグラウンドで依頼し、進捗をポーリングして再描画する。 */
async function startBackgroundFetch(h: HistoryEntry[]): Promise<void> {
  try {
    const st0 = (await (await fetch("/api/meta/status")).json()) as { keyConfigured: boolean };
    if (!st0.keyConfigured) {
      fetchNote = "YOUTUBE_API_KEY が未設定です。.env に設定して再起動するか、meta.json を手動で読み込んでください。";
      return render();
    }
    await fetch("/api/meta/start", { method: "POST", body: JSON.stringify({ ids: [...new Set(h.map((e) => e.videoId))] }) });
    for (;;) {
      const st = (await (await fetch("/api/meta/status")).json()) as { running: boolean; done: number; total: number; error: string | null };
      meta = { ...meta, ...((await (await fetch("/api/meta")).json()) as MetaMap) };
      fetchNote = st.error ? `メタ情報の取得に失敗: ${st.error}` : st.running ? `メタ情報を取得中… ${st.done} / ${st.total}` : "";
      render();
      if (!st.running) return;
      await new Promise((r) => setTimeout(r, 2000));
    }
  } catch {
    fetchNote = ""; // API が無い環境（静的ビルドなど）では手動読込にフォールバック
    render();
  }
}

function render(): void {
  if (!history) return;
  const all = estimateWatchTimes(history, meta);
  const items = applyFilter(all);
  const known = items.filter((i) => i.watchSec !== null);
  const hours = known.reduce((s, i) => s + (i.watchSec ?? 0), 0) / 3600;
  $("msg").textContent = fetchNote || (Object.keys(meta).length === 0 ? "meta.json が未読込のため、視聴時間・カテゴリは表示されません。" : "");
  $("result").hidden = false;

  const chips = ([["channel", "チャンネル"], ["category", "カテゴリ"]] as const)
    .filter(([k]) => filter[k])
    .map(([k, label]) => `<button data-axis="${k}">${label}: ${filter[k]!.replace(/</g, "&lt;")} ×</button>`);
  $("filters").innerHTML = chips.length
    ? `絞り込み中: ${chips.join(" ")} <button data-axis="all">すべて解除</button>`
    : `<span class="note">グラフの棒・凡例をクリックすると、チャンネル／カテゴリで絞り込めます（もう一度クリックで解除）。</span>`;
  $("filters").querySelectorAll<HTMLButtonElement>("button").forEach((btn) => {
    btn.onclick = () => {
      if (btn.dataset.axis === "all") { delete filter.channel; delete filter.category; }
      else delete filter[btn.dataset.axis as "channel" | "category"];
      render();
    };
  });

  $("stats").innerHTML = [
    ["動画数", items.length.toLocaleString()],
    ["推定総視聴時間（上限）", `${hours.toFixed(1)} h`],
    ["メタ情報あり", `${known.length.toLocaleString()} / ${items.length.toLocaleString()}`],
  ].map(([k, v]) => `<div class="stat">${k}<b>${v}</b></div>`).join("");

  const years = [...new Set(all.map((i) => i.time.getFullYear()))].sort((a, b) => b - a);
  const yearSel = $<HTMLSelectElement>("calYear");
  if (yearSel.options.length !== years.length) {
    yearSel.innerHTML = years.map((y) => `<option value="${y}">${y}</option>`).join("");
  }
  const drawCal = () => {
    const weighted = $<HTMLSelectElement>("calMode").value === "hours";
    drawCalendar($("calendar"), dailyTotals(weighted ? known : items, weighted), Number(yearSel.value), weighted ? "h" : "本");
  };
  yearSel.onchange = drawCal;
  $("calMode").onchange = drawCal;
  drawCal();

  const drawStackChart = () => {
    const axis = $<HTMLSelectElement>("stackBy").value === "category" ? "category" : "channel";
    drawStack(
      $("stack"),
      stackSeries(items, axis === "category" ? (i) => i.category : channelOf, $<HTMLSelectElement>("stackBucket").value as Bucket),
      { selected: filter[axis], onSelect: toggle(axis) },
    );
  };
  $("stackBy").onchange = drawStackChart;
  $("stackBucket").onchange = drawStackChart;
  drawStackChart();

  const drawHeat = () => {
    const weighted = $<HTMLSelectElement>("mode").value === "hours";
    drawHeatmap($("heat"), heatmapCounts(items, weighted), weighted ? "h" : "本");
  };
  $("mode").onchange = drawHeat;
  drawHeat();

  // 一覧は自軸の絞り込みを外して表示し、別の項目へ切り替えやすくする
  drawBars($("byChannel"), sumBy(applyFilter(all, "channel").filter((i) => i.watchSec !== null), channelOf), 15,
    { selected: filter.channel, onSelect: toggle("channel") });
  drawBars($("byCategory"), sumBy(applyFilter(all, "category").filter((i) => i.watchSec !== null), (i) => i.category), 20,
    { selected: filter.category, onSelect: toggle("category") });
}

$<HTMLInputElement>("files").onchange = (e) => void load((e.target as HTMLInputElement).files ?? []);
const drop = $("drop");
drop.ondragover = (e) => { e.preventDefault(); drop.classList.add("over"); };
drop.ondragleave = () => drop.classList.remove("over");
drop.ondrop = (e) => { e.preventDefault(); drop.classList.remove("over"); void load(e.dataTransfer?.files ?? []); };
