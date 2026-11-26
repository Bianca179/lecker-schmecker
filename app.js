(() => {
"use strict";
const C = window.LS_CONFIG;
const sb = window.supabase.createClient(C.SUPABASE_URL, C.SUPABASE_KEY);
const $ = s => document.querySelector(s);
const app = $("#app"), tabsEl = $("#tabs");
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const EMOJIS = ["🙂", "😎", "🦊", "🐼", "🦁", "🐸", "🌻", "⚽", "🎹", "🚀", "🍓", "🦄"];

const S = { user: null, members: [], me: null, tab: "start", prefs: [], items: [], recipes: [], store: "markt", rid: null, deck: null, channel: null };

/* ---------- Helfer ---------- */
function toast(msg) { const t = $("#toast"); t.textContent = msg; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => (t.hidden = true), 2600); }
async function sha(text) { const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)); return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, "0")).join(""); }
const pinHash = (id, pin) => sha(id + ":" + pin);
const isParent = () => S.me && S.me.role === "parent";
function setOffline() { $("#offline").hidden = navigator.onLine; }
window.addEventListener("online", setOffline); window.addEventListener("offline", setOffline); setOffline();
function cache(key, val) { try { localStorage.setItem("ls_" + key, JSON.stringify(val)); } catch (e) {} }
function cached(key, def) { try { return JSON.parse(localStorage.getItem("ls_" + key)) ?? def; } catch (e) { return def; } }
async function run(p) { const r = await p; if (r.error) { toast("Das hat nicht geklappt: " + r.error.message); throw r.error; } return r; }

/* ---------- Start ---------- */
async function init() {
  const { data } = await sb.auth.getSession();
  S.user = data.session ? data.session.user : null;
  if (!S.user) { S.items = cached("items", []); return renderAuth("login"); }
  await loadAll();
  if (!S.members.length) return renderSetup();
  const saved = localStorage.getItem("ls_me");
  S.me = S.members.find(m => m.id === saved) || null;
  if (!S.me) return renderProfiles();
  subscribe(); renderShell();
}
async function loadAll() {
  try {
    const [m, p, i, r] = await Promise.all([
      run(sb.from("members").select("*").order("created_at")),
      run(sb.from("food_prefs").select("*")),
      run(sb.from("shopping_items").select("*").order("created_at")),
      run(sb.from("recipes").select("*").order("created_at", { ascending: false }))
    ]);
    S.members = m.data; S.prefs = p.data; S.items = i.data; S.recipes = r.data;
    cache("items", S.items);
  } catch (e) { S.items = cached("items", []); }
}
function subscribe() {
  if (S.channel) return;
  S.channel = sb.channel("familie")
    .on("postgres_changes", { event: "*", schema: "public", table: "shopping_items" }, async () => { const r = await sb.from("shopping_items").select("*").order("created_at"); if (!r.error) { S.items = r.data; cache("items", S.items); if (S.tab === "liste") viewListe(); } })
    .on("postgres_changes", { event: "*", schema: "public", table: "recipes" }, async () => { const r = await sb.from("recipes").select("*").order("created_at", { ascending: false }); if (!r.error) { S.recipes = r.data; if (S.tab === "rezepte" && !S.rid) viewRezepte(); } })
    .subscribe();
}

/* ---------- Anmeldung der Familie ---------- */
function logo() { return `<div class="logo"><span class="dot"></span><b>Lecker Schmecker</b></div>`; }
function renderAuth(mode) {
  tabsEl.hidden = true;
  const reg = mode === "register";
  app.innerHTML = `${logo()}<div class="card"><h2>${reg ? "Familie anlegen" : "Willkommen zurück"}</h2>
    <p class="muted">${reg ? "Das ist das Familienkonto. Ein Elternteil legt es einmal an, danach hat jede Person ein eigenes Profil mit PIN." : "Melde Dich mit dem Familienkonto an."}</p>
    <label>E-Mail</label><input id="em" type="email" autocomplete="email">
    <label>Passwort</label><input id="pw" type="password" autocomplete="${reg ? "new-password" : "current-password"}" minlength="8">
    <p id="msg" class="err"></p>
    <button id="go" style="width:100%">${reg ? "Familie anlegen" : "Anmelden"}</button>
    <p class="center"><button class="ghost small" id="sw">${reg ? "Ich habe schon ein Konto" : "Neue Familie anlegen"}</button></p></div>`;
  $("#sw").onclick = () => renderAuth(reg ? "login" : "register");
  $("#go").onclick = async () => {
    const email = $("#em").value.trim(), password = $("#pw").value;
    if (!email || password.length < 8) { $("#msg").textContent = "Bitte E-Mail und ein Passwort mit mindestens 8 Zeichen."; return; }
    $("#go").disabled = true;
    const r = reg ? await sb.auth.signUp({ email, password }) : await sb.auth.signInWithPassword({ email, password });
    $("#go").disabled = false;
    if (r.error) { $("#msg").textContent = r.error.message; return; }
    if (reg && !r.data.session) { app.innerHTML = `${logo()}<div class="card"><h2>Fast geschafft</h2><p>Wir haben Dir eine E-Mail geschickt. Bestätige sie und melde Dich dann an.</p><button id="b">Zur Anmeldung</button></div>`; $("#b").onclick = () => renderAuth("login"); return; }
    init();
  };
}

/* ---------- Einrichtung: Personen anlegen ---------- */
function memberForm(onSave, first) {
  let emoji = EMOJIS[0];
  const wrap = document.createElement("div"); wrap.className = "card";
  wrap.innerHTML = `<h3>${first ? "Wer gehört zur Familie?" : "Person hinzufügen"}</h3>
    <label>Name</label><input id="mn" autocomplete="off">
    <div class="row"><div class="grow"><label>Rolle</label><select id="mr"><option value="parent">Elternteil</option><option value="child" ${first ? "" : "selected"}>Kind</option></select></div>
    <div class="grow"><label>Alter</label><input id="ma" type="number" min="1" max="99"></div></div>
    <label>Symbol</label><div class="row wrap" id="me"></div>
    <label>PIN (4 Ziffern)</label><input id="mp" inputmode="numeric" maxlength="4" pattern="[0-9]*" autocomplete="off">
    <p id="mm" class="err"></p><button id="ms">Speichern</button>`;
  const em = wrap.querySelector("#me");
  EMOJIS.forEach(e => { const b = document.createElement("button"); b.className = "ghost small"; b.textContent = e; b.style.fontSize = "22px"; b.onclick = () => { emoji = e; [...em.children].forEach(x => (x.style.borderColor = "")); b.style.borderColor = "var(--tomato)"; }; em.appendChild(b); });
  em.children[0].style.borderColor = "var(--tomato)";
  wrap.querySelector("#ms").onclick = async () => {
    const name = wrap.querySelector("#mn").value.trim(), pin = wrap.querySelector("#mp").value.trim(), msg = wrap.querySelector("#mm");
    if (!name) { msg.textContent = "Bitte einen Namen eingeben."; return; }
    if (!/^\d{4}$/.test(pin)) { msg.textContent = "Die PIN braucht genau 4 Ziffern."; return; }
    const id = crypto.randomUUID();
    const row = { id, name, role: wrap.querySelector("#mr").value, age: parseInt(wrap.querySelector("#ma").value) || null, emoji, pin_hash: await pinHash(id, pin) };
    try { await run(sb.from("members").insert(row)); } catch (e) { return; }
    await onSave();
  };
  return wrap;
}
function renderSetup() {
  tabsEl.hidden = true;
  app.innerHTML = `${logo()}<div class="hero"><h1>Los geht's</h1><p>Lege alle an, die mitessen und mitreden: Eltern und Kinder. Jede Person bekommt eine eigene PIN.</p></div>
    <div id="list"></div><div id="form"></div><div class="space"></div><button id="done" class="alt" style="width:100%">Fertig, los geht's</button>`;
  const draw = () => {
    $("#list").innerHTML = S.members.map(m => `<div class="card row"><span style="font-size:34px">${esc(m.emoji)}</span><b class="grow">${esc(m.name)}</b><span class="muted">${m.role === "parent" ? "Elternteil" : "Kind"}</span></div>`).join("");
    const f = $("#form"); f.innerHTML = ""; f.appendChild(memberForm(async () => { await loadAll(); draw(); }, !S.members.length));
  };
  draw();
  $("#done").onclick = () => { if (!S.members.some(m => m.role === "parent")) return toast("Es braucht mindestens ein Elternteil."); init(); };
}

/* ---------- Profile und PIN ---------- */
function renderProfiles() {
  tabsEl.hidden = true;
  app.innerHTML = `${logo()}<h2>Wer bist Du?</h2><div class="profiles">${S.members.map(m => `<button class="profile" data-id="${m.id}"><span class="em">${esc(m.emoji)}</span>${esc(m.name)}</button>`).join("")}</div>
    <p class="center"><button class="ghost small" id="lo">Familie abmelden</button></p>`;
  app.querySelectorAll(".profile").forEach(b => (b.onclick = () => renderPin(S.members.find(m => m.id === b.dataset.id))));
  $("#lo").onclick = async () => { await sb.auth.signOut(); localStorage.removeItem("ls_me"); S.channel = null; init(); };
}
function renderPin(m) {
  let pin = "";
  const paint = () => {
    app.innerHTML = `${logo()}<div class="center"><div style="font-size:64px">${esc(m.emoji)}</div><h2>Hallo ${esc(m.name)}</h2><p class="muted">Gib Deine PIN ein</p>
      <div class="pins" id="dots">${[0, 1, 2, 3].map(i => `<i class="${i < pin.length ? "f" : ""}"></i>`).join("")}</div>
      <div class="pinpad">${[1, 2, 3, 4, 5, 6, 7, 8, 9, "←", 0, "OK"].map(k => `<button data-k="${k}">${k}</button>`).join("")}</div>
      <button class="ghost small" id="bk">Zurück</button></div>`;
    app.querySelectorAll(".pinpad button").forEach(b => (b.onclick = async () => {
      const k = b.dataset.k;
      if (k === "←") pin = pin.slice(0, -1); else if (k !== "OK" && pin.length < 4) pin += k;
      if (k === "OK" || pin.length === 4) {
        if (pin.length < 4) return paint();
        if (await pinHash(m.id, pin) === m.pin_hash) { S.me = m; localStorage.setItem("ls_me", m.id); S.tab = "start"; subscribe(); return renderShell(); }
        pin = ""; paint(); $("#dots").classList.add("shake"); return toast("Die PIN stimmt nicht. Eltern können sie zurücksetzen.");
      }
      paint();
    }));
    $("#bk").onclick = renderProfiles;
  };
  paint();
}

/* ---------- Gerüst mit Tabs ---------- */
const TABS = [["start", "🏠", "Heute"], ["liste", "🛒", "Liste"], ["rezepte", "📖", "Rezepte"], ["wuensche", "😋", "Wünsche"], ["familie", "👨‍👩‍👧", "Familie"]];
function renderShell() {
  tabsEl.hidden = false;
  tabsEl.innerHTML = TABS.map(([k, ic, t]) => `<button data-t="${k}" class="${S.tab === k ? "on" : ""}"><span class="ic">${ic}</span>${t}</button>`).join("");
  tabsEl.querySelectorAll("button").forEach(b => (b.onclick = () => { S.tab = b.dataset.t; S.rid = null; S.deck = null; renderShell(); }));
  ({ start: viewStart, liste: viewListe, rezepte: viewRezepte, wuensche: viewWuensche, familie: viewFamilie })[S.tab]();
  window.scrollTo(0, 0);
}

/* ---------- Heute ---------- */
const SWIPE = [
  ["Spaghetti Vollkorn", "🍝"], ["Pfannkuchen", "🥞"], ["Kartoffelsuppe", "🥔"], ["Gemüselasagne", "🧀"], ["Hähnchen mit Reis", "🍗"],
  ["Linsen und Spätzle", "🍲"], ["Maultaschen", "🥟"], ["Käsespätzle", "🧀"], ["Flädlesuppe", "🥣"], ["Kartoffelpuffer", "🥔"],
  ["Gemüsepfanne", "🥘"], ["Omelett", "🍳"], ["Rührei", "🍳"], ["Hirsebrei mit Obst", "🥣"], ["Overnight Oats", "🥛"],
  ["Quark mit Beeren", "🫐"], ["Rohkost mit Dip", "🥕"], ["Hummus", "🫘"], ["Falafel", "🧆"], ["Nudelsalat", "🥗"],
  ["Reisbowl", "🍚"], ["Wraps", "🌯"], ["Vollkornpizza", "🍕"], ["Burger selbst gemacht", "🍔"], ["Chili sin Carne", "🌶️"],
  ["Tomatensuppe", "🍅"], ["Kürbissuppe", "🎃"], ["Spinat mit Ei", "🥬"], ["Forelle", "🐟"], ["Lachs", "🐟"],
  ["Bolognese", "🍝"], ["Brokkoli", "🥦"], ["Karotten", "🥕"], ["Gurke", "🥒"], ["Paprika", "🫑"],
  ["Blumenkohl", "🥦"], ["Äpfel", "🍎"], ["Beeren", "🍓"], ["Banane", "🍌"], ["Nüsse", "🥜"], ["Vollkornbrot", "🍞"], ["Müsli", "🥣"], ["Gemüsepuffer", "🥕"]
];
function greet() { const h = new Date().getHours(); return h < 11 ? "Guten Morgen" : h < 18 ? "Hallo" : "Guten Abend"; }
function viewStart() {
  const mine = new Set(S.prefs.filter(p => p.member_id === S.me.id).map(p => p.item));
  const open = SWIPE.filter(s => !mine.has(s[0])).length;
  const todo = S.items.filter(i => !i.done).length;
  app.innerHTML = `${logo()}<div class="hero"><h1>${greet()}, ${esc(S.me.name)}! ${esc(S.me.emoji)}</h1><p>Schön, dass Du da bist. Was soll bei Euch öfter auf den Tisch?</p></div>
    <div class="card"><h3>😋 Deine Wünsche</h3><p class="muted">${open ? `Noch ${open} Karten warten auf Dich. Eine Runde dauert eine halbe Minute.` : "Du hast alles beantwortet. Danke!"}</p>${open ? `<button id="a1">Los, eine Runde</button>` : ""}</div>
    <div class="card"><h3>🛒 Einkaufsliste</h3><p class="muted">${todo ? `${todo} Dinge sind noch offen.` : "Alles abgehakt."}</p><button class="alt" id="a2">Zur Liste</button></div>
    <div class="card"><h3>📖 Rezepte</h3><p class="muted">${S.recipes.length ? `${S.recipes.length} Rezepte gesammelt.` : "Noch keine Rezepte. Fang mit Eurem Lieblingsgericht an."}</p><button class="alt" id="a3">Zu den Rezepten</button></div>
    <div class="card soft"><h3>Bald hier</h3><p class="muted">Wochenplan, Schulbox mit Heute-Ansicht und das Wunschkonto kommen in den nächsten Tagen.</p></div>
    <p class="center"><button class="ghost small" id="sw">Profil wechseln</button></p>`;
  const go = t => () => { S.tab = t; renderShell(); };
  if ($("#a1")) $("#a1").onclick = go("wuensche"); $("#a2").onclick = go("liste"); $("#a3").onclick = go("rezepte");
  $("#sw").onclick = () => { localStorage.removeItem("ls_me"); S.me = null; renderProfiles(); };
}

/* ---------- Einkaufsliste (live, geteilt) ---------- */
function viewListe() {
  const list = S.items.filter(i => i.store === S.store);
  const open = list.filter(i => !i.done), done = list.filter(i => i.done);
  const who = id => (S.members.find(m => m.id === id) || {}).name;
  const row = i => `<div class="item ${i.done ? "done" : ""}"><button class="check ${i.done ? "on" : ""}" data-id="${i.id}" aria-label="abhaken">${i.done ? "✓" : ""}</button>
    <div class="grow"><div class="nm">${esc(i.name)}${i.qty ? ` <span class="muted">· ${esc(i.qty)}</span>` : ""}</div>
    <div class="by">${i.done && who(i.done_by) ? "abgehakt von " + esc(who(i.done_by)) : who(i.added_by) ? "von " + esc(who(i.added_by)) : ""}</div></div>
    <button class="ghost small" data-del="${i.id}" aria-label="löschen">✕</button></div>`;
  app.innerHTML = `${logo()}<h2>Einkaufsliste</h2>
    <div class="seg"><button data-s="markt" class="${S.store === "markt" ? "on" : ""}">🥕 Markt und Erzeuger</button><button data-s="lieferdienst" class="${S.store === "lieferdienst" ? "on" : ""}">🚚 Lieferdienst</button></div>
    <div class="card"><div class="row"><input id="in" placeholder="Was fehlt?" autocomplete="off" class="grow"><input id="iq" placeholder="Menge" style="width:110px"></div><div class="space"></div><button id="add" style="width:100%">Auf die Liste</button></div>
    <div class="card">${open.length ? open.map(row).join("") : `<p class="muted center">Nichts mehr offen. 🎉</p>`}</div>
    ${done.length ? `<div class="card"><div class="row"><h3 class="grow">Erledigt</h3><button class="ghost small" id="clr">Aufräumen</button></div>${done.map(row).join("")}</div>` : ""}`;
  app.querySelectorAll(".seg button").forEach(b => (b.onclick = () => { S.store = b.dataset.s; viewListe(); }));
  const add = async () => {
    const name = $("#in").value.trim(); if (!name) return;
    try { await run(sb.from("shopping_items").insert({ name, qty: $("#iq").value.trim() || null, store: S.store, added_by: S.me.id })); } catch (e) { return; }
    const r = await sb.from("shopping_items").select("*").order("created_at"); if (!r.error) { S.items = r.data; cache("items", S.items); } viewListe(); $("#in").focus();
  };
  $("#add").onclick = add; $("#in").onkeydown = e => { if (e.key === "Enter") add(); };
  app.querySelectorAll(".check").forEach(b => (b.onclick = async () => {
    const it = S.items.find(x => x.id === b.dataset.id); it.done = !it.done; it.done_by = it.done ? S.me.id : null; viewListe();
    const r = await sb.from("shopping_items").update({ done: it.done, done_by: it.done_by }).eq("id", it.id); if (r.error) toast("Offline: Änderung geht gerade nicht.");
  }));
  app.querySelectorAll("[data-del]").forEach(b => (b.onclick = async () => { S.items = S.items.filter(x => x.id !== b.dataset.del); viewListe(); await sb.from("shopping_items").delete().eq("id", b.dataset.del); }));
  if ($("#clr")) $("#clr").onclick = async () => { const ids = done.map(d => d.id); S.items = S.items.filter(x => !ids.includes(x.id)); viewListe(); await sb.from("shopping_items").delete().in("id", ids); };
}

/* ---------- Wünsche: Swipe-Dialog ---------- */
function shuffle(a) { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
function viewWuensche() {
  if (!S.deck) {
    const mine = new Set(S.prefs.filter(p => p.member_id === S.me.id).map(p => p.item));
    S.deck = { cards: shuffle(SWIPE.filter(s => !mine.has(s[0]))).slice(0, 8), i: 0, likes: 0 };
  }
  const d = S.deck;
  if (!d.cards.length) { app.innerHTML = `${logo()}<div class="card center"><div style="font-size:64px">🎉</div><h2>Alles beantwortet</h2><p class="muted">Du hast schon zu allen Karten etwas gesagt. Neue kommen bald.</p></div>`; return; }
  if (d.i >= d.cards.length) {
    app.innerHTML = `${logo()}<div class="card center"><div style="font-size:64px">${d.likes ? "😍" : "🤔"}</div><h2>Runde geschafft!</h2>
      <p>${d.likes ? `${d.likes} Lieblingsgerichte für den Plan gemerkt.` : "Diesmal war nichts Lieblings dabei. Eine Runde noch? Such Dir mindestens einen Favoriten."}</p>
      <button id="again">Noch eine Runde</button> <button class="ghost" id="home">Fertig</button></div>`;
    $("#again").onclick = () => { S.deck = null; viewWuensche(); }; $("#home").onclick = () => { S.deck = null; S.tab = "start"; renderShell(); }; return;
  }
  const c = d.cards[d.i], nx = d.cards[d.i + 1];
  app.innerHTML = `${logo()}<div class="row"><h2 class="grow">Deine Wünsche</h2><span class="muted">${d.i + 1} von ${d.cards.length}</span></div>
    <div class="bar"><div style="width:${(d.i / d.cards.length) * 100}%"></div></div>
    <div class="deck">${nx ? `<div class="sw under"><div class="em">${nx[1]}</div></div>` : ""}
      <div class="sw" id="top"><span class="hint l" id="hl">NEIN</span><span class="hint r" id="hr">MAG ICH</span><div class="em">${c[1]}</div><div class="nm">${esc(c[0])}</div></div></div>
    <div class="answers"><button class="ghost" data-v="no">🙅 Nein</button><button class="ghost" data-v="ok">🙂 Geht</button><button class="alt" data-v="like">😍 Mag ich</button></div>
    <p class="center muted">Du kannst die Karte auch wischen: links Nein, rechts Mag ich.</p>`;
  const answer = async v => {
    if (v === "like") d.likes++; d.i++; viewWuensche();
    const row = { member_id: S.me.id, item: c[0], verdict: v };
    const r = await sb.from("food_prefs").upsert(row, { onConflict: "member_id,item" }).select();
    if (r.error) toast("Offline: Antwort geht gerade nicht."); else { S.prefs = S.prefs.filter(p => !(p.member_id === S.me.id && p.item === c[0])).concat(r.data); }
  };
  app.querySelectorAll(".answers button").forEach(b => (b.onclick = () => answer(b.dataset.v)));
  const top = $("#top"); let x0 = null, dx = 0;
  top.onpointerdown = e => { x0 = e.clientX; top.setPointerCapture(e.pointerId); };
  top.onpointermove = e => { if (x0 === null) return; dx = e.clientX - x0; top.style.transform = `translateX(${dx}px) rotate(${dx / 18}deg)`; $("#hr").style.opacity = Math.max(0, dx / 100); $("#hl").style.opacity = Math.max(0, -dx / 100); };
  top.onpointerup = () => { if (x0 === null) return; x0 = null; if (dx > 90) answer("like"); else if (dx < -90) answer("no"); else { top.style.transform = ""; $("#hr").style.opacity = 0; $("#hl").style.opacity = 0; } dx = 0; };
}

/* ---------- Rezepte ---------- */
function parseText(txt) {
  const lines = txt.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  const title = lines.shift() || "";
  const ing = [], steps = [];
  const isIng = l => /^[-•*]\s*/.test(l) || /^\d+([.,]\d+)?\s*(g|kg|ml|l|el|tl|stk|stück|prise|bund|dose|zehe|zehen|päckchen)?\b/i.test(l);
  lines.forEach(l => (isIng(l) && l.length < 60 ? ing : steps).push(l.replace(/^[-•*]\s*/, "")));
  return { title, ingredients: ing, steps: steps.join("\n") };
}
function scale(line, f) { return line.replace(/^(\d+(?:[.,]\d+)?)/, n => { const v = parseFloat(n.replace(",", ".")) * f; return String(Math.round(v * 10) / 10).replace(".", ","); }); }
function viewRezepte() {
  if (S.rid) return viewRezept(S.recipes.find(r => r.id === S.rid));
  app.innerHTML = `${logo()}<div class="row"><h2 class="grow">Rezepte</h2><button id="new" class="small">+ Neu</button></div>
    ${S.recipes.length ? S.recipes.map(r => `<div class="card recipe" data-id="${r.id}"><div class="pic">${r.school_box ? "🍱" : "🍽️"}</div><div class="grow"><h3>${esc(r.title)}</h3>
      <div class="muted">${(r.ingredients || []).length} Zutaten · ${r.servings} Portionen</div>
      <div>${r.school_box ? '<span class="chip">Schulbox</span>' : ""}${["eiweiss:Eiweiß", "satt:Sattmacher", "gemuese:Gemüse"].map(x => { const [k, t] = x.split(":"); return r.components && r.components[k] ? `<span class="chip ${k}">${t}</span>` : ""; }).join("")}</div></div></div>`).join("")
      : `<div class="card center"><div style="font-size:56px">📖</div><p class="muted">Noch keine Rezepte. Tippe auf „+ Neu“ und fang mit einem Lieblingsgericht an.</p></div>`}`;
  app.querySelectorAll(".recipe").forEach(c => (c.onclick = () => { S.rid = c.dataset.id; viewRezepte(); window.scrollTo(0, 0); }));
  $("#new").onclick = () => { S.rid = "new"; formRezept(); };
}
function viewRezept(r) {
  if (S.rid === "new") return formRezept();
  if (!r) { S.rid = null; return viewRezepte(); }
  let serv = r.servings;
  const paint = () => {
    const f = serv / r.servings, c = r.components || {};
    app.innerHTML = `${logo()}<button class="ghost small" id="bk">← Alle Rezepte</button><div class="space"></div>
      <div class="hero"><h1>${esc(r.title)}</h1><div class="row"><button class="small ghost" id="m">−</button><b>${serv} Portionen</b><button class="small ghost" id="p">+</button></div></div>
      ${c.eiweiss || c.satt || c.gemuese ? `<h3>So kommt es in die Box</h3><div class="bowl"><div class="a"><small>Eiweiß</small>${esc(c.eiweiss || "")}</div><div class="b"><small>Sattmacher</small>${esc(c.satt || "")}</div><div class="c"><small>Gemüse</small>${esc(c.gemuese || "")}</div></div>` : ""}
      <div class="card"><h3>Zutaten</h3>${(r.ingredients || []).map(i => `<div class="ing">${esc(scale(i, f))}</div>`).join("") || '<p class="muted">Keine Zutaten eingetragen.</p>'}<div class="space"></div><button id="tolist" class="alt">Zutaten auf die Liste</button></div>
      ${r.steps ? `<div class="card"><h3>Zubereitung</h3>${esc(r.steps).replace(/\n/g, "<br>")}</div>` : ""}
      ${r.source_url ? `<p class="muted">Quelle: <a href="${esc(r.source_url)}" target="_blank" rel="noopener">${esc(r.source_url)}</a></p>` : ""}
      ${isParent() ? `<p class="center"><button class="ghost small" id="del">Rezept löschen</button></p>` : ""}`;
    $("#bk").onclick = () => { S.rid = null; viewRezepte(); };
    $("#m").onclick = () => { if (serv > 1) { serv--; paint(); } }; $("#p").onclick = () => { serv++; paint(); };
    $("#tolist").onclick = async () => {
      const rows = (r.ingredients || []).map(i => ({ name: scale(i, f), store: S.store, added_by: S.me.id })); if (!rows.length) return;
      try { await run(sb.from("shopping_items").insert(rows)); } catch (e) { return; } toast(rows.length + " Zutaten auf der Liste");
      const x = await sb.from("shopping_items").select("*").order("created_at"); if (!x.error) S.items = x.data;
    };
    if ($("#del")) $("#del").onclick = async () => { if (!confirm("Rezept wirklich löschen?")) return; await sb.from("recipes").delete().eq("id", r.id); S.recipes = S.recipes.filter(x => x.id !== r.id); S.rid = null; viewRezepte(); };
  };
  paint();
}
function formRezept() {
  app.innerHTML = `${logo()}<button class="ghost small" id="bk">← Abbrechen</button><h2>Neues Rezept</h2>
    <div class="seg"><button data-m="text" class="on">✍️ Einfügen</button><button data-m="foto">📷 Foto</button><button data-m="link">🔗 Link</button></div>
    <div id="mode"></div>
    <div class="card"><label>Name</label><input id="t"><label>Portionen</label><input id="s" type="number" min="1" value="4">
    <label>Zutaten (eine pro Zeile)</label><textarea id="i" placeholder="200 g Vollkornnudeln&#10;1 Zwiebel"></textarea>
    <label>Zubereitung</label><textarea id="st"></textarea>
    <h3 style="margin-top:16px">Für die Schulbox (optional)</h3>
    <label>Eiweiß</label><input id="ce" placeholder="z. B. Hähnchen"><label>Sattmacher</label><input id="cs" placeholder="z. B. Vollkornnudeln"><label>Gemüse</label><input id="cg" placeholder="z. B. Paprika">
    <label><input id="sb" type="checkbox" style="width:auto"> In der Mikrowelle gut aufwärmbar (Schulbox)</label><input id="u" type="hidden">
    <p id="mm" class="err"></p><button id="save" style="width:100%">Speichern</button></div>`;
  $("#bk").onclick = () => { S.rid = null; viewRezepte(); };
  let srcType = "manual";
  const fill = r => { if (r.title) $("#t").value = r.title; if (r.ingredients) $("#i").value = r.ingredients.join("\n"); if (r.steps) $("#st").value = r.steps; };
  const mode = m => {
    app.querySelectorAll(".seg button").forEach(b => b.classList.toggle("on", b.dataset.m === m)); const box = $("#mode");
    if (m === "text") { srcType = "text"; box.innerHTML = `<div class="card soft"><label>Rezepttext einfügen</label><textarea id="raw" placeholder="Erste Zeile: Name. Danach Zutaten und Schritte."></textarea><div class="space"></div><button class="alt small" id="sort">Sortieren</button><p class="muted">Bitte kurz prüfen, ob alles an der richtigen Stelle steht.</p></div>`; $("#sort").onclick = () => fill(parseText($("#raw").value)); }
    if (m === "link") { srcType = "link"; box.innerHTML = `<div class="card soft"><label>Link zum Rezept</label><input id="lk" placeholder="https://…"><p class="muted">Der Link wird gespeichert. Die Zutaten trägst Du unten ein oder fügst sie über „Einfügen“ ein.</p></div>`; $("#lk").oninput = e => ($("#u").value = e.target.value.trim()); }
    if (m === "foto") {
      srcType = "photo";
      box.innerHTML = `<div class="card soft"><label>Foto vom Rezeptbuch oder Zettel</label><input id="ph" type="file" accept="image/*" capture="environment">
        <p class="muted">${C.PHOTO_IMPORT_URL ? "Die Zutaten werden ausgelesen. Bitte danach prüfen, besonders die Mengen." : "Der Foto-Import wartet noch auf die Anbindung an n8n. Bis dahin: Rezept abtippen oder über „Einfügen“ übernehmen."}</p></div>`;
      $("#ph").onchange = async e => {
        const f = e.target.files[0]; if (!f) return; if (!C.PHOTO_IMPORT_URL) return toast("Foto-Import ist noch nicht angeschlossen.");
        toast("Ich lese das Rezept aus …");
        try {
          const b64 = await new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result).split(",")[1]); fr.onerror = rej; fr.readAsDataURL(f); });
          const r = await fetch(C.PHOTO_IMPORT_URL, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ image: b64, mime: f.type }) });
          fill(await r.json()); toast("Bitte kurz prüfen.");
        } catch (err) { toast("Das Foto konnte nicht gelesen werden."); }
      };
    }
  };
  app.querySelectorAll(".seg button").forEach(b => (b.onclick = () => mode(b.dataset.m))); mode("text");
  $("#save").onclick = async () => {
    const title = $("#t").value.trim(); if (!title) { $("#mm").textContent = "Bitte dem Rezept einen Namen geben."; return; }
    const row = { title, source_type: srcType, source_url: $("#u").value || null, servings: parseInt($("#s").value) || 4,
      ingredients: $("#i").value.split("\n").map(x => x.trim()).filter(Boolean), steps: $("#st").value.trim() || null,
      school_box: $("#sb").checked, components: { eiweiss: $("#ce").value.trim(), satt: $("#cs").value.trim(), gemuese: $("#cg").value.trim() }, created_by: S.me.id };
    try { const r = await run(sb.from("recipes").insert(row).select()); S.recipes = r.data.concat(S.recipes); } catch (e) { return; }
    toast("Rezept gespeichert"); S.rid = null; viewRezepte();
  };
}

/* ---------- Familie ---------- */
function viewFamilie() {
  const days = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];
  app.innerHTML = `${logo()}<h2>Familie</h2>
    ${S.members.map(m => `<div class="card"><div class="row"><span style="font-size:36px">${esc(m.emoji)}</span><div class="grow"><b>${esc(m.name)}</b><div class="muted">${m.role === "parent" ? "Elternteil" : "Kind"}${m.age ? ", " + m.age : ""}</div></div>
      ${isParent() ? `<button class="ghost small" data-pin="${m.id}">PIN ändern</button>` : ""}</div>
      ${m.role === "child" ? `<div class="muted" style="margin-top:8px">Trainingstage</div><div class="row wrap">${days.map(d => `<button class="small ${(m.train_days || []).includes(d) ? "" : "ghost"}" data-day="${m.id}:${d}" ${isParent() ? "" : "disabled"}>${d}</button>`).join("")}</div>` : ""}</div>`).join("")}
    <div id="add"></div>
    ${isParent() ? `<button id="addb" class="alt" style="width:100%">+ Person hinzufügen</button>` : ""}
    <p class="center"><button class="ghost small" id="sw">Profil wechseln</button> <button class="ghost small" id="lo">Familie abmelden</button></p>`;
  app.querySelectorAll("[data-day]").forEach(b => (b.onclick = async () => {
    const [id, d] = b.dataset.day.split(":"), m = S.members.find(x => x.id === id), cur = new Set(m.train_days || []); cur.has(d) ? cur.delete(d) : cur.add(d); m.train_days = [...cur];
    viewFamilie(); await sb.from("members").update({ train_days: m.train_days }).eq("id", id);
  }));
  app.querySelectorAll("[data-pin]").forEach(b => (b.onclick = async () => {
    const pin = prompt("Neue PIN (4 Ziffern):"); if (pin === null) return; if (!/^\d{4}$/.test(pin)) return toast("Die PIN braucht genau 4 Ziffern.");
    const m = S.members.find(x => x.id === b.dataset.pin); m.pin_hash = await pinHash(m.id, pin);
    await sb.from("members").update({ pin_hash: m.pin_hash }).eq("id", m.id); toast("PIN geändert");
  }));
  if ($("#addb")) $("#addb").onclick = () => { $("#addb").hidden = true; $("#add").appendChild(memberForm(async () => { await loadAll(); viewFamilie(); }, false)); };
  $("#sw").onclick = () => { localStorage.removeItem("ls_me"); S.me = null; renderProfiles(); };
  $("#lo").onclick = async () => { await sb.auth.signOut(); localStorage.removeItem("ls_me"); S.channel = null; S.me = null; init(); };
}

if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
sb.auth.onAuthStateChange((ev) => { if (ev === "SIGNED_OUT") { S.user = null; } });
init();
})();
