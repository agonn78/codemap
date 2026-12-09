import { useState, type ReactNode } from "react";
import type { AIBackend, AIFacts, AISettings } from "../types";
import type { AIController } from "../features/ai/useAI";
import { formatBytes, formatNumber } from "../utils/format";
import { CloseIcon, SparklesIcon } from "./icons";
import { AiMarkdown } from "./AiMarkdown";
import { AiEngineCard } from "./AiEngineCard";
import { AiHardwarePanel } from "./AiHardwarePanel";
import { AiMetrics } from "./AiMetrics";
import { AiModelsManager } from "./AiModelsManager";
import { formatBackend } from "./AiShared";
import styles from "./AiExplainPanel.module.css";

export interface AiExplainPanelProps {
  readonly open: boolean;
  readonly fileId: string | null;
  readonly filePath?: string;
  readonly controller: AIController;
  readonly onClose: () => void;
}

export function AiExplainPanel(props: AiExplainPanelProps): ReactNode {
  const [runtimePath, setRuntimePath] = useState("");
  if (!props.open) return null;
  const { controller } = props;
  const status = controller.status;
  const model = status?.model;
  const engine = status?.engine;
  const hardware = status?.hardware ?? null;
  const ready = controller.isReady;
  const settings = status?.settings;
  const recommended = hardware?.recommendedBackend ?? engine?.backend;
  const liveMessage = controller.streaming
    ? controller.text
      ? "Réponse locale en cours."
      : "Analyse locale en cours."
    : controller.done
      ? controller.done.cached
        ? "Explication disponible en cache."
        : "Explication générée."
      : "";

  return (
    <aside className={styles.panel} aria-label="AI Explain">
      <header className={styles.header}>
        <div>
          <span className={styles.eyebrow}>Explication locale</span>
          <h2 className={styles.title}>
            <SparklesIcon size={15} />
            AI Explain
            <span className={styles.experimental} title="Fonctionnalité expérimentale, sujette à des bugs">
              Expérimental
            </span>
          </h2>
          <span className={styles.privacy}>100 % local · aucun code envoyé</span>
        </div>
        <button
          type="button"
          className={styles.close}
          onClick={props.onClose}
          title="Fermer AI Explain"
          aria-label="Fermer AI Explain"
        >
          <CloseIcon size={15} />
        </button>
      </header>

      <div className={styles.scroll}>
        <div className={styles.srOnly} role="status" aria-live="polite">
          {liveMessage}
        </div>

        {!status && controller.statusLoading ? (
          <div className={styles.state}>Lecture de l'état du moteur IA…</div>
        ) : null}
        {controller.statusError && !status ? (
          <div className={styles.error}>{controller.statusError}</div>
        ) : null}
        {controller.error && !ready ? (
          <div className={styles.error} role="alert">
            {controller.error}
          </div>
        ) : null}

        <section className={styles.fileCard}>
          <span className={styles.fileLabel}>Fichier analysé</span>
          <strong className={styles.filePath}>{props.filePath ?? props.fileId ?? "Aucun fichier sélectionné"}</strong>
          {props.fileId ? (
            <span className={styles.fileHint}>Cette analyse reste attachée au fichier sélectionné.</span>
          ) : null}
        </section>

        {engine && !engine.available ? (
          <section className={styles.setup} aria-label="Moteur local indisponible">
            <h3>Moteur fourni par CodeMap</h3>
            <p>
              CodeMap fournit le moteur d'inférence local. Aucune installation
              manuelle n'est nécessaire. Le moteur n'a pas été trouvé à
              l'emplacement attendu ; le modèle et l'inférence restent locaux.
            </p>
            <div className={styles.diagGrid}>
              <span className={styles.diagLabel}>Chemin recherché</span>
              <code className={styles.diagValue} title={engine.path ?? settings?.runtimePath}>
                {engine.path || settings?.runtimePath || "—"}
              </code>
              <span className={styles.diagLabel}>Backend sélectionné</span>
              <span className={styles.diagValue}>
                {formatBackend(settings?.backend)}
                {recommended ? " · recommandé " + formatBackend(recommended) : ""}
              </span>
            </div>
            {engine.lastError ? (
              <p className={styles.errorText} title={engine.lastError}>
                Diagnostic : {engine.lastError}
              </p>
            ) : null}
            {engine.logTail ? (
              <details className={styles.diagnostic}>
                <summary>Journal du moteur</summary>
                <pre>{engine.logTail}</pre>
              </details>
            ) : null}
            <label className={styles.field}>
              <span>Chemin du moteur (avancé)</span>
              <input
                value={runtimePath}
                onChange={(event) => setRuntimePath(event.target.value)}
                placeholder={settings?.runtimePath || "llama-server ou chemin absolu"}
                spellCheck={false}
              />
            </label>
            <button
              type="button"
              className={styles.secondary}
              disabled={!settings || !runtimePath.trim() || controller.saving}
              onClick={() => {
                if (!settings) return;
                void controller.saveSettings({ ...settings, runtimePath: runtimePath.trim() });
              }}
            >
              Enregistrer le chemin
            </button>
          </section>
        ) : null}

        {status ? (
          <AiEngineCard
            status={status}
            busy={controller.engineBusy}
            onLoad={() => void controller.startEngine()}
            onUnload={() => void controller.stopEngine()}
          />
        ) : null}

        <AiHardwarePanel
          hardware={hardware}
          busy={controller.hardwareBusy}
          onRefresh={() => void controller.refreshHardware()}
        />

        {status ? (
          <AiModelsManager status={status} controller={controller} />
        ) : null}

        {engine ? <AiMetrics engine={engine} /> : null}

        {ready ? (
          <section className={styles.result} aria-label="Explication IA">
            <div className={styles.resultHead}>
              <div>
                <span className={styles.resultEyebrow}>Interprétation IA</span>
                <span className={styles.engineState}>
                  {engine?.external ? "Serveur externe" : engine?.modelLoaded ? "Modèle chargé" : "Modèle prêt"}
                  {model ? " · " + model.displayName : ""}
                </span>
              </div>
              <div className={styles.resultActions}>
                {controller.streaming ? (
                  <button type="button" className={styles.secondary} onClick={controller.cancel}>
                    Arrêter
                  </button>
                ) : (
                  <button
                    type="button"
                    className={styles.primary}
                    onClick={() => void controller.explain(Boolean(controller.done))}
                    disabled={!props.fileId}
                  >
                    {controller.done ? "Relancer" : "Expliquer"}
                  </button>
                )}
                {controller.done ? (
                  <button
                    type="button"
                    className={styles.secondary}
                    onClick={() => {
                      void navigator.clipboard?.writeText(controller.text).catch(() => undefined);
                    }}
                  >
                    Copier
                  </button>
                ) : null}
                {!engine?.external && engine?.modelLoaded ? (
                  <button
                    type="button"
                    className={styles.secondary}
                    onClick={() => void controller.stopEngine()}
                    disabled={controller.engineBusy}
                  >
                    Décharger
                  </button>
                ) : null}
              </div>
            </div>

            {controller.meta ? (
              <details className={styles.facts}>
                <summary>
                  Faits détectés par CodeMap ·{" "}
                  {formatNumber(controller.meta.facts.symbols.length)} symboles ·{" "}
                  {formatNumber(controller.meta.facts.dependencies.length)} dépendances
                </summary>
                <FactsView facts={controller.meta.facts} />
              </details>
            ) : null}

            {controller.error ? (
              <div className={styles.error}>
                <span>{controller.error}</span>
                <button type="button" onClick={() => void controller.explain(true)}>
                  Réessayer
                </button>
              </div>
            ) : null}

            {controller.streaming && !controller.text ? (
              <div className={styles.state} role="status" aria-live="polite">
                <span className={styles.spinner} aria-hidden="true" />
                {controller.status?.engine.state === "starting"
                  ? "Chargement du modèle local…"
                  : "Analyse du fichier en cours…"}
              </div>
            ) : null}

            {controller.text ? <AiMarkdown text={controller.text} /> : null}

            {controller.done ? (
              <div className={styles.resultFoot}>
                <span>
                  {controller.done.cached ? "Résultat en cache" : "Nouvelle analyse"} ·{" "}
                  {controller.done.durationMs > 0
                    ? (controller.done.durationMs / 1000).toFixed(1) + " s"
                    : "instantané"}
                </span>
                <span>{controller.done.model}</span>
              </div>
            ) : null}
          </section>
        ) : null}

        {status ? (
          <details className={styles.settings}>
            <summary>Paramètres d'inférence et moteur</summary>
            <SettingsForm
              key={JSON.stringify(status.settings)}
              settings={status.settings}
              recommendedBackend={recommended}
              saving={controller.saving}
              onSave={(next) => void controller.saveSettings(next)}
            />
            <div className={styles.settingsFoot}>
              <span>{formatNumber(status.cache.entries)} résultat(s) en cache</span>
              <button type="button" className={styles.secondary} onClick={() => void controller.clearCache()}>
                Vider le cache
              </button>
            </div>
          </details>
        ) : null}

        <footer className={styles.footer}>
          <span>
            Les faits statiques viennent de l'analyse CodeMap. Le texte est une
            interprétation du modèle et peut être incomplet.
          </span>
          <span>Aucune exécution de code. Aucune télémétrie. Modèle local.</span>
        </footer>
      </div>
    </aside>
  );
}

function FactsView(props: { readonly facts: AIFacts }): ReactNode {
  return (
    <div className={styles.factBody}>
      <div className={styles.factMeta}>
        <span>{props.facts.language}</span>
        <span>{formatBytes(props.facts.size)}</span>
        <span>{formatNumber(props.facts.lines)} lignes</span>
        {props.facts.truncated ? <span className={styles.warn}>contexte tronqué</span> : null}
      </div>
      {props.facts.symbols.length > 0 ? (
        <div>
          <span className={styles.factTitle}>Symboles</span>
          <ul className={styles.factList}>
            {props.facts.symbols.slice(0, 40).map((symbol, index) => (
              <li key={symbol.name + "-" + symbol.line + "-" + index}>
                <span className={styles.factKind}>{symbol.kind}</span>
                <span>{symbol.container ? symbol.container + "." : ""}{symbol.name}</span>
                <span className={styles.factLine}>L{symbol.line}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {props.facts.dependencies.length > 0 ? (
        <div>
          <span className={styles.factTitle}>Dépendances</span>
          <ul className={styles.factList}>
            {props.facts.dependencies.slice(0, 40).map((dependency, index) => (
              <li key={dependency.specifier + "-" + dependency.line + "-" + index}>
                <span className={styles.factKind}>{dependency.kind}</span>
                <span title={dependency.specifier}>{dependency.specifier}</span>
                <span className={styles.factLine}>
                  {dependency.external ? "externe" : dependency.resolved ? "résolu" : "non résolu"}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

const BACKEND_OPTIONS: ReadonlyArray<{ readonly value: AIBackend; readonly label: string }> = [
  { value: "auto", label: "Auto" },
  { value: "cpu", label: "CPU" },
  { value: "cuda", label: "CUDA" },
  { value: "vulkan", label: "Vulkan" },
  { value: "metal", label: "Metal" },
];

function SettingsForm(props: {
  readonly settings: AISettings;
  readonly recommendedBackend?: string;
  readonly saving: boolean;
  readonly onSave: (settings: AISettings) => void;
}): ReactNode {
  const [temperature, setTemperature] = useState(String(props.settings.temperature));
  const [maxTokens, setMaxTokens] = useState(String(props.settings.maxTokens));
  const [contextSize, setContextSize] = useState(String(props.settings.contextSize));
  const [threads, setThreads] = useState(String(props.settings.threads));
  const [idle, setIdle] = useState(String(props.settings.idleUnloadSeconds));
  const [runtime, setRuntime] = useState(props.settings.runtimePath ?? "");
  const [backend, setBackend] = useState<AIBackend>(props.settings.backend ?? "auto");
  const [gpuLayers, setGpuLayers] = useState(String(props.settings.gpuLayers ?? -1));
  const [batchSize, setBatchSize] = useState(String(props.settings.batchSize ?? 512));
  const [ubatchSize, setUbatchSize] = useState(String(props.settings.ubatchSize ?? 256));
  const [mmap, setMmap] = useState(props.settings.mmap ?? true);
  const [flashAttention, setFlashAttention] = useState(
    props.settings.flashAttention ?? false,
  );

  return (
    <form
      className={styles.settingsGrid}
      onSubmit={(event) => {
        event.preventDefault();
        props.onSave({
          ...props.settings,
          modelId: props.settings.modelId ?? "",
          temperature: Number(temperature),
          maxTokens: Number(maxTokens),
          contextSize: Number(contextSize),
          threads: Number(threads),
          idleUnloadSeconds: Number(idle),
          runtimePath: runtime.trim(),
          backend,
          gpuLayers: Number(gpuLayers),
          batchSize: Number(batchSize),
          ubatchSize: Number(ubatchSize),
          mmap,
          flashAttention,
        });
      }}
    >
      <label>
        <span>Température</span>
        <input type="number" min={0} max={2} step={0.1} value={temperature} onChange={(event) => setTemperature(event.target.value)} />
      </label>
      <label>
        <span>Tokens max</span>
        <input type="number" min={128} max={2048} step={32} value={maxTokens} onChange={(event) => setMaxTokens(event.target.value)} />
      </label>
      <label>
        <span>Contexte</span>
        <input type="number" min={2048} max={32768} step={1024} value={contextSize} onChange={(event) => setContextSize(event.target.value)} />
      </label>
      <label>
        <span>Threads (0 = auto)</span>
        <input type="number" min={0} max={64} value={threads} onChange={(event) => setThreads(event.target.value)} />
      </label>

      <label>
        <span>Backend</span>
        <select value={backend} onChange={(event) => setBackend(event.target.value as AIBackend)}>
          {BACKEND_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </label>
      <label>
        <span>Couches GPU (-1 = auto)</span>
        <input type="number" min={-1} max={999} value={gpuLayers} onChange={(event) => setGpuLayers(event.target.value)} />
      </label>
      <label>
        <span>Batch</span>
        <input type="number" min={1} max={8192} step={32} value={batchSize} onChange={(event) => setBatchSize(event.target.value)} />
      </label>
      <label>
        <span>Micro-batch</span>
        <input type="number" min={1} max={4096} step={32} value={ubatchSize} onChange={(event) => setUbatchSize(event.target.value)} />
      </label>
      <label>
        <span>Déchargement (s)</span>
        <input type="number" min={0} max={3600} step={30} value={idle} onChange={(event) => setIdle(event.target.value)} />
      </label>

      <label className={styles.checkRow}>
        <input type="checkbox" checked={mmap} onChange={(event) => setMmap(event.target.checked)} />
        <span>mmap</span>
      </label>
      <label className={styles.checkRow}>
        <input type="checkbox" checked={flashAttention} onChange={(event) => setFlashAttention(event.target.checked)} />
        <span>Flash attention</span>
      </label>

      <label className={styles.wide}>
        <span>Moteur (avancé)</span>
        <input value={runtime} onChange={(event) => setRuntime(event.target.value)} spellCheck={false} placeholder="llama-server ou chemin absolu" />
      </label>
      {props.recommendedBackend ? (
        <p className={styles.settingsNote}>
          Backend recommandé par le matériel : {formatBackend(props.recommendedBackend)}.
          La sélection n'est pas validée automatiquement.
        </p>
      ) : null}
      <button type="submit" className={styles.primary} disabled={props.saving}>
        {props.saving ? "Enregistrement…" : "Enregistrer les paramètres"}
      </button>
    </form>
  );
}
