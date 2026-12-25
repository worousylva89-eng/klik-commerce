# KLIK — Commerce, contacts et messagerie

KLIK est une application web progressive (PWA) qui réunit une boutique en ligne, les commandes et des espaces de conversation entre acheteurs, vendeurs et utilisateurs KLIK.

## Accès
- Application : https://klik-api-1wij.onrender.com/
- Santé API + base de données : https://klik-api-1wij.onrender.com/api/healthz
- Dépôt : https://github.com/worousylva89-eng/klik-commerce

## Fonctions présentes dans le code
### Comptes et profils
- Création de compte acheteur ou vendeur.
- Connexion avec numéro de téléphone ou adresse e-mail et mot de passe.
- Profil avec nom affiché, numéro, pays, photo et type de compte.
- Recherche de comptes KLIK par numéro lorsque la personne autorise cette découverte.
- Gestion de la confidentialité et des appareils enregistrés.

### Conversations
- Conversations acheteur-vendeur liées à une boutique ou à une commande.
- Discussions directes entre contacts KLIK et discussions de groupe.
- Messages texte, images, audio et fichiers pris en charge par l'interface.
- Indicateurs de présence/saisie, accusés de réception et de lecture, réactions, modification et suppression selon le type de discussion.
- Partage de contacts, listes de diffusion, messages favoris, archives et notifications.
- Statuts temporaires, chaînes et communautés.
- Appels audio/vidéo individuels et appels de groupe via WebRTC.

### Boutique
- Création et gestion d'une boutique vendeur.
- Gestion du catalogue et des produits.
- Page publique de boutique, panier et envoi de commande.
- Consultation des commandes et mise à jour de leur statut.

### Application
- Interface responsive et installation PWA.
- Cache des fichiers de l'interface pour faciliter le rechargement.
- Notifications push lorsque le navigateur et les autorisations le permettent.

## Marketplace international — portée actuelle
- Les annonces acceptent les codes pays ISO à deux lettres disponibles dans le sélecteur international.
- La devise du prix est sélectionnable parmi les devises reconnues par le navigateur (avec une liste de secours), et les montants sont affichés selon la langue/région du navigateur.
- Les filtres de prix exigent une devise explicite : KLIK ne compare pas directement des montants exprimés dans des devises différentes.
- Le pilote CinetPay en mode sandbox peut être configuré par pays pour dix marchés africains : Bénin, Côte d’Ivoire, Sénégal, Mali, Burkina Faso, Togo, Niger (XOF), Cameroun (XAF), Guinée (GNF) et RD Congo (CDF). Chaque pays nécessite ses propres identifiants de test stockés dans Render (`CINETPAY_API_KEY_XX` et `CINETPAY_API_PASSWORD_XX`). Les anciennes variables génériques restent acceptées pour le Bénin uniquement.
- Cette intégration reste strictement en sandbox : aucune transaction réelle ni aucun reversement vendeur n'est activé. L'activation pays par pays exige des identifiants sandbox valides et des tests du fournisseur.
- Les annonces restent consultables internationalement ; le pays, la région, la ville et la devise sont renseignés par le vendeur.
- Le transport transfrontalier, les douanes, les taxes locales, les paiements internationaux, les remboursements et les reversements ne sont pas automatiquement pris en charge. Les parties doivent convenir des modalités tant que les intégrations locales ne sont pas disponibles.
- La disponibilité de chaque devise, les règles de vente et les moyens de paiement doivent être validés pays par pays avant toute commercialisation à grande échelle.

## Contacts et WhatsApp : limites importantes
- La recherche de numéro intégrée à KLIK vérifie uniquement si le numéro correspond à un compte KLIK découvrable.
- KLIK ne peut pas interroger librement WhatsApp pour confirmer qu'un numéro y est inscrit, ni récupérer automatiquement sa photo WhatsApp.
- Le bouton WhatsApp ouvre une conversation via le lien public wa.me ; l'utilisateur termine l'action dans WhatsApp.
- L'ajout d'un contact au répertoire Android passe par l'importation d'une fiche .vcf ou par la fonction de contacts du navigateur lorsqu'elle est disponible et autorisée. Un site web ne peut pas écrire silencieusement dans le carnet d'adresses du téléphone.

## Sécurité : état réel
- Les mots de passe sont stockés sous forme de hachages bcrypt.
- Les sessions utilisent des cookies HTTP-only et une table de sessions PostgreSQL.
- Les opérations sensibles sont protégées par authentification, vérifications d'accès et limites de fréquence sur plusieurs routes.
- Les nouveaux messages de certaines conversations utilisent un chiffrement côté navigateur : clés de contenu AES-GCM enveloppées pour les appareils enregistrés via ECDH P-256 et HKDF-SHA-256.
- Ce mécanisme n'est pas le protocole Signal : il n'implémente pas le Double Ratchet et n'a pas fait l'objet d'un audit cryptographique indépendant. Les anciens messages peuvent rester en clair. Les nouveaux appareils ne peuvent pas automatiquement déchiffrer les anciens messages.
- Les fichiers de récupération de clés doivent être conservés avec leur phrase secrète séparément. Une récupération ne recrée pas les clés d'appareils qui n'étaient pas enregistrés au moment de l'envoi.
- Les appels utilisent STUN par défaut. Le relais TURN nécessite de configurer le secret serveur TURNIX_API_TOKEN dans Render. Sans ce secret, la connexion peut échouer sur certains réseaux.
- Aucune intégration de vérification par SMS n'est configurée actuellement.

## Avant une utilisation réelle
KLIK reste une version pilote à tester. Ne l'utilisez pas encore comme système certifié pour des données financières ou des conversations sensibles. Il faut notamment :
1. effectuer des essais complets avec deux téléphones et plusieurs comptes ;
2. tester les permissions, l'isolation des comptes, les notifications, les appels et la récupération des clés ;
3. configurer TURN si les appels doivent fonctionner sur des réseaux restrictifs ;
4. mettre en place des sauvegardes PostgreSQL et vérifier régulièrement la restauration ;
5. faire réaliser un audit de sécurité indépendant ;
6. vérifier les exigences légales applicables aux données personnelles et aux communications.

L'hébergement Render gratuit peut mettre le service en veille et ne constitue pas une garantie de disponibilité. Prévoir une stratégie de sauvegarde et d'hébergement adaptée avant d'accueillir des utilisateurs ou des données commerciales importantes.

## Développement local
Prérequis : Node.js, PostgreSQL, DATABASE_URL et SESSION_SECRET.

```bash
npm install
npm start
```

Le service écoute sur le port fourni par l'environnement (ou le port local défini par l'application).