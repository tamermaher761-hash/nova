/**
 * Smooth "typing" for streamed answers. The network delivers text in bursts; the screen reveals it at an even pace,
 * word by word, and never shows half a formula (a formula appears whole, or not yet).
 */
const PAIRS: [string, string][] = [
  ["\\(", "\\)"],
  ["\\[", "\\]"],
  ["$$", "$$"],
];

/** The visible part of `full` when `n` characters have been "typed". */
export function safeCut(full: string, n: number): string {
  if (n >= full.length) return full;
  // finish the current word
  const rest = full.slice(n).search(/\s/);
  let end = rest < 0 ? full.length : n + rest;
  // never cut inside a formula: reveal it whole if it is already complete in the buffer, otherwise hold back before it
  for (const [open, close] of PAIRS) {
    const head = full.slice(0, end);
    const at = head.lastIndexOf(open);
    if (at < 0) continue;
    const closedBefore = head.indexOf(close, at + open.length);
    if (closedBefore >= 0) continue;
    const closeAt = full.indexOf(close, at + open.length);
    end = closeAt >= 0 ? closeAt + close.length : at;
  }
  return full.slice(0, Math.max(0, end));
}

/** How many characters to add this tick: steady typing speed, speeding up when the buffer piles up (so we never lag far behind). */
export function nextCount(shown: number, total: number): number {
  if (shown >= total) return total;
  const backlog = total - shown;
  return Math.min(total, shown + Math.max(3, Math.ceil(backlog / 16)));
}
