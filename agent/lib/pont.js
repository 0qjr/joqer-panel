import { createServer } from 'node:http';
import { timingSafeEqual } from 'node:crypto';

const DELAI_MS = 20000;
const PRESENCE_MS = 25000;

export class Pont {
  constructor(serveurs) {
    this.serveurs = serveurs;
    this.liens = new Map();
    this.prochain = 1;
  }

  lien(id) {
    if (!this.liens.has(id)) this.liens.set(id, { vu: 0, etat: null, file: [], attentes: new Map() });
    return this.liens.get(id);
  }
  present(id) { return Date.now() - this.lien(id).vu < PRESENCE_MS; }

  agir(id, nom, donnees) {
    const l = this.lien(id);
    if (!this.present(id)) return Promise.resolve({ ok: false, resultat: 'le serveur n’est pas en ligne' });
    const numero = this.prochain;
    this.prochain += 1;
    l.file.push({ id: numero, nom, donnees });
    return new Promise((resoudre) => {
      const minuterie = setTimeout(() => {
        l.attentes.delete(numero);
        l.file = l.file.filter((a) => a.id !== numero);
        resoudre({ ok: false, resultat: 'le serveur n’a pas répondu' });
      }, DELAI_MS);
      l.attentes.set(numero, (r) => { clearTimeout(minuterie); resoudre(r); });
    });
  }

  #trouver(jeton) {
    const recu = Buffer.from(jeton);
    return this.serveurs.find(({ processus: p }) => {
      const attendu = Buffer.from(p.jeton || '');
      return attendu.length >= 32 && attendu.length === recu.length && timingSafeEqual(attendu, recu);
    });
  }

  async #traiter(req, res) {
    const s = this.#trouver((req.headers.authorization || '').replace(/^Bearer /, ''));
    if (req.method !== 'POST' || req.url !== '/pont' || !s) {
      res.writeHead(404);
      return res.end();
    }
    const morceaux = [];
    let taille = 0;
    for await (const m of req) {
      taille += m.length;
      if (taille > 4 * 1024 * 1024) { res.writeHead(413); return res.end(); }
      morceaux.push(m);
    }
    const corps = JSON.parse(Buffer.concat(morceaux).toString('utf8'));
    const l = this.lien(s.processus.serveur.id);
    l.vu = Date.now();
    l.etat = corps.etat;
    s.processus.enLigne();
    s.surEchange(corps);
    for (const r of Array.isArray(corps.resultats) ? corps.resultats : []) {
      l.attentes.get(r.id)?.({ ok: r.ok === true, resultat: r.resultat ?? null });
      l.attentes.delete(r.id);
    }
    const actions = l.file.splice(0);
    res.writeHead(200, { 'content-type': 'application/json' });
    return res.end(JSON.stringify({ actions }));
  }

  ecouter(port) {
    this.http = createServer((req, res) => { this.#traiter(req, res).catch(() => { if (!res.headersSent) res.writeHead(400); res.end(); }); });
    return new Promise((resoudre, rejeter) => {
      this.http.once('error', rejeter);
      this.http.listen(port, '127.0.0.1', () => resoudre(this.http.address().port));
    });
  }
}
