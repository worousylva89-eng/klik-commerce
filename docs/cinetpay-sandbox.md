# KLIK Marketplace — CinetPay sandbox

## État et périmètre

L'intégration est volontairement limitée au **sandbox CinetPay du compte marchand béninois (BJ)**. Elle est désactivée tant que les identifiants de test ne sont pas présents. Le code refuse les clés `sk_live_` et tout mode autre que `sandbox`.

Ce pilote permet à un acheteur de choisir CinetPay lors de la demande d'achat, puis de payer après acceptation par le vendeur. Le montant, la devise, le vendeur et la commande sont relus depuis PostgreSQL côté serveur. Le navigateur ne peut pas imposer le montant.

Le paiement confirmé marque uniquement la commande comme payée. Il ne déclenche **aucun transfert au vendeur**, aucune livraison automatique, aucun remboursement et aucune retenue/escrow. Ne passez pas en production avant d'avoir défini le contrat marchand, le modèle de reversement aux vendeurs, les obligations réglementaires, les frais, les remboursements et le support.

## Variables Render (test uniquement)

Dans le service Render `klik-api`, ajoutez les variables fournies par l'espace développeur CinetPay :

- `CINETPAY_ENV=sandbox`
- `CINETPAY_COUNTRY_CODE=BJ`
- `CINETPAY_API_KEY` — clé commençant par `sk_test_`
- `CINETPAY_API_PASSWORD` — mot de passe API de test
- `PUBLIC_APP_URL=https://klik-api-1wij.onrender.com`

Ne collez jamais ces secrets dans une conversation, un ticket GitHub, le code source ou une capture d'écran. Utilisez uniquement le tableau de bord Render. Ne configurez aucune clé de production.

Sans ces identifiants, l'API renvoie un état « paiement en ligne indisponible » et les commandes classiques restent utilisables.

## Parcours de test

1. Configurer les identifiants sandbox fournis par CinetPay et laisser `CINETPAY_ENV=sandbox`.
2. Créer une annonce test au Bénin avec un montant entier compris entre 100 et 2 500 000 XOF.
3. Créer une demande d'achat en choisissant CinetPay.
4. Le vendeur accepte la demande.
5. L'acheteur clique sur « Payer avec CinetPay » et utilise exclusivement les moyens/numéros de test fournis dans son espace CinetPay.
6. Vérifier que l'état ne devient « Payé » qu'après vérification serveur du statut auprès de CinetPay.
7. Rejouer la notification et vérifier qu'elle ne produit aucun double traitement.

## Sécurité intégrée

- Le secret API ne quitte jamais le serveur.
- Le webhook n'utilise pas l'en-tête Origin comme preuve d'authenticité ; son jeton de notification est vérifié via un hash SHA-256 et une comparaison à temps constant.
- Le serveur interroge ensuite le statut canonique chez CinetPay et compare les identifiants marchand/fournisseur.
- Les notifications répétées sont idempotentes.
- Les commandes CinetPay ne peuvent pas avancer vers la préparation/l'expédition avant confirmation du paiement.
- Les références de paiement et URL sont privées côté API.
- Le pilote béninois accepte uniquement les paiements XOF entiers dans les limites documentées du fournisseur.
- Les clés de production sont explicitement refusées.

Références fournisseur : SDK JavaScript officiel CinetPay et documentation API Direct. Vérifier les opérateurs, limites, devises et conditions contractuelles dans le compte marchand avant chaque élargissement de pays.

## Stock et suivi de livraison Marketplace
- Chaque annonce dispose d'un stock entier (1 à 10 000 unités).
- Une demande d'achat verrouille la ligne d'annonce dans PostgreSQL, vérifie le stock, puis réserve la quantité dans la même transaction. Les demandes en attente expirent automatiquement après 48 heures sans réponse du vendeur; le stock est alors restitué.
- L'annulation par l'acheteur ou le vendeur restitue le stock. Une commande terminée marque l'annonce comme vendue lorsque le stock restant est nul.
- Le vendeur peut enregistrer un transporteur, un numéro de suivi, un lien HTTPS et une date estimée. L'acheteur voit ces informations dans sa commande.
- Ce suivi est manuel : KLIK ne calcule pas encore de tarifs, n'achète pas d'étiquettes et ne reçoit pas automatiquement les événements du transporteur. Les intégrations API nécessitent des comptes et contrats propres à chaque opérateur/pays.
