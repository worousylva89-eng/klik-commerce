# KLIK — roadmap et limites

## Prototype en ligne
- Site statique hébergé; le code source est dans GitHub.
- Interface marchand: produits, configuration, commandes de démonstration.
- Aperçu public de la boutique; commandes locales au navigateur.
- Export JSON de sauvegarde des données de démo; reset local.
- Partage de lien via le mécanisme natif du téléphone, avec copie de secours.

## Important
Le prototype utilise localStorage. Il ne fournit ni authentification, ni synchronisation entre appareils, ni base de données partagée, ni notification au commerçant. Le lien d'aperçu est donc un aperçu local, pas une boutique publique multi-utilisateur. Aucune donnée client réelle ne doit y être saisie.

## Architecture MVP production
1. Authentification (Supabase Auth ou équivalent), vérification email et récupération compte.
2. Base PostgreSQL avec isolation par owner et Row Level Security.
3. Shops: slug unique, publication contrôlée.
4. Products: prix/stock, images stockées avec politiques.
5. Checkout public: serveur calcule prix et total depuis DB; jamais accepter le prix envoyé par le navigateur.
6. Orders/items: snapshots prix et noms; commande et items transactionnels.
7. Notifications: email marchand + confirmation client; traitement des échecs.
8. Protection spam/rate limit/CAPTCHA, logs, sauvegardes, suppression/export des données.
9. Pilote fermé, puis tests d'accessibilité, mobile, sécurité, et fiabilité.

## Préparation SQL
`supabase/schema.sql` est une base de travail pour un projet Supabase dédié. Il faut le relire, l'exécuter dans un projet vide, tester les policies et fonctions dans un environnement séparé et ajouter les protections anti-abus avant toute ouverture publique. Il n'est pas appliqué au site actuellement.

## Validation commerciale
Tester auprès de 5–10 vendeurs: demander s'ils utilisent le lien, arrivent à ajouter des articles, comprennent les commandes, et quelle fonctionnalité les ferait revenir. Ne pas construire paiements/abonnements avant les preuves d'usage.
