"use client";

import { memo, type ReactNode } from "react";
import { withoutSuggestions } from "@/lib/suggestions";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import "katex/dist/katex.min.css";
import { prepMath } from "./math";
import { useLocale } from "@/lib/i18n/client";
import { makeT, type T } from "@/lib/i18n/translate";
import type { Locale } from "@/lib/i18n/locales";
import { CodeBlock } from "./code-block";

// KaTeX logs one line per Arabic glyph it can't measure; Arabic is kept out of formulas (see math.ts) but stray cases are harmless.
if (typeof window !== "undefined" && !(console.warn as { quiet?: boolean }).quiet) {
  const warn = console.warn.bind(console);
  const quiet = (...a: unknown[]) => {
    if (typeof a[0] === "string" && a[0].startsWith("No character metrics")) return;
    warn(...a);
  };
  quiet.quiet = true;
  console.warn = quiet;
}

/** Lines that start with these emojis become highlighted lines: the final result, a key idea, a tip, a warning… (label shown small above). */
const CALLOUTS: [string, string, string][] = [
  ["✅", "result", "النتيجة"],
  ["📌", "key", "الفكرة الأساسية"],
  ["💡", "tip", "تلميح"],
  ["⚠️", "warn", "انتبه"],
  ["❗", "warn", "مهم"],
  ["🎯", "goal", "الهدف"],
  ["📝", "note", "ملاحظة"],
];
const LEADING_EMOJI = /^(?:✅|📌|💡|⚠️?|❗|🎯|📝)️?\s*/u;
const firstText = (children: ReactNode): string => {
  const first = Array.isArray(children) ? children[0] : children;
  return typeof first === "string" ? first.trimStart() : "";
};

// Hoisted: components defined inline would be new functions on every render, so React would rebuild every block on each typed word.
const buildComponents = (t: T): Components => ({
  p: ({ children }) => {
    const txt = firstText(children);
    const hit = CALLOUTS.find(([e]) => txt.startsWith(e));
    if (!hit) return <p>{children}</p>;
    // The marker emoji only classifies the line; it isn't shown (Oplex stays colourless — a violet hairline and a small label carry it).
    const rest = Array.isArray(children) ? [txt.replace(LEADING_EMOJI, ""), ...children.slice(1)] : txt.replace(LEADING_EMOJI, "");
    return (
      <div className={`nova-callout nova-callout-${hit[1]}`} data-label={t(hit[2])}>
        {rest}
      </div>
    );
  },
  a: ({ href, children }) => (
    <a href={href} target="_blank" rel="noopener noreferrer nofollow" className="text-accent underline decoration-accent/30 underline-offset-4 hover:decoration-accent">
      {children}
    </a>
  ),
  code: ({ className, children }) =>
    className ? (
      <code dir="ltr" className={className}>
        {children}
      </code>
    ) : (
      <code dir="auto" className="rounded bg-raised px-1.5 py-0.5 text-[0.9em]">
        {children}
      </code>
    ),
  pre: ({ children }) => <CodeBlock>{children}</CodeBlock>,
  table: ({ children }) => (
    <div className="nova-table nova-scroll my-5 overflow-x-auto">
      <table>{children}</table>
    </div>
  ),
});

/**
 * Assistant replies as quiet, well-set Markdown: lists, tables, code, quotes, and LaTeX math (KaTeX).
 * No raw HTML (react-markdown escapes it), links open in a new tab.
 */
const byLocale: Partial<Record<Locale, Components>> = {};
const componentsFor = (l: Locale) => (byLocale[l] ??= buildComponents(makeT(l)));

/** The web-search tool marks its sources inside the answer as 【1†L50-L66】: the model names the source in words, the marks are noise. */
const CITATION = /\s?【[^】]{0,40}】/g;

export const Markdown = memo(function Markdown({ text }: { text: string }) {
  const locale = useLocale();
  return (
    <div className="nova-md">
      <ReactMarkdown
        remarkPlugins={[remarkGfm, [remarkMath, { singleDollarTextMath: false }]]}
        rehypePlugins={[[rehypeKatex, { throwOnError: false, strict: false }]]}
        components={componentsFor(locale)}
      >
        {prepMath(withoutSuggestions(text).replace(CITATION, ""))}
      </ReactMarkdown>
    </div>
  );
});
