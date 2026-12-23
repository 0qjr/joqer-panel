import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { RACINE } from '../../commun/env.js';

export const dossier = mkdtempSync(path.join(tmpdir(), 'joqer-panel-'));
export const port = 20000 + Math.floor(Math.random() * 20000);
export const ADRESSE = `http://localhost:${port}`;
Object.assign(process.env, { JOQER_ENV: path.join(dossier, '.env'), PANEL_DONNEES: path.join(dossier, 'donnees'), PANEL_ADRESSE: ADRESSE, PANEL_PORT: String(port), PANEL_ECOUTE: '127.0.0.1', PANEL_CLE: randomBytes(32).toString('base64'), AGENT_CLE_SAUVEGARDE: randomBytes(32).toString('base64'), AGENT_SAUVEGARDES: path.join(dossier, 'sauvegardes'), DISCORD_ID: '1', DISCORD_SECRET: 'secret-discord' });

const reel = path.join(RACINE, '..', 'joqer-base', 'server-data', 'resources', '[core]', 'joqer', 'schema.json');
export const SCHEMA = process.env.JOQER_SCHEMA || reel;
if (!existsSync(SCHEMA)) throw new Error('schema.json introuvable : placez joqer-base à côté du panel, ou donnez JOQER_SCHEMA.');
export const texteSchema = readFileSync(SCHEMA, 'utf8');

export const panel = await import('../../panel/serveur.js');
export const base = await import('../../panel/lib/base.js');
export const securite = await import('../../panel/lib/securite.js');
export const comptes = await import('../../panel/lib/comptes.js');

export class Client {
  cookie = '';
  async appel(methode, chemin, corps, entetes = {}) {
    const r = await fetch(ADRESSE + chemin, { method: methode, redirect: 'manual', headers: { ...(methode === 'GET' ? {} : { origin: ADRESSE, 'content-type': 'application/json' }), ...(this.cookie ? { cookie: this.cookie } : {}), ...entetes }, body: methode === 'GET' ? undefined : JSON.stringify(corps ?? {}) });
    for (const c of r.headers.getSetCookie()) if (c.startsWith('joqer=')) this.cookie = c.split(';')[0];
    const texte = await r.text();
    let json = null;
    try { json = JSON.parse(texte); } catch {}
    return { statut: r.status, json, texte, entetes: r.headers };
  }
  lire(chemin) { return this.appel('GET', chemin); }
  envoyer(chemin, corps) { return this.appel('POST', chemin, corps); }
}
export async function compte(adresse, options) {
  const c = new Client();
  const lien = comptes.inviter({ adresse, ...options });
  const r = await c.envoyer('/api/invitation', { jeton: lien.split('/').pop(), nom: adresse.split('@')[0], motDePasse: 'motdepasse-de-test' });
  if (r.statut !== 200) throw new Error(r.texte);
  return c;
}
export async function double(client) {
  const p = await client.envoyer('/api/compte/double/preparer');
  const cle = p.json.cle.replace(/ /g, '');
  const r = await client.envoyer('/api/compte/double/activer', { code: securite.codeTotp(cle, Math.floor(Date.now() / 30000) - 1) });
  if (r.statut !== 200) throw new Error(r.texte);
  return cle;
}

export function creerServeur(nom, agent) {
  const id = crypto.randomUUID();
  base.executer('INSERT INTO serveurs (id, nom, agent, cree) VALUES (?, ?, ?, ?)', id, nom, agent, base.maintenant());
  return id;
}
export function creerAgent(nom) {
  const jeton = securite.jeton(48);
  return { jeton, id: Number(base.executer('INSERT INTO agents (nom, jeton) VALUES (?, ?)', nom, securite.hacher(jeton)).lastInsertRowid) };
}
export function fausseBase(nom) {
  const racine = path.join(dossier, nom);
  const joqer = path.join(racine, 'server-data', 'resources', '[core]', 'joqer');
  mkdirSync(joqer, { recursive: true });
  writeFileSync(path.join(joqer, 'schema.json'), texteSchema);
  return racine;
}
export async function jusqua(fn, message, delai = 12000) {
  const fin = Date.now() + delai;
  for (;;) {
    const r = await fn();
    if (r) return r;
    if (Date.now() > fin) throw new Error(`délai dépassé : ${message}`);
    await new Promise((f) => { setTimeout(f, 60); });
  }
}
export function nettoyer() {
  panel.arreter();
  rmSync(dossier, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}
