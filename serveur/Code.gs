// Stockage MapPrep dans ce Google Sheet : onglets « Comptes », « Signalements », « Plan » (repères communs),
// « FAQ » (réponses de l'assistant), « Annonces » (messages admin), « Allees » (allées fermées / sens modifiés),
// « Quiz » (quiz créés par les admins) et « Reglages » (quotas, prime, heures : communs à tous, modifiés par les admins).
// À coller dans Extensions › Apps Script, puis Déployer › Gérer les déploiements › Modifier (crayon)
// › Version : Nouvelle version › Déployer. L'adresse de l'appli Web ne change pas.
// (Exécuter en tant que : moi ; Qui a accès : Tout le monde) : les préparateurs n'ont pas besoin de compte Google.
//
// Administrateurs : colonne « admin » de l'onglet Comptes (« oui » = administrateur).
// Le nom du compte ne donne AUCUN droit : seul le propriétaire du Sheet (en écrivant « oui ») ou un
// administrateur (depuis l'appli, Profil › Administration) peut nommer un administrateur.
const SHEET = 'Comptes';
const REPORTS = 'Signalements';
const PLAN = 'Plan';
const FAQ = 'FAQ';
const ANN = 'Annonces';
const AISLE = 'Allees';
const QUIZ = 'Quiz';
const SET = 'Reglages';
const Q_HEAD = ['id', 'titre', 'questions', 'supprime', 'maj', 'par', 'date'];
const S_HEAD = ['cle', 'valeur', 'maj', 'par', 'date'];
const S_KEYS = ['h', 'd', 'pause', 'prime', 'hyper', 'market', 'proxi', 'carton', 'cash'];
// Utilisé une seule fois : à l'ajout de la colonne « admin », les comptes existants à ces noms la reçoivent.
const FIRST_ADMINS = ['nael ben ahmed', 'mickael'];
const C_HEAD = ['nom', 'mdp_hash', 'donnees', 'maj', 'date_maj', 'badge', 'admin'];
const R_HEAD = ['id', 'type', 'x', 'y', 'lieu', 'note', 'auteur', 'cree', 'date', 'expire', 'statut', 'confirmations', 'maj', 'regle_par', 'date_regle'];
const P_HEAD = ['id', 'type', 'nom', 'detail', 'x', 'y', 'supprime', 'maj', 'par', 'date'];
const F_HEAD = ['id', 'question', 'mots_cles', 'reponse', 'supprime', 'maj', 'par', 'date'];
const A_HEAD = ['id', 'texte', 'niveau', 'expire', 'supprime', 'maj', 'par', 'date'];
const L_HEAD = ['allee', 'etat', 'note', 'maj', 'par', 'date'];
const R_TYPES = ['filmeuse_hs', 'imprimante_hs', 'flaque', 'obstacle', 'allee_bloquee', 'casse', 'eclairage', 'autre'];
const A_STATES = ['normal', 'inverse', 'libre', 'fermee'];
// Une alerte vit 30 minutes ; chaque nouveau signalement identique (même type, à moins de 3 cases) ou « Toujours là » la relance pour 30 minutes.
const STD_TTL = 30 * 60 * 1000, SAME_DIST = 3;
const MAX_TTL = 72 * 3600 * 1000, ADMIN_TTL = 30 * 24 * 3600 * 1000, FOREVER = 10 * 365 * 24 * 3600 * 1000;

function norm(s) { return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim(); }
function isAdminRow(v) { return /^(oui|x|1|true|vrai|admin)$/i.test(String(v[6] === undefined ? '' : v[6]).trim()); }

function doGet() { return out({ ok: true, app: 'mapprep' }); }

function doPost(e) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try { return out(handle(JSON.parse(e.postData.contents))); }
  catch (err) { return out({ ok: false, error: 'server', detail: String(err) }); }
  finally { lock.releaseLock(); }
}

function handle(r) {
  const sh = sheet();
  const vals = sh.getDataRange().getValues();

  // Connexion par badge (code-barre) : le code scanné remplace le nom + mot de passe.
  if (r.action === 'badge_login') {
    const b = String(r.badge || '');
    if (!b) return { ok: false, error: 'missing' };
    for (let i = 1; i < vals.length; i++) if (String(vals[i][5]) === b) {
      return { ok: true, name: String(vals[i][0]), hash: String(vals[i][1]), data: JSON.parse(vals[i][2] || '{}'), updated: Number(vals[i][3]) || 0, admin: isAdminRow(vals[i]) };
    }
    return { ok: false, error: 'no_badge' };
  }

  const name = String(r.name || '').trim().toLowerCase();
  if (!name || !r.hash) return { ok: false, error: 'missing' };
  let row = -1;
  for (let i = 1; i < vals.length; i++) if (String(vals[i][0]) === name) { row = i + 1; break; }
  const data = JSON.stringify(r.data || {});
  if (data.length > 49000) return { ok: false, error: 'too_big' };
  const badgeUsed = b => !!b && vals.some((v, i) => i > 0 && String(v[5]) === b && String(v[0]) !== name);

  if (r.action === 'register') {
    if (row > 0) return { ok: false, error: 'exists' };
    // Pas deux comptes au nom presque identique (accents, majuscules, espaces).
    if (vals.some((v, i) => i > 0 && norm(v[0]) === norm(name))) return { ok: false, error: 'exists' };
    const b = String(r.badge || '');
    if (badgeUsed(b)) return { ok: false, error: 'badge_used' };
    sh.appendRow([name, r.hash, data, Number(r.updated) || Date.now(), new Date(), b, '']);
    return { ok: true, updated: Number(r.updated) || Date.now(), admin: false };
  }
  if (row < 0) return { ok: false, error: 'unknown' };
  const v = vals[row - 1];
  if (String(v[1]) !== r.hash) return { ok: false, error: 'password' };
  const admin = isAdminRow(v);
  // Lecture des alertes, du plan, de la FAQ, des annonces… : réservée aux comptes de l'appli (plus d'accès anonyme
  // avec la seule adresse du script). Très légère si rien n'a changé. Le nom de l'auteur n'est envoyé qu'aux admins.
  if (r.action === 'reports') return listReports(Number(r.since) || 0, name, admin);
  if (r.action === 'login') return { ok: true, data: JSON.parse(v[2] || '{}'), updated: Number(v[3]) || 0, admin, badge: !!v[5] };
  if (r.action === 'save') {
    sh.getRange(row, 3, 1, 3).setValues([[data, Number(r.updated) || Date.now(), new Date()]]);
    return { ok: true, updated: Number(r.updated) || Date.now() };
  }
  if (r.action === 'link_badge') {
    const b = String(r.badge || '');
    if (!b) return { ok: false, error: 'missing' };
    if (badgeUsed(b)) return { ok: false, error: 'badge_used' };
    sh.getRange(row, 6).setValue(b);
    return { ok: true };
  }
  // Signalements : il faut un compte de l'appli (nom + mot de passe) pour écrire.
  if (r.action === 'report') return addReport(r, name, admin);
  if (r.action === 'confirm' || r.action === 'resolve' || r.action === 'move') return updateReport(r, name, admin);
  // Actions réservées aux administrateurs
  const ADMIN_ACTIONS = ['admin_accounts', 'admin_set_role', 'admin_report_stats', 'plan_set', 'faq_set', 'announce', 'aisle_set', 'quiz_set', 'settings_set'];
  if (ADMIN_ACTIONS.indexOf(r.action) >= 0) {
    if (!admin) return { ok: false, error: 'forbidden' };
    if (r.action === 'admin_accounts') return adminAccounts(vals);
    if (r.action === 'admin_set_role') return setRole(sh, vals, r, name);
    if (r.action === 'admin_report_stats') return reportStats();
    if (r.action === 'plan_set') return setPlan(r, name);
    if (r.action === 'faq_set') return setFaq(r, name);
    if (r.action === 'announce') return setAnnounce(r, name);
    if (r.action === 'quiz_set') return setQuiz(r, name);
    if (r.action === 'settings_set') return setSettings(r, name);
    return setAisle(r, name);
  }
  return { ok: false, error: 'action' };
}

// Tous les comptes, avec seulement les 45 derniers jours (pour rester léger sur le réseau), et le score du quiz.
function adminAccounts(vals) {
  const cut = Utilities.formatDate(new Date(Date.now() - 45 * 864e5), Session.getScriptTimeZone(), 'yyyy-MM-dd');
  const keep = o => { const x = {}; Object.keys(o || {}).forEach(k => { if (k >= cut) x[k] = o[k]; }); return x; };
  const list = [];
  for (let i = 1; i < vals.length; i++) {
    let d = {}; try { d = JSON.parse(vals[i][2] || '{}'); } catch (e) {}
    const q = d.quota || {};
    list.push({ name: String(vals[i][0]), updated: Number(vals[i][3]) || 0, badge: !!vals[i][5], admin: isAdminRow(vals[i]),
      quota: { set: q.set || null, data: keep(q.data), hrs: keep(q.hrs), plan: keep(q.plan) }, quiz: d.quiz || null });
  }
  return { ok: true, accounts: list };
}

// Donner / retirer les droits administrateur à un autre compte (jamais à soi-même, pour ne pas se bloquer).
function setRole(sh, vals, r, me) {
  const target = String(r.target || '').trim().toLowerCase();
  if (!target) return { ok: false, error: 'missing' };
  if (target === me) return { ok: false, error: 'self' };
  for (let i = 1; i < vals.length; i++) if (String(vals[i][0]) === target) {
    sh.getRange(i + 1, 7).setValue(r.admin ? 'oui' : '');
    vals[i][6] = r.admin ? 'oui' : '';
    return adminAccounts(vals);
  }
  return { ok: false, error: 'unknown' };
}

function ttlOf(r, admin) {
  const t = Number(r.ttl);
  if (admin && t === 0) return FOREVER; // permanent jusqu'à « C'est réglé »
  if (admin && t > 0) return Math.min(ADMIN_TTL, Math.max(15 * 60 * 1000, t));
  return STD_TTL;
}

function addReport(r, name, admin) {
  const sh = reportSheet();
  const type = R_TYPES.indexOf(r.type) >= 0 ? r.type : 'autre';
  const now = Date.now();
  const id = String(r.id || ('s' + now.toString(36))).slice(0, 24);
  const vals = sh.getDataRange().getValues();
  const x = Math.round(Number(r.x)) || 0, y = Math.round(Number(r.y)) || 0;
  if (vals.some((v, i) => i > 0 && String(v[0]) === id)) return listReports(0, name, admin);
  // Même problème déjà signalé tout près : on relance l'alerte existante au lieu d'en créer une deuxième.
  for (let i = 1; i < vals.length; i++) {
    const v = vals[i];
    if (v[10] !== 'actif' || Number(v[9]) < now || v[1] !== type || Math.hypot(Number(v[2]) - x, Number(v[3]) - y) > SAME_DIST) continue;
    sh.getRange(i + 1, 10, 1, 4).setValues([[Math.max(Number(v[9]) || 0, now + ttlOf(r, admin)), 'actif', (Number(v[11]) || 0) + 1, now]]);
    return listReports(0, name, admin);
  }
  {
    sh.appendRow([id, type, Math.round(Number(r.x)) || 0, Math.round(Number(r.y)) || 0, String(r.label || '').slice(0, 60),
      String(r.note || '').slice(0, 140), name, now, new Date(), now + ttlOf(r, admin), 'actif', 0, now, '', '']);
  }
  return listReports(0, name, admin);
}

function updateReport(r, name, admin) {
  const sh = reportSheet();
  const vals = sh.getDataRange().getValues();
  const now = Date.now();
  for (let i = 1; i < vals.length; i++) {
    if (String(vals[i][0]) !== String(r.id)) continue;
    if (r.action === 'move') {
      // Déplacer une alerte : seulement son auteur ou un admin.
      const x = Math.round(Number(r.x)), y = Math.round(Number(r.y));
      if ((admin || String(vals[i][6]) === name) && isFinite(x) && isFinite(y)) {
        sh.getRange(i + 1, 3, 1, 3).setValues([[x, y, String(r.label || '').slice(0, 60)]]);
        sh.getRange(i + 1, 13).setValue(now);
      }
    } else if (r.action === 'confirm') {
      // « Toujours là » : on prolonge la durée de vie du signalement.
      sh.getRange(i + 1, 10, 1, 4).setValues([[Math.max(Number(vals[i][9]) || 0, now + ttlOf(r, admin)), 'actif', (Number(vals[i][11]) || 0) + 1, now]]);
    } else {
      sh.getRange(i + 1, 11, 1, 5).setValues([['regle', vals[i][11], now, name, new Date()]]);
    }
    break;
  }
  return listReports(0, name, admin);
}

// Top des signalements sur 30 jours : par type, par lieu (regroupé par allée), par auteur, temps moyen de résolution.
function reportStats() {
  const rv = reportSheet().getDataRange().getValues();
  const now = Date.now(), cut = now - 30 * 864e5;
  const byType = {}, byPlace = {}, byUser = {};
  let total = 0, active = 0, resN = 0, resMs = 0, conf = 0;
  for (let i = 1; i < rv.length; i++) {
    const v = rv[i], at = Number(v[7]) || 0;
    if (at < cut) continue;
    total++;
    const type = String(v[1] || 'autre');
    byType[type] = (byType[type] || 0) + 1;
    const lab = String(v[4] || '').trim();
    const m = lab.match(/\b([A-Z])-(\d{2})\b/);
    const place = m ? 'Allée ' + m[1] + '-' + m[2] : (lab || 'Lieu non précisé');
    const p = byPlace[place] || (byPlace[place] = { n: 0, types: {} });
    p.n++; p.types[type] = (p.types[type] || 0) + 1;
    const who = String(v[6] || '?');
    byUser[who] = (byUser[who] || 0) + 1;
    conf += Number(v[11]) || 0;
    if (v[10] === 'actif' && (Number(v[9]) || 0) > now) active++;
    if (v[10] === 'regle') { const t = (Number(v[12]) || 0) - at; if (t > 0) { resN++; resMs += t; } }
  }
  const top = (o, n) => Object.keys(o).map(k => ({ k, n: typeof o[k] === 'number' ? o[k] : o[k].n, types: o[k].types }))
    .sort((a, b) => b.n - a.n).slice(0, n);
  return { ok: true, stats: { days: 30, total, active, conf, resolved: resN, avgResMin: resN ? Math.round(resMs / resN / 60000) : 0,
    types: top(byType, 8), places: top(byPlace, 8), users: top(byUser, 5) } };
}

// Ligne identifiée par sa 1re colonne : modifiée si elle existe, ajoutée sinon.
function upsert(sh, rowv) {
  const vals = sh.getDataRange().getValues();
  for (let i = 1; i < vals.length; i++) if (String(vals[i][0]) === String(rowv[0])) { sh.getRange(i + 1, 1, 1, rowv.length).setValues([rowv]); return; }
  sh.appendRow(rowv);
}
const newId = (p, r) => String(r.id || (p + Date.now().toString(36))).slice(0, 24);

// Repère commun du plan (ajout, déplacement, renommage, suppression), visible par tout le monde.
function setPlan(r, name) {
  upsert(planSheet(), [newId('c', r), String(r.type || 'autre').slice(0, 20), String(r.pname || '').slice(0, 60), String(r.sub || '').slice(0, 80),
    Math.round(Number(r.x)) || 0, Math.round(Number(r.y)) || 0, r.deleted ? 1 : 0, Date.now(), name, new Date()]);
  return listReports(0, name, true);
}

// Question / réponse de l'assistant, écrite par un administrateur (ou directement dans l'onglet FAQ).
function setFaq(r, name) {
  upsert(faqSheet(), [newId('q', r), String(r.q || '').slice(0, 160), String(r.keys || '').slice(0, 200), String(r.a || '').slice(0, 1500),
    r.deleted ? 1 : 0, Date.now(), name, new Date()]);
  return listReports(0, name, true);
}

// Annonce affichée en bandeau à tout le monde. ttl en ms (0 = jusqu'à retrait).
function setAnnounce(r, name) {
  const now = Date.now(), ttl = Number(r.ttl);
  upsert(annSheet(), [newId('a', r), String(r.text || '').slice(0, 300), r.level === 'alerte' ? 'alerte' : 'info',
    ttl > 0 ? now + Math.min(ttl, 90 * 864e5) : 0, r.deleted ? 1 : 0, now, name, new Date()]);
  return listReports(0, name, true);
}

// Allée fermée, sens inversé ou sans sens imposé ; « normal » remet le sens en serpent.
function setAisle(r, name) {
  const id = String(r.aid || '').toUpperCase().slice(0, 8);
  if (!/^[A-Z]-\d{2}$/.test(id)) return { ok: false, error: 'missing' };
  const st = A_STATES.indexOf(r.st) >= 0 ? r.st : 'normal';
  upsert(aisleSheet(), [id, st, String(r.note || '').slice(0, 100), Date.now(), name, new Date()]);
  return listReports(0, name, true);
}

// Quiz créé par un administrateur : titre + questions [{q, o:[réponses], ok:index de la bonne}].
function setQuiz(r, name) {
  const qs = (Array.isArray(r.qs) ? r.qs : []).slice(0, 40).map(x => ({ q: String(x.q || '').slice(0, 200),
    o: (Array.isArray(x.o) ? x.o : []).slice(0, 6).map(o => String(o).slice(0, 120)), ok: Math.max(0, Number(x.ok) || 0) }))
    .filter(x => x.q && x.o.length >= 2 && x.ok < x.o.length);
  if (!r.deleted && (!String(r.title || '').trim() || !qs.length)) return { ok: false, error: 'missing' };
  upsert(quizSheet(), [newId('z', r), String(r.title || '').slice(0, 80), JSON.stringify(qs), r.deleted ? 1 : 0, Date.now(), name, new Date()]);
  return listReports(0, name, true);
}

// Réglages communs (quotas colis/h, prime, heures par jour…), une ligne par réglage.
function setSettings(r, name) {
  const sh = settingsSheet(), s = r.set || {};
  S_KEYS.forEach(k => { const v = Number(s[k]); if (s[k] !== undefined && isFinite(v) && v >= 0) upsert(sh, [k, v, Date.now(), name, new Date()]); });
  return listReports(0, name, true);
}

function listReports(since, me, admin) {
  const now = Date.now();
  let ver = 0;
  const list = [];
  const rv = reportSheet().getDataRange().getValues();
  for (let i = 1; i < rv.length; i++) {
    const v = rv[i];
    const maj = Number(v[12]) || 0, exp = Number(v[9]) || 0;
    ver = Math.max(ver, maj, exp < now ? exp : 0);
    if (v[10] !== 'actif' || exp < now) continue;
    list.push({ id: String(v[0]), type: v[1], x: Number(v[2]), y: Number(v[3]), label: v[4], note: v[5], by: admin ? v[6] : "", mine: String(v[6]) === me, at: Number(v[7]), exp, conf: Number(v[11]) || 0 });
  }
  const plan = [];
  planSheet().getDataRange().getValues().forEach((v, i) => {
    if (!i) return; ver = Math.max(ver, Number(v[7]) || 0);
    plan.push({ id: String(v[0]), type: v[1], name: v[2], sub: v[3], x: Number(v[4]), y: Number(v[5]), deleted: !!Number(v[6]) });
  });
  const faq = [];
  faqSheet().getDataRange().getValues().forEach((v, i) => {
    if (!i || !String(v[1] || v[2]).trim()) return; ver = Math.max(ver, Number(v[5]) || 0);
    if (Number(v[4])) return;
    faq.push({ id: String(v[0] || ('ligne' + (i + 1))), q: String(v[1]), keys: String(v[2]), a: String(v[3]) });
  });
  const ann = [];
  annSheet().getDataRange().getValues().forEach((v, i) => {
    if (!i) return; const exp = Number(v[3]) || 0;
    ver = Math.max(ver, Number(v[5]) || 0, exp && exp < now ? exp : 0);
    if (Number(v[4]) || (exp && exp < now) || !String(v[1]).trim()) return;
    ann.push({ id: String(v[0]), text: String(v[1]), level: v[2] === 'alerte' ? 'alerte' : 'info', exp, by: String(v[6] || ''), at: Number(v[5]) || 0 });
  });
  const aisles = [];
  aisleSheet().getDataRange().getValues().forEach((v, i) => {
    if (!i) return; ver = Math.max(ver, Number(v[3]) || 0);
    const st = String(v[1] || 'normal');
    if (st !== 'normal' && A_STATES.indexOf(st) >= 0) aisles.push({ id: String(v[0]).toUpperCase(), st, note: String(v[2] || ''), by: String(v[4] || '') });
  });
  const quizzes = [];
  quizSheet().getDataRange().getValues().forEach((v, i) => {
    if (!i) return; ver = Math.max(ver, Number(v[4]) || 0);
    if (Number(v[3])) return; let qs = []; try { qs = JSON.parse(v[2] || '[]'); } catch (e) {}
    if (qs.length) quizzes.push({ id: String(v[0]), title: String(v[1]), qs, by: String(v[5] || ''), at: Number(v[4]) || 0 });
  });
  const settings = {};
  settingsSheet().getDataRange().getValues().forEach((v, i) => {
    if (!i) return; ver = Math.max(ver, Number(v[2]) || 0);
    const k = String(v[0]).trim(), x = Number(v[1]); if (S_KEYS.indexOf(k) >= 0 && isFinite(x)) settings[k] = x;
  });
  if (since && since === ver) return { ok: true, same: true, ver };
  return { ok: true, ver, reports: list, plan, faq, ann, aisles, quizzes, settings };
}

function sheet() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(SHEET);
  if (!sh) { sh = ss.getSheets()[0]; sh.setName(SHEET); }
  if (sh.getLastRow() === 0) { sh.appendRow(C_HEAD); return sh; }
  if (sh.getRange(1, 6).getValue() === '') sh.getRange(1, 6).setValue('badge');
  if (sh.getRange(1, 7).getValue() === '') {
    // Ajout de la colonne « admin » : les comptes existants des premiers administrateurs la reçoivent une seule fois.
    sh.getRange(1, 7).setValue('admin');
    const n = sh.getLastRow() - 1;
    if (n > 0) {
      const names = sh.getRange(2, 1, n, 1).getValues();
      sh.getRange(2, 7, n, 1).setValues(names.map(x => [FIRST_ADMINS.indexOf(norm(x[0])) >= 0 ? 'oui' : '']));
    }
  }
  return sh;
}

function namedSheet(n, head) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(n);
  if (!sh) sh = ss.insertSheet(n);
  if (sh.getLastRow() === 0) { sh.appendRow(head); sh.setFrozenRows(1); }
  return sh;
}
function reportSheet() { return namedSheet(REPORTS, R_HEAD); }
function planSheet() { return namedSheet(PLAN, P_HEAD); }
function faqSheet() { return namedSheet(FAQ, F_HEAD); }
function annSheet() { return namedSheet(ANN, A_HEAD); }
function aisleSheet() { return namedSheet(AISLE, L_HEAD); }
function quizSheet() { return namedSheet(QUIZ, Q_HEAD); }
function settingsSheet() { return namedSheet(SET, S_HEAD); }

function out(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
