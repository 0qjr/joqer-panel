import { filtrer } from '../../commun/filtre.js';

const LIGNES_MAX = 500;
const vues = new Map();

export function vue(serveur) {
  if (!vues.has(serveur)) vues.set(serveur, { etat: null, recu: 0, lignes: [], journal: [], pages: new Set() });
  return vues.get(serveur);
}
export function diffuser(serveur, type, donnee) {
  const texte = `event: ${type}\ndata: ${JSON.stringify(donnee)}\n\n`;
  for (const page of vue(serveur).pages) page.res.write(texte);
}
function garder(liste, ajouts) {
  liste.push(...ajouts);
  if (liste.length > LIGNES_MAX) liste.splice(0, liste.length - LIGNES_MAX);
}

export function recevoirLignes(serveur, lignes) {
  const propres = lignes.slice(-LIGNES_MAX).map((l) => ({ t: Number(l?.t) || 0, texte: filtrer(l?.texte ?? '') })).filter((l) => l.texte);
  if (!propres.length) return;
  garder(vue(serveur).lignes, propres);
  diffuser(serveur, 'console', propres);
}
export function recevoirJournal(serveur, lignes) {
  const propres = lignes.slice(-LIGNES_MAX).map((l) => ({ t: Number(l?.t) || 0, module: filtrer(l?.module ?? '').slice(0, 24), acteur: filtrer(l?.acteur ?? '').slice(0, 120), texte: filtrer(l?.texte ?? '') }));
  if (!propres.length) return;
  garder(vue(serveur).journal, propres);
  diffuser(serveur, 'journal', propres);
}

const court = (v, n) => String(v ?? '').replace(/[\0-\x1f\x7f]/g, ' ').slice(0, n);
const entier = (v) => (Number.isFinite(Number(v)) ? Math.trunc(Number(v)) : 0);
export function recevoirEtat(serveur, e) {
  const etat = {
    marche: ['arrete', 'demarre', 'enligne', 'arret', 'panne'].includes(e?.marche) ? e.marche : 'arrete',
    depuis: entier(e?.depuis), max: Math.min(2048, Math.max(0, entier(e?.max))), reglages: entier(e?.reglages),
    ecrits: entier(e?.ecrits), lien: e?.lien === true,
    refus: (Array.isArray(e?.refus) ? e.refus : []).slice(0, 30).map((r) => filtrer(r).slice(0, 200)),
    joueurs: (Array.isArray(e?.joueurs) ? e.joueurs : []).slice(0, 2048).map((j) => ({
      id: entier(j?.id), compte: court(j?.compte, 64), nom: court(j?.nom, 64), rang: court(j?.rang, 16), ping: entier(j?.ping),
      personnage: j?.personnage ? court(j.personnage, 80) : null, numero: j?.numero ? entier(j.numero) : null,
    })),
    sauvegardes: (Array.isArray(e?.sauvegardes) ? e.sauvegardes : []).slice(0, 60).map((s) => ({ nom: court(s?.nom, 80), taille: entier(s?.taille), date: entier(s?.date) })),
  };
  const v = vue(serveur);
  v.recu = Date.now();
  const avant = JSON.stringify(v.etat);
  v.etat = etat;
  if (avant !== JSON.stringify(etat)) diffuser(serveur, 'etat', etatPublic(serveur));
}
export const joignable = (serveur) => Date.now() - vue(serveur).recu < 45000;
export const etatPublic = (serveur) => ({ joignable: joignable(serveur), ...(vue(serveur).etat ?? { marche: 'arrete', depuis: 0, max: 0, reglages: 0, ecrits: 0, lien: false, refus: [], joueurs: [], sauvegardes: [] }) });

export function ouvrir(serveur, req, res, permis, entetes) {
  const v = vue(serveur);
  res.writeHead(200, { ...entetes, 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-store', 'x-accel-buffering': 'no' });
  const page = { res };
  v.pages.add(page);
  res.write(`event: etat\ndata: ${JSON.stringify(etatPublic(serveur))}\n\nevent: console\ndata: ${JSON.stringify(v.lignes)}\n\nevent: journal\ndata: ${JSON.stringify(v.journal)}\n\n`);
  let avant = joignable(serveur);
  const garde = setInterval(() => {
    if (!permis()) return res.end();
    const apres = joignable(serveur);
    res.write(avant === apres ? ': présent\n\n' : `event: etat\ndata: ${JSON.stringify(etatPublic(serveur))}\n\n`);
    avant = apres;
    return undefined;
  }, 10000);
  res.on('close', () => {
    clearInterval(garde);
    v.pages.delete(page);
  });
}
export const fermerPages = (serveur) => { for (const p of vue(serveur).pages) p.res.end(); };
