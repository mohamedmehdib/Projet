<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# Spécifications & Règles d'Architecture du Projet UniPlan (ISET Sousse)

Document de référence destiné aux agents de développement et contributeurs. Décrit la modélisation des rôles, les contraintes métier, l'architecture des données et les règles de conformité.

---

## 1. Modélisation des Rôles & Ergonomie du Dashboard

Le système repose sur 6 rôles distincts (`UserRole` dans `src/types/schema.ts`) :

### A. Étudiant (`Etudiant`)
- **Accès** :
  - `timetable` : Consultation de l'emploi du temps de sa classe et groupe TP (avec affichage matière, enseignant, salle, créneau).
  - `absences` : Consultation de l'historique de ses absences (séance, motif, statut justifiée/non justifiée).
  - `profile` : Consultation et mise à jour de ses coordonnées personnelles.
- **Règles** : Ne dispose d'aucun droit d'écriture sur les plannings ni sur les absences.

### B. Enseignant (`Enseignant`)
- **Accès** :
  - `absences` (*Ajouter Abs*) : Saisie et gestion de l'émargement / absences par séance et étudiant.
  - `seances` (*Mes séances*) : Visualisation de son propre planning de cours hebdomadaire.
  - `profile` : Consultation et mise à jour de ses informations (grade, spécialité, bureau, photo).
  - `/voeux` : Soumission de ses préférences de créneaux et matières pour le semestre.

### C. Directeur de Département (`DirecteurDepartement`)
- **Particularité fondamentale** :
  - Le Directeur de Département est **avant tout un Enseignant** de l'établissement.
  - Il dispose d'un **sélecteur de mode (Espace Actif)** dans la barre latérale pour basculer en un clic :
    1. **Mode Direction** :
       - `emplois` (*Gérer les emplois*) : Génération, ajout et modification des séances de cours, TD, TP par classe via `TimetableManager`.
       - *Note d'évolution* : Les modules *Gérer inscrit* et *Créer les offres* ont été retirés de son interface pour alléger son périmètre.
    2. **Mode Enseignant** :
       - Accès immédiat aux fonctions pédagogiques classiques : *Ajouter Abs*, *Mes séances*.
- **Présence dans les listes** : Doit être inclus dans la liste de choix des enseignants pour la planification (`TimetableManager`) et dans la gestion du corps enseignant (`RoleDirecteurEtablissement`).

### D. Directeur d'Établissement (`DirecteurEtablissement`)
- **Supervision générale de l'institut** :
  - `dashboard` : Synthèse globale (départements, effectif étudiant, taux d'occupation des salles, enseignants).
  - `enseignants` : Gestion complète du corps professoral (création, édition des grades/départements/bureaux, suppression).
    - **Inclusion** : Affiche les `Enseignant` et les `DirecteurDepartement` (avec badge `Dir. Dép`).
  - `etudiants` : Gestion des fiches étudiants et matricules.
  - `departements` : Supervision des départements et désignation du directeur parmi les enseignants.
  - `classes` : Création et gestion des filières, niveaux et effectifs.
  - `salles` : Gestion des salles de cours et laboratoires TP.
  - `groupes` : Création, modification et suppression des Groupes TP rattachés aux classes.
  - `inscriptions` : Ouverture des campagnes annuelles d'inscriptions universitaires.

### E. Secrétaire (`Secretaire`)
- **Héritage exclusif** :
  - La Secrétaire hérite des fonctionnalités de consultation de l'Étudiant (*Consulter l'emploi du temps* & *Consulter les absences*).
  - **Fonction propre** : `notes` (*Gérer Fiche des notes*) : Saisie, calcul et édition des coefficients et moyennes.

### F. Super Admin (`SuperAdmin`)
- Administration technique et gestion des inscriptions (`inscriptions`).

---

## 2. Règles Métier & Contraintes Clés

### A. Groupes TP (`public.groupes_tp`)
- Les groupes TP sont persistés en base Supabase (`SupabaseService.getGroupesTP`, `createGroupeTP`, `updateGroupeTP`, `deleteGroupeTP`).
- **Contrainte de capacité** :
  - La capacité d'un groupe ne peut excéder l'effectif total de la classe rattachée.
  - La somme des capacités des groupes d'une classe (`sum(capacite)`) ne peut dépasser l'effectif maximal de la classe (`classe.effectif`).
- **Édition** : Support complet de l'édition avec bouton ✏️ et formulaire pré-rempli.

### B. Emploi du Temps (`public.seances` / `TimetableManager`)
- **Enseignant obligatoire** : Lors de l'ajout ou de la modification d'une séance, la sélection d'un enseignant est **strictement obligatoire** (`required`). Aucune séance orpheline ("Non assigné") n'est permise.
- **Corps enseignant éligible** : Les professeurs assignables comprennent les rôles `Enseignant` et `DirecteurDepartement`.
- **Détection des conflits** :
  - Détection automatique et blocage en cas de conflit horaire :
    1. Enseignant déjà assigné sur le même créneau.
    2. Salle déjà occupée sur le même créneau.
    3. Classe déjà en séance sur le même créneau.

### C. Inscriptions Universitaires (`public.inscriptions_campagnes`)
- **Sélection d'année** : Doit se faire exclusivement par **dropdown déroulant** (`2024 - 2025` à `2029 - 2030`) plutôt qu'en saisie libre.
- **Interface épurée (UI)** :
  - Les champs `Date Début`, `Date Fin` et le compteur `Inscrits` sont masqués du formulaire et de la vue tableau pour conserver un affichage minimaliste centré sur **Année Univ.** et **Statut**.
  - La logique backend continue de fournir les dates par défaut pour la compatibilité base de données.

### D. Multi-Tenancy & Cloisonnement par Établissement (`public.instituts`)
- Chaque `DirecteurEtablissement` supervise exclusivement les données relatives à son institut (`currentUser.etablissementId`).
- **Tag d'Établissement `[etab:<id>]`** :
  - Les entités sans colonne directe d'établissement utilisent un tag transparent `[etab:<id>]` géré par `SupabaseService` (`attachEtablissementTag`, `extractEtablissementTag`, `cleanEtablissementTag`).
  - **Profils** : Le tag d'établissement est persisté dans `profiles.specialite` et **doit obligatoirement être préservé** lors de toute mise à jour de profil (`updateProfile`).
  - **Départements, Classes, Salles, Groupes TP, Campagnes** : Les tags sont insérés et nettoyés automatiquement pour l'affichage de l'interface utilisateur.
  - La barre latérale et les composants métier affichent dynamiquement le nom de l'établissement du compte connecté (`currentUser.etablissementNom`).

### E. Intégrité Relationnelle des Départements (Cascade & Suppression)
- **Modification de nom de département** :
  - Doit se répercuter en cascade sur le champ `specialite` des enseignants et directeurs de département associés, tout en préservant leur tag d'établissement `[etab:<id>]`.
  - Doit mettre à jour le libellé de département pour toutes les classes rattachées.
- **Suppression d'un département** :
  - Détacher obligatoirement les classes (`classes.departement_id = null`) avant de supprimer la ligne du département pour éviter toute violation de clé étrangère.
  - Réinitialiser le champ département des enseignants à `"Non assigné"`.
  - Rétrograder automatiquement le rôle de tout `DirecteurDepartement` associé au département supprimé en `Enseignant`.

### F. Validation Stricte des Entrées Numériques (Aucune Valeur Négative)
- **Règle absolue** : Aucun champ numérique ne doit accepter de valeurs négatives ou nulles lorsqu'invalides.
  - **Effectif des classes** : `min="1"` et validation `eff > 0`.
  - **Capacité des salles** : `min="1"` et validation `cap > 0`.
  - **Capacité des groupes TP** : `min="1"` et validation `requestedCap > 0` (et `requestedCap <= classe.effectif`).
  - **Notes & Coefficients** (Secrétaire) : Notes restreintes à l'intervalle `[0, 20]`, coefficients `>= 1`.

---

## 3. Base de Données & Directives Supabase

### A. Politiques RLS (Row Level Security)
- En phase de validation ou d'évaluation scolaire :
  - Le script `disable_all_rls.sql` permet de désactiver le RLS sur les tables de l'application pour éliminer les erreurs de restriction d'accès HTTP (`406` / `PGRST116`).
  - En cas de RLS actif, s'assurer que les rôles `DirecteurEtablissement` et `SuperAdmin` bénéficient des droits `UPDATE` et `DELETE` sur `public.profiles` pour administrer les comptes enseignants/étudiants.

### B. Bonnes Pratiques PostgREST & Requêtes
- **Éviter `.single()` sur les mutations** :
  - Ne jamais utiliser `.update().select().single()` pour les opérations de mise à jour, car PostgREST lève l'exception `PGRST116: Cannot coerce the result to a single JSON object` si aucune ligne n'est immédiatement retournée.
  - Utiliser systématiquement `.update().select()` et vérifier `data && data.length > 0 ? data[0] : ...`.
- **Génération Sécurisée des Clés Primaires (`classes_pkey`)** :
  - Lors de la création d'enregistrements dans des tables dont la séquence d'auto-incrémentation peut être désynchronisée (notamment `classes`), calculer et spécifier le prochain identifiant disponible (`MAX(id) + 1`) pour prévenir l'erreur `duplicate key value violates unique constraint "classes_pkey"`.
- **Synchronisation Vercel & Local** :
  - Les variables d'environnement `NEXT_PUBLIC_SUPABASE_URL` et `NEXT_PUBLIC_SUPABASE_ANON_KEY` doivent être identiques et actives sur les déploiements de prévisualisation et production Vercel.
