import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { RACINE } from '../commun/env.js';
import { config } from './lib/config.js';
import { executer, fermer, maintenant, noter, tous, transaction, un } from './lib/base.js';
import * as comptes from './lib/comptes.js';
import * as direct from './lib/direct.js';
import { ENTETES, Erreur, NOM_ETAT, cookie, email, ip, lireCorps, memeOrigine, repondre, texte } from './lib/http.js';
import * as reglages from './lib/reglages.js';
import { chiffrer, hacher, jeton, limiter } from './lib/securite.js';
import * as taches from './lib/taches.js';

const PUBLIC = path.join(RACINE, 'panel', 'public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png' };
const CLE_CFX = /^cfxk_[A-Za-z0-9]{8,64}_[A-Za-z0-9]{4,24}$/;

const routes = [];
function route(methode, chemin, acces, fn) {
  const noms = [];
  const forme = new RegExp(`^${chemin.replace(/:(\w+)/g, (_, n) => { noms.push(n); return '([A-Za-z0-9_-]{1,100})'; })}$`);
  routes.push({ methode, forme, noms, acces, fn });
}

function autoriser(acces, req, p) {
  if (acces === 'libre') return null;
  const c = comptes.lireSession(req);
  if (!c) throw new Erreur(401, 'Connectez-vous.');
  if (c.partielle) {
    if (acces === 'partiel') return c;
    throw new Erreur(401, 'Entrez votre code de double authentification.', { code: true });
  }
  if (acces === 'partiel' || acces === 'compte') return c;
  const equipe = c.equipe && c.totp_actif;
  if (c.equipe && !c.totp_actif) throw new Erreur(403, 'Activez d’abord la double authentification.', { double: true });
  if (acces === 'equipe') {
    if (!equipe) throw new Erreur(404, 'Page introuvable.');
    return c;
  }
  const role = un('SELECT role FROM acces WHERE compte = ? AND serveur = ?', c.id, p.id)?.role;
  if (!un('SELECT 1 AS x FROM serveurs WHERE id = ?', p.id) || (!role && !equipe)) throw new Erreur(404, 'Serveur introuvable.');
  c.role = equipe ? 'equipe' : role;
  if (acces === 'proprietaire' && c.role === 'gestionnaire') throw new Erreur(403, 'Seul le propriétaire du serveur peut faire cela.');
  return c;
}

route('GET', '/api/moi', 'partiel', ({ c }) => (c.partielle ? { code: true } : { compte: comptes.fiche(c) }));
route('GET', '/api/connexion', 'libre', () => ({ discord: Boolean(config.discord) }));
route('POST', '/api/connexion', 'libre', async ({ req, corps, res }) => {
  const r = await comptes.connexion(req, corps);
  res.setHeader('set-cookie', r.cookie);
  return { code: r.code };
});
route('POST', '/api/code', 'partiel', ({ c, corps, res }) => { res.setHeader('set-cookie', comptes.donnerCode(c, corps)); return {}; });
route('POST', '/api/deconnexion', 'partiel', ({ req, res }) => { res.setHeader('set-cookie', comptes.fermerSession(req)); return {}; });
route('POST', '/api/invitation/lire', 'libre', ({ req, corps }) => {
  if (!limiter(`invitation:${ip(req)}`, 20, 900)) throw new Erreur(429, 'Trop d’essais. Attendez 15 minutes.');
  const i = comptes.lireInvitation(corps.jeton);
  return { email: i.email, serveur: i.serveur_nom, equipe: Boolean(i.equipe), existe: Boolean(un('SELECT 1 AS x FROM comptes WHERE email = ?', i.email)) };
});
route('POST', '/api/invitation', 'libre', async ({ req, corps, res }) => {
  const r = await comptes.accepterInvitation(req, corps);
  res.setHeader('set-cookie', r.cookie);
  return { code: r.code };
});
route('POST', '/api/compte/nom', 'compte', ({ c, corps }) => { executer('UPDATE comptes SET nom = ? WHERE id = ?', texte(corps.nom, 'Nom', 60), c.id); return {}; });
route('POST', '/api/compte/mot-de-passe', 'compte', async ({ c, corps }) => { await comptes.changerMotDePasse(c, corps); return {}; });
route('POST', '/api/compte/double/preparer', 'compte', ({ c }) => comptes.preparerDouble(c));
route('POST', '/api/compte/double/activer', 'compte', ({ c, corps }) => { comptes.activerDouble(c, corps); return {}; });
route('POST', '/api/compte/double/retirer', 'compte', async ({ c, corps }) => { await comptes.retirerDouble(c, corps); return {}; });
route('POST', '/api/compte/discord/delier', 'compte', ({ c }) => { comptes.delierDiscord(c); return {}; });

const apercu = (s) => ({ id: s.id, nom: s.nom, role: s.role, etat: (({ marche, joignable, joueurs, max }) => ({ marche, joignable, joueurs: joueurs.length, max }))(direct.etatPublic(s.id)) });
route('GET', '/api/serveurs', 'compte', ({ c }) => ({
  serveurs: (c.equipe && c.totp_actif
    ? tous("SELECT id, nom, 'equipe' AS role FROM serveurs ORDER BY nom")
    : tous('SELECT s.id, s.nom, a.role FROM acces a JOIN serveurs s ON s.id = a.serveur WHERE a.compte = ? ORDER BY s.nom', c.id)).map(apercu),
}));
route('GET', '/api/serveurs/:id', 'serveur', ({ c, p }) => {
  const s = un('SELECT id, nom, cle_date FROM serveurs WHERE id = ?', p.id);
  return { id: s.id, nom: s.nom, role: c.role, cle: s.cle_date, version: reglages.numeroActuel(p.id), etat: direct.etatPublic(p.id) };
});
route('GET', '/api/serveurs/:id/reglages', 'serveur', ({ c, p }) => reglages.lire(p.id, c.role === 'equipe'));

function envoyer(serveur, r) {
  if (r.change) taches.lancer(serveur, 'panel', 'apply_config', {}, { interne: true, delai: 1 });
  return { numero: r.numero, change: r.change };
}
route('POST', '/api/serveurs/:id/reglages', 'serveur', ({ c, p, corps }) => envoyer(p.id, reglages.modifier(p.id, c.role === 'equipe', c.nom, corps.base, corps.changements)));
route('GET', '/api/serveurs/:id/versions', 'serveur', ({ p }) => ({ versions: reglages.versions(p.id) }));
route('POST', '/api/serveurs/:id/versions/:numero', 'serveur', ({ c, p }) => envoyer(p.id, reglages.revenir(p.id, c.role === 'equipe', c.nom, Number(p.numero))));

route('POST', '/api/serveurs/:id/actions/:action', 'serveur', async ({ c, p, corps }) => {
  if (!limiter(`action:${c.id}:${p.id}`, 60, 60)) throw new Erreur(429, 'Trop d’actions à la suite. Attendez une minute.');
  const r = await taches.lancer(p.id, c.nom, p.action, corps);
  if (r.ok === false) throw new Erreur(422, typeof r.resultat === 'string' ? r.resultat : 'L’action a échoué.');
  return r;
});
route('GET', '/api/serveurs/:id/historique', 'serveur', ({ p }) => ({ lignes: tous('SELECT id, auteur, action, details, resultat, cree FROM journal WHERE serveur = ? ORDER BY id DESC LIMIT 300', p.id) }));
route('GET', '/api/serveurs/:id/direct', 'serveur', ({ p, req, res }) => {
  direct.ouvrir(p.id, req, res, () => { try { return Boolean(autoriser('serveur', req, p)); } catch { return false; } }, ENTETES);
  return direct;
});

route('POST', '/api/serveurs/:id/cle', 'proprietaire', ({ c, p, corps }) => {
  const cle = typeof corps.cle === 'string' ? corps.cle.trim() : '';
  if (!CLE_CFX.test(cle)) throw new Erreur(400, 'Cette clé n’a pas la bonne forme. Une clé Cfx.re commence par « cfxk_ ».');
  executer('UPDATE serveurs SET cle = ?, cle_date = ? WHERE id = ?', chiffrer(cle, `cle:${p.id}`), maintenant(), p.id);
  noter(p.id, c.nom, 'clé Cfx.re enregistrée');
  return { cle: maintenant() };
});
route('POST', '/api/serveurs/:id/cle/retirer', 'proprietaire', ({ c, p }) => {
  executer('UPDATE serveurs SET cle = NULL, cle_date = NULL WHERE id = ?', p.id);
  noter(p.id, c.nom, 'clé Cfx.re retirée');
  return {};
});

route('GET', '/api/serveurs/:id/acces', 'proprietaire', ({ p }) => ({
  membres: tous('SELECT c.id, c.nom, c.email, a.role, c.vu, c.totp_actif AS double FROM acces a JOIN comptes c ON c.id = a.compte WHERE a.serveur = ? ORDER BY a.role DESC, c.nom', p.id),
  invitations: tous('SELECT email, role, expire FROM invitations WHERE serveur = ? AND expire > ? ORDER BY email', p.id, maintenant()),
}));
route('POST', '/api/serveurs/:id/acces', 'proprietaire', ({ c, p, corps }) => {
  const role = c.role === 'equipe' && corps.role === 'proprietaire' ? 'proprietaire' : 'gestionnaire';
  const adresse = email(corps.email);
  if (!limiter(`inviter:${c.id}`, 20, 3600)) throw new Erreur(429, 'Trop d’invitations. Attendez une heure.');
  const lien = comptes.inviter({ adresse, serveur: p.id, role, auteur: c.id });
  noter(p.id, c.nom, 'invitation', `${adresse}, ${role}`);
  return { lien };
});
route('POST', '/api/serveurs/:id/acces/retirer', 'proprietaire', ({ c, p, corps }) => {
  if (corps.email) {
    executer('DELETE FROM invitations WHERE serveur = ? AND email = ?', p.id, email(corps.email));
    return {};
  }
  const m = un('SELECT c.id, c.nom, a.role FROM acces a JOIN comptes c ON c.id = a.compte WHERE a.serveur = ? AND a.compte = ?', p.id, Number(corps.compte));
  if (!m) throw new Erreur(404, 'Cette personne n’a pas accès au serveur.');
  if (m.role === 'proprietaire' && c.role !== 'equipe') throw new Erreur(403, 'Seule l’équipe Joqer peut retirer un propriétaire.');
  executer('DELETE FROM acces WHERE serveur = ? AND compte = ?', p.id, m.id);
  noter(p.id, c.nom, 'accès retiré', m.nom);
  return {};
});

route('GET', '/api/equipe', 'equipe', () => ({
  serveurs: tous('SELECT s.id, s.nom, s.cree, s.cle_date, a.nom AS agent, a.vu AS agent_vu, (SELECT group_concat(c.nom, \', \') FROM acces x JOIN comptes c ON c.id = x.compte WHERE x.serveur = s.id AND x.role = \'proprietaire\') AS proprietaire FROM serveurs s LEFT JOIN agents a ON a.id = s.agent ORDER BY s.nom').map((s) => ({ ...s, ...apercu(s) })),
  agents: tous('SELECT id, nom, vu FROM agents ORDER BY nom'),
  comptes: comptes.listeComptes(),
  journal: tous('SELECT j.id, j.auteur, j.action, j.details, j.resultat, j.cree, s.nom AS serveur FROM journal j LEFT JOIN serveurs s ON s.id = j.serveur ORDER BY j.id DESC LIMIT 300'),
}));
route('POST', '/api/equipe/serveurs', 'equipe', ({ c, corps }) => {
  const nom = texte(corps.nom, 'Nom du serveur', 60);
  const agent = un('SELECT id FROM agents WHERE id = ?', Number(corps.agent));
  if (!agent) throw new Erreur(400, 'Choisissez une machine.');
  const id = randomUUID();
  executer('INSERT INTO serveurs (id, nom, agent, cree) VALUES (?, ?, ?, ?)', id, nom, agent.id, maintenant());
  noter(id, c.nom, 'serveur créé', nom);
  return { id };
});
route('POST', '/api/equipe/serveurs/:id/nom', 'equipe', ({ c, p, corps }) => {
  const nom = texte(corps.nom, 'Nom du serveur', 60);
  if (!executer('UPDATE serveurs SET nom = ? WHERE id = ?', nom, p.id).changes) throw new Erreur(404, 'Serveur introuvable.');
  noter(p.id, c.nom, 'serveur renommé', nom);
  return {};
});
route('POST', '/api/equipe/agents', 'equipe', ({ c, corps }) => {
  const nom = texte(corps.nom, 'Nom de la machine', 60);
  if (un('SELECT 1 AS x FROM agents WHERE nom = ?', nom)) throw new Erreur(400, 'Une machine porte déjà ce nom.');
  const j = jeton(48);
  executer('INSERT INTO agents (nom, jeton) VALUES (?, ?)', nom, hacher(j));
  noter(null, c.nom, 'machine ajoutée', nom);
  return { jeton: j };
});
route('POST', '/api/equipe/inviter', 'equipe', ({ c, corps }) => {
  const adresse = email(corps.email);
  noter(null, c.nom, 'invitation dans l’équipe', adresse);
  return { lien: comptes.inviter({ adresse, equipe: true, auteur: c.id }) };
});
route('POST', '/api/equipe/comptes/:compte', 'equipe', ({ c, p, corps }) => {
  const cible = un('SELECT id, nom FROM comptes WHERE id = ?', Number(p.compte));
  if (!cible) throw new Erreur(404, 'Compte introuvable.');
  if (cible.id === c.id) throw new Erreur(400, 'Vous ne pouvez pas fermer votre propre compte.');
  const actif = corps.actif === true;
  transaction(() => {
    executer('UPDATE comptes SET actif = ? WHERE id = ?', actif ? 1 : 0, cible.id);
    if (!actif) executer('DELETE FROM sessions WHERE compte = ?', cible.id);
  });
  noter(null, c.nom, actif ? 'compte rouvert' : 'compte fermé', cible.nom);
  return {};
});

async function page(chemin, res) {
  const fichier = chemin === '/' ? '/index.html' : chemin;
  const complet = fichier === '/js/schema.js' ? path.join(RACINE, 'commun', 'schema.js') : path.join(PUBLIC, path.normalize(fichier));
  const type = TYPES[path.extname(complet)];
  if (!type || (!complet.startsWith(PUBLIC + path.sep) && fichier !== '/js/schema.js')) throw new Erreur(404, 'Page introuvable.');
  let contenu;
  try { contenu = await readFile(complet); } catch { throw new Erreur(404, 'Page introuvable.'); }
  res.writeHead(200, { ...ENTETES, 'content-type': type, 'cache-control': fichier.startsWith('/polices/') ? 'public, max-age=604800' : 'no-cache' });
  res.end(contenu);
}

async function traiter(req, res) {
  const url = new URL(req.url, 'http://panel');
  let chemin;
  try { chemin = decodeURIComponent(url.pathname); } catch { throw new Erreur(400, 'Adresse incorrecte.'); }

  if (chemin.startsWith('/agent/')) {
    if (req.method !== 'POST') throw new Erreur(405, 'Méthode refusée.');
    const agent = taches.lireAgent(req);
    const corps = await lireCorps(req, 6 * 1024 * 1024);
    if (chemin === '/agent/attendre') return repondre(res, 200, await taches.attendre(agent, req));
    if (chemin === '/agent/envoyer') return repondre(res, 200, taches.recevoir(agent, corps));
    throw new Erreur(404, 'Page introuvable.');
  }
  if (req.method === 'GET' && chemin === '/connexion/discord') {
    const d = comptes.versDiscord();
    res.writeHead(302, { ...ENTETES, location: d.adresse, 'set-cookie': d.cookie });
    return res.end();
  }
  if (req.method === 'GET' && chemin === '/connexion/discord/retour') {
    const r = await comptes.retourDiscord(req, url);
    res.writeHead(302, { ...ENTETES, location: r.vers, 'set-cookie': [cookie(NOM_ETAT, '', 0), ...(r.cookie ? [r.cookie] : [])] });
    return res.end();
  }
  if (!chemin.startsWith('/api/')) {
    if (req.method !== 'GET' && req.method !== 'HEAD') throw new Erreur(405, 'Méthode refusée.');
    return page(chemin, res);
  }
  for (const r of routes) {
    const m = r.methode === req.method && r.forme.exec(chemin);
    if (!m) continue;
    if (req.method !== 'GET' && !memeOrigine(req)) throw new Erreur(403, 'Demande refusée : elle ne vient pas du panel.');
    const p = Object.fromEntries(r.noms.map((n, i) => [n, m[i + 1]]));
    const c = autoriser(r.acces, req, p);
    const corps = req.method === 'GET' ? null : await lireCorps(req);
    const resultat = await r.fn({ req, res, c, p, corps });
    return resultat === direct ? undefined : repondre(res, 200, resultat);
  }
  throw new Erreur(404, 'Page introuvable.');
}

export const serveur = createServer((req, res) => {
  traiter(req, res).catch((e) => {
    if (res.headersSent) return res.end();
    if (e instanceof Erreur) return repondre(res, e.statut, { erreur: e.message, ...e.plus });
    console.error(`[panel] ${req.method} ${String(req.url).split('?')[0]} :`, e);
    return repondre(res, 500, { erreur: 'Le panel a rencontré une erreur. Réessayez.' });
  });
});
serveur.requestTimeout = 60000;
serveur.headersTimeout = 15000;

const menage = setInterval(() => {
  taches.balayer();
  executer('DELETE FROM sessions WHERE expire < ?', maintenant());
}, 10000);

export function arreter() {
  clearInterval(menage);
  serveur.close();
  serveur.closeAllConnections();
  fermer();
}
serveur.listen(config.port, config.ecoute, () => console.log(`Panel Joqer : ${config.adresse}`));
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => { arreter(); process.exit(0); });
