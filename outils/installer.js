import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { RACINE } from '../commun/env.js';

const fichierEnv = process.env.JOQER_ENV || path.join(RACINE, '.env');
const fichierAgent = process.env.JOQER_AGENT || path.join(RACINE, 'agent', 'agent.json');
const base = path.resolve(process.env.JOQER_BASE || path.join(RACINE, '..', 'joqer-base'));

if (!existsSync(fichierEnv)) {
  const neuve = () => randomBytes(32).toString('base64');
  const modele = readFileSync(path.join(RACINE, '.env.example'), 'utf8');
  writeFileSync(fichierEnv, modele.replace(/^PANEL_CLE=$/m, () => `PANEL_CLE=${neuve()}`).replace(/^AGENT_CLE_SAUVEGARDE=$/m, () => `AGENT_CLE_SAUVEGARDE=${neuve()}`), { mode: 0o600 });
  console.log('Fichier .env créé avec des clés neuves. Gardez-en une copie en lieu sûr : sans lui, les sauvegardes sont illisibles.');
}

const { config } = await import('../panel/lib/config.js');
const { executer, fermer, maintenant, un } = await import('../panel/lib/base.js');
const { inviter } = await import('../panel/lib/comptes.js');
const { hacher, jeton } = await import('../panel/lib/securite.js');
const { email } = await import('../panel/lib/http.js');
const { randomUUID } = await import('node:crypto');

if (!existsSync(fichierAgent)) {
  if (!existsSync(path.join(base, 'server-data', 'server.cfg'))) {
    console.error(`La base est introuvable dans ${base}. Indiquez son dossier avec la variable JOQER_BASE.`);
    process.exit(1);
  }
  const secret = jeton(48);
  const id = randomUUID();
  let nom = 'Cette machine';
  for (let n = 2; un('SELECT 1 AS x FROM agents WHERE nom = ?', nom); n += 1) nom = `Cette machine ${n}`;
  const agent = executer('INSERT INTO agents (nom, jeton) VALUES (?, ?)', nom, hacher(secret)).lastInsertRowid;
  executer('INSERT INTO serveurs (id, nom, agent, cree) VALUES (?, ?, ?, ?)', id, 'Serveur de test', agent, maintenant());
  writeFileSync(fichierAgent, `${JSON.stringify({ panel: config.adresse, jeton: secret, pont: 30189, serveurs: [{ id, base, sauvegardeHeures: 24, temoins: [] }] }, null, 2)}\n`, { mode: 0o600 });
  console.log('Serveur local ajouté.');
}

if (!un('SELECT 1 AS x FROM comptes WHERE equipe = 1 AND actif = 1')) {
  const adresse = process.argv[2];
  if (!adresse) {
    console.error('Donnez votre adresse e-mail pour créer le premier compte.');
    fermer();
    process.exit(2);
  }
  let lien;
  try { lien = inviter({ adresse: email(adresse), equipe: true }); } catch (e) {
    console.error(e.message);
    fermer();
    process.exit(2);
  }
  console.log(`\nOuvrez ce lien pour choisir votre mot de passe (valable 7 jours) :\n${lien}\n`);
}
fermer();
