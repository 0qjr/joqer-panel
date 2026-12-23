import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, scrypt as scryptRappel, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { config } from './config.js';

const scrypt = promisify(scryptRappel);
const COUT = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

export const jeton = (octets = 32) => randomBytes(octets).toString('base64url');
export const hacher = (texte) => createHash('sha256').update(texte).digest('hex');

export function chiffrer(texte, usage) {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', config.cle, iv).setAAD(Buffer.from(usage));
  const corps = Buffer.concat([c.update(texte, 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), corps]).toString('base64');
}
export function dechiffrer(donnee, usage) {
  const b = Buffer.from(donnee, 'base64');
  const d = createDecipheriv('aes-256-gcm', config.cle, b.subarray(0, 12)).setAAD(Buffer.from(usage));
  d.setAuthTag(b.subarray(12, 28));
  return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8');
}

export async function hacherMotDePasse(mot) {
  const sel = randomBytes(16);
  return `${sel.toString('base64')}.${(await scrypt(mot, sel, 32, COUT)).toString('base64')}`;
}
const FAUX = `${randomBytes(16).toString('base64')}.${randomBytes(32).toString('base64')}`;
export async function verifierMotDePasse(mot, enregistre) {
  const [sel, attendu] = (enregistre || FAUX).split('.').map((x) => Buffer.from(x, 'base64'));
  const obtenu = await scrypt(mot, sel, 32, COUT);
  return timingSafeEqual(obtenu, attendu) && Boolean(enregistre);
}

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export function nouvelleCleTotp() {
  return [...randomBytes(32)].map((o) => ALPHABET[o % 32]).join('');
}
function codeTotp(cle, periode) {
  let bits = '';
  for (const c of cle) bits += ALPHABET.indexOf(c).toString(2).padStart(5, '0');
  const octets = Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2)));
  const compteur = Buffer.alloc(8);
  compteur.writeBigUInt64BE(BigInt(periode));
  const h = createHmac('sha1', octets).update(compteur).digest();
  const debut = h[19] & 15;
  return String((h.readUInt32BE(debut) & 0x7fffffff) % 1e6).padStart(6, '0');
}
export { codeTotp };
export function verifierTotp(cle, code, dernier = 0) {
  if (!/^\d{6}$/.test(code)) return 0;
  const actuelle = Math.floor(Date.now() / 30000);
  for (const p of [actuelle, actuelle - 1, actuelle + 1]) {
    if (p > dernier && timingSafeEqual(Buffer.from(codeTotp(cle, p)), Buffer.from(code))) return p;
  }
  return 0;
}

export const empreinteLoueur = (serveur) => createHmac('sha256', config.cle).update(`empreinte:${serveur}`).digest('hex').slice(0, 24);

const essais = new Map();
export function limiter(cle, max, secondes) {
  const t = Date.now();
  if (essais.size > 20000) for (const [k, v] of essais) if (v.fin < t) essais.delete(k);
  const e = essais.get(cle);
  if (!e || e.fin < t) {
    essais.set(cle, { n: 1, fin: t + secondes * 1000 });
    return true;
  }
  e.n += 1;
  return e.n <= max;
}
export const oublier = (cle) => essais.delete(cle);
