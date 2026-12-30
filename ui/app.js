'use strict';
// ---------- small helpers
const $ = (s, r = document) => r.querySelector(s);
/** Builds an element: h('button.go', { onclick }, 'Text', child) */
function h(tag, props, ...kids) {
  const [name, ...cls] = tag.split('.');
  const e = document.createElement(name || 'div');
  if (cls.length) e.className = cls.join(' ');
  if (props && (props.nodeType || typeof props !== 'object' || Array.isArray(props))) { kids.unshift(props); props = null; }
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'style') e.style.cssText = v;
    else if (k in e && !['list', 'form'].includes(k)) e[k] = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...kids.flat(9).filter((k) => k != null && k !== false));
  return e;
}
const api = async (path, body, method) => {
  const r = await fetch('/api/' + path, { method: method || (body === undefined ? 'GET' : 'POST'), headers: { 'x-lyric': '1', ...(body !== undefined && !(body instanceof Blob) ? { 'content-type': 'application/json' } : {}) }, body: body === undefined ? undefined : body instanceof Blob ? body : JSON.stringify(body) });
  const v = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(v.error || 'Something went wrong.');
  return v;
};
let toastT;
const toast = (msg) => { const t = $('#toast'); t.replaceChildren(h('div', String(msg?.message || msg))); clearTimeout(toastT); toastT = setTimeout(() => t.replaceChildren(), 6500); };
const guard = (f) => async (...a) => { try { return await f(...a); } catch (e) { toast(e); } };
const mmss = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const many = (n, one, more) => `${n} ${n === 1 ? one : more || one + 's'}`;
const gb = (n) => n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(n / 1e6))} MB`;
const LANGS = [['auto', 'Detect automatically'], ['en', 'English'], ['nl', 'Dutch'], ['fr', 'French'], ['es', 'Spanish'], ['de', 'German'], ['it', 'Italian'], ['pt', 'Portuguese'], ['ja', 'Japanese'], ['ko', 'Korean']];
const langPick = (v, on) => h('select', { 'aria-label': 'Lyrics language', onchange: (e) => on(e.target.value) }, [...LANGS, ...(LANGS.some((l) => l[0] === v) ? [] : [[v, v]])].map(([k, n]) => h('option', { value: k, selected: k === v }, n)));

// ---------- colour of the program
const SHADES = { well: [0.166, 0.7], bg: [0.201, 1], panel: [0.248, 1.15], raise: [0.303, 1.2], ctl: [0.324, 1.2], word: [0.35, 1.2], ctl2: [0.375, 1.25], sub: [0.395, 1.2], edge: [0.445, 1.2], live: [0.485, 1.35], edge2: [0.536, 1.1], wave: [0.61, 1.2], off: [0.635, 0.6], muted: [0.774, 0.45], muted2: [0.813, 0.4], ink: [0.946, 0.15] };
const TINTS = { Grey: [0, 0, 0.085], Plum: [340, 0.068, 0], Wine: [12, 0.07, 0], Purple: [300, 0.075, 0], Green: [160, 0.042, 0], Coffee: [55, 0.03, 0], Black: [0, 0, 0] };
function hexTint(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  const [l, m, s] = [0.4122 * r + 0.5363 * g + 0.0515 * b, 0.2119 * r + 0.6807 * g + 0.1074 * b, 0.0883 * r + 0.2817 * g + 0.63 * b].map(Math.cbrt);
  const A = 1.978 * l - 2.4286 * m + 0.4506 * s, B = 0.0259 * l + 0.7828 * m - 0.8087 * s;
  return [(Math.atan2(B, A) * 180 / Math.PI + 360) % 360, Math.min(0.08, Math.hypot(A, B)), 0.03];
}
function paint(tint) {
  const [hue, c, up] = TINTS[tint] || (/^#[0-9a-f]{6}$/i.test(tint) ? hexTint(tint) : TINTS.Grey);
  for (const [k, [l, m]] of Object.entries(SHADES)) document.documentElement.style.setProperty('--' + k, `oklch(${(l < 0.5 ? l + (up * (0.5 - l)) / 0.334 : l).toFixed(3)} ${(c * m).toFixed(4)} ${hue.toFixed(1)})`);
}

// ---------- popups
let closeTop = null;
function dialog(title, kids, { onclose, label } = {}) {
  const back = document.activeElement;
  const close = () => { veil.remove(); closeTop = null; back?.focus?.(); };
  const box = h('section.dialog', { role: 'dialog', 'aria-modal': 'true', 'aria-label': label || title, tabIndex: -1 }, title && h('h2', title), kids);
  const veil = h('div.veil', { onpointerdown: (e) => { if (e.target === veil && onclose !== null) { onclose?.(); close(); } } }, box);
  veil.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Escape' && onclose !== null) { onclose?.(); close(); }
    if (e.key === 'Tab') {
      const f = [...box.querySelectorAll('button:not(:disabled),input,select,textarea')], i = f.indexOf(document.activeElement);
      if (f.length && (e.shiftKey ? i <= 0 : i === f.length - 1)) { e.preventDefault(); f[e.shiftKey ? f.length - 1 : 0].focus(); }
    }
  });
  $('#layer').replaceChildren(veil);
  (box.querySelector('input[type=text],textarea') || box).focus();
  closeTop = close;
  return { close, box };
}
const ask = (title, text, yes, go) => { const d = dialog(title, [h('p', text), h('div.row', h('button.go', { onclick: () => { d.close(); go(); } }, yes), h('button', { onclick: () => d.close() }, 'Cancel'))]); };

/** Title and artist fields with the results of the lyrics site under them. */
function finder(title, artist, duration, use) {
  const list = h('div.hits', { 'aria-live': 'polite' });
  let timer, turn = 0;
  const go = async () => {
    const me = ++turn;
    if (!T.value.trim() && !A.value.trim()) return list.replaceChildren(h('p.muted', 'Type a title or an artist.'));
    list.replaceChildren(h('p.muted', 'Looking...'));
    let hits;
    try { hits = await api('search?' + new URLSearchParams({ title: T.value, artist: A.value, duration })); }
    catch (e) { if (me === turn) list.replaceChildren(h('p', e.message), h('div', h('button', { onclick: go }, 'Try again'))); return; }
    if (me !== turn) return;
    list.replaceChildren(...(hits.length ? hits.map((o) => h('button.hit', { onclick: () => use({ text: o.text, duration: o.duration, name: o.title }) }, h('span', { style: 'min-width:0' }, h('b', o.title), h('small', `${o.artist}, ${mmss(o.duration)}. ${o.timed ? 'Has a time for each line' : 'Words only'}`)), h('em', 'Use'))) : [h('p.muted', 'Nothing found. Check the spelling, or try the title alone.')]));
  };
  const later = () => { clearTimeout(timer); timer = setTimeout(go, 600); };
  const enter = (e) => { if (e.key === 'Enter') { clearTimeout(timer); go(); } };
  const T = h('input', { type: 'text', value: title, oninput: later, onkeydown: enter, spellcheck: false }), A = h('input', { type: 'text', value: artist, oninput: later, onkeydown: enter, spellcheck: false });
  go();
  return [h('div.two', h('label.f', 'Title', T), h('label.f', 'Artist', A)), list];
}

// ---------- shared state
let S = null, screen = null, narrow = true;
const refresh = async () => { S = await api('state'); paint(S.settings.tint); return S; };
const setting = (k, v) => { S.settings[k] = v; api('settings', { [k]: v }).catch(toast); };
function show(fn) { $('#toast').replaceChildren(); screen?.leave?.(); $('#layer').replaceChildren(); closeTop = null; screen = null; screen = fn(); }

// ---------- first start
function setupScreen(first = true) {
  let pick = S.settings.model === 'quick' ? 'quick' : 'accurate', timer;
  const body = h('div.col', { style: 'gap:18px' });
  const draw = () => {
    const s = S.setup;
    if (s.running || (s.rows.length && !S.ready)) {
      body.replaceChildren(h('div.busy.col', { style: 'gap:18px;margin:0' }, s.rows.map((r) => h('div', h('div.row', { style: 'justify-content:space-between' }, h('span', r.name), h('span.muted.num', r.done ? 'Done' : r.note || `${gb(r.got)} of ${gb(r.size)}`)), h('div.bar', h('i', { style: `width:${(r.got / r.size) * 100}%` })))),
        s.error && h('p.note', s.error),
        h('div.row', s.running ? h('button', { onclick: guard(async () => { await api('setup', undefined, 'DELETE'); S.setup.rows = []; setTimeout(tick, 500); }) }, 'Stop') : [h('button.go', { onclick: begin }, 'Download'), h('button', { onclick: () => { S.setup.rows = []; draw(); } }, 'Back')])));
      return;
    }
    const opt = (k, name, what) => h('button.choice', { 'aria-pressed': String(pick === k), onclick: () => { pick = k; draw(); } }, h('span', h('b', name), h('small', what)), h('span.num', S.sizes[k] ? gb(S.sizes[k]) : 'Ready'));
    body.replaceChildren(h('div.col', { style: 'gap:10px' }, opt('accurate', 'Accurate', S.nvidia ? 'Best with hard songs. Good choice for your NVIDIA card' : 'Best with hard songs, but slow without an NVIDIA card'), opt('quick', 'Quick', 'Faster, but makes more mistakes')), h('div.row', h('button.go', { onclick: begin }, S.sizes[pick] ? 'Download' : 'Use this one'), !first && h('button', { onclick: () => show(songsScreen) }, 'Back')));
  };
  const begin = guard(async () => { await api('setup', { model: pick }); await tick(); });
  const tick = async () => {
    clearTimeout(timer);
    await refresh().catch(() => {});
    if (!$('#app').contains(body)) return;
    if (!S.setup.running && S.settings.model === pick && S.ready && !S.setup.error) return show(songsScreen);
    draw();
    if (S.setup.running) timer = setTimeout(tick, 500);
  };
  $('#app').replaceChildren(h('main.songs', { style: 'display:flex;align-items:center;justify-content:center' }, h('div.col', { style: 'width:660px;max-width:100%;gap:24px' }, h('h1', first ? 'first, a download' : 'speech model'), h('p', 'The program needs a few models to write down lyrics and time them. You download them once. After that, your songs never leave this PC.'), runtimeNote(), body)));
  draw();
  if (S.setup.running) tick();
  return { leave: () => clearTimeout(timer) };
}

/** Shown when Windows misses the Microsoft part that the speech programs need. */
const runtimeNote = () => S.runtime === false && h('div.note.row', { style: 'margin-bottom:20px' }, h('span.grow', 'Windows is missing "Microsoft Visual C++", which the speech model needs. Install it once, then start this program again.'), h('button.strong', { onclick: guard(() => api('get-runtime', {})) }, 'Get it from Microsoft'));

// ---------- my songs
function songsScreen() {
  let find = '', timer, menu = null, asked = null, drag = 0, song = null;
  const grid = h('div'), busy = h('div'), bars = [];
  const file = h('input', { type: 'file', accept: 'audio/*,video/mp4,video/quicktime,.mp3,.wav,.flac,.m4a,.ogg,.mkv', style: 'display:none', onchange: (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) add(f); } });
  const pickFile = () => { if (S.job.running) return toast("I'm still busy with another song. Wait until it's done."); file.click(); };

  const add = guard(async (f) => {
    if (S.job.running) throw new Error("I'm still busy with another song. Wait until it's done.");
    busy.replaceChildren(h('section.busy', h('b', f.name), h('p.muted', 'Reading the song')));
    try { song = await api('import?' + new URLSearchParams({ name: f.name, lang: S.settings.lang || 'auto' }), f); }
    catch (e) { busy.replaceChildren(); throw e; }
    asked = song.id;
    chooseLyrics(song);
    tick();
  });
  function chooseLyrics(s) {
    const pick = (v) => { asked = s.id; d.close(); api(`songs/${s.id}/pick`, v).catch(toast); };
    const own = h('textarea', { 'aria-label': 'Your lyrics', placeholder: 'One line per line' });
    const ownBox = h('div.col', { hidden: true, style: 'display:none' }, own, h('div', h('button.go', { onclick: () => own.value.trim() ? pick({ text: own.value, name: 'your text' }) : own.focus() }, 'Use this text')));
    const d = dialog('Is your song one of these?', [h('p', 'With the real lyrics, fewer words need fixing. Only the part in your file is used. I keep working in the meantime.'), finder(s.title || s.name || '', s.artist || '', s.duration || 0, pick), ownBox, h('div.row', h('button.strong', { onclick: () => pick({}) }, 'None of these, listen instead'), h('button', { onclick: () => { ownBox.style.display = ''; own.focus(); } }, 'Paste lyrics'))], { onclose: () => { asked = null; } });
  }
  const drawBusy = () => {
    const j = S.job;
    if (!j.running && !j.error) return busy.replaceChildren();
    const names = j.steps.map((s) => s.name).join();
    if (busy.dataset.for !== j.id + j.running + names || !busy.firstChild) {
      busy.dataset.for = j.id + j.running + names; bars.length = 0;
      busy.replaceChildren(h('section.busy', { 'aria-label': 'Working on a song' }, h('div.row', { style: 'justify-content:space-between' }, h('b', j.title), h('div.row', h('button.go', { style: 'display:none', onclick: () => chooseLyrics(song?.id === j.song ? song : { id: j.song, title: j.title }) }, 'Choose the lyrics'), h('button', { onclick: guard(async () => { await api('job', undefined, 'DELETE'); closeTop?.(); setTimeout(tick, 600); }) }, j.running ? 'Cancel' : 'Close'))),
        j.error && h('p.note', { style: 'margin-top:14px' }, j.error),
        h('div.steps', j.steps.map((s) => { const n = h('small.muted.num'), b = h('i'); bars.push([n, b]); return h('div', h('div', s.name), n, h('div.bar', b)); }))));
    }
    j.steps.forEach((s, i) => { bars[i][0].textContent = s.note || (s.state === 'run' ? 'Busy' : ''); bars[i][1].style.width = (s.state === 'done' ? 1 : s.pct) * 100 + '%'; bars[i][1].parentNode.classList.toggle('live', s.state === 'run'); });
    const open = j.running && asked !== j.song && j.steps.length === 5;
    $('.go', busy).style.display = open ? '' : 'none';
  };
  const tick = async () => {
    clearTimeout(timer);
    const was = S.job.running ? S.job : null;
    S.job = await api('job').catch(() => S.job);
    if (screen !== me) return;
    drawBusy();
    if (S.job.running) timer = setTimeout(tick, 400);
    else if (S.job.done && (was || song)) {
      const j = S.job; song = null;
      await api('job', undefined, 'DELETE');
      await refresh();
      show(() => editorScreen(j.song, j.say));
    } else { await refresh(); if (screen === me) { drawBusy(); draw(); } }
  };
  const act = (s) => {
    const name = () => { const i = h('input', { type: 'text', value: s.name, maxLength: 120, onkeydown: (e) => e.key === 'Enter' && go() }), go = guard(async () => { if (!i.value.trim()) return i.focus(); await api('songs/' + s.id, { name: i.value.trim() }); d.close(); await refresh(); draw(); }), d = dialog('Rename this song', [i, h('div.row', h('button.go', { onclick: go }, 'Save'), h('button', { onclick: () => d.close() }, 'Cancel'))]); i.select(); };
    return h('div.menu', { onclick: () => { menu = null; draw(); } }, h('button', { onclick: name }, 'Rename'), h('button', { onclick: guard(async () => { await api(`songs/${s.id}/copy`, {}); await refresh(); draw(); }) }, 'Make a copy'),
      h('button.warn', { onclick: () => ask(`Delete "${s.name}"?`, "This deletes the song, its lyrics and its timing from this program. You can't undo it. Your own music file stays where it is.", 'Delete', guard(async () => { await api('songs/' + s.id, undefined, 'DELETE'); await refresh(); draw(); })) }, 'Delete'));
  };
  const draw = () => {
    const q = find.toLowerCase(), list = S.songs.filter((s) => `${s.name} ${s.artist}`.toLowerCase().includes(q));
    if (!S.songs.length) return grid.replaceChildren(S.job.running ? '' : h('div.empty', h('h2', 'Drop a song here'), h('p.muted', 'MP3, WAV, FLAC, M4A, OGG, or the sound of an MP4 video'), h('button.go', { onclick: pickFile }, 'Add a song')));
    grid.replaceChildren(list.length ? h('div.grid', list.map((s) => h('article.song', h('button.open', { onclick: () => s.ready ? show(() => editorScreen(s.id)) : toast('This song is still being prepared.') }, h('div.thumb.brat', h('span', s.first || 'no words yet')), h('div.cut', { style: 'font-weight:600' }, s.name), h('div.muted.cut', [s.artist, s.bpm && `${Math.round(s.bpm)} BPM`, mmss(s.duration)].filter(Boolean).join(', ')), h('div', { style: s.bad ? 'color:#ffab9b' : 'color:var(--muted)' }, s.bad ? `${many(s.bad, 'word')} to check` : many(s.words, 'word'))),
      h('button.dots', { 'aria-label': `More for ${s.name}`, 'aria-expanded': String(menu === s.id), onclick: (e) => { e.stopPropagation(); menu = menu === s.id ? null : s.id; draw(); } }, '⋯'), menu === s.id && act(s)))) : h('p.muted', 'No song with that name.'));
  };
  const count = S.songs.length;
  const search = h('input', { type: 'text', placeholder: 'Search your songs', 'aria-label': 'Search your songs', style: 'width:270px', oninput: (e) => { find = e.target.value; draw(); } });
  const page = h('main.songs', h('div.top', h('div', h('h1', 'my songs'), h('p.muted', { style: 'margin-top:8px' }, 'Saved on this PC')), h('div.row', count > 0 && search, h('button.go', { onclick: pickFile }, 'Add a song'), h('button', { onclick: settingsDialog }, 'Settings'))), runtimeNote() || '', busy, grid, file);
  const over = h('div.drop', 'Drop your song');
  const on = { dragenter: (e) => { e.preventDefault(); if (!drag++) document.body.append(over); }, dragover: (e) => e.preventDefault(), dragleave: () => { if (--drag <= 0) { drag = 0; over.remove(); } }, drop: (e) => { e.preventDefault(); drag = 0; over.remove(); const f = e.dataTransfer.files[0]; if (f) add(f); }, click: () => { if (menu) { menu = null; draw(); } } };
  for (const [k, f] of Object.entries(on)) window.addEventListener(k, f);
  $('#app').replaceChildren(page);
  const me = { leave: () => { clearTimeout(timer); over.remove(); for (const [k, f] of Object.entries(on)) window.removeEventListener(k, f); } };
  draw(); drawBusy();
  if (S.job.running) timer = setTimeout(tick, 50);
  return me;
}

// ---------- settings
function settingsDialog() {
  const draw = () => {
    const t = S.settings.tint, custom = t.startsWith('#');
    const set = (v) => { setting('tint', v); paint(v); $('.dialog') && draw(); };
    kids.replaceChildren(
      h('h3', 'Colour'), h('div.row', { style: 'gap:12px' }, Object.entries(TINTS).map(([n, [hue, c, up]]) => h('button.sw', { title: n, 'aria-label': n, 'aria-pressed': String(t === n), style: `background:oklch(${0.3 + up} ${c * 1.3} ${hue})`, onclick: () => set(n) })), h('input.sw', { type: 'color', value: custom ? t : '#3d0d32', title: 'Your own colour', 'aria-label': 'Your own colour', 'aria-pressed': String(custom), onchange: (e) => set(e.target.value) })),
      h('h3', 'Speech model'), h('div.row', h('span.grow', S.settings.model === 'quick' ? 'Quick' : 'Accurate'), h('button', { onclick: () => { d.close(); show(() => setupScreen(false)); } }, 'Change')),
      h('h3', 'Language of new songs'), langPick(S.settings.lang || 'auto', (v) => setting('lang', v)),
      h('label.c', h('input', { type: 'checkbox', checked: S.settings.gpu !== false, onchange: (e) => setting('gpu', e.target.checked) }), 'Use the graphics card (faster)'),
      h('p.muted', { style: 'font-size:14px;overflow-wrap:anywhere;user-select:text' }, `Version ${S.version}. Your songs are in ${S.folder}`),
      h('div', h('button.go', { onclick: () => d.close() }, 'Done')));
  };
  const kids = h('div.col');
  const d = dialog('Settings', kids);
  draw();
}

// ---------- editor
function editorScreen(id, say) {
  const A = $('#audio'), me = {};
  let song = null, W = [], ui = { max: 6, lines: 3, snap: false }, sel = 0, undo = [], redo = [], peaks = [], zoom = 120, left = 0, raf = 0, saveT = 0, dirty = false, tapping = null, stopAt = null, panel = null, jobT = 0, busyJob = null, nowI = -1, follow = true, triedWav = false, shift = false;
  const root = h('div.editor');
  $('#app').replaceChildren(root);

  // -- saving and undo
  const flush = () => { clearTimeout(saveT); if (!dirty || !song) return Promise.resolve(); dirty = false; return api('songs/' + id, { words: W, ui, bpm: song.bpm, offset: song.offset, name: song.name, lang: song.lang }).catch((e) => { dirty = true; toast(`I couldn't save this. ${e.message}`); }); };
  const changed = () => { dirty = true; clearTimeout(saveT); saveT = setTimeout(flush, 250); };
  const snap = () => JSON.stringify({ W, bpm: song.bpm, offset: song.offset, ui });
  /** Runs a change and makes it one undo step. `tag` joins repeated small changes. */
  let lastTag = '', lastAt = 0;
  const edit = (f, tag = '') => {
    const before = snap();
    f();
    if (before === snap()) return;
    if (!(tag && tag === lastTag && Date.now() - lastAt < 1500)) { undo.push(before); if (undo.length > 200) undo.shift(); }
    lastTag = tag; lastAt = Date.now(); redo = [];
    changed(); draw();
  };
  const travel = (from, to) => { if (!from.length || tapping) return; to.push(snap()); const v = JSON.parse(from.pop()); W = v.W; song.bpm = v.bpm; song.offset = v.offset; ui = v.ui; sel = clamp(sel, 0, W.length - 1); lastTag = ''; changed(); draw(); };

  // -- words
  const beatLen = () => 60 / (song.bpm || 120) / 4;
  /** Start of a word as it is shown: on the nearest quarter beat when that is close. */
  const at = (w) => { if (!ui.snap) return w.s; const b = beatLen(), g = Math.round((w.s - song.offset) / b) * b + song.offset; return Math.abs(g - w.s) < 0.075 ? Math.max(0, g) : w.s; };
  const screens = () => {
    const out = [];
    W.forEach((w, i) => { const c = out[out.length - 1]; if (!c || w.nl || c.length >= ui.max || w.s - W[i - 1].e > 2.5) out.push([i]); else c.push(i); });
    return out;
  };
  const wordAt = (t) => { let a = 0, b = W.length; while (a < b) { const m = (a + b) >> 1; if (at(W[m]) <= t + 0.001) a = m + 1; else b = m; } return a - 1; };
  const badCount = () => W.filter((w) => w.bad).length;
  const fixTimes = (i) => { const w = W[i]; w.s = clamp(w.s, i ? W[i - 1].s + 0.02 : 0, i + 1 < W.length ? W[i + 1].s - 0.02 : song.duration - 0.05); w.e = clamp(w.e, w.s + 0.02, i + 1 < W.length ? W[i + 1].s : song.duration); if (i && W[i - 1].e > w.s) W[i - 1].e = w.s; };
  const select = (i, seek = true) => { if (!W.length) return; sel = clamp(i, 0, W.length - 1); if (seek) { A.currentTime = at(W[sel]) + 0.005; stopAt = null; } reveal(W[sel].s, seek); draw(); };
  const move = (i, ds) => { if (shift && ds) { const lo = i ? W[i - 1].s + 0.02 - W[i].s : -W[i].s; const d = Math.max(ds, lo); for (let k = i; k < W.length; k++) { W[k].s = Math.min(W[k].s + d, song.duration - 0.05); W[k].e = Math.min(W[k].e + d, song.duration); } if (i && W[i - 1].e > W[i].s) W[i - 1].e = W[i].s; } else { const len = W[i].e - W[i].s; W[i].s += ds; fixTimes(i); W[i].e = W[i].s + len; fixTimes(i); } };
  const nextBad = (from) => { for (let k = 0; k < W.length; k++) { const i = (from + k) % W.length; if (W[i].bad) return i; } return -1; };
  const playWord = (i) => { const w = W[i]; A.currentTime = Math.max(0, w.s - 0.5); stopAt = Math.min(song.duration, w.e + 0.4); A.play().catch(() => {}); };
  const checkNext = (from) => { const i = nextBad(from); if (i < 0) return toast('Every word is checked.'); select(i); playWord(i); };
  const correct = () => { const i = sel; edit(() => { W[i].bad = false; }); if (badCount()) checkNext(i + 1); else toast('Every word is checked.'); };

  // -- sound
  const play = () => { stopAt = null; if (A.paused) { if (A.currentTime >= song.duration - 0.05) A.currentTime = 0; A.play().catch(() => toast("I can't play this file.")); } else A.pause(); };
  A.onplay = A.onpause = () => { const b = $('.play', root); if (b) b.textContent = A.paused ? 'Play' : 'Pause'; };
  A.onerror = () => { if (!triedWav && A.getAttribute('src')) { triedWav = true; A.src = `/api/songs/${id}/wav`; } };

  // -- other lyrics
  const closePanel = () => { panel = null; draw(); };
  const watch = async () => {
    clearTimeout(jobT);
    const j = await api('job').catch(() => null);
    if (screen !== me) return;
    if (j?.running) { busyJob = j; drawBusy(); jobT = setTimeout(watch, 400); return; }
    busyJob = null;
    if (j?.error) toast(j.error);
    else if (j?.done) {
      const n = await api(`songs/${id}/new-words`).catch(() => null);
      if (n) { edit(() => { W = n.words; song.from = n.from; }); sel = 0; const b = badCount(); toast(j.say || `${many(W.length, 'word')} timed, ${b} to check. Undo brings your old words back.`); }
      else if (j.say) toast(j.say);
    }
    await api('job', undefined, 'DELETE').catch(() => {});
    draw();
  };
  const redoWith = guard(async (v) => { await flush(); await api(`songs/${id}/redo`, v); panel = null; A.pause(); busyJob = { steps: [{ name: 'Starting', note: '', state: 'run' }] }; draw(); watch(); });

  // -- tapping
  const startTap = () => { tapping = { i: sel, before: snap(), from: sel }; A.playbackRate = rate; stopAt = null; A.currentTime = Math.max(0, W[sel].s - 2.5); A.play().catch(() => {}); draw(); $('.hit2', root)?.focus(); };
  const tap = () => {
    if (!tapping || tapping.i >= W.length) return;
    // Hands are a little late, so 40 ms comes off.
    const t = Math.max(tapping.i ? W[tapping.i - 1].s + 0.03 : 0, A.currentTime - 0.04 * A.playbackRate), i = tapping.i, w = W[i], d = t - w.s;
    for (let k = i; k < W.length; k++) { W[k].s += d; W[k].e += d; }
    w.s = t; w.bad = false;
    if (i > tapping.from) W[i - 1].e = Math.min(t, W[i - 1].s + 1.6);
    tapping.i++;
    if (tapping.i >= W.length) return endTap();
    drawTap();
  };
  const endTap = () => {
    if (!tapping) return;
    const b = tapping.before, end = tapping.i; tapping = null; A.pause();
    // Words after the last tap go back to where they were.
    const old = JSON.parse(b).W;
    for (let k = end; k < W.length; k++) { W[k].s = old[k].s; W[k].e = old[k].e; }
    if (end < W.length && end > 0 && W[end].s <= W[end - 1].s) { const d = W[end - 1].s + 0.1 - W[end].s; for (let k = end; k < W.length; k++) { W[k].s = Math.min(W[k].s + d, song.duration - 0.05); W[k].e = Math.min(W[k].e + d, song.duration); } }
    for (const w of W) { w.s = clamp(w.s, 0, song.duration); w.e = clamp(w.e, w.s + 0.02, song.duration); }
    if (b !== snap()) { undo.push(b); redo = []; lastTag = ''; changed(); }
    sel = clamp(end - 1, 0, W.length - 1); draw();
  };
  const cancelTap = () => { if (!tapping) return; W = JSON.parse(tapping.before).W; tapping = null; A.pause(); draw(); };

  // -- drawing: parts that stay
  let rate = 1;
  const el = {};
  const build = () => {
    el.undo = h('button', { onclick: () => travel(undo, redo) }, 'Undo'); el.redo = h('button', { onclick: () => travel(redo, undo) }, 'Redo');
    el.bpm = h('input.bpm', { type: 'number', min: 20, max: 400, step: 0.01, 'aria-label': 'BPM', onchange: (e) => setBpm(+e.target.value) });
    el.side = h('section.side', { 'aria-label': 'Lyrics and timing' });
    el.stage = h('div.stage.brat', { 'aria-label': 'Preview' });
    el.clock = h('span.num', { style: 'min-width:104px' });
    el.seek = h('input.grow', { type: 'range', min: 0, max: song.duration, step: 0.01, value: 0, 'aria-label': 'Position in the song', oninput: (e) => { stopAt = null; A.currentTime = +e.target.value; follow = true; } });
    el.canvas = h('canvas', { 'aria-label': 'Timeline. Drag a word to move it, or drag its edge to change its length.' });
    root.replaceChildren(
      h('header.head', h('button.plain', { style: 'padding:0 6px', onclick: async () => { await flush(); await refresh(); show(songsScreen); } }, '‹ My songs'), h('h1.cut', { title: song.name }, song.name), h('span', { style: 'width:6px' }), el.bpm, h('span.muted', 'BPM'), h('button', { style: 'padding:0 11px', 'aria-label': 'Halve the BPM', onclick: () => setBpm(song.bpm / 2) }, '÷2'), h('button', { style: 'padding:0 11px', 'aria-label': 'Double the BPM', onclick: () => setBpm(song.bpm * 2) }, '×2'), h('span.grow'), el.undo, el.redo, h('button', { onclick: settingsDialog }, 'Settings')),
      h('main.mid', el.side, h('section.view', el.stage, h('div.row', { style: 'gap:16px;justify-content:center' }, stepper('Words on screen', () => ui.max, (d) => edit(() => { ui.max = clamp(ui.max + d, 1, 16); })), stepper('Lines', () => ui.lines, (d) => edit(() => { ui.lines = clamp(ui.lines + d, 1, 6); }))))),
      h('div.bar2', h('button.play', { onclick: play }, 'Play'), el.clock, el.seek, h('select', { 'aria-label': 'Speed', onchange: (e) => { rate = +e.target.value; A.playbackRate = rate; } }, [[1, 'Normal speed'], [0.75, 'Slower'], [0.5, 'Half speed']].map(([v, n]) => h('option', { value: v }, n))), h('input', { type: 'range', min: 0, max: 1, step: 0.01, value: A.volume, 'aria-label': 'Volume', style: 'width:90px', oninput: (e) => { A.volume = +e.target.value; }, onchange: (e) => setting('volume', +e.target.value) }), h('label.c.hide', { title: 'Shows each word on the nearest quarter of a beat, when that is very close' }, el.snap = h('input', { type: 'checkbox', onchange: (e) => edit(() => { ui.snap = e.target.checked; }) }), 'Snap to the beat'), h('span.muted.hide', 'Zoom'), h('button', { 'aria-label': 'Zoom out', style: 'width:44px;padding:0', onclick: () => setZoom(zoom / 1.4) }, '−'), h('button', { 'aria-label': 'Zoom in', style: 'width:44px;padding:0', onclick: () => setZoom(zoom * 1.4) }, '+')),
      h('div.time', el.canvas));
    wireCanvas();
  };
  const steppers = [];
  const stepper = (name, get, go) => { const o = h('output', { style: 'min-width:26px' }); steppers.push(() => { o.textContent = get(); }); return h('div.step', h('span.muted', name), h('button', { style: 'height:36px;width:36px', 'aria-label': `Less: ${name}`, onclick: () => go(-1) }, '−'), o, h('button', { style: 'height:36px;width:36px', 'aria-label': `More: ${name}`, onclick: () => go(1) }, '+')); };
  const setBpm = guard(async (b) => { b = Math.round(b * 100) / 100; if (!(b >= 20 && b <= 400)) { draw(); throw new Error('The BPM must be between 20 and 400.'); } const v = await api(`songs/${id}/beat?bpm=${b}`); edit(() => { song.bpm = v.bpm; song.offset = v.offset; }); });

  const drawBusy = () => {
    const j = busyJob, n = $('.jobline', root);
    if (!j || !n) return;
    const s = j.steps.find((x) => x.state === 'run') || j.steps[0];
    n.textContent = `${s.name}. ${s.note}`;
  };
  const draw = () => {
    el.undo.disabled = !undo.length || !!tapping; el.redo.disabled = !redo.length || !!tapping;
    el.bpm.value = +song.bpm.toFixed(2); el.snap.checked = ui.snap;
    steppers.forEach((f) => f());
    stageKey = ''; nowI = -2;
    if (tapping) return drawTap(true);
    const scroll = $('.list', root)?.scrollTop || 0;
    el.side.replaceChildren(lyricsCard(), h('div.scroll', wordCard()));
    const l = $('.list', root);
    if (l) { l.scrollTop = scroll; const b = $('.w.sel', l); if (b && sel !== lastSel) b.scrollIntoView({ block: 'nearest' }); }
    lastSel = sel;
    drawBusy();
  };
  let lastSel = -1;
  const lyricsCard = () => {
    const bad = badCount(), open = (k) => () => { panel = panel === k ? null : k; draw(); };
    const card = h('section.card', { 'aria-label': 'Lyrics' });
    if (busyJob) { card.append(h('h2', 'Lyrics'), h('p.jobline'), h('div.bar.live', h('i', { style: 'width:100%' })), h('div', h('button', { onclick: guard(async () => { await api('job', undefined, 'DELETE'); setTimeout(watch, 400); }) }, 'Cancel'))); return card; }
    card.append(h('div.row', { style: 'justify-content:space-between' }, h('h2', 'Lyrics'), bad > 0 && !panel && h('button.warn', { style: 'height:36px', onclick: () => checkNext(sel) }, `Check ${many(bad, 'word')}`)),
      h('div.row', h('button.strong', { onclick: startTap, disabled: !W.length }, 'Tap the timing'), h('button.strong', { 'aria-expanded': String(panel === 'paste'), onclick: open('paste') }, 'Paste lyrics'), h('button.strong', { 'aria-expanded': String(panel === 'web'), onclick: open('web') }, 'Search online'), h('button.strong', { 'aria-expanded': String(panel === 'listen'), onclick: open('listen') }, 'Listen again')));
    if (panel === 'web') { webBox ||= finder(song.title || song.name, song.artist || '', song.duration, redoWith); card.append(...webBox, h('div', h('button', { onclick: closePanel }, 'Close'))); return card; }
    webBox = null;
    if (panel === 'paste') {
      const t = h('textarea', { 'aria-label': 'Lyrics', placeholder: 'One line per line. I find the timing.' });
      card.append(t, h('div.row', h('button.go', { onclick: () => t.value.trim() ? redoWith({ text: t.value, name: 'your text' }) : t.focus() }, 'Use this text'), h('button', { onclick: () => { t.value = W.map((w, i) => (i ? (w.nl ? '\n' : ' ') : '') + w.t).join(''); } }, 'Start from my words'), h('button', { onclick: closePanel }, 'Close')));
      setTimeout(() => t.focus()); return card;
    }
    if (panel === 'listen') { let l = song.lang || 'auto'; card.append(h('p', 'I write down the words again. Your fixes are replaced, but Undo brings them back.'), langPick(l, (v) => { l = v; }), h('div.row', h('button.go', { onclick: () => { song.lang = l; redoWith({ listen: l }); } }, 'Listen again'), h('button', { onclick: closePanel }, 'Close'))); return card; }
    const list = h('div.list');
    let row;
    W.forEach((w, i) => {
      if (!row || w.nl) list.append(h('div.line', h('time.num', mmss(w.s)), row = h('div')));
      row.append(h('button.w' + (w.bad ? '.bad' : '') + (i === sel ? '.sel' : ''), { onclick: () => select(i), title: w.bad ? "I'm not sure I heard this right" : null, 'data-i': i }, w.t));
    });
    if (!W.length) list.append(h('p.muted', { style: 'padding:10px' }, 'No words yet. Paste the lyrics or search for them online.'));
    card.append(list);
    return card;
  };
  let webBox = null;
  const wordCard = () => {
    const w = W[sel];
    if (!w) return h('section.card', h('h2', 'Selected word'), h('p.muted', 'Pick a word to change it.'));
    const i = sel;
    const input = h('input', { type: 'text', value: w.t, 'aria-label': 'The word', spellcheck: false, onchange: (e) => rename(e.target.value), onkeydown: (e) => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); const was = W[sel].bad; rename(input.value); if (was) correct(); } if (e.key === 'Escape') { input.value = w.t; input.blur(); } } });
    const rename = (v) => { const parts = v.trim().split(/\s+/).filter(Boolean); if (!parts.length || v === w.t || W[i] !== w) return; edit(() => { const len = (w.e - w.s) / parts.length; W.splice(i, 1, ...parts.map((t, k) => ({ t, s: w.s + len * k, e: w.s + len * (k + 1), bad: false, nl: k === 0 && w.nl }))); }); };
    const time = (name, get, go) => h('div.step', h('span.grow', name), h('button', { 'aria-label': `${name}: earlier`, onclick: () => go(-0.02) }, '−'), h('output', `${get().toFixed(2)}s`), h('button', { 'aria-label': `${name}: later`, onclick: () => go(0.02) }, '+'));
    const split = () => edit(() => { const c = [...w.t], k = Math.ceil(c.length / 2), mid = (w.s + w.e) / 2; W.splice(i, 1, { ...w, t: c.slice(0, k).join(''), e: mid }, { ...w, t: c.slice(k).join(''), s: mid, nl: false }); });
    return h('section.card', { 'aria-label': 'Selected word' }, h('h2', 'Selected word'), input,
      w.bad && h('div.row.note', h('span.grow', { style: 'color:#ffab9b' }, "I'm not sure I heard this right."), h('button.go', { onclick: correct }, 'Correct')),
      h('div.row', h('button.strong', { onclick: () => playWord(i) }, 'Play this word'), h('button', { onclick: () => select(i - 1), disabled: !i, 'aria-label': 'Previous word' }, '‹'), h('button', { onclick: () => select(i + 1), disabled: i === W.length - 1, 'aria-label': 'Next word' }, '›')),
      time('Starts at', () => w.s, (d) => edit(() => move(i, d), 'move' + i)), time('Ends at', () => w.e, (d) => edit(() => { w.e += d; fixTimes(i); }, 'end' + i)),
      h('label.c', h('input', { type: 'checkbox', checked: shift, onchange: (e) => { shift = e.target.checked; } }), 'Move the words after it too'),
      h('label.c', h('input', { type: 'checkbox', checked: !!w.nl, disabled: !i, onchange: (e) => edit(() => { w.nl = e.target.checked; }) }), 'Starts a new line'),
      h('div.row', h('button', { onclick: () => { edit(() => { const end = i + 1 < W.length ? W[i + 1].s : song.duration; if (end - w.e < 0.15) w.e = w.s + Math.max(0.02, (w.e - w.s) / 2); W.splice(i + 1, 0, { t: 'word', s: w.e, e: Math.min(end, w.e + 0.4), bad: false, nl: false }); sel = i + 1; }); const n = $('.scroll input[type=text]', root); n.focus(); n.select(); } }, 'Add after'),
        h('button', { onclick: split, disabled: [...w.t].length < 2 }, 'Split'),
        h('button', { onclick: () => edit(() => { const n = W[i + 1]; W.splice(i, 2, { ...w, t: `${w.t} ${n.t}`, e: n.e, bad: w.bad || n.bad }); }), disabled: i === W.length - 1 }, 'Join next'),
        h('button.warn', { onclick: () => edit(() => { W.splice(i, 1); if (w.nl && W[i]) W[i].nl = true; sel = clamp(i, 0, W.length - 1); }) }, 'Delete')));
  };
  const drawTap = (full) => {
    const t = tapping, c = [];
    let a = t.i; while (a > 0 && !W[a].nl && t.i - a < 9) a--;
    for (let k = a; k < W.length && (k === a || !W[k].nl || k <= t.i) && k < a + 14; k++) c.push(k < t.i ? h('span', W[k].t + ' ') : k === t.i ? h('b', W[k].t + ' ') : h('s', W[k].t + ' '));
    if (full || !$('.tap', root)) el.side.replaceChildren(h('section.tap', { 'aria-label': 'Tap the timing' }, h('p', 'Tap the button or the space bar each time you hear the bright word start.'), h('div.big'), h('button.go.hit2', { onpointerdown: (e) => { e.preventDefault(); tap(); }, onkeydown: (e) => { if (e.key === ' ' || e.key === 'Enter') e.preventDefault(); } }, 'Tap'), h('div.row', h('button.strong', { onclick: endTap }, 'Done'), h('button', { onclick: () => { cancelTap(); } }, 'Cancel')), h('p.muted', 'Too fast? Pick "Slower" below.')));
    $('.big', el.side).replaceChildren(...c);
  };

  // -- timeline
  let G = null, grab = null;
  const view = () => { const r = el.canvas.getBoundingClientRect(); return { w: r.width, h: r.height, x: r.left, y: r.top }; };
  const setZoom = (z) => { const v = view(), mid = A.currentTime, off = (mid - left) * zoom; zoom = clamp(z, 20, 600); left = clampLeft(mid - (off > 0 && off < v.w ? off : v.w / 2) / zoom, v.w); };
  const clampLeft = (l, w) => clamp(l, 0, Math.max(0, song.duration - w / zoom));
  const reveal = (t, force) => { const w = view().w; if (force || t < left || t > left + w / zoom) if (t < left + 40 / zoom || t > left + (w - 60) / zoom) left = clampLeft(t - (w * 0.35) / zoom, w); };
  const WY = 34, WH = 58;
  const spot = (px, py) => { if (py < WY || py > WY + WH) return null; const t = left + px / zoom; for (let i = Math.max(0, wordAt(t) - 1); i < W.length && W[i].s - 0.05 < t; i++) { const a = (W[i].s - left) * zoom, b = (W[i].e - left) * zoom; if (px >= a - 2 && px <= b + 2) { const e = Math.min(9, (b - a) / 3); return { i, part: px < a + e ? 'start' : px > b - e ? 'end' : 'all' }; } } return null; };
  const wireCanvas = () => {
    const c = el.canvas;
    c.onpointerdown = (e) => {
      const v = view(), px = e.clientX - v.x, py = e.clientY - v.y, s = spot(px, py);
      if (tapping) return;
      c.setPointerCapture(e.pointerId);
      grab = s && !busyJob ? { ...s, x: px, before: snap(), s: W[s.i].s, e: W[s.i].e, moved: false, last: 0 } : { seek: true };
      if (s) { sel = s.i; draw(); } else if (!s) { stopAt = null; A.currentTime = clamp(left + px / zoom, 0, song.duration); }
    };
    c.onpointermove = (e) => {
      const v = view(), px = e.clientX - v.x, py = e.clientY - v.y;
      if (!grab) { const s = spot(px, py); c.style.cursor = !s ? 'pointer' : s.part === 'all' ? 'grab' : 'ew-resize'; return; }
      if (grab.seek) { A.currentTime = clamp(left + px / zoom, 0, song.duration); return; }
      const d = (px - grab.x) / zoom, w = W[grab.i];
      if (!grab.moved && Math.abs(px - grab.x) < 3) return;
      grab.moved = true;
      W = JSON.parse(grab.before).W;
      if (grab.part === 'all') move(grab.i, d);
      else if (grab.part === 'start') { W[grab.i].s = Math.min(grab.s + d, grab.e - 0.03); fixTimes(grab.i); }
      else { W[grab.i].e = grab.e + d; fixTimes(grab.i); }
      stageKey = '';
    };
    c.onpointerup = c.onpointercancel = () => {
      const g = grab; grab = null;
      if (!g || g.seek) return;
      if (g.moved) { undo.push(g.before); redo = []; lastTag = ''; changed(); draw(); } else select(g.i);
    };
    c.onwheel = (e) => { e.preventDefault(); if (e.ctrlKey) setZoom(zoom * (e.deltaY < 0 ? 1.15 : 1 / 1.15)); else { left = clampLeft(left + (e.deltaX || e.deltaY) / zoom, view().w); follow = false; } };
  };
  const css = (k) => getComputedStyle(document.documentElement).getPropertyValue(k);
  let colours = null, tint = '';
  const drawTime = (t) => {
    const c = el.canvas, v = view(), dpr = devicePixelRatio || 1;
    if (c.width !== Math.round(v.w * dpr) || c.height !== Math.round(v.h * dpr)) { c.width = Math.round(v.w * dpr); c.height = Math.round(v.h * dpr); }
    if (tint !== S.settings.tint) { tint = S.settings.tint; colours = Object.fromEntries(['well', 'word', 'wave', 'edge', 'ink', 'bg', 'live', 'muted', 'raise'].map((k) => [k, css('--' + k)])); }
    const K = colours;
    G ||= c.getContext('2d');
    G.setTransform(dpr, 0, 0, dpr, 0, 0);
    G.fillStyle = K.well; G.fillRect(0, 0, v.w, v.h);
    const end = left + v.w / zoom;
    // beats
    const b = 60 / song.bpm; let n = Math.ceil((left - song.offset) / b);
    if (b * zoom > 7) for (; n * b + song.offset < end; n++) { const x = (n * b + song.offset - left) * zoom; G.fillStyle = K.edge; G.globalAlpha = ((n % 4) + 4) % 4 === 0 ? 0.9 : 0.4; G.fillRect(x, 22, 1, v.h - 22); }
    G.globalAlpha = 1;
    // seconds
    G.fillStyle = K.muted; G.font = '12px Archivo, sans-serif'; G.textBaseline = 'middle';
    const gap = [1, 2, 5, 10, 30, 60].find((g) => g * zoom > 60) || 120;
    for (let s = Math.ceil(left / gap) * gap; s < end; s += gap) G.fillText(mmss(s), (s - left) * zoom + 4, 12);
    // waveform
    const y0 = WY + WH + (v.h - WY - WH) / 2, amp = (v.h - WY - WH) / 2 - 8;
    G.fillStyle = K.wave; G.beginPath();
    for (let x = 0; x < v.w; x += 2) { const a = Math.floor((left + x / zoom) * 100), z = Math.max(a + 1, Math.ceil((left + (x + 2) / zoom) * 100)); let m = 0; for (let k = a; k < z && k < peaks.length; k++) m = Math.max(m, peaks[k]); const q = Math.max(1, (m / 255) * amp); G.rect(x, y0 - q, 1.4, q * 2); }
    G.fill();
    // words
    G.font = '600 14px Archivo, sans-serif';
    for (let i = Math.max(0, wordAt(left) - 1); i < W.length && W[i].s < end; i++) {
      const w = W[i], x = (w.s - left) * zoom, wd = Math.max(3, (w.e - w.s) * zoom - 1.5), on = i === sel;
      G.fillStyle = on ? K.ink : i === nowI ? K.live : K.word; G.beginPath(); G.roundRect(x, WY, wd, WH, 5); G.fill();
      if (w.nl && !on) { G.fillStyle = '#f2b35b'; G.fillRect(x, WY + 6, 2, WH - 12); }
      if (wd > 14) { G.save(); G.beginPath(); G.rect(x, WY, wd - 3, WH); G.clip(); G.fillStyle = on ? (w.bad ? '#a02c17' : K.bg) : w.bad ? '#ffab9b' : '#fff'; G.fillText(w.t, x + 7, WY + WH / 2); G.restore(); }
      else if (w.bad) { G.fillStyle = '#ffab9b'; G.fillRect(x, WY + WH - 4, wd, 3); }
    }
    G.fillStyle = '#f2b35b'; G.fillRect((t - left) * zoom - 1, 0, 2, v.h);
  };

  // -- preview
  let stageKey = '';
  const drawStage = (t) => {
    let i = tapping ? Math.min(wordAt(t), tapping.i - 1) : wordAt(t);
    if (i !== nowI) { nowI = i; $('.w.now', root)?.classList.remove('now'); const b = i >= 0 && t < W[i].e + 0.3 && $(`.w[data-i="${i}"]`, root); if (b) { b.classList.add('now'); if (!A.paused) b.scrollIntoView({ block: 'nearest' }); } }
    const all = stageCache.of === stageKey && stageCache.v || (stageCache = { of: stageKey, v: screens() }).v;
    const s = i < 0 ? null : all.find((q) => i >= q[0] && i <= q[q.length - 1]);
    const gone = !s || t > W[s[s.length - 1]].e + 1.2;
    const key = gone ? 'none' : s[0] + ':' + i;
    if (key === stageKey) return;
    stageKey = key; stageCache.of = key;
    if (gone) return el.stage.replaceChildren();
    // Share the words over the lines by length.
    const len = s.map((k) => W[k].t.length + 1), total = len.reduce((a, b) => a + b, 0), rows = Math.min(ui.lines, s.length), out = Array.from({ length: rows }, () => []);
    let sum = 0; s.forEach((k, q) => { let r = Math.min(rows - 1, Math.floor(((sum + len[q] / 2) / total) * rows)); const left2 = s.length - q; for (let e = 0; e < r; e++) if (!out[e].length) { r = e; break; } if (rows - 1 - r >= left2) r = rows - left2; out[r].push(k); sum += len[q]; });
    el.stage.replaceChildren(...out.map((r) => h('p', r.map((k) => h('span' + (k > i ? '.off' : ''), W[k].t)))));
    let f = 1; for (const p of el.stage.children) f = Math.min(f, p.clientWidth / Math.max(1, p.scrollWidth));
    for (const p of el.stage.children) p.style.fontSize = f < 1 ? `${f * 0.98}em` : '';
  };
  let stageCache = { of: null, v: null };

  const loop = () => {
    raf = requestAnimationFrame(loop);
    const t = A.currentTime;
    if (stopAt != null && t >= stopAt) { A.pause(); stopAt = null; }
    if (!A.paused) { const w = view().w; follow = true; if (t > left + (w * 0.8) / zoom || t < left) left = clampLeft(t - (w * 0.2) / zoom, w); }
    drawStage(t); drawTime(t);
    if (document.activeElement !== el.seek || !A.paused) el.seek.value = t;
    const c = `${mmss(t)}.${Math.floor((t % 1) * 10)} / ${mmss(song.duration)}`; if (el.clock.textContent !== c) el.clock.textContent = c;
  };
  const keys = (e) => {
    if (closeTop) return;
    const k = e.key.toLowerCase(), typing = /^(TEXTAREA|SELECT)$/.test(e.target.tagName) || (e.target.tagName === 'INPUT' && /text|number/.test(e.target.type));
    if ((e.ctrlKey || e.metaKey) && !typing && (k === 'z' || k === 'y')) { e.preventDefault(); return k === 'y' || e.shiftKey ? travel(redo, undo) : travel(undo, redo); }
    if (typing || e.ctrlKey || e.altKey || e.metaKey) return;
    if (tapping) { if (k === ' ' || k === 'enter') { e.preventDefault(); if (!e.repeat) tap(); } if (k === 'escape') cancelTap(); return; }
    if (k === ' ') { e.preventDefault(); play(); }
    else if (k === 'escape' && panel) closePanel();
    else if (busyJob || !W.length || (e.target.tagName === 'INPUT' && e.target.type === 'range')) return;
    else if (k === 'arrowleft') { e.preventDefault(); select(sel - 1); }
    else if (k === 'arrowright') { e.preventDefault(); select(sel + 1); }
    else if (k === ',') edit(() => move(sel, -0.02), 'move' + sel);
    else if (k === '.') edit(() => move(sel, 0.02), 'move' + sel);
    else if (k === 'enter' && e.target.tagName !== 'BUTTON' && W[sel].bad) correct();
  };
  // A button that keeps the focus would also react to the space bar.
  const keyup = (e) => { if (e.key === ' ' && e.target.tagName === 'BUTTON' && root.contains(e.target)) e.preventDefault(); };
  window.addEventListener('keydown', keys); window.addEventListener('keyup', keyup);
  window.addEventListener('pagehide', flush);
  me.leave = () => { cancelAnimationFrame(raf); clearTimeout(jobT); flush(); A.pause(); A.onerror = null; A.removeAttribute('src'); A.load(); window.removeEventListener('keydown', keys); window.removeEventListener('keyup', keyup); window.removeEventListener('pagehide', flush); };

  guard(async () => {
    try { [song, peaks] = await Promise.all([api('songs/' + id), api(`songs/${id}/peaks`)]); } catch (e) { show(songsScreen); throw e; }
    if (screen !== me) return;
    W = song.words || []; ui = { ...ui, ...(song.ui || {}) }; song.bpm = +song.bpm || 120; song.offset = +song.offset || 0;
    A.src = `/api/songs/${id}/audio`; A.volume = clamp(S.settings.volume ?? 0.8, 0, 1); A.preservesPitch = true;
    build(); draw(); loop();
    if (say) toast(say);
    if ((await api('job')).running) watch();
  })();
  return me;
}

// ---------- start
/** Real Arial Narrow is on most PCs. Without it, normal letters are squeezed. */
const hasNarrow = () => { const c = document.createElement('canvas').getContext('2d'); const w = (f) => { c.font = `40px ${f}`; return c.measureText('late night on the road').width; }; return Math.abs(w("'Arial Narrow', monospace") - w('monospace')) > 1 && w("'Arial Narrow', monospace") < w("Arimo, Arial") * 0.9; };
(async () => {
  try { await Promise.all([document.fonts.load('40px Arimo'), refresh()]); } catch (e) { $('#app').replaceChildren(h('p', { style: 'padding:40px' }, `The program could not start: ${e.message}`)); return; }
  narrow = hasNarrow(); document.documentElement.classList.toggle('nonarrow', !narrow);
  show(S.ready ? songsScreen : () => setupScreen(true));
})();
