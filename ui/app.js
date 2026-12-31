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
const toast = (msg) => { const t = $('#toast'); t.replaceChildren(h('div', String(msg?.message || msg))); clearTimeout(toastT); toastT = setTimeout(() => t.replaceChildren(), document.body.classList.contains('phone') ? 3500 : 6500); t.onclick = () => t.replaceChildren(); };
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

/** One choice out of a few. Each is a value, or [value, what to show, name for screen readers]. */
const pills = (list, now, on) => h('div.pills', list.map((o) => { const [v, show, name] = Array.isArray(o) ? o : [o, String(o)]; return h('button', { 'aria-pressed': String(v === now), 'aria-label': name, title: name, onclick: () => on(v) }, show); }));
const svg = (d, size = 20, box = size, fill = false) => { const n = 'http://www.w3.org/2000/svg', s = document.createElementNS(n, 'svg'), p = document.createElementNS(n, 'path'); s.setAttribute('viewBox', `0 0 ${box} ${box}`); s.setAttribute('width', size); s.setAttribute('height', size); s.setAttribute('aria-hidden', 'true'); p.setAttribute('d', d); for (const [k, v] of Object.entries(fill ? { fill: 'currentColor' } : { fill: 'none', stroke: 'currentColor', 'stroke-width': 1.8, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' })) p.setAttribute(k, v); s.append(p); return s; };
const TABS = { Lyrics: 'M4 6h16M4 12h11M4 18h7', Style: 'M5 19l7-15 7 15M7.6 14h8.8', Effects: 'M11 3l2 6 6 2-6 2-2 6-2-6-6-2 6-2zM19 17v4M17 19h4', Clips: 'M4 5h16v14H4zM8 5v14M16 5v14M4 12h16', Video: 'M4 7h8M18 7h2M4 17h2M12 17h8M15 4.5v5M9 14.5v5' };
const FX = { Flicker: 'Strobes on and off very fast', Stretch: 'Pulls taller and taller', Shake: 'Trembles in place', Grow: 'Slowly gets bigger' };
const ICON = { Colour: ['M6 2a4 4 0 100 8 4 4 0 000-8z', true], Size: ['M1.5 10.5L6 1.5l4.5 9M3 7.5h6'], Flicker: ['M7 1L2.5 6.8h3L5 11l4.5-5.8h-3z', true], Stretch: ['M6 1v10M3.5 3.5L6 1l2.5 2.5M3.5 8.5L6 11l2.5-2.5'], Shake: ['M1 6l2-3.5 2 7 2-7 2 7L11 6'], Grow: ['M7.5 1H11v3.5M11 1L7 5M4.5 11H1V7.5M1 11l4-4'] };
const dressed = (w) => !!w.c || (w.z || 1) !== 1 || Object.values(w.fx || {}).some(Boolean);

// ---------- popups
let closeTop = null;
function dialog(title, kids, { onclose, label } = {}) {
  const back = document.activeElement;
  const close = () => { veil.remove(); closeTop = null; back?.focus?.(); };
  const box = h('section.dialog', { role: 'dialog', 'aria-modal': 'true', 'aria-label': label || title, tabIndex: -1 }, title && h('h2', title), kids);
  const veil = h('div.veil', { onpointerdown: (e) => { if (e.target === veil && onclose?.() !== false) close(); } }, box);
  veil.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Escape' && onclose?.() !== false) close();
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
let S = null, screen = null, narrow = true, again = null;
/** Small screens get their own layout, with five tabs at the bottom. */
const PHONE = matchMedia('(max-width: 760px), (max-height: 500px) and (pointer: coarse)');
const home = () => (S.web ? 'homelab' : 'PC');
const refresh = async () => { S = await api('state'); paint(S.settings.tint); return S; };
const setting = (k, v) => { S.settings[k] = v; api('settings', { [k]: v }).catch(toast); };
function show(fn) { again = fn; document.body.classList.toggle('phone', PHONE.matches); $('#toast').replaceChildren(); screen?.leave?.(); $('#layer').replaceChildren(); closeTop = null; screen = null; screen = fn(); }

// ---------- first start
function setupScreen(first = true) {
  let pick = S.settings.model === 'quick' || (S.web && !S.ready) ? 'quick' : 'accurate', timer;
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
    body.replaceChildren(h('div.col', { style: 'gap:10px' }, opt('accurate', 'Accurate', S.nvidia ? 'Best with hard songs. Good choice for your NVIDIA card' : S.web ? 'A little better with hard songs, but very slow on a homelab' : 'Best with hard songs, but slow without an NVIDIA card'), opt('quick', 'Quick', S.web ? 'The best choice for a homelab' : 'Faster, but makes more mistakes')), h('div.row', h('button.go', { onclick: begin }, S.sizes[pick] ? 'Download' : 'Use this one'), !first && h('button', { onclick: () => show(songsScreen) }, 'Back')));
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
  $('#app').replaceChildren(h('main.songs', { style: 'display:flex;align-items:center;justify-content:center' }, h('div.col', { style: 'width:660px;max-width:100%;gap:24px' }, h('h1', first ? 'first, a download' : 'speech model'), h('p', `The program needs a few models to write down lyrics and time them. You download them once. After that, your songs never leave your ${home()}.`), runtimeNote(), body)));
  draw();
  if (S.setup.running) tick();
  return { leave: () => clearTimeout(timer) };
}

/** Shown when Windows misses the Microsoft part that the speech programs need. */
const runtimeNote = () => S.runtime === false && h('div.note.row', { style: 'margin-bottom:20px' }, h('span.grow', 'Windows is missing "Microsoft Visual C++", which the speech model needs. Install it once, then start this program again.'), h('button.strong', { onclick: guard(() => api('get-runtime', {})) }, 'Get it from Microsoft'));

// ---------- my songs
function songsScreen() {
  const extra = {};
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
    // A video also becomes the background.
    if (/\.(mp4|mov|mkv|webm|avi|m4v)$/i.test(f.name) || f.type.startsWith('video/')) { if (S.saver) { const id = song.id; extra[id] = { ...extra[id], video: api('clips/file?' + new URLSearchParams({ name: f.name }), f).catch(() => null) }; } else toast('The sound is used now. To use the picture too, download the video saver in the Clips tab and add the file there.'); }
    song.twin ? sameSong(song) : chooseLyrics(song);
    tick();
  });
  /** This sound is in a song that was edited before. */
  function sameSong(s) {
    const box = (t, k) => { const i = h('input', { type: 'checkbox', checked: true }); want[k] = i; return h('label.c', i, t); }, want = {};
    const go = (use) => { const w = use && want.words.checked, v = use && want.view.checked; asked = s.id; d.close(); if (v) extra[s.id] = { ...extra[s.id], view: s.twin.id }; api(`songs/${s.id}/pick`, w ? { copy: s.twin.id, at: s.twin.at } : {}).catch(toast); if (!w) { s.twin = null; setTimeout(() => chooseLyrics(s), 300); } };
    const d = dialog('You already edited this song', [h('p', `It sounds the same as "${s.twin.name}". What do you want to bring over?`), box('Lyrics, timing and word effects', 'words'), box('Style, effects and look', 'view'), h('div.row', h('button.go', { onclick: () => go(true) }, 'Bring it over'), h('button', { onclick: () => go(false) }, 'Start fresh'))], { onclose: () => { asked = null; } });
  }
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
      busy.replaceChildren(h('section.busy', { 'aria-label': 'Working on a song' }, h('div.row', { style: 'justify-content:space-between' }, h('b', j.title), h('div.row', h('button.go', { style: 'display:none', onclick: () => (song?.id === j.song && song.twin ? sameSong(song) : chooseLyrics(song?.id === j.song ? song : { id: j.song, title: j.title })) }, 'Choose the lyrics'), h('button', { onclick: guard(async () => { await api('job', undefined, 'DELETE'); closeTop?.(); setTimeout(tick, 600); }) }, j.running ? 'Cancel' : 'Close'))),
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
      const x = extra[j.song]; delete extra[j.song];
      if (x) await finishUp(j.song, x).catch(toast);
      await api('job', undefined, 'DELETE');
      await refresh();
      show(() => editorScreen(j.song, j.say));
    } else { await refresh(); if (screen === me) { drawBusy(); draw(); } }
  };
  /** Puts the look of the other song and the imported video on the new song. */
  const finishUp = async (id, x) => {
    const v = x.view ? (await api('songs/' + x.view)).view || {} : {}, view = { ...v, trim: null };
    const c = await x.video;
    if (c) { const i = new Image(); i.src = `/api/clips/item/${c.id}/thumb`; await i.decode().catch(() => {}); Object.assign(view, { footage: c.id, clips: [], shape: i.naturalHeight > i.naturalWidth ? 'Tall' : 'Square' }); }
    await api('songs/' + id, { view });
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
  const page = h('main.songs', h('div.top', h('div', h('h1', 'my songs'), h('p.muted', { style: 'margin-top:8px' }, `Saved on your ${home()}`)), h('div.row', count > 0 && search, h('button.go', { onclick: pickFile }, 'Add a song'), S.web && h('button', { onclick: videosDialog }, 'Saved videos'), h('button', { onclick: settingsDialog }, 'Settings'))), runtimeNote() || '', busy, grid, file);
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
      !S.web && h('label.c', h('input', { type: 'checkbox', checked: S.settings.gpu !== false, onchange: (e) => setting('gpu', e.target.checked) }), 'Use the graphics card (faster)'),
      h('p.muted', { style: 'font-size:14px;overflow-wrap:anywhere;user-select:text' }, S.web ? `Version ${S.version}. Your songs are on your homelab.` : `Version ${S.version}. Your songs are in ${S.folder}`),
      h('div', h('button.go', { onclick: () => d.close() }, 'Done')));
  };
  const kids = h('div.col');
  const d = dialog('Settings', kids);
  draw();
}

/** Downloads ffmpeg, which saves videos and reads clips. */
async function getSaver(say, stopped) {
  await api('setup', { model: 'video' });
  for (;;) {
    await new Promise((q) => setTimeout(q, 400)); await refresh();
    if (stopped()) { await api('setup', undefined, 'DELETE'); return; }
    const x = S.setup.rows[0]; if (x) say(x.got / x.size, x.note || `${gb(x.got)} of ${gb(x.size)}`);
    if (!S.setup.running) { if (S.setup.error) throw new Error(S.setup.error); return; }
  }
}
function saverDialog(after) {
  let stop = false, busy = true; const n = h('p.num', 'Starting'), i = h('i'), d = dialog('One extra download', [h('div.bar', i), n, h('div', h('button', { onclick: () => { stop = true; } }, 'Cancel'))], { onclose: () => !busy });
  guard(async () => { try { await getSaver((f, t) => { i.style.width = f * 100 + '%'; n.textContent = t; }, () => stop); } finally { busy = false; d.close(); after?.(); } })();
}

// ---------- editor
function editorScreen(id, say) {
  const A = $('#audio'), me = {};
  let song = null, W = [], ui = { snap: false }, V = null, K = null, pl = null, ver = 0, tab = 'Lyrics', multi = false, picks = new Set(), fontsOpen = false, demo = null, guide = false, sel = 0, undo = [], redo = [], peaks = [], zoom = 120, left = 0, raf = 0, saveT = 0, dirty = false, tapping = null, stopAt = null, panel = null, jobT = 0, busyJob = null, nowI = -1, follow = true, triedWav = false, shift = false;
  const root = h('div.editor');
  $('#app').replaceChildren(root);

  // -- saving and undo
  const flush = () => { clearTimeout(saveT); if (!dirty || !song) return Promise.resolve(); dirty = false; return api('songs/' + id, { words: W, ui, view: V, bpm: song.bpm, offset: song.offset, name: song.name, lang: song.lang }).catch((e) => { dirty = true; toast(`I couldn't save this. ${e.message}`); }); };
  const changed = () => { dirty = true; clearTimeout(saveT); saveT = setTimeout(flush, 250); };
  const snap = () => JSON.stringify({ W, bpm: song.bpm, offset: song.offset, ui, V });
  /** The look of a style: changed in this song, saved by the user, or as it comes. */
  const saved = () => S.settings.styles || {};
  const lookOf = (n) => ({ ...Render.plain, ...(V.looks[n] || saved()[n] || Render.LOOKS[n] || Render.LOOKS['brat style']) });
  const replan = () => { K = lookOf(V.style); pl = Render.plan(W, { snap: ui.snap, bpm: song.bpm, offset: song.offset, duration: song.duration }, K); const k = JSON.stringify([V.clips, V.footage, V.trim, V.cut, song.bpm, song.offset]); if (k !== segKey) { segKey = k; reseg(); } ver++; };
  let segKey = '';
  const tweak = (o) => { V.looks[V.style] = { ...lookOf(V.style), ...o }; };
  const part = () => V.trim || [0, song.duration];
  /** Runs a change and makes it one undo step. `tag` joins repeated small changes. */
  let lastTag = '', lastAt = 0;
  const edit = (f, tag = '', light = false) => {
    const before = snap();
    f();
    if (before === snap()) return;
    if (JSON.parse(before).W.length !== W.length) picks.clear();
    if (!(tag && tag === lastTag && Date.now() - lastAt < 1500)) { undo.push(before); if (undo.length > 200) undo.shift(); }
    lastTag = tag; lastAt = Date.now(); redo = [];
    changed(); if (light) { replan(); el.undo.disabled = false; el.redo.disabled = true; } else draw();
  };
  /** Changes while a slider moves. The controls stay as they are, so the slider keeps the mouse. */
  const slide = (f, tag) => edit(f, tag, true);
  const travel = (from, to) => { if (!from.length || tapping) return; to.push(snap()); const v = JSON.parse(from.pop()); W = v.W; song.bpm = v.bpm; song.offset = v.offset; ui = v.ui; V = v.V; slot = null; picks.clear(); sel = clamp(sel, 0, W.length - 1); lastTag = ''; changed(); draw(); };

  // -- words
  /** Start of a word as it is shown: on the nearest quarter beat when that is close. */
  const at = (w) => { if (!ui.snap) return w.s; const b = 60 / (song.bpm || 120) / 4, g = Math.round((w.s - song.offset) / b) * b + song.offset; return Math.abs(g - w.s) < 0.075 ? Math.max(0, g) : w.s; };
  const wordAt = (t) => { let a = 0, b = W.length; while (a < b) { const m = (a + b) >> 1; if (at(W[m]) <= t + 0.001) a = m + 1; else b = m; } return a - 1; };
  const badCount = () => W.filter((w) => w.bad).length;
  const fixTimes = (i) => { const w = W[i]; w.s = clamp(w.s, i ? W[i - 1].s + 0.02 : 0, i + 1 < W.length ? W[i + 1].s - 0.02 : song.duration - 0.05); w.e = clamp(w.e, w.s + 0.02, i + 1 < W.length ? W[i + 1].s : song.duration); if (i && W[i - 1].e > w.s) W[i - 1].e = w.s; };
  const select = (i, seek = true) => { if (!W.length) return; sel = clamp(i, 0, W.length - 1); demo = null; if (seek) { A.currentTime = at(W[sel]) + 0.005; stopAt = null; } reveal(W[sel].s, seek); draw(); };
  const move = (i, ds) => { if (shift && ds) { const lo = i ? W[i - 1].s + 0.02 - W[i].s : -W[i].s; const d = Math.max(ds, lo); for (let k = i; k < W.length; k++) { W[k].s = Math.min(W[k].s + d, song.duration - 0.05); W[k].e = Math.min(W[k].e + d, song.duration); } if (i && W[i - 1].e > W[i].s) W[i - 1].e = W[i].s; } else { const len = W[i].e - W[i].s; W[i].s += ds; fixTimes(i); W[i].e = W[i].s + len; fixTimes(i); } };
  const nextBad = (from) => { for (let k = 0; k < W.length; k++) { const i = (from + k) % W.length; if (W[i].bad) return i; } return -1; };
  const playWord = (i) => { const w = W[i]; A.currentTime = Math.max(0, w.s - 0.5); stopAt = Math.min(song.duration, w.e + 0.4); A.play().catch(() => {}); };
  const checkNext = (from) => { const i = nextBad(from); if (i < 0) return toast('Every word is checked.'); select(i); playWord(i); };
  const correct = () => { const i = sel; edit(() => { W[i].bad = false; }); if (badCount()) checkNext(i + 1); else toast('Every word is checked.'); };

  // -- sound
  const play = () => { stopAt = null; demo = null; if (A.paused) { const [a, b] = part(); if (A.currentTime >= b - 0.05 || A.currentTime < a - 0.01) A.currentTime = a; A.play().catch(() => toast("I can't play this file.")); } else A.pause(); };
  A.onplay = A.onpause = () => { const b = $('.play', root); if (b) PHONE.matches ? (b.replaceChildren(svg(A.paused ? 'M8 5l12 7-12 7z' : 'M7 5h4v14H7zM14 5h4v14h-4z', 28, 24, true)), b.setAttribute('aria-label', A.paused ? 'Play' : 'Pause')) : (b.textContent = A.paused ? 'Play' : 'Pause'); };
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
      if (n) { edit(() => { W = carry(W, n.words); song.from = n.from; }); sel = 0; picks.clear(); const b = badCount(); toast(j.say || `${many(W.length, 'word')} timed, ${b} to check. Undo brings your old words back.`); }
      else if (j.say) toast(j.say);
    }
    await api('job', undefined, 'DELETE').catch(() => {});
    draw();
  };
  /** New lyrics keep the effects of words that were already there. */
  const carry = (old, fresh) => { let k = 0; const key = (w) => w.t.toLowerCase(); return fresh.map((w) => { const q = old.slice(k, k + 12).findIndex((o) => key(o) === key(w)); if (q < 0) return w; const { fx, n, sp, c, z } = old[k + q]; k += q + 1; return JSON.parse(JSON.stringify({ ...w, fx, n, sp, c, z })); }); };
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
    el.cv = h('canvas');
    el.grid = h('div.lines'); el.guide = h('div.guide');
    el.stage = h('div.stage', { 'aria-label': 'Preview. Drag to move the words, or use the arrow keys.', tabIndex: 0, onkeydown: nudgeText }, el.cv, el.guide, el.grid);
    el.rail = h('nav.rail', { 'aria-label': 'Tools' });
    el.partLabel = h('span.muted.num');
    wireStage();
    el.clock = h('span.num', { style: 'min-width:104px' });
    el.seek = h('input.grow', { type: 'range', min: 0, max: song.duration, step: 0.01, value: 0, 'aria-label': 'Position in the song', oninput: (e) => { stopAt = null; A.currentTime = +e.target.value; follow = true; } });
    el.canvas = h('canvas', { 'aria-label': 'Timeline. Drag a word to move it, or drag its edge to change its length.' });
    if (PHONE.matches) return buildPhone();
    root.replaceChildren(
      h('header.head', h('button.plain', { style: 'padding:0 6px', onclick: async () => { await flush(); await refresh(); show(songsScreen); } }, '‹ My songs'), h('h1.cut', { title: song.name }, song.name), h('span', { style: 'width:6px' }), el.bpm, h('span.muted', 'BPM'), h('button', { style: 'padding:0 11px', 'aria-label': 'Halve the BPM', onclick: () => setBpm(song.bpm / 2) }, '÷2'), h('button', { style: 'padding:0 11px', 'aria-label': 'Double the BPM', onclick: () => setBpm(song.bpm * 2) }, '×2'), h('span.grow'), el.undo, el.redo, h('button', { onclick: settingsDialog }, 'Settings'), h('button.go', { onclick: exportDialog }, 'Export video')),
      h('main.mid', el.rail, el.side, h('section.view', el.stage, h('label.c', { style: 'min-height:30px' }, h('input', { type: 'checkbox', checked: guide, onchange: (e) => { guide = e.target.checked; ver++; } }), 'Show what TikTok covers'))),
      h('div.bar2', h('button.play', { onclick: play }, 'Play'), el.clock, el.seek, h('select', { 'aria-label': 'Speed', onchange: (e) => { rate = +e.target.value; A.playbackRate = rate; } }, [[1, 'Normal speed'], [0.75, 'Slower'], [0.5, 'Half speed']].map(([v, n]) => h('option', { value: v }, n))), h('input', { type: 'range', min: 0, max: 1, step: 0.01, value: A.volume, 'aria-label': 'Volume', style: 'width:90px', oninput: (e) => { A.volume = +e.target.value; }, onchange: (e) => setting('volume', +e.target.value) }), h('label.c.hide', { title: 'Shows each word on the nearest quarter of a beat, when that is very close' }, el.snap = h('input', { type: 'checkbox', onchange: (e) => edit(() => { ui.snap = e.target.checked; }) }), 'Snap to the beat'), h('button', { title: 'The video starts at this moment', onclick: () => trim(0) }, 'Start here'), h('button', { title: 'The video ends at this moment', onclick: () => trim(1) }, 'End here'), el.whole = h('button', { onclick: () => edit(() => { V.trim = null; }) }, 'Whole song'), h('span.muted.hide', 'Zoom'), h('button', { 'aria-label': 'Zoom out', style: 'width:44px;padding:0', onclick: () => setZoom(zoom / 1.4) }, '−'), h('button', { 'aria-label': 'Zoom in', style: 'width:44px;padding:0', onclick: () => setZoom(zoom * 1.4) }, '+')),
      h('div.time', el.canvas));
    wireCanvas();
  };
  /** The phone: a big preview, what you can change below it, and the tabs at the bottom. */
  const buildPhone = () => {
    const back = async () => { await flush(); await refresh(); show(songsScreen); }, icon = (o, name, d) => { o.textContent = ''; o.className = 'ic'; o.setAttribute('aria-label', name); o.append(svg(d, 24)); return o; };
    el.subs = h('nav.subs', { 'aria-label': 'Part of this tab' });
    el.snap = h('input', { type: 'checkbox', onchange: (e) => edit(() => { ui.snap = e.target.checked; }) });
    el.whole = h('button', { onclick: () => edit(() => { V.trim = null; }) }, 'Whole song');
    el.time = h('div.time', el.canvas);
    const full = h('button.ic.full', { onclick: () => { const on = root.classList.toggle('big'); full.replaceChildren(svg(on ? 'M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5' : 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5', 24)); full.setAttribute('aria-label', on ? 'Leave full screen' : 'Full screen'); if (!on && guide) mark.click(); } }), mark = h('button.mark', { 'aria-pressed': 'false', title: 'Show what TikTok covers', onclick: () => { guide = !guide; ver++; mark.setAttribute('aria-pressed', String(guide)); } }, 'TikTok');
    full.append(svg('M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5', 24)); full.setAttribute('aria-label', 'Full screen');
    root.classList.add('ph');
    root.replaceChildren(
      h('header.ph-head', h('button.ic', { 'aria-label': 'Back to my songs', onclick: back }, svg('M15 5l-7 7 7 7', 24)), h('button.plain.name', { onclick: songDialog }, h('b.cut', song.name), el.beats = h('small')), icon(el.undo, 'Undo', 'M9 7L4 12l5 5M4 12h11a5 5 0 010 10h-3'), icon(el.redo, 'Redo', 'M15 7l5 5-5 5M20 12H9a5 5 0 000 10h3'), h('button.go', { onclick: exportDialog }, 'Export')),
      h('section.view', el.stage, full),
      h('div.ph-play', h('button.play.ic', { onclick: play }), el.seek, el.clock, mark),
      el.subs, el.side, el.rail);
    A.onpause(); wireCanvas();
  };
  const songDialog = () => {
    const d = dialog(song.name, [h('div.row', h('span.grow', 'BPM'), h('button', { 'aria-label': 'Halve the BPM', onclick: () => setBpm(song.bpm / 2) }, '÷2'), h('span', { style: 'width:96px' }, el.bpm), h('button', { 'aria-label': 'Double the BPM', onclick: () => setBpm(song.bpm * 2) }, '×2')), h('p.muted', 'The beat decides when clips switch and effects hit.'), h('div.row', h('button', { onclick: () => { d.close(); settingsDialog(); } }, 'Settings'), h('button.go', { onclick: () => d.close() }, 'Done'))]);
  };
  const timeCard = () => h('section.card.flat', el.time, h('div.row', h('button.strong', { onclick: startTap, disabled: !W.length }, 'Tap the timing'), h('button', { 'aria-label': 'Zoom out', onclick: () => setZoom(zoom / 1.4) }, '−'), h('button', { 'aria-label': 'Zoom in', onclick: () => setZoom(zoom * 1.4) }, '+'), h('select', { 'aria-label': 'Speed', style: 'width:auto', onchange: (e) => { rate = +e.target.value; A.playbackRate = rate; } }, [[1, 'Normal speed'], [0.75, 'Slower'], [0.5, 'Half speed']].map(([v, n]) => h('option', { value: v, selected: v === rate }, n)))), h('div.row', h('button', { onclick: () => trim(0) }, 'Start here'), h('button', { onclick: () => trim(1) }, 'End here'), el.whole), h('label.c', el.snap, 'Snap to the beat'), h('p.muted', 'Drag a word to move it. "Start here" and "End here" pick the part for your video.'));
  const clipCards = () => [segs.length ? h('section.card.flat', el.time) : '', slot != null && V.clips[slot] ? slotCard() : fillCard(), V.clips.length > 1 && cutCard() || ''];
  const PARTS = { Lyrics: { Words: () => [lyricsCard()], 'This word': () => [wordCard()], Timing: () => [timeCard()] }, Style: { Styles: () => [stylesCard()], Text: () => [textCard()], Layout: () => [layoutCard()] }, Effects: { 'On words': () => [fxCard(), h('section.card.flat', wordList())], Look: () => [lookCard()], Movement: () => [moveCard()] }, Clips: { Videos: () => [videosCard()], 'In the video': () => clipCards() }, Video: { Beat: () => [beatCard()], Shape: () => [shapeCard()], Look: () => [gradeCard()], Camera: () => [cameraCard()] } };
  const subNow = {};
  const drawPhone = () => {
    const parts = PARTS[tab], now = parts[subNow[tab]] ? subNow[tab] : Object.keys(parts)[0], key = tab + now, top = el.side.dataset.tab === key ? el.side.scrollTop : 0;
    el.beats.textContent = `${Math.round(song.bpm)} BPM, ${mmss(song.duration)}`;
    el.subs.replaceChildren(...Object.keys(parts).map((n) => h('button', { 'aria-pressed': String(n === now), onclick: () => { subNow[tab] = n; fontsOpen = false; draw(); } }, n)));
    el.side.dataset.tab = key; el.side.replaceChildren(...parts[now]().filter(Boolean)); el.side.scrollTop = top;
    if (sel !== lastSel) $('.w.sel', el.side)?.scrollIntoView({ block: 'nearest' });
    lastSel = sel; drawBusy();
  };
  const trim = (side) => { demo = null; const t = Math.round(A.currentTime * 100) / 100, v = [...part()]; v[side] = t; if (v[1] - v[0] < 1) return toast('The video needs to be at least 1 second long.'); edit(() => { V.trim = v[0] <= 0.02 && v[1] >= song.duration - 0.02 ? null : v; }); };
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
    replan(); nowI = -2;
    el.whole.style.display = V.trim ? '' : 'none';
    el.rail.replaceChildren(...Object.entries(TABS).map(([n, d]) => h('button', { 'aria-pressed': String(tab === n), onclick: () => { if (tapping) endTap(); tab = n; fontsOpen = false; if (n !== 'Clips') slot = null; draw(); } }, svg(d, 24), n)));
    root.classList.toggle('tapping', !!tapping);
    if (tapping) return drawTap(true);
    if (PHONE.matches) return drawPhone();
    const scroll = $('.list', root)?.scrollTop || 0, cols = [...el.side.querySelectorAll('.scroll')].map((c) => c.scrollTop), same = el.side.dataset.tab === tab;
    el.side.dataset.tab = tab;
    el.side.replaceChildren(...(tab === 'Style' ? [h('div.scroll', stylesCard(), layoutCard()), h('div.scroll', textCard())] : tab === 'Effects' ? [h('div.scroll', lookCard()), h('div.scroll', moveCard())] : tab === 'Clips' ? [h('div.scroll', videosCard()), h('div.scroll', slot != null && V.clips[slot] ? slotCard() : fillCard(), V.clips.length > 1 && cutCard() || '')] : tab === 'Video' ? [h('div.scroll', shapeCard(), gradeCard()), h('div.scroll', cameraCard(), beatCard())] : [lyricsCard(), h('div.scroll', wordCard(), fxCard())]));
    if (same) el.side.querySelectorAll('.scroll').forEach((c, i) => { c.scrollTop = cols[i] || 0; });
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
    card.append(wordList());
    return card;
  };
  const wordList = () => {
    const list = h('div.list');
    let row;
    W.forEach((w, i) => {
      if (!row || w.nl) list.append(h('div.line', h('time.num', mmss(w.s)), row = h('div')));
      row.append(h('button.w' + (w.bad ? '.bad' : '') + (i === sel && !multi ? '.sel' : '') + (multi && picks.has(i) ? '.sel' : '') + (dressed(w) ? '.fx' : ''), { onclick: () => { if (multi) { picks.has(i) ? picks.delete(i) : picks.add(i); sel = i; draw(); } else select(i); }, title: w.bad ? "I'm not sure I heard this right" : null, 'data-i': i }, w.t));
    });
    if (!W.length) list.append(h('p.muted', { style: 'padding:10px' }, 'No words yet. Paste the lyrics or search for them online.'));
    return list;
  };
  let webBox = null;
  const wordCard = () => {
    const w = W[sel];
    if (!w) return h('section.card', h('h2', 'Selected word'), h('p.muted', 'Pick a word to change it.'));
    const i = sel;
    const input = h('input', { type: 'text', value: w.t, 'aria-label': 'The word', spellcheck: false, onchange: (e) => rename(e.target.value), onkeydown: (e) => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); const was = W[sel].bad; rename(input.value); if (was) correct(); } if (e.key === 'Escape') { input.value = w.t; input.blur(); } } });
    const rename = (v) => { const parts = v.trim().split(/\s+/).filter(Boolean); if (!parts.length || v === w.t || W[i] !== w) return; edit(() => { const len = (w.e - w.s) / parts.length; W.splice(i, 1, ...parts.map((t, k) => ({ ...w, t, s: w.s + len * k, e: w.s + len * (k + 1), bad: false, nl: k === 0 && w.nl }))); }); };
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
  // -- background videos
  const VID = { items: [], busy: [], by: {} };
  let slot = null, source = 'My videos', chosen = new Set(), clipT = 0, fillWhen = null, found = { Pixabay: {}, Coverr: {}, TikTok: {} }, okayed = false, way = S.web ? 'Creator' : 'Hashtag', tagT = 0, tagGrid = null;
  const beat = () => 60 / (song.bpm || 120);
  const loadClips = guard(async () => {
    clearTimeout(clipT);
    const r = await api('clips'); if (gone) return;
    const was = VID.items.map((c) => c.id).join() + VID.busy.map((b) => b.key + b.error).join();
    VID.items = r.items; VID.busy = r.busy; VID.by = Object.fromEntries(r.items.map((c) => [c.id, c]));
    const working = r.busy.some((b) => !b.error), now = r.items.map((c) => c.id).join() + r.busy.map((b) => b.key + b.error).join();
    if (fillWhen && !r.busy.some((b) => !b.error && fillWhen.includes(b.key))) { const ids = r.items.filter((c) => fillWhen.includes(c.key)).map((c) => c.id); fillWhen = null; if (ids.length) { chosen.clear(); edit(() => fillWith(ids)); toast(`${many(ids.length, 'video')} behind your lyrics. Undo takes them away.`); } }
    if (was !== now) { reseg(); if (tab === 'Clips' && !tapping) draw(); } else r.busy.forEach((b) => { const i = root.querySelector(`[data-busy="${CSS.escape(b.key)}"] i`); if (i) i.style.width = b.pct * 100 + '%'; });
    if (working) clipT = setTimeout(loadClips, 600);
  });
  let segs = [];
  const reseg = () => { segs = Render.segments(V, { bpm: song.bpm, offset: song.offset, from: part()[0], to: part()[1], duration: song.duration, lib: VID.by }); vids.forEach((v) => { v.pause(); v.removeAttribute('src'); }); vids.clear(); ver++; };
  /** Spreads videos over the whole part, each for the chosen number of beats. A video that comes back shows another piece. */
  const fillWith = (ids) => {
    const every = V.every || 4, [a, b] = part(), n = Math.max(1, Math.ceil((b - (song.offset + Math.floor((a - song.offset) / beat() + 1e-3) * beat())) / beat() / every - 1e-3)), used = {};
    V.footage = null; slot = null;
    V.clips = Array.from({ length: Math.min(n, 800) }, (_, i) => { const id = ids[i % ids.length], len = every * beat(), room = Math.max(0, (VID.by[id]?.dur || 5) - len), k = used[id] = (used[id] ?? -1) + 1; return { id, b: every, off: room ? Math.round(((k * len * 1.3) % (room + 0.01)) * 100) / 100 : 0 }; });
  };
  const setClip = (o) => edit(() => { V.clips = V.clips.map((c, i) => (i === slot ? { ...c, ...o } : c)); }, 'clip' + Object.keys(o));

  // the preview plays light copies of the videos, one element per clip on screen
  const vids = new Map(), thumbs = {};
  const thumb = (id) => { if (!thumbs[id]) { const i = thumbs[id] = new Image(); i.onload = () => { ver++; }; i.src = `/api/clips/item/${id}/thumb`; } return thumbs[id].naturalWidth ? thumbs[id] : null; };
  const wantVid = (i, t, running) => {
    const s = segs[i]; if (!s || !VID.by[s.id]) return null;
    let v = vids.get(i);
    if (!v) { v = document.createElement('video'); v.muted = true; v.preload = 'auto'; v.playsInline = true; v.onseeked = v.onloadeddata = () => { ver++; }; v.src = `/api/clips/item/${s.id}/preview`; vids.set(i, v); }
    const d = Math.max(0.2, (v.duration || s.dur) - 0.04), at = Math.max(0, s.off + t - s.st) % d, diff = Math.abs(v.currentTime - at);
    if (running && t >= s.st - 0.02) { v.playbackRate = demo ? 1 : rate; if (v.paused) { if (diff > 0.08) v.currentTime = at; v.play().catch(() => {}); } else if (diff > 0.2 && diff < d - 0.2 && !v.seeking) v.currentTime = at; }
    else { if (!v.paused) v.pause(); if (diff > 0.02 && !v.seeking) v.currentTime = at; }
    return v;
  };
  const media = (t) => {
    const running = !A.paused || !!demo;
    if (segs.length) { const i = Render.segAt(segs, t); for (const k of [...vids.keys()]) if (k < i - 1 || k > i + 1) { const v = vids.get(k); v.pause(); v.removeAttribute('src'); v.load(); vids.delete(k); } if (segs[i + 1] && segs[i + 1].st - t < 2.5) wantVid(i + 1, segs[i + 1].st, false); }
    return (i) => { const v = wantVid(i, t, running); if (v && v.readyState >= 2) return { img: v, w: v.videoWidth, h: v.videoHeight }; const p = segs[i] && thumb(segs[i].id); return p ? { img: p, w: p.naturalWidth, h: p.naturalHeight } : null; };
  };
  /** For the export: exact pictures from the original videos, in order. */
  const frameFeed = (w, hh, fps, a, b) => {
    const open = new Map();
    const reader = (i) => {
      const s = segs[i], first = Math.max(0, Math.ceil((s.st - a) * fps - 1e-6)), next = segs[i + 1], end = Math.min(b, s.en + (next && next.tr !== 'Cut' ? Render.cutLen(V, next) : 0)), n = Math.max(1, Math.ceil((end - a) * fps) - first + 2);
      const o = { count: -1, bmp: null, buf: new Uint8Array(0), stop: new AbortController(), done: false };
      const src = fetch(`/api/clips/item/${s.id}/frames?` + new URLSearchParams({ w, h: hh, fps, n, start: Math.max(0, s.off + a + first / fps - s.st) }), { signal: o.stop.signal }).then((r) => { if (!r.ok) throw new Error(`I can't read the video "${VID.by[s.id]?.name || ''}".`); return r.body.getReader(); }); src.catch(() => {});
      const pull = async () => {
        let from = 2;
        for (;;) {
          for (let k = o.buf.indexOf(0xff, from); k >= 0 && k + 1 < o.buf.length; k = o.buf.indexOf(0xff, k + 1)) if (o.buf[k + 1] === 0xd9) { const j = o.buf.subarray(0, k + 2), bmp = await createImageBitmap(new Blob([j], { type: 'image/jpeg' })); o.buf = o.buf.slice(k + 2); return bmp; }
          from = Math.max(2, o.buf.length - 1);
          const r = await (await src).read(); if (r.done) return null;
          const m = new Uint8Array(o.buf.length + r.value.length); m.set(o.buf); m.set(r.value, o.buf.length); o.buf = m;
        }
      };
      o.at = async (f) => { while (o.count < Math.max(0, f - first) && !o.done) { const x = await pull(); if (!x) { o.done = true; break; } o.bmp?.close(); o.bmp = x; o.count++; } if (!o.bmp) throw new Error(`I can't read the video "${VID.by[s.id]?.name || ''}".`); };
      return o;
    };
    return {
      async ready(f) { const t = a + f / fps, sc = Render.scene(V, segs, t); for (const [i, o] of open) if (!sc || (i !== sc.i && i !== sc.prev)) { o.stop.abort(); o.bmp?.close(); open.delete(i); } if (sc) for (const i of [sc.i, sc.prev]) if (i >= 0 && VID.by[segs[i].id]) { if (!open.has(i)) open.set(i, reader(i)); await open.get(i).at(f); } },
      get: (i) => { const o = open.get(i); return o?.bmp ? { img: o.bmp, w: o.bmp.width, h: o.bmp.height } : null; },
      close() { for (const o of open.values()) { o.stop.abort(); o.bmp?.close(); } open.clear(); },
    };
  };

  // the Clips tab
  const THEMES = { 'Rainy night': 'rain night street', 'Night walk': 'night city walking', 'VHS party': 'friends party', Winter: 'snow winter', 'City rooftops': 'city night buildings', 'Empty roads': 'empty road driving' };
  const tile = (c, o) => h('div.vt' + (o.on ? '.on' : ''), { 'data-busy': o.busy ? c.key : null }, h('button', { 'aria-pressed': o.on == null ? null : String(!!o.on), onclick: o.go, disabled: !!o.busy, title: c.name }, h('span.pic', o.pic ? h('img', { src: o.pic, alt: '', loading: 'lazy' }) : '', c.dur ? h('span.len', `${Math.round(c.dur)}s`) : '', o.mark ? h('b.mark', o.mark) : ''), h('span.cut', c.name), h('small.cut', c.from || '')), o.busy && h('div.bar', h('i', { style: `width:${(c.pct || 0) * 100}%` })), o.extra || '');
  const toFill = () => PHONE.matches && slot == null && chosen.size > 0 && h('button.go.sticky', { onclick: () => { subNow.Clips = 'In the video'; draw(); } }, `Use ${many(chosen.size, 'video')}`);
  const useClip = (id) => { if (slot != null) return setClip({ id, off: 0 }); chosen.has(id) ? chosen.delete(id) : chosen.add(id); draw(); };
  const addFiles = guard(async (files) => { for (const f of files) { toast(`Reading ${f.name}`); const c = await api('clips/file?' + new URLSearchParams({ name: f.name }), f); if (gone) return; chosen.add(c.id); await loadClips(); toast(`${c.name} is added.`); } draw(); });
  /** Follows the hashtag page in the TikTok window. Only the grid is drawn again, so typing goes on undisturbed. */
  const watchTag = async () => {
    clearTimeout(tagT);
    const F = found.TikTok; if (gone || !F.tag) return;
    try {
      const t = await api('clips/hashtag'), sum = (x) => x.name + x.open + x.hits.length + x.hits.filter((y) => y.pic).length;
      const late = Date.now() - F.tagAt > 12000, more = Date.now() - (F.moreAt || 0) < 4000, now = sum(t) + late + more;
      if (gone) return;
      F.tag = t;
      if (now !== F.sum) { F.sum = now; if (tagGrid?.isConnected) tagGrid.fill(); }
    } catch { /* the next round tries again */ }
    if (F.tag.open) tagT = setTimeout(watchTag, 1000);
  };
  const videosCard = () => {
    const box = card('Videos', pills(['My videos', 'Pixabay', 'Coverr', 'TikTok'], source, (v) => { source = v; draw(); }));
    if (!S.saver) { box.append(h('p', 'Background videos need one extra download, the same one as for saving videos.'), h('div', h('button.go', { onclick: () => saverDialog(draw) }, `Download, ${gb(S.sizes.video)}`))); return box; }
    if (slot != null) box.append(h('p.note', `Pick a video for clip ${slot + 1}.`));
    const wait = VID.busy.filter((b) => (source === 'My videos' ? true : b.key.startsWith(source.toLowerCase())));
    const busyTiles = wait.filter((b) => !b.error).map((b) => tile(b, { busy: true })), failed = wait.filter((b) => b.error).map((b) => h('p.note', `${b.name}: ${b.error}`));
    if (source === 'My videos') {
      const file = h('input', { type: 'file', accept: 'video/*,.mkv', multiple: true, style: 'display:none', onchange: (e) => { const l = [...e.target.files]; e.target.value = ''; addFiles(l); } });
      box.append(file, h('div.row', h('button.strong', { onclick: () => file.click() }, S.web ? 'Add videos' : 'Add files from my PC'), VID.items.length > 0 && h('span.muted', many(VID.items.length, 'video'))), ...failed);
      if (!VID.items.length && !busyTiles.length) box.append(h('p.muted', 'No videos yet. Add your own, or look for some with the buttons above.'));
      else box.append(toFill() || '', h('div.vids', busyTiles, VID.items.map((c) => tile(c, { on: slot != null ? V.clips[slot]?.id === c.id : chosen.has(c.id), pic: `/api/clips/item/${c.id}/thumb`, go: () => useClip(c.id), extra: h('button.x', { 'aria-label': `Delete the video ${c.name}`, title: 'Delete this video', onclick: () => ask(`Delete "${c.name}"?`, 'It disappears from every song that uses it. You can\'t undo this. Your own original file stays where it is.', 'Delete', guard(async () => { await api('clips/item/' + c.id, undefined, 'DELETE'); chosen.delete(c.id); if (V.clips.some((q) => q.id === c.id) || V.footage === c.id) edit(() => { V.clips = V.clips.filter((q) => q.id !== c.id); if (V.footage === c.id) V.footage = null; slot = null; }); await loadClips(); draw(); })) }, '×') }))));
      return box;
    }
    const F = found[source], site = source.toLowerCase(), done = (k) => VID.items.find((c) => c.key === k), working = (k) => VID.busy.some((b) => b.key === k && !b.error);
    const take = guard(async (keys) => { await api('clips/take', { keys }); await loadClips(); draw(); });
    const picOf = (c) => c.pic !== false && `/api/clips/picture?key=${encodeURIComponent(c.key)}`;
    const grid = () => h('div.vids', (F.hits || []).map((c) => { const have = done(c.key); return working(c.key) ? tile({ ...c, ...VID.busy.find((b) => b.key === c.key) }, { busy: true, pic: picOf(c) }) : tile(c, { pic: picOf(c), mark: have ? '✓' : '', on: have ? (slot != null ? V.clips[slot]?.id === have.id : chosen.has(have.id)) : null, go: () => have ? useClip(have.id) : take([c.key]) }); }));
    if (source === 'TikTok') {
      if (!S.tiktok) { box.append(h('p', 'For TikTok you need yt-dlp, a free program that saves videos. It comes from its own GitHub page.'), h('div', h('button.go', { onclick: guard(async (e) => { e.target.disabled = true; e.target.textContent = 'Downloading'; try { await api('clips/tiktok', {}); } finally { await refresh(); if (!gone) draw(); } }) }, 'Download yt-dlp'))); return box; }
      const allowed = (f) => okayed ? f() : toast('First tick the box: only use videos of creators who allow it.');
      const gate = (e) => { if (!okayed && !e.target.closest('.on') && !e.target.closest('button')?.querySelector('.mark')) { e.stopPropagation(); allowed(() => {}); } };
      const line = (label, placeholder, value, button, go) => { const i = h('input', { type: 'text', value: value || '', placeholder, spellcheck: false, 'aria-label': label, onkeydown: (e) => { if (e.key === 'Enter') go(i.value.trim() || i.focus()); } }); return h('div.row', h('div.grow', i), h('button.strong', { onclick: () => go(i.value.trim() || i.focus()), disabled: F.wait }, F.wait ? 'Looking' : button)); };
      box.append(pills(S.web ? ['Creator', 'Links'] : ['Hashtag', 'Creator', 'Links'], way, (v) => { way = v; F.hits = []; draw(); }), h('label.c', h('input', { type: 'checkbox', checked: okayed, onchange: (e) => { okayed = e.target.checked; } }), 'The creators of these videos allow others to use them'), ...failed);
      if (way === 'Hashtag') {
        const say = guard(async (what) => { await api('clips/hashtag', { do: what }); if (what === 'more') F.moreAt = Date.now(); watchTag(); });
        tagGrid = h('div.stack'); tagGrid.addEventListener('click', gate, true);
        tagGrid.fill = () => {
          const t = F.tag; if (!t) return;
          F.hits = t.hits;
          const waiting = t.open && Date.now() - (F.moreAt || 0) < 4000;
          tagGrid.replaceChildren(...[
            t.hits.length ? h('p.muted', `#${t.name}: ${many(t.hits.length, 'video')}. Click the ones you want. The creator's name is below each video.`) : h('p.note', !t.open ? `The TikTok window is closed. Search again to see #${t.name}.` : Date.now() - F.tagAt > 12000 ? 'No videos yet. Look at the TikTok window: it may ask you something first.' : `Opening #${t.name} in a TikTok window.`),
            t.hits.length > 0 && grid(),
            t.hits.length > 0 && h('div.row', t.open ? h('button', { onclick: () => say('more'), disabled: waiting }, waiting ? 'Looking' : 'Show more') : h('span.muted', 'The TikTok window is closed.'), t.open && h('button.plain', { onclick: () => say('close') }, 'Close the TikTok window')),
          ].filter(Boolean));
        };
        box.append(line('Hashtag', '#rainynight', F.tag?.name ? '#' + F.tag.name : '', 'Find', guard(async (q) => { if (!q) return; const r = await api('clips/hashtag', { tag: q }); F.tag = { name: r.name, open: true, hits: [] }; F.tagAt = Date.now(); F.moreAt = 0; draw(); watchTag(); })), tagGrid);
        tagGrid.fill();
        return box;
      }
      if (way === 'Links') {
        const links = (t) => allowed(guard(async () => { const r = await api('clips/links', { text: t }); toast(`${many(r.count, 'video')} on the way.`); await loadClips(); draw(); }));
        const text = h('textarea', { 'aria-label': 'Links to TikTok videos', placeholder: 'https://www.tiktok.com/@name/video/...', style: 'height:80px' }), file = h('input', { type: 'file', accept: '.txt,.json', style: 'display:none', onchange: async (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) links(await f.text()); } });
        box.append(h('label.f', 'Paste links to videos', text), h('div.row', h('button.strong', { onclick: () => links(text.value) }, 'Get these'), h('button', { onclick: () => file.click() }, 'Open a links file'), file), busyTiles.length ? h('div.vids', busyTiles) : '');
        return box;
      }
      box.append(line("TikTok creator's name", 'creator-name', F.q, 'List videos', guard(async (q) => { if (!q) return; F.q = q; F.wait = true; F.hits = []; draw(); try { F.hits = await api('clips/tiktok?' + new URLSearchParams({ who: F.q })); } finally { F.wait = false; if (!gone) draw(); } })));
      if (F.hits?.length) { const g = grid(); g.addEventListener('click', gate, true); box.append(g); } else if (busyTiles.length) box.append(h('div.vids', busyTiles));
      return box;
    }
    const keys = S.settings.keys || {};
    if (!keys[site] || F.newKey) {
      const k = h('input', { type: 'text', placeholder: 'Paste your key', spellcheck: false, 'aria-label': `${source} key`, onkeydown: (e) => { if (e.key === 'Enter') keep(); } }), keep = guard(async () => { if (!k.value.trim()) return k.focus(); setting('keys', { ...keys, [site]: k.value.trim() }); F.newKey = false; draw(); });
      box.append(h('p', `${source} is free, but it wants to know who is searching. You do this once:`), h('ol', h('li', `Open ${source} and make a free account.`), h('li', site === 'pixabay' ? 'On that page, look for your key. It is shown behind the word "key".' : 'Make an app there and copy its API key.'), h('li', 'Paste it here.')), h('div.row', h('button', { onclick: guard(async () => { const r = await api('open', { what: site }); if (!S.folder.includes('\\')) window.open(r.url); }) }, `Open ${source}`)), h('div.row', h('div.grow', k), h('button.go', { onclick: keep }, 'Save')));
      return box;
    }
    const q = h('input', { type: 'text', value: F.q || '', placeholder: 'e.g. rainy night', 'aria-label': 'What should the videos show?', onkeydown: (e) => { if (e.key === 'Enter') go(q.value); } });
    const go = guard(async (text, page = 0) => { if (!text.trim()) return q.focus(); F.q = text; F.wait = true; draw(); try { const r = await api('clips/search?' + new URLSearchParams({ site, q: THEMES[text] || text, page })); F.hits = page ? [...F.hits, ...r.filter((x) => !F.hits.some((y) => y.key === x.key))] : r; F.page = page; F.more = r.length >= 20; } catch (e) { if (/key/.test(e.message)) F.newKey = true; throw e; } finally { F.wait = false; if (!gone) draw(); } });
    box.append(h('div.row', h('div.grow', q), h('button.strong', { onclick: () => go(q.value), disabled: F.wait }, F.wait ? 'Looking' : 'Find')), h('div.pills.small', Object.keys(THEMES).map((n) => h('button', { 'aria-pressed': String(F.q === n), onclick: () => go(n) }, n))), ...failed);
    if (F.hits?.length) {
      const first = F.hits.slice(0, 6).map((c) => c.key);
      box.append(h('div.row', h('button.go', { onclick: () => { fillWhen = first; take(first); toast(`Getting ${many(first.length, 'video')}. They go behind your lyrics when they are ready.`); } }, `Use the first ${first.length}`), h('span.muted.grow', 'or pick the ones you like')), grid(), h('div.row', F.more && h('button', { onclick: () => go(F.q, F.page + 1), disabled: F.wait }, 'Show more'), h('span.muted.grow'), site === 'coverr' ? h('button.plain', { onclick: () => api('open', { what: 'coverr-home' }) }, 'Videos by Coverr') : h('span.muted', 'Videos from Pixabay')));
    } else if (F.hits && !F.wait) box.append(h('p.muted', 'Nothing found. Try other words, in English.'));
    return box;
  };
  const slotCard = () => {
    const c = V.clips[slot], v = VID.by[c.id], len = c.b * beat(), go = (d) => { slot = clamp(slot + d, 0, V.clips.length - 1); const s = segs.find((q) => q.k === slot); if (s) { A.pause(); A.currentTime = s.st + 0.01; } draw(); };
    return card(`Clip ${slot + 1} of ${V.clips.length}`, h('div.row', h('span.grow.cut', v?.name || 'This video is gone'), h('button', { disabled: !slot, 'aria-label': 'Previous clip', onclick: () => go(-1) }, '‹'), h('button', { disabled: slot === V.clips.length - 1, 'aria-label': 'Next clip', onclick: () => go(1) }, '›')),
      h('div.step', h('span.grow', 'Length'), h('button', { 'aria-label': 'Shorter', disabled: c.b <= 1, onclick: () => setClip({ b: c.b - 1 }) }, '−'), h('output', { style: 'min-width:118px' }, `${many(c.b, 'beat')}, ${len.toFixed(1)}s`), h('button', { 'aria-label': 'Longer', disabled: c.b >= 64, onclick: () => setClip({ b: c.b + 1 }) }, '+')),
      v && v.dur - len > 0.3 && range('Starts in the video at', [0, Math.floor((v.dur - len) * 10) / 10, 0.1], () => c.off || 0, (x) => { V.clips = V.clips.map((q, i) => (i === slot ? { ...q, off: x } : q)); }, (x) => x.toFixed(1) + 's'),
      h('div.row', h('button', { onclick: () => edit(() => { V.clips = [...V.clips.slice(0, slot + 1), { ...c, off: v && v.dur > 2 * len ? Math.min((c.off || 0) + len, v.dur - len) : 0 }, ...V.clips.slice(slot + 1)]; slot++; }) }, 'Add clip after'), h('button.warn', { onclick: () => edit(() => { V.clips = V.clips.filter((_, i) => i !== slot); slot = V.clips.length ? Math.min(slot, V.clips.length - 1) : null; }) }, 'Remove clip'), h('button.strong', { onclick: () => { slot = null; draw(); } }, 'Done')));
  };
  const fillCard = () => {
    const every = V.every || 4, order = [...new Set(V.clips.map((c) => c.id))].filter((id) => VID.by[id]), ids = [...chosen].filter((id) => VID.by[id]);
    const kids = V.footage ? [h('p', `"${VID.by[V.footage]?.name || 'Your video'}" plays behind the words from start to end.`), h('div', h('button', { onclick: () => edit(() => { V.footage = null; }) }, 'Use clips instead'))] : [field('Switch every', h('div.row', pills([1, 2, 4, 8, 16], every, (n) => edit(() => { V.every = n; if (order.length) fillWith(order); })), h('span.muted', every === 1 ? 'beat' : 'beats')))];
    if (ids.length) kids.push(h('div', h('button.go', { onclick: () => { edit(() => fillWith(ids)); chosen.clear(); draw(); } }, `Fill the video with ${ids.length === 1 ? 'this video' : `these ${ids.length}`}`)), ids.length === 1 && h('div', h('button', { onclick: () => { edit(() => { V.footage = ids[0]; V.clips = []; slot = null; }); chosen.clear(); draw(); } }, 'Play it once from start to end')));
    else if (!V.clips.length && !V.footage) kids.push(h('p.muted', 'Click the videos you want, then fill the video with them.'));
    if (V.clips.length) kids.push(h('p.muted', 'Pick a clip on the timeline to change it. Drag its edge to make it longer.'), h('div', h('button.warn', { onclick: () => edit(() => { V.clips = []; slot = null; }) }, 'Remove all clips')));
    return card('In your video', ...kids);
  };
  const CUTS = { Cut: 'Switches straight to the next clip', Fade: 'One clip melts into the next', Black: 'Goes dark, then the next clip lights up', Slide: 'The next clip pushes the old one away', Zoom: 'Rushes into the next clip', Blur: 'Goes out of focus and back' };
  const cutCard = () => {
    const mine = slot != null && slot > 0, now = (mine && V.clips[slot].tr) || V.cut.kind, demoCut = () => { const s = mine ? segs.find((q) => q.k === slot) : segs[1]; if (s) showOff(Math.max(0, s.st - 0.5), V.cut.len + 1); };
    return card('Transitions', h('p.muted', mine ? `Into clip ${slot + 1} only.` : 'Between all clips.'), pills(Object.keys(CUTS), now, (v) => { edit(() => { if (mine) V.clips = V.clips.map((c, i) => (i === slot ? { ...c, tr: v } : c)); else { V.cut = { ...V.cut, kind: v }; V.clips = V.clips.map(({ tr, ...c }) => c); } }); demoCut(); }), h('p.muted', CUTS[now]), now !== 'Cut' && range('Takes', [0.2, 1.2, 0.1], () => V.cut.len, (v) => { V.cut = { ...V.cut, len: v }; }, (v) => v.toFixed(1) + 's'), now !== 'Cut' && h('div', h('button', { onclick: demoCut }, 'Show it')));
  };
  const gradeCard = () => { const one = (n, k) => range(n, [0, 100, 5], () => V.grade[k] || 0, (v) => { V.grade = { ...V.grade, [k]: v }; }, (v) => (v ? v + '%' : 'Off')); return card('Look', h('p.muted', 'This goes over every clip, so videos from different places match.'), one('Darken', 'dark'), one('Blue tint', 'tint'), one('Grain', 'grain')); };
  const cameraCard = () => {
    const one = (n, k) => range(n, [0, 100, 5], () => V.grade[k] || 0, (v) => { V.grade = { ...V.grade, [k]: v }; }, (v) => (v ? v + '%' : 'Off'));
    return card('Camera', one('Handheld', 'hand'), one('VHS', 'vhs'), V.grade.vhs > 0 && h('label.c', h('input', { type: 'checkbox', checked: !!V.grade.stamp, onchange: (e) => edit(() => { V.grade = { ...V.grade, stamp: e.target.checked }; }) }), 'Show a date in the corner'), V.grade.vhs > 0 && V.grade.stamp && h('input', { type: 'text', value: V.grade.date || 'DEC 31 1998', maxLength: 20, 'aria-label': 'The date', onchange: (e) => edit(() => { V.grade = { ...V.grade, date: e.target.value.trim() }; }) }), h('p.muted', 'Makes clean clips look filmed by hand or on an old tape.'));
  };
  // -- controls of the other tabs
  const card = (title, ...kids) => h('section.card', { 'aria-label': title }, h('h2', title), ...kids);
  /** A row of choices. Each one is a value, or [value, text to show, name for screen readers]. */
  const field = (name, ...kids) => h('div.col', { style: 'gap:6px' }, h('span.muted', name), ...kids);
  /** A slider with its value next to the name. */
  const range = (name, [lo, hi, st], get, set, show = (v) => v, extra) => {
    const o = h('output.num', String(show(get())));
    return h('div.sl', h('label', h('span.t', h('span', name), o), h('input', { type: 'range', min: lo, max: hi, step: st, value: get(), 'aria-label': name, oninput: (e) => { slide(() => set(+e.target.value), 'r' + name); o.textContent = show(get()); }, onchange: () => draw() })), extra || h('span'));
  };
  const colour = (name, get, set) => { const i = h('i', { style: `background:${get()}` }), t = h('span', get()); return h('label.cpick', { title: name }, i, t, h('input', { type: 'color', value: get(), 'aria-label': name, oninput: (e) => { slide(() => set(e.target.value), 'c' + name); i.style.background = t.textContent = e.target.value; }, onchange: () => draw() })); };
  const COLOURS = [['White', '#ffffff'], ['Black', '#000000'], ['Brat green', '#8ace00'], ['Yellow', '#f7e14b'], ['Pink', '#ff7eb6'], ['Blue', '#6ec3ff']];
  const quick = (what, set) => h('div.dots', COLOURS.map(([n, c]) => h('button', { title: n, 'aria-label': `${what}: ${n}`, style: `background:${c}`, onclick: () => edit(() => set(c)) })));
  const count = (name, k, lo, hi) => h('div.step', h('span.grow', name), h('button', { 'aria-label': `${name}: fewer`, disabled: K[k] <= lo, onclick: () => edit(() => tweak({ [k]: K[k] - 1 })) }, '−'), h('output', K[k]), h('button', { 'aria-label': `${name}: more`, disabled: K[k] >= hi, onclick: () => edit(() => tweak({ [k]: K[k] + 1 })) }, '+'));

  const stylesCard = () => {
    const name = h('input.grow', { type: 'text', placeholder: 'Name this look', 'aria-label': 'Name for your style', maxLength: 40, style: 'width:auto', onkeydown: (e) => { if (e.key === 'Enter') keep(); } });
    const keep = () => {
      const n = name.value.trim(); if (!n) return name.focus();
      if (Render.LOOKS[n]) return toast('That name is taken by a style of the program. Pick another one.');
      const look = JSON.parse(JSON.stringify(K)); setting('styles', { ...saved(), [n]: look });
      edit(() => { delete V.looks[n]; V.style = n; }); toast(`Saved. "${n}" is now in every song.`);
    };
    const tile = (n, mine) => {
      const c = h('canvas', { width: 180, height: 120 }), look = lookOf(n), words = (n === 'one word' || look.max === 1 ? ['night'] : ['late', 'night', 'drive']).map((t, i) => ({ t, s: i * 0.2, e: i * 0.2 + 0.2 }));
      const demoLook = { ...look, x: 0, y: 0, size: look.size * 1.15, lines: Math.min(2, look.lines), comeIn: 'Pop', goOut: 'Cut' };
      Render.draw(c.getContext('2d'), 180, 120, 0.55, { W: words, K: demoLook, plan: Render.plan(words, { bpm: 107, offset: 0, duration: 9 }, demoLook), bpm: 107, offset: 0.5, bg: '#101010', narrow });
      return h('div', h('button.st', { 'aria-pressed': String(V.style === n), title: Render.STYLES[n] || 'Your own style', onclick: () => edit(() => { V.style = n; }) }, c, n), mine && h('button.x', { 'aria-label': `Remove the style ${n}`, title: 'Remove this style', onclick: () => ask(`Remove "${n}"?`, 'Songs that use this style now keep their look.', 'Remove', () => { const all = { ...saved() }; if (V.style === n && !V.looks[n]) edit(() => { V.looks[n] = lookOf(n); }); delete all[n]; setting('styles', all); draw(); }) }, '×'));
    };
    const own = [...new Set([...Object.keys(saved()), ...(Render.LOOKS[V.style] ? [] : [V.style])])];
    return card('Styles', h('div.styles', Object.keys(Render.LOOKS).map((n) => tile(n, false)), own.map((n) => tile(n, n in saved()))), h('div.row', name, h('button.strong', { onclick: keep }, 'Save this look')),
      V.looks[V.style] && (Render.LOOKS[V.style] || saved()[V.style]) && h('div', h('button', { onclick: () => edit(() => { delete V.looks[V.style]; }) }, 'Undo my changes to this style')));
  };
  const layoutCard = () => card('Layout', count('Lines on screen', 'lines', 1, 6), count('Most words on screen', 'max', 1, 16), h('p.muted', K.x || K.y ? 'You moved the words.' : 'Drag the words on the video to move them.'), (K.x || K.y) && h('div', h('button', { onclick: () => edit(() => tweak({ x: 0, y: 0 })) }, 'Put them back')));
  let allFonts = null, fontFind = '';
  const textCard = () => {
    const al = { Left: 'M2 3h16M2 7.7h10M2 12.3h16M2 17h10', Centre: 'M2 3h16M5 7.7h10M2 12.3h16M5 17h10', Right: 'M2 3h16M8 7.7h10M2 12.3h16M8 17h10', Justify: 'M2 3h16M2 7.7h16M2 12.3h16M2 17h16' };
    const fam = (f) => `font-family:"${f.replace(/["\\;]/g, '')}",Archivo,sans-serif`;
    const open = guard(async () => { fontsOpen = !fontsOpen; fontFind = ''; allFonts ||= await api('fonts'); draw(); $('.fontfind', root)?.focus(); });
    const list = h('div.fonts'), sample = (W[sel]?.t && W.slice(sel, sel + 3).map((w) => w.t).join(' ')) || 'late night on the road';
    const fill = () => { const q = fontFind.trim().toLowerCase(), use = (f) => () => { fontsOpen = false; edit(() => tweak({ font: f })); if (!fontsOpen) draw(); }, hit = (allFonts || []).filter((f) => f.toLowerCase().includes(q)); list.replaceChildren(...(q ? [] : [h('button', { 'aria-pressed': String(!K.font), onclick: use('') }, h('span', { style: `font-family:${Render.fontOf({ ...K, font: '' }).fam}` }, sample), h('small', 'The font of this style'))]), ...hit.map((f) => h('button', { 'aria-pressed': String(K.font === f), onclick: use(f) }, h('span', { style: fam(f) }, sample), h('small', f)))); if (!hit.length) list.append(h('p.muted', { style: 'padding:8px' }, 'No font with that name.')); };
    if (fontsOpen) fill();
    return card('Text', field('Font', h('button.fontbtn', { 'aria-expanded': String(fontsOpen), onclick: open }, h('span.cut', { style: K.font ? fam(K.font) : `font-family:${Render.fontOf(K).fam}` }, K.font || 'The font of this style'), h('span', fontsOpen ? '▴' : '▾')), fontsOpen && h('input.fontfind', { type: 'text', placeholder: 'Search your fonts', 'aria-label': 'Search your fonts', oninput: (e) => { fontFind = e.target.value; fill(); } }) || '', fontsOpen && list || ''),
      field('Letters', pills([['As typed', 'As typed'], ['ABC', 'ABC', 'All uppercase'], ['abc', 'abc', 'All lowercase'], ['Abc', 'Abc', 'Capital at the start of each word']], Render.caseOf(K), (v) => edit(() => tweak({ tcase: v })))),
      field('Align', pills(Object.entries(al).map(([n, d]) => [n, svg(d, 20), n]), Render.alignOf(K), (v) => edit(() => tweak({ align: v })))),
      range('Size', [0.3, 2.5, 0.05], () => K.size, (v) => tweak({ size: v }), (v) => Math.round(v * 100) + '%', colour('Colour of the text', () => K.col, (c) => tweak({ col: c }))), quick('Text', (c) => tweak({ col: c })),
      range('Outline', [0, 10, 1], () => K.out, (v) => tweak({ out: v }), (v) => v || 'Off', colour('Colour of the outline', () => K.outC, (c) => tweak({ outC: c }))),
      range('Space between letters', [-10, 50, 1], () => K.ls, (v) => tweak({ ls: v }), (v) => v, h('button', { style: 'height:40px', disabled: !K.ls, onclick: () => edit(() => tweak({ ls: 0 })) }, 'Reset')));
  };
  const lookCard = () => card('Look of the text', field('Text effect', pills(['Off', 'Pixelated', 'Compressed', 'Blurry'], K.fx, (v) => edit(() => tweak({ fx: v })))),
    K.fx !== 'Off' && range('Strength', [1, 10, 1], () => K.fxN, (v) => tweak({ fxN: v })),
    range('Glow', [0, 10, 1], () => K.glow, (v) => tweak({ glow: v }), (v) => v || 'Off', colour('Colour of the glow', () => K.glowC || K.col, (c) => tweak({ glowC: c }))),
    range('Shadow', [0, 10, 1], () => K.shade, (v) => tweak({ shade: v }), (v) => v || 'Off'));
  const moveCard = () => {
    const show = (end) => { const q = here(); if (q) end ? showOff(Math.max(0, q.to - 0.9), 1.1) : showOff(Math.max(0, q.from - 0.1), Math.min(2.4, q.to - q.from + 0.2)); };
    return card('Movement', field('Appear', pills(['Pop', 'Fade', 'Slide up', 'Zoom in', 'Drop'], K.comeIn, (v) => { edit(() => tweak({ comeIn: v })); show(false); })), field('Disappear', pills(['Cut', 'Fade', 'Slide up', 'Zoom out'], K.goOut, (v) => { edit(() => tweak({ goOut: v })); show(true); })),
      (K.comeIn !== 'Pop' || K.goOut !== 'Cut') && range('Takes', [0.1, 0.8, 0.05], () => K.moveT, (v) => tweak({ moveT: v }), (v) => v.toFixed(2) + 's'),
      h('p.muted', Render.together(K) ? 'In this style, all the words on screen move together.' : 'Words that are sung very fast move faster, so you can always read them.'));
  };
  const shapeCard = () => card('Shape', pills([['Square', 'Square'], ['Tall', 'Tall, for the whole phone']], V.shape, (v) => edit(() => { V.shape = v; })), h('h2', { style: 'margin-top:6px' }, 'Background'), h('div.row', colour('Colour of the background', () => V.bg, (c) => { V.bg = c; }), quick('Background', (c) => { V.bg = c; })), h('p.muted', 'You see this colour where there is no clip.'));
  const beatCard = () => {
    const P = V.pulse, on = P.Flash || P.Zoom || P.Shake;
    return card('Beat effects', field('On the beat', h('div.pills', ['Flash', 'Zoom', 'Shake'].map((n) => h('button', { 'aria-pressed': String(!!P[n]), onclick: () => { edit(() => { V.pulse = { ...V.pulse, [n]: !P[n] }; }); if (!P[n]) { const q = here(); if (q) showOff(q.from, 2.4); } } }, n)))),
      on && range('Strength', [1, 10, 1], () => V.pulse.n, (v) => { V.pulse = { ...V.pulse, n: v }; }), on && field('Every', h('div.row', pills([1, 2, 4, 8], P.every, (v) => edit(() => { V.pulse = { ...V.pulse, every: v }; })), h('span.muted', P.every === 1 ? 'beat' : 'beats'))),
      P.Flash && h('p.note', 'Flashing can bother some viewers, so there are never more than three flashes a second. Consider a warning in your caption.'));
  };
  const fxCard = () => {
    const w = W[sel]; if (!w) return h('span');
    const aim = multi ? [...picks].filter((i) => i < W.length) : [sel], lead = W[aim[0]], dress = (f, light, tag) => (light ? slide : edit)(() => aim.forEach((i) => { W[i] = JSON.parse(JSON.stringify({ ...W[i], ...f(W[i]) })); }), tag);
    const has = (n) => aim.length > 0 && aim.every((i) => W[i].fx?.[n]), any = aim.some((i) => dressed(W[i])), same = W.map((q, i) => i).filter((i) => W[i].t.toLowerCase() === w.t.toLowerCase());
    const kids = [h('div.row', h('span.grow.cut', multi ? (aim.length ? many(aim.length, 'word') + ' picked' : 'Pick words in the list') : `For "${w.t}"`), h('button.toggle', { 'aria-pressed': String(multi), style: 'height:38px', onclick: () => { multi = !multi; picks = new Set(multi ? [sel] : []); draw(); } }, 'Pick several'))];
    if (aim.length) {
      kids.push(h('div.pills', Object.entries(FX).map(([n, what]) => h('button.wfx', { 'aria-pressed': String(has(n)), title: what, onclick: () => { const on = !has(n); dress((q) => ({ fx: { ...q.fx, [n]: on || undefined }, n: q.n || 5 })); if (on) { const i = Math.min(...aim); showOff(Math.max(0, W[i].s - 0.15), 1.4); } } }, svg(ICON[n][0], 14, 12, ICON[n][1]), n))));
      const get = (k, d) => lead[k] || d;
      if (lead.fx && Object.values(lead.fx).some(Boolean)) kids.push(range2('Strength', [1, 10, 1], get('n', 5), (v) => dress(() => ({ n: v }), true, 'wn')));
      if (lead.fx?.Flicker) kids.push(range2('Flicker speed', [1, 15, 1], get('sp', 15), (v) => dress(() => ({ sp: v }), true, 'wsp')));
      kids.push(range2('Size', [50, 200, 5], Math.round(get('z', 1) * 100), (v) => dress(() => ({ z: v === 100 ? undefined : v / 100 }), true, 'wz'), (v) => v + '%', colour('Colour of this word', () => W[aim[0]].c || K.col, (c) => aim.forEach((i) => { W[i] = { ...W[i], c }; }))));
      if (any) kids.push(h('div.row', h('button', { onclick: () => dress(() => ({ fx: undefined, n: undefined, sp: undefined, c: undefined, z: undefined })) }, 'Clear'), !multi && same.length > 1 && h('button', { onclick: () => edit(() => { const { fx, n, sp, c, z } = W[sel]; same.forEach((i) => { W[i] = JSON.parse(JSON.stringify({ ...W[i], fx, n, sp, c, z })); }); }) }, `Use on every "${w.t}" (${same.length})`)));
    }
    return card('Effects on words', ...kids);
  };
  /** Like range, for values that are set on several words at once. */
  const range2 = (name, lim, v0, set, show, extra) => { let v = v0; return range(name, lim, () => v, (x) => { v = x; set2(x); }, show, extra); function set2(x) { set(x); } };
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
  const WY = 28, WH = 54, CH = 46;
  const clipSpot = (px, py) => { if (V.footage || !segs.length || py < view().h - CH - 6) return null; const t = left + px / zoom, i = segs.findIndex((s) => t >= s.st && t < s.en); if (i < 0) return null; return { i, edge: (segs[i].en - t) * zoom < 9 && !segs[i].again }; };
  const spot = (px, py) => { if (py < WY || py > WY + WH) return null; const t = left + px / zoom; for (let i = Math.max(0, wordAt(t) - 1); i < W.length && W[i].s - 0.05 < t; i++) { const a = (W[i].s - left) * zoom, b = (W[i].e - left) * zoom; if (px >= a - 2 && px <= b + 2) { const e = Math.min(9, (b - a) / 3); return { i, part: px < a + e ? 'start' : px > b - e ? 'end' : 'all' }; } } return null; };
  const wireCanvas = () => {
    const c = el.canvas;
    c.onpointerdown = (e) => {
      const v = view(), px = e.clientX - v.x, py = e.clientY - v.y, s = spot(px, py);
      if (tapping) return;
      c.setPointerCapture(e.pointerId);
      const cs = clipSpot(px, py);
      if (cs) { const q = segs[cs.i]; grab = { clip: q.k, edge: cs.edge, x: px, b: V.clips[q.k].b, before: snap(), moved: false }; if (slot !== q.k || tab !== 'Clips') { slot = q.k; tab = 'Clips'; subNow.Clips = 'In the video'; } if (!cs.edge) { stopAt = null; demo = null; A.currentTime = clamp(left + px / zoom, 0, song.duration); } draw(); return; }
      grab = s && !busyJob ? { ...s, x: px, before: snap(), s: W[s.i].s, e: W[s.i].e, moved: false, last: 0 } : { seek: true };
      if (s) { sel = s.i; draw(); } else if (!s) { stopAt = null; A.currentTime = clamp(left + px / zoom, 0, song.duration); }
    };
    c.onpointermove = (e) => {
      const v = view(), px = e.clientX - v.x, py = e.clientY - v.y;
      if (!grab) { const q = clipSpot(px, py); if (q) { c.style.cursor = q.edge ? 'ew-resize' : 'pointer'; return; } const s = spot(px, py); c.style.cursor = !s ? 'pointer' : s.part === 'all' ? 'grab' : 'ew-resize'; return; }
      if (grab.clip != null) { if (!grab.edge) return; const b = clamp(Math.round(grab.b + (px - grab.x) / zoom / beat()), 1, 64); if (b !== V.clips[grab.clip].b) { grab.moved = true; V.clips = V.clips.map((q, i) => (i === grab.clip ? { ...q, b } : q)); replan(); } return; }
      if (grab.seek) { A.currentTime = clamp(left + px / zoom, 0, song.duration); return; }
      const d = (px - grab.x) / zoom, w = W[grab.i];
      if (!grab.moved && Math.abs(px - grab.x) < 3) return;
      grab.moved = true;
      W = JSON.parse(grab.before).W;
      if (grab.part === 'all') move(grab.i, d);
      else if (grab.part === 'start') { W[grab.i].s = Math.min(grab.s + d, grab.e - 0.03); fixTimes(grab.i); }
      else { W[grab.i].e = grab.e + d; fixTimes(grab.i); }
      replan();
    };
    c.onpointerup = c.onpointercancel = () => {
      const g = grab; grab = null;
      if (!g || g.seek) return;
      if (g.moved) { undo.push(g.before); redo = []; lastTag = ''; changed(); draw(); } else if (g.clip == null) select(g.i);
    };
    c.onwheel = (e) => { e.preventDefault(); if (e.ctrlKey) setZoom(zoom * (e.deltaY < 0 ? 1.15 : 1 / 1.15)); else { left = clampLeft(left + (e.deltaX || e.deltaY) / zoom, view().w); follow = false; } };
  };
  const css = (k) => getComputedStyle(document.documentElement).getPropertyValue(k);
  let colours = null, tint = '';
  const drawTime = (t) => {
    if (!el.canvas.isConnected) return;
    const c = el.canvas, v = view(), dpr = devicePixelRatio || 1;
    if (c.width !== Math.round(v.w * dpr) || c.height !== Math.round(v.h * dpr)) { c.width = Math.round(v.w * dpr); c.height = Math.round(v.h * dpr); }
    if (tint !== S.settings.tint) { tint = S.settings.tint; colours = Object.fromEntries(['well', 'word', 'wave', 'edge', 'ink', 'bg', 'live', 'muted', 'raise'].map((k) => [k, css('--' + k)])); }
    const K2 = colours;
    G ||= c.getContext('2d');
    G.setTransform(dpr, 0, 0, dpr, 0, 0);
    G.fillStyle = K2.well; G.fillRect(0, 0, v.w, v.h);
    const end = left + v.w / zoom;
    // beats
    const b = 60 / song.bpm; let n = Math.ceil((left - song.offset) / b);
    if (b * zoom > 7) for (; n * b + song.offset < end; n++) { const x = (n * b + song.offset - left) * zoom; G.fillStyle = K2.edge; G.globalAlpha = ((n % 4) + 4) % 4 === 0 ? 0.9 : 0.4; G.fillRect(x, 22, 1, v.h - 22); }
    G.globalAlpha = 1;
    // seconds
    G.fillStyle = K2.muted; G.font = '12px Archivo, sans-serif'; G.textBaseline = 'middle';
    const gap = [1, 2, 5, 10, 30, 60].find((g) => g * zoom > 60) || 120;
    for (let s = Math.ceil(left / gap) * gap; s < end; s += gap) G.fillText(mmss(s), (s - left) * zoom + 4, 12);
    // waveform
    const strip = segs.length ? CH + 6 : 0, y0 = WY + WH + (v.h - strip - WY - WH) / 2, amp = Math.max(6, (v.h - strip - WY - WH) / 2 - 5);
    G.fillStyle = K2.wave; G.beginPath();
    for (let x = 0; x < v.w; x += 2) { const a = Math.floor((left + x / zoom) * 100), z = Math.max(a + 1, Math.ceil((left + (x + 2) / zoom) * 100)); let m = 0; for (let k = a; k < z && k < peaks.length; k++) m = Math.max(m, peaks[k]); const q = Math.max(1, (m / 255) * amp); G.rect(x, y0 - q, 1.4, q * 2); }
    G.fill();
    // clips
    for (const s of segs) { if (s.en < left || s.st > end) continue; const x = (Math.max(0, s.st) - left) * zoom, wd = (Math.min(s.en, song.duration) - Math.max(0, s.st)) * zoom - 1.5, y = v.h - CH - 3, on = slot === s.k && !V.footage, im = thumb(s.id); if (wd < 1) continue; G.save(); G.beginPath(); G.roundRect(x, y, wd, CH, 5); G.clip(); G.fillStyle = K2.word; G.fillRect(x, y, wd, CH); if (im) { const iw = CH * 1.5, r2 = Math.max(iw / im.naturalWidth, CH / im.naturalHeight), sw = iw / r2, sh = CH / r2; for (let q = Math.max(0, Math.floor((-x) / iw)) * iw; q < wd && x + q < v.w; q += iw) G.drawImage(im, (im.naturalWidth - sw) / 2, (im.naturalHeight - sh) / 2, sw, sh, x + q, y, iw, CH); } if (s.again) { G.fillStyle = '#0008'; G.fillRect(x, y, wd, CH); } G.restore(); if (s.tr !== 'Cut') { G.fillStyle = '#f2b35b'; G.beginPath(); G.moveTo(x, y); G.lineTo(x + 9, y); G.lineTo(x, y + 9); G.fill(); } if (on) { G.strokeStyle = '#f2b35b'; G.lineWidth = 3; G.beginPath(); G.roundRect(x + 1.5, y + 1.5, wd - 3, CH - 3, 4); G.stroke(); } }
    // words
    G.font = '600 14px Archivo, sans-serif';
    for (let i = Math.max(0, wordAt(left) - 1); i < W.length && W[i].s < end; i++) {
      const w = W[i], x = (w.s - left) * zoom, wd = Math.max(3, (w.e - w.s) * zoom - 1.5), on = i === sel;
      G.fillStyle = on ? K2.ink : i === nowI ? K2.live : K2.word; G.beginPath(); G.roundRect(x, WY, wd, WH, 5); G.fill();
      if (wd > 16 && dressed(w)) { let q = x + 6; const list = [...Object.keys(FX).filter((f) => w.fx?.[f]), ...(w.c ? ['Colour'] : []), ...((w.z || 1) !== 1 ? ['Size'] : [])]; for (const f of list) { if (q + 11 > x + wd) break; const [d, fill] = ICON[f]; G.save(); G.translate(q, WY + 5); G.strokeStyle = G.fillStyle = f === 'Colour' ? w.c : on ? K2.bg : '#f2b35b'; G.lineWidth = 1.6; fill ? G.fill(new Path2D(d)) : G.stroke(new Path2D(d)); G.restore(); q += 15; } }
      if (w.nl && !on) { G.fillStyle = '#f2b35b'; G.fillRect(x, WY + 6, 2, WH - 12); }
      if (wd > 14) { G.save(); G.beginPath(); G.rect(x, WY, wd - 3, WH); G.clip(); G.fillStyle = on ? (w.bad ? '#a02c17' : K2.bg) : w.bad ? '#ffab9b' : '#fff'; G.fillText(w.t, x + 7, WY + WH / 2); G.restore(); }
      else if (w.bad) { G.fillStyle = '#ffab9b'; G.fillRect(x, WY + WH - 4, wd, 3); }
    }
    if (V.trim) { const [a, z] = V.trim; G.fillStyle = '#000000a0'; G.fillRect(0, 0, (a - left) * zoom, v.h); G.fillRect((z - left) * zoom, 0, Math.max(0, v.w - (z - left) * zoom), v.h); G.fillStyle = K2.ink; G.fillRect((a - left) * zoom - 1, 0, 2, v.h); G.fillRect((z - left) * zoom - 1, 0, 2, v.h); }
    G.fillStyle = '#f2b35b'; G.fillRect((t - left) * zoom - 1, 0, 2, v.h);
  };

  // -- preview
  let drawn = '', gone = false;
  const project = () => ({ W: tapping ? W.slice(0, tapping.i) : W, K, plan: tapping ? Render.plan(W.slice(0, tapping.i), { bpm: song.bpm, offset: 0, duration: song.duration }, K) : pl, pulse: V.pulse, bpm: song.bpm, offset: song.offset, bg: V.bg, narrow, view: V, segs });
  const drawStage = (t) => {
    const i = tapping ? Math.min(wordAt(t), tapping.i - 1) : wordAt(t);
    if (i !== nowI) { nowI = i; $('.w.now', root)?.classList.remove('now'); const b = i >= 0 && t < W[i].e + 0.3 && $(`.w[data-i="${i}"]`, root); if (b) { b.classList.add('now'); if (!A.paused) b.scrollIntoView({ block: 'nearest' }); } }
    const c = el.cv, tall = V.shape === 'Tall', ar = tall ? 9 / 16 : 1;
    el.stage.style.setProperty('--ar', ar);
    const w = Math.max(2, Math.min(1080, Math.round(el.stage.clientWidth * (devicePixelRatio || 1)))), hh = Math.round(w / ar), key = `${t}|${ver}|${w}|${hh}|${guide}|${tapping?.i}`; if (segs.length && A.paused && !demo) vids.forEach((v) => { if (!v.paused) v.pause(); });
    if (key === drawn) return;
    drawn = key;
    if (c.width !== w || c.height !== hh) { c.width = w; c.height = hh; }
    const pr = project(); pr.media = media(t); Render.draw(c.getContext('2d'), w, hh, t, pr);
    const g = `${guide}${tall}`;
    if (el.guide.dataset.g !== g) { el.guide.dataset.g = g; el.guide.replaceChildren(...(!guide ? [] : tall ? [h('div', { style: 'left:0;right:0;top:0;height:7%' }, 'Tabs'), h('div', { style: 'left:0;right:0;bottom:0;height:20%' }, 'Caption and sound'), h('div', { style: 'right:0;width:13%;top:43%;bottom:20%' }, 'Buttons')] : [h('div', { style: 'right:0;width:13%;top:39%;bottom:0' }, 'Buttons')])); }
  };
  /** Shows a short moment without sound, to see how something moves. */
  const showOff = (from, len) => { A.pause(); demo = { from, to: from + len, t0: performance.now(), t: from }; };
  const here = () => { const t = A.currentTime; return Render.screenAt(pl, t) || pl.list.find((q) => q.from >= t) || pl.list[pl.list.length - 1]; };
  const wireStage = () => {
    let d = null;
    el.stage.onpointerdown = (e) => { if (tapping) return; el.stage.setPointerCapture(e.pointerId); d = { x: e.clientX, y: e.clientY, kx: K.x, ky: K.y, before: snap(), on: false }; };
    el.stage.onpointermove = (e) => {
      if (!d) return;
      const w = el.stage.clientWidth, hh = el.stage.clientHeight;
      if (!d.on && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 4) return;
      d.on = true;
      let x = clamp(d.kx + (e.clientX - d.x) / w, -0.45, 0.45), y = clamp(d.ky + (e.clientY - d.y) / hh, -0.6, 0.6);
      if (Math.abs(x) < 0.015) x = 0; if (Math.abs(y) < 0.015) y = 0;
      el.grid.className = 'lines' + (x ? '' : ' x') + (y ? '' : ' y');
      tweak({ x: +x.toFixed(4), y: +y.toFixed(4) }); replan();
    };
    el.stage.onpointerup = el.stage.onpointercancel = () => { el.grid.className = 'lines'; if (d?.on && d.before !== snap()) { undo.push(d.before); redo = []; lastTag = ''; changed(); draw(); } else if (d && !d.on) play(); d = null; };
  };
  const nudgeText = (e) => { const v = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (!v) return; e.preventDefault(); slide(() => tweak({ x: clamp(+(K.x + v[0] * 0.01).toFixed(4), -0.45, 0.45), y: clamp(+(K.y + v[1] * 0.01).toFixed(4), -0.6, 0.6) }), 'nudge'); };

  // -- saving the video
  const sizeOf = (o) => { const a = o.res, tall = V.shape === 'Tall'; return [a, tall ? Math.round((a * 16) / 9 / 2) * 2 : a]; };
  /** Draws every picture and sends it to the program. Gives back where the file is. */
  const record = async (o, say, stopped) => {
    const [w, hh] = sizeOf(o), [a, b] = part(), n = Math.max(1, Math.round((b - a) * o.fps)), mode = o.kind === 'Full video' ? 'full' : o.back === 'Green' ? 'green' : 'alpha';
    const c = document.createElement('canvas'); c.width = w; c.height = hh;
    const x = c.getContext('2d', { willReadFrequently: true }), t0 = performance.now(), p = project(), feed = mode === 'full' && segs.length ? frameFeed(w, hh, o.fps, a, b) : null; if (feed) p.media = feed.get;
    try {
      await api(`songs/${id}/export`, { w, h: hh, fps: o.fps, start: a, end: b, kind: mode });
      let sent = Promise.resolve();
      for (let k = 0; k < n; k++) {
        if (stopped()) throw null;
        if (feed) await feed.ready(k);
        Render.draw(x, w, hh, a + k / o.fps, p, mode);
        const data = x.getImageData(0, 0, w, hh).data;
        await sent; // the next picture is drawn while this one is on its way
        sent = api('export/frame', new Blob([data])); sent.catch(() => {});
        if (k % 5 === 0) { const s = ((performance.now() - t0) / 1000 / (k + 1)) * (n - k); say(k / n, `${Math.floor((k / n) * 100)}%${k > 15 ? `, about ${s > 90 ? Math.round(s / 60) + ' minutes' : Math.max(1, Math.round(s)) + ' seconds'} left` : ''}`); await new Promise((q) => setTimeout(q)); }
      }
      await sent; say(1, 'Finishing the file');
      return await api('export/done', {});
    } catch (e) {
      await api('export', undefined, 'DELETE').catch(() => {});
      throw e;
    } finally { feed?.close(); }
  };
  const exportDialog = () => {
    if (!W.length) return toast('Add some words first.');
    A.pause(); demo = null;
    const o = { res: 1080, fps: 30, kind: 'Full video', back: 'Transparent', ...(S.settings.save || {}) };
    let busy = false, stop = false;
    const box = h('div.col', { style: 'gap:16px' });
    const row = (name, list, k) => h('div.col', { style: 'gap:6px' }, h('span.muted', name), pills(list, o[k], (v) => { o[k] = v; setting('save', o); form(); }));
    const size = () => sizeOf(o);
    const form = () => {
      const [w, hh] = size(), [a, b] = part(), text = o.kind === 'Text only';
      box.replaceChildren(row('What to save', ['Full video', 'Text only'], 'kind'), text && row('Behind the text', ['Transparent', 'Green'], 'back') || '', row('Resolution', [[720, '720p'], [1080, '1080p'], [1440, '1440p'], [2160, '4K']], 'res'), row('Frames per second', [24, 30, 60], 'fps'),
        h('p.num', `${w} × ${hh}, ${o.fps} frames per second, ${(b - a).toFixed(1)} seconds`),
        h('p.muted', text ? (o.back === 'Transparent' ? 'Words only, no sound. Lay it over any video in your editing program.' : 'For programs that show black instead of see-through. Remove the green there.') : o.res === 1080 ? 'A good choice for TikTok.' : o.res > 1080 ? (S.web ? 'This can take hours on a homelab.' : 'Takes longer to save and makes a bigger file.') : 'Quick to save, good for a test.'),
        h('div.row', S.saver ? h('button.go', { onclick: save }, S.web ? 'Make the video' : text && o.back === 'Transparent' ? 'Save MOV' : 'Save MP4') : h('button.go', { onclick: fetchSaver }, `Download the video saver, ${gb(S.sizes.video)}`), h('button', { onclick: () => d.close() }, 'Close')), !S.saver && h('p.muted', 'You need this once. After that, saving works offline.') || '');
    };
    const wait = (title) => { const n = h('p.num', 'Starting'), i = h('i'); box.replaceChildren(h('b', title), h('div.bar', i), n, h('div.row', h('button', { onclick: () => { stop = true; } }, 'Cancel'))); return (f, txt) => { i.style.width = f * 100 + '%'; n.textContent = txt; }; };
    const fetchSaver = guard(async () => { busy = true; const say = wait('Downloading the video saver'); try { await getSaver(say, () => stop || gone); } finally { busy = false; stop = false; if (box.isConnected) form(); } });
    const save = guard(async () => {
      busy = true; await flush();
      if (S.web) { busy = false; await api(`songs/${id}/make`, o); d.close(); return videosDialog(); }
      try {
        const f = await record(o, wait('Saving your video'), () => stop || gone);
        busy = false;
        box.replaceChildren(h('b', 'Your video is saved.'), h('p', { style: 'overflow-wrap:anywhere;user-select:text' }, f.path), h('div.row', h('button.go', { onclick: () => api('show-video', {}).catch(toast) }, 'Open the folder'), h('button', { onclick: () => d.close() }, 'Close')));
      } catch (e) {
        busy = false; if (box.isConnected) form(); stop = false;
        if (e) throw e; else if (!gone) toast('Stopped. No video was saved.');
      }
    });
    const d = dialog('Export video', box, { onclose: () => !busy });
    form();
  };

  const loop = () => {
    raf = requestAnimationFrame(loop);
    if (demo) { demo.t = demo.from + (performance.now() - demo.t0) / 1000; if (demo.t > demo.to) demo = null; }
    const t = demo ? demo.t : A.currentTime;
    if (!A.paused && V.trim && stopAt == null && t >= V.trim[1]) { A.pause(); A.currentTime = V.trim[1]; }
    if (stopAt != null && t >= stopAt) { A.pause(); stopAt = null; }
    if (!A.paused) { const w = view().w; follow = true; if (t > left + (w * 0.8) / zoom || t < left) left = clampLeft(t - (w * 0.2) / zoom, w); }
    // Before the song has played, the phone shows the first words instead of an empty picture.
    const rest = PHONE.matches && !demo && !tapping && A.paused && t < 0.02 && pl?.list[0];
    drawStage(rest ? Math.max(0, rest.to - 0.05) : t); drawTime(t);
    if (document.activeElement !== el.seek || !A.paused) el.seek.value = t;
    const [pa, pb] = part(), c = `${mmss(t)}.${Math.floor((t % 1) * 10)} / ${V.trim ? `${(pb - pa).toFixed(1)}s video` : mmss(song.duration)}`; if (el.clock.textContent !== c) el.clock.textContent = c;
  };
  const keys = (e) => {
    if (closeTop) return;
    if (e.target === el.stage && e.key.startsWith('Arrow')) return;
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
  me.leave = () => { gone = true; clearTimeout(clipT); clearTimeout(tagT); if (found.TikTok.tag?.open) api('clips/hashtag', { do: 'close' }).catch(() => {}); vids.forEach((v) => { v.pause(); v.removeAttribute('src'); }); vids.clear(); cancelAnimationFrame(raf); clearTimeout(jobT); flush(); A.pause(); A.onerror = null; A.removeAttribute('src'); A.load(); window.removeEventListener('keydown', keys); window.removeEventListener('keyup', keyup); window.removeEventListener('pagehide', flush); };

  me.record = record;
  me.ready = guard(async () => {
    try { [song, peaks] = await Promise.all([api('songs/' + id), api(`songs/${id}/peaks`)]); } catch (e) { show(songsScreen); throw e; }
    if (screen !== me) return;
    W = song.words || []; ui = { ...ui, ...(song.ui || {}) };
    V = { style: 'brat style', looks: {}, shape: 'Square', bg: '#0b0b0b', pulse: { Flash: false, Zoom: false, Shake: false, n: 5, every: 2 }, trim: null, clips: [], footage: null, every: 4, cut: { kind: 'Cut', len: 0.4 }, grade: {}, ...(song.view || {}) };
    if (!song.view && ui.max) V.looks['brat style'] = { ...Render.LOOKS['brat style'], max: ui.max, lines: ui.lines || 3 };
    delete ui.max; delete ui.lines; song.bpm = +song.bpm || 120; song.offset = +song.offset || 0;
    A.src = `/api/songs/${id}/audio`; A.volume = clamp(S.settings.volume ?? 0.8, 0, 1); A.preservesPitch = true;
    build(); draw(); loop(); await loadClips();
    if (say) toast(say);
    if ((await api('job')).running) watch();
  })();
  return me;
}

// ---------- on the homelab
/** The homelab opens this page itself, in a hidden browser, to make a video. */
async function makeVideo(id, o, turn) {
  const tell = (v) => api('make', { id: turn, ...v }).catch(() => {});
  let at = 0;
  try {
    const me = screen = editorScreen(id);
    await me.ready;
    const f = await me.record({ res: 1080, fps: 30, kind: 'Full video', back: 'Transparent', ...o }, (pct, note) => { if (Date.now() - at > 400 || pct === 1) { at = Date.now(); tell({ pct, note }); } }, () => false);
    await tell({ file: f.file });
  } catch (e) { await tell({ error: e?.message || 'Making the video stopped early.' }); }
}
/** The video that is being made, and the ones that are done. */
function videosDialog() {
  let timer, all = [], kept = null;
  const top = h('div.col'), list = h('div.col'), d = dialog('Saved videos', [top, list, h('div', h('button', { onclick: () => d.close() }, 'Close'))]);
  const link = (n, keep) => `/api/videos/${encodeURIComponent(n)}${keep ? '?keep' : ''}`;
  /** Phones only put a video in Photos through the share menu, and only on an https address. */
  const share = async (n) => {
    if (!navigator.canShare) { const a = h('a', { href: link(n, true), download: n }); document.body.append(a); a.click(); a.remove(); return; }
    if (kept?.name !== n) { toast('Getting the video. Tap once more when it is here.'); kept = { name: n, file: null }; const b = await (await fetch(link(n))).blob(); kept = { name: n, file: new File([b], n, { type: b.type || 'video/mp4' }) }; toast('Ready. Tap "Save" again.'); return; }
    if (kept.file && navigator.canShare({ files: [kept.file] })) await navigator.share({ files: [kept.file] }).catch((e) => { if (e.name !== 'AbortError') throw e; });
  };
  const draw = (m) => {
    top.replaceChildren(...(m.running ? [h('b', `Making "${m.name}"`), h('div.bar', h('i', { style: `width:${m.pct * 100}%` })), h('p.num', m.note), h('p.muted', 'You can close this page. Your homelab goes on.'), h('div', h('button', { onclick: guard(async () => { await api('make', undefined, 'DELETE'); tick(); }) }, 'Cancel'))] : m.error ? [h('p.note', m.error)] : []));
    list.replaceChildren(...(all.length ? all.map((v) => h('div.video', h('a.grow', { href: link(v.name), target: '_blank', rel: 'noopener' }, h('b.cut', v.name), h('small.muted', `${gb(v.size)}, ${new Date(v.when * 1000).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}`)), h('button.strong', { onclick: guard(() => share(v.name)) }, 'Save'), h('button.plain', { 'aria-label': `Delete ${v.name}`, onclick: () => ask(`Delete "${v.name}"?`, "You can't undo this. The song stays.", 'Delete', guard(async () => { await api('videos/' + encodeURIComponent(v.name), undefined, 'DELETE'); videosDialog(); })) }, '×'))) : m.running ? [] : [h('p.muted', 'No videos yet. Open a song and press Export.')]));
  };
  const tick = guard(async () => { clearTimeout(timer); const [m, v] = await Promise.all([api('make'), api('videos')]); if (!d.box.isConnected) return; all = v; draw(m); if (m.running) timer = setTimeout(tick, 1000); });
  tick();
}

// ---------- start
/** Real Arial Narrow is on most PCs. Without it, normal letters are squeezed. */
const hasNarrow = () => { const c = document.createElement('canvas').getContext('2d'); const w = (f) => { c.font = `40px ${f}`; return c.measureText('late night on the road').width; }; return Math.abs(w("'Arial Narrow', monospace") - w('monospace')) > 1 && w("'Arial Narrow', monospace") < w("Arimo, Arial") * 0.9; };
(async () => {
  try { await Promise.all([...['Arimo', 'Anton', "'Courier Prime'", '500 40px Archivo', '600 40px Archivo', '700 40px Archivo'].map((f) => document.fonts.load(f.includes('px') ? f : `40px ${f}`)), refresh()]); } catch (e) { $('#app').replaceChildren(h('p', { style: 'padding:40px' }, `The program could not start: ${e.message}`)); return; }
  narrow = hasNarrow(); document.documentElement.classList.toggle('nonarrow', !narrow);
  const ask = new URLSearchParams(location.search);
  if (S.web && ask.has('make')) return makeVideo(ask.get('make'), JSON.parse(ask.get('o')), +ask.get('id'));
  show(S.ready ? songsScreen : () => setupScreen(true));
  PHONE.addEventListener('change', () => { if (again) show(again); });
})();
