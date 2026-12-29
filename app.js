/* Полка: комната с книгами, хранение книг на устройстве, вход по семейному паролю. Саму книгу показывает book.js. */
(() => {
const $ = id => document.getElementById(id), { min, max, round, floor, hypot, sin, PI } = Math, clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const html = document.documentElement, calm = Reader.calm, nap = ms => new Promise(r => setTimeout(r, ms));
const el = (tag, cls, html_) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html_) e.innerHTML = html_; return e; };
const memo = { get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }, set(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify(v)); } catch { } } };
const tab = { get() { try { return JSON.parse(sessionStorage.getItem('open')); } catch { return null; } }, set(v) { try { v ? sessionStorage.setItem('open', JSON.stringify(v)) : sessionStorage.removeItem('open'); } catch { } } };

/* ---------- файлы: сеть, память устройства, расшифровка ---------- */
const offline = 'offline' in html.dataset && isSecureContext && 'caches' in window;    // своя страница с адресом; без своего адреса книги просто читаются из сети
const TYPE = { webp: 'image/webp', jpg: 'image/jpeg', png: 'image/png', mp3: 'audio/mpeg', json: 'application/json' };
const box = offline ? caches.open('books').catch(() => null) : Promise.resolve(null);
let key = null, names = null;                    // у закрытой сборки: ключ и таблица «файл -> [имя на сайте, байты]»
async function raw(name) {
  const c = await box, hit = c && await c.match(name); if (hit) return hit;
  const r = await fetch(name); if (!r.ok) throw Error(name + ' ' + r.status); if (c) try { await c.put(name, r.clone()); } catch { } return r;
}
const unseal = b => crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.slice(0, 12) }, key, b.slice(12));
async function file(path) { const b = await (await raw(names ? names[path][0] : path)).arrayBuffer(); return new Blob([key ? await unseal(b) : b], { type: TYPE[path.split('.').pop()] }); }
const held = new Map;                            // файлы открытой книги остаются в памяти, чтобы листалось без пауз
const full = (path, book) => !book || path.startsWith('room/') ? path : book.dir + path;
function source(path, book) { const p = full(path, book); if (!held.has(p)) { const q = file(p); held.set(p, q); q.catch(() => held.delete(p)); } return held.get(p); }
const forget = book => { for (const p of held.keys()) if (p.startsWith('books/') && !p.startsWith(book.dir)) held.delete(p); };
Reader.source = source;

/* ---------- комната: wall держит размер и пол, set это всё, что висит и стоит на стене ---------- */
const room = $('room'), wall = $('wall'), set = $('set'), SIZE = {}; let books = [], cards = [], things = {}, boards = [], pics = {}, spots = [];
const ROOM = ['okno', 'pol', 'kovrik', 'doska', 'doska_l', 'doska_r', 'mayak', 'mayak_off', 'svet', 'ekskavator', 'samosval', 'rakushka', 'vederko', 'mob_bow', 'mob_red', 'mob_yel'];
async function furnish() {                       // картинки комнаты; размеры в пунктах при плотности 2
  await Promise.all(ROOM.map(async n => { const u = URL.createObjectURL(await file(`room/${n}.webp`)), i = new Image; i.src = u; await i.decode().catch(() => { }); pics[n] = u; SIZE[n] = [i.naturalWidth / 2, i.naturalHeight / 2]; }));
  const img = n => `<img src="${pics[n]}" alt="">`, add = (n, e) => { things[n] = e; (n === 'floor' || n === 'rug' ? wall : set).append(e); return e; };
  add('floor', el('div', 'floor')).style.background = `url(${pics.pol}) 0 0 repeat-x`; add('rug', el('div', 'rug', img('kovrik'))); wall.append(set); add('okno', el('div', 'okno', img('okno')));
  add('glow', el('div', 'glow', img('svet'))); things.glow.setAttribute('aria-hidden', 'true');
  const toy = (n, name, inside) => { const b = add(n, el('button', 'thing', inside || img(n))); b.type = 'button'; b.setAttribute('aria-label', name); b.onclick = () => { Reader.wake(); PLAY[n](b); }; return b; };
  toy('mayak', 'Маяк-ночник', img('mayak').replace('<img', '<img class="on"') + img('mayak_off').replace('<img', '<img class="off"')).classList.add('lamp');
  toy('ekskavator', 'Игрушечный экскаватор'); toy('samosval', 'Игрушечный самосвал'); toy('rakushka', 'Ракушка'); toy('vederko', 'Ведёрко');
  const m = add('mobile', el('button', '', `<span class="arm"><svg viewBox="0 0 172 170" aria-hidden="true"><path d="M86 -60V14"/></svg>${img('mob_bow')}<span class="crab r"><svg viewBox="0 0 74 100" preserveAspectRatio="none" aria-hidden="true"><path d="M37 0V52"/></svg>${img('mob_red')}</span><span class="crab y"><svg viewBox="0 0 76 100" preserveAspectRatio="none" aria-hidden="true"><path d="M38 0V52"/></svg>${img('mob_yel')}</span></span>`)); m.id = 'mobile'; m.type = 'button'; m.setAttribute('aria-label', 'Мобиль с крабами'); m.onclick = () => { Reader.wake(); PLAY.mobile(m); };
  const dusk = el('div'); dusk.id = 'dusk'; things.dusk = dusk; wall.append(dusk);
}
const put = (e, x, y, w, h) => { e.style.cssText += `;left:${x.toFixed(1)}px;top:${y.toFixed(1)}px;width:${w.toFixed(1)}px;height:${h.toFixed(1)}px;display:`; return e; };
const hide = e => { e.style.display = 'none'; };

/* где что стоит. Всё считается от размера экрана и числа книг; LIP: на какой высоте доски стоят вещи */
const LIP = 6, THICK = 26;
function board(i, x, y, w, k) {
  const b = boards[i] ||= set.insertBefore(el('div', 'board', '<i></i><i></i><i></i>'), things.mayak), c = 55 * k, q = b.children; put(b, x, y, w, THICK * k);
  q[0].style.cssText = `left:0;width:${c}px;background-image:url(${pics.doska_l})`; q[2].style.cssText = `right:0;width:${c}px;background-image:url(${pics.doska_r})`;
  q[1].style.cssText = `left:${c - .5}px;right:${c - .5}px;background:url(${pics.doska}) ${-137 * i * k}px 0/${900 * k}px 100% repeat-x`;
}
function arrange() {
  const w = room.clientWidth, h = room.clientHeight, cs = getComputedStyle($('safe')), px = v => parseFloat(cs[v]) || 0, sT = px('paddingTop'), sR = px('paddingRight'), sB = px('paddingBottom'), sL = px('paddingLeft');
  if (!w || !pics.okno) return; const wide = w > h * 1.05, phone = min(w, h) < 500, k = wide ? clamp(h / 820, .5, 1.3) : phone ? clamp(w / 560, .6, 1) : clamp(w / 820, .8, 1.3), S = (n, s) => SIZE[n].map(v => v * s * k);
  const left = max(sL, 0) + 40 * k, right = w - sR - 40 * k, th = THICK * k;
  // окно
  const [ow, oh] = S('okno', wide ? .78 : phone ? min(.95, w * .84 / (620 * k)) : .80), ox = w - sR - ow - (wide ? 18 : 10) * k, oy = min(sT - 12 * k, 0) - 8 * k; put(things.okno, ox, oy, ow, oh);
  // высота обложек: самая большая, при которой все книги видны без прокрутки, иначе самая маленькая; крышка чуть больше страницы, как в book.js
  const tall = max(...books.map(b => b.page[1] + 2.6), 1), y0 = wide ? sT + 34 * k : oy + oh + 22 * k, head = 34 * k, gap = 30 * k, need = books.length > 1 ? 0 : 176 * k;
  const size = H => books.map(b => { const hh = H * clamp((b.page[1] + 2.6) / tall, .76, 1); return [hh * (b.page[0] + 3) / (b.page[1] + 2.6), hh]; });
  const span = r => wide && r === 0 ? [left, ox - 26 * k] : [left, right], cand = wide ? [396, 336, 292] : phone ? [470, 330] : [410, 346, 296]; let plan;
  for (const c of cand) {
    const H = min(c * k, (span(0)[1] - span(0)[0] - 60 * k) / .76), s = size(H), rows = [[]]; let x = 0;
    s.forEach(([bw], i) => { let r = rows.length - 1; const [a, b] = span(r), room_ = b - a - 56 * k; if (rows[r].length && x + bw > room_) { rows.push([]); x = 0; } rows[rows.length - 1].push(i); x += bw + gap; });
    const bottom = y0 + H + th + (rows.length - 1) * (H + th + head); plan = { H, s, rows, bottom }; if (bottom + need + 24 * k + sB <= h) break;
  }
  const { H, s, rows } = plan; let y = y0 + H; spots = [];
  // книги по полкам
  const free = []; rows.forEach((row, r) => {
    const [a, b] = span(r); board(r, a - 14 * k, y - LIP * k, b - a + 28 * k, k); let x = a + 30 * k;
    for (const i of row) { const [bw, bh] = s[i]; put(cards[i].el, x, y - bh, bw, bh); spots[i] = { x, y: y - bh, w: bw, h: bh }; x += bw + gap; } free.push([x, b - 24 * k, y]); y += H + th + head;
  });
  y -= H + head; let n = rows.length;                                    // низ последней доски с книгами
  // полка для игрушек, если осталось место, и пол
  const toys = ['mayak', 'ekskavator', 'samosval', 'rakushka', 'vederko'], T = { mayak: 1.36, ekskavator: 1.30, samosval: 1.26, rakushka: 1.22, vederko: 1.24 }, left_ = h - sB - y, on = {};
  const stand = (t, x, y) => { const [tw, th_] = S(t, T[t]); put(things[t], x, y - th_, tw, th_); on[t] = [x, y - th_, tw, th_]; };
  if (left_ > 190 * k) {
    const y1 = y + min(left_ - (left_ > 300 * k ? 112 : 44) * k, 262 * k), [a, b] = [left, right], L = b - a; board(n, a - 14 * k, y1 - LIP * k, L + 28 * k, k); n++; y = y1 + th;
    const at = phone ? { ekskavator: .04, mayak: .74 } : { ekskavator: .035, samosval: .225, rakushka: .60, vederko: .80 }; for (const t in at) stand(t, a + L * at[t], y1);
    if (!phone && L > 900 * k) stand('samosval', a + L * .035 + S('ekskavator', T.ekskavator)[0] + 34 * k, y1);
  }
  for (const t of toys) if (!on[t]) { const tw = S(t, T[t])[0], f = free.find(f => f[1] - f[0] >= tw + 6 * k); if (f) { stand(t, f[1] - tw - (t === 'mayak' ? 6 : 0) * k, f[2]); f[1] -= tw + 26 * k; } else hide(things[t]); }
  for (let i = n; i < boards.length; i++) hide(boards[i]);
  // свет маяка
  if (on.mayak) { const [x, yy, tw, th_] = on.mayak, g = 420 * k; put(things.glow, x + tw / 2 - g / 2, yy + th_ * .215 - g / 2, g, g); } else hide(things.glow);
  // мобиль: у потолка между книгой и окном, на высоком экране слева от окна
  const mk = 1.02 * k, [bow, bh] = S('mob_bow', 1.02), mx = wide ? [free[0][0] - 8 * k, ox - 4 * k] : [left - 10 * k, ox - 4 * k], mw = mx[1] - mx[0], low = wide ? (on.mayak ? on.mayak[1] : y0 + H) : oy + oh;
  if (mw > bow + 6 * k && low - sT > 190 * k) {
    const drop = wide ? clamp(low - sT - 178 * k, 26 * k, 70 * k) : 96 * k; const m = put(things.mobile, mx[0] + mw / 2 - bow / 2, sT + drop - 10 * k, bow, 168 * k), arm = m.firstChild, q = arm.children;
    q[0].style.cssText = `position:absolute;left:0;top:0;width:${bow}px;height:${170 * bow / 172}px`; q[1].style.cssText = `position:absolute;left:0;top:${8 * k}px;width:${bow}px;height:${bh}px`;
    const c1 = S('mob_red', 1.02), c2 = S('mob_yel', 1.02), str = 46 * mk, hang = (e, c, x, l) => { e.style.cssText = `left:${x - c[0] / 2}px;top:${8 * k + bh * .74}px;width:${c[0]}px;height:${l + c[1]}px`; e.children[0].style.cssText = `position:absolute;left:0;top:0;width:100%;height:${l * 1.9}px`; e.children[1].style.cssText = `position:absolute;left:0;top:${l}px;width:${c[0]}px;height:${c[1]}px`; };
    hang(q[2], c1, bow * .10, str); hang(q[3], c2, bow * .90, str * 1.5); m.style.transformOrigin = arm.style.transformOrigin = `50% ${-sT - drop}px`; arm.firstChild.firstChild.setAttribute('d', `M86 ${-(sT + drop) * 172 / bow}V${20 * k * 172 / bow}`);
  } else hide(things.mobile);
  // пол с ковриком: занимает остаток, при прокрутке стоит в самом низу
  const rest = h - y, [, ph] = S('pol', 1), fh = rest > 54 * k ? min(rest - 26 * k, ph) : rest < sB ? 190 * k : 0, H_ = fh ? max(h, y + 26 * k + fh) : h;
  if (fh) { const fy = H_ - fh, [pw] = S('pol', 1), [rw, rh] = S('kovrik', 1); put(things.floor, 0, fy, w, fh).style.backgroundSize = `${pw}px ${ph}px`; put(things.rug, 0, fy, min(rw, w), fh); things.rug.firstChild.style.cssText = `width:${rw}px;height:${rh}px`; things.rug.style.overflow = 'hidden'; } else { hide(things.floor); hide(things.rug); }
  wall.style.height = H_ + 'px';
}

/* ---------- книги на полке ---------- */
const LIFT = { y: -.022, k: 1.018 };             // приподнятая поза: отклик на касание, из неё книга улетает
/* книга встаёт на полку, как в Paper: удар о стену, один отскок. Размер вокруг середины книги, миллисекунды от удара */
const HIT = { k: .93, hold: 34, up: 1.055, rise: 150, rest: 390 }, SM = 'cubic-bezier(.45,0,.55,1)', OUT = 'cubic-bezier(.33,1,.68,1)';
const shadow = v => `translate(${(v - .12) * 13}%,${(v - .12) * 15}%) scale(${1 + .05 * (v - .12)})`;     // тень на стене: чем дальше книга, тем больше сдвиг
/* движение книги, тени и пятна на доске; t: через сколько удар, high: падает сверху, а не прилетает со стола */
function land(e, t, high) {
  const q = c => e.querySelector(c), bh = e.offsetHeight, pose = (k, y = 0, a = 0) => `translateY(${((k - 1) * bh / 2 + y).toFixed(1)}px) rotate(${a}deg) scale(${k})`, all = t + HIT.rest, go = (n, k) => n.animate(k.map(([at, v, easing]) => ({ ...v, offset: at / all, easing })), { duration: all, fill: 'backwards' });
  const down = high ? [[0, { opacity: 0, transform: pose(1.62, -room.clientHeight * .95, -3) }], [t - 121, { opacity: 0, transform: pose(1.62, -room.clientHeight * .95, -3) }], [t - 120, { opacity: 1, transform: pose(1.62, -room.clientHeight * .95, -3) }]] : [];
  go(q('.body'), [...down, [t, { opacity: 1, transform: pose(HIT.k) }], [t + HIT.hold, { opacity: 1, transform: pose(HIT.k) }, OUT], [t + HIT.rise, { opacity: 1, transform: pose(HIT.up) }, SM], [all, { opacity: 1, transform: pose(1) }]]);
  const came = high ? [[0, { opacity: 0, transform: shadow(2.3) }], [t - 190, { opacity: 0, transform: shadow(2.3) }, SM], [t - 90, { opacity: .6, transform: shadow(1.3) }, SM]] : [];
  go(q('.shade'), [...came, [t, { opacity: 1, transform: shadow(.02) }, OUT], [t + HIT.rise, { opacity: .8, transform: shadow(.55) }, SM], [all, { opacity: 1, transform: shadow(.12) }]]);
  go(q('.foot'), [...(high ? [[0, { opacity: 0 }], [t - 10, { opacity: 0 }]] : []), [t, { opacity: 1 }, SM], [t + 190, { opacity: .35 }, SM], [all, { opacity: 1 }]]);
}
function front(c) {                              // название и картинка обложки; книгу поправили, значит берём новые
  c.el.setAttribute('aria-label', `Открыть книгу «${c.b.name}»`);
  const p = c.b.dir + c.b.coverFront, v = names ? names[p][0] : p, i = c.el.querySelector('img'); if (c.front === v) return; c.front = v;
  file(p).then(x => { const was = i.src; i.src = URL.createObjectURL(x); if (was) URL.revokeObjectURL(was); }, () => { c.front = ''; });
}
function card(b, i) {
  const e = el('button', 'book', '<span class="shade"></span><span class="foot"></span><span class="body"><span class="mark"></span><img alt=""><span class="mist"><i></i></span></span>'); e.type = 'button';
  e.style.setProperty('--up', `translateY(${LIFT.y * 100}%) scale(${LIFT.k})`);
  const c = { el: e, b, i }; front(c); e.addEventListener('pointerdown', () => { if (busy) return; e.classList.add('press'); prepare(c.b); }); for (const k of ['pointerup', 'pointercancel', 'pointerleave']) e.addEventListener(k, () => e.classList.remove('press'));
  e.onclick = () => take(c); set.append(e); return c;
}
const marks = memo.get('marks') || {}, saved = b => { const p = marks[b.id]; return p > 0 && p < b.pages.length - 1 ? p : -1; };
const ribbons = () => cards.forEach(c => c.el.classList.toggle('kept', saved(c.b) > 0));
const prepare = b => { forget(b); return Reader.prepare(b, saved(b)); };
function slot(home) {                            // где на экране книга, которую читаем: откуда улетает (приподнята) или куда ударит, когда вернётся
  const s = spots[now.i], k = home ? HIT.k : LIFT.k, h = s.h * k, w = s.w * k; return { left: s.x + s.w / 2 - w / 2, top: s.y - room.scrollTop + (home ? s.h / 2 - h / 2 : s.h * (1 + LIFT.y) - h), width: w, height: h };
}
let now = null, busy = false;
async function take(c) {
  if (busy) return; busy = true; now = c; Reader.wake(); const e = c.el; for (const a of e.getAnimations({ subtree: true })) a.cancel(); e.classList.remove('press'); e.classList.add('up'); hush();
  try {
    const wait = setTimeout(() => e.classList.add('slow'), 500); await prepare(c.b); clearTimeout(wait); e.classList.remove('slow'); noise('take');
    if (!await Reader.open(c.b, saved(c.b))) throw Error('другая книга');
  } catch (x) {
    console.warn(x); e.classList.remove('up', 'slow'); e.classList.add('no'); setTimeout(() => e.classList.remove('no'), 600); busy = false; now = null;
    say(navigator.onLine === false ? 'Эта книга ещё не успела скачаться. Нужен интернет, один раз.' : 'Книга не открылась. Попробуйте ещё раз.');
  }
}
Object.assign(Reader, { slot }); Object.assign(Reader.on, {
  took() { const s = spots[now.i]; set.style.transformOrigin = `${s.x + s.w / 2}px ${s.y + s.h / 2}px`; if (!calm) room.classList.add('far'); now.el.classList.add('out'); now.el.classList.remove('up'); $('reader').classList.toggle('ready', calm); },
  bar() { $('reader').classList.add('ready'); },
  landed() { $('reader').classList.add('ready'); room.classList.add('away'); tab.set({ id: now.b.id, page: Reader.page }); },
  page(n) {                                      // закладка: дочитали или вернулись к обложке, значит начинать сначала
    const last = now.b.pages.length - 1; if (n > 0 && n < last) marks[now.b.id] = n; else delete marks[now.b.id]; memo.set('marks', marks); memo.set('last', now.b.id); tab.set({ id: now.b.id, page: n });
  },
  closing() { $('reader').classList.remove('ready'); room.classList.remove('away'); show(now); tab.set(null); },
  leave() { room.classList.remove('far'); },
  soon() {                                       // тень ложится на место раньше книги и показывает, куда она встанет
    if (!calm) now.el.querySelector('.shade').animate([{ opacity: 0, transform: shadow(2.1), easing: SM }, { opacity: .7, transform: shadow(1.2), offset: .5, easing: SM }, { opacity: 1, transform: shadow(.02) }], { duration: 190, fill: 'forwards', id: 'soon' });
  },
  home() {                                       // удар: со следующего кадра книгу показывает полка
    const e = now.el, i = now.i; room.classList.remove('away', 'far'); $('reader').classList.remove('ready'); tab.set(null); e.classList.remove('out', 'up'); busy = false; now = null; if (calm) { ribbons(); return prepare(cards[i].b); }
    for (const a of e.querySelector('.shade').getAnimations()) a.cancel(); land(e, 0); noise('put'); hop(i);
    setTimeout(ribbons, HIT.rest); setTimeout(() => busy || prepare(cards[i].b).catch(() => { }), 500); e.focus({ preventScroll: true });
  }
});
function show(c) { const s = spots[c.i], y = room.scrollTop, h = room.clientHeight; if (s.y - 20 < y || s.y + s.h + 40 > y + h) room.scrollTop = s.y + s.h / 2 - h / 2; }
const TOYS = ['mayak', 'ekskavator', 'samosval', 'rakushka', 'vederko'];
function near(i) {                               // кто ещё стоит на этой доске: [что двигать, расстояние со знаком]
  const s = spots[i], line = s.y + s.h, at = e => ['left', 'top', 'width', 'height'].map(k => parseFloat(e.style[k])), out = [];
  for (const e of [...cards.filter(c => c.i !== i).map(c => c.el), ...TOYS.map(t => things[t])]) { if (e.style.display === 'none') continue; const [x, y, w, h] = at(e); if (Math.abs(y + h - line) < 3) out.push([e, x > s.x ? x - s.x - s.w : x + w - s.x]); } return out;
}
function hop(i) { for (const [e, d] of near(i)) (e.querySelector('.body') || e.querySelector('img')).animate([{ transform: 'none' }, { transform: `translateY(${-3.2 / (1 + Math.abs(d) / 300)}px)`, offset: .4 }, { transform: 'none' }], { duration: 190, delay: Math.abs(d) * .12, easing: 'cubic-bezier(.3,.6,.4,1)' }); }   // доска вздрогнула

/* ---------- игрушки ---------- */
const PLAY = {
  mayak() { const d = html.classList.toggle('dark'); noise('click'); memo.set('dark', d || null); },
  ekskavator(e) { noise('motor'); e.animate([{ transform: 'none' }, { transform: 'rotate(-5deg)', offset: .25 }, { transform: 'rotate(2deg)', offset: .5 }, { transform: 'rotate(-2deg)', offset: .7 }, { transform: 'none' }], { duration: 900, easing: 'ease-in-out' }); },
  samosval(e) { noise('motor'); const d = e.offsetWidth * .34; e.animate([{ transform: 'none' }, { transform: `translateX(${-d * .12}px) rotate(.6deg)`, offset: .14 }, { transform: `translateX(${d}px) rotate(-.8deg)`, offset: .52 }, { transform: `translateX(${d}px)`, offset: .62 }, { transform: 'none' }], { duration: 1900, easing: 'ease-in-out' }); },
  rakushka(e) { noise('sea'); e.animate([{ transform: 'none' }, { transform: 'translateY(-6%) rotate(-7deg)' }, { transform: 'translateY(-6%) rotate(5deg)' }, { transform: 'none' }], { duration: 2600, easing: 'ease-in-out' }); },
  vederko(e) { noise('clank'); e.animate([{ transform: 'none' }, { transform: 'rotate(-6deg)' }, { transform: 'rotate(4deg)' }, { transform: 'rotate(-1.500deg)' }, { transform: 'none' }], { duration: 620, easing: 'ease-out' }); },
  mobile(e) { noise('chime'); e.animate([0, 1, -.8, .6, -.45, .3, -.15, 0].map(v => ({ transform: `rotate(${v * 5}deg)`, easing: 'ease-in-out' })), { duration: 4600 }); }
};
/* звуки сделаны на месте: шорох, стук, щелчок, море в ракушке */
let hiss = null;
function noise(kind) {
  const a = Reader.wake(); if (!a || Reader.muted) return; const t = a.currentTime + .01, out = a.createGain(); out.connect(a.destination); out.gain.value = .5;
  if (!hiss) { hiss = a.createBuffer(1, a.sampleRate * 3, a.sampleRate); const d = hiss.getChannelData(0); let b = 0; for (let i = 0; i < d.length; i++) { const w = Math.random() * 2 - 1; b = .97 * b + .03 * w; d[i] = w * .35 + b * 4; } }
  const ramp = (p, pts) => { p.setValueAtTime(pts[0][1], t); for (const [s, v] of pts.slice(1)) p.linearRampToValueAtTime(v, t + s); };
  const wind = (len, type, freq, vol, q = .7) => { const s = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain(); s.buffer = hiss; s.loop = true; f.type = type; f.Q.value = q; ramp(f.frequency, freq); ramp(g.gain, vol); s.connect(f).connect(g).connect(out); s.start(t, Math.random()); s.stop(t + len); };
  const tone = (len, type, freq, vol, at = 0) => { const s = a.createOscillator(), g = a.createGain(); s.type = type; ramp(s.frequency, freq); g.gain.setValueAtTime(0, t); g.gain.setValueAtTime(vol, t + at); g.gain.exponentialRampToValueAtTime(.0001, t + at + len); s.connect(g).connect(out); s.start(t + at); s.stop(t + at + len + .02); };
  if (kind === 'take') wind(.6, 'bandpass', [[0, 500], [.22, 1500], [.6, 700]], [[0, 0], [.14, .22], [.6, 0]]);
  if (kind === 'put') { tone(.16, 'sine', [[0, 150], [.09, 72]], .9); wind(.07, 'lowpass', [[0, 1100], [.07, 300]], [[0, .5], [.07, 0]]); }
  if (kind === 'click') { wind(.03, 'highpass', [[0, 2400]], [[0, .35], [.03, 0]]); tone(.05, 'square', [[0, 420], [.05, 260]], .05); }
  if (kind === 'sea') for (const s of [0, 1.0, 2.0]) { const g0 = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain(); g0.buffer = hiss; f.type = 'bandpass'; f.frequency.value = 900; f.Q.value = .5; g.gain.setValueAtTime(0, t + s); g.gain.linearRampToValueAtTime(.30, t + s + .34); g.gain.linearRampToValueAtTime(0, t + s + .95); f.frequency.setValueAtTime(700, t + s); f.frequency.linearRampToValueAtTime(1700, t + s + .4); f.frequency.linearRampToValueAtTime(600, t + s + .95); g0.connect(f).connect(g).connect(out); g0.start(t + s, s * .7); g0.stop(t + s + 1); }
  if (kind === 'clank') { tone(.30, 'triangle', [[0, 1180]], .22); tone(.22, 'triangle', [[0, 1770]], .10, .02); tone(.16, 'triangle', [[0, 990]], .10, .17); }
  if (kind === 'chime') [[0, 1046], [.16, 1318], [.34, 1568], [.62, 1318], [.95, 2093]].forEach(([s, f]) => tone(1.5, 'sine', [[0, f]], .13, s));
  if (kind === 'motor') for (let i = 0; i < 9; i++) tone(.08, 'triangle', [[0, 88 + (i % 2) * 9]], .5, i * .095);
}

/* ---------- сообщения ---------- */
const note = $('note'); let noteT = 0;
function say(text, act, fn, keep) { note.replaceChildren(el('span', '', text)); if (act) { const b = el('button', '', act); b.type = 'button'; b.onclick = () => { hush(); fn && fn(); }; note.append(b); } note.hidden = true; void note.offsetWidth; note.hidden = false; clearTimeout(noteT); if (!keep) noteT = setTimeout(hush, 6000); }
function hush() { note.hidden = true; }

/* ---------- запуск ---------- */
async function shelf(list) {                     // показать полку с такими книгами
  const old = cards, at = e => ['left', 'top'].map(k => parseFloat(e.style[k])), was = old.length && !calm ? [...set.children].filter(e => e.style.display !== 'none').map(e => [e, at(e)]) : [];
  books = list; cards = list.map((b, i) => { const c = old.find(c => c.b.id === b.id); if (!c) return card(b, i); front(Object.assign(c, { b, i })); return c; }); old.filter(c => !cards.includes(c)).forEach(c => c.el.remove()); ribbons(); arrange(); if (calm) return;
  for (const [e, [x, y]] of was) { const [x1, y1] = at(e); if (e.isConnected && e.style.display !== 'none' && hypot(x - x1, y - y1) > 1) e.animate([{ transform: `translate(${x - x1}px,${y - y1}px)` }, { transform: 'none' }], { duration: 230, easing: SM }); }     // соседи расступаются
  cards.filter(c => !old.includes(c)).slice(0, 12).forEach((c, n) => { land(c.el, (old.length ? 390 : 650) + n * 110, true); if (old.length) setTimeout(() => { noise('put'); hop(c.i); }, 390 + n * 110); });     // книги падают на полку по одной
}
let sizeT = 0; new ResizeObserver(() => { if (cards.length) { arrange(); clearTimeout(sizeT); sizeT = setTimeout(arrange, 120); } }).observe(room);
for (const k of ['keydown', 'pointerdown']) addEventListener(k, () => html.classList.toggle('keys', k === 'keydown'), true);     // рамка вокруг выбранного видна только с клавиатурой
document.addEventListener('gesturestart', e => e.preventDefault()); document.addEventListener('contextmenu', e => { if (e.target.tagName !== 'INPUT') e.preventDefault(); });
const warm = () => { const c = cards.find(c => c.b.id === memo.get('last')) || cards[0]; if (c && !busy) prepare(c.b).catch(() => { }); };      // книгу, которую читали последней, вложить в движок заранее
async function boot() {
  html.classList.toggle('dark', !!memo.get('dark')); const shelfFile = await window.Home.enter(); names = shelfFile.names || null; await furnish(); await shelf(shelfFile.books); html.classList.add('lit');
  const back = tab.get(), c = back && cards.find(c => c.b.id === back.id);
  if (c) { busy = true; now = c; await Reader.open(c.b, back.page, true); } else setTimeout(warm, calm ? 0 : 1100);
  window.Home.after?.();
}
window.Home ||= { enter: async () => (await fetch('shelf.json')).json() };
window.Shelf = { shelf, warm, raw, box, say, get cards() { return cards; }, set names(n) { for (const p of held.keys()) if (names?.[p]?.[0] !== n?.[p]?.[0]) held.delete(p); names = n; }, set key(k) { key = k; }, unseal };
boot().catch(e => { console.error(e); say('Полка не открылась. Проверьте интернет и попробуйте ещё раз.', 'Ещё раз', () => location.reload(), true); });
})();
