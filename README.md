<p align="center"><img src="images/joqer.png" alt="Joqer, base FiveM et panel web" width="820"></p>

Le panel web de [Joqer](https://github.com/0qjr/joqer-base), une base de serveur FiveM. Il lance le serveur, le règle et le surveille depuis un navigateur. Aucune dépendance à installer : Node.js suffit.

https://github.com/user-attachments/assets/bc316909-4f03-4a4c-b780-d6375c988bf8

![Vue d'ensemble : un losange par place, rose quand un joueur l'occupe](images/apercu.png)

## Ce qu'il fait

- **Serveur** : démarrer, arrêter, redémarrer, envoyer une annonce, relance automatique après un plantage.
- **Joueurs** : qui est en ligne, expulsions, bannissements et rangs du staff.
- **Réglages** : 239 réglages en formulaires, du nom du serveur aux couleurs des menus en jeu, contrôlés avant d'être appliqués, avec retour à une version précédente.
- **Console et journal** : en direct, sans les clés, mots de passe et adresses.
- **Sauvegardes** : base de données copiée chaque jour, chiffrée, 30 copies gardées.
- **Accès** : plusieurs serveurs et plusieurs personnes, sur invitation, avec double authentification et historique des actions.

![Réglages des couleurs des menus](images/reglages.png)

![Joueurs et staff](images/joueurs.png)

## Installer

Il vous faut [Node.js](https://nodejs.org) 22.13 ou plus, et [joqer-base](https://github.com/0qjr/joqer-base) déjà installé à côté de ce dossier :

```
mon-dossier/
  joqer-base/
  joqer-panel/
```

```powershell
git clone https://github.com/0qjr/joqer-panel.git
```

Sur Windows, double-cliquez sur `demarrer.bat`. La première fois, il demande votre adresse e-mail et affiche un lien pour créer votre compte et choisir votre mot de passe. Le panel est ensuite sur http://localhost:3000.

Le serveur FiveM se lance depuis le panel : n'ouvrez pas `start.bat` en même temps. Pour tout arrêter, `Ctrl+C` dans la fenêtre. Les joueurs sont enregistrés avant l'arrêt.

Gardez une copie du fichier `.env` en lieu sûr. Sans lui, la clé Cfx.re enregistrée et les sauvegardes sont illisibles.

## Comment ça marche

```
navigateur  ->  panel  <-  agent  <->  serveur FiveM
```

- `panel/` : serveur web et pages. Ses données sont dans `donnees/panel.db`.
- `agent/` : un par machine. Il va chercher les ordres auprès du panel, qui ne se connecte jamais à une machine.
- `commun/` : contrôle des réglages et filtre de console, utilisés des deux côtés.
- `Joqer_bridge`, dans la base, parle à l'agent sur 127.0.0.1.

L'agent envoie au panel le fichier `schema.json` de la base, et les formulaires se fabriquent à partir de lui. Il n'écrit jamais dans `server.cfg` : les réglages vont dans `data/public.json` et `data/prive.json`, la clé Cfx.re et le jeton du lien dans `panel.cfg`.

## Mettre en ligne

Placez le panel derrière un proxy HTTPS et remplissez `.env` :

```
PANEL_ADRESSE=https://panel.exemple.fr
PANEL_ECOUTE=127.0.0.1
PANEL_PROXY=1
```

Pour la connexion avec Discord, remplissez `DISCORD_ID` et `DISCORD_SECRET`, avec la redirection `<PANEL_ADRESSE>/connexion/discord/retour`.

### Ajouter une machine

1. Dans le panel, page « Équipe Joqer », ajoutez une machine et copiez son jeton.
2. Sur la machine, copiez `agent/`, `commun/` et `package.json`, puis `agent/agent.exemple.json` en `agent/agent.json`.
3. Remplissez l'adresse du panel (https obligatoire), le jeton et le dossier de chaque base.
4. Créez un `.env` avec `AGENT_CLE_SAUVEGARDE` (32 octets en base64).

`temoins`, dans `agent.json`, est une liste de phrases cachées dans votre base. Si l'une d'elles apparaît dans la console, la ligne est retenue et l'équipe est prévenue.

## Lire une sauvegarde

Les copies sont dans `sauvegardes/<serveur>/`.

```
node outils/dechiffrer-sauvegarde.js sauvegardes/<serveur>/<date>.joqer sortie.sql
```

Remettez-la ensuite en place avec `outils\restaurer.ps1`, dans `joqer-base`. Supprimez `sortie.sql` après usage : il contient les données de vos joueurs.

## Tests

```
npm test
```

Ils lisent le `schema.json` de `joqer-base`, placé à côté de ce dossier ou indiqué par `JOQER_SCHEMA`.

## Pas encore fait

- Installer une version ou une map à distance.
- La location de serveurs et les paiements.
- Récupérer un compte dont le mot de passe est perdu.

## Licence

MIT, voir [LICENSE](LICENSE). La police Poppins est sous SIL Open Font License, voir `panel/public/polices/OFL.txt`. Le nom Joqer et son logo ne sont pas couverts par la licence MIT, ni la musique de `images/presentation.mp4`, « 50G » de UZI, qui appartient à ses auteurs.

Joqer n'est lié ni à Rockstar Games, ni à Take-Two Interactive, ni à Cfx.re.
