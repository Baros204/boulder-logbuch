"use strict";
// Statistikseite. Nutzt data, SCALES, $ und todayStr aus app.js.

const SVG_NS = "http://www.w3.org/2000/svg";
const statState = { scale: null, grade: null, hideEasy: false };
const isEasy = (e) => e.tag === "warmup" || e.tag === "repeat";

// ---------- Hilfsfunktionen ----------
const fmt1 = (n) => n.toLocaleString("de-DE", { maximumFractionDigits: 1 });
const isTop = (e) => e.result !== "fail";

function parseDate(str) {
  const [y, m, d] = str.split("-").map(Number);
  return new Date(y, m - 1, d);
}
function fmtShort(date) {
  return date.toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit" }) + ".";
}
function fmtLong(date) {
  return date.toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric" });
}
// Montag der Woche
function weekStart(date) {
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d;
}
// ISO-Kalenderwoche
function isoWeek(date) {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7));
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  return Math.ceil(((d - yearStart) / 86400000 + 1) / 7);
}
function niceMax(v) {
  if (v <= 4) return 4;
  if (v <= 6) return 6;
  if (v <= 10) return 10;
  const step = Math.pow(10, Math.floor(Math.log10(v)));
  return Math.ceil(v / step) * step;
}
function tickStep(max) {
  if (max <= 6) return max <= 4 ? 1 : 2;
  if (max <= 10) return 2;
  return max / 5;
}
function el(name, attrs, parent) {
  const n = document.createElementNS(SVG_NS, name);
  for (const k in attrs) n.setAttribute(k, attrs[k]);
  if (parent) parent.appendChild(n);
  return n;
}
function makeTable(container, headers, rows) {
  const t = document.createElement("table");
  const tr = document.createElement("tr");
  headers.forEach(([h, num]) => {
    const th = document.createElement("th");
    th.textContent = h;
    if (num) th.className = "num";
    tr.appendChild(th);
  });
  t.appendChild(tr);
  rows.forEach((r) => {
    const row = document.createElement("tr");
    r.forEach((c, i) => {
      const td = document.createElement("td");
      td.textContent = c;
      if (headers[i][1]) td.className = "num";
      row.appendChild(td);
    });
    t.appendChild(row);
  });
  container.innerHTML = "";
  container.appendChild(t);
}

// Tooltip innerhalb eines .chart-Containers
function showTip(chart, x, y, lines) {
  let tip = chart.querySelector(".tip");
  if (!tip) {
    tip = document.createElement("div");
    tip.className = "tip";
    chart.appendChild(tip);
  }
  tip.innerHTML = "";
  lines.forEach((l, i) => {
    const div = document.createElement("div");
    div.textContent = l;
    if (i === 0) div.style.fontWeight = "700";
    tip.appendChild(div);
  });
  tip.hidden = false;
  // Am Rand nicht abschneiden
  const w = tip.offsetWidth;
  const cw = chart.clientWidth;
  const left = Math.max(w / 2, Math.min(cw - w / 2, x));
  tip.style.left = left + "px";
  tip.style.top = y + "px";
}
function hideTip(chart) {
  const tip = chart.querySelector(".tip");
  if (tip) tip.hidden = true;
}

// ---------- Hauptfunktion ----------
let statIdx = new Map(); // Projekt-Ketten für „Versuche bis zum Top“ über mehrere Tage

function renderStats() {
  statIdx = buildChainIndex(data.entries);
  renderGoals(); // extras.js
  // Schalter: Warm-ups und Wiederholungen aus der Statistik nehmen
  const hasEasy = data.entries.some(isEasy);
  const filterBox = $("statFilter");
  filterBox.innerHTML = "";
  filterBox.hidden = !hasEasy;
  if (hasEasy) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "chip small-chip" + (statState.hideEasy ? " selected" : "");
    b.textContent = (statState.hideEasy ? "✓ " : "") + "Ohne Warm-ups & Wiederholungen";
    b.onclick = () => { statState.hideEasy = !statState.hideEasy; renderStats(); };
    filterBox.appendChild(b);
  }
  const entries = statState.hideEasy && hasEasy ? data.entries.filter((e) => !isEasy(e)) : data.entries;

  // Skala: nur Skalen anbieten, in denen es Einträge gibt
  const usedScales = Object.keys(SCALES).filter((s) => entries.some((e) => e.scale === s));
  if (!statState.scale || !usedScales.includes(statState.scale)) {
    statState.scale = usedScales.includes(data.scale) ? data.scale : (usedScales[0] || data.scale);
  }
  const scaleBox = $("statScales");
  scaleBox.innerHTML = "";
  usedScales.forEach((s) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "chip small-chip" + (s === statState.scale ? " selected" : "");
    b.textContent = SCALES[s].name;
    b.onclick = () => { statState.scale = s; statState.grade = null; renderStats(); };
    scaleBox.appendChild(b);
  });
  $("statScaleBox").hidden = usedScales.length < 2;

  renderTiles(entries);
  const inScale = entries.filter((e) => e.scale === statState.scale);
  renderAttempts(inScale);
  renderFlash(inScale);
  renderWeeks(entries);
}

function renderTiles(entries) {
  const tops = entries.filter(isTop).length;
  const thisWeek = weekStart(new Date()).getTime();
  const weekTops = entries.filter((e) => isTop(e) && weekStart(parseDate(e.date)).getTime() === thisWeek).length;
  const tiles = [
    ["Routen", entries.length],
    ["Tops", tops],
    ["Tops diese Woche", weekTops],
  ];
  const box = $("statTiles");
  box.innerHTML = "";
  tiles.forEach(([label, value]) => {
    const t = document.createElement("div");
    t.className = "tile";
    t.innerHTML = '<div class="tile-label"></div><div class="tile-value"></div>';
    t.firstChild.textContent = label;
    t.lastChild.textContent = value.toLocaleString("de-DE");
    box.appendChild(t);
  });
}

// ---------- 1. Versuche bis zum Top pro Grad im Zeitverlauf ----------
function renderAttempts(inScale) {
  const grades = SCALES[statState.scale].grades;
  const tops = inScale.filter(isTop);
  const topGrades = grades.filter((g) => tops.some((e) => e.grade === g));

  const chart = $("chartAttempts");
  const chips = $("attGrades");
  chips.innerHTML = "";
  $("attTrend").innerHTML = "";

  if (!topGrades.length) {
    chart.innerHTML = '<p class="chart-empty">Noch keine Tops in dieser Skala.</p>';
    $("tblAttempts").innerHTML = "";
    return;
  }

  // Standard: der Grad mit den meisten Tops
  if (!statState.grade || !topGrades.includes(statState.grade)) {
    statState.grade = topGrades.reduce((best, g) =>
      tops.filter((e) => e.grade === g).length > tops.filter((e) => e.grade === best).length ? g : best);
  }
  topGrades.forEach((g) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "chip small-chip" + (g === statState.grade ? " selected" : "");
    b.textContent = g;
    b.onclick = () => { statState.grade = g; renderAttempts(inScale); };
    chips.appendChild(b);
  });

  const gTops = tops.filter((e) => e.grade === statState.grade)
    .sort((a, b) => (a.date === b.date ? a.ts - b.ts : (a.date < b.date ? -1 : 1)));

  // Fortschritt: frühe vs. späte Tops desselben Grades
  renderTrend(gTops);

  // Pro Trainingstag mitteln
  const byDay = new Map();
  gTops.forEach((e) => {
    if (!byDay.has(e.date)) byDay.set(e.date, []);
    byDay.get(e.date).push(attemptsToTop(e, statIdx));
  });
  const points = [...byDay.entries()].map(([date, arr]) => ({
    date: parseDate(date),
    y: arr.reduce((s, v) => s + v, 0) / arr.length,
    n: arr.length,
  }));

  lineChart(chart, points);

  makeTable($("tblAttempts"),
    [["Datum"], ["Tops", true], ["Ø Versuche", true]],
    [...points].reverse().map((p) => [fmtLong(p.date), p.n, fmt1(p.y)]));
}

function renderTrend(gTops) {
  const box = $("attTrend");
  const n = gTops.length;
  if (n < 2) {
    box.textContent = "Erst ein Top in diesem Grad – ab dem zweiten siehst du hier deinen Fortschritt.";
    return;
  }
  const k = Math.min(5, Math.floor(n / 2));
  const avg = (arr) => arr.reduce((s, e) => s + attemptsToTop(e, statIdx), 0) / arr.length;
  const early = avg(gTops.slice(0, k));
  const late = avg(gTops.slice(-k));
  const diff = late - early;
  const which = k === 1 ? "Erstes Top" : `Erste ${k} Tops`;
  const whichLate = k === 1 ? "letztes Top" : `letzte ${k} Tops`;

  box.innerHTML = "";
  const base = document.createElement("span");
  base.textContent = `${which}: Ø ${fmt1(early)} → ${whichLate}: Ø ${fmt1(late)} Versuche  `;
  const verdict = document.createElement("span");
  if (diff < -0.05) {
    verdict.className = "good";
    verdict.textContent = `↓ ${fmt1(-diff)} weniger`;
  } else if (diff > 0.05) {
    verdict.className = "neutral";
    verdict.textContent = `↑ ${fmt1(diff)} mehr`;
  } else {
    verdict.className = "neutral";
    verdict.textContent = "→ gleich";
  }
  box.append(base, verdict);
}

function lineChart(chart, points) {
  chart.innerHTML = "";
  const W = Math.max(280, chart.clientWidth || 320);
  const H = 200;
  const m = { l: 30, r: 34, t: 14, b: 26 };
  const pw = W - m.l - m.r;
  const ph = H - m.t - m.b;

  const maxY = niceMax(Math.max(...points.map((p) => p.y)));
  const step = tickStep(maxY);
  const t0 = points[0].date.getTime();
  const t1 = points[points.length - 1].date.getTime();
  const sx = (d) => (t1 === t0 ? m.l + pw / 2 : m.l + ((d.getTime() - t0) / (t1 - t0)) * pw);
  const sy = (v) => m.t + ph - (v / maxY) * ph;

  const svg = el("svg", { viewBox: `0 0 ${W} ${H}`, role: "img",
    "aria-label": `Ø Versuche bis zum Top im Grad ${statState.grade} über die Zeit` }, chart);

  // Gitter und y-Achse
  for (let v = 0; v <= maxY + 1e-9; v += step) {
    el("line", { x1: m.l, x2: m.l + pw, y1: sy(v), y2: sy(v),
      stroke: v === 0 ? "var(--axis)" : "var(--grid)", "stroke-width": 1 }, svg);
    const t = el("text", { x: m.l - 6, y: sy(v) + 4, "text-anchor": "end" }, svg);
    t.textContent = fmt1(v);
  }

  // x-Achse: erstes und letztes Datum (und Mitte, wenn Platz)
  const xTicks = points.length === 1 ? [points[0]] :
    (points.length > 2 && pw > 240 ? [points[0], points[Math.floor((points.length - 1) / 2)], points[points.length - 1]]
      : [points[0], points[points.length - 1]]);
  xTicks.forEach((p, i) => {
    const anchor = points.length === 1 ? "middle" : (i === 0 ? "start" : (i === xTicks.length - 1 ? "end" : "middle"));
    const t = el("text", { x: sx(p.date), y: H - 6, "text-anchor": anchor }, svg);
    t.textContent = fmtShort(p.date);
  });

  // Linie
  if (points.length > 1) {
    const d = points.map((p, i) => `${i ? "L" : "M"}${sx(p.date).toFixed(1)},${sy(p.y).toFixed(1)}`).join("");
    el("path", { d, fill: "none", stroke: "var(--series-1)", "stroke-width": 2,
      "stroke-linejoin": "round", "stroke-linecap": "round" }, svg);
  }
  // Punkte mit Ring in Flächenfarbe
  points.forEach((p) => {
    el("circle", { cx: sx(p.date), cy: sy(p.y), r: 4.5, fill: "var(--series-1)",
      stroke: "var(--chart-surface)", "stroke-width": 2 }, svg);
  });
  // Endwert direkt beschriften
  const last = points[points.length - 1];
  const endLabel = el("text", { x: sx(last.date) + 8, y: sy(last.y) + 4, class: "end-label" }, svg);
  endLabel.textContent = fmt1(last.y);

  // Hover / Tippen: Fadenkreuz am nächsten Punkt
  const cross = el("line", { y1: m.t, y2: m.t + ph, stroke: "var(--axis)", "stroke-width": 1, visibility: "hidden" }, svg);
  const focus = el("circle", { r: 6, fill: "var(--series-1)", stroke: "var(--chart-surface)", "stroke-width": 2, visibility: "hidden" }, svg);
  const hit = el("rect", { x: m.l - 10, y: 0, width: pw + 20, height: H, fill: "transparent" }, svg);

  const onMove = (ev) => {
    const rect = svg.getBoundingClientRect();
    const x = ((ev.clientX - rect.left) / rect.width) * W;
    let best = points[0];
    points.forEach((p) => { if (Math.abs(sx(p.date) - x) < Math.abs(sx(best.date) - x)) best = p; });
    const cx = sx(best.date), cy = sy(best.y);
    cross.setAttribute("x1", cx); cross.setAttribute("x2", cx); cross.setAttribute("visibility", "visible");
    focus.setAttribute("cx", cx); focus.setAttribute("cy", cy); focus.setAttribute("visibility", "visible");
    const scale = rect.width / W;
    showTip(chart, cx * scale, cy * scale, [
      fmtLong(best.date),
      `Ø ${fmt1(best.y)} Versuche`,
      best.n === 1 ? "1 Top" : `${best.n} Tops`,
    ]);
  };
  const onLeave = (ev) => {
    if (ev.pointerType === "touch") return; // auf dem Handy bleibt der Tooltip stehen
    cross.setAttribute("visibility", "hidden");
    focus.setAttribute("visibility", "hidden");
    hideTip(chart);
  };
  hit.addEventListener("pointermove", onMove);
  hit.addEventListener("pointerdown", onMove);
  hit.addEventListener("pointerleave", onLeave);
}

// ---------- 2. Flash-Quote pro Grad ----------
function renderFlash(inScale) {
  const chart = $("chartFlash");
  chart.innerHTML = "";
  const grades = SCALES[statState.scale].grades.filter((g) => inScale.some((e) => e.grade === g));
  if (!grades.length) {
    chart.innerHTML = '<p class="chart-empty">Noch keine Einträge in dieser Skala.</p>';
    $("tblFlash").innerHTML = "";
    return;
  }

  const rows = grades.map((g) => {
    const all = inScale.filter((e) => e.grade === g);
    const fl = all.filter((e) => e.result === "flash").length;
    return { g, n: all.length, fl, q: fl / all.length };
  });

  let active = null;
  rows.forEach((r) => {
    const row = document.createElement("div");
    row.className = "hbar-row";
    row.innerHTML = '<div class="hbar-name"></div><div class="hbar-track"><div class="hbar-fill"></div></div><div class="hbar-val"></div>';
    const name = row.querySelector(".hbar-name");
    name.textContent = r.g;
    const small = document.createElement("small");
    small.textContent = r.n === 1 ? "1 Route" : `${r.n} Routen`;
    name.appendChild(small);
    row.querySelector(".hbar-fill").style.width = (r.q * 100) + "%";
    row.querySelector(".hbar-val").textContent = Math.round(r.q * 100) + " %";

    const show = () => {
      if (active) active.classList.remove("active");
      active = row;
      row.classList.add("active");
      const track = row.querySelector(".hbar-track");
      const x = track.offsetLeft + Math.max(track.offsetWidth * r.q, 8);
      showTip(chart, x, row.offsetTop + 4, [
        `Grad ${r.g}`,
        `${r.fl} von ${r.n} geflasht`,
      ]);
    };
    row.addEventListener("pointerenter", show);
    row.addEventListener("pointerdown", show);
    row.addEventListener("pointerleave", (ev) => { if (ev.pointerType === "touch") return; row.classList.remove("active"); hideTip(chart); });
    chart.appendChild(row);
  });

  makeTable($("tblFlash"),
    [["Grad"], ["Routen", true], ["Flashes", true], ["Quote", true]],
    rows.map((r) => [r.g, r.n, r.fl, Math.round(r.q * 100) + " %"]));
}

// ---------- 3. Tops pro Woche ----------
function renderWeeks(entries) {
  const chart = $("chartWeeks");
  chart.innerHTML = "";

  const WEEKS = 12;
  const current = weekStart(new Date());
  const weeks = [];
  for (let i = WEEKS - 1; i >= 0; i--) {
    const start = new Date(current);
    start.setDate(start.getDate() - i * 7);
    weeks.push({ start, count: 0 });
  }
  const idx = new Map(weeks.map((w, i) => [w.start.getTime(), i]));
  entries.filter(isTop).forEach((e) => {
    const i = idx.get(weekStart(parseDate(e.date)).getTime());
    if (i !== undefined) weeks[i].count++;
  });

  const W = Math.max(280, chart.clientWidth || 320);
  const H = 180;
  const m = { l: 30, r: 8, t: 18, b: 26 };
  const pw = W - m.l - m.r;
  const ph = H - m.t - m.b;
  const maxY = niceMax(Math.max(1, ...weeks.map((w) => w.count)));
  const step = tickStep(maxY);
  const band = pw / WEEKS;
  const bw = Math.min(24, band - 4);
  const sy = (v) => m.t + ph - (v / maxY) * ph;

  const svg = el("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": "Tops pro Woche, letzte 12 Wochen" }, chart);

  for (let v = 0; v <= maxY + 1e-9; v += step) {
    el("line", { x1: m.l, x2: m.l + pw, y1: sy(v), y2: sy(v),
      stroke: v === 0 ? "var(--axis)" : "var(--grid)", "stroke-width": 1 }, svg);
    const t = el("text", { x: m.l - 6, y: sy(v) + 4, "text-anchor": "end" }, svg);
    t.textContent = Math.round(v);
  }

  weeks.forEach((w, i) => {
    const cx = m.l + band * i + band / 2;
    const x = cx - bw / 2;
    if (w.count > 0) {
      // Säule: oben 4px abgerundet, unten eckig auf der Grundlinie
      const y = sy(w.count);
      const h = sy(0) - y;
      const r = Math.min(4, h, bw / 2);
      const d = `M${x},${sy(0)}V${y + r}Q${x},${y} ${x + r},${y}H${x + bw - r}Q${x + bw},${y} ${x + bw},${y + r}V${sy(0)}Z`;
      w.bar = el("path", { d, fill: "var(--series-1)" }, svg);
    }
    // jede 3. Woche beschriften, die aktuelle immer
    if ((WEEKS - 1 - i) % 3 === 0) {
      const t = el("text", { x: cx, y: H - 6, "text-anchor": "middle" }, svg);
      t.textContent = i === WEEKS - 1 ? "diese" : "KW " + isoWeek(w.start);
    }
  });

  // Wert nur an der aktuellen Woche direkt beschriften
  const cur = weeks[WEEKS - 1];
  const lbl = el("text", { x: m.l + band * (WEEKS - 1) + band / 2, y: sy(cur.count) - 6,
    "text-anchor": "middle", class: "end-label" }, svg);
  lbl.textContent = cur.count;

  // Trefferflächen: ganze Spalte, größer als die Säule
  weeks.forEach((w, i) => {
    const hit = el("rect", { x: m.l + band * i, y: 0, width: band, height: H, fill: "transparent" }, svg);
    const show = () => {
      weeks.forEach((o) => o.bar && o.bar.setAttribute("fill", "var(--series-1)"));
      if (w.bar) w.bar.setAttribute("fill", "#1b64be");
      const rect = svg.getBoundingClientRect();
      const scale = rect.width / W;
      const end = new Date(w.start);
      end.setDate(end.getDate() + 6);
      showTip(chart, (m.l + band * i + band / 2) * scale, sy(w.count) * scale, [
        `KW ${isoWeek(w.start)} (${fmtShort(w.start)}–${fmtShort(end)})`,
        w.count === 1 ? "1 Top" : `${w.count} Tops`,
      ]);
    };
    hit.addEventListener("pointerenter", show);
    hit.addEventListener("pointerdown", show);
    hit.addEventListener("pointerleave", (ev) => {
      if (ev.pointerType === "touch") return;
      if (w.bar) w.bar.setAttribute("fill", "var(--series-1)");
      hideTip(chart);
    });
  });

  makeTable($("tblWeeks"),
    [["Woche"], ["Tops", true]],
    [...weeks].reverse().map((w) => {
      const end = new Date(w.start);
      end.setDate(end.getDate() + 6);
      return [`KW ${isoWeek(w.start)} (${fmtShort(w.start)}–${fmtShort(end)})`, w.count];
    }));
}

// ---------- Tabs ----------
function showView(view) {
  document.querySelectorAll(".tab").forEach((t) => {
    t.classList.toggle("selected", t.dataset.view === view);
    $(t.dataset.view).hidden = t.dataset.view !== view;
  });
  if (view === "viewStats") renderStats();
  if (view === "viewGroup") syncCall("openGroupView"); // aus app.js
  window.scrollTo(0, 0);
}

document.querySelectorAll(".tab").forEach((tab) => {
  tab.onclick = () => showView(tab.dataset.view);
});

// Tippen außerhalb eines Diagramms schließt offene Tooltips
document.addEventListener("pointerdown", (ev) => {
  document.querySelectorAll(".chart").forEach((c) => { if (!c.contains(ev.target)) hideTip(c); });
});

let resizeTimer = null;
window.addEventListener("resize", () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => { if (!$("viewStats").hidden) renderStats(); }, 150);
});
