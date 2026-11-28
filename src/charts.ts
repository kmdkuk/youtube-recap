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

export function drawBars(el: HTMLElement, data: { key: string; hours: number }[], topN = 15): void {
  const rows = data.slice(0, topN);
  const rowH = 24, left = 200, w = 720, h = rows.length * rowH + 8;
  const x = d3.scaleLinear().domain([0, d3.max(rows, (d) => d.hours) ?? 1]).range([0, w - left - 70]);
  const svg = d3.select(el).html("").append("svg").attr("viewBox", `0 0 ${w} ${h}`).attr("width", "100%");
  const g = svg.selectAll("g").data(rows).join("g").attr("transform", (_, i) => `translate(0,${i * rowH + 4})`);
  g.append("text").attr("class", "bar-label").attr("x", left - 6).attr("y", 14).attr("text-anchor", "end")
    .text((d) => (d.key.length > 24 ? d.key.slice(0, 23) + "…" : d.key));
  g.append("rect").attr("x", left).attr("height", rowH - 6).attr("rx", 3).attr("fill", "#d9381e").attr("width", (d) => x(d.hours));
  g.append("text").attr("class", "bar-label").attr("x", (d) => left + x(d.hours) + 6).attr("y", 14)
    .text((d) => `${d.hours.toFixed(1)} h`);
}
