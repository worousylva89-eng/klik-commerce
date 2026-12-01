# KLIK — Prototype de validation

KLIK vise à simplifier le commerce pour les petites entreprises : catalogue, lien de boutique partageable, commande sans compte client et tableau de bord.

## Démo actuelle
- Interface dashboard responsive
- Ajouter / modifier / supprimer produits
- Configurer nom, identifiant, devise et description de boutique
- Aperçu public via `?shop=<slug>`
- Formulaire de commande de test et statuts
- Données stockées dans le navigateur (localStorage)

## Limites importantes
Cette version est une maquette fonctionnelle locale. Les données ne sont PAS synchronisées entre appareils ou utilisateurs. Les commandes ne sont PAS envoyées au commerçant. N'utilisez pas cette version pour des commandes ou informations réelles.

## Étapes vers MVP réel
1. Backend/API et base de données hébergée
2. Authentification + isolation stricte des comptes marchands
3. Slugs et boutiques publiques côté serveur
4. Commandes enregistrées côté serveur + notifications
5. Stockage images, protection contre spam, validations
6. Sauvegardes, journalisation, tests de sécurité et conditions de service
7. Tests pilotes avec quelques commerçants avant ouverture publique

Prototype sans framework, sans dépendances, conçu pour un premier test UI.
