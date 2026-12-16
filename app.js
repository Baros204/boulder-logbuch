"use strict";

// ---------- Skalen ----------
const SCALES = {
  fb: {
    name: "Fb",
    grades: ["4", "5A", "5B", "5C", "6A", "6A+", "6B", "6B+", "6C", "6C+",
             "7A", "7A+", "7B", "7B+", "7C", "7C+", "8A", "8A+"],
  },
  v: {
    name: "V-Skala",
    grades: ["VB", "V0", "V1", "V2", "V3", "V4", "V5", "V6", "V7", "V8", "V9", "V10"],
  },
  num: {
    name: "1–9",
    grades: ["1", "2", "3", "4", "5", "6", "7", "8", "9"],
  },
  color: {
    name: "Hallenfarben",
    grades: ["Weiß", "Gelb", "Orange", "Grün", "Blau", "Rot", "Lila", "Rosa", "Grau", "Schwarz"],
  },
};

const COLORS = {
  "Weiß": ["#ffffff", "#1f2a33"], "Gelb": ["#f5d000", "#1f2a33"], "Orange": ["#f08a00", "#1f2a33"],
  "Grün": ["#2e9e44", "#fff"], "Blau": ["#2a6fd6", "#fff"], "Rot": ["#d62f2f", "#fff"],
  "Lila": ["#8a3fc4", "#fff"], "Rosa": ["#f27db0", "#1f2a33"], "Grau": ["#8c959b", "#fff"],
  "Schwarz": ["#1a1a1a", "#fff"],
};

const RESULTS = {
  flash: "⚡ Flash",
  top: "✓ Geschafft",
  fail: "✗ Nicht geschafft",
};

// Art des Boulders (optional, eine Auswahl)
const TAGS = {
  warmup: "🔥 Warm-up",
  project: "🎯 Projekt",
  repeat: "🔁 Wiederholung",
};

// Mehrfachauswahl möglich (z. B. Überhang + Sloper)
const STYLES = [
  "Überhang", "Platte", "Senkrecht", "Dach", "Verschneidung",
  "Leisten", "Sloper", "Zangen", "Löcher", "Henkel",
  "Dyno", "Koordination", "Kraft", "Technik", "Mantle",
];

// Fotos: längste Seite max. 1000 px, JPEG-Qualität 0.7 → meist ca. 80–150 KB pro Foto
const PHOTO_MAX_SIDE = 1000;
const PHOTO_QUALITY = 0.7;

// ---------- Speicher: Einträge (localStorage) ----------
const STORE_KEY = "boulderlog.v1";

function defaultData() {
  return {
    entries: [],
    halls: [],            // meine Hallen (Auswahl-Buttons)
    scale: "num",
    lastHall: null,
    goals: [],            // persönliche Ziele (extras.js)
    // für sync.js:
    pendingDeletes: [],   // gelöschte Einträge, die der Server noch löschen muss
    ownerId: null,
    globalHalls: [],      // gemeinsame Hallenliste vom Server [{id, name, scale}]
    hallScales: {},       // Skala von Hallen, die noch nicht auf dem Server sind
    pendingHalls: [],     // offline angelegte Hallen [{name, scale}]
    hallsMigrated: false, // bisherige Hallen einmalig in die gemeinsame Liste übernommen?
  };
}

function loadData() {
  try {
    const d = JSON.parse(localStorage.getItem(STORE_KEY));
    if (d && Array.isArray(d.entries)) return Object.assign(defaultData(), d);
  } catch (e) { /* ignorieren, mit leeren Daten starten */ }
  return defaultData();
}

function saveData() {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(data));
    return true;
  } catch (e) {
    alert("Speichern fehlgeschlagen: Der Browserspeicher ist voll.");
    return false;
  }
}

let data = loadData();

// Aufruf in sync.js, falls vorhanden (sync.js wird nach app.js geladen)
// Fehler dort dürfen das Logbuch nie blockieren.
function syncCall(fn, arg) {
  try {
    if (typeof Sync === "undefined") return null;
    return Sync[fn](arg);
  } catch (err) {
    console.warn("Sync nicht verfügbar:", err);
    return null;
  }
}

// ---------- Speicher: Fotos (IndexedDB) ----------
// Fotos liegen getrennt als Blobs in IndexedDB, damit localStorage (ca. 5 MB) nicht vollläuft.
const photoDB = (() => {
  let dbPromise = null;
  function open() {
    if (!dbPromise) {
      dbPromise = new Promise((resolve, reject) => {
        const req = indexedDB.open("boulderlog-photos", 1);
        req.onupgradeneeded = () => req.result.createObjectStore("photos");
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    }
    return dbPromise;
  }
  async function run(mode, fn) {
    const db = await open();
    return new Promise((resolve, reject) => {
      const tx = db.transaction("photos", mode);
      const req = fn(tx.objectStore("photos"));
      tx.oncomplete = () => resolve(req ? req.result : undefined);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });
  }
  return {
    get: (id) => run("readonly", (s) => s.get(id)),
    put: (id, blob) => run("readwrite", (s) => s.put(blob, id)),
    del: (id) => run("readwrite", (s) => s.delete(id)),
    clear: () => run("readwrite", (s) => s.clear()),
  };
})();

// Browser bitten, die Daten nicht automatisch zu löschen
if (navigator.storage && navigator.storage.persist) {
  navigator.storage.persist().catch(() => {});
}

// Foto verkleinern und als JPEG neu kodieren
function compressImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, PHOTO_MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
      const w = Math.round(img.naturalWidth * scale);
      const h = Math.round(img.naturalHeight * scale);
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      canvas.getContext("2d").drawImage(img, 0, 0, w, h);
      URL.revokeObjectURL(url);
      canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("toBlob"))), "image/jpeg", PHOTO_QUALITY);
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("Bild nicht lesbar")); };
    img.src = url;
  });
}

// ---------- Formularzustand ----------
const form = {
  hall: data.lastHall && data.halls.includes(data.lastHall) ? data.lastHall : (data.halls[0] || null),
  grade: null,
  result: null,
  attempts: 1,
  styles: [],
  tag: null,         // warmup / project / repeat
  gone: false,       // Boulder abgebaut (nur bei „Nicht geschafft“)
  photo: null,       // komprimierter Blob
  photoUrl: null,    // Vorschau-URL
  keepPhoto: false,  // beim Bearbeiten: vorhandenes Foto des Eintrags behalten
};

// Eintrag, der gerade im Formular bearbeitet wird (null = neuer Eintrag)
let editing = null;

const $ = (id) => document.getElementById(id);

function todayStr() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

// ---------- Rendering: Formular ----------
function renderHalls() {
  const box = $("hallChips");
  box.innerHTML = "";
  data.halls.forEach((h) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "chip" + (form.hall === h ? " selected" : "");
    b.textContent = h;
    b.onclick = () => selectHall(h);
    box.appendChild(b);
  });
  const add = document.createElement("button");
  add.type = "button";
  add.className = "chip add";
  add.textContent = "+ Halle";
  add.onclick = openHallDialog;
  box.appendChild(add);
}

// ---------- Hallen: gemeinsame Liste mit fester Skala ----------
// Vergleichsschlüssel wie auf dem Server: „Monkey Spot MG“ = „MonkeySpot.mg“
const hallKey = (n) => (n || "").toLowerCase().replace(/[^a-z0-9äöüß]/g, "");

function hallScale(name) {
  const g = data.globalHalls.find((x) => x.name === name);
  return g ? g.scale : (data.hallScales[name] || null);
}

// Halle auswählen; hat sie eine feste Skala, stellt sich die App darauf um
function selectHall(name) {
  form.hall = name;
  const s = hallScale(name);
  if (s && SCALES[s] && s !== data.scale) {
    data.scale = s;
    form.grade = null;
    renderGrades();
  }
  saveData();
  renderHalls();
  updateSave();
}

function addMyHall(name) {
  if (!data.halls.includes(name)) data.halls.push(name);
  selectHall(name);
}

let newHallScale = "num";

function openHallDialog() {
  $("hallSearch").value = "";
  $("hallNewAddress").value = "";
  $("hallNewWebsite").value = "";
  $("hallError").textContent = "";
  newHallScale = data.scale;
  renderHallDialog();
  $("dlgHall").showModal();
}

function renderHallDialog() {
  const q = $("hallSearch").value.trim();
  const qk = hallKey(q);
  const res = $("hallResults");
  res.innerHTML = "";

  const matches = data.globalHalls
    .filter((x) => !qk || hallKey(x.name).includes(qk))
    .sort((a, b) => a.name.localeCompare(b.name, "de"));
  matches.slice(0, 30).forEach((x) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "hall-result";
    const name = document.createElement("span");
    name.textContent = x.name + (data.halls.includes(x.name) ? " ✓" : "");
    const scale = document.createElement("small");
    scale.textContent = SCALES[x.scale] ? SCALES[x.scale].name : "";
    b.append(name, scale);
    b.onclick = () => { addMyHall(x.name); $("dlgHall").close(); };
    const route = document.createElement("a");
    route.className = "hall-link";
    route.href = mapsUrl(x.name);
    route.target = "_blank";
    route.rel = "noopener";
    route.textContent = "📍";
    route.setAttribute("aria-label", `Route zu ${x.name}`);
    const row = document.createElement("div");
    row.className = "hall-result-row";
    row.append(b, route);
    res.appendChild(row);
  });
  if (!data.globalHalls.length) {
    const p = document.createElement("p");
    p.className = "small";
    p.textContent = "Die gemeinsame Hallenliste erscheint, sobald du angemeldet und online bist. Du kannst trotzdem eine Halle anlegen.";
    res.appendChild(p);
  } else if (qk && !matches.length) {
    const p = document.createElement("p");
    p.className = "small";
    p.textContent = "Keine passende Halle gefunden.";
    res.appendChild(p);
  }

  // Neue Halle nur anbieten, wenn es sie (auch in anderer Schreibweise) noch nicht gibt
  const exists = data.globalHalls.some((x) => hallKey(x.name) === qk);
  $("hallNew").hidden = qk.length < 2 || exists;
  $("hallNewName").textContent = q;
  const chips = $("hallNewScale");
  chips.innerHTML = "";
  Object.keys(SCALES).forEach((k) => {
    const c = document.createElement("button");
    c.type = "button";
    c.className = "chip small-chip" + (k === newHallScale ? " selected" : "");
    c.textContent = SCALES[k].name;
    c.onclick = () => { newHallScale = k; renderHallDialog(); };
    chips.appendChild(c);
  });
}

async function createHallFromDialog() {
  const name = $("hallSearch").value.trim();
  const address = $("hallNewAddress").value.trim();
  const website = normalizeWebsite($("hallNewWebsite").value);
  const btn = $("btnHallCreate");
  $("hallError").textContent = "";
  if (website && !safeWebsite(website)) {
    $("hallError").textContent = "Die Website-Adresse sieht nicht gültig aus.";
    return;
  }
  btn.disabled = true;
  try {
    if (syncCall("canUseServer")) {
      const hall = await syncCall("createHall", { name, scale: newHallScale, address, website });
      addMyHall(hall.name);
    } else {
      // Offline oder ohne Konto: lokal merken, wird beim nächsten Sync angelegt
      data.pendingHalls.push({ name, scale: newHallScale, address, website });
      data.hallScales[name] = newHallScale;
      addMyHall(name);
      syncCall("schedule");
    }
    $("dlgHall").close();
  } catch (err) {
    $("hallError").textContent = err.message || "Halle konnte nicht angelegt werden.";
  }
  btn.disabled = false;
}

function renderGrades() {
  const scale = SCALES[data.scale];
  $("scaleName").textContent = "(" + scale.name + ")";
  const grid = $("gradeGrid");
  grid.innerHTML = "";
  scale.grades.forEach((g) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "grade-btn" + (form.grade === g ? " selected" : "");
    b.textContent = g;
    if (data.scale === "color") {
      const [bg, fg] = COLORS[g];
      b.classList.add("color");
      b.style.background = bg;
      b.style.color = fg;
      b.style.borderColor = g === "Weiß" ? "#c5ccd1" : bg;
    }
    b.onclick = () => { form.grade = g; renderGrades(); updateSave(); };
    grid.appendChild(b);
  });
}

function renderResultAndAttempts() {
  document.querySelectorAll(".result-btn").forEach((b) => {
    b.classList.toggle("selected", b.dataset.result === form.result);
  });
  $("outAttempts").textContent = form.attempts;
  $("attemptsLabel").textContent = form.result === "fail" ? "Versuche" : "Versuche bis zum Top";
  $("btnMinus").disabled = form.result === "flash" || form.attempts <= minAttempts();
  $("btnPlus").disabled = form.result === "flash";
  // „Boulder abgebaut“ gibt es nur bei „Nicht geschafft“
  if (form.result !== "fail") form.gone = false;
  $("goneField").hidden = form.result !== "fail";
  $("btnGone").classList.toggle("selected", form.gone);
}

function minAttempts() {
  // Folgetag eines Projekts: Top beim ersten Versuch des Tages ist kein Flash
  if (form.result === "top" && editing && editing.pid) return 1;
  return form.result === "top" ? 2 : 1;
}

function renderTags() {
  const box = $("tagChips");
  box.innerHTML = "";
  Object.entries(TAGS).forEach(([key, label]) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "chip small-chip" + (form.tag === key ? " selected" : "");
    b.textContent = label;
    b.onclick = () => { form.tag = form.tag === key ? null : key; renderTags(); };
    box.appendChild(b);
  });
}

function renderStyles() {
  const box = $("styleChips");
  box.innerHTML = "";
  STYLES.forEach((s) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "chip small-chip" + (form.styles.includes(s) ? " selected" : "");
    b.textContent = s;
    b.onclick = () => {
      form.styles = form.styles.includes(s) ? form.styles.filter((x) => x !== s) : [...form.styles, s];
      renderStyles();
      renderDetailsInfo();
    };

    // „?“ neben Stilen, die in der Hilfe erklärt sind (GLOSSARY aus help.js)
    const term = glossaryForStyle(s);
    if (!term) {
      box.appendChild(b);
      return;
    }
    const wrap = document.createElement("span");
    wrap.className = "chip-wrap";
    const q = document.createElement("button");
    q.type = "button";
    q.className = "help-q";
    q.textContent = "?";
    q.setAttribute("aria-label", `Was ist ${term.de}?`);
    q.onclick = () => openTerm(term.id);
    wrap.append(b, q);
    box.appendChild(wrap);
  });
}

function renderPhoto() {
  $("photoPreview").hidden = !form.photoUrl;
  $("btnPhoto").hidden = !!form.photoUrl;
  if (form.photoUrl) $("photoImg").src = form.photoUrl;
}

// Kurzinfo im zugeklappten Details-Kopf
function renderDetailsInfo() {
  const parts = [];
  if (form.styles.length) parts.push(form.styles.length + " Stil" + (form.styles.length > 1 ? "e" : ""));
  if ($("inpNote").value.trim()) parts.push("Notiz");
  if (form.photo || form.keepPhoto) parts.push("Foto");
  $("detailsInfo").textContent = parts.length ? "· " + parts.join(", ") : "";
}

function updateSave() {
  const missing = [];
  if (!form.hall) missing.push("Halle");
  if (!form.grade) missing.push("Grad");
  if (!form.result) missing.push("Ergebnis");
  $("btnSave").disabled = missing.length > 0;
  $("hint").textContent = missing.length ? "Noch wählen: " + missing.join(", ") : "";
}

function clearPhoto() {
  // Beim Bearbeiten gehört die Vorschau-URL zum Listen-Cache und wird dort freigegeben
  if (form.photoUrl && !form.keepPhoto) URL.revokeObjectURL(form.photoUrl);
  form.keepPhoto = false;
  form.photo = null;
  form.photoUrl = null;
  $("inpPhoto").value = "";
  renderPhoto();
  renderDetailsInfo();
}

// ---------- Rendering: Liste ----------
const thumbUrls = new Map(); // Eintrags-ID → Objekt-URL (Cache, damit Fotos nicht ständig neu geladen werden)

async function getPhotoUrl(id) {
  if (thumbUrls.has(id)) return thumbUrls.get(id);
  let blob = await photoDB.get(id);
  if (!blob) {
    // Foto liegt evtl. nur auf dem Server (z. B. neues Gerät)
    const entry = data.entries.find((x) => x.id === id);
    if (entry) blob = await syncCall("fetchPhoto", entry);
  }
  if (!blob) return null;
  const url = URL.createObjectURL(blob);
  thumbUrls.set(id, url);
  return url;
}

function forgetPhotoUrl(id) {
  if (thumbUrls.has(id)) {
    URL.revokeObjectURL(thumbUrls.get(id));
    thumbUrls.delete(id);
  }
}

function formatDay(dateStr) {
  const [y, m, d] = dateStr.split("-").map(Number);
  const date = new Date(y, m - 1, d);
  if (dateStr === todayStr()) return "Heute";
  return date.toLocaleDateString("de-DE", { weekday: "short", day: "2-digit", month: "2-digit", year: "numeric" });
}

function renderList() {
  const list = $("list");
  list.innerHTML = "";
  syncCall("updateStatus");
  renderProjects(); // extras.js

  // Zeitraum-Auswahl (extras.js)
  const range = periodRange();
  const shown = range ? data.entries.filter((e) => e.date >= range[0] && e.date <= range[1]) : data.entries;
  $("count").textContent = shown.length ? `(${shown.length})` : "";
  renderPeriodBar(shown);

  if (!data.entries.length) {
    list.innerHTML = '<p class="empty">Noch keine Einträge. Tippe oben auf „+ Neuer Eintrag“.</p>';
    return;
  }

  const sorted = [...shown].sort((a, b) =>
    a.date === b.date ? b.ts - a.ts : (a.date < b.date ? 1 : -1));

  const idx = buildChainIndex(data.entries);
  const groups = new Map();
  sorted.forEach((e) => {
    if (!groups.has(e.date)) groups.set(e.date, []);
    groups.get(e.date).push(e);
  });

  groups.forEach((entries, date) => {
    const day = document.createElement("div");
    day.className = "day";
    const tops = entries.filter((e) => e.result !== "fail").length;
    const head = document.createElement("div");
    head.className = "day-head";
    head.innerHTML = `<span></span><span>${entries.length} Routen · ${tops} Tops</span>`;
    head.firstChild.textContent = formatDay(date);
    const sumBtn = document.createElement("button");
    sumBtn.type = "button";
    sumBtn.className = "day-sum-btn";
    sumBtn.textContent = "📊";
    sumBtn.setAttribute("aria-label", "Zusammenfassung des Tages");
    sumBtn.onclick = () => openDaySummary(date); // extras.js
    head.appendChild(sumBtn);
    day.appendChild(head);

    entries.forEach((e) => day.appendChild(renderEntry(e, idx)));
    list.appendChild(day);
  });
}

function renderEntry(e, idx) {
  const row = document.createElement("div");
  row.className = "entry";

  const badge = document.createElement("div");
  badge.className = "badge";
  badge.textContent = e.grade;
  if (e.scale === "color" && COLORS[e.grade]) {
    const [bg, fg] = COLORS[e.grade];
    badge.style.background = bg;
    badge.style.color = fg;
    badge.style.borderColor = e.grade === "Weiß" ? "#c5ccd1" : bg;
    badge.style.fontSize = ".75rem";
  }

  const main = document.createElement("div");
  main.className = "entry-main";
  const res = document.createElement("div");
  res.className = "entry-res " + e.result;
  res.textContent = RESULTS[e.result];
  if (TAGS[e.tag]) {
    const pill = document.createElement("span");
    pill.className = "tag-pill " + e.tag;
    pill.textContent = TAGS[e.tag];
    res.appendChild(pill);
  }
  if (e.gone) {
    const pill = document.createElement("span");
    pill.className = "tag-pill gone";
    pill.textContent = "🚫 abgebaut";
    res.appendChild(pill);
  }
  const sub = document.createElement("div");
  sub.className = "entry-sub";
  let v = e.attempts === 1 ? "1 Versuch" : `${e.attempts} Versuche`;
  const chain = idx && idx.get(projectKey(e));
  if (chain && chain.length > 1) {
    const upTo = chain.slice(0, chain.indexOf(e) + 1).reduce((s, x) => s + x.attempts, 0);
    v += ` (insgesamt ${upTo})`;
  }
  sub.textContent = `${v} · ${e.hall}`;
  main.append(res, sub);

  if (e.styles && e.styles.length) {
    const tags = document.createElement("div");
    tags.className = "entry-tags";
    tags.textContent = e.styles.join(" · ");
    main.appendChild(tags);
  }
  if (e.note) {
    const note = document.createElement("div");
    note.className = "entry-note";
    note.textContent = e.note;
    main.appendChild(note);
  }

  // Schnell nachtragen: nur bei „Nicht geschafft“ von heute bzw. den letzten 12 Stunden
  const recent = e.date === todayStr() || Date.now() - e.ts < 12 * 3600 * 1000;
  if (e.result === "fail" && recent && !e.gone) {
    const acts = document.createElement("div");
    acts.className = "entry-actions";
    const more = document.createElement("button");
    more.type = "button";
    more.className = "chip";
    more.textContent = "+1 Versuch";
    more.onclick = () => quickUpdate(e, { attempts: Math.min(99, e.attempts + 1) }, "+1 Versuch");
    const done = document.createElement("button");
    done.type = "button";
    done.className = "chip done";
    done.textContent = "✓ Geschafft";
    done.onclick = () => quickUpdate(e, { result: "top", attempts: Math.min(99, e.attempts + 1) }, "Geschafft");
    acts.append(more, done);
    main.appendChild(acts);
  }

  row.append(badge, main);

  if (e.hasPhoto) {
    const thumb = document.createElement("button");
    thumb.type = "button";
    thumb.className = "thumb";
    thumb.setAttribute("aria-label", "Foto ansehen");
    const img = document.createElement("img");
    img.alt = "";
    thumb.appendChild(img);
    getPhotoUrl(e.id).then((url) => { if (url) img.src = url; }).catch(() => {});
    thumb.onclick = async () => {
      const url = await getPhotoUrl(e.id).catch(() => null);
      if (!url) return;
      $("bigPhoto").src = url;
      $("dlgPhoto").showModal();
    };
    row.appendChild(thumb);
  }

  const del = document.createElement("button");
  del.type = "button";
  del.className = "del-btn";
  del.setAttribute("aria-label", "Eintrag löschen");
  del.textContent = "🗑";
  del.onclick = () => deleteEntry(e.id);
  const edit = document.createElement("button");
  edit.type = "button";
  edit.className = "edit-btn";
  edit.setAttribute("aria-label", "Eintrag bearbeiten");
  edit.textContent = "✎";
  edit.onclick = () => startEdit(e);
  const btns = document.createElement("div");
  btns.className = "entry-btns";
  btns.append(edit, del);
  row.appendChild(btns);

  return row;
}

// ---------- Aktionen ----------
let saving = false;

async function saveEntry() {
  if (editing) return saveEdit();
  if ($("btnSave").disabled || saving) return;
  saving = true;
  $("btnSave").disabled = true;

  const note = $("inpNote").value.trim();
  const entry = {
    id: newId(),
    ts: Date.now(),
    date: $("inpDate").value || todayStr(),
    hall: form.hall,
    scale: data.scale,
    grade: form.grade,
    result: form.result,
    attempts: form.attempts,
  };
  if (form.styles.length) entry.styles = [...form.styles];
  if (form.tag) entry.tag = form.tag;
  if (form.gone && form.result === "fail") entry.gone = true;
  if (note) entry.note = note;

  if (form.photo) {
    try {
      await photoDB.put(entry.id, form.photo);
      entry.hasPhoto = true;
    } catch (err) {
      alert("Das Foto konnte nicht gespeichert werden (Speicher voll?). Der Eintrag wird ohne Foto gespeichert.");
    }
  }

  data.entries.push(entry);
  syncCall("entryAdded", entry);
  data.lastHall = form.hall;
  if (!saveData()) {
    data.entries.pop();
    if (entry.hasPhoto) photoDB.del(entry.id).catch(() => {});
    saving = false;
    updateSave();
    return;
  }

  resetForm();
  closeForm();
  saving = false;
  updateSave();
  renderList();

  showToast(`Gespeichert: ${entry.grade} – ${RESULTS[entry.result]}`, () => {
    data.entries = data.entries.filter((x) => x.id !== entry.id);
    syncCall("entryRemoved", entry);
    saveData();
    if (entry.hasPhoto) {
      forgetPhotoUrl(entry.id);
      photoDB.del(entry.id).catch(() => {});
    }
    renderList();
  });
}

// Halle und Datum bleiben, Rest zurücksetzen
function resetForm() {
  form.grade = null;
  form.result = null;
  form.attempts = 1;
  form.styles = [];
  form.tag = null;
  form.gone = false;
  $("inpNote").value = "";
  clearPhoto();
  renderGrades();
  renderResultAndAttempts();
  renderTags();
  renderStyles();
  renderDetailsInfo();
}

// Formular „Neuer Eintrag“ auf- und zuklappen; die Liste steht immer darunter
function openForm() {
  $("entryCard").hidden = false;
  $("btnNewEntry").hidden = true;
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function closeForm() {
  $("entryCard").hidden = true;
  $("btnNewEntry").hidden = false;
}

// ---------- Bearbeiten ----------
// Kleine Änderung direkt aus der Liste (+1 Versuch / Geschafft), mit „Rückgängig“
function quickUpdate(e, changes, label) {
  const before = {};
  Object.keys(changes).forEach((k) => { before[k] = e[k]; });
  Object.assign(e, changes);
  syncCall("entryChanged", { entry: e });
  saveData();
  renderList();
  const v = e.attempts === 1 ? "1 Versuch" : `${e.attempts} Versuche`;
  showToast(`${label}: ${e.grade} – ${v}`, () => {
    if (!data.entries.includes(e)) return;
    Object.assign(e, before);
    syncCall("entryChanged", { entry: e });
    saveData();
    renderList();
  });
}

// Eintrag ins Formular oben laden
async function startEdit(e) {
  if (saving) return;
  if (editing) cancelEdit();
  editing = e;
  form.hall = e.hall;
  if (!data.halls.includes(e.hall)) data.halls.push(e.hall);
  if (SCALES[e.scale]) data.scale = e.scale;
  form.grade = e.grade;
  form.result = e.result;
  form.attempts = e.attempts;
  form.styles = [...(e.styles || [])];
  form.tag = e.tag || null;
  form.gone = !!e.gone;
  $("inpDate").value = e.date;
  $("inpNote").value = e.note || "";
  clearPhoto();
  if (e.hasPhoto) {
    form.keepPhoto = true;
    form.photoUrl = await getPhotoUrl(e.id).catch(() => null);
    if (editing !== e) return;
  }
  $("details").open = !!(form.styles.length || e.note || e.hasPhoto);
  $("formTitle").textContent = "✎ Eintrag bearbeiten";
  $("btnFormClose").textContent = "Abbrechen";
  $("entryCard").classList.add("editing");
  $("btnSave").textContent = "Änderungen speichern";
  renderHalls();
  renderGrades();
  renderResultAndAttempts();
  renderTags();
  renderStyles();
  renderPhoto();
  renderDetailsInfo();
  updateSave();
  openForm();
}

// Formular wieder auf „neuer Eintrag“ stellen
function endEdit() {
  editing = null;
  $("formTitle").textContent = "Neuer Eintrag";
  $("btnFormClose").textContent = "Schließen";
  $("entryCard").classList.remove("editing");
  $("btnSave").textContent = "Speichern";
  $("inpDate").value = todayStr();
  $("details").open = false;
  if (data.lastHall && data.halls.includes(data.lastHall)) form.hall = data.lastHall;
  const sc = hallScale(form.hall);
  if (sc && SCALES[sc]) data.scale = sc;
  resetForm();
  closeForm();
  renderHalls();
  updateSave();
}

function cancelEdit() {
  endEdit();
  saveData();
}

async function saveEdit() {
  if ($("btnSave").disabled || saving) return;
  const e = editing;
  if (!data.entries.includes(e)) { cancelEdit(); return; }
  saving = true;
  $("btnSave").disabled = true;

  let photoRemoved = false;
  if (form.photo) {
    // neues Foto ersetzt das alte
    try {
      await photoDB.put(e.id, form.photo);
      forgetPhotoUrl(e.id);
      e.hasPhoto = true;
      e.photoPath = undefined; // wird neu hochgeladen (gleicher Pfad, überschreibt)
    } catch (err) {
      alert("Das Foto konnte nicht gespeichert werden (Speicher voll?).");
    }
  } else if (e.hasPhoto && !form.keepPhoto) {
    // Foto wurde entfernt
    photoRemoved = true;
    forgetPhotoUrl(e.id);
    photoDB.del(e.id).catch(() => {});
    e.hasPhoto = false;
  }

  const note = $("inpNote").value.trim();
  Object.assign(e, {
    date: $("inpDate").value || e.date,
    hall: form.hall,
    scale: data.scale,
    grade: form.grade,
    result: form.result,
    attempts: form.attempts,
  });
  if (form.styles.length) e.styles = [...form.styles]; else delete e.styles;
  if (form.tag) e.tag = form.tag; else delete e.tag;
  if (form.gone && form.result === "fail") e.gone = true; else delete e.gone;
  if (note) e.note = note; else delete e.note;

  syncCall("entryChanged", { entry: e, photoRemoved });
  if (photoRemoved) e.photoPath = undefined;
  saving = false;
  endEdit();
  saveData();
  renderList();
  showToast(`Geändert: ${e.grade} – ${RESULTS[e.result]}`);
}

async function deleteEntry(id) {
  if (editing && editing.id === id) cancelEdit();
  const idx = data.entries.findIndex((x) => x.id === id);
  if (idx < 0) return;
  const [removed] = data.entries.splice(idx, 1);
  syncCall("entryRemoved", removed);

  // Foto für "Rückgängig" im Speicher behalten, dann aus der Datenbank löschen
  let photoBlob = null;
  if (removed.hasPhoto) {
    photoBlob = await photoDB.get(id).catch(() => null);
    forgetPhotoUrl(id);
    photoDB.del(id).catch(() => {});
  }

  saveData();
  renderList();
  showToast("Eintrag gelöscht", async () => {
    if (photoBlob) await photoDB.put(id, photoBlob).catch(() => { removed.hasPhoto = false; });
    data.entries.push(removed);
    syncCall("entryAdded", removed);
    saveData();
    renderList();
  });
}

let toastTimer = null;
let undoFn = null;

function showToast(text, onUndo) {
  $("toastText").textContent = text;
  undoFn = onUndo || null;
  $("btnUndo").hidden = !onUndo;
  $("toast").hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hideToast, 5000);
}

function hideToast() {
  $("toast").hidden = true;
  undoFn = null;
}

// ---------- Einstellungen ----------
const globalHall = (name) => data.globalHalls.find((x) => x.name === name) || null;

// Link zur Karten-App: iPhone/iPad → Apple Karten, sonst Google Maps.
// Es wird nichts im Hintergrund abgefragt; Daten gehen erst beim Antippen an den Kartendienst.
function mapsUrl(name) {
  const g = globalHall(name);
  const q = encodeURIComponent(g && g.address ? g.address : name);
  return /iPhone|iPad|iPod/.test(navigator.userAgent)
    ? `https://maps.apple.com/?q=${q}`
    : `https://www.google.com/maps/search/?api=1&query=${q}`;
}

// Website nur als echte http(s)-Adresse verwenden (keine „javascript:“-Links)
function safeWebsite(url) {
  return /^https?:\/\/\S+$/i.test(url || "") ? url : null;
}

function normalizeWebsite(url) {
  const u = (url || "").trim();
  if (!u) return "";
  return /^https?:\/\//i.test(u) ? u : "https://" + u;
}

let editingHall = null; // Name der Halle, deren Adresse gerade bearbeitet wird

function renderHallManage() {
  const box = $("hallManage");
  box.innerHTML = "";
  if (!data.halls.length) {
    box.innerHTML = '<p class="small">Noch keine Hallen. Füge eine über „+ Halle“ beim Eintragen hinzu.</p>';
    return;
  }
  data.halls.forEach((h) => {
    const g = globalHall(h);
    const item = document.createElement("div");
    item.className = "hall-item-wrap";

    const row = document.createElement("div");
    row.className = "hall-item";
    const info = document.createElement("div");
    info.className = "hall-info";
    const name = document.createElement("div");
    name.className = "hall-name";
    name.textContent = h;
    const sub = document.createElement("div");
    sub.className = "small";
    const scale = hallScale(h);
    sub.textContent = [scale && SCALES[scale] ? SCALES[scale].name : null, g && g.address].filter(Boolean).join(" · ");
    info.append(name, sub);

    const actions = document.createElement("div");
    actions.className = "hall-actions";
    const route = document.createElement("a");
    route.className = "hall-link";
    route.href = mapsUrl(h);
    route.target = "_blank";
    route.rel = "noopener";
    route.textContent = "📍";
    route.setAttribute("aria-label", `Route zu ${h}`);
    actions.appendChild(route);
    const site = g && safeWebsite(g.website);
    if (site) {
      const web = document.createElement("a");
      web.className = "hall-link";
      web.href = site;
      web.target = "_blank";
      web.rel = "noopener";
      web.textContent = "🌐";
      web.setAttribute("aria-label", `Website von ${h}`);
      actions.appendChild(web);
    }
    if (g && syncCall("canEditHall", g)) {
      const edit = document.createElement("button");
      edit.type = "button";
      edit.textContent = "✎";
      edit.setAttribute("aria-label", `Adresse von ${h} bearbeiten`);
      edit.onclick = () => { editingHall = editingHall === h ? null : h; renderHallManage(); };
      actions.appendChild(edit);
    }
    const del = document.createElement("button");
    del.type = "button";
    del.className = "hall-remove";
    del.setAttribute("aria-label", `${h} aus meiner Auswahl entfernen`);
    del.textContent = "✕";
    del.onclick = () => {
      if (!confirm(`„${h}“ aus deiner Auswahl entfernen? Bestehende Einträge bleiben erhalten.`)) return;
      data.halls = data.halls.filter((x) => x !== h);
      if (form.hall === h) form.hall = data.halls[0] || null;
      if (data.lastHall === h) data.lastHall = null;
      saveData();
      renderHallManage();
      renderHalls();
      updateSave();
    };
    actions.appendChild(del);
    row.append(info, actions);
    item.appendChild(row);

    if (editingHall === h && g) item.appendChild(hallInfoEditor(g));
    box.appendChild(item);
  });
}

// Adresse und Website bearbeiten (für Ersteller und Admins)
function hallInfoEditor(g) {
  const wrap = document.createElement("div");
  wrap.className = "hall-edit";
  const addr = document.createElement("input");
  addr.type = "text";
  addr.className = "text-input";
  addr.placeholder = "Adresse, z. B. Musterstraße 1, 41061 Mönchengladbach";
  addr.value = g.address || "";
  const web = document.createElement("input");
  web.type = "url";
  web.className = "text-input";
  web.placeholder = "Website (optional)";
  web.value = g.website || "";
  [addr, web].forEach((i) => { i.onkeydown = (ev) => { if (ev.key === "Enter") ev.preventDefault(); }; });
  const err = document.createElement("p");
  err.className = "form-error";
  const save = document.createElement("button");
  save.type = "button";
  save.className = "save-btn";
  save.textContent = "Speichern";
  save.onclick = async () => {
    save.disabled = true;
    err.textContent = "";
    try {
      await syncCall("updateHallInfo", { id: g.id, address: addr.value.trim(), website: normalizeWebsite(web.value) });
      editingHall = null;
      renderHallManage();
    } catch (e) {
      err.textContent = e.message || "Speichern fehlgeschlagen.";
      save.disabled = false;
    }
  };
  wrap.append(addr, web, err, save);
  return wrap;
}

// Darstellung (theme.js)
function renderThemeSettings() {
  const t = loadTheme();
  const modeBox = $("themeMode");
  modeBox.innerHTML = "";
  Object.entries(THEME_MODES).forEach(([key, label]) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "chip small-chip" + (t.mode === key ? " selected" : "");
    b.textContent = label;
    b.onclick = () => { saveTheme({ ...loadTheme(), mode: key }); renderThemeSettings(); };
    modeBox.appendChild(b);
  });
  const colorBox = $("themeColors");
  colorBox.innerHTML = "";
  Object.entries(THEME_COLORS).forEach(([key, c]) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "swatch" + (t.color === key ? " selected" : "");
    b.style.background = c.bar ? `linear-gradient(135deg, ${c.bar} 50%, ${c.sel} 50%)` : c.sel;
    b.title = c.name;
    b.setAttribute("aria-label", "Farbe " + c.name);
    b.onclick = () => { saveTheme({ ...loadTheme(), color: key }); renderThemeSettings(); };
    colorBox.appendChild(b);
  });
}

function openSettings() {
  renderThemeSettings();
  editingHall = null;
  renderHallManage();
  syncCall("renderAccount");
  $("dlgSettings").showModal();
}

// ---------- Events ----------
document.querySelectorAll(".result-btn").forEach((b) => {
  b.onclick = () => {
    form.result = b.dataset.result;
    if (form.result === "flash") form.attempts = 1;
    if (form.attempts < minAttempts()) form.attempts = minAttempts();
    renderResultAndAttempts();
    updateSave();
  };
});

$("btnMinus").onclick = () => {
  if (form.attempts > minAttempts()) form.attempts--;
  renderResultAndAttempts();
};
$("btnPlus").onclick = () => {
  if (form.attempts < 99) form.attempts++;
  renderResultAndAttempts();
};

$("inpNote").oninput = renderDetailsInfo;

$("btnPhoto").onclick = () => $("inpPhoto").click();
$("inpPhoto").onchange = async () => {
  const file = $("inpPhoto").files[0];
  if (!file) return;
  $("btnPhoto").textContent = "Foto wird verarbeitet …";
  try {
    const blob = await compressImage(file);
    clearPhoto();
    form.photo = blob;
    form.photoUrl = URL.createObjectURL(blob);
  } catch (err) {
    alert("Das Foto konnte nicht gelesen werden.");
  }
  $("btnPhoto").textContent = "📷 Foto aufnehmen";
  renderPhoto();
  renderDetailsInfo();
};
$("btnPhotoRemove").onclick = clearPhoto;

$("btnSave").onclick = saveEntry;
$("btnUndo").onclick = () => {
  const fn = undoFn;
  hideToast();
  if (fn) fn();
};
$("btnSettings").onclick = openSettings;
$("btnNewEntry").onclick = openForm;
$("btnGone").onclick = () => { form.gone = !form.gone; renderResultAndAttempts(); };
$("btnDayShare").onclick = shareSummary; // extras.js
$("periodPrev").onclick = () => stepPeriod(-1);
$("periodNext").onclick = () => stepPeriod(1);
$("periodDate").onchange = () => { if ($("periodDate").value) { period.anchor = $("periodDate").value; renderList(); } };
$("periodFrom").onchange = () => { period.from = $("periodFrom").value || null; renderList(); };
$("periodTo").onchange = () => { period.to = $("periodTo").value || null; renderList(); };
$("btnFormClose").onclick = () => (editing ? cancelEdit() : closeForm());

// ---------- Willkommen (nur beim ersten Öffnen) ----------
const WELCOME_KEY = "boulderlog.welcomed";
function showWelcome() {
  try { localStorage.setItem(WELCOME_KEY, "1"); } catch (err) { /* egal */ }
  $("dlgWelcome").showModal();
}
$("btnShowWelcome").onclick = showWelcome;

$("hallSearch").oninput = renderHallDialog;
["hallSearch", "hallNewAddress", "hallNewWebsite"].forEach((id) => {
  $(id).onkeydown = (ev) => { if (ev.key === "Enter") ev.preventDefault(); };
});
$("btnHallCreate").onclick = createHallFromDialog;

// ---------- Start ----------
$("inpDate").value = todayStr();
if (form.hall && hallScale(form.hall) && SCALES[hallScale(form.hall)]) data.scale = hallScale(form.hall);
renderHalls();
renderGrades();
renderResultAndAttempts();
renderTags();
renderStyles();
renderPhoto();
renderDetailsInfo();
updateSave();
renderList();
try {
  if (!localStorage.getItem(WELCOME_KEY)) showWelcome();
} catch (err) { /* ohne Speicher keine Willkommensseite */ }

// Offline-Start (nur über https, nicht beim lokalen Öffnen der Datei)
if ("serviceWorker" in navigator && location.protocol === "https:") {
  navigator.serviceWorker.register("sw.js").catch((err) => console.warn("Offline-Modus nicht verfügbar:", err));
}
