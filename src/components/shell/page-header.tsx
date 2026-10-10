export function PageHeader({ title, subtitle, eyebrow }: { title: string; subtitle?: string; eyebrow?: string }) {
  return (
    <header className="nova-rise mb-14">
      {eyebrow && <p className="eyebrow mb-4">{eyebrow}</p>}
      <h1 className="text-4xl font-light tracking-tight md:text-5xl">{title}</h1>
      {subtitle && <p className="mt-3 text-[15px] font-light text-muted">{subtitle}</p>}
    </header>
  );
}
