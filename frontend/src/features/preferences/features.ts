/**
 * Feature switches exposed in the Configuration dialog. The full set is
 * enabled by default so CodeMap keeps every capability; the minimal preset
 * hides everything that is not needed for a calm reading session.
 */
export const FEATURE_DEFINITIONS = [
  {
    id: "git",
    label: "Git Intelligence",
    hint: "Statut, commits et diff du dépôt.",
  },
  {
    id: "codeIntel",
    label: "Intelligence du code",
    hint: "Symboles, imports et graphe de dépendances.",
    experimental: true,
  },
  {
    id: "relations",
    label: "Relations",
    hint: "Inclusions, imports, implémentations et dépendances entre fichiers.",
    experimental: true,
  },
  {
    id: "aiExplain",
    label: "AI Explain",
    hint: "Explication locale d'un fichier par Qwen3.5 via llama.cpp.",
    experimental: true,
  },
  {
    id: "multiWindow",
    label: "Lecture multi-fenêtres",
    hint: "Dock, réduction, restauration et comparaison.",
  },
  {
    id: "favorites",
    label: "Favoris",
    hint: "Fichiers épinglés dans le panneau et la palette.",
  },
  {
    id: "recent",
    label: "Fichiers récents",
    hint: "Historique récent dans la palette ⌘K.",
  },
  {
    id: "notes",
    label: "Notes locales",
    hint: "Note libre attachée à un fichier ou un dossier.",
  },
  {
    id: "navigation",
    label: "Fil d'Ariane et historique",
    hint: "Retour, avance et remontée dans l'arborescence.",
  },
  {
    id: "search",
    label: "Recherche globale",
    hint: "Barre de recherche de la carte.",
  },
  {
    id: "legend",
    label: "Légende et modes de couleur",
    hint: "Langage, taille, âge et Git.",
  },
  {
    id: "minimap",
    label: "Mini-carte",
    hint: "Vue d'ensemble et navigation rapide.",
  },
  {
    id: "zoomHud",
    label: "HUD de zoom",
    hint: "Zoom, vitesses et accès aux réglages.",
  },
  {
    id: "diagnostics",
    label: "Diagnostics de performance",
    hint: "FPS, layout et compteurs de chunks.",
  },
  {
    id: "metadata",
    label: "Métadonnées JSON",
    hint: "Détail brut du nœud sélectionné.",
  },
  {
    id: "mapBadge",
    label: "Badge d'état de la carte",
    hint: "Fichiers visibles et révision du projet.",
  },
] as const;

export type FeatureId = (typeof FEATURE_DEFINITIONS)[number]["id"];
export type FeatureFlags = Readonly<Record<FeatureId, boolean>>;

function uniform(value: boolean): FeatureFlags {
  const result = {} as Record<FeatureId, boolean>;
  for (const definition of FEATURE_DEFINITIONS) result[definition.id] = value;
  return result;
}

/** Everything enabled: the historical CodeMap interface. */
export const DEFAULT_FEATURES: FeatureFlags = uniform(true);

/**
 * Calm preset: the map, search, navigation, recent files and one reading
 * window. Git, intelligence, dock, legend, HUD, minimap, notes and metadata
 * are hidden.
 */
export const MINIMAL_FEATURES: FeatureFlags = {
  ...DEFAULT_FEATURES,
  git: false,
  codeIntel: false,
  relations: false,
  aiExplain: false,
  multiWindow: false,
  favorites: false,
  notes: false,
  legend: false,
  minimap: false,
  zoomHud: false,
  diagnostics: false,
  metadata: false,
  mapBadge: false,
};

export type FeaturePreset = "full" | "minimal";

export const FEATURE_PRESETS: readonly {
  readonly id: FeaturePreset;
  readonly label: string;
  readonly hint: string;
}[] = [
  { id: "full", label: "Tout activer", hint: "Interface complète" },
  { id: "minimal", label: "Mode épuré", hint: "Carte, recherche et lecture" },
];

export function featurePresetFlags(preset: FeaturePreset): FeatureFlags {
  return preset === "minimal" ? MINIMAL_FEATURES : DEFAULT_FEATURES;
}

/**
 * Accepts a partial object from the backend. Unknown keys are ignored and
 * missing or malformed values fall back to the full interface.
 */
export function sanitizeFeatureFlags(value: unknown): FeatureFlags {
  if (!value || typeof value !== "object") return DEFAULT_FEATURES;
  const candidate = value as Record<string, unknown>;
  const result = {} as Record<FeatureId, boolean>;
  for (const definition of FEATURE_DEFINITIONS) {
    const stored = candidate[definition.id];
    result[definition.id] = typeof stored === "boolean" ? stored : true;
  }
  return result;
}

export function enabledFeatureCount(flags: FeatureFlags): number {
  return FEATURE_DEFINITIONS.reduce(
    (total, definition) => total + (flags[definition.id] ? 1 : 0),
    0,
  );
}

export function isMinimalPreset(flags: FeatureFlags): boolean {
  return FEATURE_DEFINITIONS.every(
    (definition) => flags[definition.id] === MINIMAL_FEATURES[definition.id],
  );
}

export function isFullPreset(flags: FeatureFlags): boolean {
  return FEATURE_DEFINITIONS.every(
    (definition) => flags[definition.id] === DEFAULT_FEATURES[definition.id],
  );
}
