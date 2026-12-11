/* Módulo de mantenimiento predictivo · se acopla al tablero sin tocar monitor.js.
   Lee los valores que el tablero ya muestra (#vI, #vT, #vV, #tX, #tY, #tZ) una vez por segundo,
   así funciona igual en modo Demo y En vivo. Los umbrales salen de ⚙ Ajustes. */
(() => {
'use strict';
if (window.__pred) return; window.__pred = 1;
const HW = 50, HC = 30, MIN = 20;
let S = [], win = 300, hor = 900, st = 'nodata', TH;
const $ = id => document.getElementById(id);

const sty = document.createElement('style');
sty.textContent = `
#cajonPredictivo{position:fixed;top:0;right:0;bottom:0;width:min(1020px,100vw);max-width:100vw;overflow:auto;z-index:9999}
#cajonPredictivo:not([hidden]){display:block}
.pr{padding:4px 16px 18px}
.pr-top{display:flex;flex-wrap:wrap;gap:12px;align-items:center;margin:8px 0 12px}
.pr-top label{font-size:12px;opacity:.75;display:flex;gap:6px;align-items:center}
.pr select{font:inherit;color:inherit;background:rgba(128,128,128,.15);border:1px solid rgba(128,128,128,.35);border-radius:8px;padding:4px 8px}
.pr-ban{border:1px solid rgba(128,128,128,.3);border-left:6px solid #1f9d55;border-radius:10px;padding:10px 14px;margin-bottom:12px;background:rgba(128,128,128,.07)}
.pr-ban.wn{border-left-color:#d98a00}.pr-ban.er{border-left-color:#d6342c}.pr-ban.in{border-left-color:#7d8a97}.pr-ban b{display:block}
.pr-kp{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin-bottom:12px}
.pr-c{border:1px solid rgba(128,128,128,.3);border-radius:12px;padding:10px 12px;background:rgba(128,128,128,.07)}
.pr-c small{font-size:12px;opacity:.7}.pr-c .n{font-size:24px;font-weight:700;line-height:1.25}.pr-c .n span{font-size:12px;opacity:.7;font-weight:500}.pr-c .tr{font-size:12px;opacity:.7}
.pr-gr{display:grid;grid-template-columns:repeat(auto-fit,minmax(360px,1fr));gap:10px;margin-bottom:12px}
.pr-c h3{font-size:13px;margin:0 0 6px}
.pr canvas{width:100%;height:210px;display:block}
.pr-lg{display:flex;flex-wrap:wrap;gap:12px;font-size:12px;opacity:.75;margin-top:4px}
.pr-lg i{display:inline-block;width:14px;height:3px;border-radius:2px;margin-right:5px;vertical-align:middle}
.pr-tw{overflow-x:auto}.pr table{border-collapse:collapse;width:100%;min-width:640px}
.pr th,.pr td{padding:6px 9px;text-align:left;border-bottom:1px solid rgba(128,128,128,.25);white-space:nowrap}.pr th{font-size:12px;opacity:.7}
.pr-chip{padding:2px 9px;border-radius:99px;font-size:12px;font-weight:600;color:#fff}.pr-chip.ok{background:#1f9d55}.pr-chip.wn{background:#d98a00}.pr-chip.er{background:#d6342c}
.pr-note{font-size:12px;opacity:.7;margin:10px 0 0}
.pr-mini{display:inline-block;min-width:22px;padding:0 6px;border-radius:99px;font-size:11px;font-weight:700;text-align:center;background:rgba(128,128,128,.35);color:inherit}
.pr-mini.ok{background:#1f9d55;color:#fff}.pr-mini.wn{background:#d98a00;color:#fff}.pr-mini.er{background:#d6342c;color:#fff}
.pr-flot{position:fixed;right:12px;bottom:12px;z-index:9000}`;
document.head.appendChild(sty);

/* panel lateral (mismo mecanismo de cajón que Eventos y Ajustes) */
let velo = $('velo');
const cerrarTodo = () => { document.querySelectorAll('.cajon').forEach(c => c.hidden = true); velo.hidden = true; };
if (!velo) { velo = document.createElement('div'); velo.id = 'velo'; velo.className = 'velo'; velo.hidden = true; document.body.appendChild(velo); velo.onclick = cerrarTodo; }
const aside = document.createElement('aside');
aside.className = 'cajon'; aside.id = 'cajonPredictivo'; aside.hidden = true; aside.setAttribute('aria-label', 'Mantenimiento predictivo');
aside.innerHTML = `
<div class="chead">
  <div><span class="eyebrow">Mantenimiento predictivo</span><h2>Tendencias futuras</h2></div>
  <div class="vctl"><button type="button" class="btn ghost" id="prReset" title="Borrar el historial del pronóstico">↺ Reiniciar</button><button type="button" class="btn ghost icon" data-cerrar title="Cerrar">✕</button></div>
</div>
<div class="pr">
  <div class="pr-top">
    <label>Historial <select id="prWin"><option value="120">2 min</option><option value="300" selected>5 min</option><option value="600">10 min</option></select></label>
    <label>Pronóstico <select id="prHor"><option value="300">5 min</option><option value="900" selected>15 min</option><option value="1800">30 min</option><option value="3600">1 h</option></select></label>
  </div>
  <div class="pr-ban in" id="prBan"></div>
  <div class="pr-kp">
    <div class="pr-c"><small>♥ Índice de salud</small><div class="n" id="prKH">—</div><div class="tr" id="prTH"></div></div>
    <div class="pr-c"><small>⏳ Vida útil restante (RUL)</small><div class="n" id="prKR">—</div><div class="tr">hasta salud ≤ ${HC}</div></div>
    <div class="pr-c"><small>Primera variable en riesgo</small><div class="n" id="prKV">—</div><div class="tr" id="prTV"></div></div>
    <div class="pr-c"><small>Base del pronóstico</small><div class="n" id="prKN">0 <span>muestras</span></div><div class="tr">1 muestra = 1 s de operación</div></div>
  </div>
  <div class="pr-gr">
    <div class="pr-c"><h3>Índice de salud · pronóstico</h3><canvas id="prH"></canvas><div class="pr-lg"><span><i style="background:#4da3ff"></i>Histórico</span><span><i style="background:#4da3ff;opacity:.45"></i>Pronóstico y banda 95 %</span></div></div>
    <div class="pr-c"><h3>Temperatura del bobinado · tendencia futura</h3><canvas id="prT"></canvas><div class="pr-lg"><span><i style="background:#ff6258"></i>Medida</span><span><i style="background:#ff6258;opacity:.45"></i>Pronóstico</span></div></div>
    <div class="pr-c"><h3>Vibración · tendencia futura</h3><canvas id="prV"></canvas><div class="pr-lg"><span><i class="px" style="background:#4da3ff"></i>X</span><span><i class="py" style="background:#3ecf7a"></i>Y</span><span><i class="pz" style="background:#ff6258"></i>Z</span><span><i style="background:#a98aff"></i>Global (pronóstico)</span></div></div>
    <div class="pr-c"><h3>Corriente RMS · tendencia futura</h3><canvas id="prI"></canvas><div class="pr-lg"><span><i style="background:#f0a92e"></i>Medida</span><span><i style="background:#f0a92e;opacity:.45"></i>Pronóstico</span></div></div>
  </div>
  <div class="pr-c"><h3>Resumen predictivo por variable</h3><div class="pr-tw"><table><thead><tr><th>Variable</th><th>Actual</th><th>Tendencia</th><th id="prThH">En el horizonte</th><th>A precaución</th><th>A crítico</th><th>Estado</th></tr></thead><tbody id="prTb"></tbody></table></div></div>
  <p class="pr-note">Pronóstico por regresión lineal sobre los últimos 3 min (banda de confianza 95 %). Índice de salud: cercanía ponderada de temperatura, vibración y corriente a sus umbrales críticos (100 = sano, ${HC} = crítico). Los umbrales se toman de ⚙ Ajustes; la corriente usa 110 % y 125 % de la nominal. Con el motor detenido (corriente bajo la zona muerta) no se agregan muestras.</p>
</div>`;
document.body.appendChild(aside);
aside.querySelector('[data-cerrar]').addEventListener('click', () => { aside.hidden = true; velo.hidden = true; });

const btn = document.createElement('button');
btn.type = 'button'; btn.className = 'btn ghost'; btn.title = 'Mantenimiento predictivo: tendencias futuras';
btn.innerHTML = '🔮 Predictivo <span class="pr-mini" id="prMini">—</span>';
const ref = document.querySelector('[data-cajon="cajonAjustes"]');
if (ref && ref.parentNode) ref.parentNode.insertBefore(btn, ref);
else { const c = document.querySelector('.controls'); if (c) c.appendChild(btn); else { btn.className += ' pr-flot'; document.body.appendChild(btn); } }
btn.addEventListener('click', () => {
  const abierto = !aside.hidden; cerrarTodo();
  if (!abierto) { aside.hidden = false; velo.hidden = false; }
});

/* lectura del tablero */
const rd = id => { const e = $(id); return e ? parseFloat(String(e.textContent).replace(',', '.')) : NaN; };
const num = (k, d) => { const e = document.querySelector('[data-k="' + k + '"]'); const v = e ? parseFloat(e.value) : NaN; return isFinite(v) && v > 0 ? v : d; };
const thr = () => { const iN = num('iNom', 5), vw = num('vibMed', 120);
  return { T: { b: 40, w: num('tWarn', 80), c: num('tCrit', 100) }, V: { b: vw * .25, w: vw, c: num('vibAlt', 220) }, I: { b: iN, w: iN * 1.1, c: iN * 1.25 }, z: num('iZona', .1) }; };
const cl = (x, a, b) => Math.max(a, Math.min(b, x));
const pr = (x, o) => cl((x - o.b) / (o.c - o.b), 0, 1);
const health = (T, v, i) => { const p = [pr(T, TH.T), pr(v, TH.V), pr(i, TH.I)]; return 100 * (1 - Math.min(1, .6 * Math.max(...p) + .4 * (p[0] + p[1] + p[2]) / 3)); };

function reset() { S = []; st = 'nodata'; render(); }
function sample() {
  const i = rd('vI'), T = rd('vT'), v = rd('vV');
  if (![i, T, v].every(isFinite)) { st = 'nodata'; return; }
  if (i < thr().z) { st = 'stopped'; return; }
  st = 'ok';
  const f = (id) => { const x = rd(id); return isFinite(x) ? x : v / 1.7; };
  const s = { i, T, v, vx: f('tX'), vy: f('tY'), vz: f('tZ') }, p = S[S.length - 1];
  s.Te = p ? p.Te * .92 + T * .08 : T; s.ve = p ? p.ve * .92 + v * .08 : v; s.ie = p ? p.ie * .92 + i * .08 : i;
  S.push(s); if (S.length > 5000) S.shift();
}

/* pronóstico */
function fit(f, n = 180) {
  const a = S.slice(-n), m = a.length; let sx = 0, sy = 0, sxx = 0, sxy = 0;
  a.forEach((s, j) => { const y = f(s); sx += j; sy += y; sxx += j * j; sxy += j * y; });
  const b = (m * sxy - sx * sy) / (m * sxx - sx * sx), c = (sy - b * sx) / m; let ss = 0;
  a.forEach((s, j) => { const e = f(s) - (c + b * j); ss += e * e; });
  return { a: c + b * (m - 1), m: b, sd: Math.sqrt(ss / Math.max(1, m - 2)), n: m };
}
const bd = (F, k) => 1.96 * F.sd * Math.sqrt(1 + 3 * (k / F.n) ** 2), at = (F, k) => F.a + F.m * k;
const fc3 = F => k => { const m = at(F, k), b = bd(F, k); return [m, m - b, m + b]; };
const ttt = (F, th) => F.a >= th ? 0 : F.m <= 1e-7 ? Infinity : (th - F.a) / F.m;
const fmt = s => { if (s === Infinity) return 'No se alcanza'; if (s <= 0) return 'Superado'; if (s < 60) return Math.round(s) + ' s'; if (s < 3600) return Math.round(s / 60) + ' min'; if (s < 86400) { const h = Math.floor(s / 3600); return h + ' h ' + Math.round(s % 3600 / 60) + ' min'; } return '> 24 h'; };
const short = s => s < 3600 ? Math.round(s / 60) + ' min' : (s / 3600) + ' h';
const arrow = (m, u, dec) => { const v = m * 60; return Math.abs(v) < .5 * Math.pow(10, -dec) ? '→ estable' : (v > 0 ? '▲ +' : '▼ ') + v.toFixed(dec) + ' ' + u + '/min'; };
const col = (v, fb) => getComputedStyle(document.documentElement).getPropertyValue(v).trim() || fb;

function chart(id, o) {
  const cv = $(id), r = cv.getBoundingClientRect(); if (!r.width || S.length < 2) return;
  const d = devicePixelRatio || 1; cv.width = r.width * d; cv.height = r.height * d;
  const g = cv.getContext('2d'); g.setTransform(d, 0, 0, d, 0, 0);
  const tx = getComputedStyle(aside).color, W = r.width, H = r.height, L = 44, R = 10, Tp = 8, B = 22, pw = W - L - R, ph = H - Tp - B, tot = win + hor,
    X = k => L + (k + win) / tot * pw, m = S.length - 1, a0 = Math.max(0, m - win);
  let lo = Infinity, hi = -Infinity; const up = v => { lo = Math.min(lo, v); hi = Math.max(hi, v); };
  o.series.forEach(s => { for (let j = a0; j <= m; j++) up(s.f(S[j])); });
  const e = o.fc(hor); up(e[1]); up(e[2]); o.thr.forEach(q => up(q[0]));
  if (o.ymin != null) lo = o.ymin; else lo -= (hi - lo) * .06;
  if (o.ymax != null) hi = o.ymax; else hi += (hi - lo) * .06;
  const Y = v => Tp + (1 - (v - lo) / (hi - lo)) * ph; g.font = '11px system-ui,sans-serif';
  g.fillStyle = 'rgba(120,170,255,.07)'; g.fillRect(X(0), Tp, X(hor) - X(0), ph);
  g.lineWidth = 1; g.textAlign = 'right';
  for (let q = 0; q <= 4; q++) { const v = lo + (hi - lo) * q / 4, y = Y(v);
    g.strokeStyle = 'rgba(128,128,128,.25)'; g.beginPath(); g.moveTo(L, y); g.lineTo(W - R, y); g.stroke();
    g.fillStyle = tx; g.globalAlpha = .7; g.fillText(v.toFixed(o.dec), L - 5, y + 3); g.globalAlpha = 1; }
  g.textAlign = 'left';
  o.thr.forEach(q => { const y = Y(q[0]); g.strokeStyle = q[1]; g.fillStyle = q[1]; g.setLineDash([5, 4]); g.beginPath(); g.moveTo(L, y); g.lineTo(W - R, y); g.stroke(); g.setLineDash([]); g.fillText(q[2] + ' ' + q[0].toFixed(o.dec), L + 4, y - 3); });
  const sp = Math.max(1, Math.round(hor / 120)), c0 = o.series[o.main].c;
  g.globalAlpha = .18; g.fillStyle = c0; g.beginPath();
  for (let k = 0; k <= hor; k += sp) g.lineTo(X(k), Y(o.fc(k)[2]));
  for (let k = hor; k >= 0; k -= sp) g.lineTo(X(k), Y(o.fc(k)[1]));
  g.closePath(); g.fill(); g.globalAlpha = 1;
  o.series.forEach(s => { g.strokeStyle = s.c; g.lineWidth = s.w; g.beginPath(); for (let j = a0; j <= m; j++) { const x = X(j - m), y = Y(s.f(S[j])); j == a0 ? g.moveTo(x, y) : g.lineTo(x, y); } g.stroke(); });
  g.strokeStyle = c0; g.lineWidth = 2; g.setLineDash([6, 4]); g.beginPath();
  for (let k = 0; k <= hor; k += sp) { const x = X(k), y = Y(o.fc(k)[0]); k ? g.lineTo(x, y) : g.moveTo(x, y); }
  g.stroke(); g.setLineDash([]);
  g.strokeStyle = tx; g.globalAlpha = .5; g.lineWidth = 1; g.beginPath(); g.moveTo(X(0), Tp); g.lineTo(X(0), Tp + ph); g.stroke();
  g.fillStyle = tx; g.globalAlpha = .7; g.textAlign = 'center';
  g.fillText('−' + short(win), X(-win) + 14, H - 6); g.fillText('Ahora', X(0), H - 6); g.fillText('+' + short(hor / 2), X(hor / 2), H - 6);
  g.textAlign = 'right'; g.fillText('+' + short(hor), W - R, H - 6); g.globalAlpha = 1;
}

function banner(cls, html) { const b = $('prBan'); b.className = 'pr-ban ' + cls; b.innerHTML = html; }
function render() {
  TH = thr(); const n = S.length, mini = $('prMini');
  $('prKN').innerHTML = n + ' <span>muestras</span>';
  if (n < MIN) {
    mini.textContent = '—'; mini.className = 'pr-mini'; $('prTb').innerHTML = '';
    ['prKH', 'prKR', 'prKV'].forEach(i => $(i).textContent = '—'); ['prTH', 'prTV'].forEach(i => $(i).textContent = '');
    banner('in', st === 'nodata' && !n ? '<b>Esperando datos…</b>Conecte el ESP32 o active el modo Demo; el pronóstico empieza con ' + MIN + ' muestras.'
      : st === 'stopped' ? '<b>Motor detenido</b>El pronóstico se reanuda cuando el motor arranque.' : '<b>Recopilando datos…</b>' + n + ' de ' + MIN + ' muestras.');
    ['prH', 'prT', 'prV', 'prI'].forEach(i => { const c = $(i); c.getContext('2d').clearRect(0, 0, c.width, c.height); });
    return;
  }
  const s = S[n - 1], FT = fit(q => q.T), FV = fit(q => q.v), FI = fit(q => q.i);
  const fH = k => { const bT = bd(FT, k), bV = bd(FV, k), bI = bd(FI, k), T = at(FT, k), V = at(FV, k), I = at(FI, k);
    return [health(T, V, I), health(T + bT, V + bV, I + bI), health(T - bT, V - bV, I - bI)]; };
  const cross = th => { if (health(FT.a, FV.a, FI.a) <= th) return 0; for (let k = 5; k <= 28800; k += 5) if (fH(k)[0] <= th) return k; return Infinity; };
  const rul = cross(HC), rw = cross(HW), h0 = health(FT.a, FV.a, FI.a);
  const hs = h0 >= 75 ? ['Bueno', 'ok'] : h0 >= HW ? ['Vigilancia', 'wn'] : h0 >= HC ? ['Alerta', 'wn'] : ['Crítico', 'er'];
  mini.textContent = Math.round(h0); mini.className = 'pr-mini ' + hs[1]; mini.title = 'Índice de salud: ' + hs[0];
  $('prKH').innerHTML = h0.toFixed(0) + ' <span>/ 100</span>'; $('prTH').textContent = hs[0];
  $('prKR').innerHTML = rul === Infinity ? '> 8 <span>h</span>' : fmt(rul).replace(' min', ' <span>min</span>');
  const R = [['Temperatura', '°C', FT, TH.T, 1], ['Vibración global', 'mg', FV, TH.V, 0], ['Corriente', 'A', FI, TH.I, 2]], lines = []; let h = '';
  R.forEach(r => { const [nm, u, F, T, dc] = r, e = F.a + F.m * hor, tc = ttt(F, T.c),
      es = F.a >= T.c ? ['Crítico', 'er'] : F.a >= T.w ? ['Precaución', 'wn'] : tc < hor ? ['Tendencia riesgosa', 'wn'] : ['Normal', 'ok'];
    h += `<tr><td>${nm}</td><td>${F.a.toFixed(dc)} ${u}</td><td>${arrow(F.m, u, dc + (dc < 2 ? 1 : 0))}</td><td>${e.toFixed(dc)} ± ${bd(F, hor).toFixed(dc)} ${u}</td><td>${fmt(ttt(F, T.w))}</td><td>${fmt(tc)}</td><td><span class="pr-chip ${es[1]}">${es[0]}</span></td></tr>`;
    if (tc < Infinity) lines.push([tc, nm.toLowerCase()]); });
  const he = fH(hor);
  h += `<tr><td><b>Índice de salud</b></td><td>${h0.toFixed(0)}</td><td>${arrow((fH(60)[0] - h0) / 60, 'pts', 1)}</td><td>${he[0].toFixed(0)} (${he[1].toFixed(0)}–${he[2].toFixed(0)})</td><td>${fmt(rw)}</td><td>${fmt(rul)}</td><td><span class="pr-chip ${hs[1]}">${hs[0]}</span></td></tr>`;
  $('prTb').innerHTML = h; $('prThH').textContent = 'En +' + short(hor);
  lines.sort((a, b) => a[0] - b[0]);
  $('prKV').textContent = lines.length ? lines[0][1].replace(/^./, c => c.toUpperCase()) : 'Ninguna'; $('prTV').textContent = lines.length ? 'crítico en ~' + fmt(lines[0][0]) : 'sin umbral a la vista';
  const pausa = st === 'stopped' ? '<br><i>Motor detenido: el pronóstico se congela hasta que arranque.</i>' : '';
  if (h0 < HC || rul === 0) banner('er', '<b>⚠ Estado crítico</b>El índice de salud está por debajo de ' + HC + '. Detenga el motor e inspeccione.' + pausa);
  else if (rul < hor) banner(rul < hor / 3 ? 'er' : 'wn', '<b>⚠ Mantenimiento recomendado en ~' + fmt(rul) + '</b>' + (lines.length ? 'Primera variable en llegar a su umbral crítico: ' + lines[0][1] + ' (en ~' + fmt(lines[0][0]) + '). ' : '') + 'Programe la intervención antes de ese plazo.' + pausa);
  else if (rw < hor) banner('wn', '<b>Vigilancia</b>El índice de salud llegaría al nivel de alerta en ~' + fmt(rw) + '. Sin riesgo crítico dentro del horizonte elegido.' + pausa);
  else banner('', '<b>✓ Sin riesgo previsto</b>Ninguna tendencia alcanza un umbral crítico en +' + short(hor) + '.' + pausa);
  if (aside.hidden) return;
  const cW = '#f0a92e', cC = '#ff6258';
  chart('prH', { series: [{ f: q => health(q.Te, q.ve, q.ie), c: '#4da3ff', w: 2 }], main: 0, fc: fH, thr: [[HW, cW, 'Alerta'], [HC, cC, 'Crítico']], ymin: 0, ymax: 100, dec: 0 });
  chart('prT', { series: [{ f: q => q.T, c: '#ff6258', w: 1.5 }], main: 0, fc: fc3(FT), thr: [[TH.T.w, cW, 'Precaución'], [TH.T.c, cC, 'Crítica']], dec: 0 });
  chart('prV', { series: [{ f: q => q.vx, c: col('--cx', '#4da3ff'), w: .8 }, { f: q => q.vy, c: col('--cy', '#3ecf7a'), w: .8 }, { f: q => q.vz, c: col('--cz', '#ff6258'), w: .8 }, { f: q => q.v, c: '#a98aff', w: 2 }], main: 3, fc: fc3(FV), thr: [[TH.V.w, cW, 'Media'], [TH.V.c, cC, 'Alta']], dec: 0 });
  chart('prI', { series: [{ f: q => q.i, c: '#f0a92e', w: 1.5 }], main: 0, fc: fc3(FI), thr: [[TH.I.w, cW, 'Precaución'], [TH.I.c, cC, 'Alta']], dec: 2 });
}

$('prWin').onchange = e => { win = +e.target.value; render(); };
$('prHor').onchange = e => { hor = +e.target.value; render(); };
$('prReset').onclick = reset;
document.querySelectorAll('[data-mode]').forEach(b => b.addEventListener('click', reset));
const cb = $('clearBtn'); if (cb) cb.addEventListener('click', reset);
new MutationObserver(render).observe(aside, { attributes: true, attributeFilter: ['hidden'] });
new MutationObserver(render).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
addEventListener('resize', render);
setInterval(() => { sample(); render(); }, 1000);
render();
})();
