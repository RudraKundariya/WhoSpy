import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth, signInAnonymously } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { getDatabase, ref, get, set, update, remove, onValue, onDisconnect, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js";
import { firebaseConfig } from "./config.js";
import { BANK } from "./words.js";
import { hat, face } from "./art.js";

const app = document.getElementById("app");
const local = {
  get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} }
};
const prefs = local.get("oww-online", { name: "", under: 1, white: 0, off: [], custom: [] });
const savePrefs = () => local.set("oww-online", prefs);
const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const points = { "Civilian": 2, "Undercover": 6, "Mr. White": 10 };
// Most Undercovers / Mr. Whites allowed for a given number of players (leader included)
const CAPS = { 3: [1, 0], 4: [1, 0], 5: [1, 1], 6: [1, 1], 7: [2, 1], 8: [2, 1], 9: [3, 1], 10: [3, 1], 11: [3, 2], 12: [3, 2], 13: [4, 2], 14: [4, 2], 15: [5, 2], 16: [5, 2] };
const capsFor = n => CAPS[Math.min(Math.max(n, 3), 16)]; // under 3 players, show the 3-player limits
// What will really be used: the leader's choice, limited by the caps (always at least one spy)
function rolesFor(n) {
  const [cu, cw] = capsFor(n);
  const white = Math.min(prefs.white, cw);
  const under = Math.max(white ? 0 : 1, Math.min(prefs.under, cu));
  return { under, white, cu, cw, civ: n - under - white };
}
const BELL_WAIT = 20000;
let bellSeen = 0;

let db, uid, code = null, stops = [], error = "", showWord = false, resolving = "";
let hostStops = [], off = 0, manage = false, oldOpen = false, alerted = "", audio = null, busy = false, rejoining = false, claiming = false;
let R = {}; // live copy of the room

const path = p => ref(db, `rooms/${code}/${p}`);
const isHost = () => R.meta?.host === uid;
const players = () => Object.entries(R.players || {}).filter(([, p]) => p.name).map(([id, p]) => ({ id, ...p }));
const nameOf = id => R.players?.[id]?.name || "Someone";
const GRACE = 120000; // a disconnected player is removed after 2 minutes
const now = () => Date.now() + off;
const saveRoom = c => local.set("oww-room", { c, t: Date.now() });
const forgetRoom = () => { try { localStorage.removeItem("oww-room"); } catch {} };
const loadRoom = () => { const r = local.get("oww-room", null); return r && r.c && Date.now() - r.t < 6 * 3600e3 ? r.c : null; };

// Turn alert: vibrate, flash and beep. iPhones can't vibrate, so they get the flash and sound.
function unlockAudio() {
  try {
    if (navigator.audioSession) navigator.audioSession.type = "playback"; // sound plays even in silent mode on recent iOS
    audio ||= new (window.AudioContext || window.webkitAudioContext)();
    if (audio.state === "suspended") audio.resume();
  } catch {}
}
function turnAlert() {
  try { navigator.vibrate?.([350, 120, 350]); } catch {}
  document.body.classList.add("flash");
  setTimeout(() => document.body.classList.remove("flash"), 1000);
  try {
    [0, 0.22].forEach(t => {
      const o = audio.createOscillator(), g = audio.createGain();
      o.frequency.value = 880; g.gain.value = 0.25;
      o.connect(g); g.connect(audio.destination);
      o.start(audio.currentTime + t); o.stop(audio.currentTime + t + 0.15);
    });
  } catch {}
}
document.addEventListener("pointerdown", unlockAudio, { passive: true });

const colors = ["#ff2d46", "#ffc93c", "#2f9bff", "#8b5cf6", "#34d399", "#f472b6"];
const confetti = () => `<div class="confetti" aria-hidden="true">${Array.from({ length: 40 }, (_, i) => `<i style="left:${(i * 37) % 100}%;background:${colors[i % colors.length]};animation-delay:${(i % 10) / 8}s"></i>`).join("")}</div>`;
const logo = `<svg class="hat" width="36" height="32" viewBox="0 0 48 42" aria-hidden="true" fill="#fff"><path d="M13 18 16 5q1-3 4-2l4 2 4-2q3-1 4 2l3 13z"/><path d="M3 20q21-8 42 0-3 5-21 5T3 20z"/><circle cx="16" cy="34" r="6"/><circle cx="32" cy="34" r="6"/><path d="M19 32q5-3 10 0v3q-5-3-10 0z"/></svg>`;
const brand = `<span class="brand">${logo}<span>Who<b>Spy</b></span></span>`;
const bar = right => `<nav class="bar">${brand}<span class="row">${right}</span></nav>`;
const SECONDS = { clue: 60, vote: 180 };
const copyIcon = `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h9"/></svg>`;
const ic = d => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const I = {
  play: ic('<path d="M7 4v16l13-8z"/>'), home: ic('<path d="M3 11 12 3l9 8v10h-6v-6H9v6H3z"/>'),
  user: ic('<circle cx="12" cy="8" r="4"/><path d="M4 21q0-7 8-7t8 7z"/>'), door: ic('<path d="M6 3h12v18H6zM14 11v3h2v-3z" fill-rule="evenodd"/>'),
  group: ic('<circle cx="12" cy="7" r="3.5"/><circle cx="4.5" cy="10" r="2.5"/><circle cx="19.5" cy="10" r="2.5"/><path d="M6 20q0-8 6-8t6 8zM0 19q0-6 6-5-2 2-2 5zM24 19q0-6-6-5 2 2 2 5z"/>'),
  invite: ic('<circle cx="9" cy="8" r="4"/><path d="M1 21q0-7 8-7t8 7zM18 6h2v3h3v2h-3v3h-2v-3h-3V9h3z"/>'),
  mask: ic('<path d="M2 7q10-3 20 0 0 11-6 11-3 0-4-3-1 3-4 3Q2 18 2 7zm4 4q2 3 4 0-2-2-4 0zm8 0q2 3 4 0-2-2-4 0z" fill-rule="evenodd"/>'),
  join: ic('<path d="M3 10h10V4l9 8-9 8v-6H3z"/>'), book: ic('<path d="M2 4q6-2 9 1v15q-3-3-9-1zM22 4q-6-2-9 1v15q3-3 9-1z"/>')
};
const art = (name, cls = "") => `<img class="bg ${cls}" src="${name}.webp" alt="">`;
let lastScreen = "", lastNote = "", view = "land", pick = "", pickKey = "", clock = null;

let hotTimer;
// Draw a screen, keeping whatever the user is typing
function show(html, handlers, screen = "home") {
  // animate only when the screen changes, not on every live update
  app.classList.toggle("enter", screen !== lastScreen);
  document.body.dataset.screen = screen.replace(/[0-9]+$/, "");
  lastScreen = screen;
  const typed = [...app.querySelectorAll("input")].map(i => [i.id, i.value]);
  const focus = document.activeElement?.id;
  app.innerHTML = html + `<p class="hot" role="alert">${esc(error)}</p><footer class="foot">Developed by <b>Rudra Kundariya</b></footer>`;
  clearTimeout(hotTimer);
  if (error) hotTimer = setTimeout(() => { error = ""; const hot = app.querySelector(".hot"); if (hot) hot.textContent = ""; }, 4000);
  typed.forEach(([id, v]) => { const el = document.getElementById(id); if (el) el.value = v; });
  if (focus) document.getElementById(focus)?.focus();
  app.onclick = async e => {
    const b = e.target.closest("[data-a]");
    if (!b || b.disabled) return;
    error = "";
    try { await handlers[b.dataset.a](b.dataset.v); }
    catch (x) { console.error(x); error = "That didn't work. Check your internet and try again."; render(); }
  };
}
const val = id => document.getElementById(id)?.value.trim() || "";

/* ---------- joining ---------- */
function home() {
  clock = null;
  const invited = new URLSearchParams(location.search).get("room") || "";
  if (invited && view === "land") view = "join";
  const go = v => () => { view = v; render(); };
  if (view === "how") return show(`${bar(`<button class="ghost small" data-a="back">${I.home} Home</button>`)}<section class="panel"><h2>How to play</h2><ol>
    <li>Everyone gets a secret word. One player's word is a little different: they are the Undercover.</li>
    <li>Take turns typing a clue about your word. Don't give the word away.</li>
    <li>Vote for the player you suspect, or skip.</li>
    <li>Civilians win by voting out every impostor. Impostors win by lasting until one Civilian is left.</li>
    <li>Mr. White has no word, and can win by guessing yours when voted out.</li></ol>
    <button class="blue" data-a="join">Join a game</button><button class="ghost" data-a="back">Back</button></section>`, { join: go("join"), back: go("land") }, "how");
  if (view === "land") return show(`${bar(`<button class="ghost small" data-a="back">${I.home} Home</button>`)}<div class="duo"><div class="scene home"></div><div class="hero"><div class="space home"></div>
    <h1>Who<b>Spy</b></h1><p class="tag">Guess the Undercover!</p><p class="sub">A fun party game of clues,<br>bluffs and betrayal!</p>
    <button class="red wide" data-a="play">${I.play} Play Now</button>
    <div class="features"><button data-a="create">${I.group}<span>Create<br>Room</span></button><button data-a="create">${I.invite}<span>Invite<br>Friends</span></button><button data-a="how">${I.mask}<span>Find the<br>Undercover</span></button></div>
    <button class="ghost small" data-a="how">How to play</button></div></div>`, { play: go("join"), how: go("how"), back: go("land"), create: () => {
      if (prefs.name) return busyWhile("create", "Creating…", create);
      view = "join"; error = "Type your name, then tap Create New Lobby."; render();
    } }, "land");
  show(`${bar(`<button class="ghost small" data-a="back">${I.home} Home</button>`)}<div class="duo"><div class="scene join-art"></div><div class="col"><div class="space join-gap"></div>
  <section class="panel join"><h2>Join Game</h2><label class="field">${I.user}<input id="name" maxlength="20" placeholder="Your Name" aria-label="Your name" autocomplete="nickname" value="${esc(prefs.name)}"></label>
  <label class="field">${I.door}<input id="code" maxlength="5" autocapitalize="characters" autocomplete="off" spellcheck="false" placeholder="Room Code" aria-label="Lobby code" value="${esc(invited.toUpperCase())}"></label>
  <button class="blue wide" data-a="join">${I.join} Join Lobby</button><div class="or">OR</div><button class="violet wide" data-a="create">+ Create New Lobby</button></section>
  <button class="link" data-a="back">← Back to Home</button></div></div>`,
  { join: () => busyWhile("join", "Joining…", () => join(val("code").toUpperCase())), create: () => busyWhile("create", "Creating…", create), back: () => { view = "land"; history.replaceState(null, "", location.pathname); render(); } }, "join");
}
// Show progress on the pressed button and block double taps. Any redraw restores the buttons.
async function busyWhile(a, label, task) {
  app.querySelectorAll('[data-a="join"], [data-a="create"]').forEach(b => { b.disabled = true; if (b.dataset.a === a) (b.querySelector("span") || b).textContent = label; });
  try { await task(); }
  catch (x) { code = null; throw x; } // so the join screen is drawn again with the error
}
document.addEventListener("input", e => {
  const el = e.target;
  if (el.id !== "code") return;
  const at = el.selectionStart;
  el.value = el.value.toUpperCase();
  el.setSelectionRange(at, at);
});
function takeName() {
  // the home page has no name box, so use the saved name there
  const n = (document.getElementById("name") ? val("name") : prefs.name).slice(0, 20);
  if (!n) { error = "Type your name first."; render(); return null; }
  prefs.name = n; savePrefs(); return n;
}
async function create() {
  const name = takeName(); if (!name) return;
  const abc = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  for (let t = 0; t < 5; t++) {
    code = Array.from({ length: 5 }, () => abc[Math.floor(Math.random() * abc.length)]).join("");
    if (!(await get(path("meta"))).exists()) break;
  }
  await set(path("meta"), { host: uid, owner: uid, status: "lobby", game: 0 });
  await set(path("players/" + uid + "/name"), name);
  enter(code);
}
async function join(c) {
  const name = takeName(); if (!name) return;
  if (!/^[A-Z0-9]{5}$/.test(c)) { error = "A room code has 5 letters or numbers."; return render(); }
  code = c;
  const meta = (await get(path("meta"))).val();
  const all = (await get(path("players"))).val() || {};
  const fail = m => { code = null; error = m; render(); };
  if (!meta) return fail("No room has that code.");
  if ((await get(path("kicked/" + uid))).exists()) return fail("The host removed you from this room.");
  if (!all[uid]) {
    if (meta.status !== "lobby") return fail("That game has already started. Join when it ends.");
    if (Object.keys(all).length >= 16) return fail("That room is full.");
    if (Object.values(all).some(p => p.name?.toLowerCase() === name.toLowerCase())) return fail("Someone there already uses that name.");
    await set(path("players/" + uid + "/name"), name);
  }
  enter(c);
}
function enter(c) {
  leaveListeners(); code = c; R = {};
  history.replaceState(null, "", "?room=" + c);
  saveRoom(c);
  const listen = (key, p, list = stops) => list.push(onValue(path(p), s => {
    const v = s.val();
    if (key === "meta") {
      if (!v) return goHome("The room was closed.");
      if (v.game !== R.meta?.game) { showWord = false; saveRoom(c); }
    }
    R[key] = v;
    if (key === "kicked" && v?.[uid]) return goHome("The host removed you from this room.");
    if (key === "chat" && fillChat()) return;
    render(); hostWork();
    if (key === "presence" || key === "players" || key === "meta") tick();
  }, x => console.error(p, x)));
  ["meta", "players", "votes", "clues", "chat", "presence", "kicked"].forEach(k => listen(k, k));
  listen("secret", "secrets/" + uid);
  stops.push(onValue(ref(db, ".info/serverTimeOffset"), s => { off = s.val() || 0; }));
  stops.push(onValue(ref(db, ".info/connected"), async s => {
    if (!s.val() || !code) return;
    const pr = path("presence/" + uid);
    try { await onDisconnect(pr).set(serverTimestamp()); await set(pr, true); } catch (x) { console.error(x); }
  }));
  // only the leader listens to the secret game data
  stops.push(onValue(path("meta/host"), s => {
    const mine = s.val() === uid;
    if (mine && !hostStops.length) ["host", "guess", "leave"].forEach(k => listen(k, k, hostStops));
    if (!mine && hostStops.length) { hostStops.forEach(f => f()); hostStops = []; R.host = R.guess = R.leave = null; }
  }));
}
function leaveListeners() { stops.forEach(s => s()); hostStops.forEach(s => s()); stops = []; hostStops = []; }

// Back to the home screen and forget this room on this phone
function goHome(msg = "") {
  const c = code;
  if (c) { try { const pr = ref(db, `rooms/${c}/presence/${uid}`); onDisconnect(pr).cancel(); remove(pr); } catch {} }
  leaveListeners(); code = null; R = {}; clock = null; showWord = false; manage = oldOpen = false;
  forgetRoom();
  history.replaceState(null, "", location.pathname);
  view = "land"; error = msg;
  home();
}
async function leave() {
  const c = code, st = R.meta?.status, wasHost = isHost(), next = successor();
  leaveListeners();
  const rp = p => ref(db, `rooms/${c}/${p}`);
  try {
    if (wasHost) {
      if (next) await update(ref(db, "rooms/" + c), { "meta/host": next, "meta/owner": next });
      else { await remove(ref(db, "rooms/" + c)); return goHome(""); }
    }
    if (st === "play" || st === "guess") await set(rp("leave/" + uid), true);
    else await remove(rp(`players/${uid}/name`));
  } catch (x) { console.error(x); }
  code = c; goHome("");
}
async function closeroom() {
  if (!confirm("Close this room for everyone?")) return;
  const c = code; leaveListeners();
  await remove(ref(db, "rooms/" + c));
  code = c; goHome("You closed the room.");
}
async function kick(id) {
  if (!confirm(`Remove ${nameOf(id)} from the room? They won't be able to rejoin.`)) return;
  await update(ref(db, "rooms/" + code), { [`kicked/${id}`]: true });
  await dropPlayer(id, true);
}
const toLobby = () => {
  const c = { "meta/status": "lobby", "meta/voteKey": null, "meta/guesser": null };
  players().filter(p => p.gone || (p.left && R.presence?.[p.id] !== true)).forEach(p => c[`players/${p.id}`] = null);
  return update(ref(db, "rooms/" + code), c);
};
const toggleOld = () => { oldOpen = !oldOpen; render(); };
const toggleManage = () => { manage = !manage; render(); };
const alerts = () => { prefs.alerts = prefs.alerts === false; savePrefs(); unlockAudio(); render(); };

// Players who were removed while away walk back in
async function checkRejoin() {
  if (rejoining || !("players" in R) || R.meta?.status !== "lobby" || R.players?.[uid]?.name || R.kicked?.[uid]) return;
  rejoining = true;
  try { await set(path("players/" + uid + "/name"), prefs.name || "Player"); } catch (x) { console.error(x); } finally { rejoining = false; }
}
// The leader is always ready. Everyone else taps Ready once and stays ready for the room.
const isReady = p => p.id === R.meta.host || p.ready === true;
const online = p => p.id === uid || R.presence?.[p.id] === true;
const notReady = () => players().filter(p => online(p) && !isReady(p));
async function toggleReady() {
  try { await set(path(`players/${uid}/ready`), !R.players?.[uid]?.ready); }
  catch (x) { console.error(x); error = "Couldn't save Ready. The leader needs to publish the new database rules."; render(); }
}
function successor() {
  return Object.keys(R.players || {}).filter(id => id !== uid && R.presence?.[id] === true && R.players[id].name && !R.players[id].gone).sort()[0] || "";
}
// If the leader is gone for 2 minutes the next player leads. The original leader takes over again on return.
async function claimHost() {
  if (claiming || !R.meta || isHost() || !R.presence || R.presence[uid] !== true) return;
  const h = R.meta.host, pr = R.presence[h];
  let mine = false;
  if (R.meta.owner === uid) mine = true;
  else if (typeof pr === "number" && now() - pr > GRACE) {
    const first = Object.keys(R.players || {}).filter(id => R.presence[id] === true && R.players[id].name && !R.players[id].gone).sort()[0];
    mine = first === uid;
  }
  if (!mine) return;
  claiming = true;
  try { await set(path("meta/host"), uid); } catch (x) { console.error(x); } finally { claiming = false; }
}
async function hostPresence() {
  if (busy || !isHost() || !R.players) return;
  busy = true;
  try {
    const st = R.meta.status;
    for (const id of Object.keys(R.leave || {})) if (R.players[id] && !R.players[id].gone) await dropPlayer(id, true);
    for (const p of players()) {
      const pr = R.presence?.[p.id];
      if (p.id !== uid && typeof pr === "number" && now() - pr > GRACE) await dropPlayer(p.id, false);
      else if (pr === true && p.left && !p.gone && !p.role && !p.alive && (st === "play" || st === "guess"))
        await update(ref(db, "rooms/" + code), { [`players/${p.id}/alive`]: true, [`players/${p.id}/left`]: null });
    }
  } catch (x) { console.error(x); } finally { busy = false; }
}
function tick() { if (code && R.meta) { checkRejoin(); hostPresence(); claimHost(); } }
setInterval(tick, 3000);
async function dropPlayer(id, gone) {
  const st = R.meta.status, p = R.players?.[id];
  if (!p) return;
  const all = ref(db, "rooms/" + code);
  if (st === "lobby") return update(all, { [`players/${id}`]: null, [`presence/${id}`]: null, [`leave/${id}`]: null });
  if (st === "end") return gone ? update(all, { [`players/${id}/gone`]: true }) : undefined;
  if (!R.host?.roles) return;
  if (!p.alive) return gone && !p.gone ? update(all, { [`players/${id}/gone`]: true }) : undefined;
  const alive = players().filter(x => x.alive && x.id !== id).map(x => x.id);
  await update(all, { [`players/${id}/alive`]: false, [`players/${id}/left`]: true, [`players/${id}/gone`]: gone || null, "meta/note": `${p.name} left the game.` });
  if (st === "guess" && R.meta.guesser === id) return afterGuess("");
  const v = verdict(alive);
  if (v) await finish(...v);
}

/* ---------- screens ---------- */
function render() {
  if (!code || !R.meta) return code ? undefined : home();
  const s = R.meta.status;
  if (s === "lobby") return lobby();
  if (!R.players?.[uid]) return show(`${bar("")}<section class="panel"><h2>Game in progress</h2><button class="ghost" data-a="leave">Leave</button></section>`, { leave }, "wait");
  if (s === "end") return endScreen();
  playScreen();
}

function lobby() {
  clock = null;
  const list = players();
  const link = location.origin + location.pathname + "?room=" + code;
  const text = encodeURIComponent(`Play WhoSpy with me. Lobby ${code}: ${link}`);
  const rf = rolesFor(list.length);
  const cats = Object.keys(BANK).concat(prefs.custom.length ? ["My words"] : []);
  const step = (label, k) => { const cap = k === "under" ? rf.cu : rf.cw, v = k === "under" ? rf.under : rf.white;
    return `<div class="row between"><span>${label} <small>(max ${cap})</small></span><span class="row"><button class="ghost small" data-a="less" data-v="${k}" aria-label="Fewer ${label}" ${v <= (k === "under" && !rf.white ? 1 : 0) ? "disabled" : ""}>−</button><b>${v}</b><button class="ghost small" data-a="more" data-v="${k}" aria-label="More ${label}" ${v >= cap ? "disabled" : ""}>+</button></span></div>`; };
  const waiting = notReady(), mine = R.players?.[uid]?.ready === true;
  const enough = list.filter(online).length >= 3;
  const status = !enough ? "Waiting for more players…" : waiting.length ? `Waiting for ${waiting.length} to get ready…` : isHost() ? "Everyone is ready!" : "Waiting for the leader to start";
  if (cats.every(c => prefs.off.includes(c))) { prefs.off = []; savePrefs(); } // never leave a room with no words
  const on = cats.filter(c => !prefs.off.includes(c));
  const picked = on.length === cats.length ? "All" : on.length === 1 ? on[0] : on.length;
  show(`${bar(`<button class="pill" data-a="copy" aria-label="Copy invite link">Room: ${code} ${copyIcon}</button><button class="red small" data-a="leave">Leave</button>`)}<div class="split lobby${isHost() ? "" : " member"}"><div class="stack">
  <section class="panel share"><div id="qr"></div><div><b>Share this room</b><small>Let your friends join!</small><button class="ghost small" data-a="copy">${copyIcon} Copy Link</button><a class="wa" href="https://wa.me/?text=${text}" target="_blank" rel="noopener">Invite on WhatsApp</a></div></section>
  <section class="panel players"><div class="row between head"><b>${I.group} Players (${list.length})</b><small class="status${enough && !waiting.length ? " go" : ""}">● ${status}</small></div><div class="plist">${list.map((p, i) => `<div class="pl" style="--i:${i}">${face(p.name, 42)}<span>${esc(p.name)}${p.id === uid ? " <small>you</small>" : ""}${online(p) ? "" : " <small>offline</small>"}</span>${p.id === R.meta.host ? `<i class="crown">👑</i><i class="hosttag">Host</i>` : ""}<i class="ready${isReady(p) ? " yes" : ""}">${isReady(p) ? "✔ Ready" : "Not ready"}</i>${isHost() ? (p.id !== uid ? `<button class="x" data-a="kick" data-v="${p.id}" aria-label="Remove ${esc(p.name)}">✕</button>` : `<i class="x"></i>`) : ""}</div>`).join("")}</div>
  ${isHost() ? "" : `<button class="${mine ? "ghost" : "green"} wide" data-a="ready">${mine ? "✔ You're ready (tap to undo)" : "I'm ready"}</button>`}</section>
  <button class="ghost small" data-a="alerts" aria-pressed="${prefs.alerts !== false}">🔔 Turn alerts: ${prefs.alerts !== false ? "on" : "off"}</button></div>
  ${isHost() ? `<div class="stack"><section class="panel packs"><div class="row between"><b>Word Packs</b><small>Selected: ${esc(String(picked))}</small></div><div class="grid">${cats.map(c => `<button class="chip" data-a="cat" data-v="${c}" aria-pressed="${!prefs.off.includes(c)}">${c}</button>`).join("")}</div>
  <b>Add your own pair</b><input id="w1" maxlength="30" placeholder="First word" aria-label="First word"><input id="w2" maxlength="30" placeholder="Similar word" aria-label="Similar word"><button class="ghost" data-a="own">Save pair (${prefs.custom.length} saved)</button>${prefs.custom.length ? `<ul class="pairs">${prefs.custom.map((p, i) => { const w = esc(p.replace("|", " / ")); return `<li><span>${w}</span><button class="x" data-a="drop" data-v="${i}" aria-label="Delete ${w}">✕</button></li>`; }).join("")}</ul>` : ""}</section>
  <section class="panel">${step("Undercover", "under")}${step("Mr. White", "white")}<p class="m">${list.length < 3 ? `${list.length} player${list.length === 1 ? "" : "s"} so far (need at least 3)` : `${rf.civ} Civilian${rf.civ === 1 ? "" : "s"} with ${list.length} players`}</p><button class="ghost" data-a="timers" aria-pressed="${prefs.timers !== false}">Timers: ${prefs.timers !== false ? "on" : "off"}</button></section>
  <button class="red wide" data-a="start" ${!enough || waiting.length ? "disabled" : ""}>${I.play} ${!enough ? "Need at least 3 players" : waiting.length ? "Waiting for Ready" : "Start Game"}</button><button class="ghost small" data-a="closeroom">Close room</button></div>` : ""}</div>`, {
    copy: async () => { try { await navigator.clipboard.writeText(link); error = "Link copied."; } catch { error = link; } render(); },
    less: k => { const v = rolesFor(list.length)[k === "under" ? "under" : "white"]; if (v > (k === "under" && !rf.white ? 1 : 0)) { prefs[k] = v - 1; savePrefs(); } render(); },
    more: k => { const r = rolesFor(list.length), cap = k === "under" ? r.cu : r.cw, v = k === "under" ? r.under : r.white; if (v < cap) { prefs[k] = v + 1; savePrefs(); } render(); },
    timers: () => { prefs.timers = prefs.timers === false; savePrefs(); render(); },
    cat: c => {
      if (on.length === 1 && on[0] === c) error = "Keep at least one word pack on.";
      else { prefs.off = prefs.off.includes(c) ? prefs.off.filter(x => x !== c) : prefs.off.concat(c); savePrefs(); }
      render();
    },
    drop: i => {
      prefs.custom.splice(Number(i), 1);
      if (!prefs.custom.length) prefs.off = prefs.off.filter(x => x !== "My words");
      savePrefs(); render();
    },
    own: () => {
      const a = val("w1").replace(/[|,]/g, ""), b = val("w2").replace(/[|,]/g, "");
      if (!a || !b || a.toLowerCase() === b.toLowerCase()) error = "Type two different words.";
      else { prefs.custom.push(a + "|" + b); savePrefs(); document.getElementById("w1").value = document.getElementById("w2").value = ""; }
      render();
    },
    start, leave, kick, alerts, closeroom, ready: toggleReady
  }, "lobby");
  drawQR(link);
}

// The QR library is downloaded the first time a lobby opens
let qrLib = null, qrCache = { link: "", nodes: [] };
async function drawQR(link) {
  qrLib ||= new Promise((ok, fail) => {
    const s = document.createElement("script");
    s.src = "https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js";
    s.onload = ok; s.onerror = () => { qrLib = null; s.remove(); fail(); };
    document.head.append(s);
  });
  try { await qrLib; } catch { return; } // the code and link still work without it
  const box = document.getElementById("qr");
  if (!box || box.childNodes.length) return;
  if (qrCache.link === link) return box.append(...qrCache.nodes);
  new window.QRCode(box, { text: link, width: 320, height: 320, correctLevel: window.QRCode.CorrectLevel.M });
  qrCache = { link, nodes: [...box.childNodes] };
}

function wordCard() {
  const s = R.secret || {};
  const back = s.word ? `<small>Your word</small><b class="word">${esc(s.word)}</b>`
    : `<b class="word">Mr. White</b><small>You have no word. Blend in.</small>`;
  return `<button class="card secret${showWord ? " flipped" : ""}" data-a="word" aria-label="Show or hide my word"><span class="inner">
  <span class="side front">${hat("#fff", 56)}<b>${esc(nameOf(uid))}, tap to see your word</b></span>
  <span class="side back">${back}<small>Keep it secret! (tap to hide)</small></span></span></button>`;
}

// Whose turn it is to give a clue; empty once everyone has
function turnOf() {
  const m = R.meta, clues = R.clues?.[m.voteKey] || {};
  return (m.order || []).find(id => R.players[id]?.alive && !clues[id]) || "";
}
const bellLeft = () => Math.max(0, Math.ceil(((R.meta?.bell?.at || 0) + BELL_WAIT - now()) / 1000));
const bellText = () => bellLeft() ? `🔔 Ring again in ${bellLeft()}s` : "🔔 Ring the bell";
setInterval(() => { const b = document.getElementById("bellbtn"); if (b) { b.textContent = bellText(); b.disabled = bellLeft() > 0; } }, 500);
const mmss = s => String(Math.floor(s / 60)).padStart(2, "0") + ":" + String(s % 60).padStart(2, "0");
// One end time for everyone: the leader writes it in server time and every phone counts down to it
function timeLeft() {
  if (!clock) return 0;
  const d = R.meta.deadline, full = SECONDS[clock.kind];
  return d?.key === clock.key ? Math.min(full, Math.max(0, Math.ceil((d.end - now()) / 1000))) : full;
}
function setClock(key, kind) { clock = R.meta.timers ? { key, kind } : null; }
let sentDeadline = "", acted = { key: "", at: 0 };
setInterval(() => {
  if (!clock || !code || R.meta?.status !== "play") return;
  const el = document.getElementById("timer");
  if (el) el.textContent = mmss(timeLeft());
  if (!isHost()) return;
  const { key, kind } = clock;
  if (R.meta.deadline?.key !== key) {
    if (sentDeadline !== key) {
      sentDeadline = key;
      set(path("meta/deadline"), { key, end: now() + SECONDS[kind] * 1000 }).catch(x => { sentDeadline = ""; console.error(x); });
    }
    return;
  }
  if (timeLeft() || (acted.key === key && Date.now() - acted.at < 5000)) return;
  acted = { key, at: Date.now() };
  const turn = turnOf();
  if (kind === "clue" && turn) set(path(`clues/${R.meta.voteKey}/${turn}`), "(no clue)").catch(console.error);
  else if (kind === "vote") resolveVotes();
}, 500);

function playScreen() {
  const m = R.meta, me = R.players[uid];
  const votes = R.votes?.[m.voteKey] || {}, clues = R.clues?.[m.voteKey] || {};
  const alive = players().filter(p => p.alive);
  const turn = turnOf();
  const queue = (m.order || []).filter(id => R.players[id]?.alive && !clues[id]);
  const nextBanner = m.status === "play" && queue[0] !== uid && queue[1] === uid
    ? `<section class="panel mid next"><h2>You're next!</h2><p>${esc(nameOf(queue[0]))} is giving a clue. Start thinking of yours.</p></section>` : "";
  if (m.status === "play" && queue[0] === uid && alerted !== m.voteKey) { alerted = m.voteKey; if (prefs.alerts !== false) turnAlert(); }
  const bell = m.bell;
  if (bell && bell.n !== bellSeen) {
    bellSeen = bell.n;
    if (bell.to === uid && m.status === "play" && now() - bell.at < 8000 && prefs.alerts !== false) turnAlert();
  }
  if (pickKey !== m.voteKey) { pickKey = m.voteKey; pick = ""; }
  if (m.status === "play") setClock(m.voteKey + (turn || "vote"), turn ? "clue" : "vote");
  else clock = null;

  const said = (m.order || []).filter(id => clues[id]);
  const history = said.length ? `<section class="panel"><b>💬 Submitted Clues</b>${said.map(id => `<div class="pl">${face(nameOf(id), 34)}<span>${esc(nameOf(id))}</span><strong>${esc(clues[id])}</strong></div>`).join("")}</section>` : "";
  const speakers = (m.order || []).filter(id => R.players[id]?.alive);
  const given = speakers.filter(id => clues[id]).length;
  const progress = `<div class="progress"><span>${given} of ${speakers.length} players submitted</span><i><b style="width:${100 * given / Math.max(1, speakers.length)}%"></b></i></div>`;
  let action, side = "";
  if (m.status === "guess") {
    action = m.guesser === uid
      ? `<section class="panel"><h2>You were Mr. White</h2><p>Guess the Civilians' word.</p><input id="guess" maxlength="40" aria-label="Your guess"><button class="red" data-a="guess">Submit guess</button></section>`
      : `<section class="panel"><p>Waiting for ${esc(nameOf(m.guesser))} (Mr. White) to guess the word.</p></section>`;
  } else if (turn) {
    action = turn === uid
      ? `<section class="panel mid">${progress}<h2>💡 Give a clue!</h2><p>Be clever, but don't reveal your word!</p><div class="send"><input id="clue" maxlength="40" placeholder="Enter your clue…" aria-label="Your clue" autocomplete="off"><button class="blue" data-a="send" aria-label="Send clue">➤</button></div></section>`
      : `<section class="panel mid">${face(nameOf(turn), 72)}<h2>${esc(nameOf(turn))} is giving a clue…</h2>${progress}${isHost() ? `<button class="blue small" id="bellbtn" data-a="bell" ${bellLeft() ? "disabled" : ""}>${bellText()}</button>` : ""}</section>`;
    side = history || `<section class="panel desk"><b>💬 Submitted Clues</b><p class="m">Clues will appear here.</p></section>`;
  } else {
    const mine = votes[uid];
    action = history + chatPanel(me.alive);
    side = (me.alive
      ? `<div class="mid"><h2>🗳️ Vote for the Undercover!</h2><p class="m">Choose who you think is the spy</p></div>
        <div class="tiles">${alive.filter(p => p.id !== uid).map((p, i) => `<button class="tile" style="--i:${i}" data-a="choose" data-v="${p.id}" aria-pressed="${(pick || mine) === p.id}">${face(p.name, 84)}<span class="pname">${esc(p.name)}</span><i class="radio"></i><em class="sel">✔ Selected</em></button>`).join("")}</div>
        <button class="red" data-a="submit" ${pick && pick !== mine ? "" : "disabled"}>${mine && (!pick || pick === mine) ? "Vote submitted ✓" : "Submit Vote"}</button>
        <button class="ghost" data-a="skip" aria-pressed="${mine === "skip"}">${mine === "skip" ? "You skipped ✓" : "Skip vote"}</button>`
      : `<p class="mid">You're out. Watch and don't give hints.</p>`)
      + `<p class="m mid">${alive.filter(p => votes[p.id]).length} of ${alive.length} have voted.</p>`;
  }
  const fresh = m.note && m.voteKey + m.note !== lastNote;
  lastNote = m.voteKey + m.note;
  show(`${bar(`<span class="pill">Round ${m.round}</span>${clock ? `<span class="pill">⏱ <span id="timer">${mmss(timeLeft())}</span></span>` : ""}<button class="red small" data-a="leave">Leave</button>`)}
  <div class="duo"><div class="col">${m.note ? `<div class="note${fresh ? " pop" : ""}" role="status">${esc(m.note)}</div>` : ""}${wordCard()}${nextBanner}${action}</div><div class="col">${side}${roundsPanel(m.round - 1, "Clues from earlier rounds")}
  ${isHost() ? hostPanel((m.status === "guess" ? (m.guesser === uid ? "" : `<button class="ghost" data-a="noguess">Skip their guess</button>`) : turn ? (turn === uid ? "" : `<button class="ghost" data-a="skipturn">Skip their turn</button>`) : `<button class="ghost" data-a="close">Count votes now</button>`) + `<button class="ghost" data-a="abort">End this game</button>`) : ""}</div></div>`, {
    word: () => { showWord = !showWord; app.querySelector(".card").classList.toggle("flipped", showWord); },
    send: async () => {
      const text = val("clue"), word = R.secret?.word;
      if (!text) { error = "Type a clue first."; return render(); }
      if (word && text.toLowerCase().includes(word.toLowerCase())) { error = "Your clue can't contain your word."; return render(); }
      await set(path(`clues/${m.voteKey}/${uid}`), text);
    },
    bell: () => { if (bellLeft()) return; return set(path("meta/bell"), { to: turn, n: (m.bell?.n || 0) + 1, at: now() }); },
    skipturn: () => set(path(`clues/${m.voteKey}/${turn}`), "(no clue)"),
    choose: v => { pick = v; render(); },
    submit: () => set(path(`votes/${m.voteKey}/${uid}`), pick),
    skip: () => { pick = ""; return set(path(`votes/${m.voteKey}/${uid}`), "skip"); },
    close: () => resolveVotes(), say,
    guess: async () => { if (val("guess")) { await set(path("guess/" + uid), val("guess")); error = "Guess sent."; render(); } },
    noguess: () => afterGuess(""),
    abort: toLobby, old: toggleOld, kick, manage: toggleManage, closeroom,
    leave: () => confirm("Leave this game?") ? leave() : undefined
  }, "play" + m.game);
  fillChat();
}

/* ---------- chat, open only while voting ---------- */
function chatLines() {
  const all = R.chat?.[R.meta.voteKey] || {};
  return Object.keys(all).sort().map(k => `<p${all[k].by === uid ? ' class="me"' : ""}><b>${esc(R.players?.[all[k].by]?.name || "Player")}</b> ${esc(all[k].text)}</p>`).join("") || `<p class="m">No messages yet.</p>`;
}
function fillChat() {
  const log = document.getElementById("chatlog");
  if (!log) return false;
  log.innerHTML = chatLines();
  log.scrollTop = log.scrollHeight;
  return true;
}
function chatPanel(alive) {
  return `<section class="panel chat"><b>💬 Discuss and vote</b><div id="chatlog" aria-live="polite">${chatLines()}</div>${alive
    ? `<div class="send"><input id="chat" maxlength="100" placeholder="Type a message…" aria-label="Chat message" autocomplete="off" enterkeyhint="send"><button class="blue" data-a="say" aria-label="Send message">➤</button></div>`
    : `<small>You're out, so you can only read.</small>`}</section>`;
}
async function say() {
  const el = document.getElementById("chat"), text = el?.value.trim(), word = R.secret?.word;
  if (!text) return;
  if (word && text.toLowerCase().includes(word.toLowerCase())) { error = "Your message can't contain your word."; return render(); }
  el.value = "";
  try { await set(path(`chat/${R.meta.voteKey}/${Math.round(now())}_${uid}`), { by: uid, text }); }
  catch (x) { console.error(x); const box = document.getElementById("chat"); if (box) box.value = text; error = "Message not sent. The leader may need to publish the new database rules."; render(); }
}
// Enter sends: join details, chat message, clue, or Mr. White's guess (same as tapping the button)
document.addEventListener("keydown", e => {
  if (e.key !== "Enter" || e.isComposing) return;
  if (e.target.id === "chat") return say();
  // no room code typed yet: Enter on the name moves to the code box
  if (e.target.id === "name" && !val("code")) return document.getElementById("code")?.focus();
  const btn = { name: "join", code: "join", clue: "send", guess: "guess" }[e.target.id];
  if (btn) { e.preventDefault(); app.querySelector(`[data-a="${btn}"]`)?.click(); }
});

// Everything only the leader can do, folded into one section
function hostPanel(extra = "", players_ = true) {
  const others = players_ ? players().filter(p => p.id !== uid && !p.gone) : [];
  const list = others.length ? `<b>Players</b>${others.map(p => `<div class="pl">${face(p.name, 34)}<span>${esc(p.name)}${R.presence?.[p.id] === true ? "" : " <small>offline</small>"}</span><button class="ghost small" data-a="kick" data-v="${p.id}">Remove</button></div>`).join("")}` : "";
  return `<button class="ghost small" data-a="manage" aria-expanded="${manage}">⚙ Host controls ${manage ? "▴" : "▾"}</button>` + (manage ? `<section class="panel host">${extra}${list}<button class="ghost danger" data-a="closeroom">Close room</button></section>` : "");
}
// Clues from earlier rounds of this game
function roundsPanel(last, label, bare = false) {
  const m = R.meta, rounds = [];
  for (let r = 1; r <= last; r++) {
    const c = R.clues?.[`g${m.game}r${r}`];
    if (c) rounds.push([r, (m.orders?.[`r${r}`] || Object.keys(c)).filter(id => c[id]).map(id => [id, c[id]])]);
  }
  if (!rounds.length) return "";
  return (bare ? "" : `<button class="ghost small" data-a="old" aria-pressed="${oldOpen}">${oldOpen ? "Hide" : "Show"}: ${label}</button>`) + (oldOpen ? rounds.map(([r, list]) => `<section class="panel"><b>Round ${r}</b>${list.map(([id, t]) => `<div class="pl">${face(nameOf(id), 34)}<span>${esc(nameOf(id))}</span><strong>${esc(t)}</strong></div>`).join("")}</section>`).join("") : "");
}

function endScreen() {
  clock = null;
  const r = R.meta.result || {};
  const list = players().sort((a, b) => (b.score || 0) - (a.score || 0));
  const bad = list.filter(p => p.role && p.role !== "Civilian");
  const reveal = role => {
    const who = bad.filter(p => p.role === role);
    return who.length ? `<div><small>${role === "Mr. White" ? "" : "The "}${role}${who.length > 1 ? "s were" : " was"}</small>${who.map(p => `<div class="who">${I.mask} ${esc(p.name)}</div>`).join("")}</div>` : "";
  };
  const rounds = roundsPanel(R.meta.round, "Clues from all rounds", true);
  show(`${lastScreen === "end" + R.meta.game ? "" : confetti()}${bar("")}<div class="duo"><div class="col">${art("win-top")}
  <h1 class="mid">Game Over!</h1><p class="mid win">${esc(r.title || "")} 🎉</p>
  <section class="panel mid">${reveal("Undercover")}${reveal("Mr. White")}
  <p>Civilians' word: <b>${esc(r.civ || "")}</b><br>Undercover word: <b>${esc(r.und || "")}</b></p></section></div><div class="col">
  <section class="panel"><b>Scores</b>${list.map((p, i) => `<div class="pl" style="--i:${i}">${face(p.name, 34)}<span>${esc(p.name)}</span>${r.gained?.[p.id] ? `<em class="gain">+${r.gained[p.id]}</em>` : ""}<strong>${p.score || 0}</strong></div>`).join("")}
  <small>Only the winners score: Civilian +${points["Civilian"]}, Undercover +${points["Undercover"]}, Mr. White +${points["Mr. White"]}.</small></section>
  ${isHost() ? `<button class="red wide" data-a="again">↻ Play Again</button><button class="ghost" data-a="lobby">Back to lobby</button>` : `<p class="m mid">Waiting for the host.</p>`}
  <div class="pair"><button class="ghost" data-a="old" aria-pressed="${oldOpen}">${I.book} ${oldOpen ? "Hide Clues" : "View Clues"}</button><button class="ghost" data-a="leave">${I.home} Back to Home</button></div>
  ${rounds}${isHost() ? hostPanel("", false) : ""}</div></div>`, {
    again: start,
    lobby: toLobby, old: toggleOld, closeroom, manage: toggleManage,
    leave
  }, "end" + R.meta.game);
}

/* ---------- the host's phone runs the game ---------- */
// Random Undercover picks: never simply the next player, and recent ones are less likely
function pickUnder(ids, count, last, since) {
  const next = last.map(x => ids.indexOf(x)).filter(i => i >= 0).map(i => ids[(i + 1) % ids.length]);
  let left = ids.filter(x => ids.length < 4 || !next.includes(x));
  if (left.length < count) left = ids.slice();
  const weight = x => 0.2 + Math.min(since[x] ?? 3, 6) ** 2;
  const picked = [];
  while (picked.length < count) {
    let r = Math.random() * left.reduce((t, x) => t + weight(x), 0), i = 0;
    while (i < left.length - 1 && (r -= weight(left[i])) >= 0) i++;
    picked.push(left.splice(i, 1)[0]);
  }
  return picked;
}
// Mr. White has no word, so never speaks first
function speakingOrder(ids, roles) {
  const a = shuffle(ids.slice());
  const s = a.findIndex(id => roles[id] !== "Mr. White");
  if (s > 0) [a[0], a[s]] = [a[s], a[0]];
  return a;
}
async function start() {
  const everyone = players();
  const ids = everyone.filter(p => R.presence?.[p.id] === true).map(p => p.id);
  if (ids.length < 3) { error = "You need at least 3 players."; return render(); }
  if (R.meta.status === "lobby" && notReady().length) { error = "Wait until everyone is ready."; return render(); }
  let pool = [];
  for (const c in BANK) if (!prefs.off.includes(c)) pool = pool.concat(BANK[c].split(","));
  if (!prefs.off.includes("My words")) pool = pool.concat(prefs.custom);
  if (!pool.length) { error = "Turn on at least one word pack in the lobby."; return render(); }

  const h = R.host || {};
  let used = h.used || [];
  let fresh = pool.filter(p => !used.includes(p));
  if (!fresh.length) { used = []; fresh = pool; }
  const pair = fresh[Math.floor(Math.random() * fresh.length)];
  const [civ, und] = shuffle(pair.split("|"));

  const { under: count, white } = rolesFor(ids.length);
  const under = pickUnder(ids, count, h.last || [], h.since || {});
  const rest = shuffle(ids.filter(x => !under.includes(x)));
  const roles = {};
  ids.forEach(x => roles[x] = under.includes(x) ? "Undercover" : rest.indexOf(x) < white ? "Mr. White" : "Civilian");
  const since = {};
  ids.forEach(x => since[x] = under.includes(x) ? 0 : (h.since?.[x] ?? 3) + 1);

  const game = (R.meta.game || 0) + 1;
  const order = speakingOrder(ids, roles);
  const changes = {
    "host": { roles, civ, und, used: used.concat(pair), last: under, since },
    "meta/status": "play", "meta/timers": prefs.timers !== false, "meta/game": game, "meta/round": 1, "meta/voteKey": `g${game}r1`,
    "meta/order": order, "meta/orders": { r1: order }, "meta/note": null, "meta/result": null, "meta/guesser": null,
    "guess": null, "clues": null, "votes": null, "chat": null, "leave": null
  };
  everyone.forEach(p => { if (!ids.includes(p.id)) changes[`players/${p.id}`] = null; });
  ids.forEach(x => {
    changes["secrets/" + x] = { word: roles[x] === "Civilian" ? civ : roles[x] === "Undercover" ? und : "" };
    changes[`players/${x}/alive`] = true;
    changes[`players/${x}/role`] = null;
    changes[`players/${x}/left`] = null;
    changes[`players/${x}/gone`] = null;
  });
  showWord = false;
  await update(ref(db, "rooms/" + code), changes);
}

// Runs on every update: the host's phone acts when everyone has voted or Mr. White has guessed
function hostWork() {
  if (!isHost() || !R.host?.roles) return;
  const m = R.meta;
  if (m.status === "play") {
    const votes = R.votes?.[m.voteKey] || {};
    const alive = players().filter(p => p.alive);
    if (alive.length && alive.every(p => votes[p.id])) resolveVotes();
  } else if (m.status === "guess" && R.guess?.[m.guesser]) {
    afterGuess(R.guess[m.guesser]);
  }
}
async function resolveVotes() {
  const m = R.meta;
  if (m.status !== "play" || resolving === m.voteKey) return;
  resolving = m.voteKey;
  try {
    const votes = R.votes?.[m.voteKey] || {};
    const alive = players().filter(p => p.alive);
    const tally = {};
    alive.forEach(p => { const v = votes[p.id]; if (v && v !== p.id && alive.some(a => a.id === v)) tally[v] = (tally[v] || 0) + 1; });
    const top = Math.max(0, ...Object.values(tally));
    const leaders = Object.keys(tally).filter(id => tally[id] === top);
    if (leaders.length !== 1) {
      await nextRound(alive.map(p => p.id), top ? "The vote was tied. Nobody is out." : "The vote was skipped. Nobody is out.");
      return;
    }
    const out = leaders[0], role = R.host.roles[out];
    const note = `${nameOf(out)} was voted out. They were ${role}.`;
    const changes = { [`players/${out}/alive`]: false, [`players/${out}/role`]: role, "meta/note": note };
    if (role === "Mr. White") {
      Object.assign(changes, { "meta/status": "guess", "meta/guesser": out });
      await update(ref(db, "rooms/" + code), changes);
    } else {
      await update(ref(db, "rooms/" + code), changes);
      await checkWin(alive.map(p => p.id).filter(id => id !== out), note);
    }
  } catch (x) { resolving = ""; console.error(x); error = "Couldn't count the votes. Tap Count votes now."; render(); }
}
let guessing = false;
async function afterGuess(guess) {
  if (guessing || R.meta.status !== "guess") return;
  guessing = true;
  try {
    const norm = s => s.toLowerCase().replace(/[^a-z0-9]/g, "");
    const who = R.meta.guesser;
    if (guess && norm(guess) === norm(R.host.civ)) return await finish("Mr. White wins", [who]);
    await checkWin(players().filter(p => p.alive && p.id !== who).map(p => p.id), `${nameOf(who)} was Mr. White and did not guess the word.`);
  } finally { guessing = false; }
}
function verdict(alive) {
  const roles = R.host.roles;
  const civ = alive.filter(id => roles[id] === "Civilian").length;
  if (alive.length === civ) return ["Civilians win", Object.keys(roles).filter(id => roles[id] === "Civilian")];
  if (civ <= 1) return ["The impostors win", alive.filter(id => roles[id] !== "Civilian")];
  return null;
}
async function checkWin(alive, note) {
  const v = verdict(alive);
  if (v) return finish(...v);
  await nextRound(alive, note);
}
async function nextRound(alive, note) {
  const round = R.meta.round + 1, order = speakingOrder(alive, R.host.roles);
  await update(ref(db, "rooms/" + code), {
    "meta/status": "play", "meta/round": round, "meta/voteKey": `g${R.meta.game}r${round}`,
    "meta/order": order, ["meta/orders/r" + round]: order, "meta/note": note, "meta/guesser": null, "chat": null
  });
}
async function finish(title, winners) {
  const { roles, civ, und } = R.host;
  const gained = Object.fromEntries(winners.filter(id => R.players?.[id]).map(id => [id, points[roles[id]]]));
  const changes = { "meta/status": "end", "meta/result": { title, civ, und, gained }, "meta/voteKey": null, "meta/guesser": null };
  Object.keys(roles).forEach(id => {
    if (!R.players?.[id]) return;
    changes[`players/${id}/role`] = roles[id];
    if (winners.includes(id)) changes[`players/${id}/score`] = (R.players[id].score || 0) + points[roles[id]];
  });
  await update(ref(db, "rooms/" + code), changes);
}

/* ---------- start up ---------- */
async function boot() {
  if (firebaseConfig.apiKey === "PASTE_HERE") {
    app.innerHTML = "<h2>Setup needed</h2><p>Paste your Firebase config into config.js, then deploy again.</p>";
    return;
  }
  try {
    const fb = initializeApp(firebaseConfig);
    db = getDatabase(fb);
    uid = (await signInAnonymously(getAuth(fb))).user.uid;
    // Come back into the room after a refresh, a locked phone or a lost connection
    const saved = loadRoom();
    const invited = new URLSearchParams(location.search).get("room");
    if (saved && (!invited || invited.toUpperCase() === saved)) {
      code = saved;
      const [meta, mine, kicked] = await Promise.all([get(path("meta")), get(path("players/" + uid)), get(path("kicked/" + uid))]);
      if (kicked.exists()) { forgetRoom(); error = "The host removed you from this room."; }
      else if (!meta.exists()) { forgetRoom(); error = "That room was closed."; }
      else if (mine.child("name").exists()) return enter(saved);
      else if (meta.val().status === "lobby" && prefs.name) { await set(path("players/" + uid + "/name"), prefs.name); return enter(saved); }
      else forgetRoom();
      code = null;
    } else if (!saved) forgetRoom();
    home();
  } catch (x) {
    console.error(x);
    code = null;
    app.innerHTML = "<h2>Can't connect</h2><p>Check config.js, and that Anonymous sign-in is on in Firebase.</p>";
  }
}
boot();
