/**
 * Oplex as a cartoon: a glowing orb with big eyes that follow the pointer (the page sets --px / --py on an ancestor).
 *  - «charge»: the nervous one in the middle while the storm builds — worried eyebrows, a wobbly mouth, shaking harder with the lightning;
 *  - «final»: the winner, after the word is built — a crown drops on, a big grin, and the sunglasses slide down with a ding;
 *  - «sad»: the same winner when Pro has ended — the sunglasses slip off, the crown falls and clinks on the floor, the grin turns into
 *    a frown, the eyes fill up and he droops and goes grey.
 * The motion is all CSS (the .nova-mascot-* rules in globals.css), timed to pro-timeline.ts.
 */
export function ProMascot({ mode }: { mode: "charge" | "final" | "sad" }) {
  const final = mode === "final";
  const sad = mode === "sad";
  return (
    <svg viewBox="0 0 100 100" aria-hidden className={`nova-mascot is-${mode}`}>
      <defs>
        <radialGradient id={`body-${mode}`} cx="38%" cy="30%" r="80%">
          <stop offset="0" stopColor="#fff" />
          <stop offset="0.45" stopColor="#bccaff" />
          <stop offset="1" stopColor="#3d52ee" />
        </radialGradient>
        <linearGradient id={`crown-${mode}`} x1="0" x2="1" y1="0" y2="1">
          <stop offset="0" stopColor="#fff" />
          <stop offset="0.5" stopColor="#c4cfee" />
          <stop offset="1" stopColor="#8a93b3" />
        </linearGradient>
      </defs>

      <g className="nova-mascot-body">
        <circle cx="50" cy="55" r="34" fill={`url(#body-${mode})`} />
        <ellipse cx="38" cy="38" rx="11" ry="6" fill="#fff" opacity="0.5" transform="rotate(-28 38 38)" />

        <g className="nova-mascot-eyes">
          <ellipse cx="38" cy="52" rx="8.5" ry="9.5" fill="#fff" />
          <ellipse cx="62" cy="52" rx="8.5" ry="9.5" fill="#fff" />
          <g className="nova-mascot-pupils">
            <circle cx="38" cy="53" r="4.2" fill="#0f1330" />
            <circle cx="62" cy="53" r="4.2" fill="#0f1330" />
            <circle cx="36.6" cy="51.2" r="1.3" fill="#fff" />
            <circle cx="60.6" cy="51.2" r="1.3" fill="#fff" />
          </g>
        </g>

        {mode === "charge" && (
          <>
            <path className="nova-mascot-brow l" d="M29 40 L45 44" stroke="#0f1330" strokeWidth="2.6" strokeLinecap="round" fill="none" />
            <path className="nova-mascot-brow r" d="M71 40 L55 44" stroke="#0f1330" strokeWidth="2.6" strokeLinecap="round" fill="none" />
            <path className="nova-mascot-mouth-nervous" d="M38 72 q3 -4 6 0 t6 0 t6 0 t6 0" stroke="#0f1330" strokeWidth="2.6" strokeLinecap="round" fill="none" />
            <path className="nova-mascot-mouth-oh" d="M50 69 a4.5 5.5 0 1 0 0.01 0z" fill="#0f1330" />
            <path className="nova-mascot-sweat" d="M76 42 q-4 7 0 9 q4 -2 0 -9z" fill="#e8edff" opacity="0.9" />
          </>
        )}

        {(final || sad) && (
          <g className={sad ? "nova-mascot-grin" : undefined}>
            <path d="M36 68 Q50 80 64 68 Q50 72 36 68z" fill="#0f1330" />
            <path d="M40 70 Q50 77 60 70" fill="#fff" opacity="0.9" />
            <circle cx="30" cy="66" r="4" fill="#c3d0ff" opacity="0.55" />
            <circle cx="70" cy="66" r="4" fill="#c3d0ff" opacity="0.55" />
          </g>
        )}

        {sad && (
          <>
            <path className="nova-mascot-frown" d="M38 76 Q50 66 62 76" stroke="#0f1330" strokeWidth="3" strokeLinecap="round" fill="none" />
            <path className="nova-mascot-sadbrow" d="M28 44 L45 38" stroke="#0f1330" strokeWidth="2.6" strokeLinecap="round" fill="none" />
            <path className="nova-mascot-sadbrow" d="M72 44 L55 38" stroke="#0f1330" strokeWidth="2.6" strokeLinecap="round" fill="none" />
            <path className="nova-mascot-tear a" d="M33 61 q-4 8 0 10 q4 -2 0 -10z" fill="#eef2ff" />
            <path className="nova-mascot-tear b" d="M67 61 q-4 8 0 10 q4 -2 0 -10z" fill="#eef2ff" />
          </>
        )}
      </g>

      {(final || sad) && (
        <>
          <g className={sad ? "nova-mascot-crown-fall" : "nova-mascot-crown"}>
            <path d="M31 28 L36 12 L44 22 L50 8 L56 22 L64 12 L69 28 Z" fill={`url(#crown-${mode})`} stroke="#fff" strokeWidth="1" strokeLinejoin="round" />
            <rect x="31" y="28" width="38" height="5" rx="2" fill={`url(#crown-${mode})`} />
            <circle cx="50" cy="14" r="2.3" fill="#fff" />
            <circle cx="36" cy="16" r="1.7" fill="#fff" />
            <circle cx="64" cy="16" r="1.7" fill="#fff" />
          </g>
          <g className={sad ? "nova-mascot-shades-off" : "nova-mascot-shades"}>
            <rect x="26" y="45" width="21" height="14" rx="6" fill="#090c1c" />
            <rect x="53" y="45" width="21" height="14" rx="6" fill="#090c1c" />
            <rect x="46" y="49" width="8" height="3" fill="#090c1c" />
            <path d="M30 48 l7 0 l-4 6z" fill="#fff" opacity="0.28" />
            <path d="M57 48 l7 0 l-4 6z" fill="#fff" opacity="0.28" />
          </g>
          {final && <path className="nova-mascot-glint" d="M82 36 l2 -6 l2 6 l6 2 l-6 2 l-2 6 l-2 -6 l-6 -2z" fill="#fff" />}
        </>
      )}
    </svg>
  );
}
