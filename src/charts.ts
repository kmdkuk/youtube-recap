import * as d3 from "d3";

const DAYS = ["日", "月", "火", "水", "木", "金", "土"];
/** 切替アニメーションの長さ(ms) */
const T = 300;
const GREY = "#9aa0a6";

/** クリックで ON/OFF を切り替える対象（OFF はグレーアウト）。solo=true は Shift+クリック */
export interface Toggle {
  hidden?: Set<string>;
  onToggle?: (key: string, solo: boolean) => void;
}

// 描画関数はその場で更新するため、最新のコールバックを要素ごとに保持する
const current = new WeakMap<HTMLElement, Toggle>();

/** 構造（寸法・軸など）が変わるときだけ作り直す。同じなら既存 DOM を残してアニメーション更新する */
function fresh(el: HTMLElement, sig: string): boolean {
  if (el.dataset.sig === sig && el.querySelector("svg")) return false;
  el.innerHTML = "";
  el.dataset.sig = sig;
  return true;
}

interface Cell { day: number; hr: number; v: number }

export function drawHeatmap(el: HTMLElement, grid: number[][], unit: string): void {
  const cell = 30, left = 28, top = 20;
  const w = left + 24 * cell, h = top + 7 * cell;
  const isNew = fresh(el, "heat");
  const flat: Cell[] = grid.flatMap((row, day) => row.map((v, hr) => ({ day, hr, v })));
  const color = d3.scaleSequential(d3.interpolateYlOrRd).domain([0, d3.max(flat, (c) => c.v) || 1]);
  const fill = (c: Cell) => (c.v === 0 ? "rgba(128,128,128,.15)" : color(c.v));

  let svg = d3.select(el).select<SVGSVGElement>("svg");
  if (isNew) {
    svg = d3.select(el).append("svg").attr("viewBox", `0 0 ${w} ${h}`).attr("width", "100%");
    svg.selectAll("text.h").data(d3.range(24)).join("text").attr("class", "bar-label")
      .attr("x", (d) => left + d * cell + cell / 2).attr("y", 13).attr("text-anchor", "middle")
      .text((d) => (d % 3 === 0 ? d : ""));
    svg.selectAll("text.d").data(DAYS).join("text").attr("class", "bar-label")
      .attr("x", 0).attr("y", (_, i) => top + i * cell + cell / 2 + 4).text((d) => d);
  }
  svg.selectAll<SVGRectElement, Cell>("rect.c").data(flat, (c) => c.day * 24 + c.hr).join(
    (enter) => enter.append("rect").attr("class", "c")
      .attr("x", (c) => left + c.hr * cell).attr("y", (c) => top + c.day * cell)
      .attr("width", cell - 2).attr("height", cell - 2).attr("rx", 3).attr("fill", fill),
    (update) => update.call((u) => u.transition().duration(T).attr("fill", fill)),
  ).selectAll("title").data((c) => [c]).join("title")
    .text((c) => `${DAYS[c.day]}曜 ${c.hr}時: ${c.v.toFixed(1)} ${unit}`);
}

export interface BarRow { key: string; hours: number }

/** 横棒グラフ。OFF の項目はグレーで残し、クリックで再度 ON にできる */
export function drawBars(el: HTMLElement, data: BarRow[], topN = 15, tg: Toggle = {}): void {
  current.set(el, tg);
  const rows = data.slice(0, topN);
  const rowH = 24, left = 200, w = 720, h = rows.length * rowH + 8;
  const x = d3.scaleLinear().domain([0, d3.max(rows, (d) => d.hours) ?? 1]).range([0, w - left - 70]);
  const off = (k: string) => current.get(el)?.hidden?.has(k) ?? false;
  const pos = (_: BarRow, i: number) => `translate(0,${i * rowH + 4})`;
  const label = (k: string) => (k.length > 24 ? k.slice(0, 23) + "…" : k);

  const isNew = fresh(el, "bars");
  let svg = d3.select(el).select<SVGSVGElement>("svg");
  if (isNew) svg = d3.select(el).append("svg").attr("width", "100%");
  svg.attr("viewBox", `0 0 ${w} ${h}`);

  const g = svg.selectAll<SVGGElement, BarRow>("g.row").data(rows, (d) => d.key).join(
    (enter) => {
      const e = enter.append("g").attr("class", "row").attr("transform", pos).style("cursor", "pointer").style("opacity", 0);
      e.append("rect").attr("width", w).attr("height", rowH - 2).attr("fill", "transparent"); // クリック領域
      e.append("text").attr("class", "bar-label lab").attr("x", left - 6).attr("y", 14).attr("text-anchor", "end");
      e.append("rect").attr("class", "bar").attr("x", left).attr("height", rowH - 6).attr("rx", 3).attr("width", 0).attr("fill", "#d9381e");
      e.append("text").attr("class", "bar-label val").attr("y", 14).attr("x", left + 6);
      return e;
    },
    (update) => update,
    (exit) => exit.transition().duration(T).style("opacity", 0).remove(),
  );
  g.on("click", (ev: MouseEvent, d) => current.get(el)?.onToggle?.(d.key, ev.shiftKey));
  g.select<SVGTextElement>("text.lab").text((d) => label(d.key));
  g.transition().duration(T).attr("transform", pos).style("opacity", (d) => (off(d.key) ? 0.4 : 1));
  g.select<SVGRectElement>("rect.bar").transition().duration(T)
    .attr("width", (d) => x(d.hours)).attr("fill", (d) => (off(d.key) ? GREY : "#d9381e"));
  g.select<SVGTextElement>("text.val").text((d) => `${d.hours.toFixed(1)} h`)
    .transition().duration(T).attr("x", (d) => left + x(d.hours) + 6);
}

/** GitHub 風の 1 年カレンダーヒートマップ */
export function drawCalendar(el: HTMLElement, totals: Map<string, number>, year: number, unit: string): void {
  const cell = 13, gap = 3, left = 28, top = 20;
  const jan1 = new Date(year, 0, 1);
  const start = new Date(year, 0, 1 - jan1.getDay()); // 最初の日曜
  const end = new Date(year, 11, 31);
  const weeks = Math.ceil((end.getTime() - start.getTime()) / (7 * 86400000)) + 1;
  const w = left + weeks * (cell + gap), h = top + 7 * (cell + gap);
  const pad = (n: number) => String(n).padStart(2, "0");
  const days: { date: Date; key: string; v: number }[] = [];
  for (let d = new Date(jan1); d <= end; d.setDate(d.getDate() + 1)) {
    const key = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    days.push({ date: new Date(d), key, v: totals.get(key) ?? 0 });
  }
  type Day = (typeof days)[number];
  const color = d3.scaleSequentialSqrt(d3.interpolateGreens).domain([0, d3.max(days, (d) => d.v) || 1]);
  const fill = (d: Day) => (d.v === 0 ? "rgba(128,128,128,.18)" : color(d.v));
  const weekOf = (d: Date) => Math.floor((d.getTime() - start.getTime()) / (7 * 86400000));

  const isNew = fresh(el, `cal-${year}`);
  let svg = d3.select(el).select<SVGSVGElement>("svg");
  if (isNew) {
    svg = d3.select(el).append("svg").attr("viewBox", `0 0 ${w} ${h}`).attr("width", "100%");
    svg.selectAll("text.m").data(d3.range(12)).join("text").attr("class", "bar-label")
      .attr("x", (m) => left + weekOf(new Date(year, m, 1)) * (cell + gap)).attr("y", 12).text((m) => `${m + 1}月`);
    svg.selectAll("text.wd").data(["", "月", "", "水", "", "金", ""]).join("text").attr("class", "bar-label")
      .attr("x", 0).attr("y", (_, i) => top + i * (cell + gap) + cell - 2).text((d) => d);
  }
  svg.selectAll<SVGRectElement, Day>("rect.c").data(days, (d) => d.key).join(
    (enter) => enter.append("rect").attr("class", "c")
      .attr("x", (d) => left + weekOf(d.date) * (cell + gap)).attr("y", (d) => top + d.date.getDay() * (cell + gap))
      .attr("width", cell).attr("height", cell).attr("rx", 2).attr("fill", fill),
    (update) => update.call((u) => u.transition().duration(T).attr("fill", fill)),
  ).selectAll("title").data((d) => [d]).join("title")
    .text((d) => `${d.key}: ${d.v.toFixed(unit === "h" ? 1 : 0)} ${unit}`);
}

interface Seg { key: string; i: number; d: d3.SeriesPoint<Record<string, number | Date>> }

/**
 * 期間ごとの視聴時間の積み上げ棒グラフ（チャンネル別・カテゴリ別の遷移）。
 * 区切り線付き。凡例クリックで ON/OFF（グレーアウト）、棒・軸は滑らかに更新される。
 * sig は構造（軸・期間単位・キー）が変わったことを知らせるための識別子。
 */
export function drawStack(
  el: HTMLElement,
  data: { keys: string[]; rows: Record<string, number | Date>[] },
  tg: Toggle = {},
  sig = "",
): void {
  current.set(el, tg);
  if (data.rows.length === 0) { el.innerHTML = ""; el.dataset.sig = ""; el.textContent = "メタ情報の取得後に表示されます。"; return; }
  const w = 720, h = 300, m = { l: 40, r: 10, t: 10, b: 24 };
  const off = (k: string) => current.get(el)?.hidden?.has(k) ?? false;
  const clickable = (k: string) => k !== "その他";
  const colors = d3.scaleOrdinal<string>().domain(data.keys).range([...d3.schemeTableau10.slice(0, 8), GREY]);
  const series = d3.stack<Record<string, number | Date>>().keys(data.keys).value((d, k) => d[k] as number)(data.rows);
  const bw = (w - m.l - m.r) / data.rows.length;
  const gap = bw >= 6 ? 1 : 0;
  const x = d3.scaleTime().domain(d3.extent(data.rows, (d) => d.date as Date) as [Date, Date]).range([m.l, w - m.r - bw]);
  const y = d3.scaleLinear().domain([0, d3.max(series, (s) => d3.max(s, (d) => d[1])) || 1]).nice().range([h - m.b, m.t]);

  const rebuild = fresh(el, `stack|${sig}|${data.keys.join(",")}|${data.rows.length}`);
  if (rebuild) {
    d3.select(el).append("div").attr("class", "legend")
      .selectAll("span").data(data.keys).join("span")
      .style("cursor", (k) => (clickable(k) ? "pointer" : "default"))
      .html((k) => `<i style="background:${colors(k)}"></i>${k}`)
      .on("click", (ev: MouseEvent, k) => clickable(k) && current.get(el)?.onToggle?.(k, ev.shiftKey));
    const svg = d3.select(el).append("svg").attr("viewBox", `0 0 ${w} ${h}`).attr("width", "100%");
    svg.append("g").attr("class", "layers");
    svg.append("g").attr("class", "tick ax").attr("transform", `translate(0,${h - m.b})`);
    svg.append("g").attr("class", "tick ay").attr("transform", `translate(${m.l},0)`);
    svg.append("text").attr("class", "bar-label").attr("x", 4).attr("y", 10).text("h");
  }
  // 棒が非常に多いときはアニメーションを省いて軽くする
  const dur = rebuild || data.rows.length * data.keys.length > 6000 ? 0 : T;
  const root = d3.select(el);
  root.selectAll<HTMLSpanElement, string>(".legend span").transition().duration(T).style("opacity", (k) => (off(k) ? 0.35 : 1));
  const svg = root.select<SVGSVGElement>("svg");

  const layers = svg.select("g.layers").selectAll<SVGGElement, d3.Series<Record<string, number | Date>, string>>("g.s")
    .data(series, (s) => s.key).join("g").attr("class", "s").attr("fill", (s) => colors(s.key));
  const segs = layers.selectAll<SVGRectElement, Seg>("rect")
    .data((s) => s.map((d, i) => ({ key: s.key, i, d })), (r) => r.i).join(
      (enter) => enter.append("rect")
        .attr("x", (r) => x(r.d.data.date as Date)).attr("width", Math.max(bw - gap, 0.5))
        .attr("y", (r) => y(r.d[1])).attr("height", (r) => Math.max(y(r.d[0]) - y(r.d[1]), 0))
        // 区切り線（背景色の細い枠）。棒が細いときは付けない
        .style("stroke", bw >= 6 ? "var(--bg)" : "none").style("stroke-width", 0.75),
      (update) => update,
    );
  segs.style("cursor", (r) => (clickable(r.key) ? "pointer" : "default"))
    .on("click", (ev: MouseEvent, r) => clickable(r.key) && current.get(el)?.onToggle?.(r.key, ev.shiftKey));
  segs.transition().duration(dur).attr("y", (r) => y(r.d[1])).attr("height", (r) => Math.max(y(r.d[0]) - y(r.d[1]), 0));
  segs.selectAll("title").data((r) => [r]).join("title").text((r) => {
    const dt = r.d.data.date as Date;
    return `${dt.getFullYear()}-${dt.getMonth() + 1}-${dt.getDate()}  ${r.key}: ${(r.d[1] - r.d[0]).toFixed(2)} h`;
  });
  svg.select<SVGGElement>("g.ax").call(d3.axisBottom(x).ticks(8));
  svg.select<SVGGElement>("g.ay").transition().duration(dur).call(d3.axisLeft(y).ticks(5));
}
