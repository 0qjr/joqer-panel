import { RANGS, ROLES, aHeure, annuler, api, avis, bouton, champ, confirmer, date, dialogue, duree, formulaire, h, montrerLien, pluriel, tableau, taille } from './outils.js';
import { places } from './places.js';

export const MARCHE = { arrete: 'Arrêté', demarre: 'Démarrage en cours', enligne: 'En ligne', arret: 'Arrêt en cours', panne: 'Arrêté après une erreur' };
export const nomEtat = (e) => (e.joignable ? MARCHE[e.marche] : 'Machine injoignable');
export const pastille = (e) => h('span', { class: `etat ${e.joignable ? e.marche : 'panne'}` }, nomEtat(e));
const page = (titre, ...contenu) => h('section', { class: 'page' }, h('h1', null, titre), ...contenu);
const agir = (ctx, nom, corps = {}) => api(`/serveurs/${ctx.serveur.id}/actions/${nom}`, corps);

export function pageAccueil(ctx) {
  const lieu = places();
  const titre = h('div', { class: 'tete' });
  const alerte = h('div');
  const liste = h('div', { class: 'presents' });
  const s = ctx.serveur;
  const lancer = (nom, mot) => async () => { await agir(ctx, nom); avis(mot); };
  function dessiner(e) {
    lieu.placer(e);
    const enMarche = ['enligne', 'demarre'].includes(e.marche);
    const occupe = !e.joignable || ['demarre', 'arret'].includes(e.marche);
    titre.replaceChildren(h('div', null, h('h1', null, s.nom), h('p', null, pastille(e), enMarche && e.depuis > 0 && ` depuis ${duree(e.depuis)}`)),
      h('div', { class: 'boutons' }, enMarche
        ? [bouton('Annonce', () => annonce(ctx), '', { disabled: !e.lien }), bouton('Arrêter', () => confirmer('Arrêter le serveur ?', `Les joueurs sont enregistrés puis déconnectés${e.joueurs.length ? ` : ${pluriel(e.joueurs.length, 'joueur')} en ligne` : ''}.`, 'Arrêter le serveur', lancer('stop', 'Serveur arrêté.'), true), '', { disabled: occupe }), bouton('Redémarrer', () => confirmer('Redémarrer le serveur ?', `Les joueurs sont enregistrés puis déconnectés${e.joueurs.length ? ` : ${pluriel(e.joueurs.length, 'joueur')} en ligne` : ''}.`, 'Redémarrer', lancer('restart', 'Redémarrage lancé.')), 'plein', { disabled: occupe })]
        : bouton('Démarrer', lancer('start', 'Démarrage lancé.'), 'plein', { disabled: occupe })));
    alerte.replaceChildren(...[
      !e.joignable && h('p', { class: 'note grave' }, 'La machine du serveur ne répond plus. Si cela dure plus de quelques minutes, prévenez l’équipe Joqer.'),
      e.joignable && e.marche === 'panne' && h('p', { class: 'note grave' }, 'Le serveur s’est arrêté tout seul. La cause est à la fin de la ', h('a', { href: `#/s/${s.id}/console` }, 'console'), '.'),
      e.lien && s.version > e.reglages && h('p', { class: 'note' }, `Redémarrez le serveur pour appliquer la version ${s.version} de vos réglages. Il tourne avec ${e.reglages ? `la version ${e.reglages}` : 'les réglages d’origine'}.`),
      e.refus.length > 0 && h('p', { class: 'note grave' }, `Le serveur a refusé ${pluriel(e.refus.length, 'réglage')} : ${e.refus.join(' ; ')}`),
    ].filter(Boolean));
    liste.replaceChildren(...(e.joueurs.length
      ? e.joueurs.map((j) => h('p', { onpointerenter: () => lieu.designer(j.id), onpointerleave: () => lieu.designer(null) }, h('strong', null, j.nom), h('span', null, j.personnage ?? 'choisit son personnage'), h('small', null, `${j.ping} ms`)))
      : [h('p', { class: 'vide' }, enMarche ? 'Personne n’est connecté pour le moment.' : 'Le serveur est arrêté.')]));
  }
  ctx.ecouter('etat', dessiner);
  return h('section', { class: 'page accueil' }, titre, alerte, lieu.racine, liste);
}
const annonce = (ctx) => dialogue('Annonce à tous les joueurs', (fermer) => formulaire(champ('Message', { name: 'texte', maxlength: 300, autocomplete: 'off' }), 'Envoyer l’annonce', async (c) => { await agir(ctx, 'annonce', c); fermer(); avis('Annonce envoyée.'); }, { annuler: annuler(fermer) }));

const DUREES = [['1', '1 heure'], ['6', '6 heures'], ['24', '1 jour'], ['72', '3 jours'], ['168', '7 jours'], ['720', '30 jours'], ['0', 'Définitif']];
const qui = (j) => ({ compte: j.compte, nom: j.nom });
function boutonsJoueur(ctx, j, apres) {
  const fait = (texte) => { avis(texte); apres?.(); };
  return h('div', { class: 'boutons' },
    j.enligne && h('button', { type: 'button', class: 'nu', onclick: () => dialogue(`Expulser ${j.nom}`, (f) => formulaire(champ('Motif, montré au joueur', { name: 'motif', maxlength: 200, autocomplete: 'off' }), 'Expulser', async (c) => { await agir(ctx, 'expulser', { ...qui(j), ...c }); f(); fait(`${j.nom} est expulsé.`); }, { classe: 'danger', annuler: annuler(f) })) }, 'Expulser'),
    h('button', { type: 'button', class: 'nu', onclick: () => dialogue(`Bannir ${j.nom}`, (f) => formulaire([champ('Motif, montré au joueur', { name: 'motif', maxlength: 200, autocomplete: 'off' }), champ('Durée', { name: 'heures', options: DUREES, value: '24' })], 'Bannir', async (c) => { await agir(ctx, 'bannir', { ...qui(j), motif: c.motif, heures: Number(c.heures) }); f(); fait(`${j.nom} est banni.`); }, { classe: 'danger', annuler: annuler(f) })) }, 'Bannir'),
    h('button', { type: 'button', class: 'nu', onclick: () => dialogue(`Rang de ${j.nom}`, (f) => formulaire(champ('Rang', { name: 'rang', options: Object.entries(RANGS), value: j.rang }), 'Changer le rang', async (c) => { await agir(ctx, 'rang', { ...qui(j), ...c }); f(); fait(`${j.nom} : ${RANGS[c.rang]}.`); }, { annuler: annuler(f) })) }, 'Rang'));
}
export function pageJoueurs(ctx) {
  const zone = h('div');
  let onglet = 'enligne';
  let etat = ctx.etat;
  const besoin = () => (etat.lien ? null : h('p', { class: 'vide' }, 'Démarrez le serveur pour voir et gérer les joueurs.'));
  const vues = {
    enligne: () => tableau(['Joueur', 'Personnage', 'Rang', 'Latence', ''], etat.joueurs.map((j) => [h('strong', null, j.nom), j.personnage ?? 'choisit son personnage', RANGS[j.rang] ?? j.rang, `${j.ping} ms`, boutonsJoueur(ctx, { ...j, enligne: true })]), 'Aucun joueur en ligne.'),
    async staff() {
      const { resultat } = await agir(ctx, 'membres');
      return tableau(['Membre', 'Rang', 'Vu', ''], (resultat ?? []).map((j) => [h('strong', null, j.nom), RANGS[j.rang] ?? j.rang, j.enligne ? 'en ligne' : date(j.vu), boutonsJoueur(ctx, j, dessiner)]), 'Aucun membre du staff. Cherchez un joueur pour lui donner un rang.');
    },
    async bannis() {
      const { resultat } = await agir(ctx, 'bans');
      return tableau(['Joueur', 'Motif', 'Jusqu’au', ''], (resultat ?? []).map((j) => [h('strong', null, j.nom), j.motif ?? '', j.definitif ? 'définitif' : date(j.fin), bouton('Débannir', () => confirmer(`Débannir ${j.nom} ?`, 'Il pourra se reconnecter tout de suite.', 'Débannir', async () => { await agir(ctx, 'debannir', qui(j)); avis(`${j.nom} est débanni.`); dessiner(); }), 'nu')]), 'Aucun joueur banni.');
    },
    chercher() {
      const resultats = h('div');
      return h('div', null, formulaire(champ('Nom du joueur', { name: 'texte', maxlength: 64, autocomplete: 'off' }, 'Trouve aussi les joueurs qui ne sont pas connectés.'), 'Chercher', async (c) => {
        const { resultat } = await agir(ctx, 'rechercher', c);
        resultats.replaceChildren(tableau(['Joueur', 'Rang', 'Vu', ''], (resultat ?? []).map((j) => [h('strong', null, j.nom), RANGS[j.rang] ?? j.rang, j.enligne ? 'en ligne' : date(j.vu), boutonsJoueur(ctx, j)]), 'Aucun joueur ne porte ce nom.'));
      }), resultats);
    },
  };
  const onglets = h('div', { class: 'onglets', role: 'tablist' });
  let passage = 0;
  async function dessiner() {
    passage += 1;
    const moi = passage;
    onglets.replaceChildren(...[['enligne', `En ligne (${etat.joueurs.length})`], ['staff', 'Staff'], ['bannis', 'Bannis'], ['chercher', 'Chercher']].map(([id, nom]) => h('button', { type: 'button', role: 'tab', 'aria-selected': String(id === onglet), onclick: () => { onglet = id; dessiner(); } }, nom)));
    const manque = besoin();
    if (manque) { zone.replaceChildren(manque); return; }
    try {
      const vue = await vues[onglet]();
      if (moi === passage) zone.replaceChildren(vue);
    } catch (e) { if (moi === passage) zone.replaceChildren(h('p', { class: 'note grave' }, e.message)); }
  }
  ctx.ecouter('etat', (e) => {
    const change = etat.lien !== e.lien;
    etat = e;
    if (change || onglet === 'enligne') dessiner();
  });
  return page('Joueurs et staff', onglets, zone);
}

export function pageConsole(ctx, quoi = 'console') {
  const flux = h('div', { class: 'console', tabindex: '0', role: 'log', 'aria-label': quoi === 'console' ? 'Console du serveur' : 'Journal du jeu' });
  let cherche = '';
  let suivre = true;
  let toutes = [];
  const ligne = (l) => h('p', { class: quoi === 'console' ? (/error|erreur/i.test(l.texte) ? 'rouge' : /warn|attention/i.test(l.texte) ? 'jaune' : '') : '' }, h('time', null, aHeure(l.t)), quoi === 'journal' && h('b', null, l.module), quoi === 'journal' && l.acteur && `${l.acteur} `, l.texte);
  const garde = (l) => !cherche || `${l.module ?? ''} ${l.acteur ?? ''} ${l.texte}`.toLowerCase().includes(cherche);
  const enBas = () => { if (suivre) flux.scrollTop = flux.scrollHeight; };
  const tout = () => {
    const vues = toutes.filter(garde);
    flux.replaceChildren(...(vues.length ? vues.map(ligne) : [h('p', { class: 'vide' }, cherche ? 'Aucune ligne ne correspond.' : 'Rien à afficher pour le moment.')]));
    enBas();
  };
  flux.addEventListener('scroll', () => { suivre = flux.scrollHeight - flux.scrollTop - flux.clientHeight < 40; });
  ctx.ecouter(quoi, (lignes, entier) => {
    if (entier || !toutes.length || cherche) { toutes = entier ? [...lignes] : [...toutes, ...lignes].slice(-1500); tout(); return; }
    toutes.push(...lignes);
    flux.append(...lignes.map(ligne));
    while (toutes.length > 1500) { toutes.shift(); flux.firstChild.remove(); }
    enBas();
  });
  tout();
  requestAnimationFrame(enBas);
  return h('section', { class: 'page pleine' }, h('div', { class: 'tete' }, h('h1', null, quoi === 'console' ? 'Console' : 'Journal du jeu'), h('input', { type: 'search', placeholder: 'Filtrer', 'aria-label': 'Filtrer les lignes', oninput: (e) => { cherche = e.target.value.toLowerCase(); tout(); } })), flux);
}

export function pageSauvegardes(ctx) {
  const zone = h('div');
  ctx.ecouter('etat', (e) => zone.replaceChildren(tableau(['Date', 'Taille'], e.sauvegardes.map((x) => [date(x.date), taille(x.taille)]), 'Aucune sauvegarde pour le moment.')));
  return page('Sauvegardes', h('p', { class: 'chapeau' }, 'La base de données de vos joueurs est copiée et chiffrée chaque jour. Les 30 dernières copies sont gardées. Pour en remettre une en place, écrivez à l’équipe Joqer avec sa date.'), h('div', { class: 'boutons' }, bouton('Sauvegarder maintenant', async () => { const r = await agir(ctx, 'backup'); avis(r.enCours ? 'La sauvegarde continue, elle va apparaître ici.' : 'Sauvegarde terminée.'); }, 'plein')), zone);
}
export async function pageVersions(ctx) {
  const { versions } = await api(`/serveurs/${ctx.serveur.id}/versions`);
  const revenir = (n) => confirmer(n ? `Revenir à la version ${n} ?` : 'Revenir aux réglages d’origine ?', 'Une nouvelle version est créée : vous pourrez toujours annuler ce retour.', 'Revenir', async () => {
    const r = await api(`/serveurs/${ctx.serveur.id}/versions/${n}`, {});
    ctx.serveur.version = r.numero;
    avis(r.change ? `Fait, version ${r.numero}. Redémarrez le serveur pour l’appliquer.` : 'Rien à changer : ces réglages sont déjà en place.');
    ctx.recharger();
  });
  return page('Versions des réglages', h('p', { class: 'chapeau' }, 'Chaque enregistrement garde une copie complète de vos réglages.'),
    tableau(['Version', 'Changements', 'Par', 'Date', ''], [...versions.map((v, i) => [String(v.numero), v.changements.slice(0, 6).join(', ') + (v.changements.length > 6 ? ` et ${v.changements.length - 6} de plus` : ''), v.auteur, date(v.cree), i === 0 ? 'actuelle' : bouton('Revenir à celle-ci', async () => revenir(v.numero), 'nu')]), ...(versions.length ? [['0', 'Réglages d’origine', 'Joqer', '', bouton('Revenir à celle-ci', async () => revenir(0), 'nu')]] : [])], 'Aucun changement pour le moment : le serveur utilise les réglages d’origine.'));
}
const lignesHistorique = (l) => [date(l.cree), l.auteur, h('span', null, l.action, l.details && h('small', null, ` ${l.details}`)), l.resultat];
export async function pageHistorique(ctx) {
  const { lignes } = await api(`/serveurs/${ctx.serveur.id}/historique`);
  return page('Historique du panel', h('p', { class: 'chapeau' }, 'Tout ce qui a été fait sur ce serveur depuis le panel, et par qui.'), tableau(['Date', 'Par', 'Action', 'Résultat'], lignes.map(lignesHistorique), 'Rien pour le moment.'));
}

export async function pageAcces(ctx) {
  const id = ctx.serveur.id;
  const { membres, invitations } = await api(`/serveurs/${id}/acces`);
  const equipe = ctx.serveur.role === 'equipe';
  const inviter = () => dialogue('Inviter quelqu’un', (f) => formulaire([champ('Adresse e-mail', { name: 'email', type: 'email', autocomplete: 'off' }), equipe && champ('Rôle', { name: 'role', options: [['gestionnaire', 'Gestionnaire'], ['proprietaire', 'Propriétaire']] })], 'Créer l’invitation', async (c) => {
    const { lien } = await api(`/serveurs/${id}/acces`, c);
    f();
    ctx.recharger();
    montrerLien('Invitation prête', `Envoyez ce lien à ${c.email}. Il sert une seule fois, pendant 7 jours.`, lien);
  }, { annuler: annuler(f) }));
  return page('Clé et accès',
    h('h2', null, 'Clé Cfx.re'),
    h('p', { class: 'chapeau' }, ctx.serveur.cle ? `Clé enregistrée le ${date(ctx.serveur.cle)}. Elle est chiffrée et ne peut plus être relue, seulement remplacée.` : 'Aucune clé enregistrée ici : le serveur utilise celle de sa machine.'),
    formulaire(champ(ctx.serveur.cle ? 'Nouvelle clé' : 'Votre clé', { name: 'cle', type: 'password', autocomplete: 'off', spellcheck: 'false', placeholder: 'cfxk_' }, 'À créer sur portal.cfx.re. Elle prend effet au prochain démarrage.'), 'Enregistrer la clé', async (c) => { ctx.serveur.cle = (await api(`/serveurs/${id}/cle`, c)).cle; avis('Clé enregistrée.'); ctx.recharger(); },
      { annuler: ctx.serveur.cle && h('button', { type: 'button', class: 'nu', onclick: () => confirmer('Retirer la clé ?', 'Au prochain démarrage, le serveur utilisera la clé de sa machine.', 'Retirer la clé', async () => { await api(`/serveurs/${id}/cle/retirer`, {}); ctx.serveur.cle = null; ctx.recharger(); }, true) }, 'Retirer la clé') }),
    h('div', { class: 'tete' }, h('h2', null, 'Personnes qui ont accès à ce panel'), h('button', { type: 'button', onclick: inviter }, 'Inviter')),
    h('p', { class: 'chapeau' }, 'Un gestionnaire peut tout faire, sauf changer la clé et les accès.'),
    tableau(['Personne', 'Rôle', 'Double authentification', 'Vu', ''], [
      ...membres.map((m) => [h('span', null, h('strong', null, m.nom), h('small', null, ` ${m.email}`)), ROLES[m.role], m.double ? 'oui' : 'non', date(m.vu), (equipe || m.role !== 'proprietaire') && bouton('Retirer', async () => confirmer(`Retirer l’accès de ${m.nom} ?`, 'Cette personne ne verra plus ce serveur.', 'Retirer l’accès', async () => { await api(`/serveurs/${id}/acces/retirer`, { compte: m.id }); ctx.recharger(); }, true), 'nu')]),
      ...invitations.map((i) => [i.email, ROLES[i.role], '', `invitation valable jusqu’au ${date(i.expire)}`, bouton('Annuler', async () => { await api(`/serveurs/${id}/acces/retirer`, { email: i.email }); ctx.recharger(); }, 'nu')]),
    ], 'Personne pour le moment.'));
}

export async function pageCompte(ctx) {
  const { compte } = ctx;
  const maj = async () => { await ctx.relireCompte(); ctx.recharger(); };
  const erreur = new URLSearchParams(location.hash.split('?')[1]).get('erreur');
  const activer = async () => {
    const { cle, lien } = await api('/compte/double/preparer', {});
    dialogue('Double authentification', (f) => [
      h('ol', { class: 'etapes' }, h('li', null, 'Ouvrez une application de codes sur votre téléphone (Google Authenticator, Authy, 1Password…).'), h('li', null, 'Choisissez « saisir une clé » et entrez celle-ci :', h('code', { class: 'a-copier' }, cle), h('small', null, 'Sur ce téléphone ? ', h('a', { href: lien }, 'Ouvrir l’application'))), h('li', null, 'Entrez le code à six chiffres qu’elle affiche.')),
      formulaire(champ('Code', { name: 'code', inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: 7 }), 'Activer', async (c) => { await api('/compte/double/activer', c); f(); avis('Double authentification activée.'); await maj(); }, { annuler: annuler(f) })]);
  };
  return page('Mon compte',
    erreur && h('p', { class: 'note grave' }, 'Ce compte Discord est déjà lié à quelqu’un d’autre.'),
    compte.equipe && !compte.double && h('p', { class: 'note' }, 'Vous faites partie de l’équipe Joqer : activez la double authentification pour ouvrir les serveurs.'),
    h('h2', null, 'Double authentification'),
    h('p', { class: 'chapeau' }, compte.double ? 'Active. Un code vous est demandé à chaque connexion.' : 'Un code de votre téléphone en plus du mot de passe. Même si quelqu’un trouve votre mot de passe, il n’entre pas.'),
    compte.double
      ? !compte.equipe && h('div', { class: 'boutons' }, h('button', { type: 'button', onclick: () => dialogue('Retirer la double authentification', (f) => formulaire(champ('Code actuel', { name: 'code', inputmode: 'numeric', maxlength: 7 }), 'Retirer', async (c) => { await api('/compte/double/retirer', c); f(); await maj(); }, { classe: 'danger', annuler: annuler(f) })) }, 'Retirer'))
      : h('div', { class: 'boutons' }, bouton('Activer la double authentification', activer, 'plein')),
    h('h2', null, 'Nom'),
    formulaire(champ('Nom affiché dans l’historique', { name: 'nom', value: compte.nom, maxlength: 60, autocomplete: 'name' }), 'Changer le nom', async (c) => { await api('/compte/nom', c); avis('Nom changé.'); await maj(); }),
    h('h2', null, 'Mot de passe'),
    formulaire([compte.motDePasse && champ('Mot de passe actuel', { name: 'ancien', type: 'password', autocomplete: 'current-password' }), champ('Nouveau mot de passe', { name: 'nouveau', type: 'password', autocomplete: 'new-password' }, '10 caractères au minimum. Vos autres appareils seront déconnectés.')], 'Changer le mot de passe', async (c) => { await api('/compte/mot-de-passe', c); avis('Mot de passe changé.'); ctx.recharger(); }),
    compte.discordPossible && [h('h2', null, 'Discord'), h('p', { class: 'chapeau' }, compte.discord ? `Lié à ${compte.discord}.` : 'Liez votre compte pour vous connecter en un clic.'), h('div', { class: 'boutons' }, compte.discord ? bouton('Délier', async () => { await api('/compte/discord/delier', {}); await maj(); }) : h('a', { class: 'bouton', href: '/connexion/discord' }, 'Lier mon compte Discord'))]);
}

export async function pageEquipe(ctx) {
  const d = await api('/equipe');
  const ajouterServeur = () => dialogue('Nouveau serveur', (f) => formulaire([champ('Nom', { name: 'nom', maxlength: 60, autocomplete: 'off' }), champ('Machine', { name: 'agent', options: d.agents.map((a) => [String(a.id), a.nom]) })], 'Créer le serveur', async (c) => { const { id } = await api('/equipe/serveurs', c); f(); await ctx.relireServeurs(); ctx.recharger(); montrerLien('Serveur créé', 'Ajoutez cet identifiant et le dossier de la base dans agent.json sur la machine, puis relancez l’agent.', id); }, { annuler: annuler(f) }));
  const ajouterMachine = () => dialogue('Nouvelle machine', (f) => formulaire(champ('Nom', { name: 'nom', maxlength: 60, autocomplete: 'off' }), 'Ajouter la machine', async (c) => { const { jeton } = await api('/equipe/agents', c); f(); ctx.recharger(); montrerLien('Machine ajoutée', 'Copiez ce jeton dans agent.json sur la machine. Il ne sera plus jamais affiché.', jeton); }, { annuler: annuler(f) }));
  const inviter = () => dialogue('Inviter dans l’équipe', (f) => [h('p', null, 'Cette personne pourra ouvrir et gérer tous les serveurs.'), formulaire(champ('Adresse e-mail', { name: 'email', type: 'email', autocomplete: 'off' }), 'Créer l’invitation', async (c) => { const { lien } = await api('/equipe/inviter', c); f(); montrerLien('Invitation prête', `Envoyez ce lien à ${c.email}. Il sert une seule fois, pendant 7 jours.`, lien); }, { annuler: annuler(f) })]);
  const titre = (t, texte, fn) => h('div', { class: 'tete' }, h('h2', null, t), texte && h('button', { type: 'button', onclick: fn }, texte));
  return page('Équipe Joqer',
    titre('Serveurs', d.agents.length > 0 && 'Nouveau serveur', ajouterServeur),
    tableau(['Serveur', 'État', 'Joueurs', 'Propriétaire', 'Machine'], d.serveurs.map((x) => [h('a', { href: `#/s/${x.id}` }, x.nom), pastille(x.etat), x.etat.max ? `${x.etat.joueurs} sur ${x.etat.max}` : String(x.etat.joueurs), x.proprietaire ?? 'aucun', x.agent ?? '']), 'Aucun serveur.'),
    titre('Machines', 'Nouvelle machine', ajouterMachine),
    tableau(['Machine', 'Vue'], d.agents.map((a) => [a.nom, date(a.vu)]), 'Aucune machine.'),
    titre('Comptes', 'Inviter dans l’équipe', inviter),
    tableau(['Personne', 'Rôle', 'Serveurs', 'Double authentification', 'Vu', ''], d.comptes.map((c) => [h('span', null, h('strong', null, c.nom), h('small', null, ` ${c.email}`)), c.equipe ? 'Équipe Joqer' : 'Client', c.serveurs ?? '', c.double ? 'oui' : 'non', date(c.vu), c.id !== ctx.compte.id && bouton(c.actif ? 'Fermer' : 'Rouvrir', async () => confirmer(`${c.actif ? 'Fermer' : 'Rouvrir'} le compte de ${c.nom} ?`, c.actif ? 'Cette personne est déconnectée tout de suite et ne peut plus entrer.' : 'Cette personne pourra de nouveau se connecter.', c.actif ? 'Fermer le compte' : 'Rouvrir le compte', async () => { await api(`/equipe/comptes/${c.id}`, { actif: !c.actif }); ctx.recharger(); }, Boolean(c.actif)), 'nu')]), 'Aucun compte.'),
    titre('Journal'),
    tableau(['Date', 'Serveur', 'Par', 'Action', 'Résultat'], d.journal.slice(0, 100).map((l) => { const [quand, par, action, resultat] = lignesHistorique(l); return [quand, l.serveur ?? '', par, action, resultat]; }), 'Rien pour le moment.'));
}
