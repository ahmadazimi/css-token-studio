import type { ScopeSelectorRule, ScopedTokenUpdate } from "../core/types";
import { cssTailwindAdapter } from "./css-tailwind-adapter";

const CSS_FENCE_RE = /(~~~css\r?\n|```css\r?\n)([\s\S]*?)(\r?\n~~~|\r?\n```)/g;

/**
 * Surgically updates the fenced `tokens.css` block inside a Markdown design system doc
 * (such as `docs/DESIGN_SYSTEM.md`) without altering surrounding Markdown prose.
 */
export function syncMarkdownCssTokenBlock(
  markdown: string,
  updates: ScopedTokenUpdate[],
  selectorRules: ScopeSelectorRule[]
): { updatedMarkdown: string; matchedBlock: boolean } {
  let matchedBlock = false;
  CSS_FENCE_RE.lastIndex = 0;

  const updatedMarkdown = markdown.replace(
    CSS_FENCE_RE,
    (fullMatch, openFence: string, cssBody: string, closeFence: string) => {
      if (
        !matchedBlock &&
        (cssBody.includes("@theme") ||
          cssBody.includes(":root[data-brand=") ||
          (cssBody.includes(":root") && cssBody.includes("--")))
      ) {
        matchedBlock = true;
        const nextCss = cssTailwindAdapter.serialize(
          cssBody,
          updates,
          selectorRules
        );
        return `${openFence}${nextCss}${closeFence}`;
      }
      return fullMatch;
    }
  );

  return { updatedMarkdown, matchedBlock };
}
