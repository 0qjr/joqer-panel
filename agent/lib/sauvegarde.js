import { spawn } from 'node:child_process';
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync } from 'node:fs';
import { mkdir, open, readdir, rename, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { createGunzip, createGzip } from 'node:zlib';
import { lireEnv } from '../../commun/env.js';

const MARQUE = Buffer.from('JOQER1');
const GARDEES = 30;
const NOM = /^\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}\.joqer$/;

export async function lister(dossier) {
  const noms = existsSync(dossier) ? (await readdir(dossier)).filter((n) => NOM.test(n)).sort().reverse() : [];
  return Promise.all(noms.map(async (nom) => {
    const s = await stat(path.join(dossier, nom));
    return { nom: nom.slice(0, -6), taille: s.size, date: Math.floor(s.mtimeMs / 1000) };
  }));
}

export async function sauvegarder(base, dossier, cle, lancer = spawn) {
  if (cle.length !== 32) throw new Error('AGENT_CLE_SAUVEGARDE manque dans .env');
  const env = lireEnv(path.join(base, '.env'));
  if (!env.DB_NAME || !env.DB_USER) throw new Error('les accès à la base de données manquent');
  const outil = path.join(env.MARIADB_BIN || '', process.platform === 'win32' ? 'mysqldump.exe' : 'mysqldump');
  await mkdir(dossier, { recursive: true });
  const d = new Date();
  const deux = (n) => String(n).padStart(2, '0');
  const nom = `${d.getFullYear()}-${deux(d.getMonth() + 1)}-${deux(d.getDate())}_${deux(d.getHours())}-${deux(d.getMinutes())}-${deux(d.getSeconds())}.joqer`;
  const provisoire = path.join(dossier, `${nom}.encours`);
  const iv = randomBytes(12);
  const chiffre = createCipheriv('aes-256-gcm', cle, iv);
  const e = lancer(outil, [`--host=${env.DB_HOST || '127.0.0.1'}`, `--port=${env.DB_PORT || 3306}`, `--user=${env.DB_USER}`, '--single-transaction', '--routines', '--default-character-set=utf8mb4', env.DB_NAME], { windowsHide: true, env: { ...process.env, MYSQL_PWD: env.DB_PASSWORD || '' }, stdio: ['ignore', 'pipe', 'ignore'] });
  const fini = new Promise((r) => { e.once('error', () => r(-1)); e.once('exit', r); });
  try {
    const sortie = createWriteStream(provisoire, { mode: 0o600 });
    sortie.write(Buffer.concat([MARQUE, iv]));
    await pipeline(e.stdout, createGzip(), chiffre, sortie);
    if (await fini !== 0) throw new Error('la copie de la base de données a échoué');
    const f = await open(provisoire, 'a');
    await f.write(chiffre.getAuthTag());
    await f.close();
    await rename(provisoire, path.join(dossier, nom));
  } catch (erreur) {
    await rm(provisoire, { force: true });
    throw erreur;
  }
  const anciennes = (await readdir(dossier)).filter((n) => NOM.test(n)).sort().reverse().slice(GARDEES);
  for (const n of anciennes) await rm(path.join(dossier, n));
  return nom.slice(0, -6);
}

export async function dechiffrer(fichier, sortie, cle) {
  const { size } = await stat(fichier);
  const f = await open(fichier, 'r');
  const debut = Buffer.alloc(18);
  const fin = Buffer.alloc(16);
  await f.read(debut, 0, 18, 0);
  await f.read(fin, 0, 16, size - 16);
  await f.close();
  if (!debut.subarray(0, 6).equals(MARQUE)) throw new Error('ce fichier n’est pas une sauvegarde Joqer');
  const d = createDecipheriv('aes-256-gcm', cle, debut.subarray(6));
  d.setAuthTag(fin);
  try {
    await pipeline(createReadStream(fichier, { start: 18, end: size - 17 }), d, createGunzip(), createWriteStream(sortie, { mode: 0o600 }));
  } catch {
    await rm(sortie, { force: true });
    throw new Error('fichier abîmé ou mauvaise clé');
  }
}
