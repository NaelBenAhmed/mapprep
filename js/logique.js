/* Logique pure de l'appli (sans écran) : lecture du plan, sens de circulation, itinéraires, planning,
   FAQ, alertes sur le trajet, quiz. Utilisée par js/app.js et vérifiée par tests/index.html. */
(function (root) {
'use strict';
const strip = s => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase();

/* Plan : grille + emplacements + allées + zones, à partir de entrepot.json */
function parseEntrepot(d) {
  const W = d.w, H = d.h, G = new Uint8Array(W * H);
  const map = { '.': 0, '1': 1, '2': 2, '3': 3, '4': 4, '5': 5, '6': 6, '7': 7, '0': 8 };
  d.grid.forEach((row, y) => { for (let x = 0; x < W; x++) G[y * W + x] = map[row[x]] ?? 0; });
  const start = d.start;
  // 7 itinéraire chariot, 3 passage piéton, 4 picking avec passage piéton, 6 zone de départ : praticables. 5 zone inaccessible : bloquée.
  const walk = c => c === 0 || c === 3 || c === 4 || c === 6 || c === 7;
  const REACH = new Uint8Array(W * H); const q = [start[1] * W + start[0]]; REACH[q[0]] = 1;
  while (q.length) { const i = q.pop(), x = i % W, y = (i / W) | 0; for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const a = x + dx, b = y + dy; if (a < 0 || b < 0 || a >= W || b >= H) continue; const j = b * W + a; if (!REACH[j] && walk(G[j])) { REACH[j] = 1; q.push(j); } } }
  const LOC_AT = new Int32Array(W * H).fill(-1), LOCS = [], AISLES = new Map(), ZONES = new Map();
  d.locs.forEach((l, i) => { const [id, x, y, dyn] = l; const p = id.split('-'); const o = { id, x, y, dyn: !!dyn, zone: p[0], aisle: p[0] + '-' + p[1], pos: p[2], n: id.replace(/[^A-Z0-9]/g, '') }; LOCS.push(o); LOC_AT[y * W + x] = i;
    let a = AISLES.get(o.aisle); if (!a) { a = { id: o.aisle, minx: 1e9, miny: 1e9, maxx: -1, maxy: -1, locs: [] }; AISLES.set(o.aisle, a); } a.locs.push(o); a.minx = Math.min(a.minx, x); a.maxx = Math.max(a.maxx, x); a.miny = Math.min(a.miny, y); a.maxy = Math.max(a.maxy, y);
    let z = ZONES.get(o.zone); if (!z) { z = { sx: 0, sy: 0, n: 0 }; ZONES.set(o.zone, z); } z.sx += x; z.sy += y; z.n++; });
  return { W, H, G, REACH, LOC_AT, LOCS, AISLES, ZONES, start };
}

/* Sens de circulation en serpent : dans chaque zone, allée impaire dans un sens, allée paire dans l'autre.
   Allées verticales : impaire du haut vers le bas, paire du bas vers le haut (inversé dans les bâtiments A, B, C, E).
   Allées horizontales : impaire de la gauche vers la droite, paire de la droite vers la gauche.
   Seul le couloir entre les deux rangées de racks est à sens unique.
   ov : réglages des administrateurs par allée { 'A-03': {st:'inverse'|'libre'|'fermee'|'normal'} }.
   Retour : ONEWAY[cellule] = 0 libre, 1 vers le bas, 2 vers le haut, 3 vers la droite, 4 vers la gauche. */
const FLIP = { 1: 2, 2: 1, 3: 4, 4: 3 };
// Dans ces bâtiments le serpent part dans l'autre sens : allée impaire du bas vers le haut, paire du haut vers le bas.
const REVERSED_ZONES = new Set(['A', 'B', 'C', 'E']);
function oneWay(M, aisles, ov) {
  const { W, H, REACH } = M, ONEWAY = new Uint8Array(W * H); ov = ov || {};
  for (const a of aisles.values()) {
    a.dir = 0; a.base = 0; a.corr = null; a.st = (ov[a.id] && ov[a.id].st) || 'normal';
    const num = parseInt(a.id.split('-')[1], 10); if (!num) continue; const odd = num % 2 === 1;
    const xs = new Set(a.locs.map(l => l.x)), ys = new Set(a.locs.map(l => l.y)); const w = a.maxx - a.minx, h = a.maxy - a.miny; let dir = 0; const cells = [];
    if (h > w && w >= 2 && xs.size <= 3) { dir = odd ? 1 : 2; for (let x = a.minx + 1; x < a.maxx; x++) if (!xs.has(x)) for (let y = a.miny; y <= a.maxy; y++) cells.push(y * W + x); }
    else if (w > h && h >= 2 && ys.size <= 3) { dir = odd ? 3 : 4; for (let y = a.miny + 1; y < a.maxy; y++) if (!ys.has(y)) for (let x = a.minx; x <= a.maxx; x++) cells.push(y * W + x); }
    if (!dir) continue;
    if (REVERSED_ZONES.has(a.id.split('-')[0])) dir = FLIP[dir]; // bâtiments A, B, C, E : serpent dans l'autre sens
    const corr = new Set(); for (const i of cells) if (REACH[i] && !ONEWAY[i]) corr.add(i);
    if (!corr.size) continue;
    const d = a.st === 'inverse' ? FLIP[dir] : a.st === 'libre' ? 0 : dir;
    for (const i of corr) ONEWAY[i] = d;
    a.base = dir; a.dir = d; a.corr = corr;
  }
  return ONEWAY;
}

const against = (o, dx, dy) => o === 1 ? dy < 0 : o === 2 ? dy > 0 : o === 3 ? dx < 0 : o === 4 ? dx > 0 : false;
class Heap { constructor() { this.k = []; this.v = []; } push(k, v) { const K = this.k, V = this.v; let i = K.length; K.push(k); V.push(v); while (i > 0) { const p = (i - 1) >> 1; if (K[p] <= k) break; K[i] = K[p]; V[i] = V[p]; i = p; } K[i] = k; V[i] = v; }
  pop() { const K = this.k, V = this.v, top = V[0], lk = K.pop(), lv = V.pop(), n = K.length; if (n) { let i = 0; while (true) { const l = 2 * i + 1, r = l + 1; let m = i, mk = lk; if (l < n && K[l] < mk) { m = l; mk = K[l]; } if (r < n && K[r] < mk) { m = r; mk = K[r]; } if (m === i) break; K[i] = K[m]; V[i] = V[m]; i = m; } K[i] = lk; V[i] = lv; } return top; } get size() { return this.k.length; } }
const DIRS = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2]];
/* Plus court chemin à pied. M = {W,H,REACH,ONEWAY,PEN}. PEN : surcoût par cellule (signalements, allées fermées). */
function dijkstra(M, src, goals) {
  const { W, H, REACH, ONEWAY, PEN } = M;
  const dist = new Float32Array(W * H).fill(Infinity), prev = new Int32Array(W * H).fill(-1), h = new Heap(); dist[src] = 0; h.push(0, src); let hit = -1;
  while (h.size) { const i = h.pop(); if (goals && goals.has(i)) { hit = i; break; } const di = dist[i], x = i % W, y = (i / W) | 0;
    for (const [dx, dy, c] of DIRS) { const a = x + dx, b = y + dy; if (a < 0 || b < 0 || a >= W || b >= H) continue; const j = b * W + a; if (!REACH[j]) continue; if (dx && dy && (!REACH[y * W + a] || !REACH[b * W + x])) continue; if (ONEWAY && (against(ONEWAY[i], dx, dy) || against(ONEWAY[j], dx, dy))) continue; const nd = di + c + (PEN ? PEN[j] : 0); if (nd < dist[j]) { dist[j] = nd; prev[j] = i; h.push(nd, j); } } }
  return { dist, prev, hit };
}
/* Longueur réelle d'un chemin (en cellules = mètres), sans les pénalités */
function pathLen(cells, W) { let len = 0; for (let k = 1; k < cells.length; k++) len += Math.hypot(cells[k] % W - cells[k - 1] % W, ((cells[k] / W) | 0) - ((cells[k - 1] / W) | 0)); return len; }
/* Le chemin respecte-t-il les sens uniques ? (utilisé par les tests) */
function respectsOneWay(cells, W, ONEWAY) { for (let k = 1; k < cells.length; k++) { const a = cells[k - 1], b = cells[k], dx = b % W - a % W, dy = ((b / W) | 0) - ((a / W) | 0); if (against(ONEWAY[a], dx, dy) || against(ONEWAY[b], dx, dy)) return false; } return true; }

/* Signalements proches du trajet (distance en cellules) */
function alertsOnPath(cells, W, reports, isAlert, rad) {
  if (!cells || cells.length < 2) return []; rad = rad || 2; const out = [];
  for (const r of reports) { if (!isAlert(r)) continue; let hit = false;
    for (let k = 0; k < cells.length && !hit; k += 1) { const c = cells[k]; if (Math.abs(c % W - r.x) <= rad && Math.abs(((c / W) | 0) - r.y) <= rad) hit = true; }
    if (hit) out.push(r); }
  return out;
}

/* Lecture d'un planning collé (même logique que l'outil Quota colis) */
const pad = n => String(n).padStart(2, '0'), fh = m => Math.floor(m / 60) + 'h' + pad(m % 60);
function parsePlan(txt, pause) {
  const names = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'], items = []; let wn = null; const mw = txt.match(/semaine\s*(?:n°|no|num[eé]ro)?\s*(\d{1,2})/i); if (mw) wn = parseInt(mw[1], 10); if (pause == null) pause = 30;
  txt.split(/\r?\n/).forEach(line => { const l = line.toLowerCase(); let di = -1; const ml = l.match(/^[\s\-•*·>]*(lun|mar|mer|jeu|ven|sam|dim)/); if (ml) di = ['lun', 'mar', 'mer', 'jeu', 'ven', 'sam', 'dim'].indexOf(ml[1]); else names.forEach((n, i) => { if (di < 0 && l.indexOf(n) >= 0) di = i; }); if (di < 0 || di > 5) return;
    const re = /(\d{1,2})\s*[h:.]\s*(\d{0,2})\s*(?:-|–|—|→|à|au)\s*(\d{1,2})\s*[h:.]\s*(\d{0,2})/g; let m; const rg = []; let tot = 0; while ((m = re.exec(l))) { const a = parseInt(m[1], 10) * 60 + (parseInt(m[2], 10) || 0); let b = parseInt(m[3], 10) * 60 + (parseInt(m[4], 10) || 0); if (b <= a) b += 1440; rg.push([a, b]); tot += b - a; }
    if (rg.length) { const net = rg.length === 1 ? Math.max(0, tot - pause) : tot; items.push({ di, rest: false, label: rg.map(r => fh(r[0]) + '–' + fh(r[1] % 1440)).join(' et '), h: net / 60, pauseUsed: rg.length === 1 && pause > 0 }); }
    else if (/repos|cong[eé]|rtt|absent|\boff\b|non travaill/.test(l)) items.push({ di, rest: true, label: 'Repos', h: 0 }); else items.push({ di, bad: true, raw: line.trim() }); });
  return { wn, items };
}

/* FAQ des administrateurs : trouve la réponse la plus proche d'une question.
   Mots-clés (séparés par des virgules) : il suffit qu'un mot-clé apparaisse dans la question.
   Sinon, on compare les mots de la question de la FAQ (au moins 60 % en commun). */
function faqFind(raw, faq) {
  const q = ' ' + strip(raw).replace(/[^A-Z0-9]+/g, ' ').trim() + ' '; if (q.trim().length < 2) return null;
  let best = null, bs = 0;
  for (const f of faq || []) { if (f.deleted) continue; let s = 0;
    for (const k of String(f.keys || '').split(/[,;\n]/)) { const kk = strip(k).replace(/[^A-Z0-9]+/g, ' ').trim(); if (kk.length >= 2 && q.includes(' ' + kk + ' ')) s += 10 + kk.length; }
    const words = strip(f.q || '').replace(/[^A-Z0-9]+/g, ' ').split(' ').filter(w => w.length >= 4);
    if (words.length) { const hit = words.filter(w => q.includes(' ' + w + ' ') || q.includes(' ' + w.replace(/S$/, '') + ' ')).length; if (hit / words.length >= 0.6) s += 5 + hit * 2; }
    if (s > bs) { bs = s; best = f; } }
  return best;
}

/* Quiz : mélange les questions, garde n questions, mélange les réponses. rnd : générateur (tests). */
function shuffle(a, rnd) { a = a.slice(); rnd = rnd || Math.random; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
function quizPick(bank, n, rnd) { return shuffle(bank, rnd).slice(0, n).map(q => { const opts = shuffle(q.o.map((t, i) => ({ t, ok: i === 0 })), rnd); return { q: q.q, why: q.why || '', o: opts.map(o => o.t), ok: opts.findIndex(o => o.ok) }; }); }

root.GP = { strip, parseEntrepot, oneWay, against, Heap, DIRS, dijkstra, pathLen, respectsOneWay, alertsOnPath, parsePlan, faqFind, shuffle, quizPick };
})(typeof window !== 'undefined' ? window : globalThis);
