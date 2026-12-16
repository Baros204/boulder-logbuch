"use strict";
// Projekte über mehrere Tage, Trainingstag-Zusammenfassung und persönliche Ziele.
// Wird vor app.js geladen; nutzt erst zur Laufzeit data, $, saveData, renderList, showToast … aus app.js.

// ---------- Hilfen ----------
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const byTime = (a, b) => (a.date === b.date ? a.ts - b.ts : (a.date < b.date ? -1 : 1));
const pad2 = (n) => String(n).padStart(2, "0");
const dateStrOf = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
const shortDate = (s) => { const [, m, d] = s.split("-"); return `${d}.${m}.`; };
const versuche = (n) => (n === 1 ? "1 Versuch" : `${n} Versuche`);

function mondayOf(dateStr) {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() - ((dt.getDay() + 6) % 7));
  return dateStrOf(dt);
}

function el2(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
}

function chipBtn(text, cls, onclick) {
  const b = el2("button", cls || "chip", text);
  b.type = "button";
  b.onclick = onclick;
  return b;
}

function gradeBadge(e) {
  const badge = el2("div", "badge", e.grade);
  if (e.scale === "color" && COLORS[e.grade]) {
    const [bg, fg] = COLORS[e.grade];
    badge.style.background = bg;
    badge.style.color = fg;
    badge.style.borderColor = e.grade === "Weiß" ? "#c5ccd1" : bg;
    badge.style.fontSize = ".75rem";
  }
  return badge;
}

// ---------- Projekte ----------
// Ein Projekt ist eine Kette von Einträgen: der erste Eintrag (Art „Projekt“) und alle
// späteren Tage mit pid = ID des ersten Eintrags. Jeder Eintrag zählt die Versuche seines Tages.
const projectKey = (e) => e.pid || e.id;

function buildChainIndex(list) {
  const idx = new Map();
  list.forEach((e) => {
    const k = e.pid || e.id;
    if (!idx.has(k)) idx.set(k, []);
    idx.get(k).push(e);
  });
  idx.forEach((arr) => arr.sort(byTime));
  return idx;
}

// Versuche bis zum Top; bei Projekten über alle Tage zusammengezählt
function attemptsToTop(e, idx) {
  if (e.result === "flash") return 1;
  const chain = (idx || buildChainIndex(data.entries)).get(e.pid || e.id);
  if (!chain || chain.length < 2) return e.attempts;
  let sum = 0;
  for (const x of chain) {
    sum += x.attempts;
    if (x === e) break;
  }
  return sum;
}

function projectList() {
  const out = [];
  buildChainIndex(data.entries).forEach((chain, key) => {
    if (!chain.some((e) => e.tag === "project" || e.pid)) return;
    if (chain.some((e) => e.result !== "fail" || e.gone)) return; // geschafft oder abgebaut
    out.push({ key, chain, last: chain[chain.length - 1] });
  });
  return out.sort((a, b) => byTime(b.last, a.last));
}

const projState = { open: true };

function renderProjects() {
  const box = $("projectBox");
  if (!box) return;
  const list = projectList();
  box.innerHTML = "";
  box.hidden = !list.length;
  if (!list.length) return;
  const det = el2("details", "card projects");
  det.open = projState.open;
  det.ontoggle = () => { projState.open = det.open; };
  det.appendChild(el2("summary", null, `🎯 Offene Projekte (${list.length})`));
  list.forEach((p) => det.appendChild(projectRow(p)));
  box.appendChild(det);
}

function projectRow(p) {
  const { chain, last } = p;
  const row = el2("div", "project-row");
  const main = el2("div", "entry-main");
  const days = new Set(chain.map((e) => e.date)).size;
  const total = chain.reduce((s, e) => s + e.attempts, 0);
  main.append(
    el2("div", "project-title", last.hall),
    el2("div", "entry-sub", `seit ${shortDate(chain[0].date)} · ${days} ${days === 1 ? "Tag" : "Tage"} · ${versuche(total)} insgesamt`),
  );
  const acts = el2("div", "entry-actions");
  const today = chain.find((e) => e.date === todayStr());
  if (today) {
    acts.append(
      chipBtn("+1 Versuch", "chip", () => quickUpdate(today, { attempts: Math.min(99, today.attempts + 1) }, "+1 Versuch")),
      chipBtn("✓ Geschafft", "chip done", () => quickUpdate(today, { result: "top", attempts: Math.min(99, today.attempts + 1) }, "🎉 Geschafft")),
    );
  } else {
    acts.append(
      chipBtn("+ Heute probiert", "chip", () => addProjectSession(p, "fail")),
      chipBtn("✓ Heute geschafft", "chip done", () => addProjectSession(p, "top")),
    );
  }
  acts.append(chipBtn("🚫 Abgebaut", "chip gone", () => quickUpdate(last, { gone: true }, "🚫 Abgebaut")));
  main.appendChild(acts);
  row.append(gradeBadge(last), main);
  return row;
}

function addProjectSession(p, result) {
  const src = p.last;
  const e = {
    id: newId(), ts: Date.now(), date: todayStr(), hall: src.hall, scale: src.scale, grade: src.grade,
    result, attempts: 1, tag: "project", pid: p.key,
  };
  if (src.styles && src.styles.length) e.styles = [...src.styles];
  data.entries.push(e);
  syncCall("entryAdded", e);
  saveData();
  renderList();
  const total = p.chain.reduce((s, x) => s + x.attempts, 0) + 1;
  showToast(result === "top" ? `🎉 Projekt ${e.grade} geschafft – nach ${total} Versuchen!` : `Projekt ${e.grade}: heute probiert`, () => {
    data.entries = data.entries.filter((x) => x !== e);
    syncCall("entryRemoved", e);
    saveData();
    renderList();
  });
}

// ---------- Trainingstag-Zusammenfassung ----------
let summaryText = "";

function mostCommon(arr) {
  const c = new Map();
  arr.forEach((x) => c.set(x, (c.get(x) || 0) + 1));
  return [...c.keys()].sort((a, b) => c.get(b) - c.get(a))[0];
}

function openDaySummary(date) {
  openSummary(date, date, "📊 " + formatDay(date));
}

// Zusammenfassung für einen Tag oder Zeitraum (from/to: "JJJJ-MM-TT", jeweils einschließlich)
function openSummary(from, to, title) {
  const es = data.entries.filter((e) => e.date >= from && e.date <= to).sort(byTime);
  if (!es.length) return;
  const single = from === to;
  const idx = buildChainIndex(data.entries);
  const tops = es.filter((e) => e.result !== "fail");
  const flashes = es.filter((e) => e.result === "flash").length;
  const tries = es.reduce((s, e) => s + e.attempts, 0);
  const halls = [...new Set(es.map((e) => e.hall))];
  const dayCount = new Set(es.map((e) => e.date)).size;

  const scale = mostCommon(es.map((e) => e.scale));
  const grades = (SCALES[scale] || { grades: [] }).grades;
  const inScale = es.filter((e) => e.scale === scale && grades.includes(e.grade));
  const gi = (e) => grades.indexOf(e.grade);
  const maxOf = (list) => list.reduce((m, e) => Math.max(m, gi(e)), -1);
  const hardTop = maxOf(inScale.filter((e) => e.result !== "fail"));
  const hardTry = maxOf(inScale);

  const body = $("dayBody");
  body.innerHTML = "";
  body.append(el2("h2", null, title), el2("p", "small", halls.join(", ")));

  const tiles = el2("div", "tiles day-tiles");
  const tileList = single
    ? [["Boulder", es.length], ["Tops", tops.length], ["Flashes", flashes], ["Versuche", tries]]
    : [["Tage", dayCount], ["Boulder", es.length], ["Tops", tops.length], ["Flashes", flashes]];
  tileList.forEach(([l, v]) => {
    const t = el2("div", "tile");
    t.append(el2("div", "tile-label", l), el2("div", "tile-value", String(v)));
    tiles.appendChild(t);
  });
  body.appendChild(tiles);

  const facts = [];
  if (hardTop >= 0) facts.push(`💪 Härtester Top: <b>${grades[hardTop]}</b>`);
  if (hardTry > hardTop) facts.push(`🧗 Höchster probierter Grad: <b>${grades[hardTry]}</b>`);
  if (!single) {
    const rate = es.length ? Math.round((tops.length / es.length) * 100) : 0;
    facts.push(`✓ ${rate} % geschafft · ${tries} Versuche · Ø ${(es.length / dayCount).toLocaleString("de-DE", { maximumFractionDigits: 1 })} Boulder pro Tag`);
  }

  // Projekte im Zeitraum
  const projectLines = [];
  [...new Set(es.filter((e) => e.tag === "project" || e.pid).map(projectKey))].forEach((key) => {
    const chain = idx.get(key) || [];
    const inside = chain.filter((e) => e.date >= from && e.date <= to);
    const g = inside[0].grade;
    const topped = inside.find((e) => e.result !== "fail");
    if (topped) {
      const days = new Set(chain.filter((e) => byTime(e, topped) <= 0).map((e) => e.date)).size;
      projectLines.push(`🎉 Projekt ${g} geschafft – nach ${versuche(attemptsToTop(topped, idx))}` + (days > 1 ? ` an ${days} Tagen` : ""));
    } else if (inside.some((e) => e.gone)) {
      projectLines.push(`🚫 Projekt ${g} abgebaut`);
    } else {
      const upTo = chain.filter((e) => e.date <= to).reduce((s, e) => s + e.attempts, 0);
      projectLines.push(`🎯 Projekt ${g}: ${single ? "heute" : "im Zeitraum"} ${versuche(inside.reduce((s, e) => s + e.attempts, 0))} (insgesamt ${upTo})`);
    }
  });
  facts.push(...projectLines);

  // Einzelner Tag: Vergleich mit dem Schnitt der anderen Trainingstage
  if (single) {
    const otherDays = new Map();
    data.entries.forEach((e) => {
      if (e.date === from) return;
      otherDays.set(e.date, (otherDays.get(e.date) || 0) + (e.result !== "fail" ? 1 : 0));
    });
    if (otherDays.size >= 2) {
      const avg = [...otherDays.values()].reduce((s, n) => s + n, 0) / otherDays.size;
      const diff = tops.length - avg;
      const avgTxt = avg.toLocaleString("de-DE", { maximumFractionDigits: 1 });
      if (diff >= 1) facts.push(`📈 ${Math.round(diff)} Tops mehr als an einem durchschnittlichen Tag (Ø ${avgTxt})`);
      else if (diff <= -1) facts.push(`Ø an deinen Trainingstagen: ${avgTxt} Tops`);
      else facts.push(`Genau im Schnitt deiner Trainingstage (Ø ${avgTxt} Tops)`);
    }
  }
  const warm = es.filter((e) => e.tag === "warmup").length;
  if (warm) facts.push(`🔥 davon ${warm} Warm-up${warm > 1 ? "s" : ""}`);

  if (facts.length) {
    const ul = el2("ul", "day-facts");
    facts.forEach((f) => { const li = el2("li"); li.innerHTML = f; ul.appendChild(li); });
    body.appendChild(ul);
  }

  // Pro Grad: ✓ geschafft / ✗ nicht geschafft
  const usedGrades = grades.filter((g) => inScale.some((e) => e.grade === g));
  if (usedGrades.length) {
    const tbl = el2("div", "day-grades");
    usedGrades.slice().reverse().forEach((g) => {
      const at = inScale.filter((e) => e.grade === g);
      const ok = at.filter((e) => e.result !== "fail").length;
      const r = el2("div", "day-grade-row");
      const dots = el2("span", "day-dots");
      if (at.length <= 30) {
        dots.append(el2("span", "dot-ok", "●".repeat(ok)), el2("span", "dot-fail", "●".repeat(at.length - ok)));
      } else {
        // viele Einträge: Balken statt Punkte
        const bar = el2("span", "day-bar");
        const fill = el2("span", "day-bar-fill");
        fill.style.width = Math.round((ok / at.length) * 100) + "%";
        bar.appendChild(fill);
        dots.appendChild(bar);
      }
      r.append(el2("span", "day-grade", g), dots, el2("span", "day-count", `${ok}/${at.length}`));
      tbl.appendChild(r);
    });
    body.append(el2("h3", "settings-h", "Pro Grad"), tbl, el2("p", "small", "● geschafft · ● nicht geschafft"));
  }

  // Text zum Teilen
  const plain = title.replace(/^📊\s*/, "");
  const lines = [`🧗 Bouldern – ${plain}${halls.length ? " (" + halls.join(", ") + ")" : ""}`,
    (single ? "" : `${dayCount} Tage · `) + `${es.length} Boulder · ${tops.length} Tops · ${flashes} Flashes`];
  if (hardTop >= 0) lines.push(`Härtester Top: ${grades[hardTop]}`);
  lines.push(...projectLines);
  summaryText = lines.join("\n");

  $("dlgDay").showModal();
}

// ---------- Zeitraum-Auswahl für die Liste ----------
const PERIOD_MODES = { all: "Alle", day: "Tag", week: "Woche", month: "Monat", range: "Zeitraum" };
const period = { mode: "all", anchor: null, from: null, to: null };
const MONTHS = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"];

function addDays(dateStr, n) {
  const [y, m, d] = dateStr.split("-").map(Number);
  return dateStrOf(new Date(y, m - 1, d + n));
}

function isoWeekOf(dateStr) {
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const day = dt.getUTCDay() || 7;
  dt.setUTCDate(dt.getUTCDate() + 4 - day);
  const y0 = new Date(Date.UTC(dt.getUTCFullYear(), 0, 1));
  return Math.ceil(((dt - y0) / 86400000 + 1) / 7);
}

// aktueller Zeitraum als [von, bis] oder null für „Alle“
function periodRange() {
  const a = period.anchor || todayStr();
  if (period.mode === "day") return [a, a];
  if (period.mode === "week") { const mo = mondayOf(a); return [mo, addDays(mo, 6)]; }
  if (period.mode === "month") {
    const [y, m] = a.split("-").map(Number);
    return [`${y}-${pad2(m)}-01`, dateStrOf(new Date(y, m, 0))];
  }
  if (period.mode === "range") {
    let f = period.from || addDays(todayStr(), -6);
    let t = period.to || todayStr();
    if (f > t) [f, t] = [t, f];
    return [f, t];
  }
  return null;
}

function periodTitle() {
  const r = periodRange();
  if (!r) return "";
  const [f, t] = r;
  const longDate = (s) => { const [y, m, d] = s.split("-"); return `${d}.${m}.${y}`; };
  if (period.mode === "day") return formatDay(f);
  if (period.mode === "week") return `KW ${isoWeekOf(f)} · ${shortDate(f)}–${longDate(t)}`;
  if (period.mode === "month") return `${MONTHS[Number(f.slice(5, 7)) - 1]} ${f.slice(0, 4)}`;
  return `${longDate(f)} – ${longDate(t)}`;
}

function stepPeriod(dir) {
  const a = period.anchor || todayStr();
  if (period.mode === "day") {
    // zum vorherigen/nächsten Tag mit Einträgen springen
    const dates = [...new Set(data.entries.map((e) => e.date))].sort();
    const next = dir < 0 ? dates.filter((d) => d < a).pop() : dates.find((d) => d > a);
    if (next) period.anchor = next;
  } else if (period.mode === "week") {
    period.anchor = addDays(a, dir * 7);
  } else if (period.mode === "month") {
    const [y, m] = a.split("-").map(Number);
    period.anchor = dateStrOf(new Date(y, m - 1 + dir, 1));
  }
  renderList();
}

function renderPeriodBar(filtered) {
  const modes = $("periodModes");
  if (!modes) return;
  modes.innerHTML = "";
  Object.entries(PERIOD_MODES).forEach(([key, label]) => {
    modes.appendChild(chipBtn(label, "chip small-chip" + (period.mode === key ? " selected" : ""), () => {
      period.mode = key;
      if (key === "day") {
        // Standard: heute bzw. letzter Trainingstag
        const dates = [...new Set(data.entries.map((e) => e.date))].sort();
        period.anchor = dates.includes(todayStr()) || !dates.length ? todayStr() : dates[dates.length - 1];
      } else {
        period.anchor = todayStr();
      }
      renderList();
    }));
  });

  const mode = period.mode;
  $("periodNav").hidden = !["day", "week", "month"].includes(mode);
  $("periodRangeBox").hidden = mode !== "range";
  $("periodDate").hidden = mode !== "day";
  $("periodLabel").hidden = mode === "day";
  if (mode === "day") $("periodDate").value = period.anchor || todayStr();
  else $("periodLabel").textContent = periodTitle();
  if (mode === "range") {
    const [f, t] = periodRange();
    $("periodFrom").value = f;
    $("periodTo").value = t;
  }
  if (mode === "week" || mode === "month") {
    // nicht in die Zukunft blättern
    const r = periodRange();
    $("periodNext").disabled = r[1] >= todayStr();
  } else {
    $("periodNext").disabled = false;
  }

  const sumBox = $("periodSummary");
  sumBox.innerHTML = "";
  if (mode === "all") return;
  if (!filtered.length) {
    sumBox.appendChild(el2("span", "small", "Keine Einträge in diesem Zeitraum."));
    return;
  }
  const days = new Set(filtered.map((e) => e.date)).size;
  const tops = filtered.filter((e) => e.result !== "fail").length;
  sumBox.appendChild(el2("span", null,
    (mode === "day" ? "" : `${days} ${days === 1 ? "Tag" : "Tage"} · `) + `${filtered.length} Boulder · ${tops} Tops`));
  const [f, t] = periodRange();
  sumBox.appendChild(chipBtn("📊 Zusammenfassung", "chip small-chip", () => openSummary(f, t, "📊 " + periodTitle())));
}

async function shareSummary() {
  try {
    if (navigator.share) {
      await navigator.share({ text: summaryText });
      return;
    }
    await navigator.clipboard.writeText(summaryText);
    showToast("Zusammenfassung kopiert");
  } catch (err) {
    if (err && err.name === "AbortError") return; // Teilen abgebrochen
    prompt("Zum Kopieren:", summaryText);
  }
}

// ---------- Persönliche Ziele ----------
const GOAL_TYPES = {
  weekDays: {
    label: "Trainingstage pro Woche", period: "week", nums: [1, 2, 3, 4, 5],
    text: (g) => `${g.n} ${g.n === 1 ? "Trainingstag" : "Trainingstage"} pro Woche`,
  },
  weekTops: {
    label: "Tops pro Woche", period: "week", nums: [3, 5, 10, 15, 20, 30],
    text: (g) => `${g.n} Tops pro Woche`,
  },
  monthGrade: {
    label: "Tops ab einem Grad (pro Monat)", period: "month", nums: [1, 3, 5, 10, 20], grade: true,
    text: (g) => `${g.n} ${g.n === 1 ? "Top" : "Tops"} ab Grad ${g.grade} im Monat`,
  },
  monthFlash: {
    label: "Flashes ab einem Grad (pro Monat)", period: "month", nums: [1, 3, 5, 10], grade: true,
    text: (g) => `${g.n} ${g.n === 1 ? "Flash" : "Flashes"} ab Grad ${g.grade} im Monat`,
  },
};

let goalDraft = null; // { type, n, grade, scale } während „Ziel hinzufügen“

function periodKey(dateStr, period) {
  return period === "week" ? mondayOf(dateStr) : dateStr.slice(0, 7);
}

// Aktueller und die vorherigen Zeiträume (neueste zuerst)
function lastPeriods(period, count) {
  const out = [];
  const d = new Date();
  for (let i = 0; i < count; i++) {
    out.push(periodKey(dateStrOf(d), period));
    if (period === "week") d.setDate(d.getDate() - 7);
    else d.setMonth(d.getMonth() - 1, 1);
  }
  return out;
}

function goalValue(g, key) {
  const t = GOAL_TYPES[g.type];
  const es = data.entries.filter((e) => periodKey(e.date, t.period) === key);
  const counted = es.filter((e) => e.tag !== "warmup" && e.tag !== "repeat");
  if (g.type === "weekDays") return new Set(es.map((e) => e.date)).size;
  if (g.type === "weekTops") return counted.filter((e) => e.result !== "fail").length;
  const grades = (SCALES[g.scale] || { grades: [] }).grades;
  const min = grades.indexOf(g.grade);
  const ok = (e) => e.scale === g.scale && grades.indexOf(e.grade) >= min;
  if (g.type === "monthGrade") return counted.filter((e) => e.result !== "fail" && ok(e)).length;
  return counted.filter((e) => e.result === "flash" && ok(e)).length;
}

function renderGoals() {
  const box = $("goalsCard");
  if (!box) return;
  box.innerHTML = "";
  const goals = data.goals || (data.goals = []);
  box.appendChild(el2("h3", null, "🎯 Meine Ziele"));

  if (!goals.length && !goalDraft) {
    box.appendChild(el2("p", "chart-sub", "Setz dir ein machbares Ziel, z. B. 2 Trainingstage pro Woche oder 3 Tops ab deinem aktuellen Grenzgrad im Monat."));
  }

  goals.forEach((g, i) => {
    const t = GOAL_TYPES[g.type];
    if (!t) return;
    const [cur, ...prev] = lastPeriods(t.period, 5);
    const v = goalValue(g, cur);
    const done = v >= g.n;
    const item = el2("div", "goal" + (done ? " done" : ""));
    const head = el2("div", "goal-head");
    head.append(el2("span", "goal-title", t.text(g)),
      chipBtn("✕", "goal-del", () => {
        if (!confirm(`Ziel „${t.text(g)}“ entfernen?`)) return;
        goals.splice(i, 1);
        saveData();
        renderGoals();
      }));
    head.lastChild.setAttribute("aria-label", "Ziel entfernen");
    const bar = el2("div", "goal-bar");
    const fill = el2("div", "goal-fill");
    fill.style.width = Math.min(100, Math.round((v / g.n) * 100)) + "%";
    bar.appendChild(fill);
    const when = t.period === "week" ? "diese Woche" : "diesen Monat";
    const sub = done ? `✓ Erreicht: ${v} von ${g.n} ${when}` : `${v} von ${g.n} ${when} · noch ${g.n - v}`;
    const hist = prev.slice().reverse().map((k) => (goalValue(g, k) >= g.n ? "✓" : "–")).join(" ");
    item.append(head, bar, el2("div", "goal-sub", sub),
      el2("div", "goal-hist", `${t.period === "week" ? "Vorwochen" : "Vormonate"}: ${hist}`));
    box.appendChild(item);
  });

  if (goalDraft) {
    box.appendChild(goalEditor(goals));
  } else if (Object.keys(GOAL_TYPES).some((k) => !goals.some((g) => g.type === k))) {
    box.appendChild(chipBtn("+ Ziel hinzufügen", "secondary-btn goal-add", () => { goalDraft = {}; renderGoals(); }));
  }
  if (goals.length) {
    box.appendChild(el2("p", "small", "Tops und Flashes zählen ohne Warm-ups & Wiederholungen. Ziele gelten nur auf diesem Gerät."));
  }
}

function goalEditor(goals) {
  const d = goalDraft;
  const wrap = el2("div", "goal-editor");
  wrap.appendChild(el2("span", "label", "Was möchtest du erreichen?"));
  const types = el2("div", "chips");
  Object.entries(GOAL_TYPES).forEach(([key, t]) => {
    if (goals.some((g) => g.type === key)) return;
    types.appendChild(chipBtn(t.label, "chip small-chip" + (d.type === key ? " selected" : ""), () => {
      goalDraft = { type: key, scale: data.scale };
      renderGoals();
    }));
  });
  wrap.appendChild(types);

  const t = GOAL_TYPES[d.type];
  if (t) {
    if (t.grade) {
      const scale = SCALES[d.scale] ? d.scale : "num";
      wrap.appendChild(el2("span", "label", `Ab welchem Grad? (${SCALES[scale].name})`));
      const gr = el2("div", "chips");
      SCALES[scale].grades.forEach((g) => {
        gr.appendChild(chipBtn(g, "chip small-chip" + (d.grade === g ? " selected" : ""), () => { d.grade = g; renderGoals(); }));
      });
      wrap.appendChild(gr);
    }
    wrap.appendChild(el2("span", "label", t.period === "week" ? "Wie viele pro Woche?" : "Wie viele pro Monat?"));
    const nums = el2("div", "chips");
    t.nums.forEach((n) => {
      nums.appendChild(chipBtn(String(n), "chip small-chip" + (d.n === n ? " selected" : ""), () => { d.n = n; renderGoals(); }));
    });
    wrap.appendChild(nums);
  }

  const ready = t && d.n && (!t.grade || d.grade);
  if (ready) wrap.appendChild(el2("p", "goal-preview", "Ziel: " + t.text(d)));
  const save = chipBtn("Ziel speichern", "save-btn", () => {
    goals.push({ type: d.type, n: d.n, grade: d.grade, scale: d.scale });
    goalDraft = null;
    saveData();
    renderGoals();
  });
  save.disabled = !ready;
  wrap.append(save, chipBtn("Abbrechen", "secondary-btn goal-cancel", () => { goalDraft = null; renderGoals(); }));
  return wrap;
}
