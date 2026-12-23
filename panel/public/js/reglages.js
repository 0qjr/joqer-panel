import { api, avis, bouton, confirmer, h, pluriel } from './outils.js';
import { copie, editeur, simple } from './champs.js';
import { complete, empreinte, verifier } from './schema.js';

const estSecret = (def) => def.type === 'dictionnaire' && def.valeurs.secret === true;
const sansMasque = (def, v) => (estSecret(def) ? Object.fromEntries(Object.entries(v).filter(([, x]) => !String(x).startsWith('•'))) : v);
const sansAccent = (t) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

export async function pageReglages(ctx, sectionVoulue) {
  const donnees = await api(`/serveurs/${ctx.serveur.id}/reglages`);
  if (!donnees.pret) return h('section', { class: 'page' }, h('h1', null, 'Réglages'), h('p', { class: 'vide' }, 'La machine du serveur n’a pas encore envoyé la liste des réglages. Elle arrive dès que l’agent est en marche.'));
  let { numero } = donnees;
  let valeurs = donnees.valeurs;
  const defs = new Map(donnees.reglages.map((d) => [d.cle, d]));
  const brouillon = new Map();
  const erreurs = new Map();

  const enregistree = (def) => complete(def, valeurs[def.cle]);
  const actuelle = (def) => (brouillon.has(def.cle) ? brouillon.get(def.cle) ?? def.defaut : enregistree(def));
  const contexte = { objets: new Map() };
  const relireObjets = () => {
    contexte.objets.clear();
    const def = defs.get('Items');
    if (def) for (const [cle, o] of Object.entries(actuelle(def))) contexte.objets.set(cle, o.label || cle);
  };
  relireObjets();

  const page = h('section', { class: 'page reglages' });
  const sommaire = h('nav', { 'aria-label': 'Sections des réglages' });
  const zone = h('div', { class: 'formulaire' });
  const barre = h('div', { class: 'enregistrer', hidden: true });
  const recherche = h('input', { type: 'search', placeholder: 'Chercher un réglage', 'aria-label': 'Chercher un réglage', oninput: () => afficher() });
  let section = donnees.sections.find((x) => x.id === sectionVoulue) ?? donnees.sections[0];

  const controler = (def) => {
    if (!brouillon.has(def.cle) || brouillon.get(def.cle) === null) return erreurs.delete(def.cle);
    const r = verifier(def, sansMasque(def, brouillon.get(def.cle)), new Set(contexte.objets.keys()));
    return r.erreur ? erreurs.set(def.cle, r.erreur) : erreurs.delete(def.cle);
  };

  function rangee(def, avecSection) {
    const id = `r-${def.cle}`;
    const large = !simple(def.type);
    const message = h('p', { class: 'message-erreur', id: `${id}-e` });
    const origine = h('button', { type: 'button', class: 'nu origine', onclick: () => {
      if (valeurs[def.cle] === undefined) brouillon.delete(def.cle); else brouillon.set(def.cle, null);
      if (def.cle === 'Items') relireObjets();
      controler(def);
      remplir();
      etat();
    } }, 'Remettre la valeur d’origine');
    const corps = h('div', { class: 'valeur' });
    const bloc = h('div', { class: `reglage${large ? ' large' : ''}` }, h('div', { class: 'intitule' }, avecSection && h('small', null, donnees.sections.find((x) => x.id === def.section).nom), h(large ? 'h3' : 'label', large ? null : { for: id }, def.nom), def.aide && h('p', null, def.aide)), corps, h('div', { class: 'suite-reglage' }, message, origine));
    function etat() {
      const modifie = brouillon.has(def.cle);
      bloc.classList.toggle('modifie', modifie);
      origine.hidden = modifie ? brouillon.get(def.cle) === null : valeurs[def.cle] === undefined;
      message.textContent = erreurs.get(def.cle) ?? '';
      bloc.classList.toggle('faux', erreurs.has(def.cle));
      dessinerBarre();
    }
    function remplir() {
      corps.replaceChildren(editeur(def, copie(actuelle(def)), (v) => {
        if (v !== undefined && empreinte(v) === empreinte(enregistree(def))) brouillon.delete(def.cle);
        else brouillon.set(def.cle, v ?? '');
        if (def.cle === 'Items') relireObjets();
        controler(def);
        etat();
      }, contexte, large ? undefined : id));
    }
    remplir();
    etat();
    return bloc;
  }

  function dessinerSommaire() {
    const groupes = Map.groupBy(donnees.sections, (x) => x.groupe);
    sommaire.replaceChildren(recherche, ...[...groupes].flatMap(([nom, liste]) => [h('h2', null, nom), ...liste.map((x) => {
      const n = donnees.reglages.filter((d) => d.section === x.id && brouillon.has(d.cle)).length;
      return h('a', { href: `#/s/${ctx.serveur.id}/reglages/${x.id}`, 'aria-current': !recherche.value && x === section ? 'page' : undefined, onclick: (e) => { e.preventDefault(); section = x; recherche.value = ''; history.replaceState(null, '', e.currentTarget.href); afficher(); scrollTo(0, 0); } }, x.nom, n > 0 && h('b', { 'aria-label': pluriel(n, 'changement') }, n));
    })]));
  }

  function afficher() {
    const mots = sansAccent(recherche.value.trim()).split(/\s+/).filter(Boolean);
    const vues = mots.length
      ? donnees.reglages.filter((d) => { const t = sansAccent(`${d.nom} ${d.aide ?? ''} ${donnees.sections.find((x) => x.id === d.section).nom}`); return mots.every((m) => t.includes(m)); })
      : donnees.reglages.filter((d) => d.section === section.id);
    const garde = document.activeElement === recherche;
    zone.replaceChildren(h('h1', null, mots.length ? pluriel(vues.length, 'réglage trouvé', 'réglages trouvés') : section.nom), !mots.length && section.aide ? h('p', { class: 'chapeau' }, section.aide) : '', ...vues.slice(0, 60).map((d) => rangee(d, mots.length > 0)));
    dessinerSommaire();
    if (garde) recherche.focus();
  }

  function dessinerBarre() {
    const n = brouillon.size;
    barre.hidden = n === 0;
    ctx.brouillon = n > 0;
    if (!n) return;
    const faux = [...erreurs.keys()];
    barre.replaceChildren(
      h('p', null, pluriel(n, 'changement non enregistré', 'changements non enregistrés'), faux.length > 0 && h('span', { class: 'message-erreur' }, ` À corriger : ${faux.map((c) => defs.get(c).nom).join(', ')}`)),
      h('div', { class: 'boutons' },
        h('button', { type: 'button', class: 'nu', onclick: () => confirmer('Annuler les changements ?', 'Tout ce qui n’est pas enregistré sera perdu.', 'Annuler les changements', async () => { brouillon.clear(); erreurs.clear(); relireObjets(); afficher(); dessinerBarre(); }, true) }, 'Annuler'),
        bouton('Enregistrer', enregistrer, 'plein', { disabled: faux.length > 0 })));
  }

  async function enregistrer() {
    let r;
    try {
      r = await api(`/serveurs/${ctx.serveur.id}/reglages`, { base: numero, changements: Object.fromEntries(brouillon) });
    } catch (e) {
      for (const [cle, texte] of Object.entries(e.corps?.erreurs ?? {})) erreurs.set(cle, texte);
      const premier = defs.get([...erreurs.keys()][0]);
      if (e.corps?.erreurs && premier) { section = donnees.sections.find((x) => x.id === premier.section); recherche.value = ''; }
      afficher();
      dessinerBarre();
      throw e;
    }
    ({ valeurs } = await api(`/serveurs/${ctx.serveur.id}/reglages`));
    numero = r.numero;
    ctx.serveur.version = numero;
    brouillon.clear();
    erreurs.clear();
    relireObjets();
    afficher();
    dessinerBarre();
    ctx.rafraichir();
    avis(`Enregistré, version ${numero}.`);
  }

  afficher();
  page.append(sommaire, zone, barre);
  return page;
}
