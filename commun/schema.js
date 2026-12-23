const LIEN = /^https:\/\/[A-Za-z0-9.-]+[A-Za-z0-9\-._~:/?#@!$&()*+,;=%]*$/;
const CONTROLE = /[\0-\x09\x0b-\x1f\x7f]/;
const CLASSES = { w: 'A-Za-z0-9', d: '0-9', l: 'a-z', u: 'A-Z', x: 'A-Fa-f0-9' };

export function motif(source) {
  let sortie = '';
  let classe = false;
  for (let i = 0; i < source.length; i += 1) {
    const c = source[i];
    if (c === '%') {
      i += 1;
      const suite = source[i];
      sortie += CLASSES[suite] ? (classe ? CLASSES[suite] : `[${CLASSES[suite]}]`) : `\\${suite}`;
    } else {
      if (c === '[') classe = true;
      if (c === ']') classe = false;
      sortie += c === '/' || (c === '.' && !classe) ? (c === '/' ? '\\/' : '.') : c;
    }
  }
  return new RegExp(sortie, 'u');
}

const estObjet = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const propre = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const longueur = (t) => [...t].length;
const nombre = (n) => n.toLocaleString('fr-FR', { maximumFractionDigits: 3 });

class Refus extends Error {}
const refuser = (message) => { throw new Refus(message); };

const TYPES = {
  booleen(def, v) { return typeof v === 'boolean' ? v : refuser('choisissez oui ou non'); },
  nombre(def, v) {
    if (typeof v !== 'number' || !Number.isFinite(v)) refuser('entrez un nombre');
    if (v < def.min || v > def.max) refuser(`entrez un nombre entre ${nombre(def.min)} et ${nombre(def.max)}`);
    return v;
  },
  entier(def, v) {
    TYPES.nombre(def, v);
    return Number.isInteger(v) ? v : refuser('entrez un nombre sans virgule');
  },
  texte(def, v) {
    if (typeof v !== 'string' || CONTROLE.test(v)) refuser('ce texte contient un caractère interdit');
    if (!def.long && v.includes('\n')) refuser('ce texte doit tenir sur une ligne');
    const n = longueur(v);
    if (n < (def.min || 0)) refuser(n ? `écrivez au moins ${def.min} caractères` : 'ce champ est vide');
    if (n > def.max) refuser(`${def.max} caractères au maximum`);
    return v;
  },
  choix(def, v) { return def.options.some((o) => o.valeur === v) ? v : refuser('choisissez une valeur de la liste'); },
  couleur(def, v) { return typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v : refuser('entrez une couleur, par exemple #FF2E7E'); },
  lien(def, v) {
    if (v === '') return def.vide ? v : refuser('ce champ est vide');
    if (typeof v !== 'string' || v.length > 400 || !LIEN.test(v)) refuser('entrez une adresse qui commence par https://');
    if (def.motif && !motif(def.motif).test(v)) refuser('cette adresse n’a pas la bonne forme');
    return v;
  },
  media(def, v) {
    if (typeof v === 'string' && /^[A-Za-z0-9_-]+\.[a-z]{3,4}$/.test(v)) return v;
    return TYPES.lien(def, v);
  },
  touche(def, v) { return typeof v === 'string' && v.length <= 16 && /^[A-Z0-9_]*$/.test(v) ? v : refuser('entrez une touche, par exemple F5'); },
  identifiant(def, v) {
    if (typeof v !== 'string' || v.length > (def.max || 64) || !motif(def.motif || '^[%w_]+$').test(v)) refuser(v === '' ? 'ce champ est vide' : 'ce nom n’a pas la bonne forme');
    return v;
  },
  objet(def, v, _, contexte) { return typeof v === 'string' && contexte.objets.has(v) ? v : refuser(`l’objet « ${String(v).slice(0, 40)} » n’existe pas`); },
  position(def, v) {
    if (!estObjet(v)) refuser('entrez une position');
    const h = v.h ?? 0;
    if (![v.x, v.y, v.z, h].every(Number.isFinite)) refuser('entrez x, y et z');
    if (Math.abs(v.x) > 10000 || Math.abs(v.y) > 10000 || Math.abs(v.z) > 3000 || Math.abs(h) > 360) refuser('cette position est hors de la carte');
    return def.forme === 'vector4' ? { x: v.x, y: v.y, z: v.z, h } : { x: v.x, y: v.y, z: v.z };
  },
  fiche(def, v, actuel, contexte) {
    if (!estObjet(v)) refuser('valeur incorrecte');
    const sortie = {};
    for (const champ of def.champs) {
      if (v[champ.cle] === undefined || v[champ.cle] === null) {
        if (!champ.facultatif) refuser(`${champ.nom} : à remplir`);
      } else sortie[champ.cle] = dans(champ.nom, () => controler(champ, v[champ.cle], undefined, contexte));
    }
    if (def.ordre && sortie[def.ordre[0]] > sortie[def.ordre[1]]) refuser('le minimum dépasse le maximum');
    return sortie;
  },
  suite(def, v, actuel, contexte) {
    if (!Array.isArray(v) || v.length !== def.champs.length) refuser('valeur incorrecte');
    const sortie = def.champs.map((champ, i) => dans(champ.nom, () => controler(champ, v[i], undefined, contexte)));
    if (def.ordre && sortie[0] > sortie[1]) refuser('le minimum dépasse le maximum');
    return sortie;
  },
  liste(def, v, actuel, contexte) {
    if (!Array.isArray(v)) refuser('valeur incorrecte');
    if (v.length > (def.max ?? 200)) refuser(`${def.max ?? 200} lignes au maximum`);
    if (v.length < (def.min ?? 0)) refuser(def.min === 1 ? 'gardez au moins une ligne' : `gardez au moins ${def.min} lignes`);
    return v.map((element, i) => dans(`ligne ${i + 1}`, () => controler(def.de, element, undefined, contexte)));
  },
  dictionnaire(def, v, actuel, contexte) {
    if (!estObjet(v)) refuser('valeur incorrecte');
    const cles = Object.keys(v);
    if (cles.length > (def.max ?? 200)) refuser(`${def.max ?? 200} lignes au maximum`);
    if (cles.length < (def.min ?? 0)) refuser('gardez au moins une ligne');
    const base = estObjet(actuel) ? actuel : {};
    const sortie = {};
    for (const cle of cles) {
      const nom = def.noms?.[cle] ?? def.cles.options?.find((o) => o.valeur === cle)?.nom ?? cle;
      if (cle === '__proto__' || cle === 'constructor') refuser('nom interdit');
      dans(nom || 'ligne sans nom', () => {
        controler(def.cles, cle, undefined, contexte);
        const connue = propre(base, cle);
        if (def.fixe && !connue) refuser('ligne inconnue');
        if (def.fusion && connue) {
          if (!estObjet(v[cle])) refuser('valeur incorrecte');
          sortie[cle] = {};
          for (const champ of def.valeurs.champs) {
            if (v[cle][champ.cle] !== undefined && v[cle][champ.cle] !== null) sortie[cle][champ.cle] = dans(champ.nom, () => controler(champ, v[cle][champ.cle], undefined, contexte));
          }
        } else sortie[cle] = controler(def.valeurs, v[cle], undefined, contexte);
      });
    }
    return sortie;
  },
};

function dans(nom, fn) {
  try { return fn(); } catch (e) {
    if (e instanceof Refus) throw new Refus(`${nom} : ${e.message}`);
    throw e;
  }
}

function controler(def, v, actuel, contexte) {
  const type = propre(TYPES, def.type) ? TYPES[def.type] : null;
  if (!type || v === undefined || v === null) refuser('valeur manquante');
  return type(def, v, actuel, contexte);
}

export function empreinte(v) {
  if (Array.isArray(v)) return `[${v.map(empreinte).join(',')}]`;
  if (estObjet(v)) return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${empreinte(v[k])}`).join(',')}}`;
  return JSON.stringify(v);
}

export function complete(def, valeur) {
  if (valeur === undefined) return def.defaut;
  if (def.type !== 'dictionnaire' || !(def.fusion || def.fixe)) return valeur;
  const sortie = { ...def.defaut };
  for (const [cle, v] of Object.entries(valeur)) sortie[cle] = def.fusion && sortie[cle] ? { ...sortie[cle], ...v } : v;
  return sortie;
}

export function difference(def, valeur) {
  if (def.type === 'dictionnaire' && (def.fusion || def.fixe)) {
    const sortie = {};
    for (const [cle, v] of Object.entries(valeur)) {
      const base = def.defaut[cle];
      if (base === undefined) sortie[cle] = v;
      else if (def.fusion) {
        const champs = Object.entries(v).filter(([k, x]) => empreinte(x) !== empreinte(base[k]));
        if (champs.length) sortie[cle] = Object.fromEntries(champs);
      } else if (empreinte(v) !== empreinte(base)) sortie[cle] = v;
    }
    return Object.keys(sortie).length ? sortie : undefined;
  }
  return empreinte(valeur) === empreinte(def.defaut) ? undefined : valeur;
}

export function objetsConnus(reglages, valeurs) {
  const def = reglages.find((r) => r.cle === 'Items');
  return new Set(Object.keys(def ? complete(def, valeurs.Items) : {}));
}

export function verifier(def, valeur, objets) {
  try { return { valeur: controler(def, valeur, def.defaut, { objets }) }; } catch (e) {
    if (e instanceof Refus) return { erreur: e.message };
    throw e;
  }
}
