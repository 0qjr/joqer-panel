import { h, s } from './outils.js';

const PAS = 0.86;
const ETALEMENT = 2.1;

function plan(places) {
  const cote = Math.ceil(Math.sqrt(places) * 2) + 2;
  const cases = [];
  for (let rang = -cote; rang <= cote; rang += 1) {
    const decalage = Math.abs(rang % 2) / 2;
    for (let c = -cote; c <= cote; c += 1) {
      const x = c + decalage;
      const y = rang * PAS;
      cases.push({ x, y, loin: Math.hypot(x / ETALEMENT, y) });
    }
  }
  const gardees = cases.sort((a, b) => a.loin - b.loin || Math.abs(a.x) - Math.abs(b.x) || a.y - b.y).slice(0, places);
  const bordX = Math.max(...gardees.map((c) => Math.abs(c.x))) + 0.6;
  const bordY = Math.max(...gardees.map((c) => Math.abs(c.y))) + PAS + 0.1;
  return { gardees, bordX, bordY };
}

export function places() {
  const racine = h('div', { class: 'places' });
  let nombre = -1;
  let losanges = [];
  let joueurs = [];
  const bulle = h('p', { class: 'bulle', hidden: true });
  const compteur = h('p', { class: 'compteur' });
  const dessin = s('svg', { role: 'img' });
  racine.append(dessin, compteur, bulle);

  const montrer = (i) => {
    const j = joueurs[i];
    if (!j) { bulle.hidden = true; return; }
    const b = losanges[i].getBoundingClientRect();
    const c = racine.getBoundingClientRect();
    bulle.replaceChildren(h('strong', null, j.nom), j.personnage ? ` ${j.personnage}` : ' choisit son personnage');
    bulle.hidden = false;
    bulle.style.left = `${Math.min(Math.max(b.left - c.left + b.width / 2, 90), c.width - 90)}px`;
    bulle.style.top = `${b.top - c.top}px`;
  };
  dessin.addEventListener('pointerover', (e) => montrer(losanges.indexOf(e.target)));
  dessin.addEventListener('pointerleave', () => { bulle.hidden = true; });

  return {
    racine,
    designer(id) { joueurs.forEach((j, i) => losanges[i]?.classList.toggle('designe', j.id === id)); },
    placer(etat) {
      const n = Math.max(etat.max || 0, etat.joueurs.length, 1);
      if (n !== nombre) {
        nombre = n;
        const p = plan(n);
        dessin.setAttribute('viewBox', `${-p.bordX} ${-p.bordY} ${p.bordX * 2} ${p.bordY * 2}`);
        losanges = p.gardees.map((c) => {
          const l = s('path', { d: `M${c.x} ${(c.y - PAS * 0.92).toFixed(3)}l.46 ${(PAS * 0.92).toFixed(3)}l-.46 ${(PAS * 0.92).toFixed(3)}l-.46 ${(-PAS * 0.92).toFixed(3)}z` });
          l.style.setProperty('--rang', c.loin.toFixed(2));
          return l;
        });
        dessin.replaceChildren(...losanges);
      }
      joueurs = etat.joueurs;
      losanges.forEach((l, i) => l.classList.toggle('pris', i < joueurs.length));
      racine.dataset.marche = etat.marche;
      const inconnu = !etat.max;
      dessin.setAttribute('aria-label', `${joueurs.length} joueurs${inconnu ? '' : ` sur ${etat.max} places`}`);
      compteur.replaceChildren(h('strong', null, String(joueurs.length)), h('span', null, inconnu ? 'joueur' : `sur ${etat.max} places`));
    },
  };
}
