import { EditorState } from "@codemirror/state";
import { EditorView, drawSelection, keymap, lineNumbers } from "@codemirror/view";
import {
  highlightSelectionMatches,
  openSearchPanel,
  search,
  searchKeymap,
} from "@codemirror/search";
import { syntaxHighlighting } from "@codemirror/language";
import { MOD_LABEL } from "../../utils/platform";
import type { FileNode } from "../../types";
import { languageExtension } from "./languages";
import { editorTheme } from "./editorTheme";
import { darkCodeHighlightStyle } from "./highlightStyle";
import styles from "../../components/CodeOverlay.module.css";

const css = (name: string): string =>
  (styles as Record<string, string | undefined>)[name] ?? "";

/**
 * The single interactive reading surface. It is a real CodeMirror instance
 * positioned over the selected file, so the code, selection and scrolling
 * behave exactly like an editor while the map remains visible around it.
 */
export class ReadingSurface {
  readonly element: HTMLDivElement;
  private readonly nameEl: HTMLSpanElement;
  private readonly pathEl: HTMLSpanElement;
  private readonly badgeEl: HTMLSpanElement;
  private readonly bodyEl: HTMLDivElement;
  private readonly statusEl: HTMLSpanElement;
  private readonly moreButton: HTMLButtonElement;
  private readonly expandButton: HTMLButtonElement;
  private expanded = false;
  private view: EditorView | null = null;
  private fileId = "";
  private pendingLine: number | null = null;

  constructor(
    private readonly onClose: () => void,
    private readonly onLayoutChange?: () => void,
  ) {
    this.element = document.createElement("div");
    this.element.className = css("reading");
    this.element.tabIndex = -1;
    this.element.setAttribute("role", "dialog");
    this.element.setAttribute("aria-modal", "false");
    this.element.addEventListener("wheel", (event) => event.stopPropagation(), {
      passive: true,
    });
    this.element.addEventListener("pointerdown", (event) => event.stopPropagation());
    this.element.addEventListener("dblclick", (event) => event.stopPropagation());

    const header = document.createElement("div");
    header.className = css("readingHeader");
    const dot = document.createElement("span");
    dot.className = css("dot");
    this.nameEl = document.createElement("span");
    this.nameEl.className = css("readingName");
    this.pathEl = document.createElement("span");
    this.pathEl.className = css("readingPath");
    this.badgeEl = document.createElement("span");
    this.badgeEl.className = css("badge");
    const searchButton = document.createElement("button");
    searchButton.type = "button";
    searchButton.className = css("expand");
    searchButton.textContent = "⌕";
    searchButton.title = "Rechercher dans le fichier (" + MOD_LABEL + "+F)";
    searchButton.setAttribute("aria-label", "Rechercher dans le fichier");
    searchButton.addEventListener("click", (event) => {
      event.stopPropagation();
      if (!this.view) return;
      openSearchPanel(this.view);
    });

    this.expandButton = document.createElement("button");
    this.expandButton.type = "button";
    this.expandButton.className = css("expand");
    this.expandButton.textContent = "⤢";
    this.expandButton.title = "Agrandir la lecture";
    this.expandButton.setAttribute("aria-label", "Agrandir la lecture");
    this.expandButton.addEventListener("click", (event) => {
      event.stopPropagation();
      this.expanded = !this.expanded;
      this.expandButton.textContent = this.expanded ? "⤡" : "⤢";
      this.expandButton.title = this.expanded ? "Réduire la lecture" : "Agrandir la lecture";
      this.onLayoutChange?.();
    });
    const close = document.createElement("button");
    close.type = "button";
    close.className = css("close");
    close.title = "Fermer la lecture (Échap)";
    close.setAttribute("aria-label", "Fermer la lecture");
    close.textContent = "×";
    close.addEventListener("click", (event) => {
      event.stopPropagation();
      this.onClose();
    });
    header.append(
      dot,
      this.nameEl,
      this.pathEl,
      this.badgeEl,
      searchButton,
      this.expandButton,
      close,
    );

    this.bodyEl = document.createElement("div");
    this.bodyEl.className = css("readingBody");

    const footer = document.createElement("div");
    footer.className = css("readingFooter");
    this.statusEl = document.createElement("span");
    this.statusEl.className = css("status");
    this.moreButton = document.createElement("button");
    this.moreButton.type = "button";
    this.moreButton.className = css("moreButton");
    this.moreButton.textContent = "Charger la suite";
    this.moreButton.hidden = true;
    footer.append(this.statusEl, this.moreButton);

    this.element.append(header, this.bodyEl, footer);
    this.element.addEventListener("keydown", (event) => {
      // Keep map shortcuts (zoom, arrows, Escape) out of the reading card.
      event.stopPropagation();
      if (event.defaultPrevented) return;
      if (event.key === "Escape") {
        event.preventDefault();
        this.onClose();
      }
    });
  }

  get currentFileId(): string {
    return this.fileId;
  }

  get isExpanded(): boolean {
    return this.expanded;
  }

  setLoadMoreHandler(handler: () => void): void {
    this.moreButton.onclick = (event) => {
      event.stopPropagation();
      handler();
    };
  }

  setLoading(file: FileNode): void {
    this.fileId = file.id;
    this.element.setAttribute("aria-label", "Lecture de " + file.name);
    this.nameEl.textContent = file.name;
    this.pathEl.textContent = file.path;
    this.pathEl.title = file.path;
    this.badgeEl.textContent = file.language || "?";
    this.statusEl.textContent = "Lecture du fichier…";
    this.moreButton.hidden = true;
    this.destroyView();
    this.bodyEl.replaceChildren(message("Lecture du fichier…"));
  }

  setMessage(messageText: string): void {
    this.destroyView();
    this.bodyEl.replaceChildren(message(messageText));
    this.statusEl.textContent = "";
    this.moreButton.hidden = true;
  }

  setDocument(file: FileNode, content: string): void {
    const hadFocus = this.element.contains(document.activeElement);
    this.element.setAttribute("aria-label", "Lecture de " + file.name);
    this.fileId = file.id;
    this.nameEl.textContent = file.name;
    this.pathEl.textContent = file.path;
    this.pathEl.title = file.path;
    this.badgeEl.textContent = file.language || "?";
    this.destroyView();
    this.bodyEl.replaceChildren();
    const host = document.createElement("div");
    host.className = css("editorHost");
    this.bodyEl.append(host);
    try {
      this.view = new EditorView({
        state: EditorState.create({
          doc: content,
          extensions: [
            lineNumbers(),
            drawSelection(),
            highlightSelectionMatches(),
            search({ top: true }),
            keymap.of([...searchKeymap]),
            syntaxHighlighting(darkCodeHighlightStyle, { fallback: true }),
            EditorState.tabSize.of(2),
            EditorView.contentAttributes.of({
              "aria-label": file.path,
              "aria-readonly": "true",
            }),
            EditorState.readOnly.of(true),
            EditorView.editable.of(false),
            editorTheme,
            languageExtension(file),
          ],
        }),
        parent: host,
      });
    } catch {
      this.setMessage("Ce fichier ne peut pas être affiché dans la carte.");
      return;
    }
    if (this.pendingLine) {
      this.revealLine(this.pendingLine);
      this.pendingLine = null;
    }
    if (hadFocus) this.view?.focus();
  }

  append(content: string): void {
    const view = this.view;
    if (!view || content === "") return;
    const end = view.state.doc.length;
    view.dispatch({ changes: { from: end, insert: content } });
  }

  documentText(): string {
    return this.view?.state.doc.toString() ?? "";
  }

  lineCount(): number {
    return this.view?.state.doc.lines ?? 0;
  }

  setStatus(text: string, canLoadMore: boolean): void {
    this.statusEl.textContent = text;
    this.moreButton.hidden = !canLoadMore;
    this.moreButton.disabled = false;
    this.moreButton.textContent = "Charger la suite";
  }

  setLoadingMore(loading: boolean): void {
    this.moreButton.disabled = loading;
    this.moreButton.textContent = loading ? "Chargement…" : "Charger la suite";
  }

  revealLine(line: number): void {
    const view = this.view;
    if (!view) {
      this.pendingLine = line;
      return;
    }
    const target = Math.min(Math.max(1, line), Math.max(1, view.state.doc.lines));
    const position = view.state.doc.line(target).from;
    view.dispatch({
      selection: { anchor: position },
      effects: EditorView.scrollIntoView(position, { y: "center" }),
    });
  }

  focus(): void {
    this.element.focus({ preventScroll: true });
    this.view?.focus();
  }

  release(): void {
    this.destroyView();
    this.fileId = "";
    this.pendingLine = null;
    this.bodyEl.replaceChildren();
    this.statusEl.textContent = "";
    this.moreButton.hidden = true;
  }

  destroy(): void {
    this.destroyView();
    this.element.remove();
  }

  private destroyView(): void {
    this.view?.destroy();
    this.view = null;
  }
}

function message(text: string): HTMLDivElement {
  const element = document.createElement("div");
  element.className = css("readingMessage");
  element.textContent = text;
  return element;
}