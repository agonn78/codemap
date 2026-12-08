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
import {
  clampReadingRect,
  resizeReadingRect,
  snapReadingRect,
  type ResizeHandle,
  type ResizeRect,
} from "./readingResize";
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
  private readonly compareButton: HTMLButtonElement;
  private expanded = false;
  private view: EditorView | null = null;
  private fileId = "";
  private fileNode: FileNode | null = null;
  private pendingLine: number | null = null;
  private suspendedText: string | null = null;
  private suspendedSelection: { anchor: number; head: number } | null = null;
  private suspendedScrollTop = 0;
  private suspendedScrollLeft = 0;
  private statusText = "";
  private statusCanLoadMore = false;

  constructor(
    private readonly onClose: () => void,
    private readonly onMinimize?: () => void,
    private readonly onLayoutChange?: () => void,
    private readonly onGeometryChange?: (rect: ResizeRect) => void,
    private readonly onGeometryReset?: () => void,
    private readonly onCompare?: () => void,
  ) {
    this.element = document.createElement("div");
    this.element.className = css("reading");
    this.element.tabIndex = -1;
    this.element.setAttribute("role", "dialog");
    this.element.setAttribute("aria-modal", "false");
    this.element.dataset.expanded = "false";
    this.element.addEventListener("wheel", (event) => event.stopPropagation(), {
      passive: true,
    });
    this.element.addEventListener("pointerdown", (event) => event.stopPropagation());
    this.element.addEventListener("dblclick", (event) => event.stopPropagation());

    const header = document.createElement("div");
    header.className = css("readingHeader");
    header.tabIndex = 0;
    header.title = "Glisser pour déplacer — flèches pour déplacer, Maj+flèches pour redimensionner";
    header.addEventListener("pointerdown", (event) => this.startDrag(event));
    header.addEventListener("keydown", (event) => this.handleHeaderKey(event));
    header.addEventListener("dblclick", (event) => {
      const target = event.target;
      if (target instanceof HTMLElement && target.closest("button") !== null) return;
      event.preventDefault();
      event.stopPropagation();
      this.onGeometryReset?.();
    });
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

    this.compareButton = document.createElement("button");
    this.compareButton.type = "button";
    this.compareButton.className = css("expand");
    this.compareButton.textContent = "⇄";
    this.compareButton.hidden = true;
    this.compareButton.title = "Comparer avec un autre fichier";
    this.compareButton.setAttribute("aria-label", "Comparer avec un autre fichier");
    this.compareButton.addEventListener("click", (event) => {
      event.stopPropagation();
      this.onCompare?.();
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
      this.element.dataset.expanded = this.expanded ? "true" : "false";
      this.expandButton.textContent = this.expanded ? "⤡" : "⤢";
      this.expandButton.title = this.expanded ? "Réduire la lecture" : "Agrandir la lecture";
      this.expandButton.setAttribute(
        "aria-label",
        this.expanded ? "Réduire la lecture" : "Agrandir la lecture",
      );
      this.onLayoutChange?.();
    });
    const minimizeButton = document.createElement("button");
    minimizeButton.type = "button";
    minimizeButton.className = css("expand");
    minimizeButton.textContent = "-";
    minimizeButton.title = "Réduire la lecture";
    minimizeButton.setAttribute("aria-label", "Réduire la lecture");
    minimizeButton.addEventListener("click", (event) => {
      event.stopPropagation();
      this.onMinimize?.();
    });
    const fitButton = document.createElement("button");
    fitButton.type = "button";
    fitButton.className = css("expand");
    fitButton.textContent = "▣";
    fitButton.title = "Ajuster à la tuile";
    fitButton.setAttribute("aria-label", "Ajuster la lecture à la tuile");
    fitButton.addEventListener("click", (event) => {
      event.stopPropagation();
      this.onGeometryReset?.();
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
      this.compareButton,
      minimizeButton,
      fitButton,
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
    for (const handle of ["nw", "ne", "sw", "se"] as const) {
      const grip = document.createElement("div");
      grip.className = css("readingResize");
      grip.dataset.handle = handle;
      grip.title = "Redimensionner la lecture";
      grip.addEventListener("pointerdown", (event) => this.startResize(event, handle));
      this.element.append(grip);
    }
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

  private handleHeaderKey(event: KeyboardEvent): void {
    if (this.expanded || event.altKey || event.ctrlKey || event.metaKey) return;
    if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) return;
    const target = event.target;
    if (target instanceof HTMLElement && target.closest("button") !== null) return;
    const parent = this.element.parentElement;
    if (!parent) return;
    event.preventDefault();
    event.stopPropagation();
    const parentRect = parent.getBoundingClientRect();
    const bounds = { width: parentRect.width, height: parentRect.height };
    const startRect = this.element.getBoundingClientRect();
    const start: ResizeRect = {
      x: startRect.left - parentRect.left,
      y: startRect.top - parentRect.top,
      width: startRect.width,
      height: startRect.height,
    };
    const step = 10;
    const dx = event.key === "ArrowLeft" ? -step : event.key === "ArrowRight" ? step : 0;
    const dy = event.key === "ArrowUp" ? -step : event.key === "ArrowDown" ? step : 0;
    const rect = event.shiftKey
      ? resizeReadingRect(start, dx, dy, "se", bounds)
      : snapReadingRect(
          clampReadingRect(
            { x: start.x + dx, y: start.y + dy, width: start.width, height: start.height },
            bounds,
          ),
          bounds,
        );
    this.element.style.transform =
      `translate3d(${Math.round(rect.x)}px, ${Math.round(rect.y)}px, 0)`;
    this.element.style.width = rect.width + "px";
    this.element.style.height = rect.height + "px";
    this.onGeometryChange?.(rect);
  }

  private startDrag(event: PointerEvent): void {
    if (this.expanded || event.button !== 0) return;
    const target = event.target;
    if (
      target instanceof HTMLElement &&
      target.closest("button, a, input, textarea, select") !== null
    ) {
      return;
    }
    const parent = this.element.parentElement;
    if (!parent) return;
    event.preventDefault();
    event.stopPropagation();
    const parentRect = parent.getBoundingClientRect();
    const startRect = this.element.getBoundingClientRect();
    const start: ResizeRect = {
      x: startRect.left - parentRect.left,
      y: startRect.top - parentRect.top,
      width: startRect.width,
      height: startRect.height,
    };
    const startX = event.clientX;
    const startY = event.clientY;
    const header = event.currentTarget as HTMLElement;
    try {
      header.setPointerCapture(event.pointerId);
    } catch {
      // Synthetic pointers cannot be captured; window listeners still work.
    }
    this.element.style.userSelect = "none";
    const move = (moveEvent: PointerEvent): void => {
      moveEvent.preventDefault();
      const rect = snapReadingRect(
        clampReadingRect(
          {
            x: start.x + moveEvent.clientX - startX,
            y: start.y + moveEvent.clientY - startY,
            width: start.width,
            height: start.height,
          },
          { width: parentRect.width, height: parentRect.height },
        ),
        { width: parentRect.width, height: parentRect.height },
      );
      this.element.style.transform =
        `translate3d(${Math.round(rect.x)}px, ${Math.round(rect.y)}px, 0)`;
      this.onGeometryChange?.(rect);
    };
    const up = (): void => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      this.element.style.userSelect = "";
      try {
        header.releasePointerCapture(event.pointerId);
      } catch {
        // Capture may not exist for synthetic pointers.
      }
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  }

  private startResize(event: PointerEvent, handle: ResizeHandle): void {
    const parent = this.element.parentElement;
    if (!parent) return;
    event.preventDefault();
    event.stopPropagation();
    const parentRect = parent.getBoundingClientRect();
    const startRect = this.element.getBoundingClientRect();
    const start: ResizeRect = {
      x: startRect.left - parentRect.left,
      y: startRect.top - parentRect.top,
      width: startRect.width,
      height: startRect.height,
    };
    const startX = event.clientX;
    const startY = event.clientY;
    const grip = event.currentTarget as HTMLElement;
    try {
      grip.setPointerCapture(event.pointerId);
    } catch {
      // Synthetic pointers cannot be captured; window listeners still work.
    }
    this.element.style.userSelect = "none";
    const move = (moveEvent: PointerEvent): void => {
      moveEvent.preventDefault();
      const rect = resizeReadingRect(
        start,
        moveEvent.clientX - startX,
        moveEvent.clientY - startY,
        handle,
        { width: parentRect.width, height: parentRect.height },
      );
      this.element.style.transform =
        `translate3d(${Math.round(rect.x)}px, ${Math.round(rect.y)}px, 0)`;
      this.element.style.width = rect.width + "px";
      this.element.style.height = rect.height + "px";
      this.onGeometryChange?.(rect);
    };
    const up = (): void => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      this.element.style.userSelect = "";
      try {
        grip.releasePointerCapture(event.pointerId);
      } catch {
        // Capture may not exist for synthetic pointers.
      }
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  }

  setActive(active: boolean): void {
    this.element.dataset.active = active ? "true" : "false";
  }

  setCompareAvailable(available: boolean): void {
    this.compareButton.hidden = !available;
  }

  get currentFileId(): string {
    return this.fileId;
  }

  get isExpanded(): boolean {
    return this.expanded;
  }

  get isMounted(): boolean {
    return this.view !== null;
  }

  resetExpanded(): void {
    if (!this.expanded) return;
    this.expanded = false;
    this.element.dataset.expanded = "false";
    this.expandButton.textContent = "⤢";
    this.expandButton.title = "Agrandir la lecture";
    this.expandButton.setAttribute("aria-label", "Agrandir la lecture");
  }

  setLoadMoreHandler(handler: () => void): void {
    this.moreButton.onclick = (event) => {
      event.stopPropagation();
      handler();
    };
  }

  setLoading(file: FileNode): void {
    this.fileId = file.id;
    this.fileNode = file;
    this.suspendedText = null;
    this.statusText = "Lecture du fichier…";
    this.statusCanLoadMore = false;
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
    this.suspendedText = null;
    this.statusText = "";
    this.statusCanLoadMore = false;
    this.destroyView();
    this.bodyEl.replaceChildren(message(messageText));
    this.statusEl.textContent = "";
    this.moreButton.hidden = true;
  }

  setDocument(file: FileNode, content: string): void {
    this.element.setAttribute("aria-label", "Lecture de " + file.name);
    this.fileId = file.id;
    this.fileNode = file;
    this.suspendedText = null;
    this.suspendedSelection = null;
    this.suspendedScrollTop = 0;
    this.suspendedScrollLeft = 0;
    this.nameEl.textContent = file.name;
    this.pathEl.textContent = file.path;
    this.pathEl.title = file.path;
    this.badgeEl.textContent = file.language || "?";
    this.mountDocument(file, content);
  }

  private mountDocument(file: FileNode, content: string): EditorView | null {
    const hadFocus = this.element.contains(document.activeElement);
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
      // Read-only content still needs a keyboard-focusable scroll region so
      // PageUp/PageDown and arrow keys can move through long files.
      this.view.scrollDOM.tabIndex = 0;
      this.view.scrollDOM.setAttribute("role", "region");
      this.view.scrollDOM.setAttribute("aria-label", "Contenu de " + file.path);
    } catch {
      this.setMessage("Ce fichier ne peut pas être affiché dans la carte.");
      return null;
    }
    if (this.pendingLine) {
      this.revealLine(this.pendingLine);
      this.pendingLine = null;
    }
    if (hadFocus) this.view?.focus();
    return this.view;
  }

  append(content: string): void {
    const view = this.view;
    if (!view) {
      if (this.suspendedText !== null && content !== "") {
        this.suspendedText += content;
      }
      return;
    }
    if (content === "") return;
    const end = view.state.doc.length;
    view.dispatch({ changes: { from: end, insert: content } });
  }

  documentText(): string {
    return this.view?.state.doc.toString() ?? this.suspendedText ?? "";
  }

  lineCount(): number {
    if (this.view) return this.view.state.doc.lines;
    if (this.suspendedText === null || this.suspendedText === "") return 0;
    return this.suspendedText.split("\n").length;
  }

  /**
   * Releases the CodeMirror view (and its DOM/state) while keeping the text in
   * memory. Minimized windows use this to bound the number of live editors.
   */
  suspend(): void {
    if (!this.view) return;
    this.suspendedText = this.view.state.doc.toString();
    const selection = this.view.state.selection.main;
    this.suspendedSelection = { anchor: selection.anchor, head: selection.head };
    this.suspendedScrollTop = this.view.scrollDOM.scrollTop;
    this.suspendedScrollLeft = this.view.scrollDOM.scrollLeft;
    this.destroyView();
    this.bodyEl.replaceChildren();
  }

  /** Recreates the CodeMirror view from the text captured by `suspend`. */
  resume(): void {
    if (this.view || this.suspendedText === null || !this.fileNode) return;
    const text = this.suspendedText;
    const selection = this.suspendedSelection;
    const scrollTop = this.suspendedScrollTop;
    const scrollLeft = this.suspendedScrollLeft;
    this.suspendedText = null;
    this.suspendedSelection = null;
    this.suspendedScrollTop = 0;
    this.suspendedScrollLeft = 0;
    const view = this.mountDocument(this.fileNode, text);
    if (view) {
      if (selection) {
        const length = view.state.doc.length;
        view.dispatch({
          selection: {
            anchor: Math.min(selection.anchor, length),
            head: Math.min(selection.head, length),
          },
        });
      }
      view.scrollDOM.scrollTop = scrollTop;
      view.scrollDOM.scrollLeft = scrollLeft;
    }
    this.statusEl.textContent = this.statusText;
    this.moreButton.hidden = !this.statusCanLoadMore;
    this.moreButton.disabled = false;
    this.moreButton.textContent = "Charger la suite";
  }

  setStatus(text: string, canLoadMore: boolean): void {
    this.statusText = text;
    this.statusCanLoadMore = canLoadMore;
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
    if (!this.view && this.suspendedText !== null) this.resume();
    this.view?.focus();
  }

  release(): void {
    this.destroyView();
    this.fileId = "";
    this.fileNode = null;
    this.pendingLine = null;
    this.suspendedText = null;
    this.suspendedSelection = null;
    this.suspendedScrollTop = 0;
    this.suspendedScrollLeft = 0;
    this.statusText = "";
    this.statusCanLoadMore = false;
    this.bodyEl.replaceChildren();
    this.statusEl.textContent = "";
    this.moreButton.hidden = true;
  }

  destroy(): void {
    this.destroyView();
    this.fileNode = null;
    this.suspendedText = null;
    this.suspendedSelection = null;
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
