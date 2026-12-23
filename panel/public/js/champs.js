import { h, dialogue, formulaire, annuler } from './outils.js';

const copie = (v) => (v === undefined ? undefined : structuredClone(v));
const PAGE = 40;

function valeurVide(def, contexte) {
  switch (def.type) {
    case 'booleen': return false;
    case 'nombre': case 'entier': return Math.max(def.min, Math.min(def.max, 0));
    case 'choix': return def.options[0].valeur;
    case 'couleur': return '#ff2e7e';
    case 'objet': return contexte.objets.keys().next().value ?? '';
    case 'position': return def.forme === 'vector4' ? { x: 0, y: 0, z: 0, h: 0 } : { x: 0, y: 0, z: 0 };
    case 'fiche': return Object.fromEntries(def.champs.filter((c) => !c.facultatif).map((c) => [c.cle, valeurVide(c, contexte)]));
    case 'suite': return def.champs.map((c) => valeurVide(c, contexte));
    case 'liste': return [];
    case 'dictionnaire': return {};
    default: return '';
  }
}

function resume(def, v, contexte) {
  if (v === undefined || v === null) return '';
  if (def.type === 'objet') return contexte.objets.get(v) ?? v;
  if (def.type === 'choix') return def.options.find((o) => o.valeur === v)?.nom ?? String(v);
  if (def.type === 'fiche') {
    const parties = def.champs.filter((c) => c.cle !== 'description' && ['texte', 'objet', 'entier', 'nombre', 'identifiant'].includes(c.type) && v[c.cle] !== undefined && v[c.cle] !== '');
    parties.sort((a, b) => ['nombre', 'entier'].includes(a.type) - ['nombre', 'entier'].includes(b.type));
    return parties.slice(0, 3).map((c) => (['nombre', 'entier'].includes(c.type) ? `${c.nom.toLowerCase()} ${resume(c, v[c.cle], contexte)}${c.unite ? ` ${c.unite}` : ''}` : resume(c, v[c.cle], contexte))).join(', ');
  }
  if (typeof v === 'number') return v.toLocaleString('fr-FR');
  return String(v);
}

const simple = (type) => !['fiche', 'liste', 'dictionnaire'].includes(type);

export function editeur(def, valeur, changer, contexte, id) {
  const poser = (props) => ({ id, 'aria-label': id ? undefined : def.nom, ...props });
  switch (def.type) {
    case 'booleen':
      return h('span', { class: 'bascule' }, h('input', poser({ type: 'checkbox', role: 'switch', checked: valeur === true, onchange: (e) => changer(e.target.checked) })), h('i', { 'aria-hidden': 'true' }));
    case 'nombre': case 'entier':
      return h('span', { class: 'nombre' }, h('input', poser({ type: 'number', inputmode: 'decimal', min: def.min, max: def.max, step: def.type === 'entier' ? 1 : def.pas ?? 'any', value: valeur ?? '', oninput: (e) => changer(e.target.value === '' ? (def.facultatif ? undefined : NaN) : Number(e.target.value)) })), def.unite && h('span', { class: 'unite' }, def.unite));
    case 'texte':
      return h(def.long ? 'textarea' : 'input', poser({ rows: def.long ? 4 : undefined, maxlength: def.max, value: valeur ?? '', oninput: (e) => changer(e.target.value === '' && def.facultatif ? undefined : e.target.value) }));
    case 'choix':
      return h('select', poser({ onchange: (e) => changer(def.options[e.target.selectedIndex].valeur) }), def.options.map((o) => h('option', { selected: o.valeur === valeur }, o.nom)));
    case 'objet': {
      const absent = !contexte.objets.has(valeur);
      const liste = [...contexte.objets].sort((a, b) => a[1].localeCompare(b[1], 'fr'));
      return h('select', poser({ onchange: (e) => changer(e.target.value) }), absent && h('option', { value: valeur ?? '', selected: true }, valeur ? `${valeur} (n’existe plus)` : 'Choisir un objet'), liste.map(([cle, nom]) => h('option', { value: cle, selected: cle === valeur }, nom)));
    }
    case 'couleur': {
      const texte = h('input', poser({ value: valeur ?? '', maxlength: 7, spellcheck: 'false', class: 'court', oninput: (e) => { changer(e.target.value); if (/^#[0-9a-f]{6}$/i.test(e.target.value)) pastille.value = e.target.value; } }));
      const pastille = h('input', { type: 'color', value: valeur || '#ff2e7e', 'aria-label': `${def.nom}, choisir`, oninput: (e) => { texte.value = e.target.value; changer(e.target.value); } });
      return h('span', { class: 'couleur' }, pastille, texte);
    }
    case 'touche':
      return h('input', poser({ class: 'court touche', value: valeur ?? '', maxlength: 16, placeholder: 'Aucune', oninput: (e) => { e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, ''); changer(e.target.value); } }));
    case 'position': return position(def, valeur, changer);
    case 'suite':
      return h('span', { class: 'suite' }, def.champs.map((c, i) => h('label', null, h('small', null, c.nom), editeur(c, valeur?.[i], (v) => { const n = [...valeur]; n[i] = v; valeur = n; changer(n); }, contexte))));
    case 'fiche':
      return h('div', { class: 'fiche' }, def.champs.map((c) => h('label', { class: simple(c.type) ? 'ligne' : 'ligne haute' }, h('span', null, c.nom, c.facultatif && h('small', null, ' facultatif')), editeur(c, valeur?.[c.cle], (v) => { const n = { ...valeur }; if (v === undefined) delete n[c.cle]; else n[c.cle] = v; valeur = n; changer(n); }, contexte))));
    case 'liste': return lignes(def, valeur, changer, contexte);
    case 'dictionnaire': return lignes(def, valeur, changer, contexte);
    default: {
      const suivi = ['lien', 'media'].includes(def.type) ? suivreLien(def, valeur) : null;
      const entree = h('input', poser({ value: valeur ?? '', spellcheck: 'false', autocomplete: 'off', placeholder: def.type === 'lien' ? 'https://' : undefined, oninput: (e) => { changer(e.target.value === '' && def.facultatif && !def.vide ? undefined : e.target.value); suivi?.regarder(e.target.value); } }));
      return suivi ? h('span', { class: 'lien' }, entree, suivi.vue) : entree;
    }
  }
}

const REFUS = {
  video: 'Ce lien n’ouvre pas une vidéo. Il faut l’adresse directe d’un fichier mp4 ou webm, pas une page YouTube ou Drive.',
  image: 'Ce lien n’ouvre pas une image. Il faut l’adresse directe d’un fichier PNG, SVG ou WebP.',
};

function suivreLien(def, valeur) {
  const vue = h('span', { class: 'apercu', 'aria-live': 'polite' });
  let minuteur = 0;
  let numero = 0;
  function montrer(lien) {
    numero += 1;
    const demande = numero;
    let adresse;
    try { adresse = new URL(lien); } catch { adresse = null; }
    if (adresse?.protocol !== 'https:') return vue.replaceChildren();
    const discord = /^(cdn\.discordapp\.com|media\.discordapp\.net)$/.test(adresse.hostname);
    const notes = discord ? [h('small', { class: 'attention' }, 'Les liens Discord cessent de marcher au bout de 24 heures. Hébergez le fichier ailleurs.')] : [];
    if (!def.apercu) return vue.replaceChildren(...notes);
    const media = h(def.apercu === 'video' ? 'video' : 'img', def.apercu === 'video' ? { playsinline: true, 'aria-label': 'Aperçu de la vidéo' } : { alt: 'Aperçu de l’image' });
    const refuser = () => { if (demande === numero) vue.replaceChildren(h('small', { class: 'refus' }, REFUS[def.apercu])); };
    media.addEventListener('error', refuser, { once: true });
    if (def.apercu === 'video') {
      Object.assign(media, { muted: true, loop: true, autoplay: true });
      media.addEventListener('loadeddata', () => { if (!media.videoWidth) refuser(); }, { once: true });
    }
    vue.replaceChildren(media, ...notes);
    media.src = adresse.href;
    return undefined;
  }
  montrer(valeur);
  return { vue, regarder(lien) { clearTimeout(minuteur); minuteur = setTimeout(() => montrer(lien), 500); } };
}

function position(def, valeur, changer) {
  const axes = def.forme === 'vector4' ? ['x', 'y', 'z', 'h'] : ['x', 'y', 'z'];
  const noms = { x: 'X', y: 'Y', z: 'Z', h: 'Direction' };
  const entrees = axes.map((a) => h('input', { type: 'number', step: 'any', value: valeur?.[a] ?? 0, 'aria-label': noms[a], oninput: () => envoyer() }));
  const envoyer = () => changer(Object.fromEntries(axes.map((a, i) => [a, entrees[i].value === '' ? NaN : Number(entrees[i].value)])));
  const coller = (e) => {
    const n = (e.clipboardData.getData('text').replace(/vector\d/gi, '').match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);
    if (n.length < 3) return;
    e.preventDefault();
    entrees.forEach((x, i) => { if (n[i] !== undefined) x.value = n[i]; });
    envoyer();
  };
  return h('span', { class: 'position', onpaste: coller }, axes.map((a, i) => h('label', null, h('small', null, noms[a]), entrees[i])));
}

function nouvelleCle(def, prises, contexte, fn) {
  const options = def.cles.type === 'choix' ? def.cles.options.filter((o) => !prises.has(o.valeur)).map((o) => [o.valeur, o.nom])
    : def.cles.type === 'objet' ? [...contexte.objets].filter(([c]) => !prises.has(c)).sort((a, b) => a[1].localeCompare(b[1], 'fr')) : null;
  dialogue('Ajouter une ligne', (fermer) => formulaire(
    h('label', { class: 'champ' }, h('span', null, options ? 'Laquelle ?' : 'Nom technique'), options ? h('select', { name: 'cle' }, options.map(([v, t]) => h('option', { value: v }, t))) : h('input', { name: 'cle', autocomplete: 'off', spellcheck: 'false' }), !options && h('small', null, 'En minuscules, sans espace ni accent. Il ne se voit pas en jeu.')),
    'Ajouter', async ({ cle }) => {
      const propre = options ? cle : String(cle).trim();
      if (!propre) throw new Error('Donnez un nom.');
      if (!options && !/^[A-Za-z0-9_]+$/.test(propre)) throw new Error('Lettres sans accent, chiffres et _ seulement.');
      if (prises.has(propre)) throw new Error('Cette ligne existe déjà.');
      fn(propre);
      fermer();
    }, { annuler: annuler(fermer) }));
}

function lignes(def, valeur, changer, contexte) {
  const dico = def.type === 'dictionnaire';
  const contenu = dico ? def.valeurs : def.de;
  const zone = h('div', { class: 'lignes' });
  let recherche = '';
  let visibles = PAGE;
  let ouverte = null;
  const entrees = () => (dico ? Object.entries(valeur ?? {}) : (valeur ?? []).map((v, i) => [i, v]));
  const nom = (cle) => (dico ? def.noms?.[cle] ?? def.cles.options?.find((o) => o.valeur === cle)?.nom ?? (def.cles.type === 'objet' ? contexte.objets.get(cle) : null) ?? cle : '');
  const ecrire = (cle, v) => {
    if (dico) valeur = { ...valeur, [cle]: v };
    else valeur = valeur.map((x, i) => (i === cle ? v : x));
    changer(valeur);
  };
  const retirer = (cle) => {
    if (dico) { valeur = { ...valeur }; delete valeur[cle]; } else valeur = valeur.filter((_, i) => i !== cle);
    ouverte = null;
    changer(valeur);
    dessiner();
  };
  const ajouter = (cle) => {
    const v = valeurVide(contenu, contexte);
    if (dico) valeur = { ...valeur, [cle]: v }; else { valeur = [...(valeur ?? []), v]; cle = valeur.length - 1; }
    ouverte = cle;
    recherche = '';
    champRecherche.value = '';
    visibles = Math.max(visibles, entrees().length);
    changer(valeur);
    dessiner();
    zone.querySelector('[data-ouverte]')?.scrollIntoView({ block: 'nearest' });
  };
  const supprimable = (cle) => !(dico && (def.fixe || (def.fusion && Object.hasOwn(def.defaut ?? {}, cle))));

  function ligne([cle, v]) {
    const croix = supprimable(cle) && h('button', { type: 'button', class: 'retirer', 'aria-label': `Retirer ${nom(cle) || `la ligne ${Number(cle) + 1}`}`, onclick: () => retirer(cle) }, '×');
    if (simple(contenu.type)) return h('div', { class: 'rang' }, dico && h('span', { class: 'cle' }, nom(cle)), editeur(contenu, v, (n) => ecrire(cle, n), contexte), croix);
    const texte = h('span');
    const redire = (x) => {
      const r = resume(contenu, x, contexte);
      texte.textContent = dico && nom(cle) !== cle ? [nom(cle), r].filter(Boolean).join(', ') : r || nom(cle) || `Ligne ${Number(cle) + 1}`;
    };
    redire(v);
    const corps = h('div', { class: 'corps' });
    const remplir = () => { if (!corps.childNodes.length) corps.append(editeur(contenu, v, (n) => { redire(n); ecrire(cle, n); }, contexte)); };
    const image = typeof v?.image === 'string' && v.image.startsWith('https://') && h('img', { src: v.image, alt: '', loading: 'lazy', width: 28, height: 28 });
    const d = h('details', { 'data-ouverte': cle === ouverte ? '' : undefined, open: cle === ouverte, ontoggle: () => { if (d.open) remplir(); } }, h('summary', null, image, texte, dico && nom(cle) === cle && h('small', null, cle)), corps);
    if (cle === ouverte) remplir();
    return h('div', { class: 'rang' }, d, croix);
  }
  const corps = h('div');
  const pied = h('div', { class: 'pied' });
  const champRecherche = h('input', { type: 'search', placeholder: 'Chercher', 'aria-label': `Chercher dans ${def.nom ?? 'la liste'}`, oninput: (e) => { recherche = e.target.value.toLowerCase(); visibles = PAGE; dessiner(); } });
  function dessiner() {
    const toutes = entrees();
    const vues = recherche ? toutes.filter(([c, v]) => `${c} ${nom(c)} ${resume(contenu, v, contexte)}`.toLowerCase().includes(recherche)) : toutes;
    champRecherche.hidden = toutes.length <= 12;
    corps.replaceChildren(...(vues.length ? vues.slice(0, visibles).map(ligne) : [h('p', { class: 'vide' }, recherche ? 'Aucune ligne ne correspond.' : 'Aucune ligne pour le moment.')]));
    pied.replaceChildren(...[
      vues.length > visibles && h('button', { type: 'button', class: 'nu', onclick: () => { visibles += 100; dessiner(); } }, `Afficher la suite (${vues.length - visibles})`),
      !(dico && def.fixe) && toutes.length < (def.max ?? 200) && h('button', { type: 'button', class: 'nu', onclick: () => (dico ? nouvelleCle(def, new Set(Object.keys(valeur ?? {})), contexte, ajouter) : ajouter()) }, 'Ajouter une ligne'),
    ].filter(Boolean));
  }
  dessiner();
  zone.append(champRecherche, corps, pied);
  return zone;
}

export { copie, simple };
