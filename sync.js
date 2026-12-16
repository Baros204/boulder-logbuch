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
  const CMP_DAYS = 90; // Zeitraum für den Gruppenvergleich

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

  // Pfad des Fotos auf dem Server (auch wenn es nach einem Austausch noch nicht neu hochgeladen ist)
  function serverPhotoPath(e) {
    if (e.photoPath) return e.photoPath;
    return e.hasPhoto && user ? `${user.id}/${e.id}.jpg` : null;
  }

  function entryRemoved(e) {
    if (configured) {
      const pd = data.pendingDeletes || (data.pendingDeletes = []);
      pd.push({ id: e.id, photoPath: serverPhotoPath(e) });
    }
    schedule();
  }

  // Eintrag wurde bearbeitet → beim nächsten Abgleich neu hochladen (upsert)
  function entryChanged({ entry, photoRemoved }) {
    entry.synced = false;
    if (photoRemoved && configured) {
      const path = entry.photoPath || (user ? `${user.id}/${entry.id}.jpg` : null);
      if (path) (data.pendingPhotoDeletes || (data.pendingPhotoDeletes = [])).push(path);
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
      await refreshHalls();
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

    // entfernte Fotos bearbeiteter Einträge
    const ppd = data.pendingPhotoDeletes || (data.pendingPhotoDeletes = []);
    while (ppd.length) {
      const path = ppd[0];
      const { error } = await sb.storage.from(BUCKET).remove([path]);
      if (error) throw error;
      if (ppd[0] === path) ppd.shift();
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
        photo_path: e.photoPath || null, ts: e.ts, tag: e.tag || null,
        pid: e.pid || null, gone: !!e.gone,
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
      if (r.tag) e.tag = r.tag;
      if (r.pid) e.pid = r.pid;
      if (r.gone) e.gone = true;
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

  // ---------- Gemeinsame Hallen ----------
  const hallKeyOf = (n) => hallKey(n); // aus app.js

  async function fetchHalls() {
    let { data: rows, error } = await sb.from("halls").select("id,name,scale,address,website,created_by").order("name");
    if (error) {
      // Adress-Erweiterung (supabase-hallen-adresse.sql) evtl. noch nicht ausgeführt
      ({ data: rows, error } = await sb.from("halls").select("id,name,scale,created_by").order("name"));
    }
    if (error) return null; // Tabelle fehlt (supabase-hallen.sql noch nicht ausgeführt) → Funktion aus
    data.globalHalls = rows;
    return rows;
  }

  // Häufigste Skala meiner Einträge in dieser Halle
  function guessScale(name) {
    const count = {};
    data.entries.filter((e) => e.hall === name).forEach((e) => { count[e.scale] = (count[e.scale] || 0) + 1; });
    const best = Object.entries(count).sort((a, b) => b[1] - a[1])[0];
    return data.hallScales[name] || (best && best[0]) || data.scale;
  }

  async function refreshHalls() {
    if (!(await fetchHalls())) return;
    const known = () => new Map(data.globalHalls.map((g) => [hallKeyOf(g.name), g]));

    // 1) Offline angelegte Hallen und – einmalig – alle bisherigen eigenen Hallen übernehmen
    const toCreate = data.pendingHalls.map((p) => ({ name: p.name, scale: p.scale, address: p.address, website: p.website }));
    if (!data.hallsMigrated) {
      data.halls.forEach((n) => toCreate.push({ name: n, scale: guessScale(n) }));
    }
    let created = false;
    for (const c of toCreate) {
      if (known().has(hallKeyOf(c.name)) || hallKeyOf(c.name).length < 2) continue;
      const { error } = await sb.rpc("create_hall", hallArgs(c));
      if (error) console.warn("Halle nicht angelegt:", c.name, error.message);
      created = true;
    }
    if (created) await fetchHalls();
    data.pendingHalls = [];
    data.hallsMigrated = true;

    // 2) Meine Hallen an die gemeinsame Schreibweise angleichen; verschwundene entfernen
    const map = known();
    const mine = [];
    data.halls.forEach((n) => {
      const g = map.get(hallKeyOf(n));
      if (!g) return; // vom Admin gelöscht oder umbenannt
      if (g.name !== n) {
        data.entries.forEach((e) => { if (e.hall === n) { e.hall = g.name; e.synced = false; } });
        if (form.hall === n) form.hall = g.name;
        if (data.lastHall === n) data.lastHall = g.name;
      }
      if (!mine.includes(g.name)) mine.push(g.name);
    });
    // Hallen aus meinen Einträgen (z. B. nach Umbenennung durch den Admin) ergänzen
    data.entries.forEach((e) => {
      if (map.has(hallKeyOf(e.hall)) && !mine.includes(map.get(hallKeyOf(e.hall)).name)) {
        mine.push(map.get(hallKeyOf(e.hall)).name);
      }
    });
    data.halls = mine;
    data.hallScales = {};
    if (form.hall && !mine.includes(form.hall)) form.hall = mine[0] || null;
    saveData();

    if (form.hall) selectHall(form.hall); // Skala ggf. umstellen, rendert die Buttons neu
    else { renderHalls(); updateSave(); }
    renderList();
    if (data.entries.some((e) => !e.synced)) schedule(); // angeglichene Namen hochladen
    if ($("dlgSettings").open) { renderAccount(); renderHallManage(); }
  }

  // Adresse/Website nur mitschicken, wenn vorhanden (funktioniert so auch vor der Adress-Erweiterung)
  function hallArgs({ name, scale, address, website }) {
    const args = { p_name: name, p_scale: scale };
    if (address) args.p_address = address;
    if (website) args.p_website = website;
    return args;
  }

  async function createHall(hall) {
    const { data: row, error } = await sb.rpc("create_hall", hallArgs(hall));
    if (error) throw new Error(niceError(error));
    data.globalHalls.push(row);
    saveData();
    return row;
  }

  // ---------- Konto ----------
  async function setUser(authUser) {
    user = {
      id: authUser.id,
      username: (authUser.user_metadata && authUser.user_metadata.username) || "?",
      isAdmin: false,
    };
    try {
      // "*" statt einzelner Spalten: funktioniert auch, wenn is_admin/display_name noch fehlen
      const { data: prof } = await sb.from("profiles").select("*").eq("id", user.id).maybeSingle();
      user.isAdmin = !!(prof && prof.is_admin);
      if (prof) user.username = prof.display_name || prof.username;
      user.mustChangePw = !!(prof && prof.must_change_pw);
    } catch (err) { /* Spalte fehlt noch → kein Admin */ }
    // Reste eines anderen Kontos auf diesem Gerät nicht vermischen
    if (data.ownerId && data.ownerId !== user.id) {
      data.entries = data.entries.filter((e) => !e.synced);
      data.pendingDeletes = [];
    }
    data.ownerId = user.id;
    saveData();
    if (user.mustChangePw) openPasswordDialog(true);
    await sync();
  }

  // ---------- Passwort ----------
  function openPasswordDialog(forced) {
    $("pwInfo").textContent = forced
      ? "Du hast dich mit einem vorläufigen Passwort angemeldet. Bitte lege jetzt dein eigenes Passwort fest."
      : "Lege ein neues Passwort für dein Konto fest.";
    $("pwNew1").value = "";
    $("pwNew2").value = "";
    $("pwError").textContent = "";
    if (!$("dlgPw").open) $("dlgPw").showModal();
  }

  async function savePassword() {
    const p1 = $("pwNew1").value;
    const p2 = $("pwNew2").value;
    const err = $("pwError");
    err.textContent = "";
    if (p1.length < 8) { err.textContent = "Das Passwort braucht mindestens 8 Zeichen."; return; }
    if (p1 !== p2) { err.textContent = "Die beiden Passwörter stimmen nicht überein."; return; }
    const btn = $("btnPwSave");
    btn.disabled = true;
    try {
      const { error } = await sb.auth.updateUser({ password: p1 });
      if (error) throw error;
      await sb.rpc("password_changed");
      user.mustChangePw = false;
      $("dlgPw").close();
      showToast("Neues Passwort gespeichert");
      renderAccount();
    } catch (e) {
      err.textContent = /different|same/i.test(e.message || "")
        ? "Das neue Passwort muss sich vom alten unterscheiden."
        : niceError(e);
    }
    btn.disabled = false;
  }

  // „Passwort vergessen?“ – Anfrage an den Admin
  async function requestReset(nameInput, errEl) {
    const u = normName(nameInput.value || prompt("Dein Benutzername:") || "");
    if (!u) return;
    const { error } = await sb.rpc("request_password_reset", { p_username: u });
    if (error) {
      errEl.textContent = /function|schema cache/i.test(error.message)
        ? "Passwort-Anfragen sind auf dem Server noch nicht eingerichtet."
        : niceError(error);
      return;
    }
    alert(`Anfrage für „${u}“ ist gestellt.\n\nSag der Person, die die App betreut (Admin), kurz Bescheid. Sie gibt dir ein vorläufiges Passwort. Damit meldest du dich an und legst danach dein eigenes Passwort fest.`);
  }

  async function register(name, pw) {
    const u = normName(name);
    if (!validName(u)) throw new Error("Benutzername: 3–20 Zeichen, nur a–z, 0–9, Punkt, Minus oder Unterstrich.");
    if (pw.length < 8) throw new Error("Das Passwort braucht mindestens 8 Zeichen.");
    const { data: res, error } = await sb.auth.signUp({
      email: toEmail(u), password: pw, options: { data: { username: u, display_name: name.trim() } },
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
    data.pendingPhotoDeletes = [];
    data.ownerId = null;
    saveData();
    await photoDB.clear().catch(() => {});
    gv.memberships = [];
    gv.selected = null;
    renderList();
    updateStatus();
    renderGroupView();
    renderAccount();
    renderHallManage(); // aus app.js
  }

  // ---------- Gruppen: Daten ----------
  const gv = {
    memberships: [],      // meine Zeilen aus group_members inkl. Gruppe
    selected: null,       // ausgewählte Gruppen-ID
    members: [],          // Mitglieder der ausgewählten Gruppe
    profiles: new Map(),  // user_id → Benutzername
    feed: [],             // Einträge der Gruppe (30 Tage)
    rows: [],             // Einträge der Gruppe (90 Tage, für den Vergleich)
    cmpHall: null,        // Vergleich: gewählte Halle
    cmpGrade: null,       // Vergleich: gewählter Grad
    photoUrls: new Map(), // photo_path → signierte URL
    loading: false,
    editHall: null,       // Admin: gerade bearbeitete Halle
    error: null,
  };

  async function loadProfiles(ids) {
    const missing = [...new Set(ids)].filter((id) => id && !gv.profiles.has(id));
    if (!missing.length) return;
    const { data: rows, error } = await sb.from("profiles").select("*").in("id", missing);
    if (error) throw error;
    rows.forEach((r) => gv.profiles.set(r.id, r.display_name || r.username));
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
    since.setDate(since.getDate() - CMP_DAYS);
    const { data: rows, error: e2 } = await sb.from("entries")
      .select("id,user_id,date,hall,scale,grade,result,attempts,styles,photo_path,ts,tag,pid,gone")
      .in("user_id", ids)
      .gte("date", localDateStr(since))
      .order("date", { ascending: false })
      .order("ts", { ascending: false })
      .limit(3000);
    if (e2) throw e2;
    gv.rows = rows; // für den Vergleich (90 Tage)
    const feedSince = new Date();
    feedSince.setDate(feedSince.getDate() - 30);
    const feedFrom = localDateStr(feedSince);
    gv.feed = rows.filter((r) => r.date >= feedFrom).slice(0, 300);

    gv.photoUrls = new Map();
    const paths = gv.feed.filter((r) => r.photo_path).map((r) => r.photo_path);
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
      root.append(card(
        h("h3", { text: "Gruppen" }),
        h("p", { text: "Um einer Gruppe beizutreten oder eine zu gründen, brauchst du ein kostenloses Konto mit Benutzername und Passwort. Eine E-Mail-Adresse ist nicht nötig." }),
        h("p", { class: "small", text: "Alle Einträge, die du bisher ohne Konto angelegt hast, werden beim Registrieren oder Anmelden automatisch in dein Konto übernommen." }),
        button("Konto anlegen oder anmelden", "save-btn", () => openSettings()), // aus app.js
      ));
      return;
    }

    if (gv.error) root.append(h("p", { class: "group-error", text: gv.error }));

    gv.memberships.filter((m) => m.status === "invited").forEach((m) => root.append(inviteCard(m)));
    root.append(groupsCard());

    const sel = gv.memberships.find((m) => m.group_id === gv.selected && m.status === "member");
    if (sel) {
      root.append(rankingCard(), compareCard(), feedCard(), membersCard(sel));
    }
  }

  // ---------- Konto in den Einstellungen ----------
  function renderAccount() {
    const box = $("accountBox");
    const admin = $("adminBox");
    if (!box) return;
    box.innerHTML = "";
    if (admin) admin.innerHTML = "";

    if (!configured) {
      box.append(h("p", { class: "small", text: "Der Server ist nicht eingerichtet. Das Logbuch speichert nur auf diesem Gerät." }));
      return;
    }
    if (!sb) {
      box.append(h("p", { class: "small", text: "Keine Verbindung zum Server. Deine Einträge werden auf dem Gerät gespeichert und später hochgeladen." }));
      return;
    }
    if (!user) {
      box.append(loginForm());
      return;
    }
    box.append(
      h("div", { class: "acc-row" },
        h("div", {},
          h("div", { class: "acc-name" }, "Angemeldet als ", h("strong", { text: user.username }), " ",
            button("✎", "link-btn", changeDisplayName)),
          h("div", { class: "small", id: "accSync", text: statusText() }),
        ),
        button("Abmelden", "link-btn", logout),
      ),
      ...(user.mustChangePw
        ? [h("p", { class: "form-error", text: "Du nutzt noch ein vorläufiges Passwort. Bitte ändere es." })]
        : []),
      button("🔑 Passwort ändern", "secondary-btn", () => openPasswordDialog(false)),
      button("↻ Jetzt synchronisieren", "secondary-btn", async () => {
        await sync();
        renderAccount();
        renderHallManage(); // aus app.js
      }),
    );
    if (admin && user.isAdmin && data.globalHalls.length) admin.append(hallAdminSection());
    if (admin && user.isAdmin) admin.append(passwordAdminSection());
  }

  // Groß-/Kleinschreibung des Namens ändern (Anmeldung bleibt unabhängig davon)
  async function changeDisplayName() {
    const name = (prompt("Schreibweise deines Namens (nur Groß-/Kleinschreibung änderbar):", user.username) || "").trim();
    if (!name || name === user.username) return;
    const { error } = await sb.rpc("set_display_name", { p_name: name });
    if (error) {
      alert(/function|schema cache/i.test(error.message)
        ? "Dafür fehlt noch das SQL-Update (supabase-art.sql) in Supabase."
        : niceError(error));
      return;
    }
    user.username = name;
    gv.profiles.set(user.id, name);
    renderAccount();
  }

  function loginForm() {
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
        renderAccount();
        renderHallManage(); // aus app.js
        if (!$("viewGroup").hidden) openGroupView();
      } catch (e) {
        err.textContent = niceError(e);
        btn.disabled = false;
      }
    };
    const bLogin = button("Anmelden", "save-btn", () => run(login, bLogin));
    const bReg = button("Neues Konto erstellen", "secondary-btn", () => run(register, bReg));
    // Enter im Formular soll anmelden, nicht den Dialog schließen
    [name, pw].forEach((i) => {
      i.onkeydown = (ev) => { if (ev.key === "Enter") { ev.preventDefault(); bLogin.click(); } };
    });
    return h("div", { class: "login-form" },
      h("p", { class: "small", text: "Mit einem Konto werden deine Einträge gesichert und du kannst sie in Gruppen mit Freunden teilen. Ohne Konto funktioniert das Logbuch nur auf diesem Gerät. Einträge, die du schon ohne Konto angelegt hast, werden beim Registrieren oder Anmelden übernommen." }),
      name, pw, err, bLogin, bReg,
      button("Passwort vergessen?", "link-btn forgot-btn", () => requestReset(name, err)),
      h("p", { class: "small", text: "Neues Konto: Benutzername frei wählen (3–20 Zeichen, a–z, 0–9, . _ -). Ein vergessenes Passwort setzt der Admin der App für dich zurück." }),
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
    chips.append(button(gv.loading ? "Lädt …" : "↻", "chip", async () => { await sync(); await loadGroups(); }));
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

  // ---------- Vergleich: letzte 90 Tage, eine Halle, ohne Warm-ups/Wiederholungen ----------
  function compareCard() {
    const members = gv.members.filter((m) => m.status === "member").map((m) => m.user_id);
    const rows = (gv.rows || []).filter((r) => r.tag !== "warmup" && r.tag !== "repeat");
    const c = card(h("h3", { text: "Vergleich" }),
      h("p", { class: "small", text: `Letzte ${CMP_DAYS} Tage · ohne Warm-ups & Wiederholungen · Grade nur innerhalb einer Halle vergleichbar` }));
    if (!rows.length) {
      c.append(h("p", { class: "small", text: "Noch keine Einträge zum Vergleichen." }));
      return c;
    }

    // Hallen nach Anzahl Einträgen; Standard = meistgenutzte
    const hallCount = new Map();
    rows.forEach((r) => hallCount.set(r.hall, (hallCount.get(r.hall) || 0) + 1));
    const halls = [...hallCount.keys()].sort((a, b) => hallCount.get(b) - hallCount.get(a));
    if (!halls.includes(gv.cmpHall)) { gv.cmpHall = halls[0]; gv.cmpGrade = null; }
    if (halls.length > 1) {
      c.append(h("div", { class: "chips cmp-chips" }, halls.map((n) => button(n,
        "chip small-chip" + (n === gv.cmpHall ? " selected" : ""),
        () => { gv.cmpHall = n; gv.cmpGrade = null; renderGroupView(); }))));
    }

    const inHall = rows.filter((r) => r.hall === gv.cmpHall);
    // Skala der Halle = häufigste Skala ihrer Einträge
    const scCount = new Map();
    inHall.forEach((r) => scCount.set(r.scale, (scCount.get(r.scale) || 0) + 1));
    const scale = [...scCount.keys()].sort((a, b) => scCount.get(b) - scCount.get(a))[0];
    const grades = (SCALES[scale] || { grades: [] }).grades;
    const rel = inHall.filter((r) => r.scale === scale && grades.includes(r.grade));

    const stat = (rs) => {
      const tops = rs.filter((r) => r.result !== "fail");
      const flashes = rs.filter((r) => r.result === "flash").length;
      const maxIdx = tops.reduce((m, r) => Math.max(m, grades.indexOf(r.grade)), -1);
      return {
        days: new Set(rs.map((r) => r.date)).size,
        routes: rs.length,
        tops: tops.length,
        max: maxIdx,
        flashRate: rs.length ? flashes / rs.length : null,
        avgAtt: tops.length ? tops.reduce((n, r) => n + attemptsToTop(r, chainIdx), 0) / tops.length : null,
      };
    };
    const chainIdx = buildChainIndex(gv.rows || []); // Projekte: Versuche über mehrere Tage
    const per = members.map((id) => ({ id, ...stat(rel.filter((r) => r.user_id === id)) }))
      .sort((a, b) => b.max - a.max || b.tops - a.tops);

    const fmt1 = (x) => (x == null ? "–" : x.toLocaleString("de-DE", { maximumFractionDigits: 1, minimumFractionDigits: 1 }));
    const pct = (x) => (x == null ? "–" : Math.round(x * 100) + " %");
    // Bestwert je Spalte fett (bei Ø Versuchen ist weniger besser)
    const best = (key, low) => {
      const vals = per.map((p) => p[key]).filter((v) => v != null && v >= 0 && (key !== "tops" || v > 0));
      if (!vals.length) return null;
      return low ? Math.min(...vals) : Math.max(...vals);
    };
    const bests = { days: best("days"), tops: best("tops"), max: best("max"), flashRate: best("flashRate"), avgAtt: best("avgAtt", true) };
    const td = (key, text, v) => h("td", { class: v != null && v === bests[key] && per.length > 1 ? "best" : null, text });

    c.append(h("div", { class: "cmp-wrap" }, h("table", { class: "cmp-table" },
      h("thead", {}, h("tr", {},
        h("th", { text: "" }), h("th", { text: "Tage" }), h("th", { text: "Tops" }),
        h("th", { text: "Max" }), h("th", { text: "⚡ %" }), h("th", { text: "Ø Vers." }))),
      h("tbody", {}, per.map((p) => h("tr", { class: p.id === user.id ? "me" : null },
        h("th", { text: gv.profiles.get(p.id) || "?" }),
        td("days", String(p.days), p.days),
        td("tops", String(p.tops), p.tops),
        td("max", p.max >= 0 ? grades[p.max] : "–", p.max),
        td("flashRate", pct(p.flashRate), p.flashRate),
        td("avgAtt", fmt1(p.avgAtt), p.avgAtt),
      ))),
    )));
    c.append(h("dl", { class: "cmp-legend" },
      [["Tage", "Trainingstage in dieser Halle"],
        ["Tops", "geschaffte Boulder (inkl. Flashes)"],
        ["Max", "höchster geschaffter Grad"],
        ["⚡ %", "Anteil Flashes an allen Einträgen"],
        ["Ø Vers.", "Versuche bis zum Top – weniger ist besser"],
      ].flatMap(([k, v]) => [h("dt", { text: k }), h("dd", { text: v })])));

    // Pro Grad
    const usedGrades = grades.filter((g) => rel.some((r) => r.grade === g));
    if (!usedGrades.length) return c;
    if (!usedGrades.includes(gv.cmpGrade)) {
      // Standard: der Grad mit den meisten Einträgen
      gv.cmpGrade = usedGrades.slice().sort((a, b) =>
        rel.filter((r) => r.grade === b).length - rel.filter((r) => r.grade === a).length)[0];
    }
    c.append(h("h4", { class: "cmp-h", text: "Pro Grad" }),
      h("div", { class: "chips cmp-chips" }, usedGrades.map((g) => button(g,
        "chip small-chip" + (g === gv.cmpGrade ? " selected" : ""),
        () => { gv.cmpGrade = g; renderGroupView(); }))));
    const atGrade = members.map((id) => ({ id, ...stat(rel.filter((r) => r.user_id === id && r.grade === gv.cmpGrade)) }))
      .sort((a, b) => b.tops - a.tops || (a.avgAtt || 99) - (b.avgAtt || 99));
    c.append(h("div", { class: "rank-list" }, atGrade.map((p) => h("div", { class: "rank-row cmp-grade-row" + (p.id === user.id ? " me" : "") },
      h("span", { class: "rank-name", text: gv.profiles.get(p.id) || "?" }),
      h("span", { class: "rank-val", text: p.routes
        ? `${p.tops}/${p.routes} geschafft · Ø ${fmt1(p.avgAtt)} Vers.`
        : "noch nicht probiert" }),
    ))));
    return c;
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
      h("div", { class: "entry-res " + r.result, text: RESULTS[r.result] },
        TAGS[r.tag] ? h("span", { class: "tag-pill " + r.tag, text: TAGS[r.tag] }) : null,
        r.gone ? h("span", { class: "tag-pill gone", text: "🚫 abgebaut" }) : null),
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

  // Nur für Admins (in den Einstellungen): Name, Skala, Adresse, Website ändern, ungenutzte löschen
  // Admin: vorläufige Passwörter vergeben
  function passwordAdminSection() {
    const list = h("div", { class: "pw-requests" }, h("p", { class: "small", text: "Anfragen werden geladen …" }));
    const result = h("div", { class: "pw-result" });
    const inp = h("input", {
      type: "text", class: "text-input", placeholder: "Benutzername", "aria-label": "Benutzername für neues Passwort",
      autocapitalize: "none", autocorrect: "off", spellcheck: "false",
    });
    inp.onkeydown = (ev) => { if (ev.key === "Enter") ev.preventDefault(); };

    const reset = async (username, label) => {
      if (!username) return;
      if (!confirm(`Neues vorläufiges Passwort für „${label || username}“ erzeugen? Das bisherige Passwort funktioniert danach nicht mehr.`)) return;
      const { data: pw, error } = await sb.rpc("admin_reset_password", { p_username: username });
      if (error) { alert(niceError(error)); return; }
      result.innerHTML = "";
      const copy = button("📋 Kopieren", "chip small-chip", async () => {
        try { await navigator.clipboard.writeText(pw); copy.textContent = "✓ Kopiert"; } catch (e) { prompt("Zum Kopieren:", pw); }
      });
      result.append(
        h("p", {}, "Vorläufiges Passwort für ", h("strong", { text: label || username }), ":"),
        h("div", { class: "pw-box" }, h("code", { text: pw }), copy),
        h("p", { class: "small", text: "Schick es der Person (z. B. per Nachricht). Es wird nur jetzt angezeigt. Nach der Anmeldung muss sie ein eigenes Passwort festlegen." }),
      );
      inp.value = "";
      loadRequests();
    };

    async function loadRequests() {
      const { data: rows, error } = await sb.rpc("admin_password_requests");
      list.innerHTML = "";
      if (error) {
        list.append(h("p", { class: "small", text: /function|schema cache/i.test(error.message)
          ? "Noch nicht eingerichtet: supabase-passwort.sql im SQL Editor ausführen."
          : niceError(error) }));
        return;
      }
      if (!rows.length) {
        list.append(h("p", { class: "small", text: "Keine offenen Anfragen „Passwort vergessen“." }));
        return;
      }
      rows.forEach((r) => {
        const name = r.display_name || r.username;
        const when = new Date(r.requested_at).toLocaleString("de-DE", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
        list.append(h("div", { class: "pw-req-row" },
          h("span", {}, h("strong", { text: name }), h("span", { class: "small", text: ` · ${when}` })),
          button("Passwort erzeugen", "chip small-chip", () => reset(r.username, name)),
        ));
      });
    }
    loadRequests();

    return h("div", { class: "admin-section" },
      h("h3", { class: "settings-h", text: "Passwort zurücksetzen (Admin)" }),
      list,
      h("p", { class: "small", text: "Oder direkt für einen Benutzernamen:" }),
      h("div", { class: "invite-row" }, inp, button("Erzeugen", "invite-btn", () => reset(normName(inp.value)))),
      result,
    );
  }

  function hallAdminSection() {
    const c = h("div", { class: "admin-section" },
      h("h3", { class: "settings-h", text: "Alle Hallen verwalten (Admin)" }),
      h("p", { class: "small", text: "Änderungen gelten für alle. Beim Umbenennen werden alle Einträge mitgeändert. Bei einer neuen Skala behalten alte Einträge ihre bisherige Skala." }),
    );
    const rerender = () => { renderAccount(); renderHallManage(); };
    const run = async (fn) => {
      try {
        const { error } = await fn();
        if (error) throw error;
      } catch (err) {
        alert(niceError(err));
      }
      gv.editHall = null;
      await sync();
      rerender();
    };
    const noEnter = (i) => { i.onkeydown = (ev) => { if (ev.key === "Enter") ev.preventDefault(); }; return i; };

    data.globalHalls.forEach((hall) => {
      if (gv.editHall !== hall.id) {
        c.append(h("div", { class: "member-row" },
          h("span", {}, hall.name,
            h("span", { class: "member-extra", text: ` · ${SCALES[hall.scale] ? SCALES[hall.scale].name : hall.scale}` })),
          button("Bearbeiten", "link-btn", () => { gv.editHall = hall.id; rerender(); }),
        ));
        return;
      }
      const name = noEnter(h("input", { type: "text", class: "text-input", value: hall.name, "aria-label": "Hallenname" }));
      const sel = h("select", { class: "text-input", "aria-label": "Skala" },
        Object.keys(SCALES).map((k) => h("option", { value: k, selected: k === hall.scale, text: SCALES[k].name })));
      const addr = noEnter(h("input", { type: "text", class: "text-input", value: hall.address || "", placeholder: "Adresse", "aria-label": "Adresse" }));
      const web = noEnter(h("input", { type: "url", class: "text-input", value: hall.website || "", placeholder: "Website", "aria-label": "Website" }));
      c.append(h("div", { class: "hall-edit" },
        name, sel, addr, web,
        h("div", { class: "btn-row" },
          button("Speichern", "save-btn", () => {
            const n = name.value.trim();
            if (n.length < 2) { alert("Der Name ist zu kurz."); return; }
            const w = normalizeWebsite(web.value); // aus app.js
            if (w && !safeWebsite(w)) { alert("Die Website-Adresse sieht nicht gültig aus."); return; }
            run(() => sb.rpc("admin_update_hall", {
              p_id: hall.id, p_name: n, p_scale: sel.value, p_address: addr.value.trim(), p_website: w,
            }));
          }),
          button("Abbrechen", "secondary-btn", () => { gv.editHall = null; rerender(); }),
        ),
        button("Halle löschen", "danger-btn", () => {
          if (!confirm(`„${hall.name}“ löschen? Geht nur, wenn keine Einträge sie verwenden.`)) return;
          run(() => sb.rpc("admin_delete_hall", { p_id: hall.id }));
        }),
      ));
    });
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

  const canUseServer = () => !!(sb && user && navigator.onLine);
  const canEditHall = (hall) => !!(user && hall && (user.isAdmin || hall.created_by === user.id));

  async function updateHallInfo({ id, address, website }) {
    const { error } = await sb.rpc("update_hall_info", { p_id: id, p_address: address, p_website: website });
    if (error) throw new Error(niceError(error));
    await fetchHalls();
    saveData();
  }

  $("btnPwSave").onclick = savePassword;
  ["pwNew1", "pwNew2"].forEach((id) => {
    $(id).onkeydown = (ev) => { if (ev.key === "Enter") { ev.preventDefault(); savePassword(); } };
  });

  return {
    entryAdded, entryRemoved, entryChanged, fetchPhoto, openGroupView, updateStatus, renderAccount,
    createHall, canUseServer, canEditHall, updateHallInfo, schedule,
  };
})();
