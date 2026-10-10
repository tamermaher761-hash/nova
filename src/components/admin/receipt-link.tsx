/* eslint-disable @next/next/no-img-element -- a private, admin-only image: it must not go through the public image optimizer */
/** The invoice photo of a payment request: a small thumbnail that opens the full image. */
export function ReceiptLink({ id, has }: { id: string; has: boolean }) {
  if (!has) return <span className="grid size-16 shrink-0 place-items-center rounded-xl border border-dashed border-line text-[10.5px] font-light text-faint">بدون صورة</span>;
  return (
    <a href={`/api/admin/receipt/${id}`} target="_blank" rel="noopener noreferrer" aria-label="افتح صورة الفاتورة" className="group block size-16 shrink-0 overflow-hidden rounded-xl border border-line transition-colors hover:border-accent/50">
      <img src={`/api/admin/receipt/${id}`} alt="الفاتورة" loading="lazy" className="size-full object-cover transition-transform duration-300 group-hover:scale-110" />
    </a>
  );
}
