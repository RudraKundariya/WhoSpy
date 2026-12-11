import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth, signInAnonymously } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { getDatabase, ref, get, set, update, remove, onValue } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js";
import { firebaseConfig } from "./config.js";
import { BANK } from "./words.js";
import { hat, spy, hourglass, trophy, face } from "./art.js";

const app = document.getElementById("app");
const local = {
  get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} }
};
const prefs = local.get("oww-online", { name: "", under: 1, white: 0, off: [], custom: [] });
const savePrefs = () => local.set("oww-online", prefs);
const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const points = { "Civilian": 2, "Undercover": 10, "Mr. White": 6 };

let db, uid, code = null, stops = [], error = "", showWord = false, resolving = "";
let R = {}; // live copy of the room

const path = p => ref(db, `rooms/${code}/${p}`);
const isHost = () => R.meta?.host === uid;
const players = () => Object.entries(R.players || {}).filter(([, p]) => p.name).map(([id, p]) => ({ id, ...p }));
const nameOf = id => R.players?.[id]?.name || "Someone";

const colors = ["#ff2d46", "#ffc93c", "#2f9bff", "#8b5cf6", "#34d399", "#f472b6"];
const confetti = () => `<div class="confetti" aria-hidden="true">${Array.from({ length: 40 }, (_, i) => `<i style="left:${(i * 37) % 100}%;background:${colors[i % colors.length]};animation-delay:${(i % 10) / 8}s"></i>`).join("")}</div>`;
const brand = `<span class="brand">${hat()}<span>Who<b>Spy</b></span></span>`;
const bar = right => `<nav class="bar">${brand}<span class="row">${right}</span></nav>`;
const SECONDS = { clue: 60, vote: 180 };
let lastScreen = "", lastNote = "", view = "land", pick = "", pickKey = "", clock = null;

// Draw a screen, keeping whatever the user is typing
function show(html, handlers, screen = "home") {
  // animate only when the screen changes, not on every live update
  app.classList.toggle("enter", screen !== lastScreen);
  document.body.dataset.screen = screen.replace(/[0-9]+$/, "");
  lastScreen = screen;
  const typed = [...app.querySelectorAll("input")].map(i => [i.id, i.value]);
  const focus = document.activeElement?.id;
  app.innerHTML = html + `<p class="hot" role="alert">${esc(error)}</p>`;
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
  if (view === "how") return show(`${bar("")}<section class="panel"><h2>How to play</h2><ol>
    <li>Everyone gets a secret word. One player's word is a little different: they are the Undercover.</li>
    <li>Take turns typing a clue about your word. Don't give the word away.</li>
    <li>Vote for the player you suspect, or skip.</li>
    <li>Civilians win by voting out every impostor. Impostors win by lasting until one Civilian is left.</li>
    <li>Mr. White has no word, and can win by guessing yours when voted out.</li></ol>
    <button class="blue" data-a="join">Join a game</button><button class="ghost" data-a="back">Back</button></section>`, { join: go("join"), back: go("land") }, "how");
  if (view === "land") return show(`${bar("")}<div class="split"><div>${spy()}</div><header class="hero">
    <h1>WHO<b>SPY</b></h1><p class="tag">Guess the undercover.<br><u>Unmask the truth!</u></p>
    <button class="red" data-a="play">▶ Play now</button><button class="ghost" data-a="how">How to play</button></header></div>`, { play: go("join"), how: go("how") }, "land");
  show(`${bar(`<button class="ghost small" data-a="back">Home</button>`)}<div class="split"><div class="intro">${spy("?")}<p>Join a lobby and<br>start playing with friends!</p></div>
  <section class="panel"><h2>Join game</h2><input id="name" maxlength="20" placeholder="Enter your name" aria-label="Your name" value="${esc(prefs.name)}">
  <input id="code" maxlength="5" autocapitalize="characters" placeholder="Enter lobby code" aria-label="Lobby code" value="${esc(invited.toUpperCase())}">
  <button class="blue" data-a="join">Join lobby</button><div class="or">or</div><button class="violet" data-a="create">+ Create new lobby</button></section></div>`,
  { join: () => join(val("code").toUpperCase()), create, back: () => { view = "land"; history.replaceState(null, "", location.pathname); render(); } }, "join");
}
function takeName() {
  const n = val("name").slice(0, 20);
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
  await set(path("meta"), { host: uid, status: "lobby", game: 0 });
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
  local.set("oww-room", c);
  const listen = (key, p) => stops.push(onValue(path(p), s => { if (key === "meta" && s.val()?.game !== R.meta?.game) showWord = false; R[key] = s.val(); render(); hostWork(); }, x => console.error(p, x)));
  listen("meta", "meta"); listen("players", "players"); listen("votes", "votes"); listen("clues", "clues"); listen("secret", "secrets/" + uid);
  let hostOn = false;
  stops.push(onValue(path("meta/host"), s => {
    if (s.val() === uid && !hostOn) { hostOn = true; listen("host", "host"); listen("guess", "guess"); }
  }));
}
function leaveListeners() { stops.forEach(s => s()); stops = []; }
async function leave() {
  if (R.meta?.status === "lobby" && !isHost()) await remove(path("players/" + uid + "/name"));
  leaveListeners(); code = null; R = {};
  local.set("oww-room", null);
  history.replaceState(null, "", location.pathname);
  view = "join";
  home();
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
  const max = Math.max(1, Math.floor((list.length - 1) / 2));
  prefs.white = Math.min(prefs.white, max);
  prefs.under = Math.min(prefs.under, max - prefs.white);
  if (prefs.under + prefs.white < 1) prefs.under = 1;
  const cats = Object.keys(BANK).concat(prefs.custom.length ? ["My words"] : []);
  const step = (label, k) => `<div class="row between"><span>${label}</span><span class="row"><button class="ghost small" data-a="less" data-v="${k}" aria-label="Fewer ${label}">−</button><b>${prefs[k]}</b><button class="ghost small" data-a="more" data-v="${k}" aria-label="More ${label}">+</button></span></div>`;
  show(`${bar(`<button class="red small" data-a="leave">Leave</button>`)}<div class="split lobby">
  <section class="panel"><small>Lobby code</small><button class="codebox" data-a="copy" aria-label="Copy invite link"><span class="code">${code}</span><span>Copy link</span></button>
  <a class="btn green" href="https://wa.me/?text=${text}" target="_blank" rel="noopener">Invite on WhatsApp</a><div id="qr"></div>
  <b>Players (${list.length})</b><div class="plist">${list.map((p, i) => `<div class="pl" style="--i:${i}">${face(p.name, 34)}<span>${esc(p.name)}${p.id === uid ? " <small>you</small>" : ""}</span>${p.id === R.meta.host ? `<span title="Host">👑</span>` : ""}</div>`).join("")}</div></section>
  <div class="stack"><div class="waiting">${hourglass}<h2>${list.length < 3 ? "Waiting for more players…" : "Game will start soon…"}</h2></div>
  ${isHost() ? `<button class="red" data-a="start" ${list.length < 3 ? "disabled" : ""}>${list.length < 3 ? "Need at least 3 players" : "▶ Start game"}</button>
  <section class="panel">${step("Undercover", "under")}${step("Mr. White", "white")}<button class="ghost" data-a="timers" aria-pressed="${prefs.timers !== false}">Timers: ${prefs.timers !== false ? "on" : "off"}</button></section>
  <section class="panel"><b>Word packs</b><div class="grid">${cats.map(c => `<button class="chip" data-a="cat" data-v="${c}" aria-pressed="${!prefs.off.includes(c)}">${c}</button>`).join("")}</div>
  <b>Add your own pair</b><input id="w1" maxlength="30" placeholder="First word" aria-label="First word"><input id="w2" maxlength="30" placeholder="Similar word" aria-label="Similar word"><button class="ghost" data-a="own">Save pair (${prefs.custom.length} saved)</button></section>` : ""}</div></div>`, {
    copy: async () => { try { await navigator.clipboard.writeText(link); error = "Link copied."; } catch { error = link; } render(); },
    less: k => { if (prefs[k] > 0 && prefs.under + prefs.white > 1) prefs[k]--; savePrefs(); render(); },
    more: k => {
      const other = k === "under" ? "white" : "under";
      if (prefs.under + prefs.white < max) prefs[k]++;
      else if (prefs[other] > 0) { prefs[other]--; prefs[k]++; }
      savePrefs(); render();
    },
    timers: () => { prefs.timers = prefs.timers === false; savePrefs(); render(); },
    cat: c => { prefs.off = prefs.off.includes(c) ? prefs.off.filter(x => x !== c) : prefs.off.concat(c); savePrefs(); render(); },
    own: () => {
      const a = val("w1").replace(/[|,]/g, ""), b = val("w2").replace(/[|,]/g, "");
      if (!a || !b || a.toLowerCase() === b.toLowerCase()) error = "Type two different words.";
      else { prefs.custom.push(a + "|" + b); savePrefs(); document.getElementById("w1").value = document.getElementById("w2").value = ""; }
      render();
    },
    start, leave
  }, "lobby");
  if (window.QRCode) new window.QRCode(document.getElementById("qr"), { text: link, width: 120, height: 120 });
}

function wordCard() {
  const s = R.secret || {};
  const back = s.word ? `<small>Your word</small><b class="word">${esc(s.word)}</b>`
    : `<b class="word">Mr. White</b><small>You have no word. Blend in.</small>`;
  return `<button class="card secret${showWord ? " flipped" : ""}" data-a="word" aria-label="Show or hide my word"><span class="inner">
  <span class="side front">${hat("#fff", 56)}<b>${esc(nameOf(uid))}, tap to see your word</b></span>
  <span class="side back">${back}<small>Tap to hide</small></span></span></button>`;
}

// Whose turn it is to give a clue; empty once everyone has
function turnOf() {
  const m = R.meta, clues = R.clues?.[m.voteKey] || {};
  return (m.order || []).find(id => R.players[id]?.alive && !clues[id]) || "";
}
const mmss = s => String(Math.floor(s / 60)).padStart(2, "0") + ":" + String(s % 60).padStart(2, "0");
function timeLeft() { return clock ? Math.max(0, Math.ceil((clock.end - Date.now()) / 1000)) : 0; }
// Each phone counts down from when it sees the turn; the host's countdown is the one that acts
function setClock(key, kind) {
  if (!R.meta.timers) clock = null;
  else if (clock?.key !== key) clock = { key, kind, end: Date.now() + SECONDS[kind] * 1000 };
}
setInterval(() => {
  if (!clock || !code || R.meta?.status !== "play") return;
  const el = document.getElementById("timer");
  if (el) el.textContent = mmss(timeLeft());
  if (timeLeft() || !isHost()) return;
  const done = clock; clock = { ...done, end: Date.now() + 5000 };
  const turn = turnOf();
  if (done.kind === "clue" && turn) set(path(`clues/${R.meta.voteKey}/${turn}`), "(no clue)").catch(console.error);
  else if (done.kind === "vote") resolveVotes();
}, 500);

function playScreen() {
  const m = R.meta, me = R.players[uid];
  const votes = R.votes?.[m.voteKey] || {}, clues = R.clues?.[m.voteKey] || {};
  const alive = players().filter(p => p.alive);
  const turn = turnOf();
  if (pickKey !== m.voteKey) { pickKey = m.voteKey; pick = ""; }
  if (m.status === "play") setClock(m.voteKey + (turn || "vote"), turn ? "clue" : "vote");
  else clock = null;

  const said = (m.order || []).filter(id => clues[id]);
  const history = said.length ? `<section class="panel"><b>Clues this round</b>${said.map(id => `<div class="pl">${face(nameOf(id), 34)}<span>${esc(nameOf(id))}</span><strong>${esc(clues[id])}</strong></div>`).join("")}</section>` : "";
  let action;
  if (m.status === "guess") {
    action = m.guesser === uid
      ? `<section class="panel"><h2>You were Mr. White</h2><p>Guess the Civilians' word.</p><input id="guess" maxlength="40" aria-label="Your guess"><button class="red" data-a="guess">Submit guess</button></section>`
      : `<section class="panel"><p>Waiting for ${esc(nameOf(m.guesser))} (Mr. White) to guess the word.</p>${isHost() ? `<button class="ghost" data-a="noguess">Skip their guess</button>` : ""}</section>`;
  } else if (turn) {
    action = turn === uid
      ? `<section class="panel mid"><h2>Give a clue!</h2><p>Everyone is waiting for your clue…</p><div class="send"><input id="clue" maxlength="40" placeholder="Enter your clue…" aria-label="Your clue" autocomplete="off"><button class="blue" data-a="send" aria-label="Send clue">➤</button></div><small>💡 Be clever, but don't reveal your word!</small></section>`
      : `<section class="panel mid">${face(nameOf(turn), 72)}<h2>${esc(nameOf(turn))} is giving a clue…</h2>${isHost() ? `<button class="ghost small" data-a="skipturn">Skip their turn</button>` : ""}</section>`;
    action += history;
  } else {
    const mine = votes[uid];
    action = history + (me.alive
      ? `<div class="mid"><h2>Who is the Undercover?</h2><p class="m">Vote for the person you suspect!</p></div>
        <div class="tiles">${alive.filter(p => p.id !== uid).map((p, i) => `<button class="tile" style="--i:${i}" data-a="choose" data-v="${p.id}" aria-pressed="${(pick || mine) === p.id}">${face(p.name, 64)}<span class="pname">${esc(p.name)}</span><i class="radio"></i></button>`).join("")}</div>
        <button class="red" data-a="submit" ${pick && pick !== mine ? "" : "disabled"}>${mine && (!pick || pick === mine) ? "Vote submitted ✓" : "Submit vote"}</button>
        <button class="ghost" data-a="skip" aria-pressed="${mine === "skip"}">${mine === "skip" ? "You skipped ✓" : "Skip vote"}</button>`
      : `<p class="mid">You're out. Watch and don't give hints.</p>`)
      + `<p class="m mid">${alive.filter(p => votes[p.id]).length} of ${alive.length} have voted.</p>${isHost() ? `<button class="ghost small" data-a="close">Count votes now</button>` : ""}`;
  }
  const fresh = m.note && m.voteKey + m.note !== lastNote;
  lastNote = m.voteKey + m.note;
  show(`${bar(`<span class="pill">Round ${m.round}</span>${clock ? `<span class="pill">⏱ <span id="timer">${mmss(timeLeft())}</span></span>` : ""}`)}
  ${m.note ? `<div class="note${fresh ? " pop" : ""}" role="status">${esc(m.note)}</div>` : ""}${wordCard()}${action}
  ${isHost() ? `<button class="ghost small" data-a="abort">End this game</button>` : ""}`, {
    word: () => { showWord = !showWord; app.querySelector(".card").classList.toggle("flipped", showWord); },
    send: async () => {
      const text = val("clue"), word = R.secret?.word;
      if (!text) { error = "Type a clue first."; return render(); }
      if (word && text.toLowerCase().includes(word.toLowerCase())) { error = "Your clue can't contain your word."; return render(); }
      await set(path(`clues/${m.voteKey}/${uid}`), text);
    },
    skipturn: () => set(path(`clues/${m.voteKey}/${turn}`), "(no clue)"),
    choose: v => { pick = v; render(); },
    submit: () => set(path(`votes/${m.voteKey}/${uid}`), pick),
    skip: () => { pick = ""; return set(path(`votes/${m.voteKey}/${uid}`), "skip"); },
    close: () => resolveVotes(),
    guess: async () => { if (val("guess")) { await set(path("guess/" + uid), val("guess")); error = "Guess sent."; render(); } },
    noguess: () => afterGuess(""),
    abort: () => update(ref(db, "rooms/" + code), { "meta/status": "lobby", "meta/voteKey": null, "meta/guesser": null })
  }, "play" + m.game);
}

function endScreen() {
  clock = null;
  const r = R.meta.result || {};
  const list = players().sort((a, b) => (b.score || 0) - (a.score || 0));
  const bad = list.filter(p => p.role && p.role !== "Civilian");
  show(`${lastScreen === "end" + R.meta.game ? "" : confetti()}${bar("")}<div class="split"><div class="intro">${trophy}</div><div class="stack">
  <h1 class="mid">Game over!</h1><p class="mid">${esc(r.title || "")}</p>
  <section class="panel mid">${bad.map(p => `<div><small>The ${esc(p.role)} was</small><div class="who">${hat("#ff2d46")} ${esc(p.name)}</div></div>`).join("")}
  <p>Civilians' word: <b>${esc(r.civ || "")}</b><br>Undercover word: <b>${esc(r.und || "")}</b></p></section>
  <section class="panel"><b>Scores</b>${list.map((p, i) => `<div class="pl" style="--i:${i}">${face(p.name, 34)}<span>${esc(p.name)}</span><strong>${p.score || 0}</strong></div>`).join("")}</section>
  ${isHost() ? `<button class="blue" data-a="again">↻ Play again</button><button class="ghost" data-a="lobby">Back to lobby</button>` : `<p class="m mid">Waiting for the host.</p>`}
  <button class="ghost" data-a="leave">Back to home</button></div></div>`, {
    again: start,
    lobby: () => set(path("meta/status"), "lobby"),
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
  const ids = players().map(p => p.id);
  if (ids.length < 3) { error = "You need at least 3 players."; return render(); }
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

  const max = Math.floor((ids.length - 1) / 2);
  const white = Math.min(prefs.white, max);
  const count = Math.max(white ? 0 : 1, Math.min(prefs.under, max - white));
  const under = pickUnder(ids, count, h.last || [], h.since || {});
  const rest = shuffle(ids.filter(x => !under.includes(x)));
  const roles = {};
  ids.forEach(x => roles[x] = under.includes(x) ? "Undercover" : rest.indexOf(x) < white ? "Mr. White" : "Civilian");
  const since = {};
  ids.forEach(x => since[x] = under.includes(x) ? 0 : (h.since?.[x] ?? 3) + 1);

  const game = (R.meta.game || 0) + 1;
  const changes = {
    "host": { roles, civ, und, used: used.concat(pair), last: under, since },
    "meta/status": "play", "meta/timers": prefs.timers !== false, "meta/game": game, "meta/round": 1, "meta/voteKey": `g${game}r1`,
    "meta/order": speakingOrder(ids, roles), "meta/note": null, "meta/result": null, "meta/guesser": null,
    "guess": null
  };
  ids.forEach(x => {
    changes["secrets/" + x] = { word: roles[x] === "Civilian" ? civ : roles[x] === "Undercover" ? und : "" };
    changes[`players/${x}/alive`] = true;
    changes[`players/${x}/role`] = null;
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
    alive.forEach(p => { const v = votes[p.id]; if (v && alive.some(a => a.id === v)) tally[v] = (tally[v] || 0) + 1; });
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
async function checkWin(alive, note) {
  const roles = R.host.roles;
  const civ = alive.filter(id => roles[id] === "Civilian").length;
  const bad = alive.length - civ;
  if (!bad) return finish("Civilians win", Object.keys(roles).filter(id => roles[id] === "Civilian"));
  if (civ <= 1) return finish("The impostors win", alive.filter(id => roles[id] !== "Civilian"));
  await nextRound(alive, note);
}
async function nextRound(alive, note) {
  const round = R.meta.round + 1;
  await update(ref(db, "rooms/" + code), {
    "meta/status": "play", "meta/round": round, "meta/voteKey": `g${R.meta.game}r${round}`,
    "meta/order": speakingOrder(alive, R.host.roles), "meta/note": note, "meta/guesser": null
  });
}
async function finish(title, winners) {
  const { roles, civ, und } = R.host;
  const changes = { "meta/status": "end", "meta/result": { title, civ, und }, "meta/voteKey": null, "meta/guesser": null };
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
    // Rejoin after a refresh or a locked phone
    const saved = local.get("oww-room", null);
    const invited = new URLSearchParams(location.search).get("room");
    if (saved && (!invited || invited.toUpperCase() === saved)) {
      code = saved;
      if ((await get(path("players/" + uid + "/name"))).exists()) return enter(saved);
      code = null;
    }
    home();
  } catch (x) {
    console.error(x);
    code = null;
    app.innerHTML = "<h2>Can't connect</h2><p>Check config.js, and that Anonymous sign-in is on in Firebase.</p>";
  }
}
boot();
