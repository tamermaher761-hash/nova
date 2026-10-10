// Tailwind v4 through PostCSS (Next's built-in CSS pipeline).
// We used the @tailwindcss/turbopack loader before; it watched the whole project folder,
// including .next/dev/logs, which caused an endless rebuild → reload loop in dev.
const config = {
  plugins: { "@tailwindcss/postcss": {} },
};
export default config;
