import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { test } from 'node:test';
import { filtrer, temoin } from '../commun/filtre.js';
import { complete, difference, motif, verifier } from '../commun/schema.js';
import { dechiffrer, lister, sauvegarder } from '../agent/lib/sauvegarde.js';

test('filtre de console', () => {
  const cas = [
    ['joueur 192.168.1.12:30120 parti', '192.168'], ['client 2001:0db8:85a3:0000:0000:8a2e:0370:7334', '2001'], ['client fe80::1ff:fe23:4567:890a', 'fe80'],
    ['fichier C:\\Users\\Jean Paul\\joqer\\x.lua', 'Jean'], ['fichier /home/joqer/serveurs/a', 'serveurs'], ['@joqer/server/api/pont.lua:12: erreur', 'pont.lua'],
    ['clé cfxk_abcdef_ghij', 'abcdef'], ['mysql://joqer:azerty@127.0.0.1/joqer', 'azerty'], ['password=azerty12', 'azerty'], ['Authorization: Bearer abcdefghijkl', 'abcdefghijkl'],
    ['https://discord.com/api/webhooks/123/abc', '123/abc'], [`jeton ${'ab12'.repeat(10)}`, 'ab12ab12'],
  ];
  for (const [ligne, interdit] of cas) assert.ok(!filtrer(ligne).includes(interdit), `${ligne} → ${filtrer(ligne)}`);
  for (const normale of ['[12:30:05] Alix a acheté 3 pains', `license:${'a'.repeat(40)} accepté`, '48 joueurs, 12,5 ms']) assert.equal(filtrer(normale), normale);
  assert.ok(filtrer('a'.repeat(9000)).length <= 501);
  assert.ok(temoin('x ABC y', ['ABC']) && !temoin('x', ['ABC', '']));
});

test('schéma : motifs, valeurs partielles et différences', () => {
  assert.ok(motif('^[%l%d_]+$').test('pain_2') && !motif('^[%l%d_]+$').test('Pain'));
  const def = { type: 'dictionnaire', fusion: true, cles: { type: 'identifiant' }, valeurs: { type: 'fiche', champs: [{ cle: 'n', nom: 'Nom', type: 'texte', max: 5 }, { cle: 'p', nom: 'Prix', type: 'entier', min: 0, max: 9 }] }, defaut: { a: { n: 'A', p: 1 } } };
  assert.deepEqual(difference(def, { a: { n: 'A', p: 2 } }), { a: { p: 2 } });
  assert.deepEqual(complete(def, { a: { p: 2 } }), { a: { n: 'A', p: 2 } });
  assert.equal(difference(def, { a: { n: 'A', p: 1 } }), undefined);
  assert.match(verifier(def, { b: { n: 'B' } }, new Set()).erreur, /Prix/);
  assert.ok(verifier(def, JSON.parse('{"__proto__":{"n":"x","p":1}}'), new Set()).erreur);
});

test('sauvegarde chiffrée : aller, retour, fichier abîmé, échec', async () => {
  const d = mkdtempSync(path.join(tmpdir(), 'joqer-s-'));
  const cle = randomBytes(32);
  const contenu = 'INSERT INTO comptes VALUES (1);\n'.repeat(5000);
  writeFileSync(path.join(d, '.env'), 'DB_NAME=joqer\nDB_USER=joqer\nDB_PASSWORD=motdepasse\n');
  let vu;
  const faux = (code) => (outil, options, reglages) => { vu = { options, reglages }; const e = new EventEmitter(); e.stdout = Readable.from([contenu]); e.stdout.on('end', () => setImmediate(() => e.emit('exit', code))); return e; };
  const nom = await sauvegarder(d, path.join(d, 's'), cle, faux(0));
  assert.ok(!vu.options.join(' ').includes('motdepasse'), 'mot de passe absent de la ligne de commande');
  const fichier = path.join(d, 's', `${nom}.joqer`);
  assert.ok(!readFileSync(fichier).includes('INSERT'));
  await dechiffrer(fichier, path.join(d, 'r.sql'), cle);
  assert.equal(readFileSync(path.join(d, 'r.sql'), 'utf8'), contenu);
  await assert.rejects(dechiffrer(fichier, path.join(d, 'x.sql'), randomBytes(32)), /mauvaise clé/);
  const abime = readFileSync(fichier); abime[60] ^= 1; writeFileSync(path.join(d, 'abime'), abime);
  await assert.rejects(dechiffrer(path.join(d, 'abime'), path.join(d, 'y.sql'), cle), /abîmé/);
  assert.equal((await lister(path.join(d, 's'))).length, 1);
  await assert.rejects(sauvegarder(d, path.join(d, 't'), cle, faux(2)), /échoué/);
  assert.equal((await lister(path.join(d, 't'))).length, 0);
  rmSync(d, { recursive: true, force: true });
});
