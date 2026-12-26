/* Объёмная книга на WebGL2: одна на всё приложение, книги в неё вкладываются по очереди.
   Единица длины 100 мм. Ось x вправо, y к верху страницы, z от стола к читателю.
   Состояние n: -1 закрыта (обложка), 0 форзац, 1…LAST-1 развороты, LAST форзац, LAST+1 закрыта (задняя сторона).
   Приложение зовёт Reader.open(книга, {slot, page}) и Reader.close(), файлы книги отдаёт через Reader.source(путь). */
window.Reader = (() => {
/* ---------- полёт: книга выходит с полки к читателю, раскрывается, потом закрывается и падает на своё место ----------
   Открывается и закрывается, как в The Reading Hour, встаёт на полку, как в Paper.
   Всё, что захочется поменять, собрано в двух таблицах. Дорожка: точки [секунда от касания, значение], между ними плавно.
   way    путь: 0 место на полке, 1 место на столе. У HOME последняя точка нарочно за концом полёта: книга приходит на полном ходу
   cover  обложка: 0 закрыта, 1 раскрыта
   table  насколько виден стол
   lift   на сколько книга приподнята к читателю (единица 100 мм)
   Есть и другие дорожки, сейчас они не нужны: rise выше прямой дороги, spin поворот вокруг вертикали, nod верхний край к читателю.
   at     когда звать полку: bar показать кнопки, leave вернуть комнату, soon положить тень на место книги */
const TAKE = {
  way:   [[0, 0], [.02, 0], [.44, 1]],
  cover: [[0, 0], [.33, 0], [.40, .27], [.46, .61], [.52, .825], [.60, .96], [.72, 1]],
  table: [[0, 0], [.06, 0], [.36, 1]],
  lift:  [[0, 0], [.02, 0], [.22, .40], [.46, 0]],
  open: .36, gap: .05, len: .74, at: { bar: .52 }     // когда раскрываться; через сколько за обложкой пойдут листы до закладки; всего
};
const HOME = {
  cover: [[0, 1], [.04, 1], [.20, 0]],
  way:   [[0, 1], [.16, 1], [.26, .963], [.34, .784], [.40, .488], [.46, 0], [.52, -.728]],
  table: [[0, 1], [.14, 1], [.32, 0]],
  lift:  [[0, 0], [.08, 0], [.24, .30], [.46, 0]],
  len: .46, at: { leave: .15, soon: .27 }
};
const $ = id => document.getElementById(id), { PI, sin, cos, atan, atan2, abs, min, max, exp, sqrt, hypot, floor, round } = Math;
const clamp = (v, a, b) => v < a ? a : v > b ? b : v, mix = (a, b, t) => a + (b - a) * t;
const sm = (a, b, v) => { v = clamp((v - a) / (b - a), 0, 1); return v * v * (3 - 2 * v); };
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const root = $('reader'), api = { on: {}, source: p => fetch(p).then(r => r.blob()) }, tell = (k, v) => api.on[k] && api.on[k](v);
function track(k, t) {                          // значение дорожки в секунду t: плавно и без выбросов за точки
  let i = 1; while (i < k.length - 1 && k[i][0] < t) i++; const [t0, a] = k[i - 1], [t1, b] = k[i], h = t1 - t0, q = clamp((t - t0) / h, 0, 1);
  const d = j => { if (j < 1 || j > k.length - 2) return 0; const l = (k[j][1] - k[j - 1][1]) / (k[j][0] - k[j - 1][0]), r = (k[j + 1][1] - k[j][1]) / (k[j + 1][0] - k[j][0]); return l * r > 0 ? 2 * l * r / (l + r) * h : 0; };
  return (2 * q - 3) * q * q * (a - b) + a + ((q - 2) * q + 1) * q * d(i - 1) + (q - 1) * q * q * d(i);
}

/* ---------- размеры книги: у каждой свои ---------- */
const BT = .022, G1 = -.005, ZG = .0235, ST = .014;                       // толщина крышки, раскрытые петли, дно сгиба, толщина корешка
const NX = 34, NY = 8, NV = (NX + 1) * (NY + 1);
const S = new Float32Array(NX + 1), DS = new Float32Array(NX), BF = new Float32Array(NX), FOLD = new Float32Array(NX + 1);
for (let i = 0; i < NX; i++) { const q = u => .25 * u + .75 * u * u, u = (q(i / NX) + q((i + 1) / NX)) / 2; BF[i] = 2 * (1 - (1 - u) * (1 - u)) - 1; }
let B = null, LAST = 0, W = 2.1, H = 2.8, N = 15, T = .1, LT = .0037, G = .05, BW = 2.13, BH = 2.826, XC = 1.115;
let leaf = [], front, back, all = [];
const body = k => ({ k, p: 0, v: 0, b: 0, tw: 0, to: 0, wait: 0, t: 0, drag: false, hint: 0 });
function measure(b) {                           // b.page и b.cover в миллиметрах: [ширина, высота] страницы; [ширина картины, корешок от, до]
  B = b; N = LAST = b.pages.length - 1; W = b.page[0] / 100; H = b.page[1] / 100; T = max(.052, (b.cover[2] - b.cover[1]) / 100); LT = (T - 2 * BT) / N; G = T / 2; BW = W + .03; BH = H + .026; XC = G + BW / 2;
  for (let i = 0; i <= NX; i++) { const u = i / NX; S[i] = W * (.25 * u + .75 * u * u); FOLD[i] = 1 - .30 * exp(-S[i] / .045) - .13 * exp(-S[i] / .20); }   // у сгиба свет гаснет
  for (let i = 0; i < NX; i++) DS[i] = S[i + 1] - S[i];
  leaf = Array.from({ length: N }, (_, k) => Object.assign(body(k), { sh: new Sheet })); front = body(-1); back = body(N); all = [front, ...leaf, back];
}

/* ---------- состояние ---------- */
let cur = -1, dirty = true, opened = false, lastTouch = 0;
let live = false, flight = null, pose0 = null, going = false, aimAt = null;  // книга на экране; полёт {k: таблица, t: секунда}; поза на полке; уходим на полку; куда раскроемся
const settled = o => !o.drag && !o.hint && o.p === o.to && o.wait <= 0;
const busyTurn = () => all.some(o => !settled(o));
const place = n => all.forEach(o => { o.p = o.to = n > o.k ? 1 : 0; o.v = o.b = o.tw = o.wait = o.hint = 0; o.drag = false; });

/* ---------- форма листа ---------- */
const R1 = .085, R2 = .46, BUMP = .018;
const topZ = n => BT + n * LT;
function rest(n, a, out) {                      // углы листа, лежащего на стопке из n листов
  const d = a * (topZ(n) - ZG); let x = 0, al = atan(d / R1);
  for (let i = 0; i < NX; i++) {
    const m = x + DS[i] * .5 * cos(al);
    al = out[i] = atan(d / R1 * exp(-m / R1) + a * BUMP / R2 * (1 - m / R2) * exp(1 - m / R2)); x += DS[i] * cos(al);
  }
}
class Sheet {
  constructor() { for (const k of ['X', 'Z', 'A', 'F', 'K']) this[k] = new Float32Array(NV); this.aR = new Float32Array(NX); this.aL = new Float32Array(NX); this.seg = new Float32Array(NX); }
  row(r, x, z, ang) {                           // точки ряда по углам отрезков
    let o = r * (NX + 1); this.X[o] = x; this.Z[o] = z; this.A[o] = ang[0];
    for (let i = 0; i < NX; i++) { o++; x += cos(ang[i]) * DS[i]; z += sin(ang[i]) * DS[i]; this.X[o] = x; this.Z[o] = z; this.A[o] = i < NX - 1 ? (ang[i] + ang[i + 1]) / 2 : ang[i]; }
  }
  rows() { for (let r = 1; r <= NY; r++) for (const q of [this.X, this.Z, this.A]) q.copyWithin(r * (NX + 1), 0, NX + 1); return this; }
}
const env = { a: 1, xR: 0, xL: 0, zR: ZG, zL: ZG };   // раскрытость сгиба и начало листов справа и слева
function bend(L, y, out) {                      // углы листа в полёте; y от -.5 (низ) до .5
  const p0 = L.p, p = clamp(p0 - L.tw * y * 4 * p0 * (1 - p0), 0, 1), k = 2 * L.b * p * (1 - p);
  for (let i = 0; i < NX; i++) { const w = clamp(p + k * BF[i], 0, 1); out[i] = (1 - w) * L.sh.aR[i] + w * (PI - L.sh.aL[i]); }
}
const tmp = new Float32Array(NX);
function leafX(L, y, s) {                       // где по x точка листа на расстоянии s от сгиба
  bend(L, y, tmp); let x = mix(env.xR, env.xL, L.p), q = 0;
  for (let i = 0; i < NX; i++) { const d = min(DS[i], s - q); if (d <= 0) break; x += cos(tmp[i]) * d; q += DS[i]; }
  return x;
}
/* крышки: угол, петля, внутренняя сторона */
function board(side) {                          // у закрытой книги между петлями вся толщина блока, у раскрытой крышки почти сходятся
  const L = side < 0, p = L ? front.p : back.p, e = sm(0, 1, p), q = mix(G, G1, sm(0, 1, front.p) * (1 - sm(0, 1, back.p))), psi = PI * p, g = PI / 2 * (L ? 1 + e : e), d = L ? 1 : -1;
  return { psi, hx: d * q + 2 * q * cos(g), hz: 2 * q * sin(g), nx: d * sin(psi), nz: -d * cos(psi) };
}
function pasted(sh, side) {                     // форзац, приклеенный к крышке
  const q = board(side), dx = cos(q.psi), dz = sin(q.psi), gx = side < 0 ? env.xR : env.xL, gz = side < 0 ? env.zR : env.zL;
  const bx = q.hx + q.nx * (BT + .0015) + dx * .006, bz = q.hz + q.nz * (BT + .0015) + dz * .006, l = hypot(bx - gx, bz - gz) || 1e-6;
  for (let i = 0; i <= NX; i++) {
    const s = S[i];
    if (s < l) { sh.X[i] = mix(gx, bx, s / l); sh.Z[i] = mix(gz, bz, s / l); } else { sh.X[i] = bx + dx * (s - l); sh.Z[i] = bz + dz * (s - l); }
  }
  const a0 = clamp(atan2(bz - gz, bx - gx), 0, PI);
  for (let i = 0; i <= NX; i++) sh.A[i] = S[i] < l * .8 ? mix(a0, q.psi, S[i] / l) : q.psi;
  return sh.rows();
}

/* ---------- свет: мягкое окно слева сверху, считаем в разрезе книги ---------- */
const L0 = .62, L1 = .55, LP = 1.95, BO = .27, EPS = 1e-3;
const lit = (a, b, n) => b <= a ? 0 : L0 * (sin(b - n) - sin(a - n)) + L1 * .5 * ((b - a) * cos(LP - n) + .5 * (sin(2 * b - LP - n) - sin(2 * a - LP - n)));
const E0 = lit(0, PI, PI / 2), glow = (a, b, n) => { if (b < a) b = a; return (lit(a, b, n) + BO * (2 - sin(b - n) + sin(a - n))) / E0; };
function wedge(A, C) {                          // A слева, C справа: лицо C и оборот A смотрят друг на друга
  for (let r = 0; r <= NY; r++) {
    const o = r * (NX + 1), y = (r / NY - .5) * H, up = H / 2 - y, dn = H / 2 + y;
    for (let i = 0; i <= NX; i++) {
      let x = A.X[o + i], z = A.Z[o + i], n = A.A[o + i] - PI / 2, q = -1e9, d = 1e9, far = 0, a, b;
      for (let j = i + 1; j <= NX; j++) { const h = A.Z[o + j] - z; if (h > EPS) q = max(q, (A.X[o + j] - x) / h); }
      for (let j = 0; j <= NX; j++) { const h = C.Z[o + j] - z; if (h > EPS) { const c = (C.X[o + j] - x) / h; if (c < d) { d = c; far = h * h * (1 + c * c); } } }
      b = min(A.A[o + i], q > -1e8 ? atan2(1, q) : PI); a = d < 1e8 ? atan2(1, d) : 0;
      let f = d < 1e8 ? .5 * (up / sqrt(up * up + far) + dn / sqrt(dn * dn + far)) : 0;
      A.K[o + i] = mix(glow(0, b, n), glow(a, b, n), f);
      x = C.X[o + i]; z = C.Z[o + i]; n = C.A[o + i] + PI / 2; q = 1e9; d = -1e9; far = 0;
      for (let j = i + 1; j <= NX; j++) { const h = C.Z[o + j] - z; if (h > EPS) q = min(q, (C.X[o + j] - x) / h); }
      for (let j = 0; j <= NX; j++) { const h = A.Z[o + j] - z; if (h > EPS) { const c = (A.X[o + j] - x) / h; if (c > d) { d = c; far = h * h * (1 + c * c); } } }
      a = max(C.A[o + i], q < 1e8 ? atan2(1, q) : 0); b = d > -1e8 ? atan2(1, d) : PI;
      f = d > -1e8 ? .5 * (up / sqrt(up * up + far) + dn / sqrt(dn * dn + far)) : 0;
      C.F[o + i] = mix(glow(a, PI, n), glow(a, b, n), f);
    }
  }
}

/* ---------- WebGL ---------- */
const cv = $('gl'), gl = cv.getContext('webgl2', { antialias: true, alpha: true, premultipliedAlpha: true, powerPreference: 'high-performance' });
const VS = `#version 300 es
layout(location=0) in vec3 p; layout(location=1) in vec3 n; layout(location=2) in vec2 t; layout(location=3) in float s;
uniform mat4 uVP,uM; out vec3 vP,vN; out vec2 vT; out float vS;
void main(){ vec4 w=uM*vec4(p,1.); vP=w.xyz; vN=mat3(uM)*n; vT=t; vS=s; gl_Position=uVP*w; }`;
const HEAD = `#version 300 es
precision highp float; in vec3 vP,vN; in vec2 vT; in float vS; uniform vec3 uEye; out vec4 o;
const vec3 SUN=normalize(vec3(-.50,.42,.76));
vec3 dim(float s){ return pow(vec3(clamp(s,0.,1.6)),vec3(.52,.57,.44)); }      // тени сиреневые, как в книге
float shine(vec3 n,float k){ return pow(max(dot(normalize(n),normalize(SUN+normalize(uEye-vP))),0.),k); }`;
const FS = {
  page: HEAD + `uniform sampler2D uA,uB; uniform vec4 uRA,uRB; uniform float uMix,uGloss,uEdge;
void main(){
  if(uEdge>0.){ float v=vT.y*uEdge, w=fwidth(v), l=mix(.5,smoothstep(.0,.35,abs(fract(v)-.5)*2.),clamp(1.3-w,0.,1.)); o=vec4(vec3(.985,.955,.885)*(.80+.20*l)*dim(vS),1.); return; }
  vec3 c=mix(texture(uB,uRB.xy+vT*uRB.zw).rgb,texture(uA,uRA.xy+vT*uRA.zw,-.35).rgb,uMix);
  o=vec4(c*dim(vS)+uGloss*vec3(1.,.97,.9)*shine(vN,26.)*smoothstep(.15,.9,vS),1.); }`,
  cover: HEAD + `uniform sampler2D uA; uniform vec4 uRA; uniform vec3 uTurn; uniform float uLit,uGroove,uInner,uBW; uniform mat4 uM;
void main(){
  vec2 uv=uRA.xy+vT*uRA.zw; vec3 n=normalize(vN); float side=clamp(dot(n,normalize(vec3(-.6,.25,.75))),0.,1.), s=mix(uLit,mix(.26,1.05,side),clamp(1.-dot(n,mat3(uM)*vec3(0.,0.,-1.)),0.,1.));
  if(vS>.5){ vec3 c=texture(uA,uv,-.35).rgb; float g=0.,d=vT.x*uBW;
    if(uGroove>0.){ float k=(d-.078)/.026; g=exp(-k*k); n=normalize(n+mat3(uM)*vec3(-.55*k*g,0.,0.)); s*=1.-.20*g; s*=1.+.16*k*g; }
    o=vec4(c*dim(s)+vec3(1.,.97,.92)*(.16*shine(n,60.)+.10*shine(n,9.)-.028)*smoothstep(.2,.9,s),1.); return; }
  float g=fract(sin(dot(floor(vP.xy*90.),vec2(12.9898,78.233)))*43758.5453);
  o=vec4(uTurn*(.97+.05*g)*dim(mix(.30,1.08,side)*uInner),1.); }`,
  table: HEAD + `uniform sampler2D uA,uB; uniform mat3 uIn; uniform vec4 uBox0,uBox1; uniform vec2 uLift; uniform vec3 uSand,uSea; uniform float uTide,uTime,uDark,uShow; uniform vec4 uTile;
float E(float x){ x*=.7071; float a=abs(x),t=1.+a*(.278393+a*(.230389+a*(.000972+a*.078108))); t*=t; return .5+.5*sign(x)*(1.-1./(t*t)); }
float box(vec2 p,vec4 b,float s){ return max(0.,(E((p.x-b.x)/s)-E((p.x-b.z)/s))*(E((p.y-b.y)/s)-E((p.y-b.w)/s))); }
float shade(vec2 p,vec4 b,float h){ if(b.z<=b.x) return 0.; vec2 o=vec2(1.,-1.1);
  return 1.-(1.-.55*box(p-o*.012,b,.022+h*.10)/(1.+h*2.))*(1.-.42*box(p-o*(.05+h*.05),b,.085+h*.2))*(1.-.34*box(p-o*(.13+h*.12),b,.32+h*.3)); }
float edge(vec2 p,vec4 b){ vec2 c=(b.xy+b.zw)*.5,h=(b.zw-b.xy)*.5,q=abs(p-c)-h; return length(max(q,0.))+min(max(q.x,q.y),0.); }
void main(){
  vec2 w=vP.xy, l=(uIn*vec3(w,1.)).xy;
  vec3 c=texture(uA,w*uTile.xy+uTile.zw).rgb*uSand; float t=uTime;
  float n1=texture(uB,w*.21+vec2(t*.006,t*.010)).g, n2=texture(uB,w*.47+vec2(-t*.011,t*.007)).r;
  float N1=(n1-.726)*12., N2=(n2-.499)*10., shore=uTide+.16*sin(w.x*.9+.6)+.07*sin(w.x*2.3-t*.35)+.07*N1+.07*sin(t*.62), d=w.y-shore;
  if(uTide<20.){
    vec3 sea=texture(uB,w*.30+vec2(t*.010+.05*n2,t*.006)).rgb; sea=mix(sea,texture(uB,w*.30+vec2(.37-t*.008,.61+t*.005)).rgb,.5+.35*sin(t*.4+w.x*1.1+n1*5.));
    float wet=smoothstep(-.55,-.02,d+.18*(n2-.5)); c*=mix(vec3(1.),vec3(.70,.70,.80),wet*.75);
    float deep=smoothstep(0.,1.5,d), a=smoothstep(-.01,.03,d)*mix(.45,1.,smoothstep(0.,.55,d));
    sea=mix(sea*vec3(1.10,1.12,1.06)+.05,sea*vec3(.86,.94,1.03),deep)*uSea;
    c=mix(c,sea,a);
    float e1=smoothstep(.055,.0,abs(d-.035+.05*(n2-.5))), e2=smoothstep(.035,.0,abs(d-.30-.05*sin(t*.5+w.x)+.22*(n2-.5)))*.6;
    float b=min(edge(l,uBox0),uBox1.z>uBox1.x?edge(l,uBox1):9.), n3=(texture(uB,w*.17+vec2(-t*.004,t*.006),4.).g-.726)*22., q=b+.050*n3+.012*N2, ring=0.;
    for(int i=0;i<3;i++){ float r=fract(t*.055+float(i)/3.); ring+=smoothstep(.010+.026*r,0.,abs(q-.03-.46*r))*(1.-r)*smoothstep(0.,.15,r); }
    ring=(ring*.62*smoothstep(-.4,.8,N2*.7+n3*.5+sin(w.x*2.1+t*.13)*sin(w.y*1.7-t*.11))+.55*smoothstep(.055+.035*N2,.0,b))*smoothstep(.0,.25,d);
    float foam=clamp(max(max(e1,e2)*smoothstep(.36,.60,n2+.16*sin(w.x*7.+w.y*5.+t*.3)+.12),ring),0.,1.);
    c=mix(c,mix(vec3(1.),uSea,.45)*vec3(1.,.99,.96),foam*.9);
  }
  float s=1.-(1.-shade(l,uBox0,uLift.x))*(1.-shade(l,uBox1,uLift.y));
  c*=mix(vec3(1.),vec3(.30,.25,.44),s);
  float v=length(w*vec2(.20,.24)); c*=1.-uDark*smoothstep(.25,1.15,v);
  o=vec4(c*uShow,uShow); }`
};
let P, mesh, tx = {}, aniso;
function program(fs) {
  const g = gl.createProgram(); for (const [t, s] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, fs]]) { const h = gl.createShader(t); gl.shaderSource(h, s); gl.compileShader(h); gl.attachShader(g, h); if (!gl.getShaderParameter(h, gl.COMPILE_STATUS) && !gl.isContextLost()) throw Error(gl.getShaderInfoLog(h)); }
  gl.linkProgram(g); const u = {}, n = gl.getProgramParameter(g, gl.ACTIVE_UNIFORMS) || 0;
  for (let i = 0; i < n; i++) { const a = gl.getActiveUniform(g, i); u[a.name] = gl.getUniformLocation(g, a.name); }
  return { g, u };
}
class Mesh {                                    // x y z  nx ny nz  u v  свет
  constructor(verts, idx, dyn) {
    this.d = verts instanceof Float32Array ? verts : new Float32Array(verts); this.n = idx.length; this.va = gl.createVertexArray(); gl.bindVertexArray(this.va);
    this.vb = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, this.vb); gl.bufferData(gl.ARRAY_BUFFER, this.d, dyn ? gl.DYNAMIC_DRAW : gl.STATIC_DRAW);
    [[3, 0], [3, 12], [2, 24], [1, 32]].forEach(([c, o], i) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, c, gl.FLOAT, false, 36, o); });
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.ib = gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(idx), gl.STATIC_DRAW); gl.bindVertexArray(null);
  }
  send() { gl.bindBuffer(gl.ARRAY_BUFFER, this.vb); gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.d); }
  draw() { gl.bindVertexArray(this.va); gl.drawElements(gl.TRIANGLES, this.n, gl.UNSIGNED_SHORT, 0); }
  free() { gl.deleteVertexArray(this.va); gl.deleteBuffer(this.vb); gl.deleteBuffer(this.ib); }
}
const gridIdx = (nx, ny) => { const q = []; for (let r = 0; r < ny; r++) for (let i = 0; i < nx; i++) { const a = r * (nx + 1) + i, b = a + nx + 1; q.push(a, a + 1, b, b, a + 1, b + 1); } return q; };
function slab(w, h, t, rc, re) {                // крышка: скруглённая плита, z=0 лицо, z=t изнанка; s=1 там, где картинка: на лице и на торцах
  const v = [], q = [], out = [], M = 5;
  for (const [cx, cy, a0] of [[w - rc, h / 2 - rc, 0], [rc * .1, h / 2 - rc * .1, 1], [rc * .1, -h / 2 + rc * .1, 2], [w - rc, -h / 2 + rc, 3]]) for (let i = 0; i <= M; i++) { const a = (a0 + i / M) * PI / 2, r = a0 % 3 ? rc * .1 : rc; out.push([cx + r * cos(a), cy + r * sin(a), cos(a), sin(a)]); }
  const n = out.length, ring = (ins, z, nr, nz, s) => { const b = v.length / 9; for (const [x, y, ax, ay] of out) { const X = x - ax * ins, Y = y - ay * ins; v.push(X, Y, z, ax * nr, ay * nr, nz, X / w, .5 - Y / h, s); } return b; };
  const join = (a, b) => { for (let i = 0; i < n; i++) { const j = (i + 1) % n; q.push(a + i, a + j, b + i, b + i, a + j, b + j); } }, cap = b => { for (let i = 1; i < n - 1; i++) q.push(b, b + i, b + i + 1); };
  const k = .7071; cap(ring(re, 0, 0, -1, 1));
  let a = ring(re, 0, 0, -1, 1), b = ring(re * (1 - k), re * (1 - k), k, -k, 1); join(a, b); a = b; b = ring(0, re, 1, 0, 1); join(a, b);
  a = b; b = ring(0, t - re, 1, 0, 1); join(a, b); a = ring(0, t - re, 1, 0, 0); b = ring(re * (1 - k), t - re * (1 - k), k, k, 0); join(a, b); a = b; b = ring(re, t, 0, 1, 0); join(a, b); cap(b); return new Mesh(v, q);
}
function init() {                               // один раз на видеокарту: программы и гибкие листы
  P = {}; for (const k in FS) P[k] = program(FS[k]);
  const e = gl.getExtension('EXT_texture_filter_anisotropic'); aniso = e && [e.TEXTURE_MAX_ANISOTROPY_EXT, min(8, gl.getParameter(e.MAX_TEXTURE_MAX_ANISOTROPY_EXT))];
  const gi = gridIdx(NX, NY), dyn = n => new Float32Array(n * 9);
  mesh = {
    table: new Mesh([[-14, -12], [14, -12], [-14, 14], [14, 14]].flatMap(([x, y]) => [x, y, 0, 0, 0, 1, 0, 0, 1]), [0, 1, 2, 2, 1, 3]),
    L: new Mesh(dyn(NV), gi, 1), R: new Mesh(dyn(NV), gi, 1),
    side: Array.from({ length: 6 }, () => new Mesh(dyn(2 * (NX + 1)), gridIdx(NX, 1), 1)),
    leaf: Array.from({ length: 12 }, () => ({ f: new Mesh(dyn(NV), gi, 1), k: new Mesh(dyn(NV), gi, 1), e: new Mesh(dyn(2 * (2 * (NX + 1) + NY + 1)), rim(), 1) }))
  };
  tx = { one: texture(new ImageData(new Uint8ClampedArray([236, 200, 148, 255]), 1, 1)) };
  gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL);
}
function boards() {                             // крышки и корешок по размеру книги
  for (const k of ['cover', 'spine']) if (mesh[k]) mesh[k].free();
  mesh.cover = slab(BW, BH, BT, .022, .006); mesh.spine = slab(T, BH - .004, ST, .004, .004);
}
function rim() { const q = [], seg = (b, n) => { for (let i = 0; i < n; i++) q.push(b + 2 * i, b + 2 * i + 1, b + 2 * i + 2, b + 2 * i + 2, b + 2 * i + 1, b + 2 * i + 3); }; seg(0, NX); seg(2 * (NX + 1), NX); seg(4 * (NX + 1), NY); return q; }
function texture(img, wrap) {
  const t = gl.createTexture(), D = gl.TEXTURE_2D; gl.bindTexture(D, t); gl.texImage2D(D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img); gl.generateMipmap(D);
  gl.texParameteri(D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(D, gl.TEXTURE_WRAP_S, wrap || gl.CLAMP_TO_EDGE); gl.texParameteri(D, gl.TEXTURE_WRAP_T, wrap || gl.CLAMP_TO_EDGE);
  if (aniso) gl.texParameterf(D, aniso[0], aniso[1]); return t;
}

/* ---------- матрицы и камера ---------- */
const mul = (a, b) => { const o = new Float32Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3]; return o; };
const xf = (m, x, y, z) => { const w = m[3] * x + m[7] * y + m[11] * z + m[15]; return [(m[0] * x + m[4] * y + m[8] * z + m[12]) / w, (m[1] * x + m[5] * y + m[9] * z + m[13]) / w, w]; };
const FOV = 24 * PI / 180, view = { w: 1, h: 1, pad: [0, 0, 0, 0], z: 1, x: 0, y: 0 }, cam = { tilt: 0, d: 8, ox: 0, oy: 0, yaw: 0, xc: 0, up: 0 };
let VP, BM, eye = [0, 0, 8];
function camera(tilt, d, ox, oy, z = 1, x = 0, y = 0) {
  const c = cos(tilt), s = sin(tilt), f = 1 / Math.tan(FOV / 2), a = view.w / view.h, n = d * .35, F = d * 3, k = (F + n) / (n - F), l = 2 * F * n / (n - F);
  const V = new Float32Array([1, 0, 0, 0, 0, c, -s, 0, 0, s, c, 0, 0, 0, -d, 1]);          // взгляд на начало координат
  const Q = new Float32Array([f / a * z, 0, 0, 0, 0, f * z, 0, 0, -(ox * z + x), -(oy * z + y), k, -1, 0, 0, l, 0]);
  return mul(Q, V);
}
function fit(pts, tilt, yaw, xc, max = 1) {          // ближе всего, чтобы книга целиком помещалась в свободное место
  const [t, r, b, l] = view.pad, aw = 2 * (view.w - l - r) / view.w * max, ah = 2 * (view.h - t - b) / view.h * max, cy = cos(yaw), sy = sin(yaw);
  const Q = pts.map(([x, y, z]) => [(x - xc) * cy - y * sy, (x - xc) * sy + y * cy, z]), box = d => { const m = camera(tilt, d, 0, 0); let a = 9, c = -9, e = 9, g = -9; for (const q of Q) { const [X, Y] = xf(m, ...q); a = min(a, X); c = Math.max(c, X); e = min(e, Y); g = Math.max(g, Y); } return [a, c, e, g]; };
  let lo = 2.5, hi = 80; for (let i = 0; i < 26; i++) { const m = (lo + hi) / 2, [a, c, e, g] = box(m); if (c - a > aw || g - e > ah) lo = m; else hi = m; }
  const [a, c, e, g] = box(hi); return { tilt, yaw, xc, d: hi, ox: (l - r) / view.w - (a + c) / 2, oy: (b - t) / view.h - (e + g) / 2 };
}
let shots;
function frameShots() {
  const cs = (x0, x1, h) => [x0, x1].flatMap(x => [-BH / 2, BH / 2].flatMap(y => [[x, y, 0], [x, y, h]])), tall = view.h > view.w * 1.05;
  const o = fit(cs(-G1 - BW, G1 + BW, topZ(round(N / 2))), tall ? .36 : .24, 0, 0), f = fit(cs(G, G + BW, T), tall ? .52 : .50, -.085, XC, tall ? .80 : .92), b = fit(cs(-G - BW, -G, T), tall ? .52 : .50, .07, -XC, tall ? .80 : .92);
  VP = camera(o.tilt, o.d, o.ox, o.oy); cam.yaw = 0; shots = { o, f, b, t: { ...o, xc: XC }, top: onTable(view.w / 2, 0, 0)[1], low: onTable(view.w / 2, view.h, 0)[1] };
}
const ez = t => t * t * t * (t * (6 * t - 15) + 10);
function aim(t) {
  const f = 1 - ez(clamp(front.p * 1.08, 0, 1)), b = ez(clamp(back.p * 1.08 - .04, 0, 1)), n = max(1, f + b), o = shots.o;
  const fly = !flight ? 0 : flight.k === TAKE ? 1 : sm(0, .16, flight.t), k = (f + b) / n * (1 - fly);     // в полёте закрытая книга смотрит прямо на читателя и того же размера, что раскрытая
  let lift = 0; for (const L of leaf) lift = max(lift, 4 * L.p * (1 - L.p)); if (flight?.k === HOME) lift *= .2; for (const L of [front, back]) lift = max(lift, (flight ? .6 : 3.2) * L.p * (1 - L.p));
  for (const m of ['tilt', 'd', 'ox', 'oy', 'yaw', 'xc']) cam[m] = o[m] + (f * (mix(shots.f[m], shots.t[m], fly) - o[m]) + b * (shots.b[m] - o[m])) / n;
  cam.d *= 1 + .085 * lift; cam.tilt -= .075 * lift * (1 - (f + b) / n);
  if (k && !calm) { cam.yaw += k * .020 * sin(t * .55); cam.tilt += k * .018 * sin(t * .41 + 1); }
  cam.yaw += swing.x * k; cam.tilt = clamp(cam.tilt + swing.y * (1 - fly), -.1, 1.15);
  let up = 0, spin = 0, nod = 0;
  if (flight) {                                 // между полкой и столом: обложка сначала точно там, где стояла книга
    const v = m => flight.k[m] ? track(flight.k[m], flight.t) : 0, w = v('way'); cam.d = 1 / mix(1 / pose0.d, 1 / cam.d, w);
    for (const m of ['tilt', 'ox', 'oy', 'yaw', 'xc']) cam[m] = mix(pose0[m], cam[m], w); cam.oy += v('rise'); up = v('lift'); spin = v('spin'); nod = v('nod');
  }
  cam.up = up; VP = camera(cam.tilt, cam.d, cam.ox, cam.oy, view.z, view.x, view.y); eye = [0, -cam.d * sin(cam.tilt), cam.d * cos(cam.tilt)];
  const c = cos(cam.yaw), s = sin(cam.yaw), cn = cos(nod), sn = sin(nod), cs = cos(spin), ss = sin(spin);
  BM = mul(mul([c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, 0, 0, T / 2 + up, 1], [1, 0, 0, 0, 0, cn, sn, 0, 0, -sn, cn, 0, 0, 0, 0, 1]), mul([cs, 0, -ss, 0, 0, 1, 0, 0, ss, 0, cs, 0, 0, 0, 0, 1], [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -cam.xc, 0, -T / 2, 1]));
}
const shelfPose = r => ({ tilt: 0, yaw: 0, xc: XC, d: T + BH * view.h / (2 * Math.tan(FOV / 2) * r.height), ox: (2 * r.left + r.width) / view.w - 1, oy: 1 - (2 * r.top + r.height) / view.h });
const swing = { x: 0, y: 0, on: false };
function onTable(px, py, z = .05) {              // точка экрана -> координаты на столе; у раскрытой книги 0 на сгибе
  const X = 2 * px / view.w - 1, Y = 1 - 2 * py / view.h, m = VP, r = [[m[0] - X * m[3], m[4] - X * m[7], X * (m[11] * z + m[15]) - m[8] * z - m[12]], [m[1] - Y * m[3], m[5] - Y * m[7], Y * (m[11] * z + m[15]) - m[9] * z - m[13]]];
  const D = r[0][0] * r[1][1] - r[0][1] * r[1][0], x = (r[0][2] * r[1][1] - r[0][1] * r[1][2]) / D, y = (r[0][0] * r[1][2] - r[0][2] * r[1][0]) / D, c = cos(cam.yaw), s = sin(cam.yaw);
  return [x * c + y * s, -x * s + y * c];
}

/* ---------- сборка кадра ---------- */
const shL = new Sheet, shR = new Sheet; 
let flying = [], nL = 0, nR = N;
function shape() {
  const f = front.p, b = back.p; env.a = f < 1 ? sm(.05, .95, f) : 1 - sm(.05, .95, b);
  env.xR = f < 1 ? (G + ST + .002) * (1 - sm(.05, .95, f)) : 0; env.xL = b > 0 ? -(G + ST + .002) * sm(.05, .95, b) : 0;
  flying = leaf.filter(l => l.p > 0 && l.p < 1 || l.drag || l.hint); nL = flying.length ? flying[0].k : leaf.filter(l => l.p === 1).length; nR = N - nL - flying.length;
  const g = n => topZ(n) - env.a * (topZ(n) - ZG); env.zR = f < 1 ? g(nR) : ZG; env.zL = b > 0 ? g(nL) : ZG;
  if (nR > 0) { rest(nR, env.a, tmp); shR.row(0, env.xR, env.zR, tmp); shR.rows(); } else pasted(shR, 1);
  if (nL > 0) { rest(nL, env.a, tmp); for (let i = 0; i < NX; i++) tmp[i] = PI - tmp[i]; shL.row(0, env.xL, env.zL, tmp); shL.rows(); } else pasted(shL, -1);
  for (const l of flying) {
    rest(N - l.k - .5, env.a, l.sh.aR); rest(l.k + .5, env.a, l.sh.aL); const x = mix(env.xR, env.xL, l.p), z = mix(g(N - l.k - .5), g(l.k + .5), l.p);
    for (let r = 0; r <= NY; r++) { bend(l, r / NY - .5, tmp); l.sh.row(r, x, z, tmp); }
  }
  const q = [shL, ...flying.map(l => l.sh), shR]; for (let i = 0; i < q.length - 1; i++) wedge(q[i], q[i + 1]);
}
function face(m, sh, off, left, s) {             // сторона листа: off сдвиг по нормали, left какая половина разворота
  const d = m.d; let k = 0;
  for (let r = 0; r <= NY; r++) for (let i = 0; i <= NX; i++, k += 9) {
    const o = r * (NX + 1) + i, a = sh.A[o], nx = -sin(a), nz = cos(a), q = off < 0 ? -1 : 1;
    d[k] = sh.X[o] + nx * off; d[k + 1] = (r / NY - .5) * H; d[k + 2] = sh.Z[o] + nz * off; d[k + 3] = nx * q; d[k + 4] = 0; d[k + 5] = nz * q;
    d[k + 6] = left ? .5 - .5 * S[i] / W : .5 + .5 * S[i] / W; d[k + 7] = 1 - r / NY; d[k + 8] = s[o] * FOLD[i];
  }
  m.send();
}
function rimOf(m, sh) {                         // торец листа
  const d = m.d; let k = 0; const put = (o, y, s) => { const a = sh.A[o], nx = -sin(a) * LT / 2, nz = cos(a) * LT / 2; for (const q of [1, -1]) { d.set([sh.X[o] + nx * q, y, sh.Z[o] + nz * q, 0, 0, 1, 0, .5, s], k); k += 9; } };
  for (let i = 0; i <= NX; i++) put(i, -H / 2, .92); for (let i = 0; i <= NX; i++) put(NY * (NX + 1) + i, H / 2, .8); for (let r = 0; r <= NY; r++) put(r * (NX + 1) + NX, (r / NY - .5) * H, 1);
  m.send();
}
function stack(ms, sh, dir) {                   // боковины стопки: низ, верх, край
  const run = (m, pts, s) => { const d = m.d; pts.forEach(([x, y, z, zb, xb], i) => { d.set([xb ?? x, y, zb, 0, -1, 0, 0, 0, s * .86, x, y, z, 0, -1, 0, 0, 1, s], i * 18); }); m.send(); };
  const P0 = Array.from({ length: NX + 1 }, (_, i) => [sh.X[i], sh.Z[i]]);
  run(ms[0], P0.map(([x, z]) => [x, -H / 2, z, min(z, BT)]), .98); run(ms[1], P0.map(([x, z]) => [x, H / 2, z, min(z, BT)]), .7);
  const [ex, ez_] = P0[NX], bx = (dir > 0 ? env.xR : env.xL) + dir * (W - .004);
  run(ms[2], P0.map((_, i) => [ex, (i / NX - .5) * H, ez_, BT, bx]), dir > 0 ? .60 : .92);
}
const use = p => { gl.useProgram(p.g); gl.uniformMatrix4fv(p.u.uVP, false, VP); if (p.u.uEye) gl.uniform3fv(p.u.uEye, eye); if (p.u.uA) gl.uniform1i(p.u.uA, 0); if (p.u.uB) gl.uniform1i(p.u.uB, 1); return p.u; };
const bind = (i, t) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t || tx.one); };
const FULL = [0, 0, 1, 1], cell = n => { const e = .0012, [c, r] = B.grid; return [(n % c + e) / c, (floor(n / c) + e) / r, (1 - 2 * e) / c, (1 - 2 * e) / r]; };
function sheetTex(u, n) { const h = hi[n]; bind(0, h && h.t); bind(1, tx.low); gl.uniform4fv(u.uRA, FULL); gl.uniform4fv(u.uRB, tx.low ? cell(n) : FULL); gl.uniform1f(u.uMix, h && h.t ? h.m : 0); }

/* время суток вокруг книги: песок, вода, докуда дошло море (доля видимого стола сверху вниз), темнота по краям, светлые ли кнопки */
const DRY = -2;
const CLEAR = [[-1, [1, 1, 1], [1, 1, 1], DRY, .22, 0], [0, [1, 1, 1], [1, 1, 1], DRY, .22, 0]];
let SKY = CLEAR;                                 // приходит с книгой: [место, краска стола, краска воды, прилив, темнота, светлые кнопки]
function sky(n) { let i = 1; while (i < SKY.length - 1 && SKY[i][0] < n) i++; const a = SKY[i - 1], b = SKY[i], t = clamp((n - a[0]) / (b[0] - a[0]), 0, 1), v = (x, y) => x.map((q, j) => mix(q, y[j], t)); return { sand: v(a[1], b[1]), sea: v(a[2], b[2]), tide: mix(a[3], b[3], t), dark: mix(a[4], b[4], t), light: mix(a[5], b[5], t) }; }
let air = -1, skyNow = null;                  // плавно догоняет текущий разворот

function draw(t) {
  aim(t); shape(); const show = flight ? clamp(track(flight.k.table, flight.t), 0, 1) : 1;
  gl.viewport(0, 0, cv.width, cv.height); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  let u = use(P.table); const c = cos(cam.yaw), s = sin(cam.yaw), I = new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0]);
  const id = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]); gl.uniformMatrix4fv(u.uM, false, id);
  gl.uniformMatrix3fv(u.uIn, false, [c, -s, 0, s, c, 0, cam.xc, 0, 1]); bind(0, tx.table); bind(1, tx.sea);
  const q = [board(-1), board(1)].map(b => { const e = b.hx + BW * cos(b.psi); return [min(b.hx, e), max(b.hx, e), max(b.hz, b.hz + BW * sin(b.psi))]; });
  const flat = front.p < 1 ? 1 : 0, A = q[flat], C = q[1 - flat], join = C[2] < .06; // лежащая крышка и та, что в воздухе
  gl.uniform4f(u.uBox0, join ? min(A[0], C[0]) : A[0], -BH / 2, join ? max(A[1], C[1]) : A[1], BH / 2); gl.uniform4f(u.uBox1, join ? 0 : C[0], -BH / 2, join ? 0 : C[1], BH / 2); gl.uniform2f(u.uLift, cam.up, C[2] + cam.up);
  gl.uniform3fv(u.uSand, skyNow.sand); gl.uniform3fv(u.uSea, skyNow.sea); gl.uniform1f(u.uTide, skyNow.tide > DRY ? mix(shots.top, shots.low, skyNow.tide) : 99); gl.uniform1f(u.uTime, t % 3000); gl.uniform1f(u.uDark, skyNow.dark); gl.uniform4f(u.uTile, 1 / B.table[0], -1 / B.table[1], .5, .5); gl.uniform1f(u.uShow, show);
  if (show > 0) mesh.table.draw();

  u = use(P.cover); bind(0, tx.cover); gl.uniform3fv(u.uTurn, B.turn); gl.uniform1f(u.uBW, BW); const wide = front.p < 1 ? sm(0, .5, front.p) : 1 - sm(.5, 1, back.p); gl.uniform1f(u.uInner, mix(.36, 1, wide));
  const [bL, bR] = [board(-1), board(1)], M = (b, m) => mul(BM, new Float32Array([cos(b.psi), 0, sin(b.psi), 0, 0, 1 + .009 * wide, 0, 0, m * b.nx, 0, m * b.nz, 0, b.hx + .003 * cos(b.psi), 0, b.hz + .003 * sin(b.psi), 1])), [cw, x0, x1] = B.cover; // мм: ширина картины, корешок от и до
  const slabOf = (m, mat, r, l, g) => { gl.uniformMatrix4fv(u.uM, false, mat); gl.uniform4fv(u.uRA, r); gl.uniform1f(u.uLit, l); gl.uniform1f(u.uGroove, g); m.draw(); };
  slabOf(mesh.cover, M(bL, 1), [x1 / cw, 0, (cw - x1) / cw, 1], glow(bL.psi, PI, bL.psi + PI / 2), 1);
  slabOf(mesh.cover, M(bR, 1), [x0 / cw, 0, -x0 / cw, 1], glow(0, bR.psi, bR.psi - PI / 2), 1);
  // корешок: от петли правой крышки к петле левой
  const sx = bL.hx - bR.hx, sz = bL.hz - bR.hz, sl = hypot(sx, sz), dx = sx / sl, dz = sz / sl, k = (sl - .002) / T;
  if (sl > .012) { gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1.5, 2); slabOf(mesh.spine, mul(BM, new Float32Array([dx * k, 0, dz * k, 0, 0, 1, 0, 0, dz, 0, -dx, 0, bR.hx + dx * .001, 0, bR.hz + dz * .001, 1])), [x0 / cw, 0, (x1 - x0) / cw, 1], front.p < 1 ? .95 : .6, 0); gl.disable(gl.POLYGON_OFFSET_FILL); }

  u = use(P.page); gl.uniformMatrix4fv(u.uM, false, BM); gl.uniform1f(u.uGloss, 0);
  face(mesh.R, shR, 0, false, shR.F); face(mesh.L, shL, 0, true, shL.K);
  gl.uniform1f(u.uEdge, 0); sheetTex(u, N - nR); mesh.R.draw(); sheetTex(u, nL); mesh.L.draw();
  flying.slice(0, mesh.leaf.length).forEach((l, i) => {
    const m = mesh.leaf[i], e = 4 * l.p * (1 - l.p); face(m.f, l.sh, LT / 2, false, l.sh.F); face(m.k, l.sh, -LT / 2, true, l.sh.K); rimOf(m.e, l.sh);
    gl.uniform1f(u.uEdge, 0); gl.uniform1f(u.uGloss, .17 * min(1, e * 2)); sheetTex(u, l.k); m.f.draw(); sheetTex(u, l.k + 1); m.k.draw(); gl.uniform1f(u.uEdge, 1); m.e.draw();
  });
  if (nR) { stack(mesh.side.slice(0, 3), shR, 1); gl.uniform1f(u.uEdge, nR); mesh.side.slice(0, 3).forEach(m => m.draw()); }
  if (nL) { stack(mesh.side.slice(3), shL, -1); gl.uniform1f(u.uEdge, nL); mesh.side.slice(3).forEach(m => m.draw()); }
  gl.bindVertexArray(null);
}

/* ---------- движение ---------- */
const lead = (q, d) => d * (.48 - .80 * sm(.30, .88, q));
function move(o, dt) {
  if (o.drag) {
    const p = o.goal(), k = 1 - exp(-dt / .040), v = (p - o.p) * k / dt; o.v = mix(o.v, v, .35); o.p = clamp(o.p + (p - o.p) * k, 0, 1);
    o.b += (o.dir * .48 - o.b) * (1 - exp(-dt / .11)); o.tw += (o.dir * clamp(-2 * o.gy, -1, 1) * .30 - o.tw) * (1 - exp(-dt / .12)); return;
  }
  if (o.hint) {                                 // уголок сам приподнимается: за него можно потянуть
    o.hint += dt; const q = o.hint / 1.5, e = q < 1 ? sin(PI * q) ** 2 : 0; o.p = .036 * e; o.b = .5; o.tw = 1.15; if (q >= 1) { o.hint = 0; o.p = 0; o.b = o.tw = 0; } return;
  }
  if (o.wait > 0) { o.wait -= dt; return; }
  if (o.p === o.to) return;
  const d = o.to ? 1 : -1, stiff = o === front || o === back, K = stiff ? going || o.self ? 58 : 15 : o.self ? 110 : o.fast ? 62 : 27, C = 2 * sqrt(K) * .86; o.t += dt;
  const q = d > 0 ? o.p : 1 - o.p;
  o.v += (K * (o.to - o.p) * min(1, .10 + o.t / (o.self ? .12 : stiff ? .55 : .34)) - C * o.v) * dt; o.p += o.v * dt;
  o.b += (lead(q, d) - o.b) * (1 - exp(-dt / .09)); o.tw += (d * .24 * (1 - q) - o.tw) * (1 - exp(-dt / .12));
  if (o.p >= 1 && d > 0 || o.p <= 0 && d < 0 || abs(o.to - o.p) < .0012 && abs(o.v) < .02) { o.p = o.to; o.v = o.b = o.tw = 0; o.t = 0; }
}
function step(dt, t) {
  if (flight) {                                 // обложку ведёт таблица, листы за ней идут на своих пружинах
    const f = flight, K = f.k; f.t = min(f.t + dt, K.len); if (K.open && !f.open && f.t >= K.open) { f.open = true; go(aimAt || 0, 'self'); }
    const c = track(K.cover, f.t); front.p = K === TAKE ? max(front.p, c) : min(front.p, c); front.v = 0;
    for (const m in K.at) if (!f[m] && f.t >= K.at[m]) { f[m] = true; tell(m); }
  }
  const n = max(1, Math.ceil(dt * 125)), h = dt / n;
  for (let i = 0; i < n; i++) {
    for (const o of all) if (!flight || o !== front) move(o, h);
    // листы не обгоняют друг друга, крышка раньше листов
    let lim = clamp(front.p * 1.5 - .5, 0, 1); for (const l of leaf) { if (l.p > lim && !l.drag) { l.p = lim; l.v = min(l.v, 1); } lim = l.p >= 1 ? 1 : max(0, l.p - .09 * 4 * l.p * (1 - l.p) - .002); }
    if (back.p > 0 && !back.drag) back.p = min(back.p, clamp(leaf[N - 1].p * 1.5 - .5, 0, 1));
    let low = back.p > 0 ? clamp(back.p * 1.5, 0, 1) : 0; if (low > 0 && leaf[N - 1].p < low && !leaf[N - 1].drag) leaf[N - 1].p = low;
  }
  const tgt = -1 + front.p + leaf.reduce((a, l) => a + l.p, 0) + back.p, k = 1 - exp(-dt / .55);
  air = abs(tgt - air) < .002 ? tgt : air + (tgt - air) * k; skyNow = sky(air);
  for (const x of ['x', 'y']) if (!swing.on) swing[x] = abs(swing[x]) < .0005 ? 0 : swing[x] * exp(-dt / .18);
  let fade = false; for (const h of hi) if (h && h.t && h.m < 1) { h.m = min(1, h.m + dt / .25); fade = true; }
  if (zoomTo) { const e = 1 - exp(-dt / .09); for (const x of ['z', 'x', 'y']) view[x] += (zoomTo[x] - view[x]) * e; if (abs(zoomTo.z - view.z) < .002) { Object.assign(view, zoomTo); zoomTo = null; } }
  return { turn: busyTurn(), soft: fade || zoomTo || air !== tgt || swing.x || swing.y || swing.on, fly: !!flight, sea: !calm && skyNow.tide > -.6, idle: !calm && (front.p < 1 || back.p > 0) };
}
let raf = 0, last = 0, shown = 0, ready = false, zoomTo = null, slow = 0;
function kick() { if (!raf && ready && live && !document.hidden) raf = requestAnimationFrame(frame); }
function frame(ms) {
  raf = 0; if (!live || !ready) return; const dt = last ? clamp((ms - last) / 1000, .001, .05) : .016, s = step(dt, ms / 1000);
  const full = s.turn || s.soft || s.fly || going || dirty, any = full || s.sea || s.idle;
  if (full || ms - shown > 30) { draw(ms / 1000); shown = ms; dirty = false; }
  if (flight?.k === TAKE && !flight.seen) { flight.seen = true; tell('took'); }
  if (flight && flight.t >= flight.k.len) { const home = flight.k === HOME; flight = null; dirty = true; if (home) return gone(); front.p = front.to; tell('landed'); fill(); }
  if (s.turn && last) { slow = ms - last > 28 ? slow + 1 : max(0, slow - .5); if (slow > 14 && dpr > 1.3) { dpr = max(1.25, dpr * .8); slow = 0; size(); } }
  last = any ? ms : 0; ui(s.turn); if (any && live && !document.hidden) raf = requestAnimationFrame(frame);
}

/* ---------- размер окна ---------- */
let dpr = min(2, window.devicePixelRatio || 1);
function size() {
  const w = cv.clientWidth || innerWidth, h = cv.clientHeight || innerHeight, st = getComputedStyle($('safe')), px = k => parseFloat(st[k]) || 0;
  view.w = w; view.h = h; cv.width = round(w * dpr); cv.height = round(h * dpr);
  const bar = $('bar').getBoundingClientRect(), m = clamp(min(w, h) * .016, 6, 14);
  view.pad = [px('paddingTop') + m, px('paddingRight') + m, h - bar.top + 4, px('paddingLeft') + m]; frameShots(); if (flight) pose0 = shelfPose(api.slot(flight.k === HOME)); dirty = true; kick();
}

/* ---------- картинки ---------- */
let hi = [], filling = false, epoch = 0, job = null;
async function picture(path, book) {
  const b = await api.source(path, book); try { return await createImageBitmap(b); } catch { const i = new Image; i.src = URL.createObjectURL(b); await i.decode(); URL.revokeObjectURL(i.src); return i; }
}
const nap = ms => new Promise(r => setTimeout(r, ms));
async function fill() {                          // чёткие картинки: этот разворот и соседние, остальные из памяти убираем
  if (filling || !ready) return; filling = true; const e = epoch;
  try {
    for (; ;) {
      const c = clamp(aimAt ?? cur, 0, LAST), need = [c, c + 1, c - 1, c + 2].filter(n => n >= 0 && n <= LAST);
      hi.forEach((h, n) => { if (h && !need.includes(n) && !flying.some(l => l.k === n || l.k + 1 === n)) { gl.deleteTexture(h.t); hi[n] = null; } });
      const n = need.slice(0, 3).find(n => !hi[n]); if (n === undefined) break;
      const img = await picture(B.pages[n], B); while (e === epoch && (flight || going || busyTurn() && abs(n - cur) > 0)) await nap(60);
      if (e !== epoch) { img.close?.(); break; }  // книгу уже сменили
      hi[n] = { t: texture(img), m: live && !calm ? 0 : 1 }; img.close?.(); dirty = true; kick();
    }
  } catch (x) { console.warn(x); if (e === epoch) setTimeout(fill, 4000); } finally { filling = false; }
  if (e !== epoch) fill();
}
/* книга на видеокарте одна: размеры, обложка, стол и мелкие развороты новой книги сменяют прежние */
async function dress(b) {
  const e = ++epoch, list = [['cover', b.coverFile], ['low', b.low], ['table', b.tableFile], ['sea', b.seaFile]].filter(q => q[1]); ready = false;
  const im = await Promise.all(list.map(q => picture(q[1], b))); if (e !== epoch) { im.forEach(i => i.close?.()); return false; }
  if (!P) init(); for (const k of ['cover', 'low', 'table', 'sea']) if (tx[k]) { gl.deleteTexture(tx[k]); tx[k] = null; } for (const h of hi) if (h) gl.deleteTexture(h.t);
  measure(b); boards(); SKY = b.sky || CLEAR; hi = Array(LAST + 1).fill(null);
  list.forEach(([k], i) => { tx[k] = texture(im[i], k === 'sea' || k === 'table' ? gl.MIRRORED_REPEAT : 0); im[i].close?.(); });
  still(-1); ready = true; panel(); fill(); return true;
}
function prepare(b, page = -1) {                 // заранее вложить книгу в движок, на экране ничего не меняется
  if (live) return Promise.resolve(false); aimAt = page > 0 ? min(page, b.pages.length - 1) : 0;
  if (job?.b === b) { fill(); return job.p; }
  const j = job = { b }; return j.p = dress(b).catch(x => { if (job === j) job = null; throw x; });
}
const still = n => { cur = n; place(n); air = n; skyNow = sky(n); Object.assign(view, { z: 1, x: 0, y: 0 }); Object.assign(swing, { x: 0, y: 0, on: false }); zoomTo = null; };

/* ---------- с полки и на полку ---------- */
async function open(b, page = -1, instant) {     // page > 0: раскрыться сразу на закладке; instant: без полёта, например после перезагрузки
  if (!gl) return flat(b); if (!await prepare(b, page) && B !== b) return false;
  live = true; opened = false; last = 0; root.hidden = false; root.classList.add('on'); size();
  if (instant || calm) { still(clamp(page, instant ? -1 : 0, LAST + 1)); aimAt = null; flight = null; dirty = true; page_(); tell('took'); tell('landed'); }
  else { still(-1); pose0 = shelfPose(api.slot()); flight = { k: TAKE, t: 0 }; }
  lastTouch = performance.now(); kick(); fill(); return true;
}
function close() {                               // закрыть книгу и отправить её на место
  if (!live || going || flight) return; if (!gl || root.classList.contains('plain')) return gone(); drop(true); zoom(1); tell('closing');
  if (calm) { still(-1); return gone(); }
  going = true; aimAt = null; go(-1, 'self'); pose0 = shelfPose(api.slot(true)); flight = { k: HOME, t: front.p ? 0 : HOME.at.leave }; last = 0; kick();     // уже закрыта: сразу летим
}
function gone() { live = going = false; if (raf) cancelAnimationFrame(raf); raf = 0; if (wake.lock?.release) wake.lock.release().catch(() => { }); wake.lock = 0; if (gl) aimAt = 0; root.classList.remove('on', 'plain'); tell('home'); }

/* ---------- листание ---------- */
function go(n, by) {
  n = clamp(n, -1, LAST + 1); if (n === cur) return; const up = n > cur, ch = all.filter(o => (n > o.k ? 1 : 0) !== o.to), many = ch.length; if (!up) ch.reverse();
  const self = by === 'self', gap = going ? 0 : self ? min(.03, .2 / many) : many > 4 ? min(.085, 1.1 / many) : .14, hard = going ? 0 : self ? TAKE.gap : .55; let w = 0;
  for (const o of ch) { o.to = n > o.k ? 1 : 0; o.hint = 0; o.t = 0; o.fast = many > 2 || going; o.self = self; if (!o.drag) o.wait = w; w += o === front && up || o === back && !up ? hard : gap; }
  if (cur >= 0) opened = true; cur = n; aimAt = null; lastTouch = performance.now(); if (by !== 'drag' && view.z > 1.01) zoom(1);
  if (many) going ? rustle(front, 1) : rustle(ch[0], self ? min(many, 3) : many); page_(); fill(); dirty = true; kick();
}
const next = d => { const n = cur + d; if (flight || going) return; if (n < -1 || n > LAST + 1) close(); else go(n); };
function zoom(z, px = view.w / 2, py = view.h / 2) {
  z = clamp(z, 1, 3.2); const X = 2 * px / view.w - 1, Y = 1 - 2 * py / view.h, k = z / view.z, x = X - (X - view.x) * k, y = Y - (Y - view.y) * k; zoomTo = z === 1 ? { z, x: 0, y: 0 } : { z, ...inside(x, y, z) }; kick();
}
const inside = (x, y, z) => ({ x: clamp(x, 1 - z, z - 1), y: clamp(y, 1 - z, z - 1) });

/* пальцы и мышь */
const fingers = new Map; let g = null;
const at = e => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
const pick = dir => dir > 0 ? all.find(o => o.to === 0) : all.filter(o => o.to === 1).pop();
function edgeX(o, y, s, p) {                    // где на столе окажется точка s при повороте p
  if (o === front || o === back) { const was = o.p; o.p = p; const q = board(o === front ? -1 : 1); o.p = was; const e = o === front ? XC * (1 - ez(clamp(p * 1.08, 0, 1))) : -XC * ez(clamp(p * 1.08 - .04, 0, 1)); return q.hx + s * cos(q.psi) - e; }
  const was = o.p; o.p = p; const x = leafX(o, y, s); o.p = was; return x;
}
function grab(dir) {                            // лист или крышка под пальцем
  const o = pick(dir); if (!o) return false; const hard = o === front || o === back, x = g.b[0], near = hard ? 1 : x * dir > 0;
  for (const q of all) if (q.hint) { q.hint = 0; q.p = q.b = q.tw = 0; }
  const s = hard ? clamp(abs(o === front ? x + cam.xc - G : x + cam.xc + G), 1, BW) : clamp(abs(x), .95, W), p0 = o.p, x0 = x; let from = null;
  Object.assign(o, { wait: 0, t: 0, drag: true, dir, gy: clamp(g.b[1] / H, -.5, .5) }); g.o = o; g.dir = dir;
  o.goal = () => {
    const d = max(0, (x0 - g.b[0]) * dir) * (near ? 1 : 1.9), f = p => edgeX(o, o.gy, s, p); from ??= f(p0); const want = from - dir * d;
    let lo = 0, hi_ = 1; for (let i = 0; i < 15; i++) { const m = (lo + hi_) / 2; if (f(m) > want) lo = m; else hi_ = m; }
    return dir > 0 ? min(lo, p0 + d * .55) : max(hi_, p0 - d * .55);
  };
  return true;
}
const awake = () => live && ready && !flight && !going;
cv.addEventListener('pointerdown', e => {
  if (!awake()) return; cv.setPointerCapture?.(e.pointerId); fingers.set(e.pointerId, at(e)); wake(); lastTouch = performance.now();
  if (fingers.size === 2) { drop(true); const [a, b] = [...fingers.values()]; g = { pinch: hypot(a[0] - b[0], a[1] - b[1]), z: view.z, m: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], x: view.x, y: view.y, r: 1 }; zoomTo = null; return; }
  if (fingers.size > 2) return; const s = at(e); g = { s, t: performance.now(), b: onTable(...s), v: 0, lt: performance.now(), pan: view.z > 1.02, x: view.x, y: view.y };
});
cv.addEventListener('pointermove', e => {
  if (!fingers.has(e.pointerId)) return hover(e); const p = at(e); fingers.set(e.pointerId, p); if (!g) return;
  if (g.pinch) {
    if (fingers.size < 2) return; const [a, b] = [...fingers.values()], m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], z = clamp(g.z * (g.r = hypot(a[0] - b[0], a[1] - b[1]) / g.pinch), .9, 3.4), k = z / g.z;
    const X0 = 2 * g.m[0] / view.w - 1, Y0 = 1 - 2 * g.m[1] / view.h, X = 2 * m[0] / view.w - 1, Y = 1 - 2 * m[1] / view.h; view.z = z; Object.assign(view, z > 1 ? inside(X - (X0 - g.x) * k, Y - (Y0 - g.y) * k, z) : { x: 0, y: 0 }); dirty = true; return kick();
  }
  const dx = p[0] - g.s[0], dy = p[1] - g.s[1], now = performance.now();
  if (g.pan) { if (hypot(dx, dy) > 6) g.moved = true; Object.assign(view, inside(g.x + 2 * dx / view.w, g.y - 2 * dy / view.h, view.z)); zoomTo = null; dirty = true; return kick(); }
  if (!g.o && !g.turn) {
    if (hypot(dx, dy) < 7) return; g.moved = true; const closed = cur < 0 || cur > LAST, off = closed && (abs(g.b[0]) > BW / 2 + .12 || abs(g.b[1]) > BH / 2 + .12);
    if (off || abs(dy) > abs(dx) * 1.7) { g.turn = closed; if (!closed) { g.dead = true; return; } swing.on = true; }
    else if (g.dead) return; else if (!grab(dx < 0 ? 1 : -1)) { g.dead = true; return; }
  }
  if (g.turn) { swing.x = clamp(dx / view.w * 1.6, -.9, .9); swing.y = clamp(-dy / view.h * .9, -.5, .5); return kick(); }
  if (g.o) { const b = onTable(...p), d = max(1, now - g.lt); g.v = mix(g.v, (b[0] - g.b[0]) / d * 1000, .4); g.b = b; g.lt = now; kick(); }
});
function drop(cancel) {
  swing.on = false; const o = g && g.o; if (!o) { kick(); return; } o.drag = false; o.t = .3; const v = -g.v * g.dir, q = g.dir > 0 ? o.p : 1 - o.p, still = performance.now() - g.lt > 90;
  if (!cancel && (still ? q > .42 : v > .9 && q > .015 || v > -.9 && q > .42)) go(g.dir > 0 ? o.k + 1 : o.k, 'drag'); else o.to = g.dir > 0 ? 0 : 1;
  o.t = 1; g = null; kick();
}
let tapAt = 0;
function up(e) {
  if (!fingers.delete(e.pointerId)) return; if (!awake()) { g = null; return; } wake(); if (!g) return;
  if (g.pinch) { if (!fingers.size) { const away = g.z < 1.02 && g.r < .66; g = null; if (view.z < 1.12) zoom(1); if (away && e.type === 'pointerup') close(); } return; }   // свели пальцы на целой странице: книга уходит на полку
  if (g.o) return drop(e.type === 'pointercancel'); const tap = !g.moved && performance.now() - g.t < 450 && e.type === 'pointerup', b = g.b, s = g.s; drop(); g = null; if (!tap) return;
  const now = performance.now(), dbl = now - tapAt < 330; tapAt = now;
  if (cur < 0 || cur > LAST) return abs(b[0]) < BW / 2 + .1 && abs(b[1]) < BH / 2 + .1 ? go(cur < 0 ? 0 : LAST) : close();
  const edge = view.z < 1.05 && abs(b[1]) < H / 2 + .1 && abs(b[0]) > W * .70 && abs(b[0]) < W + .3;
  if (edge) { tapAt = 0; next(b[0] > 0 ? 1 : -1); } else if (dbl) { tapAt = 0; zoom(view.z > 1.05 ? 1 : 2.1, ...s); }
}
for (const k of ['pointerup', 'pointercancel']) cv.addEventListener(k, up);
function hover(e) { if (e.pointerType !== 'mouse' || !VP || !awake()) return; const [x, y] = onTable(...at(e)), c = cur < 0 || cur > LAST; cv.style.cursor = c ? 'pointer' : view.z > 1.05 ? 'move' : abs(y) < H / 2 && abs(x) < W + .1 ? abs(x) > W * .70 ? 'pointer' : 'grab' : 'default'; }
cv.addEventListener('wheel', e => { e.preventDefault(); if (!awake()) return; if (e.ctrlKey) { zoom(view.z * exp(-e.deltaY * .01), ...at(e)); if (zoomTo) { Object.assign(view, zoomTo); zoomTo = null; dirty = true; } } else if (abs(e.deltaX) > 24 && abs(e.deltaX) > abs(e.deltaY) && !busyTurn()) next(e.deltaX > 0 ? 1 : -1); }, { passive: false });
cv.addEventListener('touchmove', e => e.preventDefault(), { passive: false });
addEventListener('keydown', e => {
  if (!live || e.target.id === 'pos' && e.key.startsWith('Arrow') || e.altKey || e.metaKey || e.ctrlKey) return; const d = { ArrowRight: 1, PageDown: 1, ' ': 1, ArrowLeft: -1, PageUp: -1 }[e.key];
  if (d) { if (e.key === ' ' && e.target.tagName === 'BUTTON') return; e.preventDefault(); wake(); next(d); } else if (!awake()) return; else if (e.key === 'Escape') close(); else if (e.key === 'Home') go(-1); else if (e.key === 'End') go(LAST + 1);
});

/* ---------- звук ---------- */
let ac = null, bank = null, snd = [], mute = false; try { mute = localStorage.getItem('mute') === '1'; } catch { }
const SND = [1, 2, 3, 4].map(i => `snd/page${i}.mp3`);
function wake() {                               // только из касания: иначе iPad звук не включит
  if (!ac) { const A = window.AudioContext || window.webkitAudioContext; if (!A) return null; ac = new A; bank = Promise.all(SND.map(async (p, i) => { try { const b = await (await fetch(p)).arrayBuffer(); snd[i] = await new Promise((r, j) => ac.decodeAudioData(b, r, j)); } catch { } })); }
  if (ac.state !== 'running') ac.resume().catch(() => { });
  if (live && !wake.lock && navigator.wakeLock) { wake.lock = 1; navigator.wakeLock.request('screen').then(l => { wake.lock = l; l.addEventListener('release', () => wake.lock = 0); }, () => { wake.lock = 0; }); }
  return ac;
}
let turnNo = 0;
async function rustle(o, n) {
  if (mute || !ac) return; const hard = o === front || o === back, t = performance.now(), late = nap(350);
  await Promise.race([bank, late]); if (ac.state !== 'running') await Promise.race([ac.resume().catch(() => { }), late]);
  if (ac.state !== 'running' || performance.now() - t > 500) return;
  for (let i = 0; i < min(n, 9); i++) {
    const b = snd[turnNo++ % SND.length]; if (!b) return; const s = ac.createBufferSource(), v = ac.createGain(), slow = hard && !i;   // крышка шуршит ниже и громче листа
    s.buffer = b; s.playbackRate.value = (slow ? .58 : n > 2 ? 1.12 : .86) * (.96 + .08 * ((turnNo * .618) % 1)); v.gain.value = (slow ? .75 : .6) / sqrt(min(n, 4)); s.connect(v).connect(ac.destination); s.start(ac.currentTime + .03 + i * .10);
  }
}

/* ---------- панель ---------- */
const pos = $('pos'), walker = $('walker'), tip = $('tip'), sidle = () => { walker.classList.remove('go'); void walker.offsetWidth; walker.classList.add('go'); };
const title = v => v < 0 ? 'Обложка' : v > LAST ? 'Конец' : B.titles?.[v] || (v ? v < LAST ? 'Разворот ' + v : 'Конец' : 'Начало');
let markerUrl = '';
async function panel() {                         // дорожка по числу разворотов, на ней фигурка из этой книги
  pos.min = -1; pos.max = LAST + 1; $('walk').style.setProperty('--n', LAST + 2); cv.setAttribute('aria-label', `Книга «${B.name}». Листайте пальцем или стрелками.`); page_(); const b = B;
  try { const u = URL.createObjectURL(await api.source(b.marker, b)); if (B !== b) return URL.revokeObjectURL(u); walker.src = u; if (markerUrl) URL.revokeObjectURL(markerUrl); markerUrl = u; } catch { walker.removeAttribute('src'); }
}
function page_() {
  const n = clamp(cur, 0, LAST), name = title(cur); pos.value = cur; pos.setAttribute('aria-valuetext', name);
  walker.style.setProperty('--x', (cur + 1) / (LAST + 2)); sidle(); $('story').textContent = !live ? '' : cur < 0 ? B.name : cur > LAST ? 'Конец' : B.text?.[n] || name;
  if (live && !flight && !going) tell('page', cur);
}
let inkWas = null; function ui() { const l = skyNow.light > .5; if (l !== inkWas) { inkWas = l; root.classList.toggle('night', l); } }
const label = () => { const v = +pos.value; tip.textContent = title(v); tip.style.setProperty('--x', (v + 1) / (LAST + 2)); };
pos.addEventListener('input', () => { if (!awake()) return; label(); tip.classList.add('on'); walker.style.setProperty('--x', (+pos.value + 1) / (LAST + 2)); clearTimeout(pos.h); pos.h = setTimeout(() => { if (!awake()) return; wake(); go(+pos.value); }, 170); });
for (const k of ['change', 'blur']) pos.addEventListener(k, () => setTimeout(() => pos.held || tip.classList.remove('on'), 700));
/* фигурку можно взять в любом месте или поставить на любую точку дорожки: родной ползунок iPad слушается только середины */
const slide = e => { const r = pos.getBoundingClientRect(), v = clamp(round((e.clientX - r.left - 32) / (r.width - 64) * (LAST + 2)) - 1, -1, LAST + 1); if (v !== +pos.value) { pos.value = v; pos.dispatchEvent(new Event('input')); } };
pos.addEventListener('pointerdown', e => { if (e.button) return; e.preventDefault(); pos.setPointerCapture?.(e.pointerId); pos.held = true; label(); tip.classList.add('on'); sidle(); slide(e); });
pos.addEventListener('pointermove', e => { if (pos.held) slide(e); });
for (const k of ['pointerup', 'pointercancel']) pos.addEventListener(k, () => { pos.held = false; wake(); setTimeout(() => pos.held || tip.classList.remove('on'), 700); });
pos.addEventListener('touchstart', e => e.preventDefault(), { passive: false });
$('prev').onclick = () => { wake(); next(-1); }; $('next').onclick = () => { wake(); next(1); }; $('shelfward').onclick = () => { wake(); close(); };
const bell = $('sound'), showBell = () => { bell.setAttribute('aria-pressed', !mute); bell.setAttribute('aria-label', mute ? 'Включить звук' : 'Выключить звук'); }; showBell();
bell.onclick = () => { mute = !mute; try { localStorage.setItem('mute', mute ? 1 : 0); } catch { } showBell(); wake(); if (!mute) rustle(leaf[0], 1); };
const D = document, R = D.documentElement, fsOn = () => D.fullscreenElement || D.webkitFullscreenElement, req = R.requestFullscreen || R.webkitRequestFullscreen, full = $('full');
if (!req || !(D.fullscreenEnabled || D.webkitFullscreenEnabled) || navigator.standalone || matchMedia('(display-mode: standalone),(display-mode: fullscreen)').matches) full.hidden = true;
full.onclick = async () => { wake(); try { if (fsOn()) await (D.exitFullscreen || D.webkitExitFullscreen).call(D); else await req.call(R); } catch { full.hidden = true; } };
for (const k of ['fullscreenchange', 'webkitfullscreenchange']) D.addEventListener(k, () => { full.setAttribute('aria-pressed', !!fsOn()); if (live) setTimeout(size, 60); });

/* подсказка: пока никто не листал, сами приподнимаются обложка и уголок страницы */
setInterval(() => { if (!awake() || calm || D.hidden || opened || busyTurn() || cur > 1 || view.z > 1.01) return; if (performance.now() - lastTouch > 3200) { (cur < 0 ? front : leaf[cur]).hint = .001; lastTouch = performance.now() + 3500; kick(); } }, 700);

/* запасной вид без WebGL2: просто лента разворотов */
async function flat(b) {
  B = b; LAST = b.pages.length - 1; live = true; root.hidden = false; root.classList.add('on', 'plain'); const box = $('flat'); box.replaceChildren(); tell('took'); tell('landed');
  for (const [i, p] of [b.coverFront, ...b.pages.slice(1, LAST)].entries()) { const m = new Image; m.alt = i ? title(i) : b.name; box.append(m); try { m.src = URL.createObjectURL(await api.source(p, b)); } catch { m.remove(); } if (!live) break; }
  return true;
}

/* видеокарта могла сбросить всё, пока приложение было свёрнуто: одеваем ту же книгу заново */
cv.addEventListener('webglcontextlost', e => { e.preventDefault(); ready = false; epoch++; P = null; });
cv.addEventListener('webglcontextrestored', async () => {
  if (!B) return; const n = cur, home = going || flight?.k === HOME, b = B; tx = {}; hi = []; flight = null; going = false; const j = job = { b }; j.p = dress(b);
  try { await j.p; } catch { job = null; return live && gone(); } if (!live) return; if (home) { still(-1); return gone(); } still(max(n, 0)); aimAt = null; size(); page_(); fill(); tell('landed');
});
D.addEventListener('visibilitychange', () => { if (!D.hidden) { last = 0; dirty = true; kick(); } });
new ResizeObserver(() => live && ready && size()).observe(cv);
Object.defineProperties(api, Object.getOwnPropertyDescriptors({ get live() { return live; }, get muted() { return mute; }, get moving() { return !!flight || going; }, get page() { return cur; } }));
return Object.assign(api, { open, close, prepare, wake, calm, ok: !!gl });
})();
