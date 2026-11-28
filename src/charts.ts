import * as d3 from "d3";

const DAYS = ["日", "月", "火", "水", "木", "金", "土"];

export function drawHeatmap(el: HTMLElement, grid: number[][], unit: string): void {
  const cell = 30, left = 28, top = 20;
  const w = left + 24 * cell, h = top + 7 * cell;
  const max = d3.max(grid.flat()) ?? 1;
  const color = d3.scaleSequential(d3.interpolateYlOrRd).domain([0, max || 1]);
  const svg = d3.select(el).html("").append("svg").attr("viewBox", `0 0 ${w} ${h}`).attr("width", "100%");
  svg.selectAll("text.h").data(d3.range(24)).join("text").attr("class", "bar-label")
    .attr("x", (d) => left + d * cell + cell / 2).attr("y", 13).attr("text-anchor", "middle")
    .text((d) => (d % 3 === 0 ? d : ""));
  svg.selectAll("text.d").data(DAYS).join("text").attr("class", "bar-label")
    .attr("x", 0).attr("y", (_, i) => top + i * cell + cell / 2 + 4).text((d) => d);
  grid.forEach((row, day) => {
    svg.selectAll(`rect.r${day}`).data(row).join("rect")
      .attr("x", (_, hr) => left + hr * cell).attr("y", top + day * cell)
      .attr("width", cell - 2).attr("height", cell - 2).attr("rx", 3)
      .attr("fill", (v) => (v === 0 ? "rgba(128,128,128,.15)" : color(v)))
      .append("title").text((v, hr) => `${DAYS[day]}曜 ${hr}時: ${v.toFixed(1)} ${unit}`);
  });
}

export interface Select {
  selected?: string;
  onSelect?: (key: string) => void;
}

export function drawBars(el: HTMLElement, data: { key: string; hours: number }[], topN = 15, sel: Select = {}): void {
  const rows = data.slice(0, topN);
  const rowH = 24, left = 200, w = 720, h = rows.length * rowH + 8;
  const x = d3.scaleLinear().domain([0, d3.max(rows, (d) => d.hours) ?? 1]).range([0, w - left - 70]);
  const svg = d3.select(el).html("").append("svg").attr("viewBox", `0 0 ${w} ${h}`).attr("width", "100%");
  const g = svg.selectAll("g").data(rows).join("g").attr("transform", (_, i) => `translate(0,${i * rowH + 4})`)
    .style("cursor", "pointer").on("click", (_, d) => sel.onSelect?.(d.key));
  g.append("rect").attr("x", 0).attr("width", w).attr("height", rowH - 2).attr("fill", "transparent"); // クリック領域
  g.append("text").attr("class", "bar-label").attr("x", left - 6).attr("y", 14).attr("text-anchor", "end")
    .style("font-weight", (d) => (d.key === sel.selected ? "700" : "400"))
    .text((d) => (d.key.length > 24 ? d.key.slice(0, 23) + "…" : d.key));
  g.append("rect").attr("x", left).attr("height", rowH - 6).attr("rx", 3).attr("fill", "#d9381e")
    .attr("width", (d) => x(d.hours))
    .style("stroke", (d) => (d.key === sel.selected ? "var(--fg)" : "none")).style("stroke-width", 2);
  g.append("text").attr("class", "bar-label").attr("x", (d) => left + x(d.hours) + 6).attr("y", 14)
    .text((d) => `${d.hours.toFixed(1)} h`);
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
  const max = d3.max(days, (d) => d.v) || 1;
  const color = d3.scaleSequentialSqrt(d3.interpolateGreens).domain([0, max]);
  const svg = d3.select(el).html("").append("svg").attr("viewBox", `0 0 ${w} ${h}`).attr("width", "100%");
  const weekOf = (d: Date) => Math.floor((d.getTime() - start.getTime()) / (7 * 86400000));
  svg.selectAll("rect").data(days).join("rect")
    .attr("x", (d) => left + weekOf(d.date) * (cell + gap)).attr("y", (d) => top + d.date.getDay() * (cell + gap))
    .attr("width", cell).attr("height", cell).attr("rx", 2)
    .attr("fill", (d) => (d.v === 0 ? "rgba(128,128,128,.18)" : color(d.v)))
    .append("title").text((d) => `${d.key}: ${d.v.toFixed(unit === "h" ? 1 : 0)} ${unit}`);
  svg.selectAll("text.m").data(d3.range(12)).join("text").attr("class", "bar-label")
    .attr("x", (m) => left + weekOf(new Date(year, m, 1)) * (cell + gap)).attr("y", 12).text((m) => `${m + 1}月`);
  svg.selectAll("text.wd").data(["", "月", "", "水", "", "金", ""]).join("text").attr("class", "bar-label")
    .attr("x", 0).attr("y", (_, i) => top + i * (cell + gap) + cell - 2).text((d) => d);
}

/** 期間ごとの視聴時間の積み上げ棒グラフ（チャンネル別・カテゴリ別の遷移）。区切り線付き・クリックで絞り込み。 */
export function drawStack(
  el: HTMLElement,
  data: { keys: string[]; rows: Record<string, number | Date>[] },
  sel: Select = {},
): void {
  el.innerHTML = "";
  if (data.rows.length === 0) { el.textContent = "メタ情報の取得後に表示されます。"; return; }
  const w = 720, h = 300, m = { l: 40, r: 10, t: 10, b: 24 };
  const colors = d3.scaleOrdinal<string>().domain(data.keys).range([...d3.schemeTableau10.slice(0, 8), "#9aa0a6"]);
  const clickable = (k: string) => k !== "その他" && !!sel.onSelect;
  const stackFn = d3.stack<Record<string, number | Date>>().keys(data.keys).value((d, k) => d[k] as number);
  const series = stackFn(data.rows);
  const bw = (w - m.l - m.r) / data.rows.length;
  const gap = bw >= 6 ? 1 : 0;
  const x = d3.scaleTime().domain(d3.extent(data.rows, (d) => d.date as Date) as [Date, Date]).range([m.l, w - m.r - bw]);
  const y = d3.scaleLinear().domain([0, d3.max(series, (s) => d3.max(s, (d) => d[1])) || 1]).nice().range([h - m.b, m.t]);

  const legend = d3.select(el).append("div").attr("class", "legend");
  legend.selectAll("span").data(data.keys).join("span")
    .style("cursor", (k) => (clickable(k) ? "pointer" : "default"))
    .style("font-weight", (k) => (k === sel.selected ? "700" : "400"))
    .html((k) => `<i style="background:${colors(k)}"></i>${k}`)
    .on("click", (_, k) => clickable(k) && sel.onSelect?.(k));

  const svg = d3.select(el).append("svg").attr("viewBox", `0 0 ${w} ${h}`).attr("width", "100%");
  const layer = svg.selectAll("g.s").data(series).join("g").attr("class", "s").attr("fill", (s) => colors(s.key));
  layer.selectAll("rect").data((s) => s.map((d) => ({ key: s.key, d }))).join("rect")
    .attr("x", (r) => x(r.d.data.date as Date)).attr("width", Math.max(bw - gap, 0.5))
    .attr("y", (r) => y(r.d[1])).attr("height", (r) => Math.max(y(r.d[0]) - y(r.d[1]), 0))
    // 区切り線（背景色の細い枠）。棒が細いときは付けない
    .style("stroke", bw >= 6 ? "var(--bg)" : "none").style("stroke-width", 0.75)
    .style("cursor", (r) => (clickable(r.key) ? "pointer" : "default"))
    .on("click", (_, r) => clickable(r.key) && sel.onSelect?.(r.key))
    .append("title").text((r) => {
      const dt = r.d.data.date as Date;
      return `${dt.getFullYear()}-${dt.getMonth() + 1}-${dt.getDate()}  ${r.key}: ${(r.d[1] - r.d[0]).toFixed(2)} h`;
    });
  svg.append("g").attr("class", "tick").attr("transform", `translate(0,${h - m.b})`).call(d3.axisBottom(x).ticks(8));
  svg.append("g").attr("class", "tick").attr("transform", `translate(${m.l},0)`).call(d3.axisLeft(y).ticks(5));
  svg.append("text").attr("class", "bar-label").attr("x", 4).attr("y", 10).text("h");
}
