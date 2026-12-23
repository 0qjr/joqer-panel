import { filtrer } from '../../commun/filtre.js';
import { executer, maintenant, noter, tous, un } from './base.js';
import { joignable, recevoirEtat, recevoirJournal, recevoirLignes, vue } from './direct.js';
import { Erreur, texte } from './http.js';
import { pourAgent, recevoirSchema } from './reglages.js';
import { dechiffrer, hacher } from './securite.js';

const ATTENTE_MAX = 60;
const REPONSE_MAX = 300;
const RANGS = ['user', 'helper', 'moderator', 'admin', 'owner'];

const compte = (c) => {
  if (typeof c.compte !== 'string' || !/^license:[0-9a-f]{1,56}$/.test(c.compte)) throw new Erreur(400, 'Joueur inconnu.');
  return { compte: c.compte };
};
const facultatif = (v, nom, max) => (v ? texte(v, nom, max) : undefined);

const ACTIONS = {
  start: { nom: 'démarrage' },
  stop: { nom: 'arrêt' },
  restart: { nom: 'redémarrage' },
  apply_config: { nom: 'envoi des réglages', interne: true },
  backup: { nom: 'sauvegarde de la base de données' },
  sauvegarder: { nom: 'sauvegarde des joueurs', lien: true },
  annonce: { nom: 'annonce', lien: true, lire: (c) => ({ texte: texte(c.texte, 'Message', 300) }), details: (d) => d.texte },
  expulser: { nom: 'expulsion', lien: true, lire: (c) => ({ ...compte(c), nom: facultatif(c.nom, 'Nom', 64), motif: texte(c.motif, 'Motif', 200) }), details: (d) => `${d.nom ?? d.compte}, motif : ${d.motif}` },
  bannir: {
    nom: 'bannissement', lien: true, details: (d) => `${d.nom ?? d.compte}, ${d.heures ? `${d.heures} h` : 'définitif'}, motif : ${d.motif}`,
    lire(c) {
      if (!Number.isInteger(c.heures) || c.heures < 0 || c.heures > 87600) throw new Erreur(400, 'Durée : entre 0 et 87 600 heures.');
      return { ...compte(c), nom: facultatif(c.nom, 'Nom', 64), motif: texte(c.motif, 'Motif', 200), heures: c.heures };
    },
  },
  debannir: { nom: 'débannissement', lien: true, lire: (c) => ({ ...compte(c), nom: facultatif(c.nom, 'Nom', 64) }), details: (d) => d.nom ?? d.compte },
  rang: {
    nom: 'changement de rang', lien: true, details: (d) => `${d.nom ?? d.compte} : ${d.rang}`,
    lire(c) {
      if (!RANGS.includes(c.rang)) throw new Erreur(400, 'Rang inconnu.');
      return { ...compte(c), nom: facultatif(c.nom, 'Nom', 64), rang: c.rang };
    },
  },
  membres: { nom: 'liste du staff', lien: true, lecture: true },
  bans: { nom: 'liste des bannis', lien: true, lecture: true },
  rechercher: { nom: 'recherche', lien: true, lecture: true, lire: (c) => ({ texte: texte(c.texte, 'Nom du joueur', 64) }) },
};
const connue = (nom) => (typeof nom === 'string' && Object.hasOwn(ACTIONS, nom) ? ACTIONS[nom] : null);

const attentes = new Map();
const agents = new Map();

function reveiller(serveur) {
  const ligne = un('SELECT agent FROM serveurs WHERE id = ?', serveur);
  agents.get(ligne?.agent)?.();
}
function finir(id, ok, resultat) {
  const t = un('SELECT * FROM taches WHERE id = ?', id);
  if (!t) return;
  executer('DELETE FROM taches WHERE id = ?', id);
  if (t.journal) executer('UPDATE journal SET resultat = ? WHERE id = ?', ok ? 'fait' : `échec : ${typeof resultat === 'string' ? resultat : 'raison inconnue'}`, t.journal);
  attentes.get(id)?.({ ok, resultat });
  attentes.delete(id);
}

export function lancer(serveur, auteur, nom, corps = {}, { interne = false, delai = 25 } = {}) {
  const action = connue(nom);
  if (!action || (action.interne && !interne)) throw new Erreur(400, 'Action inconnue.');
  const donnees = action.lire ? action.lire(corps) : {};
  const etat = vue(serveur).etat;
  if (!joignable(serveur) && !interne) throw new Erreur(503, 'La machine du serveur ne répond pas. Réessayez dans une minute, puis prévenez l’équipe Joqer.');
  if (action.lien && !etat?.lien) throw new Erreur(409, 'Le serveur doit être en ligne pour cette action.');
  if (un('SELECT count(*) AS n FROM taches WHERE serveur = ?', serveur).n >= 50) throw new Erreur(429, 'Trop d’actions en attente. Patientez un instant.');
  if (nom === 'apply_config') executer("DELETE FROM taches WHERE serveur = ? AND action = 'apply_config' AND statut = 'attente'", serveur);
  const journal = action.lecture || interne ? null : noter(serveur, auteur, action.nom, action.details?.(donnees) ?? '', 'en cours');
  const id = Number(executer('INSERT INTO taches (serveur, action, donnees, auteur, journal, cree) VALUES (?, ?, ?, ?, ?, ?)', serveur, nom, JSON.stringify(donnees), auteur, journal, maintenant()).lastInsertRowid);
  const reponse = new Promise((resoudre) => {
    const minuterie = setTimeout(() => { attentes.delete(id); resoudre({ enCours: true }); }, delai * 1000);
    attentes.set(id, (r) => { clearTimeout(minuterie); resoudre(r); });
  });
  reveiller(serveur);
  return reponse;
}

function secretsDemarrage(serveur) {
  const s = un('SELECT cle FROM serveurs WHERE id = ?', serveur);
  return { cle: s?.cle ? dechiffrer(s.cle, `cle:${serveur}`) : null, reglages: pourAgent(serveur) };
}
function prendre(agent) {
  const lignes = tous("SELECT t.* FROM taches t JOIN serveurs s ON s.id = t.serveur WHERE s.agent = ? AND t.statut = 'attente' ORDER BY t.id LIMIT 20", agent.id);
  return lignes.map((t) => {
    executer("UPDATE taches SET statut = 'envoyee', cree = ? WHERE id = ?", maintenant(), t.id);
    const donnees = JSON.parse(t.donnees);
    if (t.action === 'start' || t.action === 'restart') Object.assign(donnees, secretsDemarrage(t.serveur));
    if (t.action === 'apply_config') donnees.reglages = pourAgent(t.serveur);
    if (connue(t.action)?.lien) donnees.auteur = t.auteur;
    return { id: t.id, serveur: t.serveur, action: t.action, donnees };
  });
}

export function lireAgent(req) {
  const m = /^Bearer ([A-Za-z0-9_-]{40,100})$/.exec(req.headers.authorization || '');
  const agent = m && un('SELECT * FROM agents WHERE jeton = ?', hacher(m[1]));
  if (!agent) throw new Erreur(401, 'Agent inconnu.');
  executer('UPDATE agents SET vu = ? WHERE id = ?', maintenant(), agent.id);
  return agent;
}

export function attendre(agent, req) {
  const pretes = prendre(agent);
  if (pretes.length) return Promise.resolve({ taches: pretes });
  return new Promise((resoudre) => {
    let fini = false;
    const repondre = (avec) => {
      if (fini) return;
      fini = true;
      clearTimeout(minuterie);
      if (agents.get(agent.id) === reveil) agents.delete(agent.id);
      resoudre({ taches: avec ? prendre(agent) : [] });
    };
    const reveil = () => repondre(true);
    const minuterie = setTimeout(() => repondre(false), 25000);
    agents.get(agent.id)?.();
    agents.set(agent.id, reveil);
    req.socket.once('close', () => repondre(false));
  });
}

export function recevoir(agent, corps) {
  const miens = new Set(tous('SELECT id FROM serveurs WHERE agent = ?', agent.id).map((s) => s.id));
  const demandes = [];
  for (const [id, s] of Object.entries(corps.serveurs && typeof corps.serveurs === 'object' ? corps.serveurs : {})) {
    if (!miens.has(id) || !s || typeof s !== 'object') continue;
    if (s.etat) recevoirEtat(id, s.etat);
    if (Array.isArray(s.console)) recevoirLignes(id, s.console);
    if (Array.isArray(s.journal)) recevoirJournal(id, s.journal);
    if (s.schema) recevoirSchema(id, s.schema);
    else if (!un('SELECT 1 AS x FROM serveurs WHERE id = ? AND schema IS NOT NULL', id)) demandes.push(id);
    if (Number.isInteger(s.alertes) && s.alertes > 0) noter(id, 'agent', 'ligne retenue', 'Une phrase témoin de la base allait sortir dans la console.', 'à vérifier par l’équipe');
  }
  for (const r of Array.isArray(corps.resultats) ? corps.resultats : []) {
    const t = Number.isInteger(r?.id) && un('SELECT serveur FROM taches WHERE id = ?', r.id);
    if (t && miens.has(t.serveur)) finir(r.id, r.ok === true, typeof r.resultat === 'string' ? filtrer(r.resultat) : r.resultat ?? null);
  }
  return { schemas: demandes };
}

export function balayer() {
  for (const t of tous("SELECT id, statut FROM taches WHERE (statut = 'attente' AND cree < ?) OR cree < ?", maintenant() - ATTENTE_MAX, maintenant() - REPONSE_MAX)) {
    finir(t.id, false, t.statut === 'attente' ? 'la machine du serveur ne répond pas' : 'aucune réponse après cinq minutes');
  }
}
