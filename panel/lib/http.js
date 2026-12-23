import { config } from './config.js';

export class Erreur extends Error {
  constructor(statut, message, plus) { super(message); this.statut = statut; this.plus = plus; }
}

export const ENTETES = {
  'content-security-policy': "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; connect-src 'self'; img-src 'self' https: data:; media-src https:; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'no-referrer',
  'cross-origin-opener-policy': 'same-origin',
  'permissions-policy': 'camera=(), microphone=(), geolocation=()',
  ...(config.https ? { 'strict-transport-security': 'max-age=31536000' } : {}),
};

export function repondre(res, statut, corps, entetes = {}) {
  res.writeHead(statut, { ...ENTETES, 'cache-control': 'no-store', 'content-type': 'application/json; charset=utf-8', ...entetes });
  res.end(corps === undefined ? '' : JSON.stringify(corps));
}

export async function lireCorps(req, limite = 1024 * 1024) {
  if (!/^application\/json\b/.test(req.headers['content-type'] || '')) throw new Erreur(415, 'Format attendu : JSON.');
  const morceaux = [];
  let taille = 0;
  for await (const m of req) {
    taille += m.length;
    if (taille > limite) throw new Erreur(413, 'Envoi trop volumineux.');
    morceaux.push(m);
  }
  let corps;
  try { corps = JSON.parse(Buffer.concat(morceaux).toString('utf8')); } catch { throw new Erreur(400, 'JSON illisible.'); }
  if (corps === null || typeof corps !== 'object' || Array.isArray(corps)) throw new Erreur(400, 'JSON illisible.');
  return corps;
}

export function cookies(req) {
  const sortie = {};
  for (const morceau of (req.headers.cookie || '').split(';')) {
    const i = morceau.indexOf('=');
    if (i > 0) sortie[morceau.slice(0, i).trim()] = morceau.slice(i + 1).trim();
  }
  return sortie;
}
const PREFIXE = config.https ? '__Host-' : '';
export const NOM_SESSION = `${PREFIXE}joqer`;
export const NOM_ETAT = `${PREFIXE}joqer_discord`;
export const cookie = (nom, valeur, secondes) => `${nom}=${valeur}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${secondes}${config.https ? '; Secure' : ''}`;

export function ip(req) {
  const relais = config.proxy && String(req.headers['x-forwarded-for'] || '').split(',').pop().trim();
  return relais || req.socket.remoteAddress || '?';
}

export function memeOrigine(req) {
  const origine = req.headers.origin;
  return origine ? origine === config.origine : req.headers['sec-fetch-site'] === 'same-origin';
}

export function texte(v, nom, max, min = 1) {
  if (typeof v !== 'string') throw new Erreur(400, `${nom} : à remplir.`);
  const t = v.replace(/[\0-\x1f\x7f]/g, ' ').trim();
  if (t.length < min) throw new Erreur(400, min > 1 && t ? `${nom} : ${min} caractères au minimum.` : `${nom} : à remplir.`);
  if (t.length > max) throw new Erreur(400, `${nom} : ${max} caractères au maximum.`);
  return t;
}
export function email(v) {
  const t = texte(v, 'Adresse e-mail', 200).toLowerCase();
  if (!/^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']+$/.test(t)) throw new Erreur(400, 'Cette adresse e-mail n’est pas correcte.');
  return t;
}
