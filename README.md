# LorenMine – Mine Deeper (version CatJer Mine)

Free 3D voxel mining game for the browser (PC, mobile, tablet), built for Playgama (Playgama Bridge SDK).
Mine ores, sell your haul, upgrade your pickaxe, dig through five layers down to the Abyss, defeat the night bosses and find the legendary Lorenite. Creative mode keeps the original sandbox.

Jeu de minage voxel 3D gratuit pour navigateur (PC, mobile, tablette), préparé pour Playgama.
Cette version est destinée à être publiée comme **mise à jour de la page LorenMine sur Playgama** : mêmes clés de sauvegarde, la progression des joueurs de LorenMine est reprise.

## 3.27.0 — proteger le joueur tant qu'il n'a pas de quoi repondre

Remonte par un joueur, confirme par les chiffres : le tueur frappe a 7 et la brute a 11 sur
20 points de vie. Trois coups, deux coups. Ces creatures sont calibrees pour un joueur arme et
blinde, mais elles traquent des les premieres minutes, jusque dans le camp.

Les degats encaisses sont desormais multiplies par un facteur qui suit l'equipement reel :

| Etat du joueur                | Facteur | Tueur | Coups pour tuer |
|-------------------------------|---------|-------|-----------------|
| tutoriel en cours             | 0,40    | 3     | 7               |
| tutoriel fini, rien du tout   | 0,50    | 4     | 5               |
| pioche niveau 2               | 0,60    | 4     | 5               |
| + epee                        | 0,75    | 5     | 4               |
| + armure                      | 1,00    | 7     | 3               |

Les bombes ne comptent pas comme une arme. Au-dela du seuil, les degats sont entiers : l'ambiance
reste celle voulue pour tout joueur equipe, et un coup fait toujours mal (plancher a 1).

Le facteur part avec chaque `progression_failed` sous le champ `guard`, pour mesurer l'effet.

## 3.26.0 — la pub pour se relever echouait

Remonte par un joueur : « regarder une pub pour revivre ne fonctionne pas, il faut depenser
des sous ». Confirme dans le code.

`platform.rewarded()` abandonnait si la video n'etait pas **ouverte** au bout de 5 secondes.
Une regie met couramment 8 a 12 secondes a remplir sur mobile, ou au tout premier appel d'une
session. Le jeu concluait « pub indisponible », et il ne restait au joueur que la reapparition,
qui coute des pieces. D'ou la remontee : la pub ne marche pas, donc on paie.

- l'attente avant ouverture passe de 5 s a 15 s ;
- le bouton affiche « Chargement de la pub… » et se bloque pendant l'attente, sinon le joueur
  croit qu'il est casse ;
- si la pub echoue vraiment, le message invite a reessayer au lieu d'annoncer une indisponibilite.

Verifie avec une regie simulee qui ouvre a 9 secondes : echec avant, relance accordee apres.

## 3.25.2 — rendre le four visible

Le four etait bien pose au camp depuis la 3.25.1, mais personne ne le voyait : c'est un cube
gris a dessus sombre, impossible a distinguer d'un bloc de pierre sur un sol de planches.

- une torche allumee contre le four et contre l'etabli ;
- le four fume en permanence quand le joueur est a moins de 40 blocs, et crache des braises
  quand une fournee cuit — ce qui sert aussi de retour visuel sur la fonte en cours.

## 3.25.1 — correctif : le four et la trouvaille etaient hors de portee

Deux defauts signales a l'essai, confirmes en reproduisant depuis une partie neuve.

**Le camp n'avait ni four ni etabli.** `_nearStation` cherche un vrai bloc a moins de 4 cases ;
le seul four du monde etait celui d'un lieu rare « camp detruit ». Il fallait donc fabriquer un
four (8 pierres) et le poser avant d'atteindre la moindre recette de four — autant dire que la
file de fonte etait invisible. Le camp porte maintenant les deux stations, comme il porte le
comptoir : four en (-2, +1) et etabli en (+2, +1).

**La trouvaille demandait 30 blocs.** La session mediane fait 1 min 48 : le seuil n'etait
pratiquement jamais atteint, donc la recompense n'existait pour personne. Ramene a 15 blocs,
avec un rappel a mi-parcours pendant qu'on mine — sans lui, rien ne bougeait a l'ecran entre
le debut et la fin.

## 3.25.0 — l'etagere a trophees

Les trouvailles du jour se posent desormais au camp, sur une etagere de bois a douze socles
pres du sechoir a herbes. Chaque trophee a sa forme et sa couleur ; la lanterne, l'eclat
d'etoile et la goutte d'ambre sont emissifs et se voient de loin.

En vue premiere personne le joueur ne se voit pas : une recompense qu'on ne peut pas regarder
ne vaut rien. Le camp sert donc de vitrine, et les socles vides montrent ce qui manque.

Les douze socles sont construits une fois avec le decor du camp ; seule leur visibilite suit
la collection, verifiee une fois par seconde. Aucun cout de rendu quand le joueur est loin,
le groupe du camp etant deja masque au-dela de 56 blocs.

## 3.24.0 — revenir demain : le four et la trouvaille du jour

Deux mecaniques qui se repondent : l'une dit QUAND revenir, l'autre POURQUOI.

**File de fonte hors-ligne.** Le four du camp accepte desormais une fournee : le joueur
enfourne 4 unites d'une recette existante (verre, briques, viande cuite, ragout, bombes),
les ingredients sont pris tout de suite et la cuisson avance en temps reel, jeu ferme compris
— 20 minutes par unite, 1 h 20 la fournee, 4 h au maximum. Une seule serie a la fois, rien
n'est perdu si le joueur ne revient pas. L'etat vit dans `stats`, deja sauvegarde en bloc.

**Trouvaille du jour.** Un pool FINI de douze trophees tourne, un par jour. L'objet est
nommee la veille sur l'ecran de pause et l'ecran de mort — la ou regarde un joueur qui
s'arrete — et il s'obtient en minant 30 blocs dans la journee, pas en se connectant. Le
joueur doit donc jouer pour l'avoir. Les trophees sont cosmetiques : aucune puissance, pour
ne pas casser les talents, les niveaux de camp et les rangs.

La ligne de pause affiche maintenant, dans l'ordre : l'etat du four, la trouvaille du jour,
puis le bonus de connexion.

## 3.23.0 — monetisation : viser la valeur, pas la frequence

Aucune interstitielle supplementaire : le rebond est a 44,4 % pour un seuil plateforme a 30 %.
Les 242 interstitielles `failed` de la semaine ne sont pas une perte — le pont saute
volontairement les appels trop rapproches et le jeu continue, comme la doc du SDK le prevoit.

- `preloadOnStart: pause_point` ajoute a la config du pont : la premiere interstitielle est
  prechargee des l'initialisation au lieu d'etre demandee a froid.
- Le delai de securite de l'interstitielle passe de 3 s a 8 s : 3 s coupait des regies lentes
  sur mobile avant qu'elles aient rempli.
- Se relever par pub rend desormais **toute la vie et 8 s de protection**, contre 60 % et 3 s
  pour la relance gratuite, inchangee. Sur 265 relances, 207 etaient gratuites et 58 seulement
  par pub : le gratuit cannibalisait la recompensee. La pub devient un choix de valeur, et le
  gratuit n'est pas durci pour ne pas abimer la retention.
- L'ecran de mort annonce ce que la pub apporte au lieu d'afficher seulement le compte a rebours.
- La roue : un message une fois par session au camp quand le tour gratuit du jour est disponible
  (34 sessions sur 849 l'avaient lancee ; la pastille rouge seule ne suffisait pas).

## Playgama

| Fonction | Implémentation |
| --- | --- |
| Démarrage | Bridge v2 chargé en premier, `bridge.initialize()` avant le jeu, progression de chargement, `game_ready` sur la première image jouable |
| Pause et son | `PAUSE_STATE_CHANGED` et `AUDIO_STATE_CHANGED` respectés ; après une pub, le jeu reprend toujours et récupère le clavier |
| Langue | `bridge.platform.language` (anglais par défaut, français) |
| Sauvegarde | `bridge.storage` uniquement (cache préchargé, écritures groupées) |
| Pubs récompensées | `revive` (se relever sur place), `survival_bonus`, `quest_reward`, `special_chest`, `bonus_chest`, `sell_double`, `mining_boost`, `daily_double`, `battle_win` — icône vidéo, toujours au choix |
| Pubs plein écran | depuis la 2.7, uniquement aux pauses naturelles (`pause_point`) : réapparition au camp, retour au camp, menu pause, fermeture de la boutique ou du camp — 3 min minimum entre deux, rien pendant les 2 premières minutes ni pendant le tutoriel |
| Classements | Bridge SaaS : `lorenmine_depth` (principal), `lorenmine_lorenite` |
| Achats | onglet Premium visible seulement si la plateforme propose les achats |
| Sons | Kenney (CC0), musiques de Tanner Helland (CC BY 4.0, crédits dans les paramètres) |

## Nouveautés 2.2

- **Camp de base** (touche C, bouton maison du HUD, menu pause) : Maison, Forge, Entrepôt, Tour de guet, Laboratoire, niveaux 1 à 10, coût en pièces + minerais.
- **Mineraidex** : 8 minerais (Commun, Rare, Épique, Légendaire), silhouettes « ???? », récompenses à 25 / 50 / 75 / 100 % et titre « Maître Prospecteur ».
- **Monde vivant** : herbes, fleurs, champignons, buissons, jeunes arbres, rochers, souches, eau animée ; biomes Volcan et Cristal (au-delà de 130 blocs) ; lieux rares (tour, ruine, grotte spéciale, portail ancien, statue, arbre géant, cristal géant, camp détruit, coffre abandonné) ; poussière, feuilles, papillons, lucioles, fumée, braises.
- **Sauvegardes** : les anciennes sauvegardes se chargent sans perte ; le Mineraidex reprend les minerais déjà trouvés ; aucune structure n'est ajoutée sur une zone déjà modifiée par le joueur.

## Nouveautés 2.6

- **Tutoriel en 3 étapes** pour les nouveaux joueurs (fenêtre néon, suivi compact, coches animées, célébration) :
  1. miner 20 blocs → +50 pièces ; 2. bâtir l'abri du camp + poser le coffre offert → +100 pièces et la pioche suivante ;
  3. nourriture, arme, feu → coffre rare, +200 pièces et Tour de guet (détecteur de minerais rares).
  Progression dans la sauvegarde (`stats.tutorial`) ; les joueurs existants ne le voient pas.
- **Coffre quotidien** pour les joueurs qui reviennent, qui grossit avec la **série de jours consécutifs** (affichée dans le menu pause).

## 3.21.5 — l'interstitielle refusait de se déclencher

Deux conditions de trop empêchaient toute coupure publicitaire, relevées pendant la certification.

- **Le focus du document.** Le jeu exigeait `document.hasFocus()`. Sur Playgama il tourne dans une
  iframe : dès que le joueur clique sur la page autour, le document du jeu perd le focus et la pub
  était refusée alors que le joueur est bien là. Condition retirée ; `visibilityState` suffit pour
  écarter un onglet caché.
- **Le tutoriel entier.** Les trois étapes bloquaient les interstitielles. Un testeur en début de
  partie ne pouvait donc jamais en déclencher une. Seule la première étape les interdit désormais.

## 3.21.4 — sauvegardes : l'outil de certification ne voyait rien passer

Le test « Game Saves » de Playgama répondait « la plateforme n'a détecté aucune tentative
d'enregistrement ». Reproduit en local avec un faux pont qui journalise chaque appel : le jeu
appelait bien `bridge.storage.set`, mais pas forcément pendant la fenêtre observée.

- **Enregistrement périodique** — toutes les quinze secondes de jeu réel, la progression part à
  la plateforme. Une partie sans pause ni changement de réglage pouvait auparavant rester très
  longtemps sans la moindre écriture.
- **Envoi plus rapproché** — le regroupement des écritures passe de trois secondes à une seconde
  deux, et force la transmission immédiate.
- **Défaut latent corrigé** — quand le pont n'était pas encore prêt, `flush` **effaçait** les clés
  en attente : la progression des premières secondes partait silencieusement à la poubelle. Elles
  sont désormais conservées et réessayées.

Vérifié au banc : huit écritures en trente-cinq secondes, jamais plus de quinze secondes sans
sauvegarde.

## 3.21.3 — le bot fait tout ce qu'un joueur fait

### La cause racine des blocages

Ce n'était ni le saut ni la marche : **un panneau ouvert met le jeu en pause**, donc la boucle du
bot ne tournait plus du tout. Carte de récompense, coffre de session, offre de pub — le bot restait
figé devant, sans rien pouvoir faire, parfois trois minutes d'affilée. Mesuré en traçant les appels :
une seule décision en seize secondes. Il réclame ou ferme désormais, comme un joueur. Après
correction : 275 décisions sur la même durée, et le plus long arrêt tombe de 190 s à **6 s**.

### Ce qu'il sait faire en plus

- **Creuser un puits** — avec une pioche correcte, loin du camp et de jour, il taille un escalier,
  descend sous −22 où se trouvent rubis, diamant et Lorenite, s'y sert, puis retaille vers le haut
  pour sortir. Le cap de la galerie est figé au départ : sans cela le bot recalculait « devant moi »
  pendant qu'il tournait vers le bloc visé et n'appuyait jamais.
- **Se murer pour la nuit** — loin du camp, menacé, il pose des blocs autour de lui et sur sa tête
  plutôt que de traverser la nuit à découvert.
- **Dormir** dans un lit du camp.
- **Fabriquer à l'établi** autant qu'à la main : pioches, flèches, torches. Le jeu vérifie lui-même
  la proximité de la station, donc aucun passe-droit.
- **Poser des torches** quand il fait noir ou qu'il est sous terre, sans y passer tout son stock.
- **Acheter** une meilleure pioche, une arme s'il se bat souvent, des points de vie s'il meurt trop.
- **Réclamer ses récompenses** et vider les panneaux qui bloquent la partie.
- **Décrocher d'un combat** : vingt secondes de bagarre cumulées, puis il rompt et s'éloigne, sinon
  il passait les deux tiers de la partie à enchaîner les monstres.
- **Renoncer à vendre** quand le sac reste plein de terre et de pierre, qui ne se vendent pas.

### Mesures, quatre minutes en ×4

754 pièces gagnées, 130 blocs extraits, descente jusqu'à **−21**, 714 blocs parcourus, deux talents
pris, torches fabriquées et posées, récompenses réclamées. Plus long arrêt **6,5 s**, aucune
téléportation, aucune erreur.

## 3.21.2 — le bot joue vraiment : locomotion refaite, combat, achats, construction

Analyse complète de la locomotion et ajout de tout ce qu'un joueur sait faire.

### Ce que l'analyse a révélé

Le diagnostic « il ne sait pas sauter » était faux : **le moteur franchit déjà tout seul une
marche d'un bloc** en marchant (`tryAxis` dans `js/player.js`). Si le bot restait collé, c'est
qu'il poussait contre un obstacle d'au moins deux blocs — un tronc — où sauter ne sert à rien.
Deux vrais défauts, en revanche :

- le saut se déclenche au front montant (`jumpLatch`) : le bot maintenait la touche, donc il ne
  sautait **qu'une seule fois** et plus jamais ensuite ;
- à la mort, le jeu se met en pause, donc la boucle du bot ne tournait plus du tout : il restait
  mort indéfiniment. La réapparition est maintenant traitée hors de cette garde.

### Locomotion refaite

Le bot sonde la vraie boîte de collision du joueur (`_collides`, rayon 0,3, hauteur 1,8) à trois
hauteurs : libre, marche d'un bloc que le moteur franchira seul, ou mur. Devant un mur, il
**contourne** — il teste les diagonales et les côtés, s'engage une seconde, et abandonne la cible
après six détours. Le saut est désormais envoyé par impulsions.

Garde-fou général : **toute cible expire au bout de quarante-cinq secondes**. Une quête dont la
destination échoue est mise de côté trois minutes, un bloc inatteignable une minute, une créature
qu'on n'arrive pas à tuer quarante-cinq secondes.

### Il fait maintenant tout ce qu'un joueur fait

- **Se battre** : il vise la créature et maintient l'attaque, comme le joueur. Il n'engage que ce
  qu'il voit vraiment (ligne de vue vérifiée), à moins de 2,5 blocs d'écart de hauteur, et
  seulement au-dessus de 45 % de vie. En dessous, il fuit à l'opposé du monstre.
- **Mourir et revenir** : il clique sur « Réapparaître », comme un joueur, et les morts sont
  comptées dans le bilan.
- **Manger** quand la faim descend.
- **Poser des torches** quand il fait noir ou qu'il est sous terre.
- **Fabriquer** ce qui lui manque à la main (torches).
- **Acheter** : une meilleure pioche dès qu'il en a les moyens, une arme s'il se bat souvent.
- **Améliorer le camp** : le bâtiment le moins cher qu'il peut s'offrir.
- **Ouvrir les coffres** qu'il croise.
- **Investir ses éclats** dans l'arbre de talents, selon son profil.

Toutes ces actions passent par les fonctions que les boutons de l'interface appellent : le bot
paie le même prix, subit les mêmes refus et ne reçoit rien gratuitement.

### Mesures, quatre minutes en ×4

Plus long arrêt ramené de 166 s à **19 s**, 631 blocs parcourus, et sur une seule session :
pioche de pierre achetée, torches fabriquées, deux niveaux de camp, un talent pris, deux morts
suivies de deux réapparitions. Les deux « sauts » de plus de dix blocs relevés par le contrôle
anti-triche sont les réapparitions au camp — le jeu lui-même, pas le bot.

## Correctif 3.21.1 — le bot ne reste plus coincé

Trois causes se cumulaient, toutes corrigées.

- **Détection de blocage trop sensible.** Elle comparait la position d'une image à l'autre : un
  personnage qui sautille contre un tronc avance de quelques centimètres, ce qui remettait le
  compteur à zéro en permanence. La comparaison se fait maintenant sur une fenêtre d'une seconde
  et demie, et le bot longe d'abord l'obstacle avant d'abandonner sa cible.
- **La lassitude oscillait au seuil.** Après quinze décisions de récolte, le bot laissait tomber
  une seule fois, puis repartait miner au même endroit. C'est désormais une vraie pause de
  trente-cinq secondes sans récolte.
- **Aucun plafond de temps sur place.** Le bot pouvait creuser indéfiniment dans le même carré.
  Il quitte maintenant la zone au bout de quarante secondes, quoi qu'il fasse, et met de côté
  pendant une minute un bloc qu'il n'arrive pas à casser.

Mesuré sur deux minutes en ×4 : plus long arrêt ramené de 102 s à 22 s, distance parcourue de
71 à 456 blocs.

## Nouveautés 3.21 — Mode Observateur IA

Un joueur artificiel que l'on peut lancer depuis les Réglages, pour observer et équilibrer.

### Il ne triche pas

Le bot n'agit jamais sur le monde directement : il écrit dans `LM.input`, exactement là où
arrivent le clavier et le joystick. Il marche, saute, vise et mine par les mêmes fonctions que
le joueur, subit les mêmes dégâts, la même faim, les mêmes monstres, et paie le même prix pour
tout. Pendant qu'il joue, les entrées humaines sont ignorées (`LM.input.botLock`).

Sa perception est bornée à 14 blocs autour de lui — ce qu'il a sous les yeux — plus ce que
l'interface montre réellement : quêtes en cours, lueur de curiosité, éclats disponibles. Il ne
connaît pas un lieu qu'il n'a jamais approché, ne mine pas un bloc enterré qu'il ne voit pas,
et ne casse rien au-dessus du niveau de sa pioche.

Vérifié sur trois minutes en ×4 : écart maximal entre deux relevés de 250 ms = 4,92 blocs,
soit la vitesse de marche sur quatre pas de simulation. **Zéro téléportation.**

### Hiérarchie de décision

Survie et déplacement, puis récolte, puis quêtes, puis découvertes, puis exploration libre.
Il rentre vendre quand le sac est plein, mange quand il a faim, et ne rentre la nuit que s'il
est entamé ou si une créature approche — pas systématiquement.

Deux garde-fous pour que le comportement reste crédible : il ne démonte pas son propre camp
(rien dans un rayon de 16 blocs de la base), et il se lasse d'un même filon au bout d'une
quinzaine de décisions, comme un joueur qui va voir ailleurs.

### Profils

Mineur, Explorateur ou Équilibré. Le profil oriente ce qu'il mine et l'ordre dans lequel il
investit ses éclats dans l'arbre de talents. Il est affiché en permanence.

### Tableau d'observation

Panneau en temps réel : temps de session et vitesse, profil, rang et total de talents, talents
investis et éclats, quêtes rendues, contenu du sac, distance, blocs extraits, lieux rares,
espèces vues, événement en cours, objectif et décision courante.

À l'arrêt, un résumé de session est affiché et écrit dans la console : durée, blocs extraits,
pièces gagnées, quêtes, lieux rares, espèces, talents pris et rang atteint, distance, zones
explorées.

### Accélération et caméras

×1, ×2, ×4, ×8 : la boucle est séparée en « une image affichée » et « un pas de simulation ».
Les pas rejoués utilisent le même pas de temps qu'une partie normale et ne redessinent pas la
scène — la physique reste identique, seul le temps passe plus vite.

Quatre vues : Suivi (caméra du jeu), Libre (orbite lente), Carte (vue aérienne) et Cinéma
(cadrage qui change selon ce que fait le bot).

### Première observation utile

En trois minutes à ×4, la première version passait 78 % de son temps à rentrer au camp dès la
tombée de la nuit. Après assouplissement de la règle : 45 % de récolte, 40 % d'exploration,
6 % de faune, 6 % de survie, 3 % de quêtes — et 281 blocs parcourus au lieu de 102.

## Nouveautés 3.20 — rangs, titres et parcours

Système de prestige entièrement déduit de l'existant : aucun compteur n'est dupliqué, et tout
se range dans `game.stats`, déjà sauvegardé en bloc.

### Rang global

Calculé sur le total des talents débloqués — les deux branches (12 niveaux) plus les cinquante
niveaux de camp, soit 62 au maximum. Neuf paliers : Vagabond, Prospecteur, Mineur, Explorateur,
Chercheur de Lorenite, Maître Prospecteur, Gardien des Terres, Seigneur des Mines et Légende de
LorenMine. L'écran affiche le rang, la barre de progression, ce qui manque pour le suivant et
le total débloqué.

### Rangs de branche

- **Mineur** : Casseur de Pierre, Fouilleur, Mineur, Foreur, Maître Mineur, Seigneur des Filons.
- **Explorateur** : Marcheur, Éclaireur, Explorateur, Cartographe, Pionnier, Maître des Horizons.
- **Camp** : Habitant, Intendant, Bâtisseur, Maître du Camp, Gouverneur, Seigneur du Camp —
  calculés sur le total des niveaux des cinq bâtiments déjà en place.

### Titres spéciaux

Sept titres définitifs : Chasseur d'Étoiles (première météorite), Archéologue (première mine
oubliée), Éveillé (premier autel), Ami de la Faune (le cerf), Maître Naturaliste (les cinq
espèces), Collectionneur (les quatre reliques) et Légende Vivante (les trois lieux d'exception).

### Récompenses visuelles

Sans aucun effet de jeu : couleur de rang dès Prospecteur, icône de sac à Explorateur, **pioche
dorée** à Maître Mineur, **poussière de Lorenite** autour du joueur à Seigneur des Mines, et
**badge de titre affiché en permanence** une fois Légende.

### Parcours

Dix chiffres résument la partie : talents, quêtes rendues, météorites, mines, autels, animaux
observés, espèces, reliques, blocs extraits et distance parcourue.

### Sauvegarde

Quatre clés ajoutées dans `game.stats` (`titles`, `found`, `species`, `dist`), qui est déjà
sauvegardé : aucune nouvelle plomberie, et une sauvegarde antérieure repart simplement de zéro
sur ces compteurs sans rien perdre.

## Nouveautés 3.19 — quêtes courtes et talents permanents

Deux systèmes de progression, greffés sur ce qui existait déjà plutôt que posés à côté.

### Arbre de progression — trois branches

Un onglet **Talents** rejoint le panneau du camp. Les niveaux sont définitifs et sauvegardés.

- **Mineur** (6 niveaux, éclats) — +7 % de vitesse de minage, +3,5 % de minerai double et
  +0,12 de portée par niveau. Au maximum : la pioche mord 42 % plus vite.
- **Explorateur** (6 niveaux, éclats) — +4,5 % de marche, +30 places de sac, −9 % de dégâts de
  chute et +22 blocs de détection par niveau. Au maximum : marche +27 %, sac +180 places,
  chutes deux fois moins dures.
- **Camp** — les cinq bâtiments à dix niveaux qui existaient déjà (santé, vitesse de minage,
  places de sac, remises en boutique, rayon de détection) ; l'arbre les résume et y renvoie.

Les bonus se cumulent avec ceux du camp, des reliques et des missions : sac de 120 à 300 places
en test, vitesse de minage × 1,42, dégâts de chute × 0,46.

### Quêtes courtes — cinq familles

Trois quêtes en cours en permanence, jamais deux de la même famille. Chacune rendue est aussitôt
remplacée, et rapporte des pièces et des **Éclats**, la monnaie des talents.

- **Récolte** — extraire 18 minerais, couper 14 bûches, casser 40 pierres, miner sous −20.
- **Exploration** — s'éloigner à 140 blocs, descendre sous −24, trouver un lac, traverser 3 biomes.
- **Découverte** — découvrir 2 lieux, ouvrir 2 coffres, trouver un lieu d'exception.
- **Faune** — observer lapins, corbeaux, poissons, et apercevoir le cerf (rare, bien payé).
- **Événements** — assister à une merveille, exploiter un filon affleurant.

### Sauvegardes

Deux clés s'ajoutent au bloc Survie, `talents` et `shards`, plus `sideq` pour les quêtes en cours.
Une sauvegarde d'avant la 3.19 démarre simplement à zéro avec trois quêtes neuves : rien n'est
perdu ni réécrit. Vérifié aussi sur données abîmées (niveau 99, éclats « abc », quête inconnue) :
tout est borné sans casse.

## Nouveautés 3.18 — chaque partie a sa surprise

Première moitié du chantier « rétention » : les événements, les lieux d'exception et le signal
de curiosité. Aucune sauvegarde n'est touchée (rien de nouveau n'est écrit), les blocs existants
ne changent pas et les mondes déjà créés gardent tous leurs lieux.

### Merveilles (`js/wonders.js`)

Un événement rare, toujours agréable : jamais de malus, rien qui interrompe le joueur. Première
apparition après environ trois minutes, puis quatre à huit minutes d'écart, jamais deux à la fois.

- **Migration** — un vol en V traverse le ciel de part en part.
- **Vol de corbeaux** — une nuée passe en désordre au-dessus des arbres.
- **Étoiles de Lorenite** — des traînées dorées filent dans la nuit.
- **Nuit très claire** — la lune porte loin : on y voit presque comme au crépuscule.
- **Filon affleurant** — un petit gisement riche sort de terre à portée de marche, signalé par
  une lueur. Il reste sur place : c'est une vraie récompense, pas un décor qui s'évapore.
- **Accalmie** — le ciel se dégage et l'air se calme.

La pluie légère et la brume du matin étaient déjà au catalogue météo depuis la 3.13.

### Lieux d'exception

Le monde comptait déjà coffre abandonné, ruines, grotte, statue, portail, camp détruit et arbre
géant. Trois lieux rares s'y ajoutent, jamais à moins de 115 blocs du camp et seulement dans une
case de lieux sur cinq à cette distance — deux à quatre par monde :

- **Mine oubliée** — chevalement de bois éclairé, galerie qui descend en pente avec étais et
  torches, filons dans les parois, salle du fond avec coffre, or et Lorenite.
- **Autel ancien** — disque de pierre moussue, quatre piliers dont certains brisés, relique au
  centre entre deux blocs de cristal.
- **Météorite de Lorenite** — cratère de roche brûlée, cœur de cristal, éclats de pierre corrompue
  projetés alentour, et un coffre au bord.

### Signal de curiosité

Quand un de ces lieux est à moins de 150 blocs et que le joueur n'y est jamais allé, une colonne
de lueur se devine dans sa direction. Elle ne dit pas ce que c'est, faiblit à mesure qu'on
approche et s'éteint sur place : la découverte reste entière.

## Nouveautés 3.17 — eau crédible et monde vivant

Passe visuelle. Aucune mécanique, aucune statistique, aucune recette, aucune sauvegarde n'est
touchée ; `js/world.js` n'est pas modifié, donc la génération du monde et les mondes existants
sont intacts.

### Zones d'eau

L'eau n'est pas faite de blocs : c'est une nappe animée posée sur le lit de sable. Trois défauts
la faisaient passer pour du décor bleu, tous corrigés.

- **Les trous sont bouchés.** La nappe était posée 2 cm au-dessus du sol, mais sa vague descendait
  de 4,5 cm : à chaque creux l'eau passait sous le sable, ce qui dessinait des bandes diagonales de
  fond nu. La vague ne descend plus jamais sous le niveau de la nappe.
- **Les lacs lointains ne sont plus à sec.** L'eau était limitée au rayon du décor (40 à 64 blocs)
  et plafonnée à 5 000 quads : au-delà, on voyait le lit de sable. Les colonnes d'une même ligne
  sont désormais fusionnées en bandes — un grand lac passe de 3 700 quads à 330 — et l'eau a sa
  propre portée, celle du terrain. Couverture mesurée : 100 % des colonnes d'eau visibles.
- **Une seule surface par monde.** Toutes les nappes sont au même niveau ; là où le terrain dépasse,
  il n'y a pas d'eau : ce sont les berges et les îlots.
- **Profondeur, reflet, ondulations.** Chaque sommet porte sa profondeur : turquoise clair et
  translucide près du bord (on voit le fond), bleu profond au large. L'eau prend la couleur du ciel
  du moment, un éclat lumineux glisse à sa surface, et deux vagues croisées l'animent.
- **Berges naturelles.** Roseaux et galets poussent là où la terre touche l'eau.

### Faune sauvage (`js/fauna.js`)

Décor pur : rien ne se chasse, ne se ramasse ni ne compte. Une espèce = un InstancedMesh, effectifs
fixes (pooling), IA à 10 Hz, animation réduite au tiers au-delà de 45 blocs, recyclage au-delà de 78.

- **Lapins** — forêts et plaines, déplacements au hasard, fuite en bonds dès qu'on approche à 8 blocs.
- **Corbeaux** — surtout autour des terres de Lorenite, posés au sol ou en vol, ailes battantes ;
  ils s'envolent quand on approche.
- **Oiseaux** — perchés sur les arbres, ils pivotent et changent d'arbre de temps en temps.
- **Poissons** — sous la surface des lacs et des rivières, petits allers-retours, demi-tour au bord.
- **Cerf** — un seul, très rare, jamais à moins de 140 blocs du camp ; il détale de loin.

### Vie du camp

- **Un chat** dort près du feu : il respire, remue la queue et s'étire toutes les quinze secondes.
- **Un chien** accompagne l'explorateur, puis va se coucher près du feu, queue battante.
- **Le marchand nourrit les poules** : il jette du grain et les quatre poules accourent et picorent.
- **Les poules** alternent marche, picorage et grattage de la patte.
- **Le forgeron** garde son marteau et ses étincelles, et lève les yeux sur qui passe devant lui.
- **L'explorateur** s'assoit parfois au coin du feu.
- **Fumée d'atelier** : une vraie colonne au-dessus de l'enclume, avec des braises.
- **Lanternes vivantes** : chaque flamme vacille à son propre rythme, davantage la nuit.
- **Herbe du camp éclaircie** : elle était si haute qu'elle cachait animaux, objets et habitants.

### Vérifications

Collisions inchangées, aucune erreur JavaScript, coût de la faune et des PNJ dans le bruit de mesure
(11,5 contre 11,2 images/s en rendu logiciel, avec et sans). Les monuments d'horizon, qui
apparaissaient en silhouettes noires, sont éclaircis.

## Nouveautés 3.16 — plus aucun soldat

Le jeu ne contient plus de PNJ de combat, nulle part.

- **Soldats alliés supprimés** — les renforts casqués à plumet et épée qui arrivaient à chaque
  vague du champ de bataille n'existent plus : `spawnAlly`, `hitAlly`, `nearestFoe`,
  `_updateAllies`, `_callAllies`, la table `LM.ALLY`, l'entrée `ALLIES` du champ de bataille et
  le message « Renforts » ont été retirés du code et des deux langues.
- **Armée de fond supprimée** — les 320 fantassins et 42 cavaliers qui chargeaient à l'horizon du
  champ de bataille sont retirés (`_initArmy`, `_updateArmy`).
- **Ciblage retiré** — les tueurs ne cherchent plus de soldat allié : ils s'en prennent au joueur.
- **Le champ de bataille reste** — vagues, tueurs, artillerie, chef de guerre et récompense
  fonctionnent comme avant ; le joueur les affronte seul.
- **Les fortifications du camp restent** — parapet de sacs de sable et postes de guet : ils servent
  réellement d'abri pendant un assaut, et les retirer changerait les mondes déjà créés.

## Nouveautés 3.15 — un camp civil

Le camp doit se lire comme un village de pionniers, pas comme une place d'armes.

- **Bannières de guerre retirées du camp** — les six bannières qui cernaient la base portaient une
  pique plantée et un casque abandonné. Elles ne sont plus posées autour du camp ; elles restent
  autour des lieux lointains et du champ de bataille, là où le monde est réellement dangereux.
- **Objets du quotidien** — un banc près du feu, un séchoir à herbes dont les bottes se balancent,
  un seau d'eau, un tonnelet et un tas de bois coupé.
- **Les trois habitants sont des civils** — un forgeron artisan (tablier de cuir, marteau de forge
  sur son enclume), un explorateur (sac à dos, chapeau, carte) et un marchand ambulant (besace,
  charrette). Aucune armure, aucun casque, aucune épée, aucune patrouille, aucune garde de porte,
  aucun comportement agressif.

## Nouveautés 3.14 — le camp est habité

Trois PNJ purement décoratifs vivent au camp. Tout tient dans un module isolé, `js/npc.js` :
aucun bloc posé, aucune sauvegarde lue ou écrite, aucune ressource, aucun échange, aucune
statistique, aucune interaction de jeu. Le joueur ne peut ni les toucher ni les frapper :
ce sont des meshes, pas des entités.

- **Le forgeron** — tablier de cuir, bandeau, marteau. Il tourne autour de son atelier, inspecte
  les caisses, revient à son enclume (une enclume décorative a été ajoutée près des outils) et
  frappe toutes les 4 à 8 secondes, avec une gerbe d'étincelles. Parfois il s'étire.
- **L'explorateur** — sac à dos, gourde, chapeau à larges bords. Il parcourt le camp, observe les
  bâtiments, va regarder l'horizon et déplie sa carte, le nez en l'air.
- **Le marchand ambulant** — toque, besace et charrette chargée de caisses et de jarres. Il
  stationne, change de place lentement, quitte le camp pour la route puis revient une minute ou
  deux plus tard ; la charrette le suit, roues qui tournent.
- **Déplacement léger** — pas de recherche de chemin : chacun vise un point d'intérêt du camp
  (enclume, caisses, tonneaux, feu, linge, perches à lanterne), oscille légèrement en marchant et
  change de but quand un mur, un atelier ou une caisse le gêne. Ils ne sortent jamais du camp.
- **Petites scènes** — quand deux habitants se croisent, ils s'arrêtent quelques secondes face à
  face. Aucun texte à l'écran, seulement des animations.
- **La nuit** — ils préfèrent nettement les zones éclairées : feu de camp et perches à lanterne.
- **Coût** — l'IA ne tourne que dix fois par seconde, et rien n'est calculé ni affiché si le joueur
  est à plus de 70 blocs du camp.

## Nouveautés 3.13 — un monde vivant

Passe purement visuelle : aucun bloc, aucune recette, aucun combat, aucune sauvegarde n'est touché.
Seuls `js/decor.js`, `js/game.js`, les langues et le numéro de version changent — la génération du
monde (`js/world.js`) est inchangée, donc les mondes déjà créés restent identiques.

- **Arbres** — les arbres décoratifs passent d'un tronc + une boule à un tronc évasé (racines
  apparentes), deux ou trois branches visibles et trois couches de feuillage de teintes différentes
  (sombre et large en bas, claire et petite en haut). Chaque arbre penche légèrement, selon sa
  position. Un arbre sur quarante est un géant de 6 à 10 blocs ; ils ne poussent jamais près du camp.
- **Canopées en blocs** — les arbres du monde gardent exactement les mêmes blocs, mais reçoivent
  par-dessus des touffes de feuilles arrondies qui cassent la silhouette cubique.
- **Ciel** — soleil et lune visibles (la lune a ses cratères), champ de 900 étoiles dont une bande
  de Voie lactée, scintillement par petits groupes, nuages plus nombreux sur deux hauteurs.
  Les dessous des nuages et des oiseaux ne sont plus noirs.
- **Météo** — deux temps visuels de plus : ciel couvert et brume du matin (la brume ne tombe qu'au
  lever du jour et ne cache jamais un ennemi proche). Aucun effet sur le jeu.
- **Lorenite** — cristaux géants de 10 à 20 blocs plantés dans les terres cristallines comme points
  de repère, avec une lumière qui pulse ; poussière d'or en suspension et éclats qui montent.
- **Sol et sous-bois** — branches mortes couchées en forêt, en plus des champignons, fougères et
  touffes d'herbe déjà présents.
- **Vie du camp** — caisses, tonneaux, ballots, outils appuyés, linge tendu qui ondule, et quatre
  poules qui marchent, picorent et font le tour du camp. Décor pur : rien de solide.
- **Pollen** — de fines poussières dorées montent dans la lumière du jour, en forêt et en plaine.
- **Horizon** — monuments plus nombreux et mieux lisibles, toujours fondus dans la brume du lointain.

## Nouveautés 3.12 — un univers reconnaissable : la corruption Lorenite

Aucune mécanique, aucune économie, aucun combat, aucune quête touchés. Les mondes déjà créés gardent leur sol : tout est tiré de la graine.

- **Corruption Lorenite — la signature du jeu** : le cristal passe du bleu à l'or en fusion. Dans la zone cristal, la roche se couvre de veines dorées (nouveau bloc `corrupted_stone`) et les aiguilles poussent en bouquets jusqu'à 11 blocs, qui essaiment des racines cristallines autour d'eux. Hors zone, de rares **fissures** (4 % de la surface) laissent la corruption affleurer : où qu'on aille, on finit par en croiser une.
- **La corruption grandit avec le joueur** : les éclats du décor s'agrandissent à chaque palier de danger. Le sol enregistré, lui, ne bouge pas — les sauvegardes restent valables.
- **Horizons habités** : six monuments décoratifs — tour éventrée, arche rocheuse, cheminée industrielle, statue au bras cassé, pont suspendu rompu, forteresse écroulée — posés sur une grille de 118 blocs, une case sur deux. Dans n'importe quelle direction, il y a une silhouette au loin. Six géométries fusionnées, six appels de dessin, aucune collision.
- **Forêts naturelles** : huit sortes d'arbres (petit, classique, grand, dense, mort, brûlé, souche, tronc cassé) avec hauteur, largeur, densité de feuillage, trouées et couronne décalée tirées de la position. Le tronc reste là où il était, donc les forêts connues ne se déplacent pas.
- **Camp éclairé** : sept lanternes sur perches autour du camp — de vraies torches, donc elles utilisent le pool de lumières existant.
- **Air de corruption** : dans une zone contaminée, la brume vire à l'or.

Reste à faire : PNJ du camp (forgeron, marchand ambulant, explorateur), poules, enclume animée, fumée des ateliers, ossements et branches au sol, météorites et machines anciennes.

## Nouveautés 3.11 — le monde prend l'identité « survie voxel cuivrée »

La 3.10 avait harmonisé l'interface ; cette passe harmonise le monde lui-même. Aucune mécanique, aucun équilibrage touché.

- **Le terrain raconte une histoire** : quatre sortes de restes semés partout — palissade brisée et bouclier tombé, caisses et tonneaux éventrés, pan de mur écroulé avec ses gravats, chantier de bûcheron avec sa hache plantée. Deux fois plus denses sur la terre brûlée, absents autour du camp.
- **Relief** : une zone sur trois reçoit un accident de terrain — éperon rocheux (point haut), effondrement (trou à explorer) ou butte. Le bruit de base n'est pas touché, donc les mondes déjà joués gardent leur sol ; rien n'est posé près du camp ni sur une zone déjà modifiée.
- **Camp vivant** : un vrai feu de camp (cercle de pierres, bûches croisées, trois flammes qui vacillent, lumière chaude qui bat, braises et fumée), plus des caisses, des tonneaux et du bois empilé autour de la plateforme.
- **Portail spectaculaire** : tourbillon de braise à cœur blanc, bord qui ondule, braises aspirées vers l'anneau, fumée lourde au sol, lumière qui bat comme une forge, faisceau ambre au lieu du violet.
- **Teinte de zone** : l'air se colore selon la région — brun brûlé dans le volcan, violet sourd près des cristaux, terre sous le sol, et un voile cuivré partout ailleurs qui s'épaissit pendant la guerre. Chaque capture d'écran a la même signature.
- **Créatures lisibles** : ombre portée sous chaque créature et chaque soldat, apparition qui sort du sol en grandissant, mort qui s'affaisse, rétrécit et s'efface.
- **Météo étendue** : tempête de poussière et pluie de cendres s'ajoutent à la pluie et à l'orage, avec dérive du vent, couleur et vitesse propres à chaque temps.
- **Minerais précieux repérables** : or, rubis, diamant et lorenite posent une auréole claire sur la roche autour d'eux — visibles de loin dans une galerie sombre, sans halo agressif.
- **Obsidienne** : mouchetée de braise au lieu de violet.

Reste à faire pour une passe suivante : un bloc de métal rouillé pour les structures, et des passages étroits taillés dans le relief.

## Nouveautés 3.10 — une seule identité graphique

Tout le jeu adopte le style de la zone de jeu : survie voxel, teintes chaudes, interface sombre à contours lumineux. Aucune mécanique, aucun équilibrage n'a bougé — seuls le design, l'interface et les effets changent.

- **Jetons de couleur** : un seul jeu de variables dans `:root` (or, cuivre, braise, bois, surfaces, contours, ombres, rayons). Plus aucune couleur en dur dans les composants, donc une teinte se change à un seul endroit.
- **Du violet froid aux teintes du monde** : fonds, contours, barres, écran de chargement, écran d'erreur, listes déroulantes, carte de récompense et barre de boss passent au brun chaud et au cuivre.
- **Tutoriel** : il était en néon cyan et magenta, le plus gros écart avec le jeu. Il garde son cadre biseauté et son balayage, mais en braise et en or.
- **Surface commune** : fond sombre translucide, contour lumineux discret, ombre profonde et filet de lumière en haut — la même recette pour le HUD, les fenêtres, les bandeaux, la boutique, le camp et le Mineraidex.
- **Boutons** : survol, pression (enfoncement et ombre interne), repère clavier et animation de clic sur tous les boutons, onglets, segments, cases et emplacements. Les boutons de pub passent du vert au cuivre, le relevage gratuit garde un vert de forêt.
- **Réglages** : curseurs et cases à cocher dessinés comme le reste, à la place des contrôles gris du navigateur.
- **Effets** : voile chaud sur les bords de l'écran, reflet lent sur les objets rares, carte de récompense qui respire, gains plus lisibles, et **poussière qui flotte dans l'air** autour du joueur (160 grains dans une boîte glissante).
- **Mobile** : fenêtres jamais coupées (vérifié écran par écran en 390 × 780), cibles tactiles d'au moins 46 px, grilles resserrées, et l'aide « Comment jouer » ne chevauche plus la carte de quête ni le titre d'accueil.
- **Raretés** : pierre, cuivre, braise, or — une échelle qui chauffe, à la place du bleu et du violet.

## Nouveautés 3.9 — la guerre devant la porte, et la forteresse

- **Champ de bataille à côté du camp** : il n'est plus tiré au sort parmi les lieux lointains, il est planté entre 46 et 64 blocs du comptoir, sur le terrain plat et sec le plus proche. Depuis le camp on voit les deux armées, les bannières et la colonne de fumée, et on entend les tambours dès qu'un affrontement commence.
- **Forteresse ennemie** : muraille crénelée de 23 blocs avec porte barrée et tours d'angle, donjon de 11 blocs de haut derrière, bannière noire au sommet, torches, et un coffre dans le donjon. Posée à 26 blocs du centre, du côté opposé au camp : c'est la silhouette qui ferme l'horizon du champ.
- **Correctif** : la construction du lieu s'arrêtait dès que la zone générée ne touchait pas le disque de l'arène — la forteresse n'était bâtie qu'à moitié. La marge de recherche des lieux passe de 14 à 30 blocs.

## Nouveautés 3.8 — un vrai champ de bataille

Deux armées s'affrontent autour du joueur, au lieu de vagues qui arrivent sur lui.

- **L'armée au loin** : 320 fantassins et 42 cavaliers se chargent en deux lignes concentriques autour de l'arène — les alliés en bleu tiennent le cercle intérieur, l'ennemi en rouge presse depuis l'extérieur. Tout est dessiné en deux appels (InstancedMesh), la hauteur du sol de chaque combattant est calculée une seule fois, et l'armée n'apparaît qu'à moins de 95 blocs.
- **Soldats alliés** : à chaque vague, 3 à 5 soldats (plumet bleu, bouclier, épée) arrivent du côté du joueur et se battent vraiment — ils choisissent la créature la plus proche, frappent, encaissent et meurent. Les tueurs les prennent pour cible quand ils sont plus près que le joueur.
- **Artillerie** : toutes les 7 à 12 secondes, un obus siffle, un cercle rouge marque le point de chute pendant 1,6 s, puis tout saute — il blesse les deux camps et creuse le terrain.
- **Terrain de bataille** : sol de terre labourée et de flaques (le basalte ne reste qu'au fond des cratères), deux rangées de pieux plantés en arc, douze bannières autour de l'arène.
- **Vagues plus fournies** : 6, 9 puis 12 tueurs à abattre, jusqu'à 10 vivants en même temps.

## Nouveautés 3.7 — tambours et épaves

- **Tambours de guerre** : un battement sourd monte dès qu'un assaut, un raid ou une bataille commence, et s'arrête avec lui. Synthétisé dans le navigateur (aucun fichier à charger), coupé comme le reste du son.
- **Épaves de guerre** : palissades brisées, bouclier tombé, roue cassée et planches noircies, semées dans tout le paysage (plus denses sur la terre brûlée). Rien n'est aligné sur la grille : chaque pièce penche.
- **Correctif du bruit** : `hash2` ne renvoie jamais plus de 0,5 (vieux défaut du générateur). Les seuils du champ de bataille s'appuyaient sur une plage de 0 à 1 — le sol était tout en basalte, les parapets sans trou et les tranchées couvertes aux deux tiers. Seuils corrigés ; le reste du décor n'est pas touché.

## Nouveautés 3.6 — ambiance de guerre

Le monde ne ressemble plus à un paisible jeu de minage : c'est un monde en guerre (sans aucune représentation de sang, la classification du jeu ne change pas).

- **Camp fortifié** : parapet de sacs de sable tout autour du comptoir, deux postes de guet en bois avec torches, passages laissés ouverts (les tueurs entrent quand même pendant un assaut).
- **Ciel de guerre** : pendant un assaut, un raid ou une bataille, le ciel et la brume virent au rouge sombre et la lumière baisse, en fondu sur deux secondes. Les nuits ordinaires passent du bleu nuit à une teinte de braise.
- **Colonnes de fumée** : le champ de bataille et les camps détruits fument en permanence, visibles de très loin — le repère qui dit où se battre.
- **Bannières de guerre** : mât, toile rouge déchirée, pique plantée et casque abandonné, posés autour du camp et à l'approche de chaque lieu remarquable (cinq autour du champ de bataille).

## Nouveautés 3.5 — armes, tueurs, champ de bataille, cachettes et bombes

- **Nouvelles armes** : épée en or, épée en diamant, **masse de guerre** (le coup touche aussi les créatures autour de la cible) et **arbalète** (plus loin, plus fort que l'arc). Achetables au comptoir, fabricables à l'établi.
- **Bombes et dynamite** : lancées en arc, elles rebondissent, puis explosent. Elles blessent les créatures, creusent les blocs autour (la dynamite ouvre la roche et les minerais tendres) et font aussi mal au joueur resté trop près — moitié moins pour sa propre bombe. Le stock se range avec les armes (touche R / bouton arme), s'achète par paquets et se fabrique au four.
- **Tueurs** : *Tueur*, *Brute*, *Kamikaze* et *Tireur* traquent le joueur de bien plus loin que les autres créatures (jusqu'à 50 blocs). Le Kamikaze clignote puis explose au contact, le Tireur garde ses distances et tire des carreaux arrêtés par les murs et les sacs de sable. Ils rôdent la nuit en surface une fois l'aventure avancée.
- **Champ de bataille** : un lieu unique par monde, à plus de 85 blocs du camp — terre brûlée, cratères, tranchées couvertes, barricades de sacs de sable, trois bunkers, caisses d'armes et monument central. Y entrer déclenche **3 vagues de tueurs**, la dernière menée par le **Chef de guerre** (boss). Victoire : butin de guerre (pièces, bombes, flèches) doublable par pub récompensée (`battle_win`). Rejouable toutes les 4 minutes.
- **Cachettes** : sous un toit avec des murs autour (bunker, tranchée couverte, ou tout abri construit par le joueur), les tueurs perdent la trace du joueur et fouillent sa dernière position connue. Le témoin « Caché » apparaît dans le HUD ; après 3 secondes, l'**embuscade** est armée et le coup suivant fait le double de dégâts.
- **Nouveau bloc** : sac de sable (barricades), fabricable et vendu au comptoir.
- **De l'action tout de suite** : deux bombes au départ, **raid de tueurs** (nouvel événement) dès les premières minutes de jeu hors du camp, premier événement à 90 s au lieu de 4 min, tueurs la nuit dès le début de l'aventure et dans les galeries, bombes trouvables dans les coffres.
- **Assaut du camp** : quand le joueur est au camp, les tueurs viennent l'y chercher (seul événement possible près du comptoir). Pendant l'assaut, le refuge ne les repousse plus ; le reste du temps, aucune créature n'entre dans le camp, comme avant. Butin : pièces et une bombe.
- **Champ de bataille à portée** : entre 55 et 130 blocs du camp, et la flèche de guidage le montre quand il n'y a pas d'objectif de quête en cours.
- **Décor préservé** : l'arène est aplanie puis raccordée en pente au relief, les arbres qui la traversaient sont retirés, et rien ne pousse sur la terre brûlée — le décor du reste du monde est inchangé.

## Nouveautés 3.4 — démarrage plus rapide et tutoriel simplifié

D'après les stats du 8 au 9 décembre : 61,6 % de rebond, 41 joueurs ont fini l'étape 1 du tutoriel contre 2 pour l'étape 2, et 2,15 % de rétention au jour 1.

- **Démarrage** : l'étape 1 n'ouvre plus de fenêtre. Un bandeau « Mine 20 blocs » s'affiche et le joueur mine tout de suite (sur mobile, sans aucun clic).
- **Étape 2** : la fenêtre a un bouton « Construire l'abri (40 pièces) » qui bâtit la Maison du camp directement, sans passer par le Camp. Un bandeau explique ensuite comment poser le coffre.
- **Moins de clics sur PC** : le bouton « Continuer » d'une fenêtre (ou la touche Entrée) reprend aussi la souris, sans second clic.
- **Raison de revenir** : vers 3 minutes de jeu, un bandeau « Reviens demain ! » annonce le bonus du lendemain, le coffre gratuit et le tour de roue offert (événement `come_back_hint`).

## Correctif 3.3.3 — le jeu repart tout seul après une pub

- Sur PC, la souris est recapturée automatiquement à la fin d'une pub (plein écran ou récompensée) : plus besoin de cliquer pour reprendre.
- Si un navigateur refuse la reprise automatique, n'importe quelle touche (sauf Échap) relance le jeu depuis l'écran « Clique pour jouer », dont le texte le précise.

## Correctif 3.3.2 — sauvegarde transmise tout de suite, pubs plein écran sans délai maison
- Au lancement (2,5 s), à chaque pause, onglet caché ou page quittée : sauvegarde transmise immédiatement à la plateforme (`bridge.storage.flush()`), avec une clé `lorenmine_session` qui garantit une écriture.
- Pubs plein écran : plus de délai de 2 min 30 entre deux pubs ni d'attente de 2 min au début (règle 7 du SDK Playgama : la Bridge décide de la fréquence). Le jeu choisit seulement les moments, jamais pendant le tutoriel.

## Correctif 3.3.1 — sauvegarde Playgama
- L'outil de test Playgama signalait « The game did not save progress » : chaque modification repoussait l'écriture de 3 s, donc en jouant sans arrêt rien n'était envoyé. Désormais l'écriture part au plus tard 3 s après la première modification.
- Première sauvegarde envoyée 2,5 s après le lancement, et sauvegarde à chaque pause.

## Nouveautés 3.3 — maison et faim
- Nouveaux blocs : fenêtre, porte (2 blocs de haut, clic droit pour ouvrir/fermer, s'oriente selon le regard ; fermée, les monstres ne passent pas), escalier (4 sens), lit (clic droit : point de réapparition ; la nuit, passe au matin et soigne, sauf monstre à moins de 10 blocs).
- Établi : porte (6 planches), 4 escaliers (6 planches), 2 fenêtres (1 verre + 1 planche), lit (3 planches + 3 laines). Boutique : pain, porte, escaliers, fenêtres, lit. Monde plat : les 4 nouveaux blocs dans le kit.
- Barre de faim (Survie) : -1 point toutes les 45 s (barre pleine ≈ 15 min). Sous 6 : plus de régénération. À 0 : -1 PV toutes les 10 s, jamais en dessous de 1 PV.
- Nourriture (touche G / bouton repas) : baies (+2, 15 % de chance en cassant des feuilles), pomme (+4), pain (+6, boutique), viande cuite (+8), ragoût (+10, four : viande crue + pomme + 2 baies).

## Nouveautés 3.2 — plus de pubs (au choix du joueur) et pauses
- Roue de la chance (bouton roue en haut à droite) : 1 tour gratuit par jour, puis 3 tours avec pub (`wheel_spin`). Gains : pièces, charbon, fer, or, coffre rare, jackpot (selon la progression).
- Coffre doré au camp toutes les 5 min de jeu, près du comptoir : s'ouvre avec une pub (`golden_chest`).
- Torche protectrice la nuit quand des monstres approchent : pub = monstres tenus à distance 1 min (`night_ward`), puis 3 min d'attente.
- Pubs plein écran : au plus une toutes les 2 min 30 (au lieu de 3 min), et aussi après une victoire contre un boss et à la fermeture de la fenêtre « Mission accomplie ».

## Nouveautés 3.1 — suivi des étapes clés (télémétrie Playgama)
Nouveau fichier `js/telemetry.js`, d'après le guide télémétrie Playgama. Événements aux noms stables, avec le parcours dans `track` :
- `progression_started` / `progression_completed` (avec `step_s`, la durée de l'étape) / `progression_failed` (mort pendant l'étape) / `progression_abandoned` (page quittée pendant l'étape, avec `play_s`).
- `track` : `tutorial` (tuto_1..3), `quest` (q_*), `mission` (pl1..cr3, avec `world`), `boss` (stone_golem, spider_queen, magma_king), `flat` (build).
- `mode_started` (survival ou flat) et `milestone` `tutorial_completed`.
- Les événements existants (tutorial_step, mission_done, etc.) sont gardés ; session, temps de jeu et pubs restent mesurés par le Bridge.

## Correctif 3.0.1 — les créatures ne restent plus collées
- Après 3 coups d'affilée, une créature recule 3 s (on peut fuir ou riposter), puis revient.
- Le temps de poursuite n'est plus remis à zéro à chaque coup : au bout de 40 s, elle abandonne toujours et s'éloigne.
- Les créatures ne s'empilent plus au même endroit. Elles ne bloquent jamais le joueur (on les traverse).

## Nouveautés 3.0 — Monde plat (remplace le Créatif)
- Terrain entièrement plat (comme le « Superflat » de Minecraft) : socle, 3 couches de terre, herbe. Pas d'arbres, de grottes ni de structures.
- On vole et on ne subit pas de dégâts, mais les blocs sont limités : kit de départ (planches, pierre, terre, verre, torches…), et casser un bloc le rend.
- Pubs récompensées (jamais imposées), dans le sac (E) :
  - « Pub +64 » sur chaque bloc (emplacement `build_pack`) ;
  - « Pub : kit complet » = +32 de chaque bloc de base (`build_kit`).
- Toutes les 2 minutes, une caisse de construction : 16 de 3 blocs et un nouveau bloc débloqué ; la pub double tout (`creative_unlock`).
- Nouvelle sauvegarde (`lorenmine_flat`) ; l'ancien monde Créatif reste intact dans le stockage (`lorenmine_creative`).

## Nouveautés 2.9 — tutoriel des missions et aide par pub
- Présentation des missions dans le cadre néon du tutoriel, une seule fois, quand l'écran est libre (après le tutoriel de départ, ou pour les anciens joueurs).
- À chaque mission accomplie (après avoir réclamé la récompense) : fenêtre « Mission accomplie » qui explique la mission suivante (objectif, astuce, récompense), ou indique les mondes restants.
- Aide par pub récompensée (jamais imposée) :
  - objet caché introuvable après 2 min 30 de recherche : pub « relic_hint » → emplacement exact (losange violet sur la mini-carte, faisceau visible de loin, direction et distance) ;
  - construction, minage ou combat pas terminés après 4 min : pub « mission_finish » → mission terminée et récompense.
  - Les mêmes boutons sont dans l'onglet Missions du camp.

## Nouveautés 2.8 — missions par monde et objets cachés
- 7 mondes (Plaines, Forêt, Désert, Montagnes, Profondeurs, Volcan, Cristal), chacun avec 3 missions à la suite : construction, combat, minage, exploration, chasse au trésor. Chaque mission donne des pièces, parfois un coffre.
- 4 objets cachés, enfouis sous un cairn de pierres avec une torche : Amulette de chance (+10 % de minerais rares en double), Sac du géant (+480 places), Cœur de golem (+10 PV max), Pioche céleste (la plus rapide).
- La zone de recherche s'affiche en cercle « ? » sur la mini-carte ; à moins de 24 blocs, un faisceau violet indique le cairn.
- Nouvel onglet « Missions » dans le camp. Tout est enregistré dans la sauvegarde ; les anciennes parties restent compatibles.

## Nouveautés 2.5

- **6 étoiles dorées** cachées autour du camp (de 25 à 100 blocs, visibles sur la mini-carte et grâce à leur faisceau).
- **Chien fidèle** à la 6e étoile : il suit le joueur partout et mord les créatures proches. Blessé, il se soigne au calme ; à terre, il revient seul au bout de 5 minutes, ou tout de suite avec une pub récompensée (`dog_revive`).

## Nouveautés 2.4

- **Premières secondes** : message « Construis un camp pour survivre », coffre de bienvenue gratuit devant le joueur (faisceau doré), bouton du camp qui clignote, aide raccourcie (7 s).
- **Loup sauvage** dès la première minute de chaque session (affaibli, prime de 15 pièces).
- **Paliers de session** : coffre spécial à 6 min et gros coffre à 10 min (Réclamer ou pub ×2) — vise la durée de jeu demandée par Playgama.
- **Production du camp pendant l'absence** (8 h max) et annonce du bonus de demain dans le menu pause.
- Les coffres ont enfin une vraie texture de coffre.

## Nouveautés 2.3

- **Dangers de jour** (à partir de la quête 4) : loups sauvages, scorpions (poison), chauves-souris, golems corrompus, araignées géantes, rampants des profondeurs — selon le biome, la profondeur et la progression (`LM.SPAWN`).
- **Galeries risquées** : chutes de pierres, sol fragile, puits cachés, poches de gaz toxique (roche verte), lave brûlante.
- **Événements aléatoires**, même en plein jour : éboulement, tempête (foudre), attaque de monstres, tremblement de terre, invasion (coffre spécial à la clé).
- **Mort** : animation, cause, statistiques et durée de survie ; « Continuer l'aventure ? » — se relever sur place (gratuit toutes les 10 min, sinon pub récompensée) ou réapparaître au camp en perdant 15 % des pièces (max 400). Le sac et la progression sont conservés.
- **Récompense de survie** toutes les 2 minutes de vie (pièces, minerais, cristaux) : Réclamer (V) ou pub ×2 (X). Même carte pour les quêtes, les coffres spéciaux et les événements.

## Structure

| Fichier | Rôle |
| --- | --- |
| `index.html` | Page du jeu, interface (aucun texte en dur : attributs `data-i18n`) |
| `style.css` | Interface responsive (paysage et portrait, 800×450 → 1920×1080) |
| `playgama-bridge-config.json` | Configuration du Bridge (emplacements de pubs, classements) |
| `audio/` | Effets sonores et musiques en mp3 |
| `lib/three.min.js` | Three.js r128, copié localement (licence MIT) |
| `lang/en.js`, `lang/fr.js` | Tous les textes |
| `js/platform.js` | Playgama Bridge : appareil, langue, pause/son, pubs, classements, achats, stockage |
| `js/config.js` | Blocs, minerais, pioches, armes, monstres, boss, recettes, 18 quêtes |
| `js/game.js` | Boucle de jeu, minage, combos, combat, boss, quêtes, flèche de guidage, jour/nuit |
| `js/progress.js` | Défis du jour, succès, événements hebdomadaires |
| `js/camp.js` | 2.2 — Camp de base (5 bâtiments × 10 niveaux, bâtiments 3D) et Mineraidex (collection, récompenses) |
| `js/tutorial.js` | 2.6 — Tutoriel de démarrage en 3 étapes |
| `js/dog.js` | 2.5 — Les 6 étoiles et le chien fidèle |
| `js/onboard.js` | 2.4 — Accueil, coffre de bienvenue, loup d'introduction, paliers de session, production hors-ligne |
| `js/bombs.js` | 3.5 — Bombes lancées : vol, mèche, explosion (dégâts et destruction des blocs) |
| `js/battle.js` | 3.5 — Champ de bataille (vagues de tueurs, Chef de guerre, butin) et cachettes |
| `js/danger.js` | 2.3 — Niveau de danger, dangers des galeries, événements, récompenses de survie, cartes de récompense |
| `js/decor.js` | 2.2 — Monde vivant : décor instancié, eau animée, repères visibles de loin, particules d'ambiance |
| `js/ui.js`, `js/world.js`, `js/entities.js`, `js/player.js`, `js/input.js`, `js/save.js`, `js/audio.js`, `js/textures.js`, `js/i18n.js` | Interface, monde, créatures, joueur, commandes, sauvegarde, son, textures, langues |

## Archive pour Playgama

Zipper `index.html`, `style.css`, `favicon.png`, `playgama-bridge-config.json` et les dossiers `js`, `lang`, `lib`, `audio` (index.html à la racine). Aucune étape de compilation.
