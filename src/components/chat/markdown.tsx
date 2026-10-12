"use client";

import dynamic from "next/dynamic";
import { memo, type ReactNode } from "react";
import { withoutSuggestions } from "@/lib/suggestions";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { prepMath } from "./math";
import { useLocale } from "@/lib/i18n/client";
import { makeT, type T } from "@/lib/i18n/translate";
import type { Locale } from "@/lib/i18n/locales";
import { CodeBlock } from "./code-block";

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

/** Formulas are the only reason to load KaTeX (≈ 650 KB): it is fetched the first time an answer holds one, never for ordinary chat. */
const MathMarkdown = dynamic(() => import("./markdown-math"), { ssr: false });
const HAS_MATH = /\\\(|\\\[|\$\$|\$[^\s\d$]|\\begin\{/;

export const Markdown = memo(function Markdown({ text }: { text: string }) {
  const locale = useLocale();
  const clean = withoutSuggestions(text).replace(CITATION, "");
  const components = componentsFor(locale);
  return (
    <div className="nova-md">
      {HAS_MATH.test(clean) ? (
        <MathMarkdown text={prepMath(clean)} components={components} />
      ) : (
        <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
          {clean}
        </ReactMarkdown>
      )}
    </div>
  );
});
