# AI Explain — explication locale du code

**Statut : expérimental.** Fonctionnalité locale, désactivable dans la
configuration. Elle ne modifie jamais le projet et n'exécute jamais son code.

## Objectif

Depuis un fichier sélectionné, CodeMap peut produire une explication structurée
en français : résumé, fonctionnement, responsabilités, dépendances,
architecture et points importants. Le modèle est un petit modèle local, choisi
pour rester utilisable sur un ordinateur de développement sans GPU dédié.

## Modèle

- Dépôt : `unsloth/Qwen3.5-2B-GGUF`
- Fichier : `Qwen3.5-2B-Q5_K_M.gguf`
- Taille : **1 435 238 656 octets** (environ 1,34 Gio)
- SHA-256 : `1885b3a9195f8cc09da9a7a7a75afdc1e8d5cbf9fc4a499c3961dddea37098ac`
- Licence : Apache-2.0 (voir la carte du modèle)

Le modèle est téléchargé à la demande depuis Hugging Face, une seule fois. Le
téléchargement est repris si un fichier `.part` existe déjà, puis vérifié par
taille et SHA-256 avant installation. Il est stocké hors du dépôt, dans le
dossier de données de CodeMap :

~~~text
<dossier de données>/models/Qwen3.5-2B-Q5_K_M.gguf
<dossier de données>/models/Qwen3.5-2B-Q5_K_M.gguf.sha256
~~~

Une fois présent, le modèle fonctionne sans Internet.

## Moteur d'inférence

CodeMap ne lie pas llama.cpp en CGO et ne l'embarque pas. Il pilote un binaire
local **`llama-server`** (llama.cpp) en processus enfant :

1. recherche du binaire dans le chemin configuré dans le panneau IA ;
2. puis dans `--ai-runtime` ;
3. puis dans le `PATH` (`llama-server`) ;
4. puis dans `<données>/runtime/llama-server`.

Le serveur est démarré à la demande avec un port loopback libre, le modèle, la
taille de contexte et éventuellement le nombre de threads. CodeMap attend
`/health`, puis interroge l'API OpenAI locale
`/v1/chat/completions` en streaming. Le modèle est déchargé automatiquement
après une période d'inactivité (300 s par défaut, réglable, 0 = jamais), ou
manuellement depuis le panneau.

Installation typique de llama.cpp :

~~~bash
# macOS (Homebrew)
brew install llama.cpp
llama-server --version

# Windows / Linux : compiler ou récupérer llama.cpp, puis ajouter
# llama-server au PATH, ou renseigner son chemin dans le panneau AI Explain.
~~~

Options de démarrage utiles :

~~~bash
codemap --ai-runtime=/chemin/vers/llama-server
codemap --ai-model=/chemin/vers/modele.gguf
codemap --ai-idle=10m
# Serveur déjà lancé, pour utilisateurs avancés et tests :
codemap --ai-endpoint=http://127.0.0.1:8081
~~~

`--ai-endpoint` est refusé s'il ne s'agit pas d'une URL HTTP loopback.

## Flux d'une explication

1. CodeMap lit le fichier via le lecteur sécurisé existant (24 Kio maximum),
   sans écriture ni exécution.
2. Il rassemble les faits statiques déjà indexés : langage, taille, symboles,
   imports, dépendances et projet.
3. Il cherche dans le cache local une réponse pour le même contenu, le même
   modèle et la même version de prompt.
4. En cas de miss, il démarre le moteur si nécessaire, envoie le prompt et
   relaie les tokens en SSE jusqu'à l'interface.
5. Le résultat final est mis en cache. Toute modification du fichier change la
   clé de contenu et invalide donc automatiquement l'ancienne réponse.

Le prompt système interdit d'inventer des fichiers, symboles ou comportements,
demande de signaler les limites du contexte, et impose une structure en
sections. Le raisonnement interne de Qwen est désactivé
(`enable_thinking: false`) pour éviter qu'il consomme le budget de tokens et
coupe la réponse visible. Si la limite est atteinte malgré tout, une note
l'indique explicitement dans le résultat. Les faits statiques sont affichés séparément dans l'interface sous
« Faits détectés par CodeMap » ; le texte du modèle est présenté comme une
interprétation.

## API

| Méthode | Route | Rôle |
| --- | --- | --- |
| GET | `/api/v1/ai/status` | Modèle, moteur, réglages, cache |
| GET/PUT | `/api/v1/ai/settings` | Paramètres d'inférence |
| POST | `/api/v1/ai/model/download` | Téléchargement du modèle |
| POST | `/api/v1/ai/model/cancel` | Annulation |
| POST | `/api/v1/ai/model/delete` | Suppression locale |
| POST | `/api/v1/ai/engine/start` | Chargement du moteur |
| POST | `/api/v1/ai/engine/stop` | Déchargement |
| POST | `/api/v1/ai/cache/clear` | Vidage du cache du projet |
| POST | `/api/v1/ai/explain` | Flux SSE : meta, token, done, error |

Le cache est stocké dans la base de préférences locale, table
`ai_explanations`. La clé inclut projet, fichier, hash du contenu, taille,
date, modèle et version de prompt.

## Réglages

- température (0 à 2, défaut 0,2) ;
- top-p (0,05 à 1, défaut 0,9) ;
- tokens maximum (128 à 2 048, défaut 1 400) ;
- taille de contexte (2 048 à 32 768, défaut 8 192) ;
- threads (0 = automatique) ;
- déchargement automatique après inactivité ;
- chemin de `llama-server`.

Modifier le contexte, les threads ou le chemin du moteur arrête le serveur
courant ; il sera relancé à la prochaine analyse.

## Sécurité et vie privée

- Aucun code n'est envoyé à un service externe.
- Aucune télémétrie.
- Le téléchargement du modèle utilise une URL HTTPS fixe et vérifie le
  SHA-256 attendu.
- Les fichiers sont lus via la couche sécurisée du projet, en lecture seule.
- Le serveur d'inférence est un processus local sur `127.0.0.1` uniquement.
- Aucune exécution du code analysé.
- Le cache peut contenir le texte des explications (pas le code complet) et
  reste local, reconstructible et supprimable.

## Limites assumées

- Le modèle peut se tromper ou rester superficiel ; l'interface distingue les
  faits statiques de l'interprétation.
- Le contexte envoyé est plafonné à 24 Kio de fichier ; les gros fichiers sont
  tronqués et signalés.
- Aucun graphe d'appels de fonctions n'est encore fourni.
- La précision dépend de l'indexation CodeMap (symboles/imports) et du bon
  fonctionnement de `llama-server`.
- Le binaire llama.cpp n'est pas fourni par CodeMap ; il doit être installé ou
  configuré manuellement.
- Une seule analyse est générée à la fois par instance.
- Les temps de réponse dépendent du CPU et de la taille du modèle.

## Validation

- tests backend : prompt, faits, cache, invalidation, réglages, streaming avec
  un faux serveur OpenAI local ;
- tests frontend : parseur SSE, rendu Markdown ;
- test E2E : sélection d'un fichier, panneau, faits, cache, relance ;
- audit axe du panneau AI Explain ;
- serveur llama-server factice pour les tests E2E, sans modèle de 1,34 Gio.
