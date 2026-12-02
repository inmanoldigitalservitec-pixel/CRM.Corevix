import { calculateEstimateDiscountAmount } from "@/lib/estimate-pricing";
import { formatCurrencyAmount } from "@/lib/currency";
import { StatusBadge } from "@/components/ui/status-badge";

export type EstimateDetail = {
  number: number | null;
  title: string;
  status: string;
  currency: string | null;
  date_issued: string | null;
  expiry_date: string | null;
  subtotal: number | null;
  tax: number | null;
  total: number | null;
  discount_type: string | null;
  discount_value: number | null;
  adjustment: number | null;
  client_note: string | null;
  terms: string | null;
  notes: string | null;
  estimate_data?: Record<string, unknown> | null;
};

export type EstimateDetailItem = {
  id: string;
  item_name: string;
  description: string | null;
  quantity: number;
  rate: number;
  tax_name: string | null;
  tax_rate: number;
  amount: number;
  is_optional: boolean;
};

export type EstimateRecipient = {
  company_name?: string | null;
  contact_person?: string | null;
  first_name?: string | null;
  last_name?: string | null;
  email?: string | null;
  phone?: string | null;
  address?: string | null;
  city?: string | null;
  state?: string | null;
  country?: string | null;
  postal_code?: string | null;
  tax_id?: string | null;
};

type Field = { label: string; value: string | null | undefined };

function value(source: Record<string, unknown>, key: string) {
  const raw = source[key];
  return typeof raw === "string" && raw.trim() ? raw.trim() : null;
}

function address(...parts: Array<string | null | undefined>) {
  return (
    parts
      .map((part) => part?.trim())
      .filter(Boolean)
      .join(", ") || null
  );
}

function date(value: string | null | undefined) {
  return value ? new Date(`${value.slice(0, 10)}T12:00:00`).toLocaleDateString("es-DO") : null;
}

function FieldBlock({ fields }: { fields: Field[] }) {
  return (
    <dl className="mt-3 space-y-2 text-sm">
      {fields
        .filter((field) => field.value)
        .map((field) => (
          <div key={field.label} className="min-w-0">
            {field.label ? (
              <dt className="text-[11px] font-normal uppercase tracking-wide text-slate-500">
                {field.label}
              </dt>
            ) : null}
            <dd
              className={`${field.label ? "mt-0.5" : ""} whitespace-pre-wrap break-words font-normal text-slate-800`}
            >
              {field.value}
            </dd>
          </div>
        ))}
    </dl>
  );
}

function PartyBlock({ title, fields }: { title: string; fields: Field[] }) {
  return (
    <section className="min-w-0 border-b border-slate-100 pb-4">
      <h3 className="text-sm font-normal text-slate-950">{title}</h3>
      <FieldBlock fields={fields} />
    </section>
  );
}

export function EstimateDetailsView({
  estimate,
  items,
  recipient,
  dealName,
}: {
  estimate: EstimateDetail;
  items: EstimateDetailItem[];
  recipient: EstimateRecipient | null;
  dealName: string | null;
}) {
  const snapshot = estimate.estimate_data || {};
  const currency = estimate.currency || "USD";
  const money = (amount: number | null | undefined) =>
    formatCurrencyAmount(Number(amount || 0), currency);
  const discount = calculateEstimateDiscountAmount(
    Number(estimate.subtotal || 0),
    Number(estimate.tax || 0),
    estimate.discount_type || "none",
    estimate.discount_value,
    currency,
  );
  const recipientName =
    recipient?.contact_person ||
    [recipient?.first_name, recipient?.last_name].filter(Boolean).join(" ") ||
    value(snapshot, "recipientName") ||
    recipient?.company_name ||
    null;
  const issuerFields: Field[] = [
    { label: "Nombre", value: value(snapshot, "issuerName") },
    { label: "ID fiscal", value: value(snapshot, "issuerTaxId") },
    {
      label: "Registro mercantil",
      value: value(snapshot, "issuerCommercialRegistrationNumber"),
    },
    { label: "Correo", value: value(snapshot, "issuerEmail") },
    { label: "Teléfono", value: value(snapshot, "issuerPhone") },
    {
      label: "Dirección",
      value: address(
        value(snapshot, "issuerAddress"),
        value(snapshot, "issuerCity"),
        value(snapshot, "issuerCountry"),
      ),
    },
    { label: "Sitio web", value: value(snapshot, "issuerWebsite") },
  ];
  const clientFields: Field[] = [
    { label: "Nombre", value: recipientName },
    {
      label: "Empresa",
      value:
        recipient?.company_name && recipient.company_name !== recipientName
          ? recipient.company_name
          : null,
    },
    { label: "Correo", value: value(snapshot, "recipientEmail") || recipient?.email },
    { label: "Teléfono", value: value(snapshot, "recipientPhone") || recipient?.phone },
    { label: "ID fiscal", value: recipient?.tax_id },
    {
      label: "Dirección",
      value: address(
        value(snapshot, "recipientAddress") || recipient?.address,
        value(snapshot, "recipientCity") || recipient?.city,
        value(snapshot, "recipientState") || recipient?.state,
        value(snapshot, "recipientCountry") || recipient?.country,
        value(snapshot, "recipientZipCode") || recipient?.postal_code,
      ),
    },
  ];
  const summaryFields: Field[] = [
    { label: "Número", value: estimate.number ? `EST-${estimate.number}` : null },
    { label: "Cliente", value: recipient?.company_name || recipientName },
    { label: "Contacto", value: recipientName !== recipient?.company_name ? recipientName : null },
    { label: "Producto / servicio", value: items[0]?.item_name || null },
    { label: "Oportunidad", value: dealName },
    { label: "Fecha emitida", value: date(estimate.date_issued) },
    { label: "Válida hasta", value: date(estimate.expiry_date) },
  ];

  return (
    <div className="grid min-w-0 gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
      <div className="min-w-0 space-y-5 overflow-hidden">
        <section className="grid min-w-0 gap-4 border-b border-slate-100 pb-5 sm:grid-cols-[minmax(0,1fr)_auto]">
          <div className="min-w-0">
            <p className="text-[11px] uppercase tracking-wide text-slate-500">Cotización</p>
            <h2 className="mt-1 break-words text-2xl font-normal text-slate-950">
              EST-{estimate.number || "—"}
            </h2>
            <p className="mt-2 break-words text-sm text-slate-500">{estimate.title}</p>
          </div>
          <dl className="text-sm sm:text-right">
            <div>
              <dt className="text-slate-500">Emitida</dt>
              <dd>{date(estimate.date_issued) || "—"}</dd>
            </div>
            <div className="mt-1">
              <dt className="text-slate-500">Válida hasta</dt>
              <dd>{date(estimate.expiry_date) || "—"}</dd>
            </div>
          </dl>
        </section>
        <div className="grid gap-4 md:grid-cols-2">
          <PartyBlock title="Emisor" fields={issuerFields} />
          <PartyBlock title="Cliente" fields={clientFields} />
        </div>
        <section className="min-w-0 space-y-3 border-b border-slate-100 pb-5">
          <h3 className="text-sm font-normal text-slate-950">Detalle cotizado</h3>
          <div className="overflow-x-auto border-y border-slate-100">
            <div className="min-w-[620px]">
              <div className="grid grid-cols-[minmax(200px,1fr)_65px_100px_90px_110px] gap-3 border-b border-slate-100 py-2 text-[11px] uppercase tracking-wide text-slate-500">
                <span>Descripción</span>
                <span className="text-right">Cantidad</span>
                <span className="text-right">Precio</span>
                <span className="text-right">Impuesto</span>
                <span className="text-right">Total</span>
              </div>
              <div className="divide-y divide-slate-100">
                {items.map((item) => (
                  <div
                    key={item.id}
                    className="grid grid-cols-[minmax(200px,1fr)_65px_100px_90px_110px] gap-3 py-3 text-sm"
                  >
                    <div className="min-w-0 break-words">
                      <div className="text-slate-950">{item.item_name}</div>
                      {item.description ? (
                        <div className="text-slate-500">{item.description}</div>
                      ) : null}
                      {item.is_optional ? (
                        <div className="text-xs text-slate-500">Opcional</div>
                      ) : null}
                    </div>
                    <span className="text-right">
                      {Number(item.quantity || 0).toLocaleString("es-DO")}
                    </span>
                    <span className="text-right">{money(item.rate)}</span>
                    <span className="text-right">
                      {item.tax_name ? `${item.tax_name} · ` : ""}
                      {Number(item.tax_rate || 0)}%
                    </span>
                    <span className="text-right">{money(item.amount)}</span>
                  </div>
                ))}
              </div>
              {!items.length ? <p className="py-3 text-sm text-slate-500">Sin partidas.</p> : null}
            </div>
          </div>
        </section>
        <section className="ml-auto max-w-sm border-b border-slate-100 pb-5 text-sm">
          <div className="flex justify-between gap-4">
            <span className="text-slate-500">Subtotal</span>
            <span>{money(estimate.subtotal)}</span>
          </div>
          <div className="mt-2 flex justify-between gap-4">
            <span className="text-slate-500">Impuesto</span>
            <span>{money(estimate.tax)}</span>
          </div>
          <div className="mt-2 flex justify-between gap-4">
            <span className="text-slate-500">Descuento</span>
            <span>{money(discount)}</span>
          </div>
          {Number(estimate.adjustment || 0) !== 0 ? (
            <div className="mt-2 flex justify-between gap-4">
              <span className="text-slate-500">Ajuste</span>
              <span>{money(estimate.adjustment)}</span>
            </div>
          ) : null}
          <div className="mt-3 flex justify-between gap-4 border-t border-slate-200 pt-3 text-base">
            <span>Total</span>
            <span>{money(estimate.total)}</span>
          </div>
        </section>
        {estimate.client_note ? (
          <PartyBlock
            title="Nota para el cliente"
            fields={[{ label: "", value: estimate.client_note }]}
          />
        ) : null}
        {estimate.terms ? (
          <PartyBlock title="Condiciones" fields={[{ label: "", value: estimate.terms }]} />
        ) : null}
        {estimate.notes ? (
          <PartyBlock title="Notas internas" fields={[{ label: "", value: estimate.notes }]} />
        ) : null}
      </div>
      <aside className="min-w-0 space-y-5 overflow-hidden">
        <section className="flex items-start justify-between gap-4 border-b border-slate-100 pb-5">
          <div>
            <p className="text-[11px] uppercase tracking-wide text-slate-500">Estado</p>
            <div className="mt-2">
              <StatusBadge status={estimate.status} />
            </div>
          </div>
          <div className="text-right">
            <p className="text-[11px] uppercase tracking-wide text-slate-500">Total</p>
            <p className="mt-1 text-2xl text-slate-950">{money(estimate.total)}</p>
          </div>
        </section>
        <section className="border-b border-slate-100 pb-5">
          <FieldBlock fields={summaryFields} />
        </section>
        <section className="border-b border-slate-100 pb-5">
          <h3 className="text-sm text-slate-950">Artículos</h3>
          <div className="mt-3 divide-y divide-slate-100 border-y border-slate-100">
            {items.map((item) => (
              <div key={item.id} className="flex justify-between gap-3 py-3 text-sm">
                <span className="min-w-0 break-words">{item.item_name}</span>
                <span className="shrink-0 text-slate-500">
                  {Number(item.quantity || 0).toLocaleString("es-DO")}
                </span>
              </div>
            ))}
          </div>
        </section>
        <section className="border-b border-slate-100 pb-5 text-sm">
          <p className="text-[11px] uppercase tracking-wide text-slate-500">Totales</p>
          <div className="mt-3 flex justify-between">
            <span className="text-slate-500">Subtotal</span>
            <span>{money(estimate.subtotal)}</span>
          </div>
          <div className="mt-2 flex justify-between">
            <span className="text-slate-500">Impuesto</span>
            <span>{money(estimate.tax)}</span>
          </div>
          <div className="mt-2 flex justify-between">
            <span className="text-slate-500">Descuento</span>
            <span>{money(discount)}</span>
          </div>
          <div className="mt-3 flex justify-between border-t border-slate-200 pt-3">
            <span>Total</span>
            <span>{money(estimate.total)}</span>
          </div>
        </section>
      </aside>
    </div>
  );
}
