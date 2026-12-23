import { existsSync, readFileSync } from 'node:fs';
import { mkdir, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';

const joqer = (base) => path.join(base, 'server-data', 'resources', '[core]', 'joqer');

async function ecrire(fichier, contenu) {
  await mkdir(path.dirname(fichier), { recursive: true });
  const provisoire = `${fichier}.nouveau`;
  await writeFile(provisoire, contenu, { mode: 0o600 });
  await rename(provisoire, fichier);
}

const estReglages = (r) => r && typeof r === 'object' && Number.isInteger(r.version) && r.reglages && typeof r.reglages === 'object' && !Array.isArray(r.reglages);

export async function ecrireReglages(base, recus) {
  if (!estReglages(recus?.public) || !estReglages(recus?.prive)) throw new Error('réglages reçus incomplets');
  await ecrire(path.join(joqer(base), 'data', 'prive.json'), JSON.stringify(recus.prive));
  await ecrire(path.join(joqer(base), 'data', 'public.json'), JSON.stringify(recus.public));
  return recus.public.version;
}
export function versionEcrite(base) {
  try { return JSON.parse(readFileSync(path.join(joqer(base), 'data', 'public.json'), 'utf8')).version || 0; } catch { return 0; }
}
export function lireSchema(base) {
  const fichier = path.join(joqer(base), 'schema.json');
  return existsSync(fichier) ? readFileSync(fichier, 'utf8') : null;
}

const CLE = /^cfxk_[A-Za-z0-9]{8,64}_[A-Za-z0-9]{4,24}$/;
export async function ecrirePanelCfg(base, { cle, port, jeton }) {
  if (cle && !CLE.test(cle)) throw new Error('clé Cfx.re refusée');
  if (!/^[A-Za-z0-9_-]{32,100}$/.test(jeton)) throw new Error('jeton du lien refusé');
  await ecrire(path.join(base, 'server-data', 'panel.cfg'), [
    '# Écrit par l’agent à chaque démarrage. Ne pas modifier.',
    ...(cle ? [`sv_licenseKey "${cle}"`] : []),
    `set joqer_pont_url "http://127.0.0.1:${Number(port)}"`,
    `set joqer_pont_jeton "${jeton}"`,
    'add_convar_permission Joqer_bridge read joqer_pont_jeton', '',
  ].join('\n'));
}
