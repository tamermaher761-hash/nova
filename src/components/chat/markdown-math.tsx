"use client";

import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import "katex/dist/katex.min.css";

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

/** An answer with formulas: the same Markdown plus KaTeX. A separate file so ordinary chat never downloads KaTeX. */
export default function MathMarkdown({ text, components }: { text: string; components: Components }) {
  return (
    <ReactMarkdown remarkPlugins={[remarkGfm, [remarkMath, { singleDollarTextMath: false }]]} rehypePlugins={[[rehypeKatex, { throwOnError: false, strict: false }]]} components={components}>
      {text}
    </ReactMarkdown>
  );
}
