import type { Extension } from "@codemirror/state";
import type { Language } from "@codemirror/language";
import { StreamLanguage } from "@codemirror/language";
import { javascript } from "@codemirror/lang-javascript";
import { json } from "@codemirror/lang-json";
import { python } from "@codemirror/lang-python";
import { html } from "@codemirror/lang-html";
import { css } from "@codemirror/lang-css";
import { markdown } from "@codemirror/lang-markdown";
import { sql } from "@codemirror/lang-sql";
import { php } from "@codemirror/lang-php";
import { go } from "@codemirror/legacy-modes/mode/go";
import { c, cpp, csharp, java } from "@codemirror/legacy-modes/mode/clike";
import { rust } from "@codemirror/legacy-modes/mode/rust";
import { powerShell } from "@codemirror/legacy-modes/mode/powershell";
import { shell } from "@codemirror/legacy-modes/mode/shell";
import { yaml } from "@codemirror/legacy-modes/mode/yaml";

export interface LanguageSource {
  readonly language?: string;
  readonly extension?: string;
}

const cache = new Map<string, Extension>();
const languages = new Map<string, Language>();

function keyOf(file: LanguageSource): string {
  return (file.language ?? "") + "|" + (file.extension ?? "");
}

function build(file: LanguageSource): { extension: Extension; language: Language | null } {
  const language = file.language;
  const support = (() => {
    if (language === "TypeScript") return javascript({ typescript: true, jsx: file.extension === ".tsx" });
    if (language === "JavaScript") return javascript({ jsx: file.extension === ".jsx" });
    if (language === "Python") return python();
    if (language === "PHP") return php();
    if (language === "JSON") return json();
    if (language === "HTML") return html();
    if (language === "CSS") return css();
    if (language === "Markdown") return markdown();
    if (language === "SQL") return sql();
    return null;
  })();
  if (support) return { extension: support, language: support.language };
  const stream = (() => {
    switch (language) {
      case "Go":
        return StreamLanguage.define(go);
      case "C#":
        return StreamLanguage.define(csharp);
      case "Java":
        return StreamLanguage.define(java);
      case "Rust":
        return StreamLanguage.define(rust);
      case "C++":
        return StreamLanguage.define(cpp);
      case "C":
        return StreamLanguage.define(c);
      case "PowerShell":
        return StreamLanguage.define(powerShell);
      case "Shell":
        return StreamLanguage.define(shell);
      case "YAML":
        return StreamLanguage.define(yaml);
      default:
        return null;
    }
  })();
  if (stream) return { extension: stream, language: stream };
  return { extension: [], language: null };
}

/** CodeMirror extension for a file (language support or legacy mode). */
export function languageExtension(file: LanguageSource): Extension {
  const key = keyOf(file);
  const cached = cache.get(key);
  if (cached) return cached;
  const built = build(file);
  cache.set(key, built.extension);
  if (built.language) languages.set(key, built.language);
  return built.extension;
}

/**
 * Lezer language used for static highlighting without an EditorView. Returns
 * null for unsupported kinds so callers can fall back to plain text.
 */
export function languageObject(file: LanguageSource): Language | null {
  const key = keyOf(file);
  if (languages.has(key)) return languages.get(key) ?? null;
  const built = build(file);
  cache.set(key, built.extension);
  if (built.language) languages.set(key, built.language);
  return built.language;
}