import "./style.css";
import { drawBars, drawCalendar, drawHeatmap, drawStack } from "./charts";
import { dailyTotals, estimateWatchTimes, heatmapCounts, stackSeries, sumBy, type Bucket } from "./lib/estimate";
import { estimateKey, LONG_GAP_SEC, listUnavailable, type Neighbor } from "./lib/unavailable";
import { mergeHistories, parseHistory } from "./lib/parse";
import type { HistoryEntry, MetaMap, WatchedItem } from "./lib/types";

const app = document.getElementById("app")!;
app.innerHTML = `
<main>
  <h1>YouTube Recap</h1>
  <div class="drop" id="drop">
    <p>watch-history.json をここにドロップ、または選択（複数ファイル可。ブランドアカウント分などは追加でドロップすると、ファイルごとに集計しつつ全体にも合算されます。同名のファイルは置き換え）</p>
    <input type="file" id="files" accept=".json" multiple />
    <p class="note">ファイルはブラウザ内だけで処理され、外部には送信されません。動画の長さ・カテゴリは、アップロード後に <code>.env</code> の API キーを使ってバックグラウンドで取得されます（<code>data/meta.json</code> にキャッシュ）。meta.json を手動で一緒にドロップすることもできます。</p>
  </div>
  <p id="msg" class="note"></p>
  <div id="result" hidden>
    <div class="views">
      表示するデータ <select id="viewSource"></select>
      期間 <select id="viewYear"></select>
    </div>
    <details open>
      <summary class="note">データ別 × 年別の一覧（セルをクリックでその範囲を表示）</summary>
      <div id="summary" class="tablewrap"></div>
    </details>
    <div id="filters" class="filters"></div>
    <div class="stats" id="stats"></div>
    <p class="note" id="unavail"></p>
    <details id="unavailDetails" hidden>
      <summary class="note" id="unavailSum"></summary>
      <div id="unavailTable" class="tablewrap"></div>
    </details>
    <h2>年間カレンダー
      <select id="calYear"></select>
      <select id="calMode"><option value="count">動画数</option><option value="hours">推定視聴時間</option></select>
    </h2>
    <div id="calendar"></div>
    <h2>視聴時間の推移
      <select id="stackBy"><option value="channel">チャンネル別</option><option value="category">カテゴリ別</option></select>
      <select id="stackBucket"><option value="day">日</option><option value="week">週</option><option value="month">月</option></select>
      <span class="btns"><button data-act="on" data-axis="stack">全ON</button><button data-act="off" data-axis="stack">全OFF</button></span>
    </h2>
    <div id="stack"></div>
    <h2>時間帯 × 曜日 <select id="mode"><option value="count">動画数</option><option value="hours">推定視聴時間</option></select></h2>
    <div id="heat"></div>
    <h2>チャンネル別 視聴時間（上位） <span class="btns"><button data-act="on" data-axis="channel">全ON</button><button data-act="off" data-axis="channel">全OFF</button></span></h2><div id="byChannel"></div><div id="byChannelMore" class="more"></div>
    <h2>カテゴリ別 視聴時間 <span class="btns"><button data-act="on" data-axis="category">全ON</button><button data-act="off" data-axis="category">全OFF</button></span></h2><div id="byCategory"></div><div id="byCategoryMore" class="more"></div>
    <p class="note">視聴時間は「開いた動画を全編見た」前提の上限推定で、次の動画を開いた時刻で打ち切っています（ライブ配信など長さが取れない動画は、次の動画までの間隔で最大 3 時間として推定）。</p>
  </div>
</main>`;

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
let history: HistoryEntry[] | null = null;
/** 読み込んだファイル名 → その履歴（重複判定のため合算は history に持つ） */
const sources = new Map<string, HistoryEntry[]>();
/** 表示範囲。source は ファイル名 or "all"、year は西暦 or "all" */
const view: { source: string; year: "all" | number } = { source: "all", year: "all" };
const meta: MetaMap = {};
/** 非表示（グレーアウト）にしている項目。空なら全部表示 */
const hidden = { channel: new Set<string>(), category: new Set<string>() };
type Axis = keyof typeof hidden;

const channelOf = (i: WatchedItem): string => {
  const m = meta[i.videoId];
  return m && !m.unavailable ? m.channelTitle : i.channel;
};
const categoryOf = (i: WatchedItem): string => i.category;
const keyFn: Record<Axis, (i: WatchedItem) => string> = { channel: channelOf, category: categoryOf };

/** 非表示の項目を除く。skip を指定すると、その軸は除外せず残す（グレーアウトした一覧を再度 ON にできるように） */
const applyFilter = (xs: WatchedItem[], skip?: Axis): WatchedItem[] =>
  xs.filter((i) => (skip === "channel" || !hidden.channel.has(channelOf(i))) && (skip === "category" || !hidden.category.has(categoryOf(i))));

/** クリックで ON/OFF。Shift+クリックは「これだけ表示」（もう一度で全表示に戻る） */
const toggle = (axis: Axis) => (key: string, solo: boolean) => {
  const set = hidden[axis];
  if (solo && history) {
    const all = [...new Set(estimateWatchTimes(history, meta).map(keyFn[axis]))];
    const onlyThis = set.size === all.length - 1 && !set.has(key);
    set.clear();
    if (!onlyThis) all.filter((k) => k !== key).forEach((k) => set.add(k));
  } else if (set.has(key)) set.delete(key);
  else set.add(key);
  render();
};

function setAll(axis: Axis, on: boolean): void {
  hidden[axis].clear();
  if (!on && history) estimateWatchTimes(history, meta).forEach((i) => hidden[axis].add(keyFn[axis](i)));
  render();
}

async function load(files: FileList | File[]): Promise<void> {
  for (const f of Array.from(files)) {
    try {
      const json: unknown = JSON.parse(await f.text());
      if (Array.isArray(json)) {
        sources.set(f.name, parseHistory(json, f.name));
        history = mergeHistories(...sources.values()); // 重複（同一動画・同一時刻）は先に読んだファイルに付く
      }
      else { Object.assign(meta, json as MetaMap); metaRev++; } // 手動で読み込んだ meta.json は取り込み済みの分に重ねる
    } catch (err) {
      $("msg").textContent = `${f.name}: ${(err as Error).message}`;
      return;
    }
  }
  render();
  if (history) void startBackgroundFetch(history);
}

let fetchNote = "";

let rev = 0; // サーバーから取り込み済みの rev（差分取得用）
let metaRev = 0; // meta が更新されるたびに増える。一覧のキャッシュ無効化に使う
let polling = false;
let dirty = false; // ポーリング中に追加の取得を依頼したとき、ループが終わらないようにする

/** rev より新しい行だけ取り込む（毎回全件は取らない） */
async function pull(): Promise<void> {
  const r = (await (await fetch(`/api/meta/since?rev=${rev}`)).json()) as { rev: number; rows: MetaMap };
  if (r.rev !== rev) metaRev++;
  rev = r.rev;
  Object.assign(meta, r.rows);
}

/**
 * サーバー(SQLite + .env の API キー)からメタ情報を取り込む。
 * 保存済みの分は先に差分取得で反映し、キーがあれば未取得の分をバックグラウンド取得して、進捗に応じて再描画する。
 * ポーリングは 1 本だけ。取得中に追加のファイルを読み込んだ場合は、サーバー側のキューに積んで同じループで追う。
 */
async function startBackgroundFetch(h: HistoryEntry[]): Promise<void> {
  try {
    await pull(); // 保存済みの分
    fetchNote = "";
    render();
    const st0 = (await (await fetch("/api/meta/status")).json()) as { keyConfigured: boolean };
    const ids = [...new Set(h.map((e) => e.videoId))];
    if (!st0.keyConfigured) {
      if (ids.some((id) => !meta[id])) fetchNote = "未取得の動画があります。.env に YOUTUBE_API_KEY を設定して再起動すると、取得を続けられます。";
      return render();
    }
    await fetch("/api/meta/start", { method: "POST", body: JSON.stringify({ ids }) });
    if (polling) { dirty = true; return; }
    polling = true;
    try {
      for (;;) {
        const st = (await (await fetch("/api/meta/status")).json()) as { running: boolean; done: number; total: number; error: string | null };
        await pull();
        fetchNote = st.error ? `メタ情報の取得に失敗: ${st.error}` : st.running ? `メタ情報を取得中… ${st.done} / ${st.total}` : "";
        render();
        if (!st.running && !dirty) return;
        dirty = false;
        await new Promise((r) => setTimeout(r, 2000));
      }
    } finally {
      polling = false;
    }
  } catch {
    fetchNote = ""; // API が無い環境（静的ビルドなど）では手動読込にフォールバック
    render();
  }
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
let unavailKey = "";
type SortKey = "time" | "count" | "length" | "title" | "channel";
let unavailSort: { key: SortKey; dir: 1 | -1 } = { key: "time", dir: -1 };

/** 取得できなかった動画の一覧（履歴に残っているタイトル・チャンネルと、探すためのリンク付き） */
function renderUnavailable(h: HistoryEntry[]): void {
  const rows = listUnavailable(h, meta);
  const details = $("unavailDetails");
  details.hidden = rows.length === 0;
  const key = `${rows.length}|${h.length}|${metaRev}|${unavailSort.key}|${unavailSort.dir}`;
  if (rows.length === 0 || key === unavailKey) return; // 取得中の再描画で開閉状態やスクロールを乱さない
  unavailKey = key;
  const withTitle = rows.filter((r) => r.title).length;
  const withChannel = rows.filter((r) => r.channel).length;
  const pct = (n: number) => ((n / rows.length) * 100).toFixed(0);
  $("unavailSum").textContent = `一覧を開く（履歴にタイトルが残っている: ${withTitle} 本 (${pct(withTitle)}%)、チャンネル名が残っている: ${withChannel} 本 (${pct(withChannel)}%)）`;
  const LIMIT = 500;
  const gap = (s: number) => (s < 90 ? `${Math.round(s)}秒` : s < 5400 ? `${Math.round(s / 60)}分` : s < 129600 ? `${Math.round(s / 3600)}時間` : `${Math.round(s / 86400)}日`);
  const dur = (s: number) => (s < 60 ? `${Math.round(s)}秒` : s < 3600 ? `${Math.floor(s / 60)}分${String(Math.round(s % 60)).padStart(2, "0")}秒` : `${Math.floor(s / 3600)}時間${Math.round((s % 3600) / 60)}分`);
  const est = (r: (typeof rows)[number]) => {
    const e = r.estimate;
    if (e.upperSec === null) return "—";
    if (e.upperSec > LONG_GAP_SEC) return `<span class="note">3時間以上空き（不明）</span>`;
    const main = e.chained && e.fromPrevEndSec !== null ? e.fromPrevEndSec : e.upperSec;
    const sub = [
      e.chained && e.fromPrevEndSec !== null ? "連続再生っぽい" : `上限 ${dur(e.upperSec)}`,
      e.chained || e.fromPrevEndSec === null ? "" : `前の終了から ${dur(e.fromPrevEndSec)}`,
    ].filter(Boolean).join(" / ");
    return `<div>${e.chained && e.fromPrevEndSec !== null ? "約" : "最大"} ${dur(main)}</div><div class="note">${sub}</div>`;
  };
  const near = (n: Neighbor | null, dir: "前" | "後") =>
    n
      ? `<div>${n.title ? esc(n.title) : `<span class="note">（タイトル不明）</span>`}</div><div class="note">${n.channel ? esc(n.channel) + " · " : ""}${gap(n.gapSec)}${dir}</div>`
      : "—";
  // 並べ替え。推定の長さが不明な行は、昇順・降順どちらでも末尾に置く
  const val = (r: (typeof rows)[number]): number | null =>
    unavailSort.key === "time" ? r.lastTime.getTime()
      : unavailSort.key === "count" ? r.count
      : unavailSort.key === "title" ? (r.title ? 1 : 0) // 履歴に残っている(1)かどうか
      : unavailSort.key === "channel" ? (r.channel ? 1 : 0)
      : estimateKey(r.estimate);
  rows.sort((a, b) => {
    const [x, y] = [val(a), val(b)];
    if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1;
    // 同値のときは新しい視聴を上に（「残っている」でまとめた中も新しい順になる）
    return (x - y) * unavailSort.dir || b.lastTime.getTime() - a.lastTime.getTime();
  });
  const th = (k: SortKey, label: string, title = "") =>
    `<th class="sortable" data-sort="${k}"${title ? ` title="${title}"` : ""}>${label}${unavailSort.key === k ? (unavailSort.dir === 1 ? " ▲" : " ▼") : ""}</th>`;
  const body = rows.slice(0, LIMIT).map((r) => {
    const watch = `https://www.youtube.com/watch?v=${encodeURIComponent(r.videoId)}`;
    const wayback = `https://web.archive.org/web/2/${watch}`;
    const ch = r.channel ? (r.channelUrl ? `<a href="${esc(r.channelUrl)}" target="_blank" rel="noopener noreferrer">${esc(r.channel)}</a>` : esc(r.channel)) : "—";
    return `<tr><td>${r.lastTime.toLocaleDateString("ja-JP")}</td><td>${r.count}</td><td>${r.title ? esc(r.title) : "—"}</td><td>${ch}</td><td>${near(r.prev, "前")}</td><td>${near(r.next, "後")}</td><td>${est(r)}</td>`
      + `<td><a href="${watch}" target="_blank" rel="noopener noreferrer">YouTube</a> · <a href="${wayback}" target="_blank" rel="noopener noreferrer">Wayback</a></td></tr>`;
  }).join("");
  $("unavailTable").innerHTML = `<table><thead><tr>${th("time", "最終視聴")}${th("count", "回数")}${th("title", "タイトル", "履歴に残っているものを上に（もう一度押すと残っていないものを上に）")}${th("channel", "チャンネル", "履歴に残っているものを上に（もう一度押すと残っていないものを上に）")}<th>直前に見た動画</th><th>直後に見た動画</th>${th("length", "推定の長さ", "直前の視聴時刻＋動画の長さ（連続再生なら終了時刻）と、直後の視聴時刻の差から推測。長時間空いていると当てになりません")}<th>探す</th></tr></thead><tbody>${body}</tbody></table>`
    + (rows.length > LIMIT ? `<p class="note">新しい順に ${LIMIT} 件まで表示（全 ${rows.length} 件）。</p>` : "");
}

$("unavailTable").addEventListener("click", (e) => {
  const th = (e.target as HTMLElement).closest<HTMLElement>("th[data-sort]");
  if (!th || !history) return;
  const k = th.dataset.sort as SortKey;
  // 同じ列をもう一度押すと昇順・降順を反転。新しい列は降順（大きい順）から
  unavailSort = unavailSort.key === k ? { key: k, dir: (unavailSort.dir * -1) as 1 | -1 } : { key: k, dir: -1 };
  renderUnavailable(history);
});

/** 一覧に出す件数。「もっと見る」で増やせる */
const DEFAULT_LIMIT: Record<Axis, number> = { channel: 15, category: 20 };
const limits: Record<Axis, number> = { ...DEFAULT_LIMIT };
const STEP: Record<Axis, number> = { channel: 15, category: 10 };
const MAX_ROWS = 500; // 描画が重くならないための上限

function renderMore(axis: Axis, id: string, shown: number, total: number): void {
  const el = $(id);
  const cap = Math.min(total, MAX_ROWS);
  const btns: string[] = [];
  if (shown < cap) {
    btns.push(`<button data-more="${axis}" data-n="${STEP[axis]}">もっと見る（+${Math.min(STEP[axis], cap - shown)}）</button>`);
    btns.push(`<button data-more="${axis}" data-n="all">すべて表示</button>`);
  }
  if (shown > DEFAULT_LIMIT[axis]) btns.push(`<button data-more="${axis}" data-n="reset">折りたたむ</button>`);
  el.innerHTML = total === 0 ? "" : `<span class="note">${shown} / ${total.toLocaleString()} 件${total > MAX_ROWS ? `（表示は最大 ${MAX_ROWS} 件）` : ""}</span> ${btns.join(" ")}`;
}
document.addEventListener("click", (e) => {
  const b = (e.target as HTMLElement).closest<HTMLButtonElement>("button[data-more]");
  if (!b) return;
  const axis = b.dataset.more as Axis;
  const n = b.dataset.n!;
  limits[axis] = n === "all" ? MAX_ROWS : n === "reset" ? DEFAULT_LIMIT[axis] : limits[axis] + Number(n);
  render();
});

/** 推移グラフで現在選んでいる軸（チャンネル別／カテゴリ別） */
const stackAxis = (): Axis => ($<HTMLSelectElement>("stackBy").value === "category" ? "category" : "channel");

const inView = (i: WatchedItem): boolean =>
  (view.source === "all" || i.source === view.source) && (view.year === "all" || i.time.getFullYear() === view.year);

/** セレクトの選択肢を現在のデータに合わせ、存在しない選択は「すべて」に戻す */
function syncView(all: WatchedItem[]): void {
  const years = [...new Set(all.map((i) => i.time.getFullYear()))].sort((a, b) => b - a);
  if (view.source !== "all" && !sources.has(view.source)) view.source = "all";
  if (view.year !== "all" && !years.includes(view.year)) view.year = "all";
  const fill = (id: string, opts: [string, string][], value: string) => {
    const sel = $<HTMLSelectElement>(id);
    const sig = opts.map(([v]) => v).join("\u0000");
    if (sel.dataset.sig !== sig) {
      sel.innerHTML = opts.map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`).join("");
      sel.dataset.sig = sig;
    }
    sel.value = value;
  };
  fill("viewSource", [["all", "すべて合算"], ...[...sources.keys()].map((n): [string, string] => [n, n])], view.source);
  fill("viewYear", [["all", "全期間"], ...years.map((y): [string, string] => [String(y), `${y}年`])], String(view.year));
}
$("viewSource").onchange = () => { view.source = $<HTMLSelectElement>("viewSource").value; render(); };
$("viewYear").onchange = () => {
  const v = $<HTMLSelectElement>("viewYear").value;
  view.year = v === "all" ? "all" : Number(v);
  render();
};

/** データ（ファイル）別 × 年別の集計表。セルのクリックで表示範囲を切り替える */
function renderSummary(all: WatchedItem[]): void {
  const acc = new Map<string, { count: number; sec: number }>();
  const add = (k: string, i: WatchedItem) => {
    const a = acc.get(k) ?? { count: 0, sec: 0 };
    a.count++;
    a.sec += i.watchSec ?? 0;
    acc.set(k, a);
  };
  for (const i of all) {
    const y = i.time.getFullYear();
    for (const s of i.source ? ["all", i.source] : ["all"]) { add(`${s}|all`, i); add(`${s}|${y}`, i); }
  }
  const years = [...new Set(all.map((i) => i.time.getFullYear()))].sort((a, b) => b - a);
  const cols = ["all", ...sources.keys()];
  const head = cols.map((c) => c === "all" ? "<th>すべて合算</th>"
    : `<th>${esc(c)} <button class="x" data-remove="${esc(c)}" title="このファイルを外す">✕</button></th>`).join("");
  const row = (y: "all" | number) => `<tr><th>${y === "all" ? "全期間" : `${y}年`}</th>${cols.map((c) => {
    const a = acc.get(`${c}|${y}`);
    const sel = view.source === c && view.year === y ? " class=\"sel\"" : "";
    const body = a ? `${a.sec > 0 ? `<div>${(a.sec / 3600).toFixed(1)} h</div>` : ""}<div class="note">${a.count.toLocaleString()} 本</div>` : "—";
    return `<td${sel} data-source="${esc(c)}" data-year="${y}">${body}</td>`;
  }).join("")}</tr>`;
  $("summary").innerHTML = `<table class="sum"><thead><tr><th></th>${head}</tr></thead><tbody>${["all" as const, ...years].map(row).join("")}</tbody></table>`;
}
$("summary").addEventListener("click", (e) => {
  const t = e.target as HTMLElement;
  const rm = t.closest<HTMLElement>("[data-remove]");
  if (rm) {
    sources.delete(rm.dataset.remove!);
    history = sources.size ? mergeHistories(...sources.values()) : null;
    if (!history) $("result").hidden = true;
    else render();
    return;
  }
  const td = t.closest<HTMLElement>("td[data-source]");
  if (!td) return;
  view.source = td.dataset.source!;
  view.year = td.dataset.year === "all" ? "all" : Number(td.dataset.year);
  render();
});

function render(): void {
  if (!history) return;
  const all = estimateWatchTimes(history, meta); // 時間の補正は全ファイルを合わせた時系列で行う（ファイルを分けても合計が一致する）
  syncView(all);
  renderSummary(all);
  const base = all.filter(inView);
  const items = applyFilter(base);
  const known = items.filter((i) => i.watchSec !== null);
  const hours = known.reduce((s, i) => s + (i.watchSec ?? 0), 0) / 3600;
  $("msg").textContent = fetchNote || (Object.keys(meta).length === 0 ? "meta.json が未読込のため、視聴時間・カテゴリは表示されません。" : "");
  $("result").hidden = false;

  const nHidden = hidden.channel.size + hidden.category.size;
  $("filters").innerHTML = `<span class="note">凡例・棒をクリックで表示 ON/OFF（グレー＝非表示）。Shift+クリックで「これだけ表示」。${
    nHidden ? ` 非表示: チャンネル ${hidden.channel.size} / カテゴリ ${hidden.category.size}` : ""}</span>${
    nHidden ? ` <button id="resetAll">すべて ON に戻す</button>` : ""}`;
  const reset = document.getElementById("resetAll");
  if (reset) reset.onclick = () => { hidden.channel.clear(); hidden.category.clear(); render(); };

  $("stats").innerHTML = [
    ["動画数", items.length.toLocaleString()],
    ["推定総視聴時間（上限）", `${hours.toFixed(1)} h`],
    ["メタ情報あり", `${known.length.toLocaleString()} / ${items.length.toLocaleString()}`],
  ].map(([k, v]) => `<div class="stat">${k}<b>${v}</b></div>`).join("");

  // 削除・非公開などで取得できなかった動画（重複を除いた動画数ベース。絞り込みの影響は受けない）
  const ids = new Set(history.map((e) => e.videoId));
  const nUnavail = [...ids].filter((id) => meta[id]?.unavailable).length;
  $("unavail").textContent = nUnavail
    ? `※ 削除・非公開などで情報を取得できなかった動画: ${nUnavail.toLocaleString()} 本（${((nUnavail / ids.size) * 100).toFixed(1)}%）。視聴時間・カテゴリの集計には含まれません。`
    : "";

  renderUnavailable(history);

  const years = [...new Set(all.map((i) => i.time.getFullYear()))].sort((a, b) => b - a);
  const yearSel = $<HTMLSelectElement>("calYear");
  if (yearSel.options.length !== years.length) {
    yearSel.innerHTML = years.map((y) => `<option value="${y}">${y}</option>`).join("");
  }
  if (view.year !== "all") yearSel.value = String(view.year); // 期間を選んでいるときはカレンダーもその年
  const drawCal = () => {
    const weighted = $<HTMLSelectElement>("calMode").value === "hours";
    drawCalendar($("calendar"), dailyTotals(weighted ? known : items, weighted), Number(yearSel.value), weighted ? "h" : "本");
  };
  yearSel.onchange = drawCal;
  $("calMode").onchange = drawCal;
  drawCal();

  const drawStackChart = () => {
    const axis = stackAxis();
    const bucket = $<HTMLSelectElement>("stackBucket").value as Bucket;
    // 凡例・色・時間軸は全データから固定し、非表示分だけ棒を縮める（絞り込んでも見た目が安定する）
    drawStack($("stack"), stackSeries(items, keyFn[axis], bucket, 8, base), { hidden: hidden[axis], onToggle: toggle(axis) }, `${axis}|${bucket}`);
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

  // 一覧は自軸の非表示を外して表示し、グレーアウトした項目を再度 ON にできるようにする
  const list = (axis: Axis, id: string) => {
    const data = sumBy(applyFilter(base, axis).filter((i) => i.watchSec !== null), keyFn[axis]);
    const shown = Math.min(limits[axis], data.length, MAX_ROWS);
    drawBars($(id), data, shown, { hidden: hidden[axis], onToggle: toggle(axis) });
    renderMore(axis, `${id}More`, shown, data.length);
  };
  list("channel", "byChannel");
  list("category", "byCategory");
}

$("result").addEventListener("click", (e) => {
  const btn = (e.target as HTMLElement).closest<HTMLButtonElement>("button[data-act]");
  if (!btn) return;
  const axis = btn.dataset.axis === "stack" ? stackAxis() : (btn.dataset.axis as Axis);
  setAll(axis, btn.dataset.act === "on");
});

$<HTMLInputElement>("files").onchange = (e) => void load((e.target as HTMLInputElement).files ?? []);
const drop = $("drop");
drop.ondragover = (e) => { e.preventDefault(); drop.classList.add("over"); };
drop.ondragleave = () => drop.classList.remove("over");
drop.ondrop = (e) => { e.preventDefault(); drop.classList.remove("over"); void load(e.dataTransfer?.files ?? []); };
