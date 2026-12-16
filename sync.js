"use strict";
// Server-Anbindung über Supabase: Konto (Benutzername + Passwort), Synchronisation, Gruppen.
//
// Prinzip „offline zuerst“: Einträge werden immer sofort auf dem Gerät gespeichert und
// im Hintergrund hochgeladen, sobald Netz da ist.
//
// Nutzt aus app.js: data, saveData, renderList, renderHalls, photoDB, RESULTS, COLORS, $, formatDay
// Nutzt aus stats.js: weekStart, parseDate
// Zugangsdaten stehen in config.js.

const Sync = (() => {
  const configured = typeof SUPABASE_URL === "string" && SUPABASE_URL !== ""
    && typeof SUPABASE_KEY === "string" && SUPABASE_KEY !== "";
  const libLoaded = !!(window.supabase && window.supabase.createClient);
  let sb = null;
  try {
    if (configured && libLoaded) sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
  } catch (err) {
    console.error("Supabase-Zugangsdaten in config.js prüfen:", err);
  }

  // Supabase braucht intern eine E-Mail-Adresse. Aus dem Benutzernamen wird eine
  // Schein-Adresse gebildet; an sie wird nie etwas verschickt.
  const EMAIL_DOMAIN = "boulder-logbuch.app";
  const BUCKET = "photos";

  let user = null; // { id, username }
  let syncing = false;
  let syncAgain = false;
  let lastError = null;
  let timer = null;
  let lastFullSync = 0;

  // ---------- Kleine Helfer ----------
  function h(tag, attrs, ...children) {
    const n = document.createElement(tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (v == null || v === false) continue;
        if (k === "class") n.className = v;
        else if (k === "text") n.textContent = v;
        else if (k.startsWith("on")) n[k] = v;
        else n.setAttribute(k, v === true ? "" : v);
      }
    }
    for (const c of children.flat()) if (c != null && c !== false) n.append(c);
    return n;
  }
  const card = (...children) => h("section", { class: "card group-card" }, ...children);
  const button = (text, cls, onclick) => h("button", { type: "button", class: cls, text, onclick });

  const normName = (u) => (u || "").trim().toLowerCase();
  const validName = (u) => /^[a-z0-9_.-]{3,20}$/.test(u);
  const toEmail = (u) => `${u}@${EMAIL_DOMAIN}`;

  function localDateStr(d) {
    const p = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  }

  function niceError(err) {
    const msg = (err && err.message) || String(err);
    if (/fetch|network|load failed/i.test(msg)) return "Keine Verbindung zum Server.";
    return msg;
  }

  function pendingCount() {
    return data.entries.filter((e) => !e.synced).length + (data.pendingDeletes || []).length;
  }

  // ---------- Status-Anzeige ----------
  function statusText() {
    if (!configured) return "";
    const n = pendingCount();
    const waiting = n === 1 ? "1 Änderung wartet auf Upload" : `${n} Änderungen warten auf Upload`;
    if (!libLoaded) return n ? `offline – ${waiting}` : "offline";
    if (!user) return "nur auf diesem Gerät";
    if (syncing) return "wird synchronisiert …";
    if (n) return lastError ? `keine Verbindung – ${waiting}` : waiting;
    if (lastError) return "keine Verbindung";
    return "gesichert ✓";
  }

  function updateStatus() {
    const text = statusText();
    const el = $("syncStatus");
    if (el) el.textContent = text ? "· " + text : "";
    const acc = $("accSync");
    if (acc) acc.textContent = text;
  }

  // ---------- Hooks, die app.js aufruft ----------
  function entryAdded(e) {
    e.synced = false;
    const pd = data.pendingDeletes || (data.pendingDeletes = []);
    const i = pd.findIndex((d) => d.id === e.id);
    if (i >= 0) pd.splice(i, 1);   // Löschen war noch nicht beim Server → Foto liegt dort noch
    else e.photoPath = undefined;  // ggf. schon gelöscht → Foto neu hochladen
    schedule();
  }

  function entryRemoved(e) {
    if (configured) {
      const pd = data.pendingDeletes || (data.pendingDeletes = []);
      pd.push({ id: e.id, photoPath: e.photoPath || null });
    }
    schedule();
  }

  // Foto vom Server holen, wenn es lokal fehlt (z. B. auf einem neuen Gerät)
  async function fetchPhoto(entry) {
    if (!sb || !user || !entry.photoPath) return null;
    const { data: blob, error } = await sb.storage.from(BUCKET).download(entry.photoPath);
    if (error || !blob) return null;
    await photoDB.put(entry.id, blob).catch(() => {});
    return blob;
  }

  // ---------- Synchronisation ----------
  function schedule() {
    updateStatus();
    clearTimeout(timer);
    timer = setTimeout(sync, 1500);
  }

  async function sync() {
    if (!sb || !user) { updateStatus(); return; }
    if (syncing) { syncAgain = true; return; }
    syncing = true;
    updateStatus();
    try {
      await push();
      await pull();
      lastError = null;
      lastFullSync = Date.now();
    } catch (err) {
      lastError = err;
      console.warn("Synchronisation fehlgeschlagen:", err);
    }
    syncing = false;
    updateStatus();
    if (syncAgain) { syncAgain = false; schedule(); }
  }

  async function push() {
    const pd = data.pendingDeletes || (data.pendingDeletes = []);
    while (pd.length) {
      const d = pd[0];
      if (d.photoPath) {
        const { error } = await sb.storage.from(BUCKET).remove([d.photoPath]);
        if (error) throw error;
      }
      const { error } = await sb.from("entries").delete().eq("id", d.id);
      if (error) throw error;
      if (pd[0] === d) pd.shift();
      saveData();
    }

    for (const e of data.entries.filter((x) => !x.synced)) {
      if (e.hasPhoto && !e.photoPath) {
        const blob = await photoDB.get(e.id).catch(() => null);
        if (blob) {
          const path = `${user.id}/${e.id}.jpg`;
          const { error } = await sb.storage.from(BUCKET)
            .upload(path, blob, { contentType: "image/jpeg", upsert: true });
          if (error) throw error;
          e.photoPath = path;
        } else {
          e.hasPhoto = false;
        }
      }
      const row = {
        id: e.id, user_id: user.id, date: e.date, hall: e.hall, scale: e.scale, grade: e.grade,
        result: e.result, attempts: e.attempts, styles: e.styles || [],
        photo_path: e.photoPath || null, ts: e.ts,
      };
      let { error } = await sb.from("entries").upsert(row);
      if (error) throw error;
      if (e.note) {
        ({ error } = await sb.from("entry_notes").upsert({ entry_id: e.id, user_id: user.id, note: e.note }));
      } else {
        ({ error } = await sb.from("entry_notes").delete().eq("entry_id", e.id));
      }
      if (error) throw error;
      e.synced = true;
      saveData();
    }
  }

  async function pull() {
    const [res1, res2] = await Promise.all([
      sb.from("entries").select("*").eq("user_id", user.id),
      sb.from("entry_notes").select("entry_id,note"),
    ]);
    if (res1.error) throw res1.error;
    if (res2.error) throw res2.error;
    const rows = res1.data;
    const noteMap = new Map(res2.data.map((n) => [n.entry_id, n.note]));

    // Zusammenführen erst nach dem Laden, damit zwischendurch Eingetragenes nicht verloren geht
    const pendingDel = new Set((data.pendingDeletes || []).map((d) => d.id));
    const local = new Map(data.entries.map((e) => [e.id, e]));
    const merged = rows.filter((r) => !pendingDel.has(r.id)).map((r) => {
      const l = local.get(r.id);
      if (l && !l.synced) return l; // lokale, noch nicht hochgeladene Version gewinnt
      const e = {
        id: r.id, ts: Number(r.ts), date: r.date, hall: r.hall, scale: r.scale, grade: r.grade,
        result: r.result, attempts: r.attempts, synced: true,
      };
      if (r.styles && r.styles.length) e.styles = r.styles;
      const note = noteMap.get(r.id);
      if (note) e.note = note;
      if (r.photo_path) { e.hasPhoto = true; e.photoPath = r.photo_path; }
      return e;
    });
    const serverIds = new Set(rows.map((r) => r.id));
    data.entries.forEach((e) => { if (!e.synced && !serverIds.has(e.id)) merged.push(e); });
    data.entries = merged;

    // Hallen von anderen Geräten übernehmen
    rows.forEach((r) => { if (!data.halls.includes(r.hall)) data.halls.push(r.hall); });

    saveData();
    renderList();
    renderHalls();
  }

  // ---------- Konto ----------
  async function setUser(authUser) {
    user = {
      id: authUser.id,
      username: (authUser.user_metadata && authUser.user_metadata.username) || "?",
    };
    // Reste eines anderen Kontos auf diesem Gerät nicht vermischen
    if (data.ownerId && data.ownerId !== user.id) {
      data.entries = data.entries.filter((e) => !e.synced);
      data.pendingDeletes = [];
    }
    data.ownerId = user.id;
    saveData();
    await sync();
  }

  async function register(name, pw) {
    const u = normName(name);
    if (!validName(u)) throw new Error("Benutzername: 3–20 Zeichen, nur a–z, 0–9, Punkt, Minus oder Unterstrich.");
    if (pw.length < 8) throw new Error("Das Passwort braucht mindestens 8 Zeichen.");
    const { data: res, error } = await sb.auth.signUp({
      email: toEmail(u), password: pw, options: { data: { username: u } },
    });
    if (error) {
      if (/registered|exists/i.test(error.message)) throw new Error("Dieser Benutzername ist schon vergeben.");
      throw new Error(niceError(error));
    }
    if (!res.session) {
      throw new Error("Konto angelegt, aber nicht angemeldet. In Supabase muss „Confirm email“ ausgeschaltet sein.");
    }
    await setUser(res.user);
  }

  async function login(name, pw) {
    const u = normName(name);
    if (!u || !pw) throw new Error("Bitte Benutzername und Passwort eingeben.");
    const { data: res, error } = await sb.auth.signInWithPassword({ email: toEmail(u), password: pw });
    if (error) {
      if (/invalid/i.test(error.message)) throw new Error("Benutzername oder Passwort falsch.");
      throw new Error(niceError(error));
    }
    await setUser(res.user);
  }

  async function logout() {
    await sync();
    const n = pendingCount();
    const question = n
      ? `${n} Änderung(en) sind noch nicht hochgeladen und gehen beim Abmelden verloren. Trotzdem abmelden?`
      : "Abmelden? Deine Einträge bleiben auf dem Server und sind nach dem nächsten Anmelden wieder da.";
    if (!confirm(question)) return;
    await sb.auth.signOut({ scope: "local" }).catch(() => {});
    user = null;
    data.entries = [];
    data.pendingDeletes = [];
    data.ownerId = null;
    saveData();
    await photoDB.clear().catch(() => {});
    gv.memberships = [];
    gv.selected = null;
    renderList();
    updateStatus();
    renderGroupView();
  }

  // ---------- Gruppen: Daten ----------
  const gv = {
    memberships: [],      // meine Zeilen aus group_members inkl. Gruppe
    selected: null,       // ausgewählte Gruppen-ID
    members: [],          // Mitglieder der ausgewählten Gruppe
    profiles: new Map(),  // user_id → Benutzername
    feed: [],             // Einträge der Gruppe (30 Tage)
    photoUrls: new Map(), // photo_path → signierte URL
    loading: false,
    error: null,
  };

  async function loadProfiles(ids) {
    const missing = [...new Set(ids)].filter((id) => id && !gv.profiles.has(id));
    if (!missing.length) return;
    const { data: rows, error } = await sb.from("profiles").select("id,username").in("id", missing);
    if (error) throw error;
    rows.forEach((r) => gv.profiles.set(r.id, r.username));
  }

  async function loadGroups() {
    if (!sb || !user) return;
    gv.loading = true;
    gv.error = null;
    renderGroupView();
    try {
      const { data: rows, error } = await sb.from("group_members")
        .select("group_id,status,invited_by,groups(id,name,owner_id)")
        .eq("user_id", user.id);
      if (error) throw error;
      gv.memberships = rows.filter((r) => r.groups);
      await loadProfiles(gv.memberships.filter((m) => m.status === "invited").map((m) => m.invited_by));

      const groups = gv.memberships.filter((m) => m.status === "member");
      if (!groups.some((m) => m.group_id === gv.selected)) {
        gv.selected = groups.length ? groups[0].group_id : null;
      }
      if (gv.selected) await loadGroup(gv.selected);
    } catch (err) {
      gv.error = niceError(err);
      console.warn(err);
    }
    gv.loading = false;
    renderGroupView();
  }

  async function loadGroup(gid) {
    const { data: mem, error } = await sb.from("group_members").select("user_id,status").eq("group_id", gid);
    if (error) throw error;
    gv.members = mem;
    await loadProfiles(mem.map((m) => m.user_id));

    const ids = mem.filter((m) => m.status === "member").map((m) => m.user_id);
    const since = new Date();
    since.setDate(since.getDate() - 30);
    const { data: rows, error: e2 } = await sb.from("entries")
      .select("id,user_id,date,hall,scale,grade,result,attempts,styles,photo_path,ts")
      .in("user_id", ids)
      .gte("date", localDateStr(since))
      .order("date", { ascending: false })
      .order("ts", { ascending: false })
      .limit(300);
    if (e2) throw e2;
    gv.feed = rows;

    gv.photoUrls = new Map();
    const paths = rows.filter((r) => r.photo_path).map((r) => r.photo_path);
    if (paths.length) {
      const { data: urls } = await sb.storage.from(BUCKET).createSignedUrls(paths, 3600);
      (urls || []).forEach((u) => { if (u.signedUrl) gv.photoUrls.set(u.path, u.signedUrl); });
    }
  }

  // Aktion ausführen, Fehler anzeigen, danach neu laden
  async function act(fn) {
    try {
      const { error } = await fn();
      if (error) throw error;
    } catch (err) {
      alert(niceError(err));
    }
    await loadGroups();
  }

  // ---------- Gruppen: Ansicht ----------
  function renderGroupView() {
    const root = $("groupRoot");
    if (!root) return;
    root.innerHTML = "";

    if (!configured) {
      root.append(card(
        h("h3", { text: "Gruppen" }),
        h("p", { class: "small", text: "Der Server ist noch nicht eingerichtet. Das Logbuch funktioniert trotzdem ganz normal auf diesem Gerät." }),
      ));
      return;
    }
    if (!sb) {
      root.append(card(
        h("h3", { text: "Keine Verbindung" }),
        h("p", { class: "small", text: "Der Server ist gerade nicht erreichbar. Deine Einträge werden auf dem Gerät gespeichert und später hochgeladen." }),
      ));
      return;
    }
    if (!user) {
      root.append(loginCard());
      return;
    }

    root.append(accountCard());
    if (gv.error) root.append(h("p", { class: "group-error", text: gv.error }));

    gv.memberships.filter((m) => m.status === "invited").forEach((m) => root.append(inviteCard(m)));
    root.append(groupsCard());

    const sel = gv.memberships.find((m) => m.group_id === gv.selected && m.status === "member");
    if (sel) {
      root.append(rankingCard(), feedCard(), membersCard(sel));
    }
    updateStatus();
  }

  function loginCard() {
    const name = h("input", {
      type: "text", class: "text-input", placeholder: "Benutzername", autocomplete: "username",
      autocapitalize: "none", autocorrect: "off", spellcheck: "false", "aria-label": "Benutzername",
    });
    const pw = h("input", {
      type: "password", class: "text-input", placeholder: "Passwort (mind. 8 Zeichen)",
      autocomplete: "current-password", "aria-label": "Passwort",
    });
    const err = h("p", { class: "form-error" });
    const run = async (fn, btn) => {
      err.textContent = "";
      btn.disabled = true;
      try {
        await fn(name.value, pw.value);
        renderGroupView();
        loadGroups();
      } catch (e) {
        err.textContent = niceError(e);
        btn.disabled = false;
      }
    };
    const bLogin = button("Anmelden", "save-btn", () => run(login, bLogin));
    const bReg = button("Neues Konto erstellen", "secondary-btn", () => run(register, bReg));
    return card(
      h("h3", { text: "Konto" }),
      h("p", { class: "small", text: "Mit einem Konto werden deine Einträge auf dem Server gesichert und du kannst sie in Gruppen mit Freunden teilen. Ohne Konto funktioniert das Logbuch wie bisher nur auf diesem Gerät." }),
      name, pw, err, bLogin, bReg,
      h("p", { class: "small", text: "Neues Konto: Benutzername frei wählen (3–20 Zeichen, a–z, 0–9, . _ -). Ein vergessenes Passwort kann nur die Person zurücksetzen, die den Server betreut." }),
    );
  }

  function accountCard() {
    return card(
      h("div", { class: "acc-row" },
        h("div", {},
          h("div", { class: "acc-name" }, "Angemeldet als ", h("strong", { text: user.username })),
          h("div", { class: "small", id: "accSync", text: statusText() }),
        ),
        button("Abmelden", "link-btn", logout),
      ),
      button(gv.loading ? "Lädt …" : "↻ Aktualisieren", "secondary-btn", async () => { await sync(); await loadGroups(); }),
    );
  }

  function inviteCard(m) {
    const who = gv.profiles.get(m.invited_by) || "Jemand";
    const respond = (accept) => act(() => sb.rpc("respond_invite", { p_group: m.group_id, p_accept: accept }));
    return card(
      h("p", { class: "invite-text" },
        h("strong", { text: who }), " lädt dich in die Gruppe ",
        h("strong", { text: `„${m.groups.name}“` }), " ein."),
      h("p", { class: "small", text: "Wenn du annimmst, sieht die Gruppe deine Einträge (ohne Notizen) und du ihre." }),
      h("div", { class: "btn-row" },
        button("Annehmen", "save-btn", () => respond(true)),
        button("Ablehnen", "secondary-btn", () => respond(false)),
      ),
    );
  }

  function groupsCard() {
    const groups = gv.memberships.filter((m) => m.status === "member");
    const chips = h("div", { class: "chips" });
    groups.forEach((m) => {
      chips.append(button(m.groups.name, "chip" + (m.group_id === gv.selected ? " selected" : ""), () => {
        gv.selected = m.group_id;
        loadGroups();
      }));
    });
    chips.append(button("+ Neue Gruppe", "chip add", () => {
      const name = (prompt("Name der Gruppe:") || "").trim();
      if (!name) return;
      act(async () => {
        const res = await sb.rpc("create_group", { p_name: name.slice(0, 40) });
        if (!res.error) gv.selected = res.data;
        return res;
      });
    }));
    return card(
      h("h3", { text: "Meine Gruppen" }),
      groups.length ? null : h("p", { class: "small", text: "Du bist noch in keiner Gruppe. Erstelle eine und lade Freunde per Benutzername ein." }),
      chips,
    );
  }

  function rankingCard() {
    const thisWeek = weekStart(new Date()).getTime();
    const stats = new Map();
    gv.members.filter((m) => m.status === "member").forEach((m) => {
      stats.set(m.user_id, { id: m.user_id, routes: 0, tops: 0, flashes: 0 });
    });
    gv.feed.forEach((r) => {
      if (weekStart(parseDate(r.date)).getTime() !== thisWeek) return;
      const s = stats.get(r.user_id);
      if (!s) return;
      s.routes++;
      if (r.result !== "fail") s.tops++;
      if (r.result === "flash") s.flashes++;
    });
    const list = [...stats.values()].sort((a, b) => b.tops - a.tops || b.flashes - a.flashes || b.routes - a.routes);

    return card(
      h("h3", { text: "Diese Woche" }),
      h("div", { class: "rank-list" }, list.map((s, i) => h("div", { class: "rank-row" + (s.id === user.id ? " me" : "") },
        h("span", { class: "rank-pos", text: `${i + 1}.` }),
        h("span", { class: "rank-name", text: gv.profiles.get(s.id) || "?" }),
        h("span", { class: "rank-val", text: `${s.tops} Tops · ${s.flashes} ⚡ · ${s.routes} Routen` }),
      ))),
    );
  }

  function feedCard() {
    const c = card(h("h3", { text: "Letzte 30 Tage" }));
    if (!gv.feed.length) {
      c.append(h("p", { class: "small", text: "Noch keine Einträge in den letzten 30 Tagen." }));
      return c;
    }
    const byDay = new Map();
    gv.feed.forEach((r) => {
      if (!byDay.has(r.date)) byDay.set(r.date, []);
      byDay.get(r.date).push(r);
    });
    byDay.forEach((rows, date) => {
      c.append(h("div", { class: "feed-day", text: formatDay(date) }));
      rows.forEach((r) => c.append(feedEntry(r)));
    });
    return c;
  }

  function feedEntry(r) {
    const badge = h("div", { class: "badge", text: r.grade });
    if (r.scale === "color" && COLORS[r.grade]) {
      const [bg, fg] = COLORS[r.grade];
      badge.style.background = bg;
      badge.style.color = fg;
      badge.style.borderColor = r.grade === "Weiß" ? "#c5ccd1" : bg;
      badge.style.fontSize = ".75rem";
    }
    const v = r.attempts === 1 ? "1 Versuch" : `${r.attempts} Versuche`;
    const main = h("div", { class: "entry-main" },
      h("div", { class: "feed-name", text: gv.profiles.get(r.user_id) || "?" }),
      h("div", { class: "entry-res " + r.result, text: RESULTS[r.result] }),
      h("div", { class: "entry-sub", text: `${v} · ${r.hall}` }),
      r.styles && r.styles.length ? h("div", { class: "entry-tags", text: r.styles.join(" · ") }) : null,
    );
    const row = h("div", { class: "entry feed-entry" }, badge, main);
    const url = r.photo_path && gv.photoUrls.get(r.photo_path);
    if (url) {
      row.append(h("button", {
        type: "button", class: "thumb", "aria-label": "Foto ansehen",
        onclick: () => { $("bigPhoto").src = url; $("dlgPhoto").showModal(); },
      }, h("img", { src: url, alt: "", loading: "lazy" })));
    }
    return row;
  }

  function membersCard(sel) {
    const gid = sel.group_id;
    const isOwner = sel.groups.owner_id === user.id;
    const c = card(h("h3", { text: `Mitglieder von „${sel.groups.name}“` }));

    gv.members
      .slice()
      .sort((a, b) => (a.status === b.status ? 0 : a.status === "member" ? -1 : 1))
      .forEach((m) => {
        const name = gv.profiles.get(m.user_id) || "?";
        const extra = [];
        if (m.user_id === sel.groups.owner_id) extra.push("Leitung");
        if (m.status === "invited") extra.push("eingeladen");
        const row = h("div", { class: "member-row" },
          h("span", {}, name, extra.length ? h("span", { class: "member-extra", text: ` (${extra.join(", ")})` }) : null),
        );
        if (isOwner && m.user_id !== user.id) {
          row.append(h("button", {
            type: "button", class: "member-remove", text: "✕", "aria-label": `${name} entfernen`,
            onclick: () => {
              if (!confirm(`${name} aus der Gruppe entfernen?`)) return;
              act(() => sb.from("group_members").delete().eq("group_id", gid).eq("user_id", m.user_id));
            },
          }));
        }
        c.append(row);
      });

    if (isOwner) {
      const inp = h("input", {
        type: "text", class: "text-input", placeholder: "Benutzername einladen",
        autocapitalize: "none", autocorrect: "off", spellcheck: "false", "aria-label": "Benutzername einladen",
      });
      const invite = () => {
        const u = normName(inp.value);
        if (!u) return;
        act(() => sb.rpc("invite_user", { p_group: gid, p_username: u }));
      };
      inp.onkeydown = (ev) => { if (ev.key === "Enter") invite(); };
      c.append(h("div", { class: "invite-row" }, inp, button("Einladen", "invite-btn", invite)));
      c.append(button("Gruppe löschen", "danger-btn", () => {
        if (!confirm(`Gruppe „${sel.groups.name}“ für alle löschen? Die Einträge der Mitglieder bleiben erhalten.`)) return;
        gv.selected = null;
        act(() => sb.from("groups").delete().eq("id", gid));
      }));
    } else {
      c.append(button("Gruppe verlassen", "danger-btn", () => {
        if (!confirm(`Gruppe „${sel.groups.name}“ verlassen?`)) return;
        gv.selected = null;
        act(() => sb.from("group_members").delete().eq("group_id", gid).eq("user_id", user.id));
      }));
    }
    return c;
  }

  function openGroupView() {
    renderGroupView();
    if (user) loadGroups();
  }

  // ---------- Start ----------
  async function init() {
    window.addEventListener("online", schedule);
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible" && Date.now() - lastFullSync > 30000) sync();
    });
    if (!sb) { updateStatus(); return; }
    try {
      const { data: res } = await sb.auth.getSession();
      if (res && res.session) await setUser(res.session.user);
    } catch (err) {
      console.warn(err);
    }
    updateStatus();
    if (!$("viewGroup").hidden) renderGroupView();
  }

  init();

  return { entryAdded, entryRemoved, fetchPhoto, openGroupView, updateStatus };
})();
