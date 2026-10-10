"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Check, ExternalLink, ImagePlus, RefreshCw, X } from "lucide-react";
import { shrinkImage, uploadImage } from "@/components/chat/images";
import { refreshBilling, useBilling } from "./billing-client";
import { useT } from "@/lib/i18n/client";

const input =
  "h-12 w-full rounded-xl border border-line bg-background/40 px-4 text-[15px] font-light outline-none transition-[border-color,box-shadow] focus:border-accent/50 focus:shadow-[0_0_0_4px_rgb(165_151_255/0.08)]";

/**
 * «I paid»: the customer pays on the owner's payment site, then comes back here with the invoice number and a photo of the invoice.
 * The owner looks at both in the admin page and activates it. Both are required — that is what makes a request checkable.
 */
export function PayButton({
  kind,
  label,
  className = "nova-cta px-7 py-3",
  children,
}: {
  kind: "PRO_MONTH" | "PACK_S" | "PACK_L";
  label: string;
  className?: string;
  children?: ReactNode;
}) {
  const t = useT();
  const router = useRouter();
  const billing = useBilling();
  const pay = billing?.pay;
  const [open, setOpen] = useState(false);
  const [reference, setReference] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pick = useRef<HTMLInputElement>(null);

  const preview = useMemo(
    () => (file ? URL.createObjectURL(file) : null),
    [file],
  );
  useEffect(
    () => () => void (preview && URL.revokeObjectURL(preview)),
    [preview],
  );

  const ready = reference.trim().length >= 3 && Boolean(file);

  const submit = async () => {
    if (!file || busy) return;
    setBusy(true);
    setError(null);
    try {
      const up = await uploadImage(await shrinkImage(file, 1800, 0.85));
      const r = await fetch("/api/billing/request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind,
          reference: reference.trim(),
          receiptId: up.id,
        }),
      });
      if (r.status === 409)
        return setError(t("عندك 3 طلبات مفتوحة. استنى لحد ما نراجعها."));
      if (!r.ok) return setError(t("صار خطأ. جرّب كمان مرة."));
      setDone(true);
      refreshBilling();
    } catch (e) {
      if (e instanceof Error && e.message === "401")
        return router.push("/sign-up");
      setError(t("ما انرفعت الصورة. جرّب صورة ثانية."));
    } finally {
      setBusy(false);
    }
  };
  const close = () => {
    setOpen(false);
    setDone(false);
    setError(null);
    setReference("");
    setFile(null);
  };

  return (
    <>
      <button
        type="button"
        onClick={() => (billing ? setOpen(true) : router.push("/sign-up"))}
        className={className}
      >
        {children ?? label}
      </button>
      {open && (
        <div
          className="nova-fade fixed inset-0 z-50 overflow-y-auto bg-black/70 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label={label}
          onClick={close}
        >
          {/* min-h-full + flex (not a centred grid): on a short screen the dialog scrolls from its top instead of being clipped at both ends */}
          <div className="flex min-h-full items-center justify-center p-4">
            <div
              className="nova-rise nova-panel relative w-full max-w-md bg-background p-5 shadow-[0_30px_100px_rgb(0_0_0/0.6)] sm:p-7"
              onClick={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                onClick={close}
                aria-label={t("إغلاق")}
                className="absolute end-4 top-4 grid size-8 place-items-center rounded-lg text-faint transition-colors hover:text-foreground"
              >
                <X className="size-4" aria-hidden />
              </button>
              {done ? (
                <div className="text-center">
                  <span
                    className="nova-badge nova-badge-lg mx-auto"
                    aria-hidden
                  >
                    <Check strokeWidth={1.6} />
                  </span>
                  <p className="mt-5 text-xl">{t("وصلنا طلبك")}</p>
                  <p className="mt-2 text-[14px] font-light leading-relaxed text-muted">
                    {t("منراجع الفاتورة ومنفعّلها (عادةً خلال ساعات). لما تتفعّل بتشوف PRO أو الرصيد بالأعلى.")}
                  </p>
                  {pay?.contact && (
                    <a
                      href={pay.contact}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mt-5 inline-block text-[13.5px] text-accent underline decoration-accent/30 underline-offset-4"
                    >
                      {t("تواصل معنا")}
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={close}
                    className="nova-cta-ghost mx-auto mt-6 block px-8 py-2.5 text-[14px]"
                  >
                    {t("تمام")}
                  </button>
                </div>
              ) : (
                <div>
                  <p className="text-xl">{label}</p>
                  <ol className="mt-4 space-y-4">
                    <li>
                      <p className="mb-2.5 text-[14px] font-light text-muted">
                        <span className="me-2 text-accent">1</span> {t("ادفع من موقعنا")}
                      </p>
                      {pay?.url ? (
                        <a
                          href={pay.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="nova-cta-ghost inline-flex items-center gap-2 px-6 py-2.5 text-[14px]"
                        >
                          {t("افتح صفحة الدفع")}{" "}
                          <ExternalLink className="size-[14px]" aria-hidden />
                        </a>
                      ) : (
                        <p className="text-[13.5px] font-light text-faint">
                          {t("رابط الدفع لسا ما انضاف. تواصل معنا.")}
                        </p>
                      )}
                      {pay?.instructions && (
                        <p className="mt-3 whitespace-pre-line text-[13px] font-light leading-relaxed text-muted">
                          {pay.instructions}
                        </p>
                      )}
                    </li>
                    <li>
                      <label className="block">
                        <span className="mb-2.5 block text-[14px] font-light text-muted">
                          <span className="me-2 text-accent">2</span> {t("رقم الفاتورة")}
                        </span>
                        <input
                          value={reference}
                          onChange={(e) => setReference(e.target.value)}
                          maxLength={80}
                          dir="ltr"
                          placeholder={t("مثلاً INV-10234")}
                          className={`${input} text-start`}
                        />
                      </label>
                    </li>
                    <li>
                      <p className="mb-2.5 text-[14px] font-light text-muted">
                        <span className="me-2 text-accent">3</span> {t("صورة الفاتورة")}
                      </p>
                      <input
                        ref={pick}
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        className="sr-only"
                        onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                        aria-label={t("صورة الفاتورة")}
                      />
                      {preview ? (
                        <div className="nova-rise flex items-center gap-4 rounded-xl border border-line bg-surface/50 p-3">
                          {/* eslint-disable-next-line @next/next/no-img-element -- a local preview of the chosen file */}
                          <img
                            src={preview}
                            alt={t("الفاتورة")}
                            className="size-16 rounded-lg object-cover"
                          />
                          <p className="min-w-0 flex-1 truncate text-[13px] font-light text-muted">
                            {file?.name}
                          </p>
                          <button
                            type="button"
                            onClick={() => pick.current?.click()}
                            aria-label={t("غيّر الصورة")}
                            className="grid size-9 place-items-center rounded-full border border-line text-muted transition-colors hover:text-foreground"
                          >
                            <RefreshCw className="size-[14px]" aria-hidden />
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => pick.current?.click()}
                          className="flex h-20 w-full flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-line-strong text-[13.5px] font-light text-muted transition-colors hover:border-accent/50 hover:text-foreground"
                        >
                          <ImagePlus
                            className="size-5"
                            strokeWidth={1.5}
                            aria-hidden
                          />{" "}
                          {t("اختار صورة أو لقطة شاشة")}
                        </button>
                      )}
                    </li>
                  </ol>
                  {error && (
                    <p role="alert" className="mt-4 text-sm text-danger">
                      {error}
                    </p>
                  )}
                  <button
                    type="button"
                    onClick={() => void submit()}
                    disabled={busy || !ready}
                    className="nova-cta mt-5 h-12 w-full disabled:opacity-50"
                  >
                    {busy ? t("لحظة…") : t("ابعت للمراجعة")}
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
