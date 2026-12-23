import { complete, difference, empreinte, objetsConnus, verifier } from '../../commun/schema.js';
import { executer, maintenant, noter, tous, transaction, un } from './base.js';
import { Erreur } from './http.js';
import { chiffrer, dechiffrer, empreinteLoueur } from './securite.js';

const VERSIONS_MAX = 200;
const lus = new Map();

export function schemaDe(serveur) {
  const ligne = un('SELECT schema FROM serveurs WHERE id = ?', serveur);
  if (!ligne?.schema) return null;
  const garde = lus.get(serveur);
  if (garde?.texte === ligne.schema) return garde.schema;
  const schema = JSON.parse(ligne.schema);
  lus.set(serveur, { texte: ligne.schema, schema });
  return schema;
}
export function recevoirSchema(serveur, texte) {
  if (typeof texte !== 'string' || texte.length > 2e6) return false;
  let schema;
  try { schema = JSON.parse(texte); } catch { return false; }
  if (!Array.isArray(schema?.sections) || !Array.isArray(schema?.reglages) || !schema.reglages.every((r) => typeof r?.cle === 'string' && typeof r.type === 'string' && r.defaut !== undefined)) return false;
  executer('UPDATE serveurs SET schema = ? WHERE id = ? AND schema IS NOT ?', texte, serveur, texte);
  return true;
}

const derniere = (serveur) => un('SELECT * FROM versions WHERE serveur = ? ORDER BY numero DESC LIMIT 1', serveur);
const ouvrir = (serveur, v) => (v ? { ...JSON.parse(v.public), ...JSON.parse(dechiffrer(v.prive, `prive:${serveur}`)) } : {});
export const numeroActuel = (serveur) => derniere(serveur)?.numero ?? 0;

const estSecret = (def) => def.type === 'dictionnaire' && def.valeurs.secret === true;
const masque = (v) => (v ? `••••••${String(v).slice(-4)}` : '');
const masquer = (def, v) => (estSecret(def) && v ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, masque(x)])) : v);

function visibles(schema, equipe) {
  const caches = new Set(schema.sections.filter((s) => s.technique).map((s) => s.id));
  return {
    sections: schema.sections.filter((s) => equipe || !caches.has(s.id)),
    reglages: schema.reglages.filter((r) => equipe || !caches.has(r.section)),
  };
}

export function lire(serveur, equipe) {
  const schema = schemaDe(serveur);
  if (!schema) return { pret: false };
  const v = derniere(serveur);
  const valeurs = ouvrir(serveur, v);
  const vu = visibles(schema, equipe);
  const montrees = {};
  for (const def of vu.reglages) if (valeurs[def.cle] !== undefined) montrees[def.cle] = masquer(def, valeurs[def.cle]);
  return { pret: true, numero: v?.numero ?? 0, ...vu, valeurs: montrees };
}

function enregistrer(serveur, schema, valeurs, changements, auteur) {
  const pub = {};
  const prive = {};
  for (const def of schema.reglages) if (valeurs[def.cle] !== undefined) (def.prive ? prive : pub)[def.cle] = valeurs[def.cle];
  const numero = numeroActuel(serveur) + 1;
  executer('INSERT INTO versions (serveur, numero, public, prive, changements, auteur, cree) VALUES (?, ?, ?, ?, ?, ?, ?)', serveur, numero, JSON.stringify(pub), chiffrer(JSON.stringify(prive), `prive:${serveur}`), JSON.stringify(changements), auteur, maintenant());
  executer('DELETE FROM versions WHERE serveur = ? AND numero <= ?', serveur, numero - VERSIONS_MAX);
  return numero;
}

export function modifier(serveur, equipe, auteur, base, changements) {
  const schema = schemaDe(serveur);
  if (!schema) throw new Erreur(409, 'Ce serveur n’a pas encore été relié à son agent.');
  if (!changements || typeof changements !== 'object' || Array.isArray(changements)) throw new Erreur(400, 'Aucun changement reçu.');
  return transaction(() => {
    if (base !== numeroActuel(serveur)) throw new Erreur(409, 'Quelqu’un d’autre vient de modifier ces réglages. Rechargez la page pour voir sa version.');
    const actuelles = ouvrir(serveur, derniere(serveur));
    const defs = new Map(visibles(schema, equipe).reglages.map((r) => [r.cle, r]));
    const suite = { ...actuelles };
    const erreurs = {};
    const noms = [];
    for (const cle of Object.keys(changements).sort((a, b) => (b === 'Items') - (a === 'Items'))) {
      const def = defs.get(cle);
      if (!def) { erreurs[cle] = 'réglage inconnu'; continue; }
      let valeur = changements[cle];
      if (valeur === null) { delete suite[cle]; noms.push(def.nom); continue; }
      if (estSecret(def) && valeur && typeof valeur === 'object') {
        const avant = actuelles[cle] ?? {};
        valeur = Object.fromEntries(Object.entries(valeur).map(([k, x]) => [k, avant[k] && x === masque(avant[k]) ? avant[k] : x]));
      }
      const r = verifier(def, valeur, objetsConnus(schema.reglages, suite));
      if (r.erreur) { erreurs[cle] = r.erreur; continue; }
      const reste = difference(def, r.valeur);
      if (reste === undefined) delete suite[cle]; else suite[cle] = reste;
      noms.push(def.nom);
    }
    if (changements.Items !== undefined && !erreurs.Items) {
      const objets = objetsConnus(schema.reglages, suite);
      for (const def of schema.reglages) {
        if (def.cle === 'Items' || suite[def.cle] === undefined || erreurs[def.cle]) continue;
        const r = verifier(def, suite[def.cle], objets);
        if (r.erreur) erreurs.Items = `encore utilisé dans « ${def.nom} » : ${r.erreur}`;
      }
    }
    if (Object.keys(erreurs).length) throw new Erreur(422, 'Certaines valeurs ne sont pas acceptées.', { erreurs });
    if (empreinte(suite) === empreinte(actuelles)) return { numero: base, change: false };
    const numero = enregistrer(serveur, schema, suite, noms, auteur);
    noter(serveur, auteur, 'réglages modifiés', noms.slice(0, 12).join(', ') + (noms.length > 12 ? '…' : ''), `version ${numero}`);
    return { numero, change: true };
  });
}

export const versions = (serveur) => tous('SELECT numero, changements, auteur, cree FROM versions WHERE serveur = ? ORDER BY numero DESC', serveur).map((v) => ({ ...v, changements: JSON.parse(v.changements) }));

export function revenir(serveur, equipe, auteur, numero) {
  const schema = schemaDe(serveur);
  return transaction(() => {
    const cible = numero === 0 ? null : un('SELECT * FROM versions WHERE serveur = ? AND numero = ?', serveur, numero);
    if (!schema || (numero !== 0 && !cible)) throw new Erreur(404, 'Cette version n’existe plus.');
    const actuelles = ouvrir(serveur, derniere(serveur));
    const valeurs = ouvrir(serveur, cible);
    if (!equipe) {
      const permis = new Set(visibles(schema, false).reglages.map((r) => r.cle));
      for (const def of schema.reglages) {
        if (permis.has(def.cle)) continue;
        if (actuelles[def.cle] === undefined) delete valeurs[def.cle]; else valeurs[def.cle] = actuelles[def.cle];
      }
    }
    if (empreinte(valeurs) === empreinte(actuelles)) return { numero: numeroActuel(serveur), change: false };
    const nouveau = enregistrer(serveur, schema, valeurs, [numero === 0 ? 'Retour aux réglages d’origine' : `Retour à la version ${numero}`], auteur);
    noter(serveur, auteur, 'retour à une version', numero === 0 ? 'réglages d’origine' : `version ${numero}`, `version ${nouveau}`);
    return { numero: nouveau, change: true };
  });
}

export function pourAgent(serveur) {
  const schema = schemaDe(serveur);
  if (!schema) return null;
  const v = derniere(serveur);
  const valeurs = ouvrir(serveur, v);
  const objets = objetsConnus(schema.reglages, valeurs);
  const pub = {};
  const prive = {};
  for (const def of schema.reglages) {
    if (valeurs[def.cle] === undefined || verifier(def, valeurs[def.cle], objets).erreur) continue;
    (def.prive ? prive : pub)[def.cle] = valeurs[def.cle];
  }
  const numero = v?.numero ?? 0;
  return { public: { version: numero, empreinte: empreinteLoueur(serveur), reglages: pub }, prive: { version: numero, reglages: prive } };
}
export { complete };
