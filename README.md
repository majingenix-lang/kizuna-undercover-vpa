# KIZUNA : Undercover VPA — V3

Version de démarrage multijoueur en ligne, construite à partir de la V2 fournie.

## Fonctionnalités présentes
- Un seul salon global (aucune création de salons secondaires).
- Salon fermé par défaut après démarrage du serveur.
- Ouverture et fermeture réservées au maître via `HOST_PASSWORD`.
- Lien unique : l'URL publique de ce déploiement.
- 10 joueurs maximum (le maître n'occupe pas une place joueur).
- Attribution privée des rôles/personnages côté serveur.
- Modes « Plusieurs animés » et « Un seul animé ».
- Chronomètre serveur de 30 secondes par joueur, passage automatique.
- Chat textuel, votes secrets, résolution automatique quand tous les joueurs vivants ont voté.
- Reconnexion par identifiant de session conservé dans le navigateur.
- Logo KIZUNA fourni, décliné sur fond noir dans l'en-tête.

## Lancer localement
Prérequis : Node.js 18 ou supérieur.

```bash
npm install
```

Définir un mot de passe maître fort :
- Linux/macOS : `HOST_PASSWORD='un-mot-de-passe-long-et-unique' npm start`
- Termux : `HOST_PASSWORD='un-mot-de-passe-long-et-unique' npm start`

Puis ouvrir `http://localhost:3000`.

Pour tester depuis d'autres appareils sur le même réseau, ouvrir l'adresse IP locale du téléphone/ordinateur qui héberge le serveur, avec le port `3000`.

## Mise en ligne
Déployer ce dossier sur un hébergeur Node.js qui accepte les connexions WebSocket/Socket.IO.
Définir `HOST_PASSWORD` dans les variables secrètes de l'hébergeur. Ne jamais mettre ce mot de passe dans le code client.
Le salon reste fermé après un redémarrage du serveur ; le maître doit se reconnecter et l'ouvrir.

## Limites à connaître dans cette première base V3
- Le salon et l'état de partie sont en mémoire : un redémarrage du processus réinitialise le salon et la partie.
- Le maître est identifié par le mot de passe serveur. Il faut le conserver secret.
- Les joueurs éliminés ne peuvent plus envoyer de messages, mais le mode spectateur dédié et ses règles UI restent à finaliser.
- Le catalogue actuellement intégré est celui de la V2 (40 paires mode Plusieurs animés + 60 paires mode Un seul animé). Les propositions supplémentaires évoquées ensuite doivent être réconciliées et classées avant ajout ; le total annoncé de 184 n'est pas encore matérialisé dans les fichiers sources disponibles.
- Les niveaux Facile/Moyen/Difficile ne sont pas encore activés dans l'interface, car le classement des paires doit être réalisé avant de les filtrer.
- Les votes sont secrets, mais le maître peut clôturer le vote en cas d'absence de réponse. En cas d'égalité, aucune élimination n'a lieu.
- L'hébergement public n'est pas effectué par la création de ce dossier : il faut le déployer sur un service Node.js.

## Sécurité / déploiement
- Utiliser HTTPS (fourni normalement par l'hébergeur).
- Choisir un mot de passe maître unique.
- Pour une utilisation publique durable, ajouter une base de données, une limitation anti-spam, des journaux et une gestion de session plus robuste.
