/* Своя страница с адресом: вход по семейному паролю, книги целиком на устройстве, новые книги сами появляются на полке. */
(() => {
const $ = id => document.getElementById(id), nap = ms => new Promise(r => setTimeout(r, ms)), S = () => window.Shelf, b64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
/* ключ лежит в базе браузера и не читается обратно, только расшифровывает */
const db = (mode, fn) => new Promise((ok, no) => {
  const q = indexedDB.open('chitalka', 1); q.onupgradeneeded = () => q.result.createObjectStore('kv'); q.onerror = () => no(q.error);
  q.onsuccess = () => { const t = q.result.transaction('kv', mode), r = fn(t.objectStore('kv')); t.oncomplete = () => { q.result.close(); ok(r.result); }; t.onabort = t.onerror = () => no(t.error); };
});
const stored = () => db('readonly', s => s.get('key')).catch(() => null), store = k => db('readwrite', s => k ? s.put(k, 'key') : s.delete('key')).catch(() => { });
/* пароль: регистр, ё, дефисы и лишние пробелы не важны */
const plain = s => s.toLowerCase().replace(/ё/g, 'е').replace(/[\s,.;_-]+/g, ' ').trim();
async function unlock(word, lock) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(plain(word)), 'PBKDF2', false, ['deriveKey']), kek = await crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: b64(lock.salt), iterations: lock.iter }, base, { name: 'AES-GCM', length: 256 }, false, ['unwrapKey']);
  return crypto.subtle.unwrapKey('raw', b64(lock.key), kek, { name: 'AES-GCM', iv: b64(lock.iv) }, 'AES-GCM', false, ['decrypt']);
}
function ask(lock) {                             // экран с паролем; ответ приходит, только когда пароль подошёл
  const f = $('lock'), word = $('word'), why = f.querySelector('.why'), go = f.querySelector('[type=submit]'), eye = f.querySelector('.eye'); f.hidden = false; f.classList.remove('done'); f.querySelector('.home').hidden = navigator.standalone !== false;
  eye.onclick = () => { const on = word.type === 'password'; word.type = on ? 'text' : 'password'; eye.setAttribute('aria-pressed', on); word.focus(); };
  return new Promise(ok => {
    f.onsubmit = async e => {
      e.preventDefault(); if (go.disabled) return; go.disabled = true; why.textContent = 'Открываю…'; await nap(30);
      try { const k = await unlock(word.value, lock); await store(k); why.textContent = ''; word.blur(); f.classList.add('done'); setTimeout(() => f.hidden = true, 700); go.disabled = false; ok(k); }
      catch { go.disabled = false; why.textContent = 'Пароль не подошёл. Проверьте слова и пробелы.'; f.classList.remove('shake'); void f.offsetWidth; f.classList.add('shake'); word.select(); }
    };
  });
}

/* список книг: сначала тот, что уже на устройстве, свежий придёт следом */
const LIST = 'shelf.json'; let seen = '', files = {}, catalog = '';
async function fresh(ms) { const c = new AbortController, t = ms && setTimeout(() => c.abort(), ms); try { const r = await fetch(LIST, { cache: 'no-cache', signal: c.signal }); if (!r.ok) throw Error('список ' + r.status); return await r.text(); } finally { clearTimeout(t); } }
async function kept() { const c = await S().box, r = c && await c.match(LIST); return r ? r.text() : null; }
async function keep(text) { const c = await S().box; if (c) await c.put(LIST, new Response(text, { headers: { 'content-type': 'application/json' } })).catch(() => { }); }
async function read(text) {                      // -> { books, names }
  const m = JSON.parse(text); if (!m.lock) return m; let k = await stored();
  for (; ;) {
    if (!k) k = await ask(m.lock); S().key = k; const buf = await (await S().raw(m.catalog)).arrayBuffer();
    try { const list = JSON.parse(new TextDecoder().decode(await S().unseal(buf))); catalog = m.catalog; return list; } catch (e) { if (e.name !== 'OperationError') throw e; k = null; await store(null); }
  }
}
async function enter() {
  let text = await kept(), list = null; if (text) try { list = await read(text); } catch (e) { console.warn(e); }     // прежний список не прочитался: его файлов на сайте уже нет, берём свежий
  if (!list) { text = await fresh(); await keep(text); list = await read(text); } seen = text; files = list.names || {}; return list;
}
async function look() {                          // появились ли новые книги
  try { const t = await fresh(9000); if (t === seen) return; const list = await read(t); if (window.Reader.live) return; seen = t; await keep(t); files = list.names || {}; S().names = list.names; await S().shelf(list.books); await fetchAll(); S().warm(); } catch (e) { console.warn(e); }
}

/* скачать все книги целиком: потом интернет не нужен */
let busy = false;
async function fetchAll() {
  const c = await S().box; if (!c || busy) return; busy = true; let wait = 4000;
  try {
    for (; ;) {
      const have = new Set((await c.keys()).map(r => r.url)), url = n => new URL(n, location.href).href, all = [...Object.values(files), [catalog]], gone = [...have].filter(u => /\/x\/[^/]+$/.test(u) && !all.some(([n]) => url(n) === u)); let lost = false;
      const part = test => Object.entries(files).filter(([p]) => test(p)).map(([, v]) => v), todo = l => l.filter(([n]) => !have.has(url(n))), sum = l => l.reduce((a, v) => a + v[1], 0);
      const load = async (left, step) => { const one = async () => { for (let v; v = left.shift();) try { await S().raw(v[0]); step?.(v[1]); } catch { lost = true; } }; await Promise.all([one(), one(), one()]); };
      for (const s of S().cards) {
        const mine = part(p => p.startsWith(s.b.dir)), left = todo(mine), total = sum(mine); let got = total - sum(left);
        const show = n => { got += n; s.el.style.setProperty('--q', got / total); s.el.classList.toggle('wait', got < total); }; show(0); await load(left, show);
      }
      await load(todo(part(p => p.startsWith('room/'))));     // комната и общий стол: он нужен книгам без своего
      for (const u of gone) await c.delete(u); if (!lost) break; await Promise.race([nap(wait), new Promise(r => addEventListener('online', r, { once: true }))]); wait = Math.min(wait * 2, 120000);
    }
  } catch (e) { console.warn(e); } finally { busy = false; }
}
let looked = 0;
async function after() {
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(e => console.warn(e)); navigator.storage?.persist?.().catch(() => { }); fetchAll(); looked = Date.now(); await nap(1200); look();
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && looked && Date.now() - looked > 6e5) { looked = Date.now(); look(); } });
window.Home = { enter, after };
})();
