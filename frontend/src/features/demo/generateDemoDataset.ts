import type {
  CodeMapDataset,
  CodeMapNode,
  DatasetStats,
  FileKind,
  FileNode,
  FolderNode,
  FolderStats,
} from "../../types";

export interface DemoOptions {
  readonly files?: number;
  readonly seed?: number;
  readonly projectName?: string;
}

export const DEFAULT_DEMO_FILES = 10_000;
export const DEFAULT_DEMO_SEED = 20_260_117;
export const DEMO_PROJECT_NAME = "atlas-platform";

type Flavor =
  | "web"
  | "js"
  | "go"
  | "python"
  | "php"
  | "csharp"
  | "infra"
  | "docs"
  | "powershell"
  | "tests"
  | "tools"
  | "generic";

interface ModuleSpec {
  readonly name: string;
  readonly flavor: Flavor;
}

interface GroupSpec {
  readonly name: string;
  readonly flavor: Flavor;
  readonly modules: readonly ModuleSpec[];
}

const GROUPS: readonly GroupSpec[] = [
  {
    name: "apps",
    flavor: "generic",
    modules: [
      { name: "web", flavor: "web" },
      { name: "desktop", flavor: "web" },
      { name: "admin", flavor: "web" },
      { name: "docs-site", flavor: "web" },
    ],
  },
  {
    name: "packages",
    flavor: "generic",
    modules: [
      { name: "ui", flavor: "web" },
      { name: "core", flavor: "web" },
      { name: "graph", flavor: "web" },
      { name: "config", flavor: "web" },
      { name: "sdk", flavor: "js" },
    ],
  },
  {
    name: "services",
    flavor: "generic",
    modules: [
      { name: "api", flavor: "go" },
      { name: "ingest", flavor: "go" },
      { name: "scheduler", flavor: "go" },
      { name: "billing-php", flavor: "php" },
      { name: "windows-agent", flavor: "csharp" },
      { name: "ml-pipeline", flavor: "python" },
    ],
  },
  {
    name: "infra",
    flavor: "infra",
    modules: [
      { name: "terraform", flavor: "infra" },
      { name: "kubernetes", flavor: "infra" },
      { name: "ansible", flavor: "infra" },
      { name: "observability", flavor: "infra" },
    ],
  },
  {
    name: "docs",
    flavor: "docs",
    modules: [
      { name: "architecture", flavor: "docs" },
      { name: "guides", flavor: "docs" },
      { name: "reference", flavor: "docs" },
      { name: "rfcs", flavor: "docs" },
      { name: "operations", flavor: "docs" },
    ],
  },
  {
    name: "scripts",
    flavor: "powershell",
    modules: [
      { name: "build", flavor: "powershell" },
      { name: "release", flavor: "powershell" },
      { name: "maintenance", flavor: "powershell" },
      { name: "diagnostics", flavor: "powershell" },
    ],
  },
  {
    name: "tests",
    flavor: "tests",
    modules: [
      { name: "e2e", flavor: "tests" },
      { name: "integration", flavor: "go" },
      { name: "performance", flavor: "tests" },
      { name: "fixtures", flavor: "generic" },
    ],
  },
  {
    name: "tools",
    flavor: "tools",
    modules: [
      { name: "generators", flavor: "tools" },
      { name: "linters", flavor: "js" },
      { name: "codemods", flavor: "js" },
      { name: "migration-cli", flavor: "go" },
    ],
  },
];

const FOLDER_NAMES: Readonly<Record<Flavor, readonly string[]>> = {
  web: ["components", "features", "hooks", "lib", "styles", "utils", "views", "state", "api", "types", "pages", "shared", "widgets", "tests"],
  js: ["components", "utils", "lib", "modules", "config", "scripts", "tests", "types"],
  go: ["cmd", "internal", "pkg", "migrations", "config", "handlers", "store", "models", "workers", "middleware", "telemetry", "jobs"],
  python: ["pipeline", "models", "features", "notebooks", "tests", "config", "scripts", "data", "inference"],
  php: ["src", "app", "Http", "Models", "Services", "migrations", "tests", "config", "Support"],
  csharp: ["src", "Services", "Models", "Native", "Interop", "tests", "Configuration", "Commands"],
  infra: ["modules", "environments", "stacks", "base", "overlays", "roles", "playbooks", "charts", "policies", "groups"],
  docs: ["adr", "guides", "reference", "rfcs", "runbooks", "diagrams", "archive", "notes"],
  powershell: ["modules", "scripts", "tests", "templates", "lib", "cmdlets"],
  tests: ["specs", "fixtures", "helpers", "scenarios", "reports", "smoke"],
  tools: ["templates", "src", "test", "docs", "commands", "rules"],
  generic: ["src", "lib", "config", "docs", "scripts", "modules", "tests", "assets", "shared", "data"],
};

interface ExtensionChoice {
  readonly ext: string;
  readonly weight: number;
}

const EXTENSIONS: Readonly<Record<Flavor, readonly ExtensionChoice[]>> = {
  web: [
    { ext: "ts", weight: 5 },
    { ext: "tsx", weight: 4 },
    { ext: "css", weight: 1.2 },
    { ext: "json", weight: 1 },
    { ext: "md", weight: 1 },
    { ext: "js", weight: 0.6 },
    { ext: "yaml", weight: 0.3 },
    { ext: "html", weight: 0.4 },
    { ext: "sql", weight: 0.15 },
    { ext: "ps1", weight: 0.1 },
  ],
  js: [
    { ext: "js", weight: 5 },
    { ext: "jsx", weight: 2 },
    { ext: "json", weight: 1.5 },
    { ext: "md", weight: 1 },
    { ext: "ts", weight: 1 },
    { ext: "css", weight: 0.5 },
  ],
  go: [
    { ext: "go", weight: 9 },
    { ext: "sql", weight: 1.6 },
    { ext: "yaml", weight: 1.1 },
    { ext: "json", weight: 1 },
    { ext: "md", weight: 0.9 },
    { ext: "sh", weight: 0.4 },
    { ext: "tf", weight: 0.2 },
    { ext: "ps1", weight: 0.15 },
  ],
  python: [
    { ext: "py", weight: 8 },
    { ext: "yaml", weight: 1.6 },
    { ext: "json", weight: 1.1 },
    { ext: "md", weight: 1 },
    { ext: "sql", weight: 0.6 },
    { ext: "sh", weight: 0.4 },
    { ext: "tf", weight: 0.2 },
  ],
  php: [
    { ext: "php", weight: 8 },
    { ext: "sql", weight: 1.5 },
    { ext: "json", weight: 1 },
    { ext: "md", weight: 1 },
    { ext: "yaml", weight: 0.5 },
    { ext: "js", weight: 0.3 },
    { ext: "ps1", weight: 0.1 },
  ],
  csharp: [
    { ext: "cs", weight: 8 },
    { ext: "json", weight: 1.6 },
    { ext: "md", weight: 1 },
    { ext: "ps1", weight: 0.6 },
    { ext: "yaml", weight: 0.5 },
    { ext: "sql", weight: 0.3 },
  ],
  infra: [
    { ext: "yaml", weight: 4 },
    { ext: "tf", weight: 3 },
    { ext: "json", weight: 1 },
    { ext: "md", weight: 1 },
    { ext: "sh", weight: 0.8 },
    { ext: "ps1", weight: 0.3 },
    { ext: "sql", weight: 0.2 },
  ],
  docs: [
    { ext: "md", weight: 9 },
    { ext: "json", weight: 0.6 },
    { ext: "yaml", weight: 0.5 },
    { ext: "html", weight: 0.2 },
  ],
  powershell: [
    { ext: "ps1", weight: 8 },
    { ext: "psm1", weight: 1.2 },
    { ext: "json", weight: 1 },
    { ext: "md", weight: 0.6 },
    { ext: "yaml", weight: 0.5 },
    { ext: "sql", weight: 0.2 },
  ],
  tests: [
    { ext: "ts", weight: 4 },
    { ext: "tsx", weight: 1.2 },
    { ext: "js", weight: 1 },
    { ext: "json", weight: 1 },
    { ext: "md", weight: 0.6 },
    { ext: "yaml", weight: 0.5 },
    { ext: "sql", weight: 0.3 },
    { ext: "go", weight: 0.5 },
  ],
  tools: [
    { ext: "ts", weight: 4 },
    { ext: "js", weight: 2 },
    { ext: "ps1", weight: 1.2 },
    { ext: "json", weight: 1 },
    { ext: "md", weight: 1 },
    { ext: "yaml", weight: 0.5 },
    { ext: "go", weight: 0.6 },
  ],
  generic: [
    { ext: "ts", weight: 3 },
    { ext: "js", weight: 1.5 },
    { ext: "json", weight: 1.5 },
    { ext: "md", weight: 2 },
    { ext: "yaml", weight: 1 },
    { ext: "sql", weight: 0.5 },
    { ext: "go", weight: 0.5 },
    { ext: "php", weight: 0.3 },
    { ext: "cs", weight: 0.3 },
    { ext: "ps1", weight: 0.5 },
    { ext: "py", weight: 0.5 },
    { ext: "css", weight: 0.5 },
    { ext: "tf", weight: 0.25 },
    { ext: "sh", weight: 0.25 },
    { ext: "html", weight: 0.25 },
  ],
};

const KIND_BY_EXTENSION: Readonly<Record<string, FileKind>> = {
  ts: "typescript",
  tsx: "typescript",
  js: "javascript",
  jsx: "javascript",
  mjs: "javascript",
  go: "go",
  py: "python",
  php: "php",
  cs: "csharp",
  json: "json",
  yaml: "yaml",
  yml: "yaml",
  md: "markdown",
  sql: "sql",
  ps1: "powershell",
  psm1: "powershell",
  css: "css",
  html: "html",
  tf: "terraform",
  sh: "shell",
};

const LANGUAGE_BY_KIND: Readonly<Record<FileKind, string>> = {
  typescript: "TypeScript",
  javascript: "JavaScript",
  go: "Go",
  python: "Python",
  php: "PHP",
  csharp: "C#",
  java: "Java",
  rust: "Rust",
  c: "C",
  cpp: "C++",
  json: "JSON",
  yaml: "YAML",
  markdown: "Markdown",
  sql: "SQL",
  powershell: "PowerShell",
  css: "CSS",
  html: "HTML",
  terraform: "Terraform",
  shell: "Shell",
  other: "Autre",
};

const SIZE_RANGES: Readonly<Record<FileKind, readonly [number, number]>> = {
  typescript: [320, 24_000],
  javascript: [180, 18_000],
  go: [800, 32_000],
  python: [500, 26_000],
  php: [600, 22_000],
  csharp: [700, 30_000],
  java: [680, 28_000],
  rust: [640, 24_000],
  c: [500, 18_000],
  cpp: [560, 22_000],
  json: [120, 12_000],
  yaml: [150, 9_000],
  markdown: [250, 14_000],
  sql: [300, 48_000],
  powershell: [400, 14_000],
  css: [150, 12_000],
  html: [400, 10_000],
  terraform: [300, 8_000],
  shell: [100, 4_000],
  other: [50, 8_000],
};

const TSX_NAMES = [
  "CanvasView", "ProjectTree", "CommandPalette", "SidePanel", "Toolbar",
  "Minimap", "Inspector", "SearchField", "StatusBar", "EmptyState",
  "FileBadge", "FolderChip", "ZoomControl", "SplitView", "TreeView",
  "ContextMenu", "PropertyRow", "Breadcrumbs", "Dialog", "Popover",
  "Button", "Tabs", "Toast", "Tooltip", "Sparkline",
];

const TS_NAMES = [
  "useCamera", "useHotkeys", "useMapEngine", "useResizeObserver", "useViewport",
  "camera", "coordinates", "layout", "spatialIndex", "lod", "formatters",
  "types", "constants", "apiClient", "store", "selectors", "events",
  "metrics", "theme", "palette", "config", "helpers", "validation",
  "transforms", "geometry", "debounce", "permissions", "router", "session",
];

const JS_NAMES = [
  "client", "polyfills", "legacyBridge", "analytics", "featureFlags",
  "worker", "sandbox", "compat", "vendor", "runtime", "bootstrap",
];

const GO_NAMES = [
  "handler", "store", "router", "server", "config", "worker", "parser",
  "loader", "cache", "index", "search", "session", "metrics", "middleware",
  "repository", "model", "migration", "client", "queue", "telemetry",
  "health", "auth", "catalog", "ingest",
];

const PY_NAMES = [
  "train", "pipeline", "features", "config", "evaluate", "dataset",
  "preprocess", "model", "inference", "utils", "main", "settings",
  "loaders", "metrics", "split", "normalize",
];

const PHP_NAMES = [
  "InvoiceController", "PaymentService", "CustomerRepository", "Invoice",
  "Payment", "RefundService", "BillingController", "WebhookHandler",
  "Plan", "Subscription", "InvoicePolicy", "GatewayClient",
];

const CS_NAMES = [
  "Program", "AgentService", "FileWatcher", "CommandRunner",
  "AgentConfiguration", "NamedPipeServer", "UpdateClient", "ProcessMonitor",
  "ServiceInstaller", "HealthReporter", "JsonSettings", "NativeMethods",
];

const PS1_NAMES = [
  "Install-Agent", "Build-Release", "Sync-Repository", "Test-Deployment",
  "Export-Report", "Invoke-Backup", "New-Environment", "Get-Diagnostics",
  "Publish-Package", "Reset-LocalData", "Start-Worker", "Stop-Worker",
];

const PSM1_NAMES = ["Agent.Common", "Build.Helpers", "Deploy.Utilities", "Logging"];

const NAMES_BY_EXTENSION: Readonly<Record<string, readonly string[]>> = {
  tsx: TSX_NAMES,
  ts: TS_NAMES,
  js: JS_NAMES,
  jsx: TSX_NAMES,
  go: GO_NAMES,
  py: PY_NAMES,
  php: PHP_NAMES,
  cs: CS_NAMES,
  ps1: PS1_NAMES,
  psm1: PSM1_NAMES,
  json: ["package.json", "tsconfig.json", "appsettings.json", "settings.json", "manifest.json", "schema.json", "seed.json", "preferences.json", "index.json"],
  yaml: ["deploy.yaml", "values.yaml", "config.yaml", "workflow.yaml", "service.yaml", "pipeline.yaml", "compose.yaml", "application.yaml", "schema.yaml"],
  md: ["README.md", "CHANGELOG.md", "CONTRIBUTING.md", "guide.md", "overview.md", "operations.md", "notes.md", "index.md"],
  sql: ["0001_init.sql", "users.sql", "indexes.sql", "schema.sql", "sessions.sql", "catalog.sql", "migrations.sql"],
  css: ["tokens.css", "globals.css", "layout.css", "components.css", "theme.css"],
  html: ["index.html", "template.html", "preview.html"],
  tf: ["main.tf", "variables.tf", "outputs.tf", "providers.tf", "backend.tf"],
  sh: ["build.sh", "run.sh", "deploy.sh", "bootstrap.sh"],
};

function createRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) / 4_294_967_296;
  };
}

function pickWeighted<T>(random: () => number, choices: readonly { value: T; weight: number }[]): T {
  const total = choices.reduce((sum, choice) => sum + choice.weight, 0);
  let cursor = random() * total;
  for (const choice of choices) {
    cursor -= choice.weight;
    if (cursor <= 0) return choice.value;
  }
  const last = choices[choices.length - 1];
  if (!last) throw new Error("Liste pondérée vide.");
  return last.value;
}

function pick<T>(random: () => number, values: readonly T[]): T {
  const value = values[Math.floor(random() * values.length)];
  if (value === undefined) throw new Error("Liste de noms vide.");
  return value;
}

function splitExtension(name: string): { stem: string; extension: string } {
  const index = name.lastIndexOf(".");
  if (index <= 0) return { stem: name, extension: "" };
  return { stem: name.slice(0, index), extension: name.slice(index + 1) };
}

interface DraftFolder {
  readonly id: string;
  readonly name: string;
  readonly path: string;
  readonly parentId: string | null;
  readonly depth: number;
  readonly flavor: Flavor;
  readonly childFolderIds: string[];
  readonly childFileIds: string[];
  readonly childFolderIdSet: Set<string>;
  readonly usedNames: Set<string>;
}

interface RolledStats {
  readonly files: number;
  readonly folders: number;
  readonly bytes: number;
  readonly sizeByFolder: number;
  readonly fileCountByFolder: number;
}

export function generateDemoDataset(options: DemoOptions = {}): CodeMapDataset {
  const requestedFiles = options.files ?? DEFAULT_DEMO_FILES;
  if (!Number.isInteger(requestedFiles) || requestedFiles < 1) {
    throw new Error("Le nombre de fichiers doit être un entier positif.");
  }
  if (requestedFiles > 500_000) {
    throw new Error("Le générateur est limité à 500 000 fichiers.");
  }

  const seed = options.seed ?? DEFAULT_DEMO_SEED;
  const projectName = options.projectName ?? DEMO_PROJECT_NAME;
  const random = createRandom(seed);

  const folders: DraftFolder[] = [];
  let folderCounter = 0;

  const makeFolder = (
    name: string,
    parent: DraftFolder | null,
    flavor: Flavor,
  ): DraftFolder => {
    const path = parent ? (parent.path ? parent.path + "/" + name : name) : "";
    const folder: DraftFolder = {
      id: "d" + folderCounter,
      name,
      path,
      parentId: parent?.id ?? null,
      depth: parent ? parent.depth + 1 : 0,
      flavor,
      childFolderIds: [],
      childFileIds: [],
      childFolderIdSet: new Set(),
      usedNames: new Set(),
    };
    folderCounter += 1;
    folders.push(folder);
    if (parent) {
      parent.childFolderIds.push(folder.id);
      parent.childFolderIdSet.add(folder.id);
    }
    return folder;
  };

  const addUniqueFolder = (parent: DraftFolder, baseName: string, flavor: Flavor): DraftFolder => {
    let name = baseName;
    let suffix = 2;
    while (parent.usedNames.has(name)) {
      name = baseName + "-" + suffix;
      suffix += 1;
    }
    parent.usedNames.add(name);
    return makeFolder(name, parent, flavor);
  };

  const root = makeFolder(projectName, null, "generic");
  const moduleFolders: DraftFolder[] = [];

  for (const groupSpec of GROUPS) {
    const group = addUniqueFolder(root, groupSpec.name, groupSpec.flavor);
    for (const moduleSpec of groupSpec.modules) {
      const folder = addUniqueFolder(group, moduleSpec.name, moduleSpec.flavor);
      moduleFolders.push(folder);
    }
  }

  const folderTarget = Math.min(
    12_000,
    Math.max(440, Math.round(440 * Math.pow(requestedFiles / 10_000, 0.58))),
  );
  let frontier: DraftFolder[] = [...moduleFolders];
  let guard = 0;
  while (folders.length < folderTarget && frontier.length > 0 && guard < 12) {
    const next: DraftFolder[] = [];
    for (const parent of frontier) {
      if (folders.length >= folderTarget) break;
      if (parent.depth >= 6) continue;
      const childCount = 1 + Math.floor(random() * 3);
      const pool = FOLDER_NAMES[parent.flavor];
      for (let index = 0; index < childCount && folders.length < folderTarget; index += 1) {
        const name = pick(random, pool);
        const child = addUniqueFolder(parent, name, parent.flavor);
        next.push(child);
      }
    }
    frontier = next;
    guard += 1;
  }

  const files: FileNode[] = [];
  const rootFileCounts = new Map<string, number>();
  const rootFileSizes = new Map<string, number>();
  let fileCounter = 0;

  rootFileCounts.set(root.id, 1);
  const readmeSize = 5_240;
  rootFileSizes.set(root.id, readmeSize);
  files.push({
    id: "f" + fileCounter,
    type: "file",
    name: "README.md",
    path: "README.md",
    parentId: root.id,
    extension: "md",
    kind: "markdown",
    language: "Markdown",
    size: readmeSize,
  });
  root.childFileIds.push("f" + fileCounter);
  fileCounter += 1;

  const candidates = folders.slice(1);
  const distribute = Math.max(0, requestedFiles - 1);
  const counts = allocateFileCounts(candidates, distribute, random);

  for (let folderIndex = 0; folderIndex < candidates.length; folderIndex += 1) {
    const folder = candidates[folderIndex];
    if (!folder) continue;
    const count = counts[folderIndex] ?? 0;
    let folderBytes = 0;
    for (let index = 0; index < count; index += 1) {
      const ext = pickWeighted(
        random,
        EXTENSIONS[folder.flavor].map((choice) => ({ value: choice.ext, weight: choice.weight })),
      );
      const kind = KIND_BY_EXTENSION[ext] ?? "other";
      const name = uniqueFileName(folder, ext, index, random);
      const size = randomSize(random, kind);
      const id = "f" + fileCounter;
      fileCounter += 1;
      folderBytes += size;
      folder.childFileIds.push(id);
      files.push({
        id,
        type: "file",
        name,
        path: folder.path ? folder.path + "/" + name : name,
        parentId: folder.id,
        extension: "." + ext,
        kind,
        language: LANGUAGE_BY_KIND[kind],
        size,
      });
    }
    rootFileCounts.set(folder.id, count);
    rootFileSizes.set(folder.id, folderBytes);
  }

  const folderById = new Map(folders.map((folder) => [folder.id, folder]));
  const statsCache = new Map<string, RolledStats>();
  const rollup = (folder: DraftFolder): RolledStats => {
    const cached = statsCache.get(folder.id);
    if (cached) return cached;

    let fileCount = rootFileCounts.get(folder.id) ?? 0;
    let bytes = rootFileSizes.get(folder.id) ?? 0;
    let subFolders = 0;

    for (const childId of folder.childFolderIds) {
      const child = folderById.get(childId);
      if (!child) continue;
      const childStats = rollup(child);
      fileCount += childStats.files;
      bytes += childStats.bytes;
      subFolders += 1 + childStats.folders;
    }

    const rolled: RolledStats = {
      files: fileCount,
      folders: subFolders,
      bytes,
      sizeByFolder: bytes,
      fileCountByFolder: fileCount,
    };
    statsCache.set(folder.id, rolled);
    return rolled;
  };

  rollup(root);

  const finalFolders: FolderNode[] = folders.map((folder) => {
    const stats = statsCache.get(folder.id) ?? {
      files: 0,
      folders: 0,
      bytes: 0,
      sizeByFolder: 0,
      fileCountByFolder: 0,
    };
    const folderStats: FolderStats = {
      folders: stats.folders,
      files: stats.files,
      totalBytes: stats.bytes,
    };
    return {
      id: folder.id,
      type: "folder",
      name: folder.name,
      path: folder.path,
      parentId: folder.parentId,
      depth: folder.depth,
      childFolderIds: [...folder.childFolderIds],
      childFileIds: [...folder.childFileIds],
      stats: folderStats,
    };
  });

  const byId = new Map<string, CodeMapNode>();
  for (const folder of finalFolders) byId.set(folder.id, folder);
  for (const file of files) byId.set(file.id, file);

  const rootNode = byId.get(root.id);
  if (!rootNode || rootNode.type !== "folder") {
    throw new Error("Construction du dataset invalide.");
  }

  let totalBytes = 0;
  let maxDepth = 0;
  const kinds = new Set<FileKind>();
  for (const file of files) {
    totalBytes += file.size;
    kinds.add(file.kind);
  }
  for (const folder of finalFolders) maxDepth = Math.max(maxDepth, folder.depth);

  if (requestedFiles >= 1_000 && kinds.size < 10) {
    throw new Error("Le générateur n'a pas produit assez de catégories de fichiers.");
  }

  const stats: DatasetStats = {
    folders: finalFolders.length,
    files: files.length,
    totalBytes,
    maxDepth,
  };

  return {
    projectName,
    rootId: root.id,
    seed,
    folders: finalFolders,
    files,
    byId,
    stats,
    source: "demo",
  };
}

function allocateFileCounts(
  folders: readonly DraftFolder[],
  total: number,
  random: () => number,
): number[] {
  if (folders.length === 0) return [];

  const weights = folders.map((folder) => {
    const depthFactor = 0.55 + Math.min(folder.depth, 5) * 0.32;
    const flavorFactor = folder.flavor === "docs" ? 0.62 : 1;
    const leafFactor = folder.childFolderIds.length === 0 ? 1.65 : 0.72;
    return depthFactor * flavorFactor * leafFactor * (0.7 + random() * 0.6);
  });

  const counts = new Array<number>(folders.length).fill(0);
  if (total <= 0) return counts;

  if (total < folders.length) {
    for (let index = 0; index < total; index += 1) counts[index] = 1;
    return counts;
  }

  // One file minimum per folder keeps every container meaningful.
  for (let index = 0; index < counts.length; index += 1) counts[index] = 1;
  let remaining = total - folders.length;
  if (remaining === 0) return counts;

  const weightSum = weights.reduce((sum, weight) => sum + weight, 0);
  const fractions: { index: number; fraction: number }[] = [];

  for (let index = 0; index < folders.length; index += 1) {
    const weight = weights[index] ?? 0;
    const raw = (remaining * weight) / weightSum;
    const whole = Math.floor(raw);
    counts[index] = (counts[index] ?? 0) + whole;
    fractions.push({ index, fraction: raw - whole });
  }

  let distributed = counts.reduce((sum, count) => sum + count, 0) - folders.length;
  remaining -= distributed;
  distributed = 0;

  fractions.sort((a, b) => b.fraction - a.fraction || a.index - b.index);
  for (let index = 0; index < fractions.length && remaining > 0; index += 1) {
    const entry = fractions[index];
    if (!entry) continue;
    counts[entry.index] = (counts[entry.index] ?? 0) + 1;
    remaining -= 1;
  }

  return counts;
}

function uniqueFileName(
  folder: DraftFolder,
  extension: string,
  index: number,
  random: () => number,
): string {
  const pool = NAMES_BY_EXTENSION[extension] ?? ["index." + extension];
  const candidate = ensureExtension(pick(random, pool), extension);

  if (extension === "go" && folder.flavor === "tests" && random() < 0.35) {
    return withSuffix(candidate, "_test", folder);
  }

  if (folder.flavor === "tests" && (extension === "ts" || extension === "tsx") && random() < 0.4) {
    return withSuffix(candidate, ".test", folder);
  }

  if (!folder.usedNames.has(candidate)) {
    folder.usedNames.add(candidate);
    return candidate;
  }

  const numbered = withSuffix(candidate, String(index + 2), folder);
  if (!folder.usedNames.has(numbered)) return numbered;

  let counter = 2;
  while (true) {
    const stem = splitExtension(candidate).stem;
    const ext = splitExtension(candidate).extension;
    const fallback = stem + "-" + counter + (ext ? "." + ext : "");
    if (!folder.usedNames.has(fallback)) {
      folder.usedNames.add(fallback);
      return fallback;
    }
    counter += 1;
  }
}

function ensureExtension(name: string, extension: string): string {
  const suffix = "." + extension;
  return name.toLowerCase().endsWith(suffix) ? name : name + suffix;
}

function withSuffix(candidate: string, suffix: string, folder: DraftFolder): string {
  const parts = splitExtension(candidate);
  let name = parts.stem + suffix + (parts.extension ? "." + parts.extension : "");
  let counter = 2;
  while (folder.usedNames.has(name)) {
    name = parts.stem + suffix + "-" + counter + (parts.extension ? "." + parts.extension : "");
    counter += 1;
  }
  folder.usedNames.add(name);
  return name;
}

function randomSize(random: () => number, kind: FileKind): number {
  const range = SIZE_RANGES[kind] ?? SIZE_RANGES.other;
  const factor = Math.pow(random(), 1.8);
  return Math.max(1, Math.round(range[0] + (range[1] - range[0]) * factor));
}

