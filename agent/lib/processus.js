import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:net';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { randomBytes } from 'node:crypto';
import { ecrirePanelCfg, ecrireReglages } from './reglages.js';

const ARRET_MS = 20000;
const RELANCES_MAX = 3;
const FENETRE_MS = 10 * 60000;
const attendre = (ms) => new Promise((r) => { setTimeout(r, ms); });

function commande(s) {
  if (s.commande) return { programme: s.commande[0], options: s.commande.slice(1) };
  const suite = ['+set', 'onesync', 'on', '+set', 'serverProfile', 'default', '+exec', 'server.cfg', '+exec', 'panel.cfg'];
  const windows = path.join(s.base, 'server', 'FXServer.exe');
  if (process.platform === 'win32') return { programme: windows, options: suite };
  return { programme: path.join(s.base, 'server', 'run.sh'), options: suite };
}

function portDuJeu(base) {
  try { return Number(/^\s*endpoint_add_tcp\s+"?[^\s"]*:(\d+)/m.exec(readFileSync(path.join(base, 'server-data', 'server.cfg'), 'utf8'))?.[1]) || 0; } catch { return 0; }
}
const portLibre = (port) => new Promise((resoudre) => {
  const essai = createServer();
  essai.once('error', () => resoudre(false));
  essai.listen(port, '0.0.0.0', () => essai.close(() => resoudre(true)));
});

export class Processus {
  constructor(serveur, { port, surLigne }) {
    Object.assign(this, { serveur, port, surLigne, enfant: null, marche: 'arrete', depuis: 0, voulu: false, chutes: [], jeton: '', dernier: null });
  }

  #lire(flux) {
    createInterface({ input: flux, crlfDelay: Infinity }).on('line', (l) => this.surLigne(l));
  }

  #preparer() {
    const script = path.join(this.serveur.base, 'outils', 'preparer.ps1');
    if (this.serveur.commande || process.platform !== 'win32' || !existsSync(script)) return Promise.resolve();
    return new Promise((resoudre, rejeter) => {
      const e = spawn('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script], { cwd: this.serveur.base, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
      this.#lire(e.stdout);
      this.#lire(e.stderr);
      e.on('error', rejeter);
      e.on('exit', (code) => (code === 0 ? resoudre() : rejeter(new Error('la préparation a échoué, voir la console'))));
    });
  }

  async demarrer(recus = this.dernier) {
    if (this.enfant || this.marche === 'demarre') throw new Error('le serveur est déjà lancé');
    this.dernier = recus;
    this.marche = 'demarre';
    this.depuis = Math.floor(Date.now() / 1000);
    try {
      const { programme, options } = commande(this.serveur);
      if (path.isAbsolute(programme) && !existsSync(programme)) throw new Error('FXServer est introuvable sur cette machine');
      const portJeu = portDuJeu(this.serveur.base);
      if (portJeu && !await portLibre(portJeu)) throw new Error('un serveur tourne déjà sur cette machine, fermez sa fenêtre d’abord');
      if (recus?.reglages) await ecrireReglages(this.serveur.base, recus.reglages);
      this.jeton = randomBytes(36).toString('base64url');
      await ecrirePanelCfg(this.serveur.base, { cle: recus?.cle, port: this.port, jeton: this.jeton });
      await this.#preparer();
      const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(PANEL|AGENT|DISCORD|JOQER)_/.test(k)));
      const enfant = spawn(programme, options, { cwd: path.join(this.serveur.base, 'server-data'), windowsHide: true, env, stdio: ['pipe', 'pipe', 'pipe'] });
      this.enfant = enfant;
      this.voulu = true;
      this.#lire(enfant.stdout);
      this.#lire(enfant.stderr);
      enfant.stdin.on('error', () => {});
      const lance = await new Promise((resoudre) => {
        enfant.once('spawn', () => resoudre(true));
        enfant.once('error', () => resoudre(false));
      });
      if (!lance) throw new Error('le serveur n’a pas pu être lancé');
      enfant.once('exit', (code) => this.#fin(enfant, code));
    } catch (e) {
      this.enfant = null;
      this.voulu = false;
      this.marche = 'panne';
      this.surLigne(`[agent] démarrage impossible : ${e.message}`);
      throw e;
    }
  }

  #fin(enfant, code) {
    if (this.enfant !== enfant) return;
    this.enfant = null;
    this.jeton = '';
    if (!this.voulu) {
      this.marche = 'arrete';
      return;
    }
    this.chutes = this.chutes.filter((t) => Date.now() - t < FENETRE_MS).concat(Date.now());
    this.surLigne(`[agent] le serveur s’est arrêté tout seul (code ${code})`);
    this.marche = 'panne';
    if (this.chutes.length > RELANCES_MAX) {
      this.voulu = false;
      this.surLigne('[agent] trop d’arrêts de suite : relance automatique suspendue');
      return;
    }
    setTimeout(() => { if (this.voulu && !this.enfant) this.demarrer().catch(() => {}); }, 5000);
  }

  enLigne() {
    if (this.marche === 'demarre' && this.enfant) this.marche = 'enligne';
  }

  async arreter() {
    const { enfant } = this;
    if (!enfant) {
      this.voulu = false;
      this.marche = 'arrete';
      return;
    }
    this.voulu = false;
    this.marche = 'arret';
    const fini = new Promise((r) => { enfant.once('exit', r); });
    enfant.stdin.write('quit\n');
    if (await Promise.race([fini.then(() => true), attendre(ARRET_MS).then(() => false)])) return;
    if (process.platform === 'win32') spawn('taskkill', ['/PID', String(enfant.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }).on('error', () => {});
    else enfant.kill('SIGKILL');
    await Promise.race([fini, attendre(5000)]);
  }
}
