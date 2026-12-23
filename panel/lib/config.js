import path from 'node:path';
import { RACINE, lireEnv } from '../../commun/env.js';

const env = { ...lireEnv(process.env.JOQER_ENV || path.join(RACINE, '.env')), ...process.env };
const adresse = (env.PANEL_ADRESSE || 'http://localhost:3000').replace(/\/+$/, '');
const cle = Buffer.from(env.PANEL_CLE || '', 'base64');
if (cle.length !== 32) {
  console.error('PANEL_CLE manque ou n’est pas une clé de 32 octets dans .env. Lancez « npm run installer ».');
  process.exit(1);
}

export const config = {
  adresse,
  origine: new URL(adresse).origin,
  https: adresse.startsWith('https://'),
  port: Number(env.PANEL_PORT) || 3000,
  ecoute: env.PANEL_ECOUTE || '127.0.0.1',
  proxy: env.PANEL_PROXY === '1',
  donnees: env.PANEL_DONNEES || path.join(RACINE, 'donnees'),
  cle,
  discord: env.DISCORD_ID && env.DISCORD_SECRET ? { id: env.DISCORD_ID, secret: env.DISCORD_SECRET } : null,
};
