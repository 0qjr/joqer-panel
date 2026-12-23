import { readFileSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';

const cfg = readFileSync('panel.cfg', 'utf8');
const lire = (nom) => new RegExp(`${nom} "([^"]*)"`).exec(cfg)?.[1];
const url = lire('joqer_pont_url');
const jeton = lire('joqer_pont_jeton');
const joueurs = [{ id: 1, compte: `license:${'a'.repeat(40)}`, nom: 'Alix', rang: 'admin', ping: 32, personnage: 'Alix Moreau', numero: 12, ip: '203.0.113.9' }];
writeFileSync('environnement.json', JSON.stringify(process.env));
console.log('Démarrage de Joqer');
console.log('SCRIPT ERROR: C:\\Users\\bob\\joqer-base\\server-data\\x.lua:12: connexion depuis 203.0.113.9:30120');
console.log(`clé ${lire('sv_licenseKey') ?? 'absente'}`);
console.log('PHRASE-TEMOIN-7431 ne doit jamais sortir');
let resultats = [];
let envoyes = [{ n: 1, t: 1, module: 'staff', acteur: 'Alix', texte: 'a ouvert le menu depuis 203.0.113.9' }];
const recues = [];
async function tour() {
  const envoi = { etat: { joueurs, max: 48, reglages: JSON.parse(readFileSync('resources/[core]/joqer/data/public.json', 'utf8')).version, refus: [] }, journal: envoyes, resultats };
  resultats = [];
  envoyes = [];
  try {
    const r = await fetch(`${url}/pont`, { method: 'POST', headers: { authorization: `Bearer ${jeton}` }, body: JSON.stringify(envoi) });
    for (const a of (await r.json()).actions) {
      recues.push(a);
      writeFileSync('recues.json', JSON.stringify(recues));
      if (a.nom === 'expulser' && a.donnees.motif === 'plante') process.exit(3);
      resultats.push({ id: a.id, ok: a.donnees.motif !== 'refuse', resultat: a.donnees.motif === 'refuse' ? 'Ce joueur est protégé.' : a.nom === 'membres' ? [{ compte: joueurs[0].compte, nom: 'Alix', rang: 'admin' }] : null });
    }
  } catch {}
}
setInterval(tour, 150);
tour();
createInterface({ input: process.stdin }).on('line', (l) => { if (l === 'quit') process.exit(0); });
