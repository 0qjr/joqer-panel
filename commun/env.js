import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

export const RACINE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function lireEnv(fichier) {
  const valeurs = {};
  let contenu = '';
  try { contenu = readFileSync(fichier, 'utf8'); } catch { return valeurs; }
  for (const ligne of contenu.split(/\r?\n/)) {
    const m = /^\s*([A-Z][A-Z0-9_]*)\s*=\s*(.*?)\s*$/.exec(ligne);
    if (m) valeurs[m[1]] = m[2].replace(/^(["'])(.*)\1$/, '$2');
  }
  return valeurs;
}
