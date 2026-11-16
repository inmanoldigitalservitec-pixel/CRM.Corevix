import { useEffect, useMemo, useState } from "react";
import { X } from "lucide-react";
import {
  SalesDocumentBuilder,
  type SalesDocumentBuilderForm,
  type SalesDocumentLineItem,
} from "@/components/sales/sales-document-builder";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ScrollArea } from "@/components/ui/scroll-area";
import { useAuth } from "@/hooks/use-auth";
import { useCompanyCurrencySettings } from "@/hooks/use-company-currency";
import { normalizeTaxRate, useCompanyTaxes } from "@/hooks/use-company-taxes";
import { supabase } from "@/integrations/supabase/client";
import {
  convertCurrencyAmount,
  normalizeCurrency,
  normalizeCurrencyAmount,
  normalizeCurrencyInput,
  type CurrencyCode,
} from "@/lib/currency";
import {
  calculateEstimateDiscountAmount,
  normalizeEstimateDiscountValue,
} from "@/lib/estimate-pricing";
import {
  ESTIMATE_STATUSES,
  ESTIMATE_STATUS_LABELS,
  type EstimateStatus,
} from "@/lib/estimates/status";
import { toast } from "sonner";

type Party = {
  id: string;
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
};
type Deal = { id: string; name: string; client_id: string | null; lead_id: string | null };
type Product = {
  id: string;
  name: string;
  description: string | null;
  base_price: number | null;
  currency: string | null;
  default_tax_id: string | null;
  default_tax_name: string | null;
  default_tax_rate: number | null;
};
const today = () => new Date().toISOString().slice(0, 10);
const afterWeek = () => new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
const number = (value: unknown) => (Number.isFinite(Number(value)) ? Number(value) : 0);
const blankLine = (currency: CurrencyCode): SalesDocumentLineItem => ({
  id: crypto.randomUUID(),
  productId: null,
  item: "",
  description: "",
  quantity: "1",
  rate: "",
  tax: "0",
  taxId: null,
  taxName: null,
  optional: false,
  documentCurrency: currency,
  originalCurrency: currency,
  originalRate: "",
  convertedRate: "",
  exchangeRate: 1,
});
const blankForm = (currency: CurrencyCode): SalesDocumentBuilderForm => ({
  title: "",
  documentDate: today(),
  validUntil: afterWeek(),
  clientId: null,
  leadId: null,
  dealId: null,
  productId: null,
  currency,
  status: "Draft",
  assignedTo: "",
  discountType: "none",
  discountValue: "",
  adjustmentValue: "",
  quantityMode: "qty",
  tags: "",
  allowComments: false,
  recipientName: "",
  recipientAddress: "",
  recipientCity: "",
  recipientState: "",
  recipientCountry: "",
  recipientZipCode: "",
  recipientEmail: "",
  recipientPhone: "",
  notes: "",
  terms: "",
});

export function EstimateCreatorDialog({
  open,
  onOpenChange,
  clientId,
  dealId,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  clientId?: string | null;
  dealId?: string | null;
  onCreated?: () => void;
}) {
  const { profile } = useAuth();
  const { settings } = useCompanyCurrencySettings();
  const { taxes, taxById, defaultTax } = useCompanyTaxes();
  const [form, setForm] = useState<SalesDocumentBuilderForm>(() =>
    blankForm(settings.baseCurrency),
  );
  const [lines, setLines] = useState<SalesDocumentLineItem[]>(() => [
    blankLine(settings.baseCurrency),
  ]);
  const [clients, setClients] = useState<Party[]>([]);
  const [leads, setLeads] = useState<Party[]>([]);
  const [deals, setDeals] = useState<Deal[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const clientById = useMemo(() => new Map(clients.map((item) => [item.id, item])), [clients]);
  const leadById = useMemo(() => new Map(leads.map((item) => [item.id, item])), [leads]);
  const dealById = useMemo(() => new Map(deals.map((item) => [item.id, item])), [deals]);
  const productById = useMemo(() => new Map(products.map((item) => [item.id, item])), [products]);

  useEffect(() => {
    if (!open || !profile?.company_id) return;
    let active = true;
    const currency = settings.baseCurrency;
    setForm(blankForm(currency));
    setLines([blankLine(currency)]);
    setLoading(true);
    const companyId = profile.company_id;
    void (async () => {
      const db = supabase as any;
      const [clientResult, leadResult, dealResult, productResult] = await Promise.all([
        db
          .from("clients")
          .select(
            "id,company_name,contact_person,email,phone,address,city,state,country,postal_code",
          )
          .eq("company_id", companyId)
          .order("company_name"),
        db
          .from("leads")
          .select(
            "id,company_name,first_name,last_name,email,phone,address,city,state,country,postal_code",
          )
          .eq("company_id", companyId)
          .order("created_at", { ascending: false }),
        db
          .from("deals")
          .select("id,name,client_id,lead_id")
          .eq("company_id", companyId)
          .order("updated_at", { ascending: false }),
        db
          .from("products")
          .select(
            "id,name,description,base_price,currency,default_tax_id,default_tax_name,default_tax_rate",
          )
          .eq("company_id", companyId)
          .order("name"),
      ]);
      if (!active) return;
      setLoading(false);
      const failure = [clientResult, leadResult, dealResult, productResult].find(
        (result) => result.error,
      )?.error;
      if (failure) {
        toast.error(failure.message);
        return;
      }
      const nextClients = (clientResult.data || []) as Party[];
      const nextLeads = (leadResult.data || []) as Party[];
      const nextDeals = (dealResult.data || []) as Deal[];
      setClients(nextClients);
      setLeads(nextLeads);
      setDeals(nextDeals);
      setProducts((productResult.data || []) as Product[]);
      const requestedDeal = dealId ? nextDeals.find((deal) => deal.id === dealId) : null;
      const selectedClient = clientId || requestedDeal?.client_id;
      const selectedLead = selectedClient ? null : requestedDeal?.lead_id;
      const party = selectedClient
        ? nextClients.find((item) => item.id === selectedClient)
        : nextLeads.find((item) => item.id === selectedLead);
      setForm((current) => ({
        ...current,
        clientId: selectedClient || null,
        leadId: selectedLead || null,
        dealId: requestedDeal?.id || null,
        recipientName:
          party?.company_name ||
          [party?.first_name, party?.last_name].filter(Boolean).join(" ") ||
          "",
        recipientAddress: party?.address || "",
        recipientCity: party?.city || "",
        recipientState: party?.state || "",
        recipientCountry: party?.country || "",
        recipientZipCode: party?.postal_code || "",
        recipientEmail: party?.email || "",
        recipientPhone: party?.phone || "",
      }));
      if (requestedDeal?.lead_id) {
        const { data: existingQuotes } = await db
          .from("estimates")
          .select("id")
          .eq("company_id", companyId)
          .eq("deal_id", requestedDeal.id)
          .limit(1);
        if (existingQuotes?.length || !active) return;
        const { data: interests } = await db
          .from("lead_products")
          .select("product_id,custom_name,custom_description,quantity")
          .eq("company_id", companyId)
          .eq("lead_id", requestedDeal.lead_id)
          .order("created_at", { ascending: true });
        if (!active || !interests?.length) return;
        const productMap = new Map(
          ((productResult.data || []) as Product[]).map((item) => [item.id, item]),
        );
        setLines(
          interests.map((interest: any) => {
            const product = productMap.get(interest.product_id);
            const base = product ? productLine(product, currency) : blankLine(currency);
            return {
              ...base,
              item: product?.name || interest.custom_name || "Producto de interés",
              description: product?.description || interest.custom_description || "",
              quantity: String(Math.max(1, number(interest.quantity))),
            };
          }),
        );
      }
    })();
    return () => {
      active = false;
    };
  }, [open, profile?.company_id, clientId, dealId, settings.baseCurrency]);

  const productLine = (product: Product, currency: CurrencyCode): SalesDocumentLineItem => {
    const originalCurrency = normalizeCurrency(product.currency || currency);
    const originalRate = normalizeCurrencyAmount(product.base_price, originalCurrency);
    const convertedRate = convertCurrencyAmount(
      originalRate,
      originalCurrency,
      currency,
      settings.usdToDopRate,
    );
    const tax =
      product.default_tax_id && product.default_tax_name
        ? {
            id: product.default_tax_id,
            name: product.default_tax_name,
            rate: normalizeTaxRate(product.default_tax_rate),
          }
        : defaultTax;
    return {
      ...blankLine(currency),
      productId: product.id,
      item: product.name,
      description: product.description || "",
      rate: String(convertedRate),
      tax: String(tax?.rate || 0),
      taxId: tax?.id || null,
      taxName: tax?.name || null,
      originalCurrency,
      originalRate: String(originalRate),
      convertedRate: String(convertedRate),
      exchangeRate: originalCurrency === currency ? 1 : settings.usdToDopRate,
      exchangeRateSource: settings.rateSource,
      exchangeRateUpdatedAt: settings.rateUpdatedAt,
    };
  };
  const fillParty = (value: { id: string; type: "client" | "lead" } | null) => {
    if (clientId) return;
    const party = value ? (value.type === "client" ? clientById : leadById).get(value.id) : null;
    setForm((current) => ({
      ...current,
      clientId: value?.type === "client" ? value.id : null,
      leadId: value?.type === "lead" ? value.id : null,
      dealId:
        current.dealId &&
        dealById.get(current.dealId)?.[value?.type === "lead" ? "lead_id" : "client_id"] ===
          value?.id
          ? current.dealId
          : null,
      recipientName:
        party?.company_name ||
        [party?.first_name, party?.last_name].filter(Boolean).join(" ") ||
        "",
      recipientAddress: party?.address || "",
      recipientCity: party?.city || "",
      recipientState: party?.state || "",
      recipientCountry: party?.country || "",
      recipientZipCode: party?.postal_code || "",
      recipientEmail: party?.email || "",
      recipientPhone: party?.phone || "",
    }));
  };
  const fillDeal = (id: string | null) => {
    const deal = id ? dealById.get(id) : null;
    if (!deal) {
      setForm((current) => ({ ...current, dealId: null }));
      return;
    }
    if (clientId && deal.client_id !== clientId) return;
    fillParty(
      deal.client_id
        ? { id: deal.client_id, type: "client" }
        : deal.lead_id
          ? { id: deal.lead_id, type: "lead" }
          : null,
    );
    setForm((current) => ({ ...current, dealId: deal.id }));
  };
  const lineTotals = useMemo(() => {
    const currency = normalizeCurrency(form.currency);
    const subtotal = lines.reduce(
      (sum, line) =>
        line.optional
          ? sum
          : sum + Math.max(1, number(line.quantity)) * normalizeCurrencyAmount(line.rate, currency),
      0,
    );
    const taxTotal = lines.reduce(
      (sum, line) =>
        line.optional
          ? sum
          : sum +
            normalizeCurrencyAmount(
              (Math.max(1, number(line.quantity)) *
                normalizeCurrencyAmount(line.rate, currency) *
                normalizeTaxRate(line.tax)) /
                100,
              currency,
            ),
      0,
    );
    const discount = calculateEstimateDiscountAmount(
      subtotal,
      taxTotal,
      form.discountType,
      form.discountValue,
      currency,
    );
    const adjustment = number(form.adjustmentValue);
    return {
      subtotal: normalizeCurrencyAmount(subtotal, currency),
      taxTotal: normalizeCurrencyAmount(taxTotal, currency),
      discount: normalizeCurrencyAmount(discount, currency),
      adjustment: normalizeCurrencyAmount(adjustment, currency),
      total: normalizeCurrencyAmount(
        Math.max(0, subtotal + taxTotal - discount + adjustment),
        currency,
      ),
    };
  }, [form, lines]);
  const save = async () => {
    if (!profile?.company_id || saving) return;
    if (!form.title.trim()) {
      toast.error("Agrega un título para la cotización.");
      return;
    }
    if (Boolean(form.clientId) === Boolean(form.leadId)) {
      toast.error("Selecciona un cliente o prospecto.");
      return;
    }
    if (clientId && form.clientId !== clientId) {
      toast.error("La cotización debe pertenecer a este cliente.");
      return;
    }
    if (
      (form.clientId && !clientById.has(form.clientId)) ||
      (form.leadId && !leadById.has(form.leadId))
    ) {
      toast.error("El destinatario seleccionado ya no está disponible.");
      return;
    }
    const currency = normalizeCurrency(form.currency);
    const cleanLines = lines
      .filter((line) => line.item.trim() || line.description.trim() || number(line.rate) > 0)
      .map((line) => ({ ...line, rate: normalizeCurrencyInput(line.rate, currency) || "0" }));
    if (!cleanLines.length) {
      toast.error("Agrega al menos un producto o línea.");
      return;
    }
    const subtotal = cleanLines.reduce(
      (sum, line) =>
        line.optional
          ? sum
          : sum + Math.max(1, number(line.quantity)) * normalizeCurrencyAmount(line.rate, currency),
      0,
    );
    const taxTotal = cleanLines.reduce(
      (sum, line) =>
        line.optional
          ? sum
          : sum +
            normalizeCurrencyAmount(
              (Math.max(1, number(line.quantity)) *
                normalizeCurrencyAmount(line.rate, currency) *
                normalizeTaxRate(line.tax)) /
                100,
              currency,
            ),
      0,
    );
    const discount = calculateEstimateDiscountAmount(
      subtotal,
      taxTotal,
      form.discountType,
      form.discountValue,
      currency,
    );
    const adjustment = number(form.adjustmentValue);
    const total = normalizeCurrencyAmount(
      Math.max(0, subtotal + taxTotal - discount + adjustment),
      currency,
    );
    const nextTotals = {
      subtotal: normalizeCurrencyAmount(subtotal, currency),
      taxTotal: normalizeCurrencyAmount(taxTotal, currency),
      discount: normalizeCurrencyAmount(discount, currency),
      adjustment: normalizeCurrencyAmount(adjustment, currency),
      total,
    };
    const base = settings.baseCurrency;
    const exchangeRate = currency === base ? 1 : settings.usdToDopRate;
    const firstTaxed = cleanLines.find((line) => line.taxId || number(line.tax) > 0);
    const payload = {
      company_id: profile.company_id,
      title: form.title.trim(),
      client_id: form.clientId,
      lead_id: form.leadId || null,
      deal_id: form.dealId || null,
      subtotal: nextTotals.subtotal,
      tax: nextTotals.taxTotal,
      total,
      status: "Draft",
      date_issued: form.documentDate,
      expiry_date: form.validUntil || null,
      notes: form.notes || null,
      currency,
      base_currency: base,
      exchange_rate: exchangeRate,
      exchange_rate_source: settings.rateSource,
      exchange_rate_updated_at: settings.rateUpdatedAt,
      subtotal_base: convertCurrencyAmount(nextTotals.subtotal, currency, base, exchangeRate),
      tax_base: convertCurrencyAmount(nextTotals.taxTotal, currency, base, exchangeRate),
      total_base: convertCurrencyAmount(total, currency, base, exchangeRate),
      tax_id: firstTaxed?.taxId || null,
      tax_name: firstTaxed?.taxName || null,
      tax_rate: firstTaxed ? number(firstTaxed.tax) : 0,
      tax_amount: nextTotals.taxTotal,
      tags: form.tags
        .split(",")
        .map((tag) => tag.trim())
        .filter(Boolean),
      discount_type: form.discountType || "none",
      discount_value: normalizeEstimateDiscountValue(
        subtotal,
        taxTotal,
        form.discountType,
        form.discountValue,
        currency,
      ),
      adjustment,
      quantity_mode: form.quantityMode || "qty",
      client_note: form.notes || null,
      terms: form.terms || null,
      estimate_data: {
        productId: form.productId,
        assignedTo: form.assignedTo,
        recipientName: form.recipientName,
        recipientAddress: form.recipientAddress,
        recipientCity: form.recipientCity,
        recipientState: form.recipientState,
        recipientCountry: form.recipientCountry,
        recipientZipCode: form.recipientZipCode,
        recipientEmail: form.recipientEmail,
        recipientPhone: form.recipientPhone,
        totals: nextTotals,
        currency,
      },
    };
    setSaving(true);
    const db = supabase as any;
    try {
      const { data: saved, error } = await db
        .from("estimates")
        .insert(payload)
        .select("id")
        .single();
      if (error || !saved) throw error || new Error("No se pudo guardar la cotización.");
      const rows = cleanLines.map((line, index) => {
        const quantity = Math.max(1, number(line.quantity));
        const rate = normalizeCurrencyAmount(line.rate, currency);
        const taxRate = normalizeTaxRate(line.tax);
        const taxAmount = line.optional
          ? 0
          : normalizeCurrencyAmount((quantity * rate * taxRate) / 100, currency);
        return {
          company_id: profile.company_id,
          estimate_id: saved.id,
          product_id: line.productId,
          item_name: line.item.trim() || "Ítem",
          description: line.description?.trim() || line.item.trim() || "Artículo",
          quantity,
          unit_type: form.quantityMode || "qty",
          rate,
          tax_rate: taxRate,
          tax_id: line.taxId || null,
          tax_name: line.taxName || null,
          tax_amount: taxAmount,
          is_optional: line.optional,
          sort_order: index,
          amount: line.optional
            ? 0
            : normalizeCurrencyAmount(quantity * rate + taxAmount, currency),
          document_currency: currency,
          original_currency: normalizeCurrency(line.originalCurrency || currency),
          original_rate: normalizeCurrencyAmount(
            line.originalRate || line.rate,
            line.originalCurrency || currency,
          ),
          converted_rate: rate,
          exchange_rate: line.exchangeRate || exchangeRate,
          exchange_rate_source: line.exchangeRateSource || settings.rateSource,
          exchange_rate_updated_at: line.exchangeRateUpdatedAt || settings.rateUpdatedAt,
        };
      });
      const { error: itemsError } = await db.from("estimate_items").insert(rows);
      if (itemsError) throw itemsError;
      toast.success("Cotización creada.");
      onOpenChange(false);
      onCreated?.();
    } catch (error: any) {
      toast.error(error?.message || "No se pudo guardar la cotización.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex h-[100dvh] w-screen max-w-none flex-col overflow-hidden rounded-none border-0 bg-slate-50 p-0 shadow-none [&>button]:hidden">
        <DialogHeader className="border-b border-slate-200 bg-white px-4 py-4 sm:px-8">
          <div className="flex items-center justify-between gap-4">
            <div>
              <DialogTitle className="text-2xl font-extrabold text-slate-950">
                Crear nueva cotización
              </DialogTitle>
              <p className="mt-1 text-sm font-semibold text-slate-500">
                Productos, impuestos y moneda quedan guardados como snapshot del documento.
              </p>
            </div>
            <Button variant="ghost" size="icon" onClick={() => onOpenChange(false)}>
              <X className="h-5 w-5" />
            </Button>
          </div>
        </DialogHeader>
        <ScrollArea className="min-h-0 flex-1">
          <div className="mx-auto max-w-[1600px] p-4 sm:p-8">
            {loading ? (
              <p className="text-sm text-slate-500">Cargando datos de la cotización...</p>
            ) : (
              <SalesDocumentBuilder
                mode="estimate"
                form={form}
                setForm={setForm}
                lineItems={lines}
                totals={lineTotals}
                statuses={ESTIMATE_STATUSES}
                hideStatus
                formatStatusLabel={(status) =>
                  ESTIMATE_STATUS_LABELS[status as EstimateStatus] || status
                }
                currentAssigneeName={profile?.full_name || profile?.user_id || "Responsable"}
                clientOptions={clients.map((client) => ({
                  value: client.id,
                  label: client.company_name || client.contact_person || "Cliente",
                }))}
                prospectOptions={leads.map((lead) => ({
                  value: lead.id,
                  label:
                    [lead.first_name, lead.last_name].filter(Boolean).join(" ") ||
                    lead.company_name ||
                    "Prospecto sin nombre",
                }))}
                dealOptions={deals
                  .filter((deal) => !clientId || deal.client_id === clientId)
                  .map((deal) => ({ value: deal.id, label: deal.name }))}
                productOptions={products.map((product) => ({
                  value: product.id,
                  label: product.name,
                }))}
                taxes={taxes}
                taxById={taxById}
                rateSource={settings.rateSource}
                rateUpdatedAt={settings.rateUpdatedAt}
                relatedLocked={Boolean(clientId)}
                onClientChange={(id) => fillParty(id ? { id, type: "client" } : null)}
                onRelatedChange={fillParty}
                onDealChange={fillDeal}
                onCurrencyChange={(next) => {
                  const currency = normalizeCurrency(next);
                  setForm((current) => ({ ...current, currency }));
                  setLines((current) =>
                    current.map((line) => {
                      const originalCurrency = normalizeCurrency(
                        line.originalCurrency || form.currency,
                      );
                      const originalRate = normalizeCurrencyAmount(
                        line.originalRate || line.rate,
                        originalCurrency,
                      );
                      const rate = convertCurrencyAmount(
                        originalRate,
                        originalCurrency,
                        currency,
                        settings.usdToDopRate,
                      );
                      return {
                        ...line,
                        rate: String(rate),
                        documentCurrency: currency,
                        originalCurrency,
                        originalRate: String(originalRate),
                        convertedRate: String(rate),
                        exchangeRate: originalCurrency === currency ? 1 : settings.usdToDopRate,
                        exchangeRateSource: settings.rateSource,
                        exchangeRateUpdatedAt: settings.rateUpdatedAt,
                      };
                    }),
                  );
                }}
                onProductChange={(id) => {
                  setForm((current) => ({ ...current, productId: id }));
                  if (id) {
                    const product = productById.get(id);
                    if (product)
                      setLines((current) => [
                        ...current.filter(
                          (line) => line.item || line.description || number(line.rate) > 0,
                        ),
                        productLine(product, normalizeCurrency(form.currency)),
                      ]);
                  }
                }}
                onAddProductLine={(id) => {
                  const product = productById.get(id);
                  if (product)
                    setLines((current) => [
                      ...current.filter(
                        (line) => line.item || line.description || number(line.rate) > 0,
                      ),
                      productLine(product, normalizeCurrency(form.currency)),
                    ]);
                }}
                onAddBlankLine={() =>
                  setLines((current) => [...current, blankLine(normalizeCurrency(form.currency))])
                }
                onLinePatch={(id, patch) =>
                  setLines((current) =>
                    current.map((line) => (line.id === id ? { ...line, ...patch } : line)),
                  )
                }
                onRemoveLine={(id) =>
                  setLines((current) =>
                    current.length <= 1
                      ? [blankLine(normalizeCurrency(form.currency))]
                      : current.filter((line) => line.id !== id),
                  )
                }
                normalizeMoneyInput={(value, currency) =>
                  normalizeCurrencyInput(value, currency || form.currency)
                }
              />
            )}
          </div>
        </ScrollArea>
        <div className="flex items-center justify-end gap-3 border-t border-slate-200 bg-white px-4 py-4 sm:px-8">
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button onClick={() => void save()} disabled={loading || saving}>
            {saving ? "Guardando..." : "Guardar cotización"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
