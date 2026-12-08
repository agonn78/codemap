import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from "react";
import type { ObservatoryController } from "../features/observatory/useObservatory";
import { AGENT_COLORS, type LiveEvent } from "../features/observatory/types";
import { CloseIcon } from "./icons";
import styles from "./ObservatoryPanel.module.css";

const LiveDiffDialog = lazy(() =>
  import("./LiveDiffDialog").then((module) => ({ default: module.LiveDiffDialog })),
);

export interface ObservatoryPanelProps {
  readonly open: boolean;
  readonly projectName: string;
  readonly controller: ObservatoryController;
}

function clock(value: number): string {
  return new Date(value).toLocaleTimeString("fr-FR", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function duration(startedAt: number, now: number): string {
  const seconds = Math.max(0, Math.floor((now - startedAt) / 1000));
  const minutes = Math.floor(seconds / 60);
  return String(minutes).padStart(2, "0") + ":" + String(seconds % 60).padStart(2, "0");
}

function eventLabel(event: LiveEvent): string {
  if (event.kind === "created") return "créé";
  if (event.kind === "deleted") return "supprimé";
  if (event.kind === "baseline") return "capture initiale";
  return "modifié";
}

export function ObservatoryPanel(props: ObservatoryPanelProps): ReactNode {
  const { controller } = props;
  const [agentName, setAgentName] = useState("Agent manuel");
  const [agentColor, setAgentColor] = useState<string>(AGENT_COLORS[0]);
  const [extraName, setExtraName] = useState("");
  const [extraColor, setExtraColor] = useState<string>(AGENT_COLORS[1]);
  const [diffEvent, setDiffEvent] = useState<LiveEvent | null>(null);
  const [now, setNow] = useState(Date.now());
  const listRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!props.open || !controller.session) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [props.open, controller.session]);

  useEffect(() => {
    if (!props.open) return;
    const selected = listRef.current?.querySelector('[data-selected="true"]');
    selected?.scrollIntoView({ block: "nearest" });
  }, [controller.cursor, controller.events.length, props.open]);

  if (!props.open) return null;

  return (
    <>
      <aside className={styles.panel} aria-label="AI Live Observatory">
        <header className={styles.header}>
          <div>
            <span className={styles.eyebrow}>Observation locale</span>
            <h2 className={styles.title}>
              AI Live Observatory
              <span
                className={styles.experimentalBadge}
                title="Fonctionnalité expérimentale, sujette à des bugs"
              >
                Expérimental
              </span>
              {controller.session ? <span className={styles.liveDot} aria-hidden="true" /> : null}
            </h2>
            <span className={styles.project}>{props.projectName}</span>
          </div>
          <button
            type="button"
            className={styles.close}
            onClick={() => controller.setPanelOpen(false)}
            title="Fermer l'observatoire"
            aria-label="Fermer l'observatoire"
          >
            <CloseIcon size={15} />
          </button>
        </header>

        {!controller.session ? (
          <div className={styles.intro}>
            <p>
              Lancez une session pour observer les modifications du projet en temps réel, sans
              intervenir dans le travail de l'agent.
            </p>
            {!controller.canLive ? (
              <p className={styles.warning}>
                Ouvrez un dossier réel pour démarrer une session Live.
              </p>
            ) : (
              <>
                <label className={styles.field}>
                  <span>Nom de l'agent</span>
                  <input
                    value={agentName}
                    onChange={(event) => setAgentName(event.target.value)}
                    placeholder="OpenCode, Codex, Claude Code…"
                  />
                </label>
                <ColorPicker value={agentColor} onChange={setAgentColor} />
                <button
                  type="button"
                  className={styles.start}
                  onClick={() => controller.startSession(agentName, agentColor)}
                >
                  Démarrer Live
                </button>
                <p className={styles.note}>
                  Aucune détection automatique. Aucun envoi réseau. CodeMap ne modifie jamais le
                  projet.
                </p>
              </>
            )}
          </div>
        ) : (
          <>
            <div className={styles.summary}>
              <span className={styles.timer}>{duration(controller.session.startedAt, now)}</span>
              <span>{controller.events.length} événement{controller.events.length > 1 ? "s" : ""}</span>
              <span>{controller.session.agents.length} agent{controller.session.agents.length > 1 ? "s" : ""}</span>
              <button type="button" className={styles.stop} onClick={controller.stopSession}>
                Arrêter
              </button>
            </div>

            <div className={styles.agents} aria-label="Agents de la session">
              {controller.session.agents.map((agent) => (
                <button
                  key={agent.id}
                  type="button"
                  className={
                    styles.agent +
                    (agent.id === controller.session?.activeAgentId ? " " + styles.agentActive : "")
                  }
                  onClick={() => controller.selectAgent(agent.id)}
                  aria-pressed={agent.id === controller.session?.activeAgentId}
                  title={"Enregistrer les prochaines modifications comme " + agent.name}
                >
                  <span className={styles.swatch} style={{ backgroundColor: agent.color }} />
                  {agent.name}
                </button>
              ))}
            </div>

            {controller.session.agents.length < 8 ? (
              <div className={styles.addAgent}>
                <input
                  value={extraName}
                  onChange={(event) => setExtraName(event.target.value)}
                  placeholder="Ajouter un agent…"
                  aria-label="Nom du nouvel agent"
                />
                <ColorPicker value={extraColor} onChange={setExtraColor} compact />
                <button
                  type="button"
                  onClick={() => {
                    controller.addAgent(extraName, extraColor);
                    setExtraName("");
                  }}
                  disabled={!extraName.trim()}
                >
                  +
                </button>
              </div>
            ) : null}

            <div className={styles.controls} aria-label="Lecture de la timeline">
              <button type="button" onClick={() => controller.step(-1)} disabled={controller.events.length === 0} title="Événement précédent" aria-label="Événement précédent">⏮</button>
              <button type="button" onClick={controller.playing ? controller.pause : controller.play} disabled={controller.events.length === 0} title={controller.playing ? "Pause" : "Rejouer la session"} aria-label={controller.playing ? "Pause" : "Rejouer la session"}>{controller.playing ? "⏸" : "▶"}</button>
              <button type="button" onClick={() => controller.step(1)} disabled={controller.events.length === 0} title="Événement suivant" aria-label="Événement suivant">⏭</button>
              <button
                type="button"
                onClick={controller.paused ? controller.goLive : controller.pause}
                title={controller.paused ? "Reprendre le direct" : "Figer la vue"}
              >
                {controller.paused ? "Reprendre" : "Pause"}
              </button>
              <button
                type="button"
                className={!controller.paused ? styles.liveButton : ""}
                onClick={controller.goLive}
                title="Revenir au direct"
              >
                Direct
              </button>
              {controller.newEvents > 0 ? (
                <span className={styles.newEvents}>{controller.newEvents} nouveau{controller.newEvents > 1 ? "x" : ""}</span>
              ) : null}
              {controller.paused ? <span className={styles.paused}>vue figée · enregistrement actif</span> : null}
            </div>

            <div className={styles.timeline} ref={listRef} aria-label="Timeline des modifications">
              {controller.events.length === 0 ? (
                <div className={styles.empty}>
                  <span className={styles.waitingDot} />
                  En attente de modifications…
                </div>
              ) : (
                controller.events.map((event, index) => (
                  <button
                    key={event.id}
                    type="button"
                    className={
                      styles.event +
                      (index === controller.cursor ? " " + styles.selected : "")
                    }
                    data-selected={index === controller.cursor ? "true" : "false"}
                    data-observatory-event="true"
                    onClick={() => controller.selectEvent(index)}
                  >
                    <span className={styles.eventTime}>{clock(event.at)}</span>
                    <span className={styles.swatch} style={{ backgroundColor: event.agentColor }} />
                    <span className={styles.eventBody}>
                      <span className={styles.eventName}>{event.name}</span>
                      <span className={styles.eventMeta}>
                        {event.agentName} · {eventLabel(event)}
                      </span>
                    </span>
                    <span className={styles.counts}>
                      {event.added > 0 ? <span className={styles.added}>+{event.added}</span> : null}
                      {event.deleted > 0 ? <span className={styles.deleted}>−{event.deleted}</span> : null}
                    </span>
                  </button>
                ))
              )}
            </div>

            {controller.selectedEvent ? (
              <div className={styles.detail}>
                <div>
                  <strong>{controller.selectedEvent.path}</strong>
                  <span>
                    {clock(controller.selectedEvent.at)} · {controller.selectedEvent.agentName}
                  </span>
                </div>
                <button type="button" onClick={() => setDiffEvent(controller.selectedEvent)}>
                  Voir le diff
                </button>
              </div>
            ) : null}
          </>
        )}
      </aside>
      {diffEvent ? (
        <Suspense fallback={null}>
          <LiveDiffDialog event={diffEvent} onClose={() => setDiffEvent(null)} />
        </Suspense>
      ) : null}
    </>
  );
}

function ColorPicker(props: {
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly compact?: boolean;
}): ReactNode {
  return (
    <div className={styles.colors + (props.compact ? " " + styles.colorsCompact : "")} role="group" aria-label="Couleur de l'agent">
      {AGENT_COLORS.map((color) => (
        <button
          key={color}
          type="button"
          className={styles.color + (props.value === color ? " " + styles.colorActive : "")}
          style={{ backgroundColor: color }}
          onClick={() => props.onChange(color)}
          aria-label={"Couleur " + color}
          aria-pressed={props.value === color}
        />
      ))}
    </div>
  );
}
