'use strict';
const form = document.querySelector('form'), say = form.querySelector('[role=alert]');
form.code.focus();
form.addEventListener('submit', async (e) => {
  e.preventDefault(); say.textContent = '';
  const r = await fetch('/api/connect', { method: 'POST', headers: { 'x-lyric': '1', 'content-type': 'application/json' }, body: JSON.stringify({ code: form.code.value }) }).catch(() => null);
  if (r?.ok) return location.replace('/');
  say.textContent = (await r?.json().catch(() => null))?.error || "I can't reach Subtok. Is Tailscale on?";
  form.code.select();
});
