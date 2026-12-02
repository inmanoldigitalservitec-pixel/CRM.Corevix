import { Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatCurrencyAmount } from "@/lib/currency";
import { getInvoiceState } from "@/lib/invoices/invoice-state";
import { getInvoiceDisplayNumber, getInvoiceFiscalNumber } from "@/lib/invoices/invoice-number";

type InvoiceItem = {
  id?: string;
  description?: string | null;
  quantity?: number | string | null;
  unit_price?: number | string | null;
  total?: number | string | null;
};

type InvoiceData = {
  currency?: string;
  clientName?: string;
  clientCompany?: string;
  clientEmail?: string;
  clientPhone?: string;
  clientAddress?: string;
  clientTaxId?: string;
  issuerName?: string;
  issuerTaxId?: string;
  issuerEmail?: string;
  issuerPhone?: string;
  issuerAddress?: string;
  issuerWebsite?: string;
  issuerLogoUrl?: string;
  issuerCommercialRegistrationNumber?: string;
  relatedProposalNumber?: string;
  relatedProposalTitle?: string;
  productName?: string;
  fiscalNcf?: string;
  fiscalReceiptType?: "none" | "B01";
};

type Invoice = {
  id?: string;
  number?: string | null;
  status?: string | null;
  currency?: string | null;
  date_issued?: string | null;
  due_date?: string | null;
  subtotal?: number | string | null;
  tax?: number | string | null;
  discount?: number | string | null;
  total?: number | string | null;
  notes?: string | null;
  public_token?: string | null;
  invoice_data?: InvoiceData | null;
};

type PublicInvoiceViewProps = {
  invoice: Invoice;
  items: InvoiceItem[];
  financialBalance?: {
    outstandingBalance: number;
    completedAmount: number;
    validCredits: number;
  } | null;
  onPrint?: () => void;
};

export function PublicInvoiceView({
  invoice,
  items,
  financialBalance,
  onPrint,
}: PublicInvoiceViewProps) {
  const data =
    invoice?.invoice_data && typeof invoice.invoice_data === "object" ? invoice.invoice_data : {};
  const currency = clean(invoice.currency) || clean(data.currency) || "USD";
  const state = getInvoiceState(
    {
      status: invoice.status || "Draft",
      due_date: invoice.due_date,
      total: invoice.total,
    },
    financialBalance,
    new Date().toISOString().slice(0, 10),
  );
  const documentLabel = getStatusInfo(state.documentStatus).label;
  const collectionLabel =
    state.documentStatus !== "Sent"
      ? "No aplica"
      : !financialBalance
        ? "No disponible"
        : state.collectionStatus === "Overdue" && state.hasPartialPayment
          ? "Vencida · pago parcial"
          : getStatusInfo(state.collectionStatus).label;
  const isDraft = state.documentStatus === "Draft";
  const publicNote = clean(invoice.notes);

  const clientName = clean(data.clientCompany) || clean(data.clientName) || "Cliente";
  const clientLines = [
    clean(data.clientName) && clean(data.clientName) !== clientName ? clean(data.clientName) : "",
    clean(data.clientAddress),
    clean(data.clientEmail),
    clean(data.clientPhone),
    clean(data.clientTaxId) ? `RNC / ID: ${clean(data.clientTaxId)}` : "",
  ].filter(Boolean);

  const issuerName = clean(data.issuerName) || "Corevix";
  const issuerLines = [
    issuerName,
    clean(data.issuerAddress) || "Santo Domingo, Republica Dominicana",
    clean(data.issuerEmail),
    clean(data.issuerPhone),
    clean(data.issuerTaxId) ? `RNC / ID: ${clean(data.issuerTaxId)}` : "",
    clean(data.issuerCommercialRegistrationNumber)
      ? `Registro mercantil: ${clean(data.issuerCommercialRegistrationNumber)}`
      : "",
  ].filter(Boolean);

  const fallbackItem = clean(data.productName) || clean(data.relatedProposalTitle) || "Servicio";
  const visibleItems = items.length
    ? items
    : [
        {
          description: fallbackItem,
          quantity: 1,
          unit_price: invoice.total || 0,
          total: invoice.total || 0,
        },
      ];

  const subtotal = Number(invoice.subtotal ?? invoice.total ?? 0);
  const tax = Number(invoice.tax || 0);
  const discount = Number(invoice.discount || 0);
  const total = Number(invoice.total || subtotal + tax - discount);

  return (
    <main className="min-h-screen min-w-0 bg-[#eef1f6] px-3 py-4 text-slate-950 sm:px-4 sm:py-6 print:bg-white print:p-0">
      <style>{`
        @page { size: letter; margin: 0; }
        @media print {
          html, body { background: #fff !important; }
          .invoice-print-toolbar { display: none !important; }
          .invoice-letter-page { box-shadow: none !important; margin: 0 !important; }
        }
      `}</style>

      <div className="invoice-print-toolbar sticky top-3 z-20 mx-auto mb-4 flex w-full min-w-0 max-w-[8.5in] flex-wrap items-center justify-end gap-2 rounded-full border border-slate-200 bg-white/95 px-3 py-2 shadow-sm backdrop-blur">
        <Button
          type="button"
          variant="outline"
          className="h-9 rounded-full border-slate-200 bg-white shadow-none"
          onClick={onPrint || (() => window.print())}
        >
          <Printer className="h-4 w-4" />
          Exportar PDF
        </Button>
      </div>

      <article className="invoice-letter-page mx-auto flex min-h-[11in] w-full min-w-0 max-w-[8.5in] flex-col bg-white px-4 py-6 shadow-[0_24px_70px_rgba(15,23,42,0.18)] sm:px-[0.62in] sm:py-[0.58in] print:h-[11in] print:w-[8.5in] print:max-w-none print:px-[0.62in] print:py-[0.58in]">
        <header className="grid min-w-0 grid-cols-1 gap-6 sm:grid-cols-[minmax(0,1fr)_auto] sm:gap-8">
          <div>
            <div className="flex items-center gap-3">
              <div>
                <div className="break-words text-2xl font-semibold leading-none tracking-normal text-[#1d62f9]">
                  {issuerName}
                </div>
                <div className="mt-1 text-[12px] font-semibold uppercase tracking-[0.18em] text-slate-500">
                  Facturación comercial
                </div>
              </div>
            </div>

            <div className="mt-8 text-[12px] leading-5 text-slate-600">
              <div className="font-semibold text-slate-950">Emitido por</div>
              {issuerLines.map((line) => (
                <div key={line}>{line}</div>
              ))}
            </div>
          </div>

          <div className="min-w-0 text-left sm:text-right">
            <h1 className="text-3xl font-bold uppercase leading-none tracking-normal text-[#1d62f9] sm:text-[34px]">
              Factura
            </h1>
            <div className="mt-2 text-sm font-semibold text-slate-700">
              {formatDate(invoice.date_issued)}
            </div>
            <div className="mt-8 text-[12px] leading-5 text-slate-600">
              <div className="font-semibold uppercase tracking-wide text-slate-500">Para</div>
              <div className="font-semibold text-slate-950">{clientName}</div>
              {clientLines.map((line) => (
                <div key={line}>{line}</div>
              ))}
            </div>
          </div>
        </header>

        <section className="mt-8 grid min-w-0 grid-cols-1 gap-3 border-y border-slate-200 py-4 text-[12px] sm:mt-10 sm:grid-cols-4 sm:gap-6">
          <InvoiceMeta label={getInvoiceFiscalNumber(invoice) ? "NCF" : "Factura"} value={getInvoiceDisplayNumber(invoice)} />
          <InvoiceMeta label="Documento" value={documentLabel} />
          <InvoiceMeta label="Cobro" value={collectionLabel} />
          <InvoiceMeta label="Vencimiento" value={formatDate(invoice.due_date)} />
        </section>

        <section className="mt-8">
          <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto_auto_auto] gap-2 bg-[#1d62f9] px-2 py-3 text-[10px] font-semibold text-white sm:grid-cols-[minmax(0,1fr)_1.1in_0.75in_1.25in] sm:px-5 sm:text-[12px]">
            <div className="min-w-0">Descripción</div>
            <div className="text-right">Precio unitario</div>
            <div className="text-center">Cant.</div>
            <div className="text-right">Total</div>
          </div>

          <div>
            {visibleItems.slice(0, 6).map((item, index) => {
              const description = clean(item.description) || "Servicio";
              const title = getFirstItemTitle(description);
              const details = getItemDescription(description);
              const quantity = Number(item.quantity || 1);
              const unitPrice = Number(item.unit_price || item.total || 0);
              const rowTotal = Number(item.total || unitPrice * quantity || 0);

              return (
                <div
                  key={item.id || `${description}-${index}`}
                  className="grid min-h-[0.68in] min-w-0 grid-cols-[minmax(0,1fr)_auto_auto_auto] items-start gap-2 border-b border-slate-300 px-2 py-4 text-[10px] sm:grid-cols-[minmax(0,1fr)_1.1in_0.75in_1.25in] sm:px-5 sm:text-[12px]"
                >
                  <div className="min-w-0 pr-1 sm:pr-6">
                    <div className="break-words font-bold text-slate-950">{title}</div>
                    {details ? (
                      <div className="mt-1 line-clamp-2 text-[10px] leading-4 text-slate-500">
                        {details}
                      </div>
                    ) : null}
                  </div>
                  <div className="text-right font-semibold">{formatMoney(unitPrice, currency)}</div>
                  <div className="text-center font-semibold">{quantity}</div>
                  <div className="text-right font-semibold">{formatMoney(rowTotal, currency)}</div>
                </div>
              );
            })}
          </div>
        </section>

        <section className="mt-8 grid min-w-0 grid-cols-1 gap-6 sm:grid-cols-[minmax(0,1fr)_2.45in] sm:gap-10">
          {publicNote ? (
            <div className="text-[11px] leading-5 text-slate-600">
              <div className="mb-2 font-bold text-slate-950">Nota</div>
              <p className="m-0 whitespace-pre-wrap">{publicNote}</p>
            </div>
          ) : (
            <div aria-hidden="true" className="hidden sm:block" />
          )}

          <div className="text-[12px]">
            <SummaryLine label="Subtotal" value={formatMoney(subtotal, currency)} accent />
            <SummaryLine label="Impuestos" value={formatMoney(tax, currency)} />
            <SummaryLine label="Descuento" value={formatMoney(discount, currency)} />
            <div className="mt-4 flex items-center justify-between bg-[#1d62f9] px-5 py-4 text-white">
              <span className="text-[15px] font-bold uppercase">
                {isDraft ? "Total del borrador" : "Total factura"}
              </span>
              <span className="text-[18px] font-bold">{formatMoney(total, currency)}</span>
            </div>
            {!isDraft && financialBalance ? (
              <div className="mt-2 flex items-center justify-between text-slate-700">
                <span>Saldo pendiente</span>
                <span className="font-semibold">
                  {formatMoney(financialBalance.outstandingBalance, currency)}
                </span>
              </div>
            ) : null}
          </div>
        </section>

        <div className="mt-auto">
          <div className="flex flex-col gap-4 border-t border-slate-200 pt-5 sm:flex-row sm:items-end sm:justify-between">
            <div className="text-[15px] font-bold text-[#1d62f9]">Gracias por su confianza</div>
            <img
              src={clean(data.issuerLogoUrl) || "/imagotipo_corevix.svg"}
              alt={`Logo de ${issuerName}`}
              className="max-h-14 max-w-40 self-start object-contain sm:self-end"
            />
          </div>
        </div>
      </article>
    </main>
  );
}

function InvoiceMeta({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-500">
        {label}
      </div>
      <div className="mt-1 font-semibold text-slate-950">{value}</div>
    </div>
  );
}

function SummaryLine({
  label,
  value,
  accent = false,
}: {
  label: string;
  value: string;
  accent?: boolean;
}) {
  return (
    <div className="flex justify-between border-b border-slate-200 py-2">
      <span className={accent ? "font-semibold uppercase text-[#1d62f9]" : "font-semibold"}>
        {label}
      </span>
      <span className="font-bold">{value}</span>
    </div>
  );
}

function clean(value: unknown) {
  return String(value || "").trim();
}

function formatDate(value?: string | null) {
  if (!value) return "—";
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  const date = match
    ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
    : new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return new Intl.DateTimeFormat("es-DO", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(date);
}

function formatMoney(value: number | string | null | undefined, currency = "USD") {
  return formatCurrencyAmount(value, currency);
}

function getFirstItemTitle(description?: string | null) {
  const text = clean(description);
  if (!text) return "Servicio";
  const [title] = text.split(" - ");
  return clean(title) || text;
}

function getItemDescription(description?: string | null) {
  const text = clean(description);
  if (!text.includes(" - ")) return "";
  const parts = text.split(" - ");
  return parts.slice(1).join(" - ").trim();
}

function getStatusInfo(status?: string | null) {
  const normalized = clean(status).toLowerCase();
  if (normalized === "draft") return { label: "Borrador" };
  if (normalized === "paid") return { label: "Pagada" };
  if (normalized === "partially paid") return { label: "Parcialmente pagada" };
  if (normalized === "pending") return { label: "Pendiente" };
  if (normalized === "overdue") return { label: "Vencida" };
  if (normalized === "cancelled" || normalized === "canceled") return { label: "Cancelada" };
  if (normalized === "sent") return { label: "Enviada" };
  return { label: "Pendiente" };
}
