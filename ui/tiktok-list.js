// Runs inside the TikTok window. It reads which videos a hashtag page shows and tells Subtok. It changes nothing on the page.
(() => {
  if (window.top !== window) return;
  const sent = new Map();
  let tag = '';
  setInterval(() => {
    const m = location.pathname.match(/^\/tag\/([^/]+)/);
    if (!m || !window.ipc) return;
    if (m[1] !== tag) { tag = m[1]; sent.clear(); }
    const seen = new Map();
    for (const a of document.querySelectorAll('a[href*="/video/"]')) {
      const u = a.href.match(/\/@([^/?#]+)\/video\/(\d+)/);
      if (!u) continue;
      const v = seen.get(u[2]) || { id: u[2], who: u[1], name: '', thumb: '' };
      const pics = [...a.querySelectorAll('img')].filter((i) => !i.closest('a[href*="/@"]:not([href*="/video/"])')).sort((x, y) => y.offsetWidth - x.offsetWidth);
      if (pics.length) {
        v.thumb ||= pics[0].currentSrc || pics[0].src || '';
        v.alt ||= (pics[0].alt || '').split(' created by ')[0];
      } else v.name ||= a.textContent.trim();
      seen.set(u[2], v);
    }
    const out = [];
    for (const v of seen.values()) {
      const has = v.thumb.startsWith('http');
      if (sent.get(v.id) || (sent.has(v.id) && !has)) continue;
      sent.set(v.id, has);
      out.push({ id: v.id, who: v.who, name: (v.name || v.alt || '').slice(0, 200), thumb: has ? v.thumb : '' });
    }
    if (out.length) window.ipc.postMessage(JSON.stringify({ tag, list: out }));
  }, 700);
})();
