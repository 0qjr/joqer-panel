import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { config } from './config.js';

mkdirSync(config.donnees, { recursive: true });
const db = new DatabaseSync(path.join(config.donnees, 'panel.db'));
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');

const MIGRATIONS = [`
CREATE TABLE comptes (
  id INTEGER PRIMARY KEY, email TEXT NOT NULL UNIQUE COLLATE NOCASE, nom TEXT NOT NULL, mot_de_passe TEXT,
  discord TEXT UNIQUE, discord_nom TEXT, equipe INTEGER NOT NULL DEFAULT 0, totp TEXT, totp_actif INTEGER NOT NULL DEFAULT 0, totp_dernier INTEGER NOT NULL DEFAULT 0,
  actif INTEGER NOT NULL DEFAULT 1, cree INTEGER NOT NULL, vu INTEGER);
CREATE TABLE sessions (jeton TEXT PRIMARY KEY, compte INTEGER NOT NULL REFERENCES comptes(id) ON DELETE CASCADE, complete INTEGER NOT NULL, cree INTEGER NOT NULL, expire INTEGER NOT NULL);
CREATE TABLE agents (id INTEGER PRIMARY KEY, nom TEXT NOT NULL UNIQUE, jeton TEXT NOT NULL UNIQUE, vu INTEGER);
CREATE TABLE serveurs (id TEXT PRIMARY KEY, nom TEXT NOT NULL, agent INTEGER REFERENCES agents(id), cle TEXT, cle_date INTEGER, schema TEXT, cree INTEGER NOT NULL);
CREATE TABLE acces (compte INTEGER NOT NULL REFERENCES comptes(id) ON DELETE CASCADE, serveur TEXT NOT NULL REFERENCES serveurs(id) ON DELETE CASCADE, role TEXT NOT NULL, PRIMARY KEY (compte, serveur));
CREATE TABLE invitations (jeton TEXT PRIMARY KEY, email TEXT NOT NULL COLLATE NOCASE, equipe INTEGER NOT NULL DEFAULT 0, serveur TEXT REFERENCES serveurs(id) ON DELETE CASCADE, role TEXT, auteur INTEGER, expire INTEGER NOT NULL);
CREATE TABLE versions (serveur TEXT NOT NULL REFERENCES serveurs(id) ON DELETE CASCADE, numero INTEGER NOT NULL, public TEXT NOT NULL, prive TEXT NOT NULL, changements TEXT NOT NULL, auteur TEXT NOT NULL, cree INTEGER NOT NULL, PRIMARY KEY (serveur, numero));
CREATE TABLE taches (id INTEGER PRIMARY KEY, serveur TEXT NOT NULL REFERENCES serveurs(id) ON DELETE CASCADE, action TEXT NOT NULL, donnees TEXT NOT NULL, auteur TEXT NOT NULL, statut TEXT NOT NULL DEFAULT 'attente', journal INTEGER, cree INTEGER NOT NULL);
CREATE INDEX taches_statut ON taches (statut, serveur);
CREATE TABLE journal (id INTEGER PRIMARY KEY, serveur TEXT, auteur TEXT NOT NULL, action TEXT NOT NULL, details TEXT NOT NULL DEFAULT '', resultat TEXT NOT NULL DEFAULT '', cree INTEGER NOT NULL);
CREATE INDEX journal_serveur ON journal (serveur, id);
`];

const version = db.prepare('PRAGMA user_version').get().user_version;
for (let i = version; i < MIGRATIONS.length; i += 1) {
  db.exec(`BEGIN; ${MIGRATIONS[i]} PRAGMA user_version = ${i + 1}; COMMIT;`);
}

const requetes = new Map();
const preparer = (sql) => {
  if (!requetes.has(sql)) requetes.set(sql, db.prepare(sql));
  return requetes.get(sql);
};

export const maintenant = () => Math.floor(Date.now() / 1000);
export const un = (sql, ...p) => preparer(sql).get(...p);
export const tous = (sql, ...p) => preparer(sql).all(...p);
export const executer = (sql, ...p) => preparer(sql).run(...p);
export function transaction(fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const r = fn();
    db.exec('COMMIT');
    return r;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}
export const fermer = () => db.close();

export function noter(serveur, auteur, action, details = '', resultat = '') {
  return Number(executer('INSERT INTO journal (serveur, auteur, action, details, resultat, cree) VALUES (?, ?, ?, ?, ?, ?)', serveur, auteur, action, details, resultat, maintenant()).lastInsertRowid);
}
