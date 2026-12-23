import { config } from './config.js';
import { un, tous, executer, transaction, maintenant, noter } from './base.js';
import { Erreur, NOM_ETAT, NOM_SESSION, cookie, cookies, email, ip, texte } from './http.js';
import { chiffrer, dechiffrer, hacher, hacherMotDePasse, jeton, limiter, nouvelleCleTotp, oublier, verifierMotDePasse, verifierTotp } from './securite.js';

const DUREE = 7 * 86400;
const DUREE_CODE = 600;
const DUREE_INVITATION = 7 * 86400;

export function motDePasse(v) {
  if (typeof v !== 'string' || v.length < 10) throw new Erreur(400, 'Mot de passe : 10 caractères au minimum.');
  if (v.length > 200) throw new Erreur(400, 'Mot de passe : 200 caractères au maximum.');
  return v;
}

function ouvrirSession(compte, complete) {
  const j = jeton();
  const duree = complete ? DUREE : DUREE_CODE;
  executer('INSERT INTO sessions (jeton, compte, complete, cree, expire) VALUES (?, ?, ?, ?, ?)', hacher(j), compte.id, complete ? 1 : 0, maintenant(), maintenant() + duree);
  if (complete) executer('UPDATE comptes SET vu = ? WHERE id = ?', maintenant(), compte.id);
  return cookie(NOM_SESSION, j, duree);
}

export function lireSession(req) {
  const j = cookies(req)[NOM_SESSION];
  if (!j || j.length > 100) return null;
  const s = un('SELECT s.jeton, s.complete, c.* FROM sessions s JOIN comptes c ON c.id = s.compte WHERE s.jeton = ? AND s.expire > ? AND c.actif = 1', hacher(j), maintenant());
  return s ? { ...s, partielle: !s.complete } : null;
}
export const fermerSession = (req) => {
  const j = cookies(req)[NOM_SESSION];
  if (j) executer('DELETE FROM sessions WHERE jeton = ?', hacher(j));
  return cookie(NOM_SESSION, '', 0);
};
const fermerAutres = (compte) => executer('DELETE FROM sessions WHERE compte = ? AND jeton <> ?', compte.id, compte.jeton);

export const fiche = (c) => ({
  id: c.id, nom: c.nom, email: c.email, equipe: Boolean(c.equipe), double: Boolean(c.totp_actif), discord: c.discord ? c.discord_nom || 'lié' : null,
  motDePasse: Boolean(c.mot_de_passe), discordPossible: Boolean(config.discord),
});

export async function connexion(req, corps) {
  const adresse = email(corps.email);
  if (!limiter(`ip:${ip(req)}`, 30, 900) || !limiter(`compte:${adresse}`, 8, 900)) throw new Erreur(429, 'Trop d’essais. Attendez 15 minutes.');
  const compte = un('SELECT * FROM comptes WHERE email = ? AND actif = 1', adresse);
  const bon = await verifierMotDePasse(String(corps.motDePasse ?? '').slice(0, 200), compte?.mot_de_passe);
  if (!bon) {
    noter(null, adresse, 'connexion', '', 'refusée');
    throw new Erreur(401, 'Adresse e-mail ou mot de passe incorrect.');
  }
  oublier(`compte:${adresse}`);
  const complete = !compte.totp_actif;
  if (complete) noter(null, compte.nom, 'connexion', '', 'réussie');
  return { cookie: ouvrirSession(compte, complete), code: !complete };
}

function controlerCode(compte, code) {
  if (!limiter(`code:${compte.id}`, 6, 900)) throw new Erreur(429, 'Trop d’essais. Attendez 15 minutes.');
  const periode = compte.totp ? verifierTotp(dechiffrer(compte.totp, `totp:${compte.id}`), String(code ?? '').replace(/\s/g, ''), compte.totp_dernier) : 0;
  if (!periode) throw new Erreur(400, 'Ce code est incorrect ou déjà utilisé. Attendez le suivant.');
  executer('UPDATE comptes SET totp_dernier = ? WHERE id = ?', periode, compte.id);
  oublier(`code:${compte.id}`);
}
export function donnerCode(compte, corps) {
  controlerCode(compte, corps.code);
  executer('DELETE FROM sessions WHERE jeton = ?', compte.jeton);
  noter(null, compte.nom, 'connexion', 'avec un code', 'réussie');
  return ouvrirSession(compte, true);
}

export function preparerDouble(compte) {
  if (compte.totp_actif) throw new Erreur(400, 'La double authentification est déjà active.');
  const cle = nouvelleCleTotp();
  executer('UPDATE comptes SET totp = ?, totp_dernier = 0 WHERE id = ?', chiffrer(cle, `totp:${compte.id}`), compte.id);
  return { cle: cle.match(/.{4}/g).join(' '), lien: `otpauth://totp/Joqer:${encodeURIComponent(compte.email)}?secret=${cle}&issuer=Joqer` };
}
export function activerDouble(compte, corps) {
  if (compte.totp_actif) throw new Erreur(400, 'La double authentification est déjà active.');
  controlerCode(compte, corps.code);
  executer('UPDATE comptes SET totp_actif = 1 WHERE id = ?', compte.id);
  fermerAutres(compte);
  noter(null, compte.nom, 'double authentification activée');
}
export async function retirerDouble(compte, corps) {
  if (compte.equipe) throw new Erreur(403, 'L’équipe Joqer garde toujours la double authentification.');
  controlerCode(compte, corps.code);
  executer('UPDATE comptes SET totp = NULL, totp_actif = 0 WHERE id = ?', compte.id);
  noter(null, compte.nom, 'double authentification retirée');
}

export async function changerMotDePasse(compte, corps) {
  if (!limiter(`mdp:${compte.id}`, 8, 900)) throw new Erreur(429, 'Trop d’essais. Attendez 15 minutes.');
  if (compte.mot_de_passe && !await verifierMotDePasse(String(corps.ancien ?? '').slice(0, 200), compte.mot_de_passe)) throw new Erreur(400, 'Le mot de passe actuel est incorrect.');
  executer('UPDATE comptes SET mot_de_passe = ? WHERE id = ?', await hacherMotDePasse(motDePasse(corps.nouveau)), compte.id);
  fermerAutres(compte);
  noter(null, compte.nom, 'mot de passe changé');
}

export function inviter({ adresse, equipe = false, serveur = null, role = null, auteur = null }) {
  const j = jeton();
  transaction(() => {
    executer('DELETE FROM invitations WHERE expire < ?', maintenant());
    executer('DELETE FROM invitations WHERE email = ? AND serveur IS ?', adresse, serveur);
    executer('INSERT INTO invitations (jeton, email, equipe, serveur, role, auteur, expire) VALUES (?, ?, ?, ?, ?, ?, ?)', hacher(j), adresse, equipe ? 1 : 0, serveur, role, auteur, maintenant() + DUREE_INVITATION);
  });
  return `${config.adresse}/#/invitation/${j}`;
}
export function lireInvitation(j) {
  const i = typeof j === 'string' && j.length < 100 && un('SELECT i.*, s.nom AS serveur_nom FROM invitations i LEFT JOIN serveurs s ON s.id = i.serveur WHERE i.jeton = ? AND i.expire > ?', hacher(j), maintenant());
  if (!i) throw new Erreur(404, 'Cette invitation n’existe plus. Demandez-en une nouvelle.');
  return i;
}
export async function accepterInvitation(req, corps) {
  if (!limiter(`invitation:${ip(req)}`, 20, 900)) throw new Erreur(429, 'Trop d’essais. Attendez 15 minutes.');
  const i = lireInvitation(corps.jeton);
  const existant = un('SELECT * FROM comptes WHERE email = ?', i.email);
  if (existant && !existant.actif) throw new Erreur(403, 'Ce compte est fermé.');
  let hache = null;
  let nom = null;
  if (existant) {
    if (!limiter(`compte:${i.email}`, 8, 900)) throw new Erreur(429, 'Trop d’essais. Attendez 15 minutes.');
    if (!await verifierMotDePasse(String(corps.motDePasse ?? '').slice(0, 200), existant.mot_de_passe)) throw new Erreur(401, 'Mot de passe incorrect.');
  } else {
    nom = texte(corps.nom, 'Nom', 60);
    hache = await hacherMotDePasse(motDePasse(corps.motDePasse));
  }
  const compte = transaction(() => {
    if (!executer('DELETE FROM invitations WHERE jeton = ?', i.jeton).changes) throw new Erreur(404, 'Cette invitation a déjà servi.');
    if (!existant) executer('INSERT INTO comptes (email, nom, mot_de_passe, equipe, cree) VALUES (?, ?, ?, ?, ?)', i.email, nom, hache, i.equipe, maintenant());
    else if (i.equipe) executer('UPDATE comptes SET equipe = 1 WHERE id = ?', existant.id);
    const c = un('SELECT * FROM comptes WHERE email = ?', i.email);
    if (i.serveur) executer('INSERT INTO acces (compte, serveur, role) VALUES (?, ?, ?) ON CONFLICT (compte, serveur) DO UPDATE SET role = CASE WHEN acces.role = \'proprietaire\' THEN acces.role ELSE excluded.role END', c.id, i.serveur, i.role);
    return c;
  });
  noter(i.serveur, compte.nom, 'invitation acceptée');
  return { cookie: ouvrirSession(compte, !compte.totp_actif), code: Boolean(compte.totp_actif) };
}

export function versDiscord() {
  if (!config.discord) throw new Erreur(404, 'La connexion avec Discord n’est pas réglée.');
  const etat = jeton(24);
  const p = new URLSearchParams({ client_id: config.discord.id, response_type: 'code', scope: 'identify email', redirect_uri: `${config.adresse}/connexion/discord/retour`, state: etat, prompt: 'none' });
  return { adresse: `https://discord.com/oauth2/authorize?${p}`, cookie: cookie(NOM_ETAT, etat, 600) };
}
export async function retourDiscord(req, url, demander = fetch) {
  const etat = url.searchParams.get('state');
  const code = url.searchParams.get('code');
  if (!config.discord || !etat || !code || cookies(req)[NOM_ETAT] !== etat) return { vers: '/#/connexion?erreur=discord' };
  const reponse = await demander('https://discord.com/api/oauth2/token', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: config.discord.id, client_secret: config.discord.secret, grant_type: 'authorization_code', code, redirect_uri: `${config.adresse}/connexion/discord/retour` }),
  });
  if (!reponse.ok) return { vers: '/#/connexion?erreur=discord' };
  const acces = await reponse.json();
  const profil = await (await demander('https://discord.com/api/users/@me', { headers: { authorization: `Bearer ${acces.access_token}` } })).json();
  if (!/^\d{5,25}$/.test(profil.id || '')) return { vers: '/#/connexion?erreur=discord' };
  const nom = String(profil.global_name || profil.username || '').slice(0, 60);
  const ouvert = lireSession(req);
  if (ouvert && !ouvert.partielle) {
    const autre = un('SELECT id FROM comptes WHERE discord = ? AND id <> ?', profil.id, ouvert.id);
    if (autre) return { vers: '/#/compte?erreur=discord-pris' };
    executer('UPDATE comptes SET discord = ?, discord_nom = ? WHERE id = ?', profil.id, nom, ouvert.id);
    noter(null, ouvert.nom, 'compte Discord lié', nom);
    return { vers: '/#/compte' };
  }
  const compte = un('SELECT * FROM comptes WHERE discord = ? AND actif = 1', profil.id);
  if (!compte) return { vers: '/#/connexion?erreur=discord-inconnu' };
  if (!compte.totp_actif) noter(null, compte.nom, 'connexion', 'avec Discord', 'réussie');
  return { cookie: ouvrirSession(compte, !compte.totp_actif), vers: compte.totp_actif ? '/#/code' : '/' };
}
export function delierDiscord(compte) {
  if (!compte.mot_de_passe) throw new Erreur(400, 'Choisissez d’abord un mot de passe.');
  executer('UPDATE comptes SET discord = NULL, discord_nom = NULL WHERE id = ?', compte.id);
}

export const listeComptes = () => tous('SELECT c.id, c.nom, c.email, c.equipe, c.totp_actif AS double, c.actif, c.vu, c.cree, (SELECT group_concat(s.nom, \', \') FROM acces a JOIN serveurs s ON s.id = a.serveur WHERE a.compte = c.id) AS serveurs FROM comptes c ORDER BY c.equipe DESC, c.nom');
