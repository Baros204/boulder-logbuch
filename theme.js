"use strict";
// Darstellung (Hell/Dunkel, Farbe). Wird im <head> geladen, damit beim Start nichts aufblitzt.
// Gilt pro Gerät, wird nicht synchronisiert.

const THEME_KEY = "boulderlog.theme";

const THEME_COLORS = {
  classic: { name: "Klassisch", sel: "#2f7d5b", bar: "#1f2a33" },
  blau:    { name: "Blau",      sel: "#2a6fd6" },
  lila:    { name: "Lila",      sel: "#7b4bc4" },
  petrol:  { name: "Petrol",    sel: "#0f7c8a" },
  orange:  { name: "Orange",    sel: "#c25e00" },
  pink:    { name: "Pink",      sel: "#c2407e" },
};

const THEME_MODES = { auto: "Automatisch", light: "☀ Hell", dark: "🌙 Dunkel" };

function loadTheme() {
  try {
    const t = JSON.parse(localStorage.getItem(THEME_KEY)) || {};
    return {
      mode: THEME_MODES[t.mode] ? t.mode : "auto",
      color: THEME_COLORS[t.color] ? t.color : "classic",
    };
  } catch (err) {
    return { mode: "auto", color: "classic" };
  }
}

// Farbe a mit Farbe b mischen (share = Anteil von a)
function mixHex(a, b, share) {
  const p = (h, i) => parseInt(h.slice(1 + i * 2, 3 + i * 2), 16);
  const c = [0, 1, 2].map((i) => Math.round(p(a, i) * share + p(b, i) * (1 - share)));
  return "#" + c.map((x) => x.toString(16).padStart(2, "0")).join("");
}

function applyTheme(t) {
  const prefersDark = window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
  const dark = t.mode === "dark" || (t.mode === "auto" && prefersDark);
  const root = document.documentElement;
  root.dataset.theme = dark ? "dark" : "light";

  const c = THEME_COLORS[t.color];
  const bar = c.bar && !dark ? c.bar
    : mixHex(c.sel, dark ? "#0b0f12" : "#10161b", c.bar ? 0.12 : (dark ? 0.28 : 0.38));
  root.style.setProperty("--sel", c.sel);
  root.style.setProperty("--bar", bar);

  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", bar);
}

function saveTheme(t) {
  try { localStorage.setItem(THEME_KEY, JSON.stringify(t)); } catch (err) { /* egal */ }
  applyTheme(t);
}

applyTheme(loadTheme());
// „Automatisch“: auf Umschalten des Handys reagieren
if (window.matchMedia) {
  const mq = window.matchMedia("(prefers-color-scheme: dark)");
  const onChange = () => applyTheme(loadTheme());
  if (mq.addEventListener) mq.addEventListener("change", onChange);
  else if (mq.addListener) mq.addListener(onChange);
}
