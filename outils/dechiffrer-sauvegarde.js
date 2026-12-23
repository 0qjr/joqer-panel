import { existsSync } from 'node:fs';
import path from 'node:path';
import { RACINE, lireEnv } from '../commun/env.js';
import { dechiffrer } from '../agent/lib/sauvegarde.js';

const [, , source, sortie] = process.argv;
if (!source || !sortie) {
  console.error('Usage : node outils/dechiffrer-sauvegarde.js <sauvegarde.joqer> <sortie.sql>');
  process.exit(1);
}
if (existsSync(sortie)) {
  console.error('Le fichier de sortie existe déjà. Choisissez un autre nom.');
  process.exit(1);
}
const cle = Buffer.from(lireEnv(process.env.JOQER_ENV || path.join(RACINE, '.env')).AGENT_CLE_SAUVEGARDE || '', 'base64');
try {
  await dechiffrer(source, sortie, cle);
  console.log(`Sauvegarde écrite dans ${sortie}. Elle contient les données des joueurs : supprimez-la après usage.`);
} catch (e) {
  console.error(e.message);
  process.exit(1);
}
