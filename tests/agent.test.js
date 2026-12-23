import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { after, test } from 'node:test';
import { RACINE } from '../commun/env.js';
import { ADRESSE, base, compte, creerAgent, creerServeur, dossier, fausseBase, jusqua, nettoyer } from './aide/banc.js';

const a = creerAgent('machine');
const id = creerServeur('Serveur', a.id);
const autre = creerServeur('Serveur sur une autre machine', creerAgent('ailleurs').id);
const racine = fausseBase('base');
const donnees = path.join(racine, 'server-data');
const fichier = path.join(dossier, 'agent.json');
const pont = 41000 + Math.floor(Math.random() * 9000);
writeFileSync(fichier, JSON.stringify({ panel: ADRESSE, jeton: a.jeton, pont, serveurs: [{ id, base: racine, sauvegardeHeures: 0, temoins: ['PHRASE-TEMOIN-7431'], commande: [process.execPath, path.join(RACINE, 'tests', 'aide', 'faux-serveur.js')] }] }));
const agent = spawn(process.execPath, [path.join(RACINE, 'agent', 'agent.js')], { env: { ...process.env, JOQER_AGENT: fichier }, stdio: ['pipe', 'inherit', 'inherit'] });
const alix = await compte('alix@exemple.fr', { serveur: id, role: 'proprietaire' });
await alix.envoyer(`/api/serveurs/${id}/cle`, { cle: `cfxk_${'k'.repeat(20)}_Abc123` });
const etat = async () => (await alix.lire(`/api/serveurs/${id}`)).json.etat;
const agir = (nom, corps) => alix.envoyer(`/api/serveurs/${id}/actions/${nom}`, corps);
const flux = [];
after(async () => {
  agent.kill();
  await new Promise((f) => { if (agent.exitCode !== null || agent.signalCode) f(); else agent.once('exit', f); });
  nettoyer();
});

test('du premier démarrage à l’arrêt', async (t) => {
  await jusqua(async () => (await alix.lire(`/api/serveurs/${id}/reglages`)).json.pret, 'schéma reçu');
  const controleur = new AbortController();
  const page = await fetch(`${ADRESSE}/api/serveurs/${id}/direct`, { headers: { cookie: alix.cookie }, signal: controleur.signal });
  (async () => { try { for await (const m of page.body) flux.push(Buffer.from(m).toString('utf8')); } catch {} })();

  await t.test('les réglages arrivent dans les fichiers, jamais dans server.cfg', async () => {
    const r = await alix.envoyer(`/api/serveurs/${id}/reglages`, { base: 0, changements: { 'Identite.Nom': '"; quit; exec x', 'Webhooks.Adresses': { staff: 'https://discord.com/api/webhooks/123456789012345678/AbCdEfGhIjKlMnOpQrStUvWxYz0123456789' } } });
    assert.equal(r.json.numero, 1);
    const pub = await jusqua(() => { try { return JSON.parse(readFileSync(path.join(donnees, 'resources/[core]/joqer/data/public.json'), 'utf8')); } catch { return null; } }, 'public.json écrit');
    assert.equal(pub.reglages['Identite.Nom'], '"; quit; exec x');
    assert.match(pub.empreinte, /^[0-9a-f]{24}$/);
    assert.ok(!JSON.stringify(pub).includes('AbCdEf'));
    assert.ok(readFileSync(path.join(donnees, 'resources/[core]/joqer/data/prive.json'), 'utf8').includes('AbCdEf'));
    assert.ok(!existsSync(path.join(donnees, 'server.cfg')));
  });

  await t.test('démarrage', async () => {
    const fichier = path.join(donnees, 'resources/[core]/joqer/schema.json');
    const schema = JSON.parse(readFileSync(fichier, 'utf8'));
    schema.reglages.find((r) => r.cle === 'Identite.Nom').nom = 'Nom après mise à jour';
    writeFileSync(fichier, JSON.stringify(schema));
    assert.equal((await agir('start')).statut, 200);
    await jusqua(async () => (await alix.lire(`/api/serveurs/${id}/reglages`)).json.reglages.some((r) => r.nom === 'Nom après mise à jour'), 'schéma relu au démarrage');
    await jusqua(async () => (await etat()).lien, 'lien établi');
    const e = await etat();
    assert.equal(e.marche, 'enligne');
    assert.equal(e.reglages, 1);
    assert.equal(e.joueurs[0].nom, 'Alix');
    assert.equal(e.joueurs[0].ip, undefined, 'l’adresse IP ne passe pas');
    assert.match((await agir('start')).json.erreur, /déjà lancé/);
    const cfg = readFileSync(path.join(donnees, 'panel.cfg'), 'utf8');
    assert.match(cfg, /^sv_licenseKey "cfxk_k+_Abc123"$/m);
    assert.ok(!cfg.includes('exec x'));
    const env = readFileSync(path.join(donnees, 'environnement.json'), 'utf8');
    for (const secret of [process.env.PANEL_CLE, process.env.AGENT_CLE_SAUVEGARDE, 'secret-discord']) assert.ok(!env.includes(secret), 'le jeu ne reçoit aucun secret du panel');
  });

  await t.test('la console ne laisse sortir ni chemin, ni IP, ni clé, ni phrase témoin', async () => {
    await jusqua(() => flux.join('').includes('clé [clé]'), 'console reçue');
    await jusqua(() => flux.join('').includes('a ouvert le menu'), 'journal reçu');
    const tout = flux.join('');
    for (const interdit of ['203.0.113.9', 'C:\\\\Users', 'bob', 'kkkk', 'PHRASE-TEMOIN']) assert.ok(!tout.includes(interdit), interdit);
    await jusqua(async () => (await alix.lire(`/api/serveurs/${id}/historique`)).json.lignes.some((l) => l.action === 'ligne retenue'), 'équipe prévenue');
  });

  await t.test('actions sur les joueurs', async () => {
    const compteJoueur = `license:${'a'.repeat(40)}`;
    assert.equal((await agir('membres')).json.resultat[0].nom, 'Alix');
    assert.deepEqual((await agir('expulser', { compte: compteJoueur, nom: 'Alix', motif: '"; quit' })).json, { ok: true, resultat: null });
    const refus = await agir('expulser', { compte: compteJoueur, motif: 'refuse' });
    assert.equal(refus.statut, 422);
    assert.equal(refus.json.erreur, 'Ce joueur est protégé.');
    const recue = JSON.parse(readFileSync(path.join(donnees, 'recues.json'), 'utf8')).find((x) => x.nom === 'expulser');
    assert.deepEqual(recue.donnees, { compte: compteJoueur, nom: 'Alix', motif: '"; quit', auteur: 'alix' });
  });

  await t.test('le pont refuse les inconnus', async () => {
    const r = await fetch(`http://127.0.0.1:${pont}/pont`, { method: 'POST', headers: { authorization: `Bearer ${'x'.repeat(48)}` }, body: '{}' });
    assert.equal(r.status, 404);
  });

  await t.test('un ordre pour un serveur d’une autre machine n’arrive pas ici', async () => {
    base.executer("INSERT INTO taches (serveur, action, donnees, auteur, cree) VALUES (?, 'stop', '{}', 'x', ?)", autre, base.maintenant());
    await new Promise((f) => { setTimeout(f, 500); });
    assert.equal((await etat()).marche, 'enligne');
  });

  await t.test('un arrêt imprévu relance le serveur', async () => {
    const avant = (await etat()).depuis;
    const perdue = agir('expulser', { compte: `license:${'a'.repeat(40)}`, motif: 'plante' });
    await jusqua(async () => { const e = await etat(); return e.marche === 'enligne' && e.depuis > avant; }, 'relancé', 20000);
    assert.equal((await perdue).statut, 422, 'l’action perdue finit par échouer');
  });

  await t.test('redémarrage puis arrêt', async () => {
    assert.equal((await agir('restart')).statut, 200);
    await jusqua(async () => (await etat()).marche === 'enligne', 'en ligne');
    const recues = JSON.parse(readFileSync(path.join(donnees, 'recues.json'), 'utf8'));
    assert.ok(recues.some((x) => x.nom === 'sauvegarder'), 'joueurs enregistrés avant l’arrêt');
    assert.equal((await agir('stop')).statut, 200);
    await jusqua(async () => (await etat()).marche === 'arrete', 'arrêté');
    assert.match((await agir('stop')).json.erreur, /déjà arrêté/);
    assert.equal((await agir('annonce', { texte: 'x' })).statut, 409);
  });
  controleur.abort();
});
