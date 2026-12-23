import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { ADRESSE, Client, base, compte, comptes, creerAgent, creerServeur, double, nettoyer, port, securite, texteSchema } from './aide/banc.js';

const agentA = creerAgent('machine A');
const agentB = creerAgent('machine B');
const A = creerServeur('Serveur A', agentA.id);
const B = creerServeur('Serveur B', agentB.id);
const alix = await compte('alix@exemple.fr', { serveur: A, role: 'proprietaire' });
const bob = await compte('bob@exemple.fr', { serveur: B, role: 'proprietaire' });
const gus = await compte('gus@exemple.fr', { serveur: A, role: 'gestionnaire' });
const equipe = await compte('equipe@exemple.fr', { equipe: true });
const agent = (a, chemin, corps) => fetch(ADRESSE + chemin, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${a.jeton}` }, body: JSON.stringify(corps) });
const envoi = (id, plus = {}) => ({ serveurs: { [id]: { etat: { marche: 'enligne', lien: true, max: 48, joueurs: [] }, schema: texteSchema, ...plus } } });
await agent(agentA, '/agent/envoyer', envoi(A));
await agent(agentB, '/agent/envoyer', envoi(B));
after(nettoyer);

test('un loueur n’obtient rien sur le serveur d’un autre', async () => {
  const chemins = [['GET', ''], ['GET', '/reglages'], ['GET', '/versions'], ['GET', '/historique'], ['GET', '/direct'], ['GET', '/acces'], ['POST', '/reglages'], ['POST', '/versions/1'], ['POST', '/actions/start'], ['POST', '/actions/membres'], ['POST', '/cle'], ['POST', '/cle/retirer'], ['POST', '/acces'], ['POST', '/acces/retirer']];
  const inconnu = await alix.lire('/api/serveurs/nexiste-pas');
  for (const [m, c] of chemins) {
    const r = await alix.appel(m, `/api/serveurs/${B}${c}`, {});
    assert.equal(r.statut, 404, c);
    assert.equal(r.texte, inconnu.texte, 'même réponse que pour un serveur inconnu');
  }
  const liste = await alix.lire('/api/serveurs');
  assert.deepEqual(liste.json.serveurs.map((s) => s.id), [A]);
});

test('sans connexion, tout est fermé', async () => {
  const c = new Client();
  for (const chemin of ['/api/moi', '/api/serveurs', `/api/serveurs/${A}`, `/api/serveurs/${A}/direct`, '/api/equipe']) assert.equal((await c.lire(chemin)).statut, 401, chemin);
});

test('un gestionnaire ne touche ni à la clé ni aux accès', async () => {
  assert.equal((await gus.lire(`/api/serveurs/${A}/reglages`)).statut, 200);
  for (const [m, c] of [['POST', '/cle'], ['POST', '/cle/retirer'], ['GET', '/acces'], ['POST', '/acces']]) assert.equal((await gus.appel(m, `/api/serveurs/${A}${c}`, {})).statut, 403, c);
});

test('l’équipe ne fait rien sans double authentification', async () => {
  assert.equal((await alix.lire('/api/equipe')).statut, 404);
  assert.equal((await equipe.lire('/api/equipe')).statut, 403);
  assert.equal((await equipe.lire(`/api/serveurs/${A}`)).statut, 403);
  const cle = await double(equipe);
  assert.equal((await equipe.lire('/api/equipe')).statut, 200);
  assert.equal((await equipe.envoyer('/api/compte/double/retirer', { code: securite.codeTotp(cle, Math.floor(Date.now() / 30000)) })).statut, 403);

  const autre = new Client();
  assert.deepEqual((await autre.envoyer('/api/connexion', { email: 'equipe@exemple.fr', motDePasse: 'motdepasse-de-test' })).json, { code: true });
  assert.equal((await autre.lire('/api/serveurs')).statut, 401);
  assert.equal((await autre.envoyer('/api/code', { code: '000000' })).statut, 400);
  const bon = securite.codeTotp(cle, Math.floor(Date.now() / 30000));
  assert.equal((await autre.envoyer('/api/code', { code: bon })).statut, 200);
  assert.equal((await autre.lire('/api/equipe')).statut, 200);
  const rejeu = new Client();
  await rejeu.envoyer('/api/connexion', { email: 'equipe@exemple.fr', motDePasse: 'motdepasse-de-test' });
  assert.equal((await rejeu.envoyer('/api/code', { code: bon })).statut, 400, 'un code ne sert qu’une fois');
});

test('une demande venue d’un autre site est refusée', async () => {
  const cookie = alix.cookie;
  const corps = JSON.stringify({ base: 0, changements: {} });
  for (const entetes of [{ origin: 'https://pirate.fr' }, {}, { 'sec-fetch-site': 'cross-site' }]) {
    const r = await fetch(`${ADRESSE}/api/serveurs/${A}/reglages`, { method: 'POST', headers: { cookie, 'content-type': 'application/json', ...entetes }, body: corps });
    assert.equal(r.status, 403);
  }
});

test('la clé Cfx.re ne ressort jamais', async () => {
  const cle = `cfxk_${'k'.repeat(20)}_Abc123`;
  for (const mauvaise of ['', 'abc', `${cle}"; quit; "`, `${cle}\nquit`]) assert.equal((await alix.envoyer(`/api/serveurs/${A}/cle`, { cle: mauvaise })).statut, 400);
  assert.equal((await alix.envoyer(`/api/serveurs/${A}/cle`, { cle })).statut, 200);
  for (const c of [alix, gus, equipe]) for (const chemin of ['', '/reglages', '/historique', '/versions']) assert.ok(!(await c.lire(`/api/serveurs/${A}${chemin}`)).texte.includes('kkkk'));
  assert.ok(!(await equipe.lire('/api/equipe')).texte.includes('kkkk'));
  const range = base.un('SELECT cle FROM serveurs WHERE id = ?', A).cle;
  assert.ok(!Buffer.from(range, 'base64').includes('kkkk'));
  assert.throws(() => securite.dechiffrer(range, `cle:${B}`), 'chiffrée pour ce serveur seulement');
});

test('réglages : contrôle, versions, conflit, retour', async () => {
  const chemin = `/api/serveurs/${A}/reglages`;
  const changer = (changements, numero, c = alix) => c.envoyer(chemin, { base: numero, changements });
  const r = await alix.lire(chemin);
  assert.equal(r.json.numero, 0);
  assert.ok(!r.json.sections.some((s) => s.technique));
  const technique = JSON.parse(texteSchema).reglages.find((d) => JSON.parse(texteSchema).sections.find((s) => s.id === d.section).technique);
  assert.equal((await changer({ [technique.cle]: technique.defaut }, 0)).statut, 422, 'réglage technique refusé');
  assert.equal((await changer({ 'Owners': ['license:abc'] }, 0)).statut, 422, 'réglage hors liste refusé');
  assert.equal((await changer({ '__proto__x': 1 }, 0)).statut, 422);

  const v1 = await changer({ 'Identite.Nom': 'Néon "RP"; quit' }, 0);
  assert.deepEqual(v1.json, { numero: 1, change: true });
  assert.equal((await changer({ 'Identite.Nom': 'Autre' }, 0, gus)).statut, 409, 'version dépassée');
  assert.deepEqual((await changer({ 'Identite.Nom': 'Néon "RP"; quit' }, 1)).json, { numero: 1, change: false });
  const faux = await changer({ 'Identite.Nom': 'a\nquit', 'Identite.Couleur': 'rouge' }, 1);
  assert.equal(faux.statut, 422);
  assert.deepEqual(Object.keys(faux.json.erreurs).sort(), ['Identite.Couleur', 'Identite.Nom']);

  const webhook = 'https://discord.com/api/webhooks/123456789012345678/AbCdEfGhIjKlMnOpQrStUvWxYz0123456789';
  assert.equal((await changer({ 'Webhooks.Adresses': { staff: webhook } }, 1)).statut, 200);
  const vu = await gus.lire(chemin);
  assert.ok(!vu.texte.includes('AbCdEf'));
  const masque = vu.json.valeurs['Webhooks.Adresses'].staff;
  assert.match(masque, /^•+6789$/);
  assert.equal((await changer({ 'Webhooks.Adresses': { staff: masque, argent: webhook } }, 2)).statut, 200, 'la valeur masquée garde l’adresse');
  const { pourAgent } = await import('../panel/lib/reglages.js');
  assert.equal(pourAgent(A).prive.reglages['Webhooks.Adresses'].staff, webhook);
  assert.ok(!JSON.stringify(pourAgent(A).public).includes('webhooks'));
  assert.notEqual(pourAgent(A).public.empreinte, pourAgent(B).public.empreinte);
  assert.ok(!JSON.stringify(base.tous('SELECT * FROM versions')).includes('AbCdEf'), 'adresses chiffrées dans la base');

  assert.equal((await alix.envoyer(`/api/serveurs/${A}/versions/0`)).json.numero, 4);
  assert.deepEqual((await alix.lire(chemin)).json.valeurs, {});
  assert.equal((await alix.lire(`/api/serveurs/${A}/versions`)).json.versions.length, 4);
  assert.deepEqual((await bob.lire(`/api/serveurs/${B}/versions`)).json.versions, []);
});

test('un objet encore vendu ne peut pas être retiré', async () => {
  const chemin = `/api/serveurs/${A}/reglages`;
  const { numero } = (await alix.lire(chemin)).json;
  const def = JSON.parse(texteSchema).reglages.find((d) => d.cle === 'Superette.Items').defaut;
  const r = await alix.envoyer(chemin, { base: numero, changements: { Items: { cristal: { label: 'Cristal', weight: 1 } }, 'Superette.Items': [{ ...def[0], item: 'cristal' }] } });
  assert.equal(r.statut, 200, r.texte);
  const retrait = await alix.envoyer(chemin, { base: r.json.numero, changements: { Items: null } });
  assert.equal(retrait.statut, 422);
  assert.match(retrait.json.erreurs.Items, /encore utilisé/);
});

test('actions : liste fermée et champs contrôlés', async () => {
  const agir = (nom, corps) => alix.envoyer(`/api/serveurs/${A}/actions/${nom}`, corps);
  for (const nom of ['apply_config', 'quit', 'constructor', 'toString', 'exec']) assert.equal((await agir(nom)).statut, 400, nom);
  assert.equal((await agir('expulser', { compte: 'license:abc" ; quit', motif: 'x' })).statut, 400);
  assert.equal((await agir('expulser', { compte: 'license:abc' })).statut, 400);
  assert.equal((await agir('rang', { compte: 'license:abc', rang: 'console' })).statut, 400);
  assert.equal((await agir('bannir', { compte: 'license:abc', motif: 'x', heures: -1 })).statut, 400);
  assert.equal((await agir('annonce', { texte: 'x'.repeat(301) })).statut, 400);
});

test('un agent ne voit et n’écrit que ses serveurs', async () => {
  base.executer('DELETE FROM taches');
  const reponse = alix.envoyer(`/api/serveurs/${A}/actions/annonce`, { texte: 'bonjour "tous"\nquit' });
  await new Promise((f) => { setTimeout(f, 200); });
  await agent(agentB, '/agent/envoyer', { serveurs: { [A]: { etat: { marche: 'panne' }, console: [{ t: 1, texte: 'intrus' }], schema: '{"sections":[],"reglages":[]}' } }, resultats: [{ id: base.un('SELECT id FROM taches').id, ok: true, resultat: 'pirate' }] });
  const { taches } = await (await agent(agentA, '/agent/attendre', {})).json();
  assert.equal(taches.length, 1);
  assert.deepEqual(taches[0].donnees, { texte: 'bonjour "tous" quit', auteur: 'alix' });
  await agent(agentA, '/agent/envoyer', { serveurs: {}, resultats: [{ id: taches[0].id, ok: true, resultat: 'fait' }] });
  assert.deepEqual((await reponse).json, { ok: true, resultat: 'fait' });
  assert.equal((await alix.lire(`/api/serveurs/${A}`)).json.etat.marche, 'enligne');
  for (const auth of ['', 'Bearer x', `Bearer ${'a'.repeat(64)}`]) assert.equal((await fetch(`${ADRESSE}/agent/attendre`, { method: 'POST', headers: { authorization: auth, 'content-type': 'application/json' }, body: '{}' })).status, 401);
  const { lignes } = (await alix.lire(`/api/serveurs/${A}/historique`)).json;
  assert.ok(lignes.some((l) => l.action === 'annonce' && l.auteur === 'alix' && l.resultat === 'fait'));
});

test('invitations : une seule fois, et mot de passe demandé pour un compte existant', async () => {
  const { json } = await alix.envoyer(`/api/serveurs/${A}/acces`, { email: 'bob@exemple.fr', role: 'proprietaire' });
  const jeton = json.lien.split('/').pop();
  const c = new Client();
  assert.equal((await c.envoyer('/api/invitation', { jeton, motDePasse: 'mauvais-mot-de-passe' })).statut, 401);
  assert.equal((await c.envoyer('/api/invitation', { jeton, motDePasse: 'motdepasse-de-test' })).statut, 200);
  assert.equal((await c.envoyer('/api/invitation', { jeton, motDePasse: 'motdepasse-de-test' })).statut, 404);
  assert.equal((await c.lire(`/api/serveurs/${A}`)).json.role, 'gestionnaire', 'un propriétaire ne crée pas de propriétaire');
  const { membres } = (await alix.lire(`/api/serveurs/${A}/acces`)).json;
  const bobId = membres.find((m) => m.email === 'bob@exemple.fr').id;
  assert.equal((await alix.envoyer(`/api/serveurs/${A}/acces/retirer`, { compte: bobId })).statut, 200);
  assert.equal((await c.lire(`/api/serveurs/${A}`)).statut, 404);
  assert.equal((await alix.envoyer(`/api/serveurs/${A}/acces/retirer`, { compte: membres.find((m) => m.email === 'alix@exemple.fr').id })).statut, 403);
});

test('un compte fermé perd sa session', async () => {
  const z = await compte('zoe@exemple.fr', { serveur: B, role: 'gestionnaire' });
  assert.equal((await z.lire('/api/moi')).statut, 200);
  const id = base.un("SELECT id FROM comptes WHERE email = 'zoe@exemple.fr'").id;
  assert.equal((await equipe.envoyer(`/api/equipe/comptes/${id}`, { actif: false })).statut, 200);
  assert.equal((await z.lire('/api/moi')).statut, 401);
  assert.equal((await new Client().envoyer('/api/connexion', { email: 'zoe@exemple.fr', motDePasse: 'motdepasse-de-test' })).statut, 401);
});

test('Discord : état vérifié, aucun compte créé', async () => {
  const demander = (profil) => async (adresse) => ({ ok: true, json: async () => (String(adresse).includes('token') ? { access_token: 'x' } : profil) });
  const url = new URL(`${ADRESSE}/connexion/discord/retour?state=abc&code=def`);
  const req = (cookie) => ({ headers: { cookie } });
  assert.match((await comptes.retourDiscord(req(''), url, demander({ id: '123456789' }))).vers, /erreur=discord$/);
  assert.match((await comptes.retourDiscord(req('joqer_discord=abc'), url, demander({ id: '123456789' }))).vers, /inconnu/);
  assert.equal((await comptes.retourDiscord(req(`joqer_discord=abc; ${alix.cookie}`), url, demander({ id: '123456789', username: 'alix' }))).vers, '/#/compte');
  assert.ok((await comptes.retourDiscord(req('joqer_discord=abc'), url, demander({ id: '123456789' }))).cookie);
  assert.match((await comptes.retourDiscord(req(`joqer_discord=abc; ${bob.cookie}`), url, demander({ id: '123456789' }))).vers, /pris/);
});

test('fichiers du panel : rien en dehors du dossier public', async () => {
  const net = await import('node:net');
  const brut = (chemin) => new Promise((f) => { const s = net.connect(port, '127.0.0.1', () => s.write(`GET ${chemin} HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n`)); let t = ''; s.on('data', (d) => { t += d; }); s.on('close', () => f(t)); });
  for (const c of ['/../serveur.js', '/..%2fserveur.js', '/js/..%5c..%5clib%5cconfig.js', '/%2e%2e/%2e%2e/.env', '/js/../../../package.json', '/%00']) assert.match(await brut(c), /^HTTP\/1\.1 40[04]/, c);
  assert.equal((await new Client().lire('/js/schema.js')).statut, 200);
});

test('trop d’essais de mot de passe bloquent le compte', async () => {
  const c = new Client();
  let dernier;
  for (let i = 0; i < 9; i += 1) dernier = await c.envoyer('/api/connexion', { email: 'gus@exemple.fr', motDePasse: 'mauvais' });
  assert.equal(dernier.statut, 429);
});
