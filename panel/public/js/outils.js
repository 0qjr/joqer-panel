export function h(balise, props, ...enfants) {
  const e = document.createElement(balise);
  poser(e, props, enfants);
  return e;
}
const SVG = 'http://www.w3.org/2000/svg';
export function s(balise, props, ...enfants) {
  const e = document.createElementNS(SVG, balise);
  poser(e, props, enfants);
  return e;
}
function poser(e, props, enfants) {
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'value' || k === 'checked' || k === 'selected') e[k] = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...enfants.flat(3).filter((x) => x !== null && x !== undefined && x !== false));
}

export class ErreurApi extends Error {
  constructor(statut, corps) { super(corps?.erreur ?? 'Le panel ne répond pas. Vérifiez votre connexion.'); this.statut = statut; this.corps = corps ?? {}; }
}
export async function api(chemin, corps) {
  let r;
  try {
    r = await fetch(`/api${chemin}`, corps === undefined ? {} : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(corps) });
  } catch { throw new ErreurApi(0); }
  const json = await r.json().catch(() => null);
  if (!r.ok) {
    if (r.status === 401 && corps === undefined) dispatchEvent(new CustomEvent('joqer-deconnecte', { detail: json }));
    throw new ErreurApi(r.status, json);
  }
  return json;
}

let minuterie;
export function avis(texte, erreur = false) {
  const zone = document.getElementById('avis');
  zone.replaceChildren(h('p', { class: erreur ? 'erreur' : '' }, texte));
  clearTimeout(minuterie);
  minuterie = setTimeout(() => zone.replaceChildren(), erreur ? 9000 : 4500);
}

export function bouton(texte, action, classe = '', props = {}) {
  const b = h('button', { type: 'button', class: classe, ...props }, texte);
  b.addEventListener('click', async () => {
    b.disabled = true;
    b.setAttribute('aria-busy', 'true');
    try { await action(b); } catch (e) { avis(e.message, true); }
    b.disabled = false;
    b.removeAttribute('aria-busy');
  });
  return b;
}

export function formulaire(champs, texte, envoi, { classe = '', annuler } = {}) {
  const erreur = h('p', { class: 'message-erreur', role: 'alert' });
  const valider = h('button', { class: `plein ${classe}`, type: 'submit' }, texte);
  const f = h('form', { novalidate: true }, champs, erreur, h('div', { class: 'boutons' }, valider, annuler));
  f.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    erreur.textContent = '';
    valider.disabled = true;
    try { await envoi(Object.fromEntries(new FormData(f))); } catch (e) { erreur.textContent = e.message; }
    valider.disabled = false;
  });
  return f;
}
export const champ = (nom, props, aide) => h('label', { class: 'champ' }, h('span', null, nom), props.options
  ? h('select', { name: props.name }, props.options.map(([v, t]) => h('option', { value: v, selected: v === props.value }, t)))
  : h('input', props), aide && h('small', null, aide));

export function dialogue(titre, contenu) {
  const d = h('dialog', { 'aria-label': titre }, h('h2', null, titre));
  const fermer = () => d.close();
  d.append(...[contenu(fermer)].flat());
  d.addEventListener('close', () => d.remove());
  document.body.append(d);
  d.showModal();
  d.querySelector('input:not([type=hidden]), select, textarea')?.focus();
  return d;
}
export const annuler = (fermer, texte = 'Annuler') => h('button', { type: 'button', class: 'nu', onclick: fermer }, texte);
export function confirmer(titre, texte, action, fn, danger = false) {
  dialogue(titre, (fermer) => [h('p', null, texte), formulaire([], action, async () => { await fn(); fermer(); }, { classe: danger ? 'danger' : '', annuler: annuler(fermer) })]);
}
export function montrerLien(titre, texte, lien) {
  dialogue(titre, (fermer) => [h('p', null, texte), h('code', { class: 'a-copier' }, lien), h('div', { class: 'boutons' }, bouton('Copier', async () => { await navigator.clipboard.writeText(lien); avis('Copié.'); }, 'plein'), annuler(fermer, 'Fermer'))]);
}

const jourHeure = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const heure = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
export const date = (t) => (t ? jourHeure.format(new Date(t * 1000)) : 'jamais');
export const aHeure = (t) => heure.format(new Date(t * 1000));
export const taille = (o) => (o > 1048576 ? `${(o / 1048576).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} Mo` : `${Math.max(1, Math.round(o / 1024))} Ko`);
export function duree(depuis) {
  const m = Math.max(0, Math.floor((Date.now() / 1000 - depuis) / 60));
  if (m < 1) return 'moins d’une minute';
  if (m < 60) return `${m} min`;
  return m < 1440 ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}` : `${Math.floor(m / 1440)} j ${Math.floor((m % 1440) / 60)} h`;
}
export const pluriel = (n, mot, mots = `${mot}s`) => `${n.toLocaleString('fr-FR')} ${n > 1 ? mots : mot}`;
export const RANGS = { user: 'Joueur', helper: 'Helper', moderator: 'Modérateur', admin: 'Administrateur', owner: 'Propriétaire' };
export const ROLES = { proprietaire: 'Propriétaire', gestionnaire: 'Gestionnaire', equipe: 'Équipe Joqer' };
export function tableau(colonnes, lignes, vide) {
  if (!lignes.length) return h('p', { class: 'vide' }, vide);
  return h('div', { class: 'defile' }, h('table', null, h('thead', null, h('tr', null, colonnes.map((c) => h('th', { scope: 'col' }, c)))), h('tbody', null, lignes.map((l) => h('tr', null, l.map((c) => h('td', null, c)))))));
}
