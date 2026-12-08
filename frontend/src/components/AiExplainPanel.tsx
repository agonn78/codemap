import { useState, type ReactNode } from "react";
import type { AIFacts, AISettings } from "../types";
import type { AIController } from "../features/ai/useAI";
import { formatBytes, formatNumber } from "../utils/format";
import { CloseIcon, SparklesIcon } from "./icons";
import { AiMarkdown } from "./AiMarkdown";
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
  const download = model?.download;
  const ready = controller.isReady;
  const downloading = download?.state === "downloading" || download?.state === "verifying";
  const percent =
    download && download.total > 0
      ? Math.min(100, Math.round((download.bytes / download.total) * 100))
      : 0;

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
        {!status && controller.statusLoading ? (
          <div className={styles.state}>Lecture de l'état du moteur IA…</div>
        ) : null}
        {controller.statusError && !status ? (
          <div className={styles.error}>{controller.statusError}</div>
        ) : null}

        <section className={styles.fileCard}>
          <span className={styles.fileLabel}>Fichier analysé</span>
          <strong className={styles.filePath}>{props.filePath ?? props.fileId ?? "Aucun fichier sélectionné"}</strong>
          {props.fileId ? (
            <span className={styles.fileHint}>Cette analyse reste attachée au fichier sélectionné.</span>
          ) : null}
        </section>

        {model && !model.present && !model.external ? (
          <section className={styles.setup} aria-label="Installation du modèle">
            <h3>Modèle non installé</h3>
            <p>
              {model.displayName} · {formatBytes(model.expectedSize)}. Téléchargement
              depuis Hugging Face, une seule fois. Fonctionne hors ligne ensuite.
            </p>
            {downloading ? (
              <>
                <div className={styles.progressTrack} aria-label="Progression du téléchargement">
                  <span style={{ width: percent + "%" }} />
                </div>
                <div className={styles.progressMeta}>
                  <span>
                    {download?.state === "verifying"
                      ? "Vérification SHA-256…"
                      : formatBytes(download?.bytes ?? 0) + " / " + formatBytes(download?.total ?? 0)}
                  </span>
                  <span>{percent} %</span>
                </div>
                <button type="button" className={styles.secondary} onClick={() => void controller.cancelDownload()}>
                  Annuler le téléchargement
                </button>
              </>
            ) : (
              <button type="button" className={styles.primary} onClick={() => void controller.downloadModel()}>
                Télécharger le modèle ({formatBytes(model.expectedSize)})
              </button>
            )}
            {download?.state === "error" ? (
              <p className={styles.errorText}>{download.error ?? "Téléchargement impossible."}</p>
            ) : null}
            <p className={styles.pathNote} title={model.path}>{model.path}</p>
          </section>
        ) : null}

        {engine && !engine.available ? (
          <section className={styles.setup} aria-label="Installation du moteur">
            <h3>Moteur llama.cpp introuvable</h3>
            <p>
              AI Explain utilise <code>llama-server</code> en local. Installez
              llama.cpp, ajoutez <code>llama-server</code> au PATH, ou indiquez son
              chemin ci-dessous. Aucun binaire n'est téléchargé automatiquement.
            </p>
            <label className={styles.field}>
              <span>Chemin de llama-server</span>
              <input
                value={runtimePath}
                onChange={(event) => setRuntimePath(event.target.value)}
                placeholder="/opt/homebrew/bin/llama-server"
                spellCheck={false}
              />
            </label>
            <button
              type="button"
              className={styles.secondary}
              disabled={!status || !runtimePath.trim()}
              onClick={() => {
                if (!status) return;
                void controller.saveSettings({ ...status.settings, runtimePath: runtimePath.trim() });
              }}
            >
              Enregistrer le chemin
            </button>
            {engine.lastError ? <p className={styles.errorText}>{engine.lastError}</p> : null}
          </section>
        ) : null}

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
                  <button type="button" className={styles.secondary} onClick={() => void controller.stopEngine()}>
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
              <div className={styles.state}>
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
              saving={controller.saving}
              runtimePath={status.settings.runtimePath}
              onSave={(settings) => void controller.saveSettings(settings)}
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

function SettingsForm(props: {
  readonly settings: AISettings;
  readonly runtimePath: string;
  readonly saving: boolean;
  readonly onSave: (settings: AISettings) => void;
}): ReactNode {
  const [temperature, setTemperature] = useState(String(props.settings.temperature));
  const [maxTokens, setMaxTokens] = useState(String(props.settings.maxTokens));
  const [contextSize, setContextSize] = useState(String(props.settings.contextSize));
  const [threads, setThreads] = useState(String(props.settings.threads));
  const [idle, setIdle] = useState(String(props.settings.idleUnloadSeconds));
  const [runtime, setRuntime] = useState(props.runtimePath);
  return (
    <form
      className={styles.settingsGrid}
      onSubmit={(event) => {
        event.preventDefault();
        props.onSave({
          temperature: Number(temperature),
          topP: props.settings.topP,
          maxTokens: Number(maxTokens),
          contextSize: Number(contextSize),
          threads: Number(threads),
          idleUnloadSeconds: Number(idle),
          runtimePath: runtime.trim(),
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
        <span>Déchargement (s)</span>
        <input type="number" min={0} max={3600} step={30} value={idle} onChange={(event) => setIdle(event.target.value)} />
      </label>
      <label className={styles.wide}>
        <span>llama-server</span>
        <input value={runtime} onChange={(event) => setRuntime(event.target.value)} spellCheck={false} placeholder="llama-server ou chemin absolu" />
      </label>
      <button type="submit" className={styles.primary} disabled={props.saving}>
        {props.saving ? "Enregistrement…" : "Enregistrer les paramètres"}
      </button>
    </form>
  );
}
