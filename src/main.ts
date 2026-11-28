import "./style.css";
import { drawBars, drawHeatmap } from "./charts";
import { estimateWatchTimes, heatmapCounts, sumBy } from "./lib/estimate";
import { parseHistory } from "./lib/parse";
import type { HistoryEntry, MetaMap } from "./lib/types";

const app = document.getElementById("app")!;
app.innerHTML = `
<main>
  <h1>YouTube Recap</h1>
  <div class="drop" id="drop">
    <p>watch-history.json と meta.json（任意）をここにドロップ、または選択</p>
    <input type="file" id="files" accept=".json" multiple />
    <p class="note">ファイルはブラウザ内だけで処理され、外部には送信されません。meta.json は <code>npm run fetch-meta</code> で生成します。</p>
  </div>
  <p id="msg" class="note"></p>
  <div id="result" hidden>
    <div class="stats" id="stats"></div>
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

async function load(files: FileList | File[]): Promise<void> {
  for (const f of Array.from(files)) {
    try {
      const json: unknown = JSON.parse(await f.text());
      if (Array.isArray(json)) history = parseHistory(json);
      else meta = json as MetaMap;
    } catch (err) {
      $("msg").textContent = `${f.name}: ${(err as Error).message}`;
      return;
    }
  }
  render();
}

function render(): void {
  if (!history) return;
  const items = estimateWatchTimes(history, meta);
  const known = items.filter((i) => i.watchSec !== null);
  const hours = known.reduce((s, i) => s + (i.watchSec ?? 0), 0) / 3600;
  $("msg").textContent = Object.keys(meta).length === 0 ? "meta.json が未読込のため、視聴時間・カテゴリは表示されません。" : "";
  $("result").hidden = false;
  $("stats").innerHTML = [
    ["動画数", history.length.toLocaleString()],
    ["推定総視聴時間（上限）", `${hours.toFixed(1)} h`],
    ["メタ情報あり", `${known.length.toLocaleString()} / ${items.length.toLocaleString()}`],
  ].map(([k, v]) => `<div class="stat">${k}<b>${v}</b></div>`).join("");

  const drawHeat = () => {
    const weighted = $<HTMLSelectElement>("mode").value === "hours";
    drawHeatmap($("heat"), heatmapCounts(items, weighted), weighted ? "h" : "本");
  };
  $("mode").onchange = drawHeat;
  drawHeat();
  drawBars($("byChannel"), sumBy(known, (i) => meta[i.videoId]?.channelTitle ?? i.channel));
  drawBars($("byCategory"), sumBy(known, (i) => i.category), 20);
}

$<HTMLInputElement>("files").onchange = (e) => void load((e.target as HTMLInputElement).files ?? []);
const drop = $("drop");
drop.ondragover = (e) => { e.preventDefault(); drop.classList.add("over"); };
drop.ondragleave = () => drop.classList.remove("over");
drop.ondrop = (e) => { e.preventDefault(); drop.classList.remove("over"); void load(e.dataTransfer?.files ?? []); };
