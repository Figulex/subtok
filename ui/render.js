'use strict';
/* Draws one moment of the video on a canvas. The preview and the export both use this, so they always look the same. */
const Render = (() => {
  const NARROW = { fam: "'Arial Narrow', Arimo, Arial, sans-serif", w: 400, sq: 1 };
  const FONTS = {
    'brat style': NARROW, 'one word': { fam: 'Anton, Impact, sans-serif', w: 400 }, karaoke: { fam: 'Archivo, Arial, sans-serif', w: 600, st: 'expanded' },
    typewriter: { fam: "'Courier Prime', 'Courier New', monospace", w: 400 }, echo: { fam: 'Anton, Impact, sans-serif', w: 400 },
    glitch: { fam: 'Archivo, Arial, sans-serif', w: 700, st: 'condensed' }, 'movie subtitle': { fam: 'Archivo, Arial, sans-serif', w: 500 },
  };
  const STYLES = { 'brat style': 'Words fill a block', 'one word': 'One big word at a time', karaoke: 'Words light up as sung', typewriter: 'Letters type out', echo: 'One line repeats down the screen', glitch: 'Words split and twitch on the beat', 'movie subtitle': 'Small lines at the bottom, like a film' };
  const plain = { font: '', size: 1, col: '#ffffff', out: 0, outC: '#0a0a0a', fx: 'Off', fxN: 4, lines: 3, max: 8, tcase: '', align: '', ls: 0, glow: 0, glowC: '', shade: 0, comeIn: 'Pop', goOut: 'Cut', moveT: 0.25, x: 0, y: 0 };
  const LOOKS = Object.fromEntries(Object.entries({
    'brat style': { fx: 'Blurry', fxN: 2 }, 'one word': { size: 1.6, out: 3, lines: 1, max: 1 }, karaoke: { size: 0.7, col: '#f7e14b', out: 2, lines: 2 },
    typewriter: { size: 0.7, lines: 4, max: 12 }, echo: { lines: 1, max: 4 }, glitch: { size: 1.1, lines: 2, max: 5 }, 'movie subtitle': { size: 0.5, out: 2, lines: 2, max: 6 },
  }).map(([k, v]) => [k, { ...plain, base: k, ...v }]));
  /** In these styles all the words of a screen come together. */
  const together = (K) => K.base === 'karaoke' || K.base === 'movie subtitle';
  const alignOf = (K) => K.align || (K.base === 'brat style' ? 'Justify' : K.base === 'typewriter' ? 'Left' : 'Centre');
  const caseOf = (K) => K.tcase || (K.base === 'brat style' ? 'abc' : 'As typed');
  const recase = (x, c) => (c === 'ABC' ? x.toUpperCase() : c === 'abc' ? x.toLowerCase() : c === 'Abc' ? x.replace(/(^|[\s-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase()) : x);
  const fontOf = (K) => (K.font ? { fam: `"${K.font.replace(/["\\]/g, '')}", Arial, sans-serif`, w: 400 } : FONTS[K.base] || NARROW);
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const rnd = (n) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };

  /** Divides the words over screens. `at` is when each word shows, and a screen knows when it starts and ends. */
  function plan(W, { snap, bpm, offset, duration }, K) {
    const b = 60 / (bpm || 120) / 4;
    const at = W.map((w) => { if (!snap) return w.s; const g = Math.round((w.s - offset) / b) * b + offset; return Math.abs(g - w.s) < 0.075 ? Math.max(0, g) : w.s; });
    const list = [];
    W.forEach((w, i) => { const c = list[list.length - 1]; if (!c || w.nl || c.ids.length >= K.max || w.s - W[i - 1].e > 2.5) list.push({ ids: [i] }); else c.ids.push(i); });
    list.forEach((s, k) => {
      const last = s.ids[s.ids.length - 1], next = list[k + 1];
      s.from = Math.max(0, at[s.ids[0]] - (together(K) ? 0.12 : 0));
      if (k && s.from < list[k - 1].from) s.from = at[s.ids[0]];
      s.to = Math.min(next ? Math.max(0, at[next.ids[0]] - (together(K) ? 0.12 : 0)) : duration || 1e9, W[last].e + 1.2);
    });
    return { at, list };
  }
  const screenAt = (pl, t) => { let a = 0, b = pl.list.length; while (a < b) { const m = (a + b) >> 1; if (pl.list[m].from <= t + 1e-4) a = m + 1; else b = m; } const s = pl.list[a - 1]; return s && t < s.to ? s : null; };

  /** Splits word widths over at most `rows` lines, as evenly as possible. */
  function rowsOf(w, rows, gap) {
    const n = w.length; rows = Math.min(rows, n);
    const sum = [0]; w.forEach((v) => sum.push(sum[sum.length - 1] + v));
    const len = (a, b) => sum[b] - sum[a] + gap * (b - a - 1), best = [Array(n + 1).fill(Infinity)], from = [[]]; best[0][0] = 0;
    for (let r = 1; r <= rows; r++) { best.push(Array(n + 1).fill(Infinity)); from.push([]); for (let j = r; j <= n; j++) for (let i = r - 1; i < j; i++) { const c = best[r - 1][i] + len(i, j) ** 3; if (c < best[r][j]) { best[r][j] = c; from[r][j] = i; } } }
    const out = []; for (let r = rows, j = n; r > 0; r--) { const i = from[r][j]; out.unshift([i, j]); j = i; }
    return out;
  }

  const pool = {};
  function scratch(name, w, h, read) { const c = (pool[name] ||= document.createElement('canvas')); if (c.width !== w || c.height !== h) { c.width = w; c.height = h; } const x = c.getContext('2d', read ? { willReadFrequently: true } : undefined); x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = 1; x.filter = 'none'; x.clearRect(0, 0, w, h); return x; }
  function setFont(c, F, px, K) { c.font = `${F.w} ${px}px ${F.fam}`; if ('fontStretch' in c) c.fontStretch = F.st || 'normal'; if ('letterSpacing' in c) c.letterSpacing = `${(K.ls / 100) * px}px`; }

  /** Where every word of a screen goes, for a picture of w by h. */
  function layout(c, s, W, K, w, h, narrow) {
    const F = fontOf(K), sq = F === NARROW && !narrow ? 0.82 : 1, tall = h > w * 1.2, side = w * (tall ? 0.09 : 0.075), room = w - side * 2;
    const texts = s.ids.map((i) => recase(W[i].t, caseOf(K)));
    setFont(c, F, 100, K);
    const zs = s.ids.map((i) => W[i].z || 1), wide = texts.map((t, k) => (c.measureText(t).width - K.ls) * sq * zs[k] / 100);
    const gap = 0.26 + Math.max(0, K.ls / 100) * 1.5, rows = K.base === 'echo' ? [[0, texts.length]] : rowsOf(wide, K.lines, gap);
    let fs = w * 0.155 * K.size;
    const widest = Math.max(...rows.map(([a, b]) => wide.slice(a, b).reduce((x, y) => x + y, 0) + gap * (b - a - 1)));
    const lh = K.base === 'movie subtitle' ? 1.28 : 1.1, tallest = rows.reduce((x, [a, b]) => x + Math.max(...zs.slice(a, b)) * lh, 0);
    // Too big? Then the whole screen shrinks, so words never move to another screen.
    fs = Math.min(fs, room / Math.max(0.01, widest), (h * 0.86) / tallest);
    const total = tallest * fs, al = alignOf(K);
    let y = K.base === 'movie subtitle' ? h * (tall ? 0.76 : 0.92) - total : (h - total) / 2;
    const items = [];
    for (const [a, b] of rows) {
      const zr = Math.max(...zs.slice(a, b)), rh = zr * lh * fs, sum = wide.slice(a, b).reduce((x, v) => x + v, 0) * fs, n = b - a;
      const g = al === 'Justify' && n > 1 ? (room - sum) / (n - 1) : gap * fs, len = sum + g * (n - 1);
      let x = side + (al === 'Centre' ? (room - len) / 2 : al === 'Right' ? room - len : 0);
      for (let k = a; k < b; k++) { const ww = wide[k] * fs; items.push({ i: s.ids[k], t: texts[k], x: x + ww / 2, y: y + rh / 2, w: ww, fs: fs * zs[k], sq }); x += ww + g; }
      y += rh;
    }
    return { F, fs, items, top: (h - total) / 2, h: total };
  }

  /** Effects of a single word. `age` is how long it has been on screen. */
  function wordFx(w, age, t, i) {
    const f = w.fx, r = { sx: 1, sy: 1, x: 0, y: 0, op: 1 }; if (!f || age < 0) return r;
    const n = w.n || 5, ease = (k) => 1 - (1 - Math.min(1, k)) ** 2;
    if (f.Flicker) r.op = Math.floor(age * 2 * (w.sp || 15) + 0.01) % 2 ? Math.max(0, 0.6 - n * 0.06) : 1;
    if (f.Stretch) r.sy *= 1 + n * 0.32 * ease(age / 1.6);
    if (f.Grow) { const g = 1 + n * 0.09 * ease(age / 1.4); r.sx *= g; r.sy *= g; }
    if (f.Shake) { const q = Math.floor(t * 24) * 43 + i * 29; r.x = (rnd(q) - 0.5) * n * 0.028; r.y = (rnd(q + 7) - 0.5) * n * 0.028; }
    return r;
  }
  /** Coming in and going out. Short words share their time, so every word is fully visible for a moment. */
  function motion(K, t, from, to) {
    const r = { op: 1, y: 0, z: 1 }, T = Math.max(0.01, to - from), len = Math.min(K.moveT || 0.25, T * 0.42);
    const a = clamp((t - from) / len, 0, 1), b = clamp((to - t) / len, 0, 1), ea = 1 - (1 - a) ** 3, eb = 1 - (1 - b) ** 3;
    if (K.comeIn === 'Fade') r.op *= a; else if (K.comeIn === 'Slide up') { r.op *= a; r.y += (1 - ea) * 0.6; } else if (K.comeIn === 'Zoom in') { r.op *= a; r.z *= 0.5 + 0.5 * ea; } else if (K.comeIn === 'Drop') { r.op *= Math.min(1, a * 2); r.y -= (1 - ea) * 0.9; }
    if (K.goOut === 'Fade') r.op *= b; else if (K.goOut === 'Slide up') { r.op *= b; r.y -= (1 - eb) * 0.6; } else if (K.goOut === 'Zoom out') { r.op *= b; r.z *= 0.5 + 0.5 * eb; }
    return r;
  }

  function put(c, it, K, F, o) {
    const fs = it.fs; if (o.op <= 0.003) return;
    c.save(); c.translate(it.x + o.x * fs, it.y + o.y * fs); c.scale(o.sx * it.sq, o.sy); c.globalAlpha = o.op;
    setFont(c, F, fs, K); c.textAlign = 'left'; c.textBaseline = 'alphabetic'; c.lineJoin = 'round'; c.miterLimit = 2;
    const x = -it.w / it.sq / 2, y = fs * 0.34, text = o.text ?? it.t;
    if (o.hollow) { c.lineWidth = Math.max(1, fs * 0.022); c.strokeStyle = o.col; c.strokeText(text, x, y); c.restore(); return; }
    const line = K.out ? K.out * 0.018 * fs : 0, body = () => { if (line) { c.lineWidth = line; c.strokeStyle = K.outC; c.strokeText(text, x, y); c.shadowColor = 'transparent'; } c.fillStyle = o.col; c.fillText(text, x, y); };
    if (K.shade) { c.shadowColor = `rgba(0,0,0,${0.35 + K.shade * 0.055})`; c.shadowBlur = fs * 0.02 * K.shade * 0.6; c.shadowOffsetX = c.shadowOffsetY = fs * 0.009 * K.shade; body(); c.shadowOffsetX = c.shadowOffsetY = 0; }
    if (K.glow) for (let k = 0; k < 2; k++) { c.shadowColor = K.glowC || o.col; c.shadowBlur = fs * 0.05 * K.glow * (k ? 0.5 : 1); body(); }
    c.shadowColor = 'transparent'; c.shadowBlur = 0; body();
    c.restore();
  }

  // 8 x 8 block compression, the same maths JPEG uses. A higher q throws away more detail.
  const COS = Array.from({ length: 8 }, (_, u) => Array.from({ length: 8 }, (_, x) => Math.cos(((2 * x + 1) * u * Math.PI) / 16) * (u ? 0.5 : Math.SQRT1_2 / 2)));
  const PX = new Float32Array(192);
  function crush(img, q) {
    const { data: d, width: w, height: h } = img, a = new Float32Array(64), b = new Float32Array(64);
    for (let by = 0; by + 8 <= h; by += 8) for (let bx = 0; bx + 8 <= w; bx += 8) {
      let any = false;
      for (let y = 0; y < 8 && !any; y++) for (let x = 0; x < 8; x++) if (d[((by + y) * w + bx + x) * 4 + 3]) { any = true; break; }
      if (!any) continue;
      for (let c = 0; c < 4; c++) {
        for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) { const i = ((by + y) * w + bx + x) * 4; a[y * 8 + x] = c === 3 ? d[i + 3] : (d[i + c] * d[i + 3]) / 255; }
        for (let y = 0; y < 8; y++) for (let u = 0; u < 8; u++) { let t = 0; for (let x = 0; x < 8; x++) t += a[y * 8 + x] * COS[u][x]; b[y * 8 + u] = t; }
        for (let u = 0; u < 8; u++) for (let v = 0; v < 8; v++) { let t = 0; for (let y = 0; y < 8; y++) t += b[y * 8 + u] * COS[v][y]; const k = q * (1 + (u + v) * 0.55); a[v * 8 + u] = Math.round(t / k) * k; }
        for (let u = 0; u < 8; u++) for (let y = 0; y < 8; y++) { let t = 0; for (let v = 0; v < 8; v++) t += a[v * 8 + u] * COS[v][y]; b[y * 8 + u] = t; }
        for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) { let t = 0; for (let u = 0; u < 8; u++) t += b[y * 8 + u] * COS[u][x]; const i = ((by + y) * w + bx + x) * 4; if (c < 3) PX[(y * 8 + x) * 3 + c] = t; else { const na = clamp(t, 0, 255); d[i + 3] = na < 10 ? 0 : na; for (let j = 0; j < 3; j++) d[i + j] = na < 10 ? 0 : clamp((PX[(y * 8 + x) * 3 + j] * 255) / na, 0, 255); } }
      }
    }
    return img;
  }

  /**
   * p: { W, K, plan, pulse, bpm, offset, bg, narrow }. mode: 'full', 'alpha' (nothing behind the text) or 'green'.
   * Gives back the layout, so the editor knows where the words are.
   */
  function draw(c, w, h, t, p, mode = 'full') {
    const { W, K, plan: pl } = p, P = p.pulse || {}, gap = (60 / p.bpm) * (P.every || 2), into = (((t - p.offset) % gap) + gap) % gap, kick = Math.exp(-into / 0.12);
    c.setTransform(1, 0, 0, 1, 0, 0); c.globalAlpha = 1; c.filter = 'none'; c.globalCompositeOperation = 'source-over';
    if (mode === 'alpha') c.clearRect(0, 0, w, h); else { c.fillStyle = mode === 'green' ? '#00b140' : p.bg; c.fillRect(0, 0, w, h); }
    const s = screenAt(pl, t); let box = null;
    if (s) {
      const L = scratch('text', w, h), lay = (box = layout(L, s, W, K, w, h, p.narrow)), all = together(K);
      L.translate(K.x * w, K.y * h);
      const one = (it, extra = {}) => {
        const word = W[it.i], on = pl.at[it.i], from = all ? s.from : on, age = t - from;
        if (age < -1e-4) return;
        const m = motion(K, t, from, s.to), f = wordFx(word, t - on, t, it.i);
        let text = it.t; if (K.base === 'typewriter') { const per = Math.min(0.06, (word.e - word.s) / it.t.length); text = [...it.t].slice(0, 1 + Math.floor(age / Math.max(0.01, per))).join(''); }
        const lit = K.base !== 'karaoke' || t >= on - 1e-4, col = word.c || (lit ? K.col : '#ffffff');
        put(L, it, K, lay.F, { text, col, op: m.op * f.op, x: f.x, y: f.y + m.y, sx: f.sx * m.z, sy: f.sy * m.z, ...extra });
      };
      if (K.base === 'echo') {
        const step = lay.fs * 1.12, n = Math.ceil(h / step / 2) + 1;
        for (let r = -n; r <= n; r++) if (r) { L.save(); L.translate(0, r * step); lay.items.forEach((it) => one(it, { hollow: true })); L.restore(); }
      }
      if (K.base === 'glitch') {
        const bg = 60 / p.bpm, k = Math.exp(-((((t - p.offset) % bg) + bg) % bg) / 0.1), d = 0.02 + 0.09 * k;
        lay.items.forEach((it) => { one(it, { col: '#ff2a6d', x: -d }); one(it, { col: '#22e1ff', x: d }); });
        lay.items.forEach((it) => one(it));
        if (k > 0.25) { const T = scratch('slice', w, h); T.drawImage(L.canvas, 0, 0); L.setTransform(1, 0, 0, 1, 0, 0); const q = Math.floor(t * 24) * 13; for (let z = 0; z < 4; z++) { const hh = Math.max(2, Math.round(lay.fs * (0.08 + 0.2 * rnd(q + z)))), y = Math.round(lay.top + K.y * h + rnd(q + z + 40) * lay.h), dx = Math.round((rnd(q + z + 80) - 0.5) * lay.fs * 0.9 * k); L.clearRect(0, y, w, hh); L.drawImage(T.canvas, 0, y, w, hh, dx, y, w, hh); } }
      } else lay.items.forEach((it) => one(it));
      // Beat effects move everything that is on screen.
      c.save();
      if (P.Zoom) { const z = 1 + kick * (P.n || 5) * 0.012; c.translate(w / 2, h / 2); c.scale(z, z); c.translate(-w / 2, -h / 2); }
      if (P.Shake) { const q = Math.floor(t * 30) * 17, a = kick * (P.n || 5) * 0.004 * w; c.translate((rnd(q) - 0.5) * a * 2, (rnd(q + 5) - 0.5) * a * 2); }
      if (K.fx === 'Pixelated') { const sw = Math.max(16, Math.round(500 / (1 + 0.6 * K.fxN))), sh = Math.round((sw * h) / w), q = scratch('small', sw, sh); q.imageSmoothingQuality = 'medium'; q.drawImage(L.canvas, 0, 0, sw, sh); c.imageSmoothingEnabled = false; c.drawImage(q.canvas, 0, 0, w, h); c.imageSmoothingEnabled = true; }
      else if (K.fx === 'Compressed') { const sw = 8 * Math.round((410 - 27 * K.fxN) / 8), sh = 8 * Math.round((sw * h) / w / 8), q = scratch('crush', sw, sh, true); q.imageSmoothingQuality = 'medium'; q.drawImage(L.canvas, 0, 0, sw, sh); const img = q.getImageData(0, 0, sw, sh); q.putImageData(crush(img, 6 + K.fxN * 7), 0, 0); c.imageSmoothingEnabled = true; c.drawImage(q.canvas, 0, 0, w, h); }
      else { if (K.fx === 'Blurry') c.filter = `blur(${(K.fxN * 0.0009 * w).toFixed(2)}px)`; c.drawImage(L.canvas, 0, 0); c.filter = 'none'; }
      c.restore();
    }
    if (P.Flash && mode === 'full') { let g = gap; while (g < 1 / 3) g += gap; const k = Math.exp(-((((t - p.offset) % g) + g) % g) / 0.11) * (P.n || 5) * 0.085; if (k > 0.004) { c.fillStyle = `rgba(255,255,255,${Math.min(0.85, k)})`; c.fillRect(0, 0, w, h); } }
    return box;
  }
  return { STYLES, LOOKS, plain, plan, screenAt, draw, together, alignOf, caseOf, fontOf, recase };
})();
