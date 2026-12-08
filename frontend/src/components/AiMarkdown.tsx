import { useMemo, type ReactNode } from "react";
import { parseMarkdown, type MarkdownBlock } from "../features/ai/markdown";
import styles from "./AiMarkdown.module.css";

export function AiMarkdown(props: { readonly text: string }): ReactNode {
  const blocks = useMemo(() => parseMarkdown(props.text), [props.text]);
  if (blocks.length === 0) return null;
  return <div className={styles.markdown}>{blocks.map(renderBlock)}</div>;
}

function renderBlock(block: MarkdownBlock, index: number): ReactNode {
  switch (block.type) {
    case "heading": {
      const level = Math.min(4, Math.max(2, block.level));
      if (level === 2) return <h3 key={index}>{renderInline(block.text)}</h3>;
      if (level === 3) return <h4 key={index}>{renderInline(block.text)}</h4>;
      return <h5 key={index}>{renderInline(block.text)}</h5>;
    }
    case "paragraph":
      return <p key={index}>{renderInline(block.text)}</p>;
    case "list":
      if (block.ordered) {
        return (
          <ol key={index}>
            {block.items.map((item, itemIndex) => (
              <li key={itemIndex}>{renderInline(item)}</li>
            ))}
          </ol>
        );
      }
      return (
        <ul key={index}>
          {block.items.map((item, itemIndex) => (
            <li key={itemIndex}>{renderInline(item)}</li>
          ))}
        </ul>
      );
    case "code":
      return (
        <pre key={index}>
          <code>{block.text}</code>
        </pre>
      );
    case "quote":
      return <blockquote key={index}>{renderInline(block.text)}</blockquote>;
    default:
      return null;
  }
}

function renderInline(text: string): ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return parts.filter(Boolean).map((part, index) => {
    if (part.startsWith("**") && part.endsWith("**")) {
      return <strong key={index}>{part.slice(2, -2)}</strong>;
    }
    if (part.startsWith("`") && part.endsWith("`")) {
      return <code key={index}>{part.slice(1, -1)}</code>;
    }
    return <span key={index}>{part}</span>;
  });
}
