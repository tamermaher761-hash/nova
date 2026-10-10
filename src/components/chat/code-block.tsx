"use client";

import { Children, isValidElement, useState, type ReactNode } from "react";
import { Check, Copy } from "lucide-react";
import { useT } from "@/lib/i18n/client";

const textOf = (node: ReactNode): string => (typeof node === "string" ? node : Array.isArray(node) ? node.map(textOf).join("") : isValidElement<{ children?: ReactNode }>(node) ? textOf(node.props.children) : "");

/** A code block with its language and a copy button. */
export function CodeBlock({ children }: { children: ReactNode }) {
  const t = useT();
  const [copied, setCopied] = useState(false);
  const code = Children.toArray(children)[0];
  const lang = isValidElement<{ className?: string }>(code) ? /language-([\w+-]+)/.exec(code.props.className ?? "")?.[1] : undefined;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(textOf(children).replace(/\n$/, ""));
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* blocked */
    }
  };
  return (
    <div className="nova-code my-4" dir="ltr">
      <header>
        <span>{lang ?? "code"}</span>
        <button type="button" onClick={copy} aria-label={t("نسخ الكود")} className="flex items-center gap-1.5 rounded-md px-2 py-1 text-faint transition-colors hover:text-foreground">
          {copied ? <Check className="size-3.5 text-accent" aria-hidden /> : <Copy className="size-3.5" aria-hidden />}
          {copied ? "copied" : "copy"}
        </button>
      </header>
      <pre className="nova-scroll overflow-x-auto p-4 text-left text-[13px] leading-6">{children}</pre>
    </div>
  );
}
