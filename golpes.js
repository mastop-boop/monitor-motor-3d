/* Clasificador de golpes · se acopla al tablero (monitor.js llama a Golpes.muestra(row) en cada muestra).
   1) Detecta el CAMBIO BRUSCO de vibración (inicio del golpe) respecto de la línea base previa.
   2) Congela esa línea base (reposo antes del golpe) y clasifica ventanas de 3 s (30 muestras) desde el inicio.
   3) Primer veredicto a los 3 s del salto; luego se afina por votación hasta que la vibración vuelve a la base.
   Clases entrenadas con las pruebas simuladas: golpe en el eje, diagonal al eje, sobre el eje y en la carcasa.
   Modelo: gaussiano por clase (media y desviación de 13 rasgos). Se puede reentrenar en el navegador con CSV propios. */
(() => {
'use strict';
const CLASES = [
  { k: 'eje',      n: 'Golpe en el eje',          c: '#4da3ff', d: 'Vibración que sube de forma más pareja; el exceso va sobre todo al eje Z y X/Y se mantiene bajo (~0,74).' },
  { k: 'diagonal', n: 'Golpe diagonal al eje',    c: '#3ecf7a', d: 'X casi igual a Y (X/Y ≈ 1); el exceso se reparte entre X y Z; inclinación X alta.' },
  { k: 'sobre',    n: 'Golpe sobre el eje',       c: '#f0a92e', d: 'Picos marcados (pico/media alto), Z bajo respecto de X·Y; el exceso va a X.' },
  { k: 'carcasa',  n: 'Golpe en la carcasa',      c: '#ff6258', d: 'Cambios muy rápidos de muestra a muestra (ΔV/V alto) e inclinación Y/Z mayor.' }
];
const RASGOS = ['X/Y', 'Z/√(X²+Y²)', 'ΔV/V', 'pico/media', '|incl X|', '|incl Y|', '|incl Z|', 'exceso X', 'exceso Y', 'exceso Z', 'CV X', 'CV Y', 'CV Z'];
const FABRICA = {
  origen: 'Pruebas simuladas (12 archivos, 3 por clase)',
  ref: [84, 138, 32],
  mu: [[0.7382,0.5499,0.0615,1.1838,0.152,0.1924,0.203,0.2472,0.2055,0.5473,0.114,0.0743,0.1942],[0.9896,0.4291,0.0827,1.2644,0.327,0.265,0.3499,0.4502,0.1631,0.3867,0.1568,0.1079,0.1542],[0.8437,0.3428,0.0915,1.4506,0.2357,0.1749,0.2556,0.444,0.1924,0.3636,0.2322,0.119,0.3052],[0.7657,0.4312,0.1504,1.5643,0.2694,0.3178,0.3782,0.3186,0.2156,0.4658,0.3134,0.1498,0.2869]],
  sd: [[0.0356,0.0722,0.0084,0.0409,0.0432,0.074,0.0623,0.0459,0.0252,0.0537,0.0177,0.0151,0.0326],[0.0434,0.0254,0.0123,0.0765,0.1064,0.0836,0.1241,0.0162,0.0176,0.0252,0.0319,0.0232,0.0403],[0.0975,0.0304,0.0251,0.1925,0.0537,0.0371,0.0519,0.0398,0.0522,0.0456,0.0749,0.0373,0.1113],[0.0634,0.0582,0.0191,0.1474,0.0451,0.0517,0.064,0.0744,0.0352,0.0663,0.0662,0.0264,0.0395]]
};
const W = 30, PASO = 3, SUBE = 1.2, CONFIRMA = 1.15, BAJA = 1.1, PRE = 10, DMAX = 1200, NOREC = 9;
const fin = Number.isFinite;

/* ---------- rasgos y clasificación (idénticos al entrenamiento) ---------- */
function rasgos(w, B) {
  const n = w.length, m = a => a.reduce((s, v) => s + v, 0) / a.length;
  const sd = a => { const u = m(a); return Math.sqrt(a.reduce((s, v) => s + (v - u) ** 2, 0) / a.length); };
  const X = w.map(s => s.x), Y = w.map(s => s.y), Z = w.map(s => s.z), V = w.map(s => Math.hypot(s.x, s.y, s.z));
  const mx = m(X), my = m(Y), mz = m(Z), mv = m(V);
  let dv = 0; for (let i = 1; i < n; i++) dv += Math.abs(V[i] - V[i - 1]); dv /= (n - 1);
  const e = [mx - B[0], my - B[1], mz - B[2]].map(v => Math.max(v, 1)), es = e[0] + e[1] + e[2];
  const ia = k => m(w.map(s => Math.abs(fin(s.a?.[k]) ? s.a[k] : 0)));
  return [mx / my, mz / Math.hypot(mx, my), dv / mv, Math.max(...V) / mv, ia(0), ia(1), ia(2),
    e[0] / es, e[1] / es, e[2] / es, sd(X) / mx, sd(Y) / my, sd(Z) / mz];
}
function clasificar(f, M) {
  const L = M.mu.map((mu, c) => { let s = 0, z2 = 0; mu.forEach((u, j) => { const sd = M.sd[c][j] + 1e-3, z = (f[j] - u) / sd; z2 += z * z; s += -z * z / 2 - Math.log(sd); }); return { s, z2: z2 / mu.length }; });
  const mx = Math.max(...L.map(l => l.s)), ex = L.map(l => Math.exp((l.s - mx) / 4)), t = ex.reduce((a, b) => a + b, 0);
  const p = ex.map(v => v / t), k = p.indexOf(Math.max(...p));
  return { p, k, z2: L[k].z2, rec: L[k].z2 <= NOREC };
}

/* ---------- detector en línea ---------- */
function crearDetector(getModelo, alEvento) {
  let H = [], base = null, ev = null, arriba = 0;
  const media = (a, k) => a.reduce((s, v) => s + v[k], 0) / a.length;
  const mediana = a => { const b = [...a].sort((x, y) => x - y); return b[b.length >> 1]; };
  function cerrar(motivo) {
    const e = ev; ev = null; arriba = 0;
    if (!e.n && e.buf.length >= 10) { const r = clasificar(rasgos(e.buf, e.B), getModelo()); acumular(e, r); e.corto = true; }
    if (e.n) { e.estado = 'fin'; e.motivo = motivo; alEvento('fin', e); }
    base = { x: media(H.slice(-PRE), 'x'), y: media(H.slice(-PRE), 'y'), z: media(H.slice(-PRE), 'z'), m: media(H.slice(-PRE), 'm') };
  }
  function acumular(e, r) {
    e.n++; r.p.forEach((v, i) => e.votos[i] += v); e.noRec += r.rec ? 0 : 1;
    const t = e.votos.reduce((a, b) => a + b, 0); e.p = e.votos.map(v => v / t); e.k = e.p.indexOf(Math.max(...e.p)); e.ult = r;
    e.rec = e.noRec / e.n < 0.5;
  }
  return {
    reiniciar() { H = []; base = null; ev = null; arriba = 0; },
    get activo() { return !!ev; }, get base() { return base; }, get evento() { return ev; },
    muestra(r) {
      if (![r.x, r.y, r.z].every(fin)) return;
      const s = { x: r.x, y: r.y, z: r.z, m: Math.hypot(r.x, r.y, r.z), a: r.ang || [null, null, null], ts: r.ts ?? Date.now() };
      H.push(s); if (H.length > 80) H.shift();
      if (!ev) {
        if (H.length < PRE + 2) return;
        const prev = H.slice(-PRE - 2, -2);
        if (!base) base = { x: media(prev, 'x'), y: media(prev, 'y'), z: media(prev, 'z'), m: media(prev, 'm') };
        if (base.m < 1) { base = null; return; }                       // motor parado / sin señal
        arriba = s.m > base.m * (arriba ? CONFIRMA : SUBE) ? arriba + 1 : 0;
        if (arriba >= 2) {                                                // CAMBIO BRUSCO confirmado: inicio del golpe
          ev = { t0: H[H.length - 2].ts, B: [base.x, base.y, base.z], Bm: base.m, salto: s.m - base.m, buf: H.slice(-2),
                 votos: [0, 0, 0, 0], n: 0, noRec: 0, p: null, k: -1, estado: 'inicio', vmax: Math.max(s.m, H[H.length - 2].m) };
          alEvento('inicio', ev);
        } else if (!arriba) {                                            // sin golpe: la base sigue al motor (τ ≈ 5 s)
          const a = 0.02; base.x += a * (s.x - base.x); base.y += a * (s.y - base.y); base.z += a * (s.z - base.z); base.m += a * (s.m - base.m);
        }
        return;
      }
      ev.buf.push(s); ev.vmax = Math.max(ev.vmax, s.m);
      const L = ev.buf.length;
      if (L >= W && (L - W) % PASO === 0) {
        const r = clasificar(rasgos(ev.buf.slice(-W), ev.B), getModelo()); acumular(ev, r);
        if (ev.n === 1) { ev.estado = 'veredicto'; ev.primero = { k: r.k, p: r.p, rec: r.rec }; alEvento('veredicto', ev); }
        else alEvento('actualiza', ev);
      }
      if (L >= 20 && mediana(ev.buf.slice(-20).map(q => q.m)) < ev.Bm * BAJA) cerrar('vibración de vuelta a la base');
      else if (L >= DMAX) cerrar('duración máxima (2 min)');
    }
  };
}

/* ---------- entrenamiento desde CSV del tablero ---------- */
function leerCSV(txt) {
  const ls = txt.replace(/^﻿/, '').split(/\r?\n/).filter(l => l.trim());
  const sep = ls[0].includes(';') ? ';' : ',', h = ls[0].split(sep).map(s => s.trim());
  const ix = n => h.indexOf(n), cx = ix('vib_X_mg'), cy = ix('vib_Y_mg'), cz = ix('vib_Z_mg'), a0 = ix('inclin_X_deg'), ts = ix('timestamp_ms');
  if (cx < 0 || cy < 0 || cz < 0) throw new Error('El CSV no tiene las columnas vib_X_mg, vib_Y_mg, vib_Z_mg.');
  const num = v => { const n = parseFloat(String(v ?? '').replace(',', '.')); return fin(n) ? n : null; };
  return ls.slice(1).map(l => { const f = l.split(sep);
    return { x: num(f[cx]), y: num(f[cy]), z: num(f[cz]), ang: a0 >= 0 ? [num(f[a0]), num(f[a0 + 1]), num(f[a0 + 2])] : [0, 0, 0], ts: ts >= 0 ? num(f[ts]) : null }; })
    .filter(r => [r.x, r.y, r.z].every(fin));
}
function ventanasDeArchivo(R, ref) {
  const V = R.map(r => Math.hypot(r.x, r.y, r.z)), b0 = [...V.slice(0, 10)].sort((a, b) => a - b)[5];
  let on = -1;
  if (b0 <= Math.hypot(...ref) * 1.25) for (let i = 10; i < V.length - 1; i++) if (V[i] > b0 * SUBE && V[i + 1] > b0 * CONFIRMA) { on = i; break; }
  let B;
  if (on >= 0) { const q = R.slice(0, 10); B = ['x', 'y', 'z'].map(k => q.reduce((s, r) => s + r[k], 0) / 10); }
  else { on = 0; B = ref; }                                              // el archivo ya empieza golpeando
  const out = [], w = R.map(r => ({ x: r.x, y: r.y, z: r.z, a: r.ang }));
  for (let i = on; i + W <= w.length; i += PASO) out.push(rasgos(w.slice(i, i + W), B));
  return { on, out, sinInicio: on === 0 && B === ref };
}
function entrenar(grupos, ref) {          // grupos[c] = lista de arreglos de rasgos
  const mu = [], sd = [];
  grupos.forEach(F => { const n = F.length, m = F[0].map((_, j) => F.reduce((s, f) => s + f[j], 0) / n);
    mu.push(m); sd.push(m.map((u, j) => Math.sqrt(F.reduce((s, f) => s + (f[j] - u) ** 2, 0) / n))); });
  return { mu, sd, ref };
}

if (typeof document === 'undefined') { module.exports = { FABRICA, CLASES, rasgos, clasificar, crearDetector, leerCSV, ventanasDeArchivo, entrenar }; return; }
if (window.Golpes) return;

/* ============================ interfaz ============================ */
const $ = id => document.getElementById(id);
let MOD = FABRICA;
try { const g = JSON.parse(localStorage.getItem('mc-golpes-modelo') || 'null'); if (g?.mu?.length === 4) MOD = g; } catch {}
const HIST = [];
const pct = v => Math.round(v * 100) + ' %';
const hora = t => { const d = new Date(t); return d.toLocaleTimeString('es-PE', { hour12: false }); };

const sty = document.createElement('style');
sty.textContent = `
#cajonGolpes{position:fixed;top:0;right:0;bottom:0;width:min(760px,100vw);max-width:100vw;overflow:auto;z-index:9999}
#cajonGolpes:not([hidden]){display:block}
.gp{padding:4px 16px 18px}
.gp-c{border:1px solid rgba(128,128,128,.3);border-radius:12px;padding:12px 14px;background:rgba(128,128,128,.07);margin-bottom:12px}
.gp-c h3{font-size:13px;margin:0 0 8px}
.gp-ver{display:flex;gap:14px;align-items:center}
.gp-ico{font-size:34px;line-height:1}
.gp-ver b{display:block;font-size:22px}.gp-ver small{opacity:.75;font-size:12.5px}
.gp-bar{display:grid;grid-template-columns:170px 1fr 48px;gap:8px;align-items:center;font-size:13px;margin:5px 0}
.gp-bar .t{height:10px;border-radius:99px;background:rgba(128,128,128,.2);overflow:hidden}.gp-bar .t i{display:block;height:100%;border-radius:99px;transition:width .3s}
.gp-bar span:last-child{text-align:right;font-variant-numeric:tabular-nums}
.gp table{border-collapse:collapse;width:100%}.gp th,.gp td{padding:6px 8px;text-align:left;border-bottom:1px solid rgba(128,128,128,.25);font-size:13px}.gp th{font-size:12px;opacity:.7}
.gp-chip{padding:2px 9px;border-radius:99px;font-size:12px;font-weight:600;color:#fff;white-space:nowrap}
.gp-note{font-size:12px;opacity:.72;margin:8px 0 0;line-height:1.45}
.gp-row{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-top:8px}
.gp select,.gp input[type=file]{font:inherit;font-size:12.5px;color:inherit;background:rgba(128,128,128,.15);border:1px solid rgba(128,128,128,.35);border-radius:8px;padding:4px 8px}
.gp-mini{display:inline-block;min-width:22px;padding:0 6px;border-radius:99px;font-size:11px;font-weight:700;text-align:center;background:rgba(128,128,128,.35);color:#fff}
#gpToast{position:fixed;left:50%;top:14px;transform:translateX(-50%);z-index:10000;padding:10px 16px;border-radius:12px;color:#fff;font-weight:600;box-shadow:0 8px 28px rgba(0,0,0,.35);font-size:14px;cursor:pointer;max-width:92vw}
#gpToast small{display:block;font-weight:500;opacity:.9}
@keyframes gpPulso{0%{opacity:.35}50%{opacity:1}100%{opacity:.35}}.gp-esp{animation:gpPulso 1s infinite}`;
document.head.appendChild(sty);

let velo = $('velo');
const cerrarTodo = () => { document.querySelectorAll('.cajon').forEach(c => c.hidden = true); if (velo) velo.hidden = true; };
if (!velo) { velo = document.createElement('div'); velo.id = 'velo'; velo.className = 'velo'; velo.hidden = true; document.body.appendChild(velo); velo.onclick = cerrarTodo; }
const aside = document.createElement('aside');
aside.className = 'cajon'; aside.id = 'cajonGolpes'; aside.hidden = true; aside.setAttribute('aria-label', 'Clasificador de golpes');
aside.innerHTML = `
<div class="chead">
  <div><span class="eyebrow">Diagnóstico por vibración</span><h2>Clasificador de golpes</h2></div>
  <div class="vctl"><button type="button" class="btn ghost" id="gpBorrar" title="Borrar historial de golpes">↺ Limpiar</button><button type="button" class="btn ghost icon" data-cerrar title="Cerrar">✕</button></div>
</div>
<div class="gp">
  <div class="gp-c"><div class="gp-ver"><div class="gp-ico" id="gpIco">◌</div><div><b id="gpTit">Esperando un golpe…</b><small id="gpSub">Se detecta por el cambio brusco de vibración respecto del nivel previo.</small></div></div>
    <div id="gpBars" style="margin-top:10px"></div><p class="gp-note" id="gpExp"></p></div>
  <div class="gp-c"><h3>Golpes detectados en la sesión</h3><table><thead><tr><th>Hora</th><th>Salto</th><th>Duración</th><th>Primeros 3 s</th><th>Golpe completo</th><th>Confianza</th></tr></thead><tbody id="gpTb"><tr><td colspan="6" style="opacity:.6">Ninguno todavía.</td></tr></tbody></table></div>
  <div class="gp-c"><h3>Analizar un CSV guardado</h3>
    <div class="gp-row"><input type="file" id="gpCsv" accept=".csv,text/csv" multiple></div>
    <div id="gpCsvRes" class="gp-note">Cargue un CSV exportado con «↓ Datos CSV»: se recorre como si llegara en vivo y se listan los golpes encontrados.</div></div>
  <div class="gp-c"><h3>Reentrenar con mis propios golpes</h3>
    <div class="gp-row"><select id="gpCls">${CLASES.map((c, i) => `<option value="${i}">${c.n}</option>`).join('')}</select><input type="file" id="gpTr" accept=".csv,text/csv" multiple></div>
    <div class="gp-row"><button type="button" class="btn" id="gpEnt" disabled>Entrenar</button><button type="button" class="btn ghost" id="gpFab">Volver al modelo de fábrica</button></div>
    <div id="gpTrRes" class="gp-note"></div>
    <p class="gp-note">Grabe cada tipo de golpe con el motor en marcha, empezando unos segundos <b>antes</b> del golpe (para que haya reposo y luego el cambio brusco). Agregue al menos 2 archivos por clase; el modelo se guarda en este navegador.</p></div>
  <p class="gp-note"><b>Modelo actual:</b> <span id="gpOrig"></span>. Método: al detectar el salto (vibración &gt; ${Math.round((SUBE - 1) * 100)} % sobre la base durante 2 muestras) se congela la base previa y se comparan ventanas de 3 s con el patrón de cada clase (13 rasgos: proporciones X·Y·Z, reparto del exceso por eje, rapidez de cambio, picos e inclinación). Si ningún patrón se parece, se informa «no reconocido».</p>
</div>`;
document.body.appendChild(aside);
aside.querySelector('[data-cerrar]').addEventListener('click', () => { aside.hidden = true; velo.hidden = true; });

const btn = document.createElement('button');
btn.type = 'button'; btn.className = 'btn ghost'; btn.title = 'Clasificador de golpes';
btn.innerHTML = '🔨 Golpes <span class="gp-mini" id="gpMini">0</span>';
const ref = document.querySelector('[data-cajon="cajonAjustes"]');
if (ref?.parentNode) ref.parentNode.insertBefore(btn, ref); else document.body.appendChild(btn);
btn.addEventListener('click', () => { const ab = !aside.hidden; cerrarTodo(); if (!ab) { aside.hidden = false; velo.hidden = false; } });

function barras(p, el) {
  el.innerHTML = CLASES.map((c, i) => `<div class="gp-bar"><span>${c.n}</span><span class="t"><i style="width:${p ? p[i] * 100 : 0}%;background:${c.c}"></i></span><span>${p ? pct(p[i]) : '—'}</span></div>`).join('');
}
function nombre(k, rec) { return rec === false ? 'No reconocido' : CLASES[k].n; }
function chip(k, rec) { return rec === false ? '<span class="gp-chip" style="background:#7d8a97">No reconocido</span>' : `<span class="gp-chip" style="background:${CLASES[k].c}">${CLASES[k].n}</span>`; }
function pintarActual(e) {
  if (!e) { $('gpIco').textContent = '◌'; $('gpIco').className = 'gp-ico'; $('gpTit').textContent = 'Esperando un golpe…';
    $('gpSub').textContent = 'Se detecta por el cambio brusco de vibración respecto del nivel previo.'; $('gpExp').textContent = ''; barras(null, $('gpBars')); return; }
  if (e.k < 0) { $('gpIco').textContent = '⚡'; $('gpIco').className = 'gp-ico gp-esp'; $('gpTit').textContent = 'Cambio brusco detectado · analizando…';
    $('gpSub').textContent = `Salto de +${e.salto.toFixed(0)} mg sobre la base de ${e.Bm.toFixed(0)} mg · llevamos ${seg(Date.now() - e.t0)} · veredicto a los 3 s.`; barras(null, $('gpBars')); return; }
  $('gpIco').textContent = e.rec ? '🔨' : '?'; $('gpIco').className = 'gp-ico';
  $('gpIco').style.color = e.rec ? CLASES[e.k].c : '';
  $('gpTit').textContent = nombre(e.k, e.rec) + (e.rec ? ' · ' + pct(e.p[e.k]) : '');
  $('gpSub').textContent = (e.estado === 'fin' ? `Golpe terminado · duró ${seg(e.buf.at(-1).ts - e.t0)}` : `Golpe en curso · ${seg(Date.now() - e.t0)}`) + ` · ${e.n} ventana(s) de 3 s · máx. ${e.vmax.toFixed(0)} mg` + (e.corto ? ' · golpe corto (baja confianza)' : '');
  $('gpExp').textContent = e.rec ? CLASES[e.k].d : 'La vibración no se parece a ninguno de los patrones entrenados. Si es un golpe real de este motor, grábelo y reentrene.';
  barras(e.p, $('gpBars'));
}
function pintarHist() {
  $('gpMini').textContent = HIST.length; const u = HIST[0];
  $('gpMini').style.background = u ? (u.rec ? CLASES[u.k].c : '#7d8a97') : '';
  $('gpTb').innerHTML = HIST.length ? HIST.map(e => `<tr><td>${hora(e.t0)}</td><td>+${e.salto.toFixed(0)} mg</td><td>${e.dur}</td><td>${e.primero ? chip(e.primero.k, e.primero.rec) : '—'}</td><td>${chip(e.k, e.rec)}</td><td>${e.rec ? pct(e.p[e.k]) : '—'}</td></tr>`).join('')
    : '<tr><td colspan="6" style="opacity:.6">Ninguno todavía.</td></tr>';
}
/* ---- mensaje en pantalla durante el golpe: tiempo transcurrido, etapa de la clasificación y clase ---- */
let tt;
const seg = ms => (ms / 1000).toFixed(1).replace('.', ',') + ' s';
function aviso(html, color, ms) {
  let el = $('gpToast'); if (!el) { el = document.createElement('div'); el.id = 'gpToast'; document.body.appendChild(el); el.onclick = () => { el.remove(); btn.click(); }; }
  el.style.background = color; el.innerHTML = html;
  clearTimeout(tt); tt = setTimeout(() => el.remove(), ms);
}
const barra = p => `<div style="height:5px;border-radius:3px;background:rgba(255,255,255,.3);margin-top:6px"><i style="display:block;height:100%;width:${Math.round(Math.min(1, p) * 100)}%;background:#fff;border-radius:3px"></i></div>`;
function msgVivo() {                                  // se refresca cada 250 ms mientras dura el golpe
  const e = det.evento; if (!e) return;
  const t = Math.max(0, Date.now() - e.t0);
  if (!e.n) aviso(`⚡ Golpe en curso · <b>${seg(t)}</b><small>Etapa 1 de 2 · analizando los primeros 3 s (faltan ${seg(Math.max(0, 3000 - t))}) · toque para ver detalle</small>${barra(t / 3000)}`, '#d98a00', 2000);
  else aviso(`🔨 ${nombre(e.k, e.rec)}${e.rec ? ' · ' + pct(e.p[e.k]) : ''} · <b>${seg(t)}</b><small>Etapa 2 de 2 · golpe completo en curso · primeros 3 s: ${nombre(e.primero.k, e.primero.rec)} · toque para ver detalle</small>`, e.rec ? CLASES[e.k].c : '#5b6570', 2000);
}
function avisoFin(e) {
  const d = Math.max(0, e.buf.at(-1).ts - e.t0);
  aviso(`✔ Golpe terminado · duró <b>${seg(d)}</b><small>${e.primero ? 'Primeros 3 s: ' + nombre(e.primero.k, e.primero.rec) + ' → ' : ''}Golpe completo: ${nombre(e.k, e.rec)}${e.rec ? ' (' + pct(e.p[e.k]) + ')' : ''}${e.corto ? ' · golpe corto (menos de 3 s): baja confianza' : ''} · toque para ver detalle</small>`, e.rec ? CLASES[e.k].c : '#5b6570', 9000);
}
const det = crearDetector(() => MOD, (tipo, e) => {
  pintarActual(e);
  if (tipo === 'inicio') msgVivo();
  if (tipo === 'veredicto') { msgVivo(); window.Voz?.hablar?.(e.rec ? `Golpe detectado: ${CLASES[e.k].n.replace('Golpe ', '')}` : 'Golpe detectado, patrón no reconocido', 'warn'); }
  if (tipo === 'fin') {
    const s = Math.max(0, Math.round((e.buf.at(-1).ts - e.t0) / 1000));
    avisoFin(e);
    HIST.unshift({ ...e, buf: null, dur: s + ' s' }); if (HIST.length > 200) HIST.pop(); pintarHist();
  }
});
setInterval(() => { if (det.activo) { msgVivo(); if (!aside.hidden) pintarActual(det.evento); } }, 250);

window.Golpes = { muestra: r => det.muestra(r), reiniciar: () => { det.reiniciar(); pintarActual(null); }, historial: HIST };

/* analizar CSV guardado */
$('gpCsv').onchange = async ev => {
  const out = [];
  for (const f of ev.target.files) {
    try {
      const R = leerCSV(await f.text()), lista = [];
      const d = crearDetector(() => MOD, (t, e) => { if (t === 'fin') lista.push(e); });
      R.forEach((r, i) => d.muestra({ ...r, ts: r.ts ?? i * 100 }));
      if (d.activo) { const e = d.evento; if (e.n) lista.push(e); }
      let txt = lista.length ? lista.map((e, i) => `golpe ${i + 1}: ${e.primero ? 'primeros 3 s → ' + nombre(e.primero.k, e.primero.rec) + ' · ' : ''}completo → <b>${nombre(e.k, e.rec)}</b>${e.rec ? ' (' + pct(e.p[e.k]) + ')' : ''}`).join('<br>') : '';
      if (!lista.length) {                                   // sin reposo previo: el archivo ya empieza golpeando
        const v = ventanasDeArchivo(R, MOD.ref), vot = [0, 0, 0, 0]; let nr = 0;
        v.out.forEach(f => { const r = clasificar(f, MOD); r.p.forEach((p, i) => vot[i] += p); nr += r.rec ? 0 : 1; });
        if (v.out.length) { const t = vot.reduce((a, b) => a + b, 0), k = vot.indexOf(Math.max(...vot)), rec = nr / v.out.length < .5;
          txt = `no hay reposo antes del golpe (el archivo empieza golpeando); usando base típica → <b>${nombre(k, rec)}</b>${rec ? ' (' + pct(vot[k] / t) + ')' : ''}`; }
        else txt = 'no se encontró ningún golpe.';
      }
      out.push(`<b>${f.name}</b> (${R.length} muestras): ${txt}`);
    } catch (e) { out.push(`<b>${f.name}</b>: ${e.message}`); }
  }
  $('gpCsvRes').innerHTML = out.join('<br><br>'); ev.target.value = '';
};

/* reentrenamiento */
const TR = [[], [], [], []], TRn = [[], [], [], []];
function pintarTr() {
  $('gpTrRes').innerHTML = CLASES.map((c, i) => `${c.n}: ${TRn[i].length} archivo(s), ${TR[i].length} ventanas`).join('<br>');
  $('gpEnt').disabled = !TR.every(g => g.length >= 3);
  $('gpOrig').textContent = (MOD.origen || 'personalizado');
}
$('gpTr').onchange = async ev => {
  const c = +$('gpCls').value;
  for (const f of ev.target.files) { try { const v = ventanasDeArchivo(leerCSV(await f.text()), MOD.ref || FABRICA.ref); if (v.out.length) { TR[c].push(...v.out); TRn[c].push(f.name); } } catch (e) { alert(f.name + ': ' + e.message); } }
  ev.target.value = ''; pintarTr();
};
$('gpEnt').onclick = () => {
  MOD = { ...entrenar(TR, MOD.ref || FABRICA.ref), origen: 'Personalizado (' + TRn.map(a => a.length).reduce((a, b) => a + b, 0) + ' archivos, ' + new Date().toLocaleDateString('es-PE') + ')' };
  try { localStorage.setItem('mc-golpes-modelo', JSON.stringify(MOD)); } catch {}
  pintarTr(); $('gpTrRes').innerHTML += '<br><b>✓ Modelo entrenado y guardado.</b>';
};
$('gpFab').onclick = () => { MOD = FABRICA; try { localStorage.removeItem('mc-golpes-modelo'); } catch {} TR.forEach(a => a.length = 0); TRn.forEach(a => a.length = 0); pintarTr(); };
$('gpBorrar').onclick = () => { HIST.length = 0; pintarHist(); pintarActual(det.evento); };
pintarActual(null); pintarHist(); pintarTr();
})();
