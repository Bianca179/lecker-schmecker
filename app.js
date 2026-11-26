(() => {
"use strict";
const C = window.LS_CONFIG;
const sb = window.supabase.createClient(C.SUPABASE_URL, C.SUPABASE_KEY);
const $ = s => document.querySelector(s);
const app = $("#app"), tabsEl = $("#tabs");
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const EMOJIS = ["🙂", "😎", "🦊", "🐼", "🦁", "🐸", "🌻", "⚽", "🎹", "🚀", "🍓", "🦄"];
const SHORT = () => window.innerHeight < 700;

const S = { user: null, members: [], me: null, tab: "start", prefs: [], items: [], recipes: [], store: "markt", rid: null, deck: null, channel: null, lp: 0, rp: 0, mp: 0, rtab: "zutaten", mid: null, wiz: null };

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
function logo() { return `<div class="logo"><span class="dot"></span><b>Lecker Schmecker</b></div>`; }
function screen(body, tabbed) { app.className = tabbed ? "tabbed" : ""; tabsEl.hidden = !tabbed; app.innerHTML = logo() + `<div class="page">${body}</div>`; }
function pager(page, total, id) { return total > 1 ? `<div class="pager"><button class="ghost small" data-pg="${id}:-1" ${page <= 0 ? "disabled" : ""}>‹ Zurück</button><span>${page + 1} von ${total}</span><button class="ghost small" data-pg="${id}:1" ${page >= total - 1 ? "disabled" : ""}>Weiter ›</button></div>` : ""; }
function wirePager(get, set, redraw) { app.querySelectorAll("[data-pg]").forEach(b => (b.onclick = () => { set(get() + parseInt(b.dataset.pg.split(":")[1])); redraw(); })); }
const clamp = (p, n) => Math.max(0, Math.min(p, Math.max(0, n - 1)));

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
function famMail(name) { const slug = name.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ß/g, "ss").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""); return slug ? slug + "@familie.lecker-schmecker.app" : ""; }
function renderAuth(mode) {
  const reg = mode === "register";
  screen(`<div class="card"><h2>${reg ? "Eure Familie anlegen" : "Willkommen zurück"}</h2>
    <p class="muted" style="margin:4px 0">${reg ? "Such einen Familiennamen und einen Code aus. Den braucht Ihr nur einmal pro Handy." : "Familienname und Code eingeben, das war's."}</p>
    <label>Familienname</label><input id="fn" autocomplete="username" placeholder="z. B. Familie Meier">
    <label>Familiencode (mind. 6 Zeichen)</label><input id="pw" type="text" autocomplete="off" autocapitalize="none" minlength="6">
    <p id="msg" class="err" style="margin:6px 0"></p>
    <button id="go" style="width:100%">${reg ? "Familie anlegen" : "Los"}</button></div>
    <button class="ghost small" id="sw">${reg ? "Wir haben schon eine Familie" : "Neue Familie anlegen"}</button>`, false);
  $("#sw").onclick = () => renderAuth(reg ? "login" : "register");
  $("#go").onclick = async () => {
    const email = famMail($("#fn").value.trim()), password = $("#pw").value.trim();
    if (!email || password.length < 6) { $("#msg").textContent = "Bitte Familienname und einen Code mit mindestens 6 Zeichen."; return; }
    $("#go").disabled = true;
    const r = reg ? await sb.auth.signUp({ email, password }) : await sb.auth.signInWithPassword({ email, password });
    $("#go").disabled = false;
    if (r.error) { $("#msg").textContent = /already|registered/i.test(r.error.message) ? "Diesen Familiennamen gibt es schon. Nimm einen anderen oder melde Dich an." : /invalid login/i.test(r.error.message) ? "Name oder Code stimmen nicht." : r.error.message; return; }
    if (!r.data.session) { const l = await sb.auth.signInWithPassword({ email, password }); if (l.error) { $("#msg").textContent = l.error.message; return; } }
    init();
  };
}

/* ---------- Person anlegen ---------- */
function memberForm(onSave, first, onCancel) {
  let emoji = EMOJIS[0];
  const wrap = document.createElement("div"); wrap.className = "card";
  wrap.innerHTML = `<h3>${first ? "Wer gehört zur Familie?" : "Person hinzufügen"}</h3>
    <label>Name</label><input id="mn" autocomplete="off">
    <div class="row"><div class="grow"><label>Rolle</label><select id="mr"><option value="parent">Elternteil</option><option value="child" ${first ? "" : "selected"}>Kind</option></select></div>
    <div class="grow"><label>Alter</label><input id="ma" type="number" min="1" max="99"></div></div>
    <label>Symbol</label><div class="row wrap" id="me" style="gap:6px"></div>
    <label>PIN (4 Ziffern)</label><input id="mp" inputmode="numeric" maxlength="4" pattern="[0-9]*" autocomplete="off">
    <p id="mm" class="err" style="margin:4px 0"></p><div class="row"><button id="ms" class="grow">Speichern</button>${onCancel ? '<button class="ghost" id="mc">Abbrechen</button>' : ""}</div>`;
  const em = wrap.querySelector("#me");
  EMOJIS.forEach(e => { const b = document.createElement("button"); b.className = "ghost small"; b.textContent = e; b.style.cssText = "font-size:20px;padding:4px 8px"; b.onclick = () => { emoji = e; [...em.children].forEach(x => (x.style.borderColor = "")); b.style.borderColor = "var(--tomato)"; }; em.appendChild(b); });
  em.children[0].style.borderColor = "var(--tomato)";
  if (onCancel) wrap.querySelector("#mc").onclick = onCancel;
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
function renderSetup(form) {
  if (!S.members.length || form) {
    screen(`<div id="f"></div>`, false);
    $("#f").appendChild(memberForm(async () => { await loadAll(); renderSetup(false); }, !S.members.length, S.members.length ? () => renderSetup(false) : null));
    return;
  }
  screen(`<div class="hero"><h1>Los geht's</h1><p>Alle, die mitessen und mitreden, sind jetzt dabei.</p></div>
    <div class="card"><div class="row wrap">${S.members.map(m => `<span class="chip" style="font-size:16px">${esc(m.emoji)} ${esc(m.name)}</span>`).join("")}</div></div>
    <div class="grow"></div><button id="more" class="ghost">+ Weitere Person</button><button id="done" class="alt">Fertig, los geht's</button>`, false);
  $("#more").onclick = () => renderSetup(true);
  $("#done").onclick = () => { if (!S.members.some(m => m.role === "parent")) return toast("Es braucht mindestens ein Elternteil."); init(); };
}

/* ---------- Profile und PIN ---------- */
function renderProfiles() {
  screen(`<h2>Wer bist Du?</h2><div class="profiles">${S.members.slice(0, 6).map(m => `<button class="profile" data-id="${m.id}"><span class="em">${esc(m.emoji)}</span>${esc(m.name)}</button>`).join("")}</div>
    <div class="grow"></div><button class="ghost small" id="lo">Familie abmelden</button>`, false);
  app.querySelectorAll(".profile").forEach(b => (b.onclick = () => renderPin(S.members.find(m => m.id === b.dataset.id))));
  $("#lo").onclick = async () => { await sb.auth.signOut(); localStorage.removeItem("ls_me"); S.channel = null; init(); };
}
function renderPin(m) {
  let pin = "";
  const paint = () => {
    screen(`<div class="center"><div style="font-size:52px;line-height:1">${esc(m.emoji)}</div><h2>Hallo ${esc(m.name)}</h2><p class="muted" style="margin:2px 0">Gib Deine PIN ein</p>
      <div class="pins" id="dots">${[0, 1, 2, 3].map(i => `<i class="${i < pin.length ? "f" : ""}"></i>`).join("")}</div>
      <div class="pinpad">${[1, 2, 3, 4, 5, 6, 7, 8, 9, "←", 0, "OK"].map(k => `<button data-k="${k}">${k}</button>`).join("")}</div>
      <button class="ghost small" id="bk">Zurück</button></div>`, false);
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
  tabsEl.innerHTML = TABS.map(([k, ic, t]) => `<button data-t="${k}" class="${S.tab === k ? "on" : ""}"><span class="ic">${ic}</span>${t}</button>`).join("");
  tabsEl.querySelectorAll("button").forEach(b => (b.onclick = () => { S.tab = b.dataset.t; S.rid = null; S.deck = null; S.mid = null; S.wiz = null; renderShell(); }));
  ({ start: viewStart, liste: viewListe, rezepte: viewRezepte, wuensche: viewWuensche, familie: viewFamilie })[S.tab]();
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
  screen(`<div class="hero"><h1>${greet()}, ${esc(S.me.name)}! ${esc(S.me.emoji)}</h1><p>Was soll bei Euch öfter auf den Tisch?</p></div>
    <div class="tiles">
      <button class="tile" id="t1"><span class="big">😋</span>Wünsche<small>${open ? "Noch " + open + " Karten" : "Alles beantwortet"}</small></button>
      <button class="tile" id="t2"><span class="big">🛒</span>Liste<small>${todo ? todo + " offen" : "Alles abgehakt"}</small></button>
      <button class="tile" id="t3"><span class="big">📖</span>Rezepte<small>${S.recipes.length ? S.recipes.length + " gesammelt" : "Noch keine"}</small></button>
      <div class="tile soft"><span class="big">🗓️</span>Bald<small>Wochenplan, Schulbox, Wunschkonto</small></div>
    </div>
    <button class="ghost small" id="sw">Profil wechseln</button>`, true);
  const go = t => () => { S.tab = t; renderShell(); };
  $("#t1").onclick = go("wuensche"); $("#t2").onclick = go("liste"); $("#t3").onclick = go("rezepte");
  $("#sw").onclick = () => { localStorage.removeItem("ls_me"); S.me = null; renderProfiles(); };
}

/* ---------- Einkaufsliste (live, geteilt, seitenweise) ---------- */
function viewListe() {
  const per = SHORT() ? 4 : 5;
  const list = S.items.filter(i => i.store === S.store);
  const all = [...list.filter(i => !i.done), ...list.filter(i => i.done)];
  const pages = Math.max(1, Math.ceil(all.length / per)); S.lp = clamp(S.lp, pages);
  const shown = all.slice(S.lp * per, S.lp * per + per), anyDone = list.some(i => i.done);
  const who = id => (S.members.find(m => m.id === id) || {}).name;
  const row = i => `<div class="item ${i.done ? "done" : ""}"><button class="check ${i.done ? "on" : ""}" data-id="${i.id}" aria-label="abhaken">${i.done ? "✓" : ""}</button>
    <div class="grow"><div class="nm">${esc(i.name)}${i.qty ? ` <span class="muted">· ${esc(i.qty)}</span>` : ""}</div>
    <div class="by">${i.done && who(i.done_by) ? "abgehakt von " + esc(who(i.done_by)) : who(i.added_by) ? "von " + esc(who(i.added_by)) : ""}</div></div>
    <button class="ghost small" data-del="${i.id}" aria-label="löschen">✕</button></div>`;
  screen(`<div class="row"><h2 class="grow">Einkaufsliste</h2>${anyDone ? '<button class="ghost small" id="clr">Aufräumen</button>' : ""}</div>
    <div class="seg" style="margin:0"><button data-s="markt" class="${S.store === "markt" ? "on" : ""}">🥕 Markt, Erzeuger</button><button data-s="lieferdienst" class="${S.store === "lieferdienst" ? "on" : ""}">🚚 Lieferdienst</button></div>
    <div class="row"><input id="in" placeholder="Was fehlt?" autocomplete="off" class="grow"><input id="iq" placeholder="Menge" style="width:82px"><button id="add" class="small">＋</button></div>
    <div class="card grow" style="overflow:hidden">${shown.length ? shown.map(row).join("") : `<p class="muted center" style="margin-top:24px">Nichts auf der Liste. 🎉</p>`}</div>
    ${pager(S.lp, pages, "l")}`, true);
  app.querySelectorAll(".seg button").forEach(b => (b.onclick = () => { S.store = b.dataset.s; S.lp = 0; viewListe(); }));
  wirePager(() => S.lp, v => (S.lp = v), viewListe);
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
  if ($("#clr")) $("#clr").onclick = async () => { const ids = list.filter(d => d.done).map(d => d.id); S.items = S.items.filter(x => !ids.includes(x.id)); viewListe(); await sb.from("shopping_items").delete().in("id", ids); };
}

/* ---------- Wünsche: Swipe-Dialog ---------- */
function shuffle(a) { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
function viewWuensche() {
  if (!S.deck) {
    const mine = new Set(S.prefs.filter(p => p.member_id === S.me.id).map(p => p.item));
    S.deck = { cards: shuffle(SWIPE.filter(s => !mine.has(s[0]))).slice(0, 8), i: 0, likes: 0 };
  }
  const d = S.deck;
  if (!d.cards.length) { screen(`<div class="card center"><div style="font-size:64px">🎉</div><h2>Alles beantwortet</h2><p class="muted">Du hast zu allen Karten etwas gesagt. Neue kommen bald.</p></div>`, true); return; }
  if (d.i >= d.cards.length) {
    screen(`<div class="card center"><div style="font-size:64px">${d.likes ? "😍" : "🤔"}</div><h2>Runde geschafft!</h2>
      <p>${d.likes ? `${d.likes} Lieblingsgerichte für den Plan gemerkt.` : "Diesmal war nichts Lieblings dabei. Eine Runde noch? Such Dir mindestens einen Favoriten."}</p>
      <div class="row" style="justify-content:center"><button id="again">Noch eine Runde</button><button class="ghost" id="home">Fertig</button></div></div>`, true);
    $("#again").onclick = () => { S.deck = null; viewWuensche(); }; $("#home").onclick = () => { S.deck = null; S.tab = "start"; renderShell(); }; return;
  }
  const c = d.cards[d.i], nx = d.cards[d.i + 1];
  screen(`<div class="row"><h2 class="grow">Deine Wünsche</h2><span class="muted">${d.i + 1} von ${d.cards.length}</span></div>
    <div class="bar"><div style="width:${(d.i / d.cards.length) * 100}%"></div></div>
    <div class="deck">${nx ? `<div class="sw under"><div class="em">${nx[1]}</div></div>` : ""}
      <div class="sw" id="top"><span class="hint l" id="hl">NEIN</span><span class="hint r" id="hr">MAG ICH</span><div class="em">${c[1]}</div><div class="nm">${esc(c[0])}</div></div></div>
    <div class="answers"><button class="ghost" data-v="no">🙅 Nein</button><button class="ghost" data-v="ok">🙂 Geht</button><button class="alt" data-v="like">😍 Mag ich</button></div>
    <p class="center muted" style="margin:0;font-size:14px">Oder wischen: links Nein, rechts Mag ich.</p>`, true);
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
  if (S.rid === "new") return formRezept();
  if (S.rid) return viewRezept(S.recipes.find(r => r.id === S.rid));
  const per = SHORT() ? 3 : 4, pages = Math.max(1, Math.ceil(S.recipes.length / per)); S.rp = clamp(S.rp, pages);
  const shown = S.recipes.slice(S.rp * per, S.rp * per + per);
  const chips = r => ["eiweiss:Eiweiß", "satt:Sattmacher", "gemuese:Gemüse"].map(x => { const [k, t] = x.split(":"); return r.components && r.components[k] ? `<span class="chip ${k}">${t}</span>` : ""; }).join("");
  screen(`<div class="row"><h2 class="grow">Rezepte</h2><button id="new" class="small">+ Neu</button></div>
    <div class="stack">${shown.length ? shown.map(r => `<div class="card recipe" data-id="${r.id}"><div class="pic">${r.school_box ? "🍱" : "🍽️"}</div><div class="grow"><h3>${esc(r.title)}</h3>
      <div class="muted">${(r.ingredients || []).length} Zutaten · ${r.servings} Portionen</div><div>${r.school_box ? '<span class="chip">Schulbox</span>' : ""}${chips(r)}</div></div></div>`).join("")
      : `<div class="card center" style="margin-top:20px"><div style="font-size:56px">📖</div><p class="muted">Noch keine Rezepte. Tippe auf „+ Neu“ und fang mit einem Lieblingsgericht an.</p></div>`}</div>
    ${pager(S.rp, pages, "r")}`, true);
  wirePager(() => S.rp, v => (S.rp = v), viewRezepte);
  app.querySelectorAll(".recipe").forEach(c => (c.onclick = () => { S.rid = c.dataset.id; S.rtab = "zutaten"; viewRezepte(); }));
  $("#new").onclick = () => { S.rid = "new"; S.wiz = { step: 1, mode: "text", title: "", serv: 4, ing: "", steps: "", ce: "", cs: "", cg: "", sbx: false, url: "", src: "text", raw: "" }; formRezept(); };
}
function viewRezept(r) {
  if (!r) { S.rid = null; return viewRezepte(); }
  let serv = r.servings;
  const paint = () => {
    const f = serv / r.servings, c = r.components || {}, hasBox = c.eiweiss || c.satt || c.gemuese;
    screen(`<div class="row"><button class="ghost small" id="bk">← Zurück</button><div class="grow"></div>${isParent() ? '<button class="ghost small" id="del">Löschen</button>' : ""}</div>
      <div class="hero"><h1>${esc(r.title)}</h1><div class="row" style="margin-top:6px"><button class="small ghost" id="m">−</button><b>${serv} Portionen</b><button class="small ghost" id="p">+</button></div></div>
      ${hasBox ? `<div class="bowl" style="margin:0"><div class="a"><small>Eiweiß</small>${esc(c.eiweiss || "")}</div><div class="b"><small>Sattmacher</small>${esc(c.satt || "")}</div><div class="c"><small>Gemüse</small>${esc(c.gemuese || "")}</div></div>` : ""}
      <div class="seg" style="margin:0"><button data-rt="zutaten" class="${S.rtab === "zutaten" ? "on" : ""}">Zutaten</button><button data-rt="steps" class="${S.rtab === "steps" ? "on" : ""}">Zubereitung</button></div>
      <div class="card grow" style="overflow:auto">${S.rtab === "zutaten" ? `<div class="ings">${(r.ingredients || []).map(i => `<div class="ing">${esc(scale(i, f))}</div>`).join("") || '<p class="muted">Keine Zutaten eingetragen.</p>'}</div>` : (esc(r.steps || "Keine Zubereitung eingetragen.").replace(/\n/g, "<br>"))}</div>
      ${S.rtab === "zutaten" ? '<button id="tolist" class="alt">Zutaten auf die Liste</button>' : ""}`, true);
    $("#bk").onclick = () => { S.rid = null; viewRezepte(); };
    $("#m").onclick = () => { if (serv > 1) { serv--; paint(); } }; $("#p").onclick = () => { serv++; paint(); };
    app.querySelectorAll("[data-rt]").forEach(b => (b.onclick = () => { S.rtab = b.dataset.rt; paint(); }));
    if ($("#tolist")) $("#tolist").onclick = async () => {
      const rows = (r.ingredients || []).map(i => ({ name: scale(i, f), store: S.store, added_by: S.me.id })); if (!rows.length) return;
      try { await run(sb.from("shopping_items").insert(rows)); } catch (e) { return; } toast(rows.length + " Zutaten auf der Liste");
      const x = await sb.from("shopping_items").select("*").order("created_at"); if (!x.error) S.items = x.data;
    };
    if ($("#del")) $("#del").onclick = async () => { if (!confirm("Rezept wirklich löschen?")) return; await sb.from("recipes").delete().eq("id", r.id); S.recipes = S.recipes.filter(x => x.id !== r.id); S.rid = null; viewRezepte(); };
  };
  paint();
}
/* Neues Rezept in Schritten (kein Scrollen) */
function formRezept() {
  const W = S.wiz, N = 4;
  const dots = `<div class="steps-pill">${[1, 2, 3, 4].map(i => `<i class="${i <= W.step ? "on" : ""}"></i>`).join("")}</div>`;
  const nav = (last) => `<div class="row"><button class="ghost" id="back">${W.step === 1 ? "Abbrechen" : "Zurück"}</button><button id="next" class="grow">${last ? "Speichern" : "Weiter"}</button></div><p id="mm" class="err" style="margin:0"></p>`;
  const save = () => {
    if (W.step === 1) { W.title = $("#t").value.trim(); W.serv = parseInt($("#s").value) || 4; if ($("#u")) W.url = $("#u").value.trim(); }
    if (W.step === 2) W.ing = $("#i").value;
    if (W.step === 3) W.steps = $("#st").value;
    if (W.step === 4) { W.ce = $("#ce").value.trim(); W.cs = $("#cs").value.trim(); W.cg = $("#cg").value.trim(); W.sbx = $("#sb").checked; }
  };
  if (W.step === 1) {
    screen(`<div class="row"><h2 class="grow">Neues Rezept</h2></div>${dots}
      <div class="seg" style="margin:0"><button data-m="text" class="${W.mode === "text" ? "on" : ""}">✍️ Einfügen</button><button data-m="foto" class="${W.mode === "foto" ? "on" : ""}">📷 Foto</button><button data-m="link" class="${W.mode === "link" ? "on" : ""}">🔗 Link</button></div>
      <div class="card soft" id="mode"></div>
      <div class="card"><div class="row"><div class="grow"><label style="margin-top:0">Name</label><input id="t" value="${esc(W.title)}"></div><div style="width:92px"><label style="margin-top:0">Portionen</label><input id="s" type="number" min="1" value="${W.serv}"></div></div></div>
      <div class="grow"></div>${nav(false)}`, true);
    const box = $("#mode");
    app.querySelectorAll(".seg button").forEach(b => (b.onclick = () => { save(); W.mode = b.dataset.m; W.src = W.mode === "foto" ? "photo" : W.mode; formRezept(); }));
    if (W.mode === "text") { box.innerHTML = `<label style="margin-top:0">Rezepttext einfügen</label><textarea id="raw" rows="3" placeholder="Erste Zeile: Name. Danach Zutaten und Schritte.">${esc(W.raw)}</textarea><div class="space"></div><button class="alt small" id="sort">Sortieren</button> <span class="muted">Bitte danach kurz prüfen.</span>`;
      $("#sort").onclick = () => { W.raw = $("#raw").value; const p = parseText(W.raw); if (p.title) W.title = p.title; W.ing = p.ingredients.join("\n"); W.steps = p.steps; $("#t").value = W.title; toast("Sortiert. Auf den nächsten Seiten kannst Du es prüfen."); }; }
    if (W.mode === "link") { box.innerHTML = `<label style="margin-top:0">Link zum Rezept</label><input id="u" placeholder="https://…" value="${esc(W.url)}"><p class="muted" style="margin:6px 0 0">Der Link wird gespeichert. Zutaten trägst Du auf den nächsten Seiten ein.</p>`; }
    if (W.mode === "foto") {
      box.innerHTML = `<label style="margin-top:0">Foto vom Rezeptbuch oder Zettel</label><input id="ph" type="file" accept="image/*" capture="environment"><p class="muted" style="margin:6px 0 0">${C.PHOTO_IMPORT_URL ? "Die Zutaten werden ausgelesen. Bitte danach prüfen, besonders die Mengen." : "Der Foto-Import wartet noch auf die Anbindung an n8n. Bis dahin: abtippen oder über „Einfügen“ übernehmen."}</p>`;
      $("#ph").onchange = async e => {
        const f = e.target.files[0]; if (!f) return; if (!C.PHOTO_IMPORT_URL) return toast("Foto-Import ist noch nicht angeschlossen.");
        toast("Ich lese das Rezept aus …");
        try {
          const b64 = await new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result).split(",")[1]); fr.onerror = rej; fr.readAsDataURL(f); });
          const r = await (await fetch(C.PHOTO_IMPORT_URL, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ image: b64, mime: f.type }) })).json();
          if (r.title) W.title = r.title; W.ing = (r.ingredients || []).join("\n"); W.steps = r.steps || ""; $("#t").value = W.title; toast("Bitte kurz prüfen.");
        } catch (err) { toast("Das Foto konnte nicht gelesen werden."); }
      };
    }
  }
  if (W.step === 2) screen(`<h2>Zutaten</h2>${dots}<div class="card bigcard"><textarea id="i" placeholder="200 g Vollkornnudeln&#10;1 Zwiebel">${esc(W.ing)}</textarea></div><p class="muted" style="margin:0">Eine Zutat pro Zeile, Menge zuerst.</p>${nav(false)}`, true);
  if (W.step === 3) screen(`<h2>Zubereitung</h2>${dots}<div class="card bigcard"><textarea id="st">${esc(W.steps)}</textarea></div>${nav(false)}`, true);
  if (W.step === 4) screen(`<h2>Für die Schulbox</h2>${dots}<div class="card"><label style="margin-top:0">Eiweiß</label><input id="ce" placeholder="z. B. Hähnchen" value="${esc(W.ce)}"><label>Sattmacher</label><input id="cs" placeholder="z. B. Vollkornnudeln" value="${esc(W.cs)}"><label>Gemüse</label><input id="cg" placeholder="z. B. Paprika" value="${esc(W.cg)}">
    <label style="display:flex;gap:8px;align-items:center"><input id="sb" type="checkbox" style="width:auto" ${W.sbx ? "checked" : ""}> In der Mikrowelle gut aufwärmbar</label></div><div class="grow"></div>${nav(true)}`, true);
  $("#back").onclick = () => { if (W.step === 1) { S.rid = null; S.wiz = null; return viewRezepte(); } save(); W.step--; formRezept(); };
  $("#next").onclick = async () => {
    save();
    if (W.step === 1 && !W.title) { $("#mm").textContent = "Bitte dem Rezept einen Namen geben."; return; }
    if (W.step < N) { W.step++; return formRezept(); }
    const row = { title: W.title, source_type: W.src === "foto" ? "photo" : W.src, source_url: W.url || null, servings: W.serv, ingredients: W.ing.split("\n").map(x => x.trim()).filter(Boolean), steps: W.steps.trim() || null,
      school_box: W.sbx, components: { eiweiss: W.ce, satt: W.cs, gemuese: W.cg }, created_by: S.me.id };
    try { const r = await run(sb.from("recipes").insert(row).select()); S.recipes = r.data.concat(S.recipes); } catch (e) { return; }
    toast("Rezept gespeichert"); S.rid = null; S.wiz = null; viewRezepte();
  };
}

/* ---------- Familie ---------- */
function viewFamilie() {
  if (S.mid === "new") { screen(`<div id="f"></div>`, true); $("#f").appendChild(memberForm(async () => { await loadAll(); S.mid = null; viewFamilie(); }, false, () => { S.mid = null; viewFamilie(); })); return; }
  if (S.mid) return viewMember(S.members.find(m => m.id === S.mid));
  const per = SHORT() ? 4 : 6, pages = Math.max(1, Math.ceil(S.members.length / per)); S.mp = clamp(S.mp, pages);
  const shown = S.members.slice(S.mp * per, S.mp * per + per);
  screen(`<h2>Familie</h2><div class="profiles" style="margin:0">${shown.map(m => `<button class="profile" data-m="${m.id}"><span class="em">${esc(m.emoji)}</span>${esc(m.name)}<div class="muted" style="font-weight:600">${m.role === "parent" ? "Elternteil" : "Kind"}${m.age ? ", " + m.age : ""}</div></button>`).join("")}</div>
    ${pager(S.mp, pages, "m")}<div class="grow"></div>
    ${isParent() ? '<button id="addb" class="alt">+ Person hinzufügen</button>' : ""}
    <div class="row"><button class="ghost small grow" id="sw">Profil wechseln</button><button class="ghost small grow" id="lo">Familie abmelden</button></div>`, true);
  wirePager(() => S.mp, v => (S.mp = v), viewFamilie);
  app.querySelectorAll("[data-m]").forEach(b => (b.onclick = () => { S.mid = b.dataset.m; viewFamilie(); }));
  if ($("#addb")) $("#addb").onclick = () => { S.mid = "new"; viewFamilie(); };
  $("#sw").onclick = () => { localStorage.removeItem("ls_me"); S.me = null; renderProfiles(); };
  $("#lo").onclick = async () => { await sb.auth.signOut(); localStorage.removeItem("ls_me"); S.channel = null; S.me = null; init(); };
}
function viewMember(m) {
  if (!m) { S.mid = null; return viewFamilie(); }
  const days = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];
  screen(`<button class="ghost small" id="bk" style="align-self:flex-start">← Familie</button>
    <div class="card center"><div style="font-size:64px;line-height:1">${esc(m.emoji)}</div><h2>${esc(m.name)}</h2><div class="muted">${m.role === "parent" ? "Elternteil" : "Kind"}${m.age ? ", " + m.age : ""}</div></div>
    ${m.role === "child" ? `<div class="card"><h3>Trainingstage</h3><p class="muted" style="margin:2px 0 8px">${isParent() ? "Tippe auf die Tage, an denen trainiert wird." : "Die Eltern tragen die Trainingstage ein."}</p><div class="row wrap">${days.map(d => `<button class="small ${(m.train_days || []).includes(d) ? "" : "ghost"}" data-day="${d}" ${isParent() ? "" : "disabled"}>${d}</button>`).join("")}</div></div>` : ""}
    <div class="grow"></div>${isParent() ? '<button class="ghost" id="pin">PIN ändern</button>' : ""}`, true);
  $("#bk").onclick = () => { S.mid = null; viewFamilie(); };
  app.querySelectorAll("[data-day]").forEach(b => (b.onclick = async () => {
    const d = b.dataset.day, cur = new Set(m.train_days || []); cur.has(d) ? cur.delete(d) : cur.add(d); m.train_days = [...cur];
    viewMember(m); await sb.from("members").update({ train_days: m.train_days }).eq("id", m.id);
  }));
  if ($("#pin")) $("#pin").onclick = async () => {
    const pin = prompt("Neue PIN (4 Ziffern):"); if (pin === null) return; if (!/^\d{4}$/.test(pin)) return toast("Die PIN braucht genau 4 Ziffern.");
    m.pin_hash = await pinHash(m.id, pin); await sb.from("members").update({ pin_hash: m.pin_hash }).eq("id", m.id); toast("PIN geändert");
  };
}

if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
init();
})();
