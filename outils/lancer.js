import { spawn } from 'node:child_process';
import path from 'node:path';
import { RACINE } from '../commun/env.js';

const lancer = (fichier) => spawn(process.execPath, ['--disable-warning=ExperimentalWarning', path.join(RACINE, fichier)], { cwd: RACINE, stdio: ['pipe', 'inherit', 'inherit'] });
const panel = lancer('panel/serveur.js');
const agent = lancer('agent/agent.js');

let fin = false;
function arreter() {
  if (fin) return;
  fin = true;
  agent.stdin.write('quitter\n');
}
panel.stdin.on('error', () => {});
agent.stdin.on('error', () => {});
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, arreter);
panel.on('exit', () => { if (!fin) console.error('Le panel s’est arrêté.'); arreter(); });
agent.on('exit', () => {
  if (!fin) console.error('L’agent s’est arrêté.');
  fin = true;
  panel.kill();
});
