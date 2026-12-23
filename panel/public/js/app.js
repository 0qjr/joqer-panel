import { api, avis, champ, formulaire, h } from './outils.js';
import { pageReglages } from './reglages.js';
import { nomEtat, pageAcces, pageAccueil, pageCompte, pageConsole, pageEquipe, pageHistorique, pageJoueurs, pageSauvegardes, pageVersions } from './pages.js';

const racine = document.getElementById('racine');
const PAGES = {
  '': ['Vue d’ensemble', pageAccueil], joueurs: ['Joueurs et staff', pageJoueurs], reglages: ['Réglages', pageReglages], versions: ['Versions', pageVersions],
  console: ['Console', (c) => pageConsole(c)], journal: ['Journal du jeu', (c) => pageConsole(c, 'journal')], sauvegardes: ['Sauvegardes', pageSauvegardes], acces: ['Clé et accès', pageAcces], historique: ['Historique', pageHistorique],
};
let compte = null;
let serveurs = [];
let ctx = null;
let source = null;
let dernierHash = '';

const marque = () => h('p', { class: 'marque' }, h('img', { src: '/logo.svg', alt: 'Joqer', width: 2200, height: 640 }));
const entree = (titre, ...contenu) => {
  fermerFlux();
  document.title = `${titre}, Joqer`;
  racine.replaceChildren(h('main', { class: 'entree' }, marque(), h('h1', null, titre), ...contenu.flat().filter(Boolean)));
  racine.querySelector('input')?.focus();
};
const motDePasse = (nom, auto) => champ(nom, { name: 'motDePasse', type: 'password', autocomplete: auto });

async function ecranConnexion() {
  const { discord } = await api('/connexion').catch(() => ({}));
  const erreur = { discord: 'La connexion avec Discord a échoué. Réessayez.', 'discord-inconnu': 'Ce compte Discord n’est lié à aucun compte. Connectez-vous avec votre mot de passe, puis liez-le dans « Mon compte ».' }[new URLSearchParams(location.hash.split('?')[1]).get('erreur')];
  entree('Connexion', erreur && h('p', { class: 'note grave' }, erreur), formulaire([champ('Adresse e-mail', { name: 'email', type: 'email', autocomplete: 'username' }), motDePasse('Mot de passe', 'current-password')], 'Se connecter', async (c) => { const r = await api('/connexion', c); if (r.code) ecranCode(); else await entrer(true); }),
    discord && h('a', { class: 'bouton', href: '/connexion/discord' }, 'Se connecter avec Discord'), h('p', { class: 'chapeau' }, 'Un compte s’ouvre avec une invitation de l’équipe Joqer.'));
}
function ecranCode() {
  entree('Entrez votre code', h('p', { class: 'chapeau' }, 'Il est affiché par l’application de codes de votre téléphone.'), formulaire(champ('Code à six chiffres', { name: 'code', inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: 7 }), 'Continuer', async (c) => { await api('/code', c); await entrer(true); }), h('button', { type: 'button', class: 'nu', onclick: async () => { await api('/deconnexion', {}); ecranConnexion(); } }, 'Changer de compte'));
}
async function ecranInvitation(jeton) {
  let i;
  try { i = await api('/invitation/lire', { jeton }); } catch (e) { entree('Invitation', h('p', { class: 'note grave' }, e.message), h('a', { href: '#/', onclick: () => setTimeout(demarrer) }, 'Aller à la connexion')); return; }
  entree(i.equipe ? 'Rejoindre l’équipe Joqer' : `Rejoindre ${i.serveur}`, h('p', { class: 'chapeau' }, i.existe ? `Vous avez déjà un compte avec ${i.email} : entrez son mot de passe.` : `Votre compte sera créé avec ${i.email}.`),
    formulaire([h('input', { type: 'email', name: 'email', value: i.email, autocomplete: 'username', hidden: true, readonly: true }), !i.existe && champ('Votre nom', { name: 'nom', autocomplete: 'name', maxlength: 60 }), i.existe ? motDePasse('Mot de passe', 'current-password') : champ('Choisissez un mot de passe', { name: 'motDePasse', type: 'password', autocomplete: 'new-password' }, '10 caractères au minimum.')], i.existe ? 'Accepter l’invitation' : 'Créer mon compte', async (c) => { const r = await api('/invitation', { jeton, nom: c.nom, motDePasse: c.motDePasse }); if (r.code) ecranCode(); else await entrer(true); }));
}

async function entrer(neuf) {
  const moi = await api('/moi');
  if (moi.code) { ecranCode(); return; }
  compte = moi.compte;
  if (neuf || /^#\/(connexion|code|invitation)/.test(location.hash)) history.replaceState(null, '', '#/');
  if (compte.equipe && !compte.double) history.replaceState(null, '', '#/compte');
  serveurs = await api('/serveurs').then((r) => r.serveurs);
  await naviguer();
}

function fermerFlux() { source?.close(); source = null; }
function ouvrirFlux(c) {
  fermerFlux();
  const es = new EventSource(`/api/serveurs/${c.serveur.id}/direct`);
  source = es;
  let premier = new Set();
  es.onopen = () => { premier = new Set(['console', 'journal']); };
  const recu = (type, fn) => es.addEventListener(type, (e) => fn(JSON.parse(e.data)));
  recu('etat', (e) => { c.etat = e; c.rafraichir(); c.publier('etat', e); });
  for (const type of ['console', 'journal']) {
    recu(type, (l) => {
      const entier = premier.delete(type);
      c[type] = entier ? l : [...c[type], ...l].slice(-1500);
      c.publier(type, l, entier);
    });
  }
}

async function contexte(id) {
  if (ctx?.serveur.id === id) return ctx;
  const serveur = await api(`/serveurs/${id}`);
  const abonnes = new Map();
  ctx = {
    compte, serveur, etat: serveur.etat, console: [], journal: [], brouillon: false,
    vider() { abonnes.clear(); this.brouillon = false; },
    ecouter(type, fn) { abonnes.set(type, [...(abonnes.get(type) ?? []), fn]); if (type === 'etat') fn(this.etat); else fn(this[type], true); },
    publier(type, ...v) { for (const fn of abonnes.get(type) ?? []) fn(...v); },
    rafraichir: dessinerCadre, recharger: () => naviguer(true), relireCompte, relireServeurs,
  };
  ouvrirFlux(ctx);
  return ctx;
}
async function relireCompte() { compte = (await api('/moi')).compte; if (ctx) ctx.compte = compte; serveurs = (await api('/serveurs').catch(() => ({ serveurs }))).serveurs; }
async function relireServeurs() { serveurs = (await api('/serveurs')).serveurs; }

let cadre = null;
let ici = { serveur: null, page: '' };
function dessinerCadre() {
  if (!cadre) {
    cadre = { haut: h('header'), menu: h('nav', { id: 'menu', 'aria-label': 'Menu principal' }), corps: h('main', { id: 'corps', tabindex: '-1' }) };
  }
  if (!cadre.haut.isConnected) {
    const cote = h('aside', { class: 'cote' }, cadre.haut, cadre.menu);
    racine.replaceChildren(cote, cadre.corps);
  }
  const s = ici.serveur && ctx?.serveur;
  const lien = (vers, nom, actif) => h('a', { href: vers, 'aria-current': actif ? 'page' : undefined }, nom);
  const ouvert = cadre.menu.classList.contains('ouvert');
  cadre.haut.replaceChildren(marque(), h('button', { type: 'button', class: 'nu bouton-menu', 'aria-expanded': String(ouvert), 'aria-controls': 'menu', onclick: () => { cadre.menu.classList.toggle('ouvert'); dessinerCadre(); } }, ouvert ? 'Fermer' : 'Menu'));
  if (cadre.menu.contains(document.activeElement) && document.activeElement.tagName === 'SELECT') return;
  cadre.menu.replaceChildren(...[
    s && (serveurs.length > 1 ? h('select', { 'aria-label': 'Serveur affiché', onchange: (e) => { location.hash = `#/s/${e.target.value}`; } }, serveurs.map((x) => h('option', { value: x.id, selected: x.id === s.id }, x.nom))) : h('p', { class: 'serveur' }, s.nom)),
    s && h('p', { class: `etat ${ctx.etat.joignable ? ctx.etat.marche : 'panne'}` }, nomEtat(ctx.etat)),
    s && h('div', null, Object.entries(PAGES).filter(([id]) => id !== 'acces' || s.role !== 'gestionnaire').map(([id, [nom]]) => lien(`#/s/${s.id}${id && `/${id}`}`, nom, ici.page === id))),
    h('div', { class: 'bas' }, !s && serveurs.length > 0 && lien(`#/s/${serveurs[0].id}`, serveurs.length > 1 ? 'Mes serveurs' : serveurs[0].nom), compte.equipe && compte.double && lien('#/equipe', 'Équipe Joqer', ici.page === 'equipe'), lien('#/compte', 'Mon compte', ici.page === 'compte'), h('button', { type: 'button', class: 'nu', onclick: async () => { await api('/deconnexion', {}).catch(() => {}); location.hash = '#/'; location.reload(); } }, 'Se déconnecter')),
  ].filter(Boolean));
}

let passage = 0;
async function naviguer(sur) {
  if (!compte) return;
  if (ctx?.brouillon && sur !== true && !confirm('Des réglages ne sont pas enregistrés. Quitter la page quand même ?')) { history.replaceState(null, '', dernierHash); return; }
  passage += 1;
  const moi = passage;
  dernierHash = location.hash || '#/';
  const [, premier, id, nom = '', reste] = (location.hash.split('?')[0] || '#/').split('/');
  let vue;
  try {
    if (premier === 'compte' || premier === 'equipe') {
      ctx?.vider();
      if (premier === 'equipe') { fermerFlux(); ctx = null; }
      ici = { serveur: null, page: premier };
      const c = { compte, relireCompte, relireServeurs, recharger: () => naviguer(true) };
      vue = await (premier === 'compte' ? pageCompte(c) : pageEquipe(c));
    } else {
      const cible = premier === 's' ? id : serveurs[0]?.id;
      if (!cible) {
        ici = { serveur: null, page: '' };
        vue = h('section', { class: 'page' }, h('h1', null, 'Aucun serveur'), h('p', { class: 'vide' }, 'Votre compte n’a accès à aucun serveur. Demandez une invitation à son propriétaire ou à l’équipe Joqer.'));
      } else {
        const c = await contexte(cible);
        c.vider();
        const connue = Object.hasOwn(PAGES, nom) ? nom : '';
        ici = { serveur: cible, page: connue };
        vue = await PAGES[connue][1](c, reste);
      }
    }
  } catch (e) {
    if (e.statut === 401) return;
    vue = h('section', { class: 'page' }, h('h1', null, 'Page indisponible'), h('p', { class: 'note grave' }, e.message));
  }
  if (moi !== passage) return;
  dessinerCadre();
  cadre.menu.classList.remove('ouvert');
  cadre.corps.replaceChildren(vue);
  document.title = `${vue.querySelector('h1')?.textContent ?? 'Panel'}, Joqer`;
  if (sur !== true) { scrollTo(0, 0); cadre.corps.focus({ preventScroll: true }); }
}

async function demarrer() {
  const invitation = /^#\/invitation\/([\w-]+)/.exec(location.hash);
  if (invitation) { await ecranInvitation(invitation[1]); return; }
  try { await entrer(); } catch (e) { if (e.statut !== 401) entree('Panel indisponible', h('p', { class: 'note grave' }, e.message)); }
}
addEventListener('joqer-deconnecte', ({ detail }) => { compte = null; ctx = null; if (detail?.code) ecranCode(); else ecranConnexion(); });
addEventListener('hashchange', () => { if (/^#\/invitation\//.test(location.hash)) demarrer(); else naviguer(); });
addEventListener('beforeunload', (e) => { if (ctx?.brouillon) e.preventDefault(); });
addEventListener('unhandledrejection', (e) => avis(e.reason?.message ?? 'Une erreur est survenue.', true));
demarrer();
