import { readFileSync } from 'node:fs';
import path from 'node:path';
import { RACINE, lireEnv } from '../commun/env.js';
import { filtrer, temoin } from '../commun/filtre.js';
import { Pont } from './lib/pont.js';
import { Processus } from './lib/processus.js';
import { ecrireReglages, lireSchema, versionEcrite } from './lib/reglages.js';
import { lister, sauvegarder } from './lib/sauvegarde.js';

const FICHIER = process.env.JOQER_AGENT || path.join(RACINE, 'agent', 'agent.json');
const env = { ...lireEnv(process.env.JOQER_ENV || path.join(RACINE, '.env')), ...process.env };
const cleSauvegarde = Buffer.from(env.AGENT_CLE_SAUVEGARDE || '', 'base64');
const dossierSauvegardes = env.AGENT_SAUVEGARDES || path.join(RACINE, 'sauvegardes');
const FILE_MAX = 2000;
const attendreMs = (ms) => new Promise((r) => { setTimeout(r, ms); });

let reglage;
try { reglage = JSON.parse(readFileSync(FICHIER, 'utf8')); } catch { console.error('agent/agent.json manque ou est illisible. Lancez « npm run installer ».'); process.exit(1); }
const panel = new URL(reglage.panel);
if (panel.protocol !== 'https:' && !['localhost', '127.0.0.1', '[::1]'].includes(panel.hostname)) {
  console.error('L’adresse du panel doit commencer par https://');
  process.exit(1);
}

const serveurs = new Map();
const pont = new Pont([]);
let port = 0;

function ajouter(s) {
  const e = { id: s.id, base: s.base, dossier: path.join(dossierSauvegardes, s.id), console: [], journal: [], alertes: 0, schema: true, sauvegardes: [], heures: s.sauvegardeHeures ?? 24, enSauvegarde: false, occupe: Promise.resolve() };
  e.processus = new Processus(s, {
    port,
    surLigne(ligne) {
      if (temoin(ligne, s.temoins ?? [])) { e.alertes += 1; return; }
      const texte = filtrer(ligne);
      if (!texte) return;
      e.console.push({ t: Math.floor(Date.now() / 1000), texte });
      if (e.console.length > FILE_MAX) e.console.shift();
    },
  });
  pont.serveurs.push({
    processus: e.processus,
    surEchange(corps) {
      for (const l of Array.isArray(corps.journal) ? corps.journal : []) {
        if (temoin(`${l.acteur} ${l.texte}`, s.temoins ?? [])) { e.alertes += 1; continue; }
        e.journal.push({ t: l.t, module: filtrer(l.module), acteur: filtrer(l.acteur), texte: filtrer(l.texte) });
      }
      if (e.journal.length > FILE_MAX) e.journal.splice(0, e.journal.length - FILE_MAX);
    },
  });
  serveurs.set(s.id, e);
}

async function demander(chemin, corps, delai) {
  const r = await fetch(new URL(chemin, panel), { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${reglage.jeton}` }, body: JSON.stringify(corps), signal: AbortSignal.timeout(delai), redirect: 'error' });
  if (!r.ok) throw new Error(r.status === 401 ? 'le panel ne reconnaît pas cet agent' : `le panel a répondu ${r.status}`);
  return r.json();
}

async function copier(e) {
  if (e.enSauvegarde) throw new Error('une sauvegarde est déjà en cours');
  e.enSauvegarde = true;
  try {
    const nom = await sauvegarder(e.base, e.dossier, cleSauvegarde);
    e.sauvegardes = await lister(e.dossier);
    return nom;
  } finally { e.enSauvegarde = false; }
}

async function arreter(e) {
  if (pont.present(e.id) && e.processus.marche === 'enligne') await pont.agir(e.id, 'sauvegarder', { auteur: 'agent, avant arrêt' });
  await e.processus.arreter();
  pont.lien(e.id).vu = 0;
}

async function demarrer(e, d) {
  await e.processus.demarrer(d);
  e.schema = true;
}

const ACTIONS = {
  start: demarrer,
  async stop(e) {
    if (!e.processus.enfant && e.processus.marche !== 'panne') throw new Error('le serveur est déjà arrêté');
    await arreter(e);
  },
  async restart(e, d) {
    await arreter(e);
    await demarrer(e, d);
  },
  apply_config: (e, d) => ecrireReglages(e.base, d.reglages).then((v) => `version ${v}`),
  backup: copier,
};
const PAR_LE_PONT = new Set(['sauvegarder', 'annonce', 'expulser', 'bannir', 'debannir', 'rang', 'membres', 'bans', 'rechercher']);

const resultats = [];
let presser = () => {};
async function executer(t) {
  const e = serveurs.get(t.serveur);
  let r;
  try {
    if (!e) throw new Error('ce serveur n’est pas sur cette machine');
    if (PAR_LE_PONT.has(t.action)) r = await pont.agir(e.id, t.action, t.donnees);
    else if (Object.hasOwn(ACTIONS, t.action)) {
      const suite = e.occupe.then(() => ACTIONS[t.action](e, t.donnees));
      e.occupe = suite.catch(() => {});
      r = { ok: true, resultat: (await suite) ?? null };
    } else throw new Error('action refusée par l’agent');
  } catch (erreur) { r = { ok: false, resultat: erreur.message }; }
  resultats.push({ id: t.id, ...r });
  presser();
}

const etat = (e) => {
  const present = pont.present(e.id);
  const jeu = present ? pont.lien(e.id).etat : null;
  return { marche: e.processus.marche, depuis: e.processus.depuis, lien: present, joueurs: jeu?.joueurs ?? [], max: jeu?.max ?? 0, reglages: jeu?.reglages ?? 0, refus: jeu?.refus ?? [], ecrits: versionEcrite(e.base), sauvegardes: e.sauvegardes };
};

let coupure = false;
async function envoyer() {
  const partis = resultats.splice(0);
  const envoi = {};
  const pris = [];
  for (const e of serveurs.values()) {
    const lot = { console: e.console.splice(0, 500), journal: e.journal.splice(0, 500), alertes: e.alertes };
    e.alertes = 0;
    const avecSchema = e.schema;
    e.schema = false;
    pris.push([e, lot, avecSchema]);
    envoi[e.id] = { etat: etat(e), ...lot, ...(avecSchema ? { schema: lireSchema(e.base) } : {}) };
  }
  try {
    const r = await demander('/agent/envoyer', { serveurs: envoi, resultats: partis }, 20000);
    for (const id of r.schemas) if (serveurs.has(id)) serveurs.get(id).schema = true;
    if (coupure) console.log('[agent] panel de nouveau joignable');
    coupure = false;
  } catch (erreur) {
    resultats.unshift(...partis);
    for (const [e, lot, avecSchema] of pris) {
      e.schema ||= avecSchema;
      e.console.unshift(...lot.console);
      e.journal.unshift(...lot.journal);
      e.alertes += lot.alertes;
    }
    if (!coupure) console.error(`[agent] ${erreur.message}, nouvel essai…`);
    coupure = true;
    await attendreMs(4000);
  }
}
async function boucleEnvoi() {
  for (;;) {
    await envoyer();
    await Promise.race([attendreMs(2000), new Promise((r) => { presser = r; })]);
  }
}
async function boucleOrdres() {
  for (;;) {
    try {
      const { taches } = await demander('/agent/attendre', {}, 40000);
      for (const t of taches) executer(t);
    } catch { await attendreMs(5000); }
  }
}
async function boucleSauvegardes() {
  for (;;) {
    for (const e of serveurs.values()) {
      const age = Date.now() / 1000 - (e.sauvegardes[0]?.date ?? 0);
      if (e.heures > 0 && age > e.heures * 3600 && e.processus.marche === 'enligne') {
        await copier(e).catch((erreur) => e.processus.surLigne(`[agent] sauvegarde impossible : ${erreur.message}`));
      }
    }
    await attendreMs(10 * 60000);
  }
}

port = await pont.ecouter(reglage.pont ?? 30189).catch(() => { console.error('[agent] le port du lien est déjà pris : un autre agent tourne peut-être.'); process.exit(1); });
for (const s of reglage.serveurs) ajouter(s);
for (const e of serveurs.values()) e.sauvegardes = await lister(e.dossier);
console.log(`Agent Joqer : ${serveurs.size} serveur(s), panel ${panel.origin}`);

let fermeture = false;
async function quitter() {
  if (fermeture) return;
  fermeture = true;
  console.log('[agent] arrêt des serveurs…');
  await Promise.all([...serveurs.values()].map((e) => arreter(e).catch(() => {})));
  await envoyer().catch(() => {});
  process.exit(0);
}
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, quitter);
process.stdin.on('data', (d) => { if (String(d).trim() === 'quitter') quitter(); });
process.stdin.unref?.();

boucleEnvoi();
boucleOrdres();
boucleSauvegardes();
