'use strict';
// Version famille : autonome, sans Mac ni serveur. Ce fichier se charge après app.js et remplace ce qui
// dépendait du Mac : les listes se créent ici, la progression et les réglages restent sur l'appareil.

const CODE = KEY;   // code famille, lu dans le lien (#k=…) : il ouvre les listes et les sons chiffrés
KEY = 'local';
const uid = () => crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2);
S.log = S.log || {};      // jour → { done, acts, by: { liste: séances } }
S.badges = S.badges || newBook();   // badges : ce que le journal ne dit pas, et les niveaux déjà annoncés
S.meta = Object.assign({ goal: 20, companion: 'illustration', theme: 'lofoten' }, S.meta);

function newBook() { return { perfect: 0, games: 0, programs: [], lv: {} }; }

// ───────── Plus de serveur : les réponses sont rangées aussitôt dans le journal
sync = async () => {};
flush = async () => {};
flushSoon = () => {
  for (const { kind, data: e } of OUT) {
    if (kind !== 'event') continue;
    const d = S.log[e.day] = S.log[e.day] || { done: 0, acts: 0, by: {} };
    d.done += e.reviewed;
    const b = S.badges;
    b.perfect += e.perfect || 0; b.games += e.game || 0;
    for (const k in e.seen) b.lv[k] = Math.max(b.lv[k] || 0, e.seen[k]);
    if (e.act) { d.acts++; if (e.deck) d.by[e.deck] = (d.by[e.deck] || 0) + 1; }
  }
  OUT = [];
  refreshMeta();
  try { saveOut(); saveState(); } catch (err) { toast('Mémoire pleine : fais une sauvegarde dans les réglages'); }
};
function refreshMeta() {
  const t = dayKey(), d = S.log[t] || { done: 0, acts: 0, by: {} };
  Object.assign(S.meta, { day: t, done: d.done, acts: d.acts, timesToday: d.by, streak: streak() });
  const p = S.program, b = S.badges;
  if (p && !p.gone && p.test && p.test.done && !b.programs.includes(p.id)) b.programs.push(p.id);
  S.meta.badges = { v: logBadges(), lv: b.lv, prog: b.programs };
}
/** Les compteurs des badges, tirés du journal (sur le Mac : App/Badges.swift). Le reste est calculé dans badges.js. */
function logBadges() {
  const days = Object.keys(S.log).filter(k => S.log[k].done > 0 || S.log[k].acts > 0).sort(), times = {};
  let run = 0, best = 0, back = 0;
  days.forEach((k, i) => {
    const gap = i ? dayGap(days[i - 1], k) : 0;
    if (gap >= PAUSE_DAYS) back = 1;
    run = gap === 1 ? run + 1 : 1; best = Math.max(best, run);
    for (const [id, n] of Object.entries(S.log[k].by)) times[id] = (times[id] || 0) + n;
  });
  return { ild: best, ravn: back, sol: days.filter(k => S.log[k].done >= S.meta.goal).length, roer: Math.max(0, ...Object.values(times)),
    bue: S.badges.perfect, horn: S.badges.games, hjelm: S.badges.programs.length };
}
/** Jours travaillés d'affilée ; aujourd'hui ne casse pas la série tant qu'il n'est pas fini. */
function streak() {
  const d = new Date(); d.setHours(12, 0, 0, 0);
  const worked = () => { const x = S.log[dayKey(d)]; return !!x && (x.done > 0 || x.acts > 0); };
  if (!worked()) d.setDate(d.getDate() - 1);
  let n = 0; while (worked()) { n++; d.setDate(d.getDate() - 1); }
  return n;
}

/** L'historique de la tendance vient du journal ; il ne garde pas les réponses justes : la réussite n'y compte pas. */
dayFigures = () => Object.fromEntries(Object.entries(S.log).map(([k, d]) => [k, { words: d.done, correct: NaN, decks: new Set(Object.keys(d.by)) }]));
/** Ici, chacun garde le compagnon choisi dans les réglages. */
prefix = () => ({ sigrid: 'sigrid', bjorn: 'bjorn', astrid: 'astrid' }[S.meta.companion] || 'leif');

// ───────── Listes
function newDeck(name, emoji, cards, folder) {
  const d = { id: uid(), name: name.trim() || 'Ma liste', emoji: (emoji || '').trim(), folder: folder || '', order: S.decks.length,
    cards: cards.map(c => ({ id: uid(), no: c.no, fr: c.fr, ex: c.ex || '', exFr: c.exFr || '' })) };
  S.decks.push(d);
  return d;
}
const deckOf = id => S.decks.find(d => d.id === id);
if (!S.started && !CODE) { newDeck(STARTER.name, STARTER.emoji, STARTER.cards); S.started = true; saveState(); }

// ───────── Listes et sons de la famille : fichiers chiffrés, copie figée (preparer-donnees.sh)
const VOICES = 'nmf-voices', DATA = 'donnees/v2/', FAMILY = 2;   // version de la copie (S.family : celle déjà rangée dans l'app)
let packsOf = new Map(), packSize = 0, familyMsg = '', family = null;
const packs = new Map();    // paquets ouverts : n → { table, bytes }
async function openFile(name, code = CODE) {
  const cache = await caches.open(VOICES), path = DATA + name;
  let r = await cache.match(path);
  if (!r) { r = await fetch(path); if (!r.ok) throw new Error('réseau'); await cache.put(path, r.clone()); }
  const b = new Uint8Array(await r.arrayBuffer());
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(code));
  const key = await crypto.subtle.importKey('raw', hash, 'AES-GCM', false, ['decrypt']);
  try { return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.slice(0, 12) }, key, b.slice(12))); }
  catch (e) { await cache.delete(path); throw new Error('code'); }
}
/** Range les listes de la famille dans l'app. Venant d'une copie plus ancienne : les listes remplacées s'en vont,
 *  la progression suit chaque mot dans sa nouvelle liste ; les mots et les listes ajoutés sur l'appareil restent. */
function applyFamily() {
  if (S.family === FAMILY) return flatten();
  if (!family || busy()) return;
  const add = l => l.forEach(d => { if (!S.decks.some(x => x.name === d.name && x.folder === (d.folder || ''))) newDeck(d.name, d.emoji, d.cards, d.folder); });
  if (!S.family) add(family.decks);
  else {
    const names = new Set(family.old), key = c => c.no + '\t' + c.fr, known = c => key(c) in family.from;
    const gone = S.decks.filter(d => names.has(d.name) || d.folder === 'Skapago' && d.cards.filter(known).length * 2 > d.cards.length);
    add(family.decks.filter(d => d.folder));
    for (const d of gone) for (const c of d.cards.filter(known)) {
      const p = S.prog[c.id], to = family.from[key(c)]; delete S.prog[c.id];
      if (!p || !p.reviews || !to) continue;
      const f = family.decks[to[0]], w = f.cards[to[1]];
      const deck = S.decks.find(x => x.name === f.name && x.folder === (f.folder || '') && !gone.includes(x)), card = deck && deck.cards.find(x => x.no === w.no);
      if (card && p.reviews > ((S.prog[card.id] || {}).reviews || 0)) S.prog[card.id] = { ...p, deck: deck.id };
    }
    for (const d of gone) { d.cards = d.cards.filter(c => !known(c)); delete S.learn[d.id]; }
    if (gone.length) delete S.learn.all;
    S.decks = S.decks.filter(d => !gone.includes(d) || d.cards.length);
    S.decks.forEach((d, i) => { d.order = i; });
    toast('Nouvelles listes par thèmes : ta progression a suivi');
  }
  S.family = FAMILY; S.started = true; flatten(); saveState();
}
const ICONS = { 'Verbes (1)': '🚀', 'Verbes (2)': '⚡️', 'Verbes (3)': '🔥', 'Verbes (4)': '💪', 'Adverbes': '🎯', 'Adjectifs': '✨', 'Lieux géographiques': '🗺️' };
/** Les listes par thèmes ne sont plus dans un dossier « Skapago » : même niveau que les autres.
 *  (Une copie plus ancienne garde le sien jusqu'à sa mise à jour, qui s'en sert pour reconnaître ses listes.) */
function flatten() {
  const l = S.family === FAMILY ? S.decks.filter(d => d.folder === 'Skapago') : [];
  l.forEach(d => { d.folder = ''; });
  const icons = S.family === FAMILY && !S.icons;   // une seule fois : ensuite, chacun choisit
  if (icons) { S.decks.forEach(d => { if (!d.emoji && ICONS[d.name]) d.emoji = ICONS[d.name]; }); S.icons = 1; }
  if (l.length || icons) saveState();
}
flatten();
/** Les sons d'une ancienne copie ne servent plus : libère la place sur l'appareil. */
async function dropOldPacks() {
  const cache = await caches.open(VOICES);
  for (const r of await cache.keys()) if (!r.url.includes(DATA)) await cache.delete(r);
}
async function loadFamily() {
  if (!CODE || packsOf.size) return;
  try {
    const j = JSON.parse(new TextDecoder().decode(await openFile('listes.bin')));
    j.packs.forEach((keys, n) => keys.forEach(k => packsOf.has(k) ? packsOf.get(k).push(n) : packsOf.set(k, [n])));
    packSize = j.size; voiceSet = new Set(packsOf.keys()); familyMsg = '';
    family = j; applyFamily(); dropOldPacks();
  } catch (e) { familyMsg = e.message === 'code' ? 'Ce lien n\'ouvre pas les listes de la famille : redemande-le.' : 'Les listes et les sons arriveront dès que tu seras en ligne.'; }
  if (!busy() && !['new', 'word', 'edit'].includes(view.name)) render();
}
window.addEventListener('online', loadFamily);
async function openPack(n) {
  if (!packs.has(n)) packs.set(n, openFile(`p${n}.bin`).then(b => {
    const size = new DataView(b.buffer).getUint32(0, true);
    return { table: JSON.parse(new TextDecoder().decode(b.subarray(4, 4 + size))), bytes: b.subarray(4 + size) };
  }).catch(e => { packs.delete(n); throw e; }));
  if (packs.size > 6) packs.delete(packs.keys().next().value);   // mémoire du téléphone : 6 paquets ouverts au plus
  return packs.get(n);
}
const savedPacks = async () => new Set((await (await caches.open(VOICES)).keys()).map(r => +(r.url.match(/p(\d+)\.bin$/) || [0, -1])[1]));
voiceBytes = async k => {
  const all = packsOf.get(k); if (!all) return null;
  let n = all.find(x => packs.has(x));
  if (n == null) { const have = await savedPacks(); n = all.find(x => have.has(x)); }
  const p = await openPack(n ?? all[0]), [at, len] = p.table[k];
  return p.bytes.slice(at, at + len).buffer;
};
/** Paquets utiles à une liste : le plus fourni d'abord, jusqu'à avoir tous ses sons. */
async function packsFor(deck) {
  const left = new Set(); let total = 0;
  for (const [t, s] of voiceItems(deck)) { const k = await vkey(t, s); total++; if (packsOf.has(k)) left.add(k); }
  const out = [], found = left.size;
  while (left.size) {
    const count = new Map(); for (const k of left) for (const n of packsOf.get(k)) count.set(n, (count.get(n) || 0) + 1);
    const n = [...count].sort((a, b) => b[1] - a[1])[0][0];
    out.push(n); for (const k of [...left]) if (packsOf.get(k).includes(n)) left.delete(k);
  }
  return { list: out, found, total };
}
async function keepPacks(list, onStep) {
  const have = await savedPacks(), todo = list.filter(n => !have.has(n)); let done = 0;
  for (const n of todo) { await openFile(`p${n}.bin`); onStep(++done, todo.length); }
  return todo.length;
}
async function getAllVoices(btn) {
  btn.disabled = true;
  try { await keepPacks([...new Set([...packsOf.values()].flat())], (a, b) => { btn.textContent = `${a}/${b}`; }); toast('Tous les sons sont sur l\'appareil'); }
  catch (e) { toast('Téléchargement interrompu'); }
  if (view.name === 'settings') render();
}

// ───────── Lecture d'un texte collé ou d'un fichier
/** Lignes et colonnes d'un tableau, avec guillemets (Excel, Numbers, Google Sheets, Quizlet). */
function readRows(text, sep) {
  const rows = []; let row = [], cell = '', quoted = false;
  const endCell = () => { row.push(cell.replace(/\s+/g, ' ').trim()); cell = ''; };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) { if (c !== '"') cell += c; else if (text[i + 1] === '"') { cell += c; i++; } else quoted = false; }
    else if (c === '"' && !cell.trim()) quoted = true;
    else if (c === sep) endCell();
    else if (c === '\n') { endCell(); rows.push(row); row = []; }
    else cell += c;
  }
  endCell(); rows.push(row);
  return rows.filter(r => r.some(Boolean));
}
const TITLES = ['norvegien', 'norsk', 'no', 'francais', 'fransk', 'fr', 'terme', 'definition', 'mot', 'traduction', 'term', 'norwegian', 'french'];
const plain = s => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
function readWords(text) {
  text = text.replace(/\uFEFF/g, '').replace(/\r\n?/g, '\n').trim();
  if (!text) return [];
  if (!text.includes('\n') && text.includes(';')) {   // « hei, salut; takk, merci » sur une seule ligne
    const all = text.split(';').filter(x => x.trim());
    if (all.length > 1 && all.every(x => /\t|,| [-–=] /.test(x))) text = all.join('\n');
  }
  let rows = null;
  for (const sep of ['\t', ' - ', ' – ', ' = ', ';', ',']) {
    const r = sep.length === 1 ? readRows(text, sep)
      : text.split('\n').filter(l => l.trim()).map(l => { const i = l.indexOf(sep); return i < 0 ? [l.trim()] : [l.slice(0, i).trim(), l.slice(i + sep.length).trim()]; });
    const good = r.filter(x => x[0] && x[1]);
    if (good.length && good.length * 10 >= r.length * 8) { rows = good; break; }
  }
  if (!rows) return [];
  if (TITLES.includes(plain(rows[0][0])) && TITLES.includes(plain(rows[0][1]))) rows.shift();
  return rows;
}
const NO_WORDS = new Set('en ei et å jeg du han hun vi dere de er har ikke og i på til med som det den hva hvor hvordan meg deg seg min din mye veldig kan skal vil må'.split(' '));
const FR_WORDS = new Set('le la les l un une des du de je tu il elle nous vous ils est et ne pas au aux avec pour dans sur qui que ce cette mon ma mes très être avoir faire'.split(' '));
function norskScore(s) {
  s = s.toLowerCase();
  let n = 3 * (s.match(/[æøå]/g) || []).length - 3 * (s.match(/[éèêàçùûôîïœë]/g) || []).length;
  for (const w of s.split(/[^\p{L}]+/u)) { if (NO_WORDS.has(w)) n++; if (FR_WORDS.has(w)) n--; }
  return /(tion|eau|eux)$/.test(s) ? n - 1 : n;
}
/** Les fiches, dans le bon sens. Colonnes 3 et 4, facultatives : l'exemple norvégien et sa traduction. */
function toCards(rows, swap) {
  const norskFirst = rows.reduce((a, r) => a + norskScore(r[0]) - norskScore(r[1]), 0) >= 0;
  return rows.map(r => {
    const [no, fr] = norskFirst !== !!swap ? [r[0], r[1]] : [r[1], r[0]];
    return { no, fr, ex: r[2] || '', exFr: r[3] || '' };
  });
}

// ───────── Fichiers
function saveFile(name, data) {
  const file = new File([JSON.stringify(data)], name, { type: 'application/json' });
  if (navigator.canShare && navigator.canShare({ files: [file] }) && navigator.maxTouchPoints) {
    navigator.share({ files: [file] }).catch(e => { if (e.name !== 'AbortError') download(file); });
  } else download(file);
}
function download(file) {
  const a = document.createElement('a'), url = URL.createObjectURL(file);
  a.href = url; a.download = file.name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
const slug = s => plain(s).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'liste';
const packDeck = d => ({ name: d.name, emoji: d.emoji, folder: d.folder || '', cards: d.cards.map(({ no, fr, ex, exFr }) => ({ no, fr, ex, exFr })) });
function shareDeck(id) { const d = deckOf(id); saveFile(`norske-min-${slug(d.name)}.json`, { app: 'norske-min', decks: [packDeck(d)] }); }
function saveBackup() {
  S.saved = dayKey(); saveState();
  saveFile(`norske-min-sauvegarde-${S.saved}.json`, { app: 'norske-min', backup: 1, state: S, prefs: PREFS });
}
const str = v => typeof v === 'string' ? v : '';
/** N'accepte que des listes bien formées (le fichier peut venir de n'importe où). */
function cleanDecks(decks) {
  return (Array.isArray(decks) ? decks : []).filter(d => d && Array.isArray(d.cards)).map(d => ({
    name: str(d.name), emoji: str(d.emoji).slice(0, 8), folder: str(d.folder),
    cards: d.cards.filter(c => c && str(c.no).trim() && str(c.fr).trim()).map(c => ({ no: str(c.no), fr: str(c.fr), ex: str(c.ex), exFr: str(c.exFr) })) }));
}
async function readFiles(input) {
  const files = [...input.files]; input.value = '';
  let added = [], failed = 0;
  for (const f of files) {
    const text = await f.text();
    let j = null; try { j = JSON.parse(text); } catch (e) { /* un tableau */ }
    if (j && j.app === 'norske-min') {
      if (j.backup) { restore(j); return; }
      const l = cleanDecks(j.decks).filter(d => d.cards.length);
      l.forEach(d => added.push(newDeck(d.name, d.emoji, d.cards, d.folder)));
      if (!l.length) failed++;
    } else {
      const cards = j ? [] : toCards(readWords(text));
      if (cards.length) added.push(newDeck(f.name.replace(/\.[^.]+$/, ''), '', cards)); else failed++;
    }
  }
  if (added.length) { flatten(); saveState(); }
  toast(added.length ? `${plural(added.length, 'liste ajoutée', 'listes ajoutées')}${failed ? `, ${plural(failed, 'fichier non reconnu', 'fichiers non reconnus')}` : ''}` : 'Fichier non reconnu');
  if (added.length) { listTab = 'all'; go(added.length === 1 ? { name: 'deck', id: added[0].id } : { name: 'vocab' }); }
}
const ID = /^[A-Za-z0-9-]{1,64}$/, obj = v => v && typeof v === 'object' && !Array.isArray(v) ? v : {};
function restore(j) {
  const s = obj(j.state), raw = Array.isArray(s.decks) ? s.decks : [];
  if (!raw.length) return toast('Sauvegarde vide ou abîmée');
  if (!confirm('Remplacer tout ce qui est dans l\'app par cette sauvegarde ?')) return;
  const n = empty();
  for (const d of raw) {
    const [c] = cleanDecks([d]); if (!c) continue;
    n.decks.push({ ...c, id: ID.test(d.id) ? d.id : uid(), order: n.decks.length,
      cards: d.cards.filter(x => x && str(x.no).trim() && str(x.fr).trim()).map((x, i) => ({ id: ID.test(x.id) ? x.id : uid(), ...c.cards[i] })) });
  }
  const m = obj(s.meta), num = (v, d) => Number.isFinite(v) ? v : d;
  for (const [id, p] of Object.entries(obj(s.prog))) if (ID.test(id) && p) n.prog[id] = { box: num(p.box, 0), due: p.due ? str(p.due) : null, reviews: num(p.reviews, 0), correct: num(p.correct, 0), lapses: num(p.lapses, 0), last: p.last ? str(p.last) : null, deck: str(p.deck) };
  for (const [k, g] of Object.entries(obj(s.grammar))) if (g) n.grammar[k] = { seen: num(g.seen, 0), correct: num(g.correct, 0), lastOK: !!g.lastOK, last: str(g.last) };
  n.program = cleanProgram(s.program);
  n.log = {};
  for (const [k, d] of Object.entries(obj(s.log))) if (/^\d{4}-\d\d-\d\d$/.test(k)) n.log[k] = { done: num(obj(d).done, 0), acts: num(obj(d).acts, 0), by: Object.fromEntries(Object.entries(obj(obj(d).by)).filter(([i, v]) => ID.test(i) && Number.isFinite(v))) };
  n.meta = { goal: Math.min(200, Math.max(5, num(m.goal, 20))), companion: str(m.companion) || 'illustration', theme: THEMES[m.theme] ? m.theme : 'lofoten' };
  const b = obj(s.badges), lv = obj(b.lv);
  n.badges = { perfect: num(b.perfect, 0), games: num(b.games, 0), programs: Array.isArray(b.programs) ? b.programs.filter(x => ID.test(x)) : [],
    lv: Object.fromEntries(BADGES.filter(x => Number.isInteger(lv[x.k])).map(x => [x.k, Math.max(0, Math.min(x.t.length, lv[x.k]))])) };
  localStorage.removeItem('nmf.badges');
  n.started = true; n.family = s.family === FAMILY ? FAMILY : s.family ? true : S.family; n.saved = dayKey();
  S = n; refreshMeta(); saveState(); toast('Sauvegarde reprise'); applyFamily(); go({ name: 'home' });
}

/** Le programme d'une sauvegarde : seulement les champs connus, vérifiés un à un. La séance du jour est recalculée. */
function cleanProgram(p) {
  p = obj(p); const day = k => /^\d{4}-\d\d-\d\d$/.test(k), ids = l => Array.isArray(l) ? l.filter(x => ID.test(x)) : [], n = v => Number.isFinite(v) ? v : 0;
  if (!ID.test(p.id) || !day(p.start) || !day(p.end) || p.gone) return null;
  return { id: p.id, decks: ids(p.decks), lessons: ids(p.lessons).filter(lessonOf), start: p.start, end: p.end, days: [1, 2, 3, 4, 5, 6, 7].filter(d => Array.isArray(p.days) && p.days.includes(d)), rate: n(p.rate),
    created: str(p.created), updated: str(p.updated), today: null, test: null,
    log: Object.fromEntries(Object.entries(obj(p.log)).filter(([k, l]) => day(k) && l).map(([k, l]) => [k, { w: n(l.w), r: n(l.r), g: n(l.g), full: !!l.full }])),
    series: Object.fromEntries(Object.entries(obj(p.series)).filter(([k, v]) => /^[a-z-]+\|(easy|medium|hard)\|[012]$/.test(k) && Number.isFinite(v))) };
}

// ───────── Pages : accueil et listes de base, sans ce qui parlait du Mac
const baseHome = homeView, baseDeck = deckView, baseLesson = lessonView, baseRender = render;
const installed = () => navigator.standalone || matchMedia('(display-mode: standalone)').matches;
const isApple = /iPhone|iPad/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
/** Sur un téléphone, l'app installée garde ses propres données : mieux vaut l'installer avant de commencer. */
const installCard = () => installed() || !navigator.maxTouchPoints || PREFS.noInstall ? '' : `<div class="card l-install"><b>Installe d'abord l'app</b>
  <p>${isApple ? 'Dans Safari, touche <b>Partager</b>, puis <b>Sur l\'écran d\'accueil</b>.' : 'Dans le menu <b>⋮</b> du navigateur, touche <b>Installer l\'application</b> ou <b>Ajouter à l\'écran d\'accueil</b>.'}
  Ouvre-la ensuite toujours avec son icône : tes listes et tes progrès y sont gardés.</p>
  <button class="ghost" onclick="PREFS.noInstall=true;savePrefs();render()">Continuer ici</button></div>`;
homeView = () => {
  refreshMeta();
  let h = baseHome().replace(/<div class="foot">[\s\S]*$/, '').replace('Ingen lister ennå. Slå på synkronisering på Macen.', 'Ingen lister ennå. Lag din første liste!');
  h = h.replace('<div class="stats">', installCard() + (familyMsg ? `<div class="card l-install"><p style="margin:0">${esc(familyMsg)}</p></div>` : '') + '<div class="stats">');
  const days = Object.keys(S.log).length, old = !S.saved ? days >= 7 : (Date.now() - new Date(S.saved)) / DAY > 30;
  return h + `<div class="l-tools"><button class="card" onclick="go({name:'new'})"><span>＋</span>Nouvelle liste</button>
    <button class="card" onclick="go({name:'settings'})"><span>⚙︎</span>Réglages</button></div>
    ${old ? `<div class="card l-install"><p>Tes progrès n'existent que sur cet appareil. ${S.saved ? 'Ta dernière sauvegarde a plus d\'un mois.' : 'Pense à en garder une copie.'}</p><button class="ghost" onclick="saveBackup();render()">Sauvegarder</button></div>` : ''}`;
};
const noSounds = h => h.replace(/<h2>Sons hors ligne<\/h2>\s*<div class="card row">[\s\S]*?<\/button><\/div>/, '');
lessonView = l => packsOf.size ? baseLesson(l) : noSounds(baseLesson(l));
deckView = d => (packsOf.size ? baseDeck(d) : noSounds(baseDeck(d))).replace('<h2>Mots</h2>', `<div class="l-tools"><button class="card" onclick="go({name:'edit',id:'${d.id}'})"><span>✎</span>Modifier</button>
  <button class="card" onclick="shareDeck('${d.id}')"><span>↗</span>Partager</button></div><h2>Mots</h2>`);
afterDeck = async d => {
  if (!$('#vstat')) return;
  const { list } = await packsFor(d), have = await savedPacks(), el = $('#vstat'); if (!el) return;
  const ready = list.every(n => have.has(n));
  el.textContent = !list.length ? 'Pas de son enregistré : la voix de l\'appareil lit cette liste.' : ready ? 'Les sons sont sur l\'appareil.' : 'À télécharger pour écouter sans connexion.';
  if (!list.length || ready) $('#vbtn').style.display = 'none';
};
getVoices = async id => {
  const btn = $('#vbtn'); btn.disabled = true;
  try { await keepPacks((await packsFor(deckOf(id) || gramVoices(lessonOf(id)))).list, (a, b) => { btn.textContent = `${a}/${b}`; }); toast('Sons gardés sur l\'appareil'); }
  catch (e) { toast('Téléchargement interrompu'); }
  if (view.name === 'deck' || view.name === 'lesson') render();
};
render = () => {
  const p = { new: newView, edit: editView, word: wordView, settings: settingsView }[view.name];
  const html = p && p();
  if (!html) return baseRender();
  applyTheme(); $('#app').innerHTML = html;
  if (view.name === 'new') preview();
};
const back = (to, label) => `<div class="topbar"><button class="back" onclick="go(${esc(JSON.stringify(to))})">‹ ${label}</button></div>`;

// ───────── Nouvelle liste (ou mots ajoutés à une liste : view.id)
const FILE_TYPES = '.json,.csv,.txt,.tsv,application/json,text/csv,text/plain';
let draft = { name: '', text: '', swap: false };
function newView() {
  const d = view.id && deckOf(view.id);
  return `${d ? back({ name: 'edit', id: d.id }, 'Modifier') : back({ name: 'home' }, 'Accueil')}
    <h1>${d ? 'Ajouter des mots' : 'Nouvelle liste'}</h1>
    ${d ? '' : `<input class="l-in" placeholder="Nom de la liste" aria-label="Nom de la liste" value="${esc(draft.name)}" oninput="draft.name=this.value">`}
    <textarea class="l-in" rows="7" aria-label="Mots" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="et hus = une maison&#10;en bok = un livre" oninput="draft.text=this.value;preview()">${esc(draft.text)}</textarea>
    <p class="muted small">Un mot par ligne, avec sa traduction. Tu peux coller une liste copiée de Quizlet (Exporter) ou d'un tableau.</p>
    <div id="l-prev"></div>
    <button class="big-btn" id="l-go" onclick="createDeck()">${d ? 'Ajouter' : 'Créer la liste'}</button>
    ${d ? '' : `<h2>Ou depuis un fichier</h2><label class="card l-file">📄 <span class="grow"><b>Choisir un fichier</b><br><span class="muted small">Liste partagée, tableau CSV ou texte</span></span><input type="file" multiple accept="${FILE_TYPES}" onchange="readFiles(this)"></label>`}`;
}
function preview() {
  const cards = toCards(readWords(draft.text), draft.swap), el = $('#l-prev');
  el.innerHTML = cards.length ? `<div class="card words"><div class="row l-prevhead"><b class="grow">${plural(cards.length, 'mot reconnu', 'mots reconnus')}</b><button class="ghost" onclick="draft.swap=!draft.swap;preview()">⇄ Inverser</button></div>
    ${cards.slice(0, 5).map(c => `<div class="w"><div class="grow"><div class="no">${esc(c.no)}</div><div class="muted small">${esc(c.fr)}</div></div></div>`).join('')}${cards.length > 5 ? `<div class="muted small l-more">et ${cards.length - 5} de plus</div>` : ''}</div>`
    : draft.text.trim() ? '<p class="small l-bad">Aucun mot reconnu : sépare le mot et sa traduction par « = », une virgule ou une tabulation.</p>' : '';
  $('#l-go').disabled = view.id ? !cards.length : draft.text.trim() && !cards.length;
}
function createDeck() {
  const cards = toCards(readWords(draft.text), draft.swap);
  let d = view.id && deckOf(view.id);
  if (d) d.cards.push(...cards.map(c => ({ id: uid(), ...c })));
  else d = newDeck(draft.name, '', cards);
  saveState(); draft = { name: '', text: '', swap: false };
  toast(cards.length ? plural(cards.length, 'mot ajouté', 'mots ajoutés') : 'Liste créée');
  go(cards.length ? { name: 'deck', id: d.id } : { name: 'edit', id: d.id });
}

// ───────── Modifier une liste, un mot
function editView() {
  const d = deckOf(view.id); if (!d) return '';
  return `${back({ name: 'deck', id: d.id }, 'Liste')}<h1>Modifier la liste</h1>
    <div class="row"><button class="card l-emoji" aria-label="Changer l'icône" onclick="const p=document.getElementById('l-icons');p.hidden=!p.hidden">${listIcon(d.emoji)}</button>
      <input class="l-in grow" aria-label="Nom de la liste" value="${esc(d.name)}" onchange="setDeck('name',this.value.trim()||'Ma liste')"></div>
    <div class="card l-icons" id="l-icons" hidden>${ICON_KEYS.filter(k => k !== '📁').map(k => `<button aria-label="Icône ${k}" onclick="setDeck('emoji','${k}');render()">${listIcon(k)}</button>`).join('')}</div>
    <div class="l-tools"><button class="card" onclick="go({name:'word',deck:'${d.id}'})"><span>＋</span>Un mot</button><button class="card" onclick="go({name:'new',id:'${d.id}'})"><span>≡</span>Plusieurs mots</button></div>
    ${d.cards.length ? `<h2>${plural(d.cards.length, 'mot', 'mots')}</h2><div class="card words">${d.cards.map(c => `<button class="w l-w" onclick="go({name:'word',deck:'${d.id}',id:'${c.id}'})"><span class="grow"><span class="no">${esc(c.no)}</span><br><span class="muted small">${esc(c.fr)}</span></span><span class="chev">›</span></button>`).join('')}</div>` : ''}
    <button class="ghost l-del" onclick="removeDeck('${d.id}')">Supprimer la liste</button>`;
}
function setDeck(k, v) { deckOf(view.id)[k] = v; saveState(); }
function forget(cards) { cards.forEach(c => { delete S.prog[c.id]; }); }
function removeDeck(id) {
  const d = deckOf(id);
  if (!confirm(`Supprimer « ${d.name} » et ses ${d.cards.length} mots ? Les progrès de cette liste seront perdus.`)) return;
  forget(d.cards); S.decks = S.decks.filter(x => x !== d); delete S.learn[id];
  if (PREFS.gDeck === id) { PREFS.gDeck = ''; savePrefs(); }
  saveState(); go({ name: 'home' });
}
function wordView() {
  const d = deckOf(view.deck), c = d && d.cards.find(c => c.id === view.id) || { no: '', fr: '', ex: '', exFr: '' };
  if (!d) return '';
  const f = (k, label, hint) => `<label class="l-lab">${label}<input class="l-in" id="w-${k}" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="${hint}" value="${esc(c[k])}"></label>`;
  return `${back({ name: 'edit', id: d.id }, 'Modifier')}<h1>${view.id ? 'Modifier le mot' : 'Nouveau mot'}</h1>
    ${f('no', 'Norvégien', 'et hus')}${f('fr', 'Français', 'une maison')}
    ${f('ex', 'Phrase d\'exemple (facultative)', 'Huset er veldig gammelt.')}${f('exFr', 'Sa traduction (facultative)', 'La maison est très vieille.')}
    <p class="muted small">La phrase et sa traduction servent à la dictée et aux jeux.</p>
    <button class="big-btn" onclick="saveWord()">Enregistrer</button>
    ${view.id ? '<button class="ghost l-del" onclick="removeWord()">Supprimer le mot</button>' : ''}`;
}
function saveWord() {
  const v = Object.fromEntries(['no', 'fr', 'ex', 'exFr'].map(k => [k, $('#w-' + k).value.trim()])), d = deckOf(view.deck);
  if (!v.no || !v.fr) return toast('Il faut le mot norvégien et sa traduction');
  const c = d.cards.find(c => c.id === view.id);
  if (c) Object.assign(c, v); else d.cards.push({ id: uid(), ...v });
  saveState(); toast(c ? 'Mot enregistré' : 'Mot ajouté');
  go(c ? { name: 'edit', id: d.id } : { name: 'word', deck: d.id });   // on enchaîne sur le mot suivant
}
function removeWord() {
  const d = deckOf(view.deck);
  if (!confirm('Supprimer ce mot ?')) return;
  forget(d.cards.filter(c => c.id === view.id)); d.cards = d.cards.filter(c => c.id !== view.id);
  saveState(); go({ name: 'edit', id: d.id });
}

// ───────── Réglages
const BUDDIES = [['illustration', 'leif', 'Leif'], ['astrid', 'astrid', 'Astrid'], ['sigrid', 'sigrid', 'Sigrid'], ['bjorn', 'bjorn', 'Bjørn']];
const norskVoice = () => speechSynthesis.getVoices().find(v => /^(nb|no|nn)/i.test(v.lang));
function settingsView() {
  const m = S.meta, v = norskVoice(), who = prefix();
  return `${back({ name: 'home' }, 'Accueil')}<h1>Réglages</h1>
    <h2>Compagnon</h2><div class="l-pick">${BUDDIES.map(([id, f, n]) => `<button class="card ${who === f ? 'on' : ''}" aria-pressed="${who === f}" onclick="setMeta('companion','${id}')"><img src="img/${f}-neutre.png" alt="">${n}</button>`).join('')}</div>
    <h2>Couleurs</h2><div class="l-pick l-colors">${Object.entries(THEMES).map(([id, c]) => `<button class="card ${m.theme === id ? 'on' : ''}" aria-pressed="${m.theme === id}" aria-label="Couleurs ${id}" onclick="setMeta('theme','${id}')">${c.map(x => `<i style="background:${x}"></i>`).join('')}</button>`).join('')}</div>
    <h2>Objectif</h2><div class="card row"><span class="grow"><b>${m.goal} mots</b> par jour</span><button class="g-step" aria-label="Moins" onclick="setMeta('goal',Math.max(5,S.meta.goal-5))">−</button><button class="g-step" aria-label="Plus" onclick="setMeta('goal',Math.min(200,S.meta.goal+5))">+</button></div>
    <h2>Voix</h2><div class="card row"><span class="grow small">${v ? `Voix norvégienne : <b>${esc(v.name)}</b>` : `Aucune voix norvégienne trouvée. ${isApple ? 'Réglages › Accessibilité › Contenu énoncé › Voix › Norvégien.' : 'Ajoute le norvégien dans les réglages de synthèse vocale de l\'appareil.'}`}<br><span class="muted">Si tu n'entends rien, désactive le mode silence.</span></span>${speakBtn('Hei! Nå lærer vi norsk sammen.')}</div>
    ${packsOf.size ? `<div class="card row l-gap"><span class="grow small"><b>Sons enregistrés</b><br><span class="muted">Tous les sons, pour écouter sans connexion : ${Math.round(packSize / 1e6)} Mo, plutôt en Wi-Fi.</span></span><button class="ghost" onclick="getAllVoices(this)">Télécharger</button></div>` : ''}
    <h2>Sauvegarde</h2><div class="card"><p class="small l-p">Tes listes et tes progrès restent sur cet appareil. La sauvegarde permet de les retrouver, ou de changer de téléphone.</p>
      <div class="actions"><button class="secondary" onclick="saveBackup()">Sauvegarder</button><label class="secondary l-btn">Reprendre<input type="file" accept=".json,application/json" onchange="readFiles(this)"></label></div>
      ${S.saved ? `<p class="muted small l-p">Dernière sauvegarde : ${new Date(S.saved + 'T12:00').toLocaleDateString('fr-CH')}</p>` : ''}</div>`;
}
function setMeta(k, v) { S.meta[k] = v; saveState(); render(); }
if (window.speechSynthesis) speechSynthesis.onvoiceschanged = () => { if (view.name === 'settings') render(); };

if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && view.name === 'home') render(); });
flushSoon();
render();
loadFamily();
