import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { Receipt } from "lucide-react";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { InlineStatusSelect } from "@/components/crm/inline-status-select";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Select, SelectContent, SelectItem, SelectValue } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { toast } from "sonner";
import { PageHeader } from "@/components/crm/page-header";
import { EmptyState } from "@/components/crm/empty-state";
import { DataCard } from "@/components/crm/data-card";
import { GlobalKpiStrip } from "@/components/crm/global-kpi-strip";
import { LoadingTable as LoadingState } from "@/components/crm/loading-state";
import { CrmDetailLineButton, CrmDetailSelectTrigger } from "@/components/crm/crm-detail-layout";
import { useAuth } from "@/hooks/use-auth";
import { useCompanyCurrencySettings } from "@/hooks/use-company-currency";
import { useCompanyTaxes } from "@/hooks/use-company-taxes";
import { useCrud } from "@/hooks/use-crud";
import { usePermissions } from "@/hooks/use-permissions";
import { supabase } from "@/integrations/supabase/client";
import { isPaidInvoiceStatus } from "@/lib/crm/status";
import { createAttentionNotification } from "@/lib/crm/attention-notifications";
import { resolveInvoiceProjectRelations } from "@/lib/projects/project-relations";
import { InvoiceActionsMenu } from "@/components/invoices/invoice-actions-menu";
import { InvoiceWorkspaceDialog } from "@/components/invoices/invoice-workspace-dialog";
import {
  type InvoiceEditorDraft,
  type InvoicePaymentFeedback,
} from "@/components/invoices/invoice-editor";
import { InvoiceMobileCard } from "@/components/invoices/invoice-mobile-card";
import {
  PaymentFormDialog,
  type PaymentFormCreatedResult,
  type PaymentFormInitialValues,
} from "@/components/payments/payment-form-dialog";
import { loadInvoicePaymentBalance } from "@/lib/payments/invoice-payment-balance";
import { getInvoiceState } from "@/lib/invoices/invoice-state";
import { getInvoiceDisplayNumber, getInvoiceFiscalNumber } from "@/lib/invoices/invoice-number";
import { DRAFT_INVOICE_PAYMENT_MESSAGE } from "@/lib/payments/invoice-payment-policy";
import type { InvoiceActivityEvent } from "@/components/invoices/invoice-activity";
import type { InvoiceDetailItem } from "@/components/invoices/invoice-items-view";
import {
  formatInvoiceDate,
  formatInvoiceDueDate,
  formatInvoiceMoney,
  getInvoiceBalance,
  getInvoiceCurrency,
  getInvoicePrimaryAction,
  isInvoiceCancelled,
  isInvoiceDraft,
  isoToday,
  matchesAmountFilter,
  matchesDueFilter,
  mergeAddressParts,
  type InvoiceAmountFilter,
  type InvoiceDueFilter,
  type InvoiceOperationalFilter,
} from "@/components/invoices/invoice-utils";
import { convertCurrencyAmount, convertToBaseCurrency } from "@/lib/currency";

export const Route = createFileRoute("/invoices")({
  validateSearch: (search: Record<string, unknown>): { invoiceId?: string } => ({
    invoiceId: typeof search.invoiceId === "string" ? search.invoiceId : undefined,
  }),
  component: InvoicesPage,
  head: () => ({ meta: [{ title: "Facturas — Corevix CRM" }] }),
});

const INVOICE_DOCUMENT_STATUSES = ["Draft", "Sent", "Cancelled"];
const INVOICE_STATUS_LABELS: Record<string, string> = {
  Draft: "Borrador",
  Sent: "Enviada",
  Paid: "Pagada",
  Overdue: "Vencida",
  Cancelled: "Cancelada",
};
type DrawerMode = "view" | "create" | "edit";

interface Invoice {
  id: string;
  company_id: string;
  number: string;
  client_id: string | null;
  proposal_id?: string | null;
  estimate_id?: string | null;
  product_id?: string | null;
  subtotal: number;
  tax: number | null;
  discount: number | null;
  total: number;
  currency?: string | null;
  base_currency?: string | null;
  total_base?: number | null;
  exchange_rate?: number | null;
  status: string;
  notes: string | null;
  date_issued: string;
  due_date: string;
  created_at: string;
  updated_at?: string | null;

  public_token?: string | null;
  payment_link?: string | null;
  paid_at?: string | null;
  sent_at?: string | null;
  viewed_at?: string | null;
  created_by?: string | null;

  invoice_data?: any | null;
}

type ProposalLite = {
  id: string;
  number: string | null;
  title: string | null;
  currency?: string | null;
};

type ProductLite = { id: string; name: string | null; currency?: string | null };
type ClientLite = {
  id: string;
  company_name: string;
  contact_person: string | null;
  email?: string | null;
  phone?: string | null;
  address?: string | null;
  city?: string | null;
  country?: string | null;
  tax_id?: string | null;
};

type InvoiceKpiTone = "neutral" | "success" | "warning" | "danger";

function invoiceKpiToneClass(tone: InvoiceKpiTone) {
  if (tone === "success") return "text-emerald-600";
  if (tone === "warning") return "text-orange-500";
  if (tone === "danger") return "text-rose-600";
  return "text-slate-950";
}

function InvoiceKpi({
  label,
  value,
  tone = "neutral",
  active,
  onClick,
}: {
  label: string;
  value: string;
  tone?: InvoiceKpiTone;
  active?: boolean;
  onClick?: () => void;
}) {
  const content = (
    <>
      <div className="text-xs font-normal uppercase text-slate-500">{label}</div>
      <div className={`mt-1 truncate text-2xl font-normal ${invoiceKpiToneClass(tone)}`}>
        {value}
      </div>
    </>
  );

  if (onClick) {
    return (
      <button
        type="button"
        className={`border-b bg-white pb-4 text-left transition hover:border-slate-300 ${
          active ? "border-slate-950" : "border-slate-100"
        }`}
        onClick={onClick}
      >
        {content}
      </button>
    );
  }

  return <div className="border-b border-slate-100 bg-white pb-4">{content}</div>;
}

function uniqueStrings(values: Array<string | null | undefined>) {
  return Array.from(new Set(values.filter((v): v is string => Boolean(v && String(v).trim()))));
}

function readObject(value: unknown) {
  return value && typeof value === "object" ? (value as Record<string, any>) : {};
}

function readTextValue(value: unknown) {
  return String(value || "").trim();
}

function formatInvoiceDateTime(value?: string | null) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString("es-DO", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

type InvoiceItemDraft = {
  id?: string;
  product_id?: string | null;
  item_name?: string | null;
  description: string;
  quantity: number;
  unit_type?: string | null;
  unit_price: number;
  total: number;
  is_optional?: boolean | null;
  document_currency?: string | null;
  original_currency?: string | null;
  original_unit_price?: number | null;
  converted_unit_price?: number | null;
  exchange_rate?: number | null;
  exchange_rate_source?: string | null;
  exchange_rate_updated_at?: string | null;
  tax_id?: string | null;
  tax_name?: string | null;
  tax_rate?: number | null;
  tax_amount?: number | null;
};

type ProductOption = {
  id: string;
  name: string;
  base_price?: number | null;
  currency?: string | null;
  description?: string | null;
  default_tax_id?: string | null;
  default_tax_name?: string | null;
  default_tax_rate?: number | string | null;
};
type ClientOption = {
  id: string;
  company_name: string;
  contact_person: string | null;
  email?: string | null;
  phone?: string | null;
  address?: string | null;
  tax_id?: string | null;
};
type ProposalOption = {
  id: string;
  number: string;
  title: string | null;
  client_id?: string | null;
  product_id?: string | null;
  amount?: number | null;
  currency?: string | null;
  description?: string | null;
  notes?: string | null;
};
type EstimateOption = {
  id: string;
  company_id: string;
  number: number | null;
  title: string;
  client_id: string | null;
  deal_id: string | null;
  is_primary: boolean;
  status: string;
  currency: string | null;
  subtotal: number | null;
  discount_type: string | null;
  discount_value: number | null;
  notes: string | null;
};

function InvoicesPage() {
  const { profile, user } = useAuth();
  const navigate = useNavigate();
  const { invoiceId: requestedInvoiceId } = Route.useSearch();
  const openedInvoiceFromSearchRef = useRef<string | null>(null);
  const { can } = usePermissions();
  const { settings: currencySettings } = useCompanyCurrencySettings();
  const { taxes: salesTaxes } = useCompanyTaxes("sales");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [operationalFilter, setOperationalFilter] = useState<InvoiceOperationalFilter>("all");
  const [clientFilter, setClientFilter] = useState("all");
  const [dueFilter, setDueFilter] = useState<InvoiceDueFilter>("all");
  const [amountFilter, setAmountFilter] = useState<InvoiceAmountFilter>("all");
  const [editItem, setEditItem] = useState<Invoice | null>(null);
  const [selected, setSelected] = useState<Invoice | null>(null);
  const [issuerCompany, setIssuerCompany] = useState<{
    company_name: string;
    tax_id: string | null;
    commercial_registration_number: string | null;
    email: string | null;
    phone: string | null;
    address: string | null;
    city: string | null;
    country: string | null;
    website: string | null;
    logo_url: string | null;
  } | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerMode, setDrawerMode] = useState<DrawerMode>("view");
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [voidInvoiceTarget, setVoidInvoiceTarget] = useState<Invoice | null>(null);
  const [voidInvoiceReason, setVoidInvoiceReason] = useState("");
  const [voidInvoiceSaving, setVoidInvoiceSaving] = useState(false);
  const [detailItems, setDetailItems] = useState<InvoiceDetailItem[]>([]);
  const [detailItemsLoading, setDetailItemsLoading] = useState(false);
  const [detailItemsError, setDetailItemsError] = useState<string | null>(null);
  const [paymentDialogOpen, setPaymentDialogOpen] = useState(false);
  const [paymentInitialValues, setPaymentInitialValues] = useState<PaymentFormInitialValues>();
  const [paymentReceiptsRefreshKey, setPaymentReceiptsRefreshKey] = useState(0);
  const [selectedFinancialBalance, setSelectedFinancialBalance] = useState<number | null>(null);
  const [invoiceFinancialById, setInvoiceFinancialById] = useState<
    Record<string, Awaited<ReturnType<typeof loadInvoicePaymentBalance>> | null>
  >({});
  const [editorPaymentFeedback, setEditorPaymentFeedback] = useState<InvoicePaymentFeedback | null>(
    null,
  );
  const paymentCreatedRef = useRef(false);
  const { data, loading, error, fetch, update, remove } = useCrud<Invoice>({
    table: "invoices",
    select: "*",
    orderBy: "updated_at",
    ascending: false,
  });

  useEffect(() => {
    const refreshFinancials = () => {
      setPaymentReceiptsRefreshKey((current) => current + 1);
      void fetch();
    };
    window.addEventListener("corevix:invoice-financials-changed", refreshFinancials);
    return () =>
      window.removeEventListener("corevix:invoice-financials-changed", refreshFinancials);
  }, [fetch]);

  const { data: products } = useCrud<ProductOption>({
    table: "products",
    select:
      "id, name, base_price, currency, description, default_tax_id, default_tax_name, default_tax_rate",
    orderBy: "name",
    ascending: true,
  });

  const { data: clients } = useCrud<ClientOption>({
    table: "clients",
    select: "id, company_name, contact_person, email, phone, address, city, country, tax_id",
    orderBy: "company_name",
    ascending: true,
  });

  const { data: proposals } = useCrud<ProposalOption>({
    table: "proposals",
    select: "id, number, title, client_id, product_id, amount, currency, description, notes",
    orderBy: "updated_at",
    ascending: false,
    limit: 200,
  });

  const { data: estimates, fetch: fetchEstimates } = useCrud<EstimateOption>({
    table: "estimates",
    select: "id,company_id,number,title,client_id,deal_id,is_primary,status,currency,subtotal,discount_type,discount_value,notes",
    orderBy: "updated_at",
    ascending: false,
    fetchAll: true,
  });

  useEffect(() => {
    if (!selected || !profile?.company_id) {
      setSelectedFinancialBalance(null);
      return;
    }

    let active = true;
    setSelectedFinancialBalance(null);

    void loadInvoicePaymentBalance(selected, profile.company_id)
      .then((balance) => {
        if (active) {
          setSelectedFinancialBalance(balance.outstandingBalance);
        }
      })
      .catch((error) => {
        console.error("No se pudo cargar el saldo financiero de la factura:", error);
        if (active) {
          setSelectedFinancialBalance(getInvoiceBalance(selected));
        }
      });

    return () => {
      active = false;
    };
  }, [selected, profile?.company_id, paymentReceiptsRefreshKey]);

  useEffect(() => {
    if (!profile?.company_id || data.length === 0) {
      setInvoiceFinancialById({});
      return;
    }

    let active = true;

    void Promise.all(
      data.map(async (invoice) => {
        try {
          const balance = await loadInvoicePaymentBalance(invoice, profile.company_id);
          return [invoice.id, balance] as const;
        } catch (error) {
          console.error(`No se pudo cargar el balance financiero de ${invoice.number}:`, error);
          return [invoice.id, null] as const;
        }
      }),
    ).then((entries) => {
      if (!active) return;

      setInvoiceFinancialById(Object.fromEntries(entries));
    });

    return () => {
      active = false;
    };
  }, [data, profile?.company_id, paymentReceiptsRefreshKey]);

  useEffect(() => {
    const companyId = profile?.company_id;

    if (!companyId) {
      setIssuerCompany(null);
      return;
    }

    let active = true;

    void supabase
      .from("companies")
      .select("company_name,tax_id,commercial_registration_number,email,phone,address,city,country,website,logo_url")
      .eq("id", companyId)
      .maybeSingle()
      .then(({ data: company, error }) => {
        if (!active) return;

        if (error) {
          console.error("No se pudo cargar la información del emisor:", error);
          setIssuerCompany(null);
          return;
        }

        setIssuerCompany(company);
      });

    return () => {
      active = false;
    };
  }, [profile?.company_id]);

  const financialBalancesReady =
    data.length === 0 ||
    data.every((invoice) => Object.prototype.hasOwnProperty.call(invoiceFinancialById, invoice.id));

  const getFinancialBalance = (invoice: Invoice) => invoiceFinancialById[invoice.id] || null;

  const invoiceState = (invoice: Invoice, today = isoToday()) =>
    getInvoiceState(invoice, getFinancialBalance(invoice), today);

  const isFinanciallyPaid = (invoice: Invoice) => {
    return invoiceState(invoice).collectionStatus === "Paid";
  };

  const isFinanciallyPending = (invoice: Invoice) => {
    const status = invoiceState(invoice).collectionStatus;
    return status === "Pending" || status === "Partially Paid" || status === "Overdue";
  };

  const getFinancialInvoiceStatus = (invoice: Invoice) => {
    const state = invoiceState(invoice);
    return state.collectionStatus || state.documentStatus;
  };

  const matchesFinancialOperationalFilter = (
    invoice: Invoice,
    filter: InvoiceOperationalFilter,
    todayIsoValue = isoToday(),
  ) => {
    if (filter === "all") return true;
    if (filter === "draft") return isInvoiceDraft(invoice);
    if (filter === "paid") return isFinanciallyPaid(invoice);
    if (filter === "pending") return isFinanciallyPending(invoice);
    if (filter === "overdue") {
      return invoiceState(invoice, todayIsoValue).isOverdue;
    }
    return true;
  };

  const canCreatePayment = can("payments.create");
  const canViewClients = can("clients.view_all") || can("clients.view_assigned");
  const canViewProjects = can("projects.view_all") || can("projects.view_assigned");

  const displayInvoiceStatus = (status: string) => INVOICE_STATUS_LABELS[status] || status || "—";
  const documentActionOptions = (invoice: Invoice) => {
    const status = invoiceState(invoice).documentStatus;
    const available =
      status === "Draft"
        ? ["Draft", "Sent"]
        : status === "Sent"
          ? ["Sent", "Cancelled"]
          : ["Cancelled"];
    return available.map((value) => ({ value, label: displayInvoiceStatus(value) }));
  };
  const sendInvoiceNotification = async (title: string, message: string) => {
    if (!profile?.company_id || !user?.id) return;
    await createAttentionNotification(
      supabase,
      { companyId: profile.company_id, userId: user.id },
      { title, message, type: "attention:invoices", link: "/invoices" },
    ).catch(() => {});
  };

  const [proposalsById, setProposalsById] = useState<Record<string, ProposalLite>>({});
  const [productsById, setProductsById] = useState<Record<string, ProductLite>>({});
  const [clientsById, setClientsById] = useState<Record<string, ClientLite>>({});

  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      const proposalIds = uniqueStrings(data.map((i) => i.proposal_id));
      const productIds = uniqueStrings(data.map((i) => i.product_id));
      const clientIds = uniqueStrings(data.map((i) => i.client_id));
      if (!profile?.company_id) return;

      try {
        const db = supabase as any;

        if (proposalIds.length) {
          const { data: rows, error } = await db
            .from("proposals")
            .select("id, number, title, currency")
            .eq("company_id", profile.company_id)
            .in("id", proposalIds);
          if (error) throw error;
          const map: Record<string, ProposalLite> = {};
          for (const r of rows || []) map[String(r.id)] = r;
          if (!cancelled) setProposalsById(map);
        } else if (!cancelled) {
          setProposalsById({});
        }

        if (productIds.length) {
          const { data: rows, error } = await db
            .from("products")
            .select("id, name, currency")
            .eq("company_id", profile.company_id)
            .in("id", productIds);
          if (error) throw error;
          const map: Record<string, ProductLite> = {};
          for (const r of rows || []) map[String(r.id)] = r;
          if (!cancelled) setProductsById(map);
        } else if (!cancelled) {
          setProductsById({});
        }

        if (clientIds.length) {
          const { data: rows, error } = await db
            .from("clients")
            .select(
              "id, company_name, contact_person, email, phone, address, city, country, tax_id",
            )
            .eq("company_id", profile.company_id)
            .in("id", clientIds);
          if (error) throw error;
          const map: Record<string, ClientLite> = {};
          for (const r of rows || []) map[String(r.id)] = r;
          if (!cancelled) setClientsById(map);
        } else if (!cancelled) {
          setClientsById({});
        }
      } catch (e) {
        // Keep list usable even if joins fail.
      }
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [data, profile?.company_id]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const today = isoToday();
    return data.filter((i) => {
      const p = i.proposal_id ? proposalsById[i.proposal_id] : null;
      const prod = i.product_id ? productsById[i.product_id] : null;
      const client = i.client_id ? clientsById[i.client_id] : null;
      const invoiceData =
        i.invoice_data && typeof i.invoice_data === "object" ? i.invoice_data : {};

      const haystack =
        `${i.number} ${i.notes || ""} ${p?.number || ""} ${p?.title || ""} ${prod?.name || ""} ${client?.company_name || ""} ${client?.contact_person || ""} ${client?.email || ""} ${(invoiceData as any).clientEmail || ""} ${(invoiceData as any).clientName || ""} ${(invoiceData as any).clientCompany || ""} ${(invoiceData as any).productName || ""} ${(invoiceData as any).relatedProposalNumber || ""} ${(invoiceData as any).relatedProposalTitle || ""}`.toLowerCase();
      const matchSearch = !q || haystack.includes(q);
      const matchStatus =
        statusFilter === "all" || invoiceState(i, today).documentStatus === statusFilter;
      const matchClient = clientFilter === "all" || i.client_id === clientFilter;
      return (
        matchSearch &&
        matchStatus &&
        matchClient &&
        matchesFinancialOperationalFilter(i, operationalFilter, today) &&
        (dueFilter === "overdue"
          ? invoiceState(i, today).isOverdue
          : matchesDueFilter(i, dueFilter, today)) &&
        matchesAmountFilter(i, amountFilter)
      );
    });
  }, [
    amountFilter,
    clientFilter,
    data,
    dueFilter,
    invoiceFinancialById,
    operationalFilter,
    search,
    statusFilter,
    proposalsById,
    productsById,
    clientsById,
  ]);

  const getClientLabel = (inv: Invoice) => {
    const client = inv.client_id ? clientsById[inv.client_id] : null;
    const invoiceData =
      inv.invoice_data && typeof inv.invoice_data === "object" ? inv.invoice_data : {};
    return (
      client?.company_name ||
      String((invoiceData as any)?.clientCompany || "").trim() ||
      String((invoiceData as any)?.clientName || "").trim() ||
      client?.contact_person ||
      "Cliente sin nombre"
    );
  };

  const getProposalNumber = (inv: Invoice) => {
    const p = inv.proposal_id ? proposalsById[inv.proposal_id] : null;
    return String(p?.number || "").trim() || "—";
  };

  const getProposalTitle = (inv: Invoice) => {
    const p = inv.proposal_id ? proposalsById[inv.proposal_id] : null;
    return String(p?.title || "").trim() || "—";
  };

  const getProductName = (inv: Invoice) => {
    const prod = inv.product_id ? productsById[inv.product_id] : null;
    const invoiceData =
      inv.invoice_data && typeof inv.invoice_data === "object" ? inv.invoice_data : {};
    return String(prod?.name || (invoiceData as any).productName || "").trim() || "—";
  };

  const getInvoiceDisplayCurrency = (inv: Invoice) => {
    const product = inv.product_id ? productsById[inv.product_id] : null;
    const proposal = inv.proposal_id ? proposalsById[inv.proposal_id] : null;
    return (
      inv.currency ||
      getInvoiceCurrency(inv, {
        productCurrency: product?.currency,
        proposalCurrency: proposal?.currency,
      })
    );
  };

  const getInvoiceBaseTotal = (inv: Invoice) => {
    const storedBaseAmount = Number(inv.total_base);
    const storedBaseCurrency = inv.base_currency ? String(inv.base_currency) : null;

    if (Number.isFinite(storedBaseAmount) && inv.total_base != null) {
      return storedBaseCurrency && storedBaseCurrency !== currencySettings.baseCurrency
        ? convertCurrencyAmount(
            storedBaseAmount,
            storedBaseCurrency,
            currencySettings.baseCurrency,
            currencySettings.usdToDopRate,
          )
        : storedBaseAmount;
    }

    return convertToBaseCurrency(inv.total, getInvoiceDisplayCurrency(inv), {
      baseCurrency: currencySettings.baseCurrency,
      usdToDopRate: Number(inv.exchange_rate || currencySettings.usdToDopRate),
      rateSource: currencySettings.rateSource,
      rateUpdatedAt: currencySettings.rateUpdatedAt,
    });
  };

  const openInvoiceDetail = (invoice: Invoice) => {
    setSelected(invoice);
    setEditItem(null);
    setEditorPaymentFeedback(null);
    setDrawerMode("view");
    setDrawerOpen(true);
  };

  useEffect(() => {
    if (!requestedInvoiceId) {
      openedInvoiceFromSearchRef.current = null;
      return;
    }

    if (openedInvoiceFromSearchRef.current === requestedInvoiceId) return;

    const requestedInvoice = data.find((invoice) => invoice.id === requestedInvoiceId);

    if (!requestedInvoice) return;

    openedInvoiceFromSearchRef.current = requestedInvoiceId;
    openInvoiceDetail(requestedInvoice);

    void navigate({
      to: "/invoices",
      search: {},
      replace: true,
    });
  }, [data, navigate, requestedInvoiceId]);

  const openInvoiceEditor = (invoice: Invoice) => {
    if (!isInvoiceDraft(invoice)) {
      toast.error("Solo se pueden editar facturas en borrador.");
      return;
    }
    setSelected(invoice);
    setEditItem(invoice);
    setEditorPaymentFeedback(null);
    setDrawerMode("edit");
    setDrawerOpen(true);
  };

  const registerPayment = async (invoice: Invoice) => {
    if (!invoice?.id) return;
    if (!canCreatePayment) {
      toast.error("No tienes permiso para registrar pagos.");
      return;
    }
    if (isInvoiceDraft(invoice)) {
      toast.error(DRAFT_INVOICE_PAYMENT_MESSAGE);
      return;
    }
    try {
      if (!profile?.company_id) throw new Error("Contexto de compañía no disponible.");
      const balance = await loadInvoicePaymentBalance(invoice, profile.company_id);
      if (balance.outstandingBalance <= 0) {
        toast.error("Esta factura ya está pagada.");
        return;
      }
      if (isInvoiceCancelled(invoice)) {
        toast.error("Esta factura está cancelada.");
        return;
      }
      setPaymentInitialValues({
        reference: invoice.number ? `Pago ${getInvoiceDisplayNumber(invoice)}` : "",
        invoice_id: invoice.id,
        client_id: invoice.client_id || null,
        amount: String(balance.outstandingBalance),
        currency: balance.currency || invoice.currency || currencySettings.baseCurrency,
        status: "Completed",
      });
      paymentCreatedRef.current = false;
      setPaymentDialogOpen(true);
    } catch (error: any) {
      toast.error(error?.message || "No se pudo calcular el saldo pendiente.");
    }
  };

  const viewClient = (invoice: Invoice) => {
    if (!invoice.client_id) return;
    if (!canViewClients) {
      toast.error("No tienes permiso para abrir clientes.");
      return;
    }
    void navigate({ to: "/clients", search: { clientId: invoice.client_id } });
  };

  const viewProposal = (invoice: Invoice) => {
    if (!invoice.proposal_id) return;
    void navigate({ to: "/proposals", search: { proposalId: invoice.proposal_id } });
  };

  const viewProject = (projectId?: string | null) => {
    if (!projectId) {
      toast.error("Esta factura todavía no tiene un proyecto enlazado.");
      return;
    }
    if (!canViewProjects) {
      toast.error("No tienes permiso para abrir proyectos.");
      return;
    }
    void navigate({ to: "/projects", search: { projectId } });
  };

  const getPublicInvoiceUrl = (inv: Invoice) => {
    const token = String(inv.public_token || "").trim();
    return token ? `${window.location.origin}/invoice/public/${token}` : null;
  };

  const resetFilters = () => {
    setSearch("");
    setStatusFilter("all");
    setOperationalFilter("all");
    setClientFilter("all");
    setDueFilter("all");
    setAmountFilter("all");
  };

  const invoiceMetrics = useMemo(() => {
    const today = isoToday();
    const pending = data.filter((invoice) => isFinanciallyPending(invoice));
    const overdue = data.filter((invoice) => invoiceState(invoice, today).isOverdue);
    const paid = data.filter((invoice) => isFinanciallyPaid(invoice));
    const collected = data.filter((invoice) => {
      const balance = getFinancialBalance(invoice);
      return Boolean(balance && balance.completedAmountBase > 0);
    });
    const draft = data.filter((invoice) => isInvoiceDraft(invoice));

    const formatPendingTotal = (rows: Invoice[]) =>
      formatInvoiceMoney(
        rows.reduce((sum, invoice) => {
          const balance = getFinancialBalance(invoice);
          return sum + (balance ? balance.outstandingBalanceBase : getInvoiceBaseTotal(invoice));
        }, 0),
        currencySettings.baseCurrency,
      );

    const formatCollectedTotal = (rows: Invoice[]) =>
      formatInvoiceMoney(
        rows.reduce((sum, invoice) => {
          const balance = getFinancialBalance(invoice);
          return sum + (balance?.completedAmountBase || 0);
        }, 0),
        currencySettings.baseCurrency,
      );

    return [
      {
        key: "pending",
        label: "Pendiente por cobrar",
        value: formatPendingTotal(pending),
        hint: `${pending.length} factura${pending.length === 1 ? "" : "s"}`,
        active: operationalFilter === "pending",
      },
      {
        key: "overdue",
        label: "Vencido",
        value: formatPendingTotal(overdue),
        hint: `${overdue.length} vencida${overdue.length === 1 ? "" : "s"}`,
        active: operationalFilter === "overdue",
        tone: "danger" as const,
      },
      {
        key: "paid",
        label: "Cobrado",
        value: formatCollectedTotal(collected),
        hint: `${collected.length} con cobros`,
        active: operationalFilter === "paid",
        tone: "success" as const,
      },
      {
        key: "draft",
        label: "Borradores",
        value: String(draft.length),
        hint: "Facturas por revisar",
        active: operationalFilter === "draft",
        tone: "muted" as const,
      },
    ];
  }, [
    currencySettings.baseCurrency,
    currencySettings.rateSource,
    currencySettings.rateUpdatedAt,
    currencySettings.usdToDopRate,
    data,
    invoiceFinancialById,
    operationalFilter,
    productsById,
    proposalsById,
  ]);

  const activeFilterCount = [
    search.trim() ? "search" : null,
    statusFilter !== "all" ? "status" : null,
    operationalFilter !== "all" ? "operational" : null,
    clientFilter !== "all" ? "client" : null,
    dueFilter !== "all" ? "due" : null,
    amountFilter !== "all" ? "amount" : null,
  ].filter(Boolean).length;

  const runPrimaryInvoiceAction = (invoice: Invoice) => {
    if (isFinanciallyPaid(invoice) && projectByInvoiceId[invoice.id]) {
      viewProject(projectByInvoiceId[invoice.id]);
      return;
    }
    openInvoiceDetail(invoice);
  };

  const markInvoicePaidWithConfirmation = (invoice: Invoice) => {
    void registerPayment(invoice);
  };

  const collectionLabel = (invoice: Invoice) => {
    const state = invoiceState(invoice);
    if (state.documentStatus === "Draft") return "No emitida";
    if (state.documentStatus === "Cancelled") return "Cancelada";
    if (state.collectionStatus === "Paid") return "Cobrado";
    if (state.collectionStatus === "Overdue")
      return state.hasPartialPayment ? "Vencido · pago parcial" : "Vencido";
    if (state.collectionStatus === "Partially Paid") return "Pago parcial";
    return "Pendiente";
  };

  const invoiceDueLabel = (invoice: Invoice) => {
    if (!isFinanciallyPending(invoice) && invoice.due_date && invoice.due_date < isoToday()) {
      return `Vencimiento ${formatInvoiceDate(invoice.due_date)}`;
    }
    return formatInvoiceDueDate(invoice.due_date);
  };

  const renderActionsMenu = (
    invoice: Invoice,
    options: { viewProposalDisabled?: boolean; inline?: boolean } = {},
  ) => (
    <InvoiceActionsMenu
      canEdit={isInvoiceDraft(invoice)}
      canOpenPublic={Boolean(invoice.public_token)}
      canMarkPaid={false}
      canRegisterPayment={canCreatePayment && isFinanciallyPending(invoice)}
      canViewProject={
        canViewProjects && isFinanciallyPaid(invoice) && Boolean(projectByInvoiceId[invoice.id])
      }
      canViewClient={canViewClients && Boolean(invoice.client_id)}
      canViewProposal={Boolean(invoice.proposal_id)}
      viewProposalDisabled={options.viewProposalDisabled}
      inline={options.inline}
      canDeleteDraft={isInvoiceDraft(invoice)}
      onView={() => openInvoiceDetail(invoice)}
      onOpenPublic={() => openPublicInvoice(invoice)}
      onExportPdf={() => exportPublicInvoicePdf(invoice)}
      onCopyPublic={() => void copyPublicInvoiceLink(invoice)}
      onEdit={() => openInvoiceEditor(invoice)}
      onMarkPaid={() => void registerPayment(invoice)}
      onRegisterPayment={() => registerPayment(invoice)}
      onViewProject={() => viewProject(projectByInvoiceId[invoice.id])}
      onViewClient={() => viewClient(invoice)}
      onViewProposal={() => viewProposal(invoice)}
      onDeleteDraft={() => setDeleteId(invoice.id)}
    />
  );

  const [itemsDraft, setItemsDraft] = useState<InvoiceItemDraft[]>([]);
  const [loadedInvoiceItemCount, setLoadedInvoiceItemCount] = useState(0);
  const [editorSaving, setEditorSaving] = useState(false);
  const [editorError, setEditorError] = useState<string | null>(null);

  useEffect(() => {
    const editorOpen = drawerOpen && (drawerMode === "create" || drawerMode === "edit");
    if (!editorOpen) return;
    setEditorError(null);
  }, [drawerOpen, drawerMode, editItem?.id]);

  useEffect(() => {
    let cancelled = false;
    const loadItems = async () => {
      const editorOpen = drawerOpen && (drawerMode === "create" || drawerMode === "edit");
      if (!editorOpen || !editItem?.id) {
        if (editorOpen && !editItem) {
          setItemsDraft([]);
          setLoadedInvoiceItemCount(0);
        }
        return;
      }
      const companyId = profile?.company_id;
      if (!companyId) {
        setItemsDraft([]);
        setLoadedInvoiceItemCount(0);
        setEditorError("Contexto de compañía no disponible.");
        return;
      }
      try {
        const db = supabase as any;
        const { data: rows, error } = await db
          .from("invoice_items")
          .select(
            "id, product_id, item_name, description, quantity, unit_type, unit_price, total, is_optional, document_currency, original_currency, original_unit_price, converted_unit_price, exchange_rate, exchange_rate_source, exchange_rate_updated_at, tax_id, tax_name, tax_rate, tax_amount",
          )
          .eq("company_id", companyId)
          .eq("invoice_id", editItem.id)
          .order("sort_order", { ascending: true })
          .order("created_at", { ascending: true })
          .order("id", { ascending: true });
        if (error) throw error;
        const next: InvoiceItemDraft[] = (rows || []).map((r: any) => ({
          id: r.id,
          product_id: r.product_id || null,
          item_name: String(r.item_name || r.description || ""),
          description: String(r.description || ""),
          quantity: Number(r.quantity || 0) || 0,
          unit_type: r.unit_type || "qty",
          unit_price: Number(r.unit_price || 0) || 0,
          total: Number(r.total || 0) || 0,
          is_optional: r.is_optional === true,
          document_currency: r.document_currency || null,
          original_currency: r.original_currency || null,
          original_unit_price:
            r.original_unit_price === null || r.original_unit_price === undefined
              ? null
              : Number(r.original_unit_price),
          converted_unit_price:
            r.converted_unit_price === null || r.converted_unit_price === undefined
              ? null
              : Number(r.converted_unit_price),
          exchange_rate:
            r.exchange_rate === null || r.exchange_rate === undefined
              ? null
              : Number(r.exchange_rate),
          exchange_rate_source: r.exchange_rate_source || null,
          exchange_rate_updated_at: r.exchange_rate_updated_at || null,
          tax_id: r.tax_id || null,
          tax_name: r.tax_name || null,
          tax_rate: r.tax_rate === null || r.tax_rate === undefined ? 0 : Number(r.tax_rate),
          tax_amount:
            r.tax_amount === null || r.tax_amount === undefined ? 0 : Number(r.tax_amount),
        }));
        if (!cancelled) {
          setItemsDraft(next);
          setLoadedInvoiceItemCount(next.length);
        }
      } catch (e: any) {
        console.error("invoice editor items load error:", e);
        if (!cancelled) {
          setItemsDraft([]);
          setLoadedInvoiceItemCount(0);
          setEditorError(e?.message || "No se pudieron cargar los artículos.");
        }
      }
    };
    void loadItems();
    return () => {
      cancelled = true;
    };
  }, [drawerOpen, drawerMode, editItem?.id, profile?.company_id]);

  useEffect(() => {
    let cancelled = false;
    const invoiceId = selected?.id || "";
    const companyId = profile?.company_id || "";
    const detailOpen = drawerOpen && drawerMode === "view" && Boolean(invoiceId);

    if (!detailOpen) {
      setDetailItems([]);
      setDetailItemsLoading(false);
      setDetailItemsError(null);
      return;
    }

    setDetailItems([]);
    setDetailItemsError(null);

    const loadDetailItems = async () => {
      if (!companyId) {
        setDetailItemsError("Contexto de compañía no disponible.");
        setDetailItemsLoading(false);
        return;
      }
      setDetailItemsLoading(true);
      try {
        const db = supabase as any;
        const { data: rows, error } = await db
          .from("invoice_items")
          .select("id, item_name, description, quantity, unit_price, total, created_at")
          .eq("company_id", companyId)
          .eq("invoice_id", invoiceId)
          .order("sort_order", { ascending: true })
          .order("created_at", { ascending: true })
          .order("id", { ascending: true });
        if (error) throw error;
        if (cancelled) return;
        setDetailItems(
          (rows || []).map((row: any) => ({
            id: String(row.id),
            description: String(row.item_name || row.description || ""),
            quantity: Number(row.quantity || 0) || 0,
            unit_price: Number(row.unit_price || 0) || 0,
            total: Number(row.total || 0) || 0,
            created_at: row.created_at || null,
          })),
        );
      } catch (e: any) {
        if (!cancelled) {
          console.error("invoice detail items load error:", e);
          setDetailItemsError(e?.message || "No se pudieron cargar los artículos.");
        }
      } finally {
        if (!cancelled) setDetailItemsLoading(false);
      }
    };

    void loadDetailItems();
    return () => {
      cancelled = true;
    };
  }, [drawerOpen, drawerMode, selected?.id, profile?.company_id]);

  const openPublicInvoice = (inv: Invoice) => {
    const url = getPublicInvoiceUrl(inv);
    if (!url) {
      toast.error("Esta factura no tiene enlace público");
      return;
    }
    window.open(url, "_blank", "noopener,noreferrer");
  };

  const exportPublicInvoicePdf = (inv: Invoice) => {
    const url = getPublicInvoiceUrl(inv);
    if (!url) {
      toast.error("Esta factura no tiene enlace público para exportar.");
      return;
    }
    window.open(`${url}?autoprint=1`, "_blank", "noopener,noreferrer");
  };

  const [linkedProjectId, setLinkedProjectId] = useState<string | null>(null);
  const [projectByInvoiceId, setProjectByInvoiceId] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!drawerOpen || drawerMode !== "view" || !selected) {
      setLinkedProjectId(null);
      return;
    }

    setLinkedProjectId(projectByInvoiceId[selected.id] || null);
  }, [drawerOpen, drawerMode, projectByInvoiceId, selected]);

  const ensureProjectFromPaidInvoice = async (invoiceId: string) => {
    const db = supabase as any;
    const { data, error } = await db.rpc("create_project_from_paid_invoice", {
      p_invoice_id: invoiceId,
    });
    if (error) throw error;
    const result = Array.isArray(data) ? data[0] : data;
    const projectId = result?.project_id ? String(result.project_id) : null;
    return { created: Boolean(result?.created), projectId };
  };

  const applyStatusQuick = async (inv: Invoice, nextStatus: string) => {
    if (!inv?.id) return;
    if (isPaidInvoiceStatus(nextStatus)) {
      await registerPayment(inv);
      return;
    }
    if (nextStatus === "Cancelled") {
      setVoidInvoiceTarget(inv);
      setVoidInvoiceReason("");
      return;
    }
    try {
      if (nextStatus === "Sent") {
        const db = supabase as any;
        const { data, error } = await db.rpc("issue_invoice", {
          p_invoice_id: inv.id,
        });
        if (error) throw error;

        const result = Array.isArray(data) ? data[0] : data;
        const sentAt = result?.sent_at || new Date().toISOString();
        setSelected((current) =>
          current?.id === inv.id ? { ...current, status: "Sent", sent_at: sentAt } : current,
        );
        await fetch();
      } else {
        await update(inv.id, { status: nextStatus } as Partial<Invoice>);
      }
      toast.success("Estado actualizado");

      if (isPaidInvoiceStatus(nextStatus)) {
        const projectResult = await ensureProjectFromPaidInvoice(inv.id);
        if (projectResult.projectId) {
          setProjectByInvoiceId((prev) => ({ ...prev, [inv.id]: projectResult.projectId! }));
        }
        void sendInvoiceNotification(
          "Factura pagada",
          `${inv.number || "Factura"} cambió a pagada${projectResult.created ? " y generó un proyecto." : "."}`,
        );
        toast.success(
          projectResult.created
            ? "Factura marcada como pagada. Proyecto creado."
            : "Factura marcada como pagada. Proyecto ya existente.",
        );
      } else {
        void sendInvoiceNotification(
          "Factura actualizada",
          `${inv.number || "Factura"} pasó a ${nextStatus}.`,
        );
      }
    } catch (e: any) {
      console.error("quick invoice status update error:", e);
      toast.error(e?.message || "No se pudo actualizar el estado");
    }
  };

  const confirmVoidInvoice = async () => {
    if (!voidInvoiceTarget || voidInvoiceSaving) return;
    const reason = voidInvoiceReason.trim();
    if (!reason) {
      toast.error("Indica el motivo de la anulación.");
      return;
    }

    setVoidInvoiceSaving(true);
    try {
      const db = supabase as any;
      const { data, error } = await db.rpc("void_invoice", {
        p_invoice_id: voidInvoiceTarget.id,
        p_reason: reason,
      });
      if (error) throw error;

      const result = Array.isArray(data) ? data[0] : data;
      if (result?.status !== "Cancelled") {
        throw new Error("No se pudo confirmar la anulación de la factura.");
      }

      setSelected((current) =>
        current?.id === voidInvoiceTarget.id ? { ...current, status: "Cancelled" } : current,
      );
      await fetch();
      void sendInvoiceNotification(
        "Factura anulada",
        `${voidInvoiceTarget.number || "Factura"} fue anulada. Motivo: ${reason}`,
      );
      toast.success("Factura anulada.");
      setVoidInvoiceTarget(null);
      setVoidInvoiceReason("");
    } catch (e: any) {
      console.error("invoice void error:", e);
      toast.error(e?.message || "No se pudo anular la factura.");
    } finally {
      setVoidInvoiceSaving(false);
    }
  };

  const copyPublicInvoiceLink = async (inv: Invoice) => {
    const url = getPublicInvoiceUrl(inv);
    if (!url) {
      toast.error("Esta factura no tiene enlace público");
      return;
    }
    try {
      await navigator.clipboard.writeText(url);
      toast.success("Enlace de factura copiado");
    } catch {
      toast.error("No se pudo copiar el enlace");
    }
  };

  useEffect(() => {
    setProjectByInvoiceId((current) => {
      const invoiceIds = new Set(data.map((invoice) => invoice.id));
      const next = Object.fromEntries(
        Object.entries(current).filter(([invoiceId]) => invoiceIds.has(invoiceId)),
      );
      return next;
    });
  }, [data]);

  useEffect(() => {
    let cancelled = false;
    const companyId = profile?.company_id;
    if (!companyId || !data.length) return;

    const loadProjectRelations = async () => {
      try {
        const result = await resolveInvoiceProjectRelations({
          companyId,
          invoices: data.map((invoice) => ({
            id: invoice.id,
            proposal_id: invoice.proposal_id,
          })),
          knownProjectByInvoiceId: projectByInvoiceId,
        });
        if (result.ambiguities.length) {
          console.warn("invoice project relation ambiguity:", result.ambiguities);
        }
        if (cancelled) return;
        const next = Object.fromEntries(
          Object.entries(result.relationByInvoiceId).map(([invoiceId, relation]) => [
            invoiceId,
            relation.projectId,
          ]),
        );
        setProjectByInvoiceId((current) => {
          const merged = { ...current, ...next };
          const unchanged =
            Object.keys(merged).length === Object.keys(current).length &&
            Object.entries(merged).every(
              ([invoiceId, projectId]) => current[invoiceId] === projectId,
            );
          return unchanged ? current : merged;
        });
      } catch (e) {
        console.error("invoice project relation load error:", e);
      }
    };

    void loadProjectRelations();
    return () => {
      cancelled = true;
    };
  }, [data, profile?.company_id, projectByInvoiceId]);

  const saveEditorDraft = async (
    draft: InvoiceEditorDraft,
    nextStatus: string,
    options: { closeAfterSave?: boolean; returnToView?: boolean; silent?: boolean } = {},
  ) => {
    const closeAfterSave = options.closeAfterSave ?? true;
    const silent = Boolean(options.silent);
    const companyId = profile?.company_id;
    const failBeforeSave = (message: string) => {
      setEditorError(message);
      toast.error(message);
      return null;
    };
    if (!companyId) return failBeforeSave("Contexto de compañía no disponible.");
    const clean = (value: unknown) => {
      const text = String(value || "").trim();
      return text ? text : null;
    };
    const rows = draft.items
      .map((item, index) => {
        const quantity = Number(item.quantity);
        const unitPrice = Number(item.unit_price);
        return {
          product_id: item.product_id || null,
          item_name: String(item.item_name || item.description || "").trim(),
          description: String(item.description || item.item_name || "").trim(),
          quantity: Number.isFinite(quantity) ? quantity : Number.NaN,
          unit_type: item.unit_type || "qty",
          unit_price: Number.isFinite(unitPrice) ? unitPrice : Number.NaN,
          is_optional: item.is_optional === true,
          sort_order: index,
          document_currency: item.document_currency || draft.currency || null,
          original_currency: item.original_currency || draft.currency || null,
          original_unit_price:
            item.original_unit_price === null || item.original_unit_price === undefined
              ? unitPrice
              : Number(item.original_unit_price),
          converted_unit_price:
            item.converted_unit_price === null || item.converted_unit_price === undefined
              ? unitPrice
              : Number(item.converted_unit_price),
          exchange_rate:
            item.exchange_rate === null || item.exchange_rate === undefined
              ? null
              : Number(item.exchange_rate),
          exchange_rate_source: item.exchange_rate_source || null,
          exchange_rate_updated_at: item.exchange_rate_updated_at || null,
          tax_id: item.tax_id || null,
          tax_name: item.tax_name || null,
          tax_rate:
            item.tax_rate === null || item.tax_rate === undefined ? 0 : Number(item.tax_rate),
          tax_amount:
            item.tax_amount === null || item.tax_amount === undefined ? 0 : Number(item.tax_amount),
        };
      })
      .filter((item) => item.item_name || item.description || item.unit_price > 0);

    for (const row of rows) {
      if (!row.item_name && !row.description)
        return failBeforeSave("Cada línea debe tener descripción.");
      if (!Number.isFinite(row.quantity)) return failBeforeSave("La cantidad no es válida.");
      if (row.quantity <= 0) return failBeforeSave("La cantidad debe ser mayor que 0.");
      if (!Number.isFinite(row.unit_price))
        return failBeforeSave("El precio unitario no es válido.");
      if (row.unit_price < 0) return failBeforeSave("El precio unitario no puede ser negativo.");
      const totalValue = row.quantity * row.unit_price;
      if (!Number.isFinite(totalValue))
        return failBeforeSave("El total de una línea no es válido.");
    }

    const tax = Math.max(0, Number(draft.tax || 0) || 0);
    const discount = Math.max(0, Number(draft.discount || 0) || 0);
    const previousInvoiceData = readObject(editItem?.invoice_data);
    let companyIssuer = issuerCompany;
    if (!companyIssuer) {
      const { data: companyData } = await supabase
        .from("companies")
        .select("company_name,tax_id,email,phone,address,city,country,website,logo_url")
        .eq("id", companyId)
        .maybeSingle();
      companyIssuer = companyData;
    }
    const issuerAddress = [
      clean(companyIssuer?.address),
      clean(companyIssuer?.city),
      clean(companyIssuer?.country),
    ]
      .filter(Boolean)
      .join(", ");
    const {
      paymentMethod: _legacyPaymentMethod,
      paymentInstructions: _legacyPaymentInstructions,
      ...invoiceDataWithoutLegacyPayment
    } = previousInvoiceData;
    const record = {
      number: clean(draft.number) || `FACT-${Date.now().toString().slice(-6)}`,
      client_id: draft.client_id || null,
      proposal_id: draft.proposal_id || null,
      estimate_id: draft.estimate_id || null,
      product_id: draft.product_id || null,
      tax,
      discount,
      status: nextStatus,
      date_issued: clean(draft.date_issued) || new Date().toISOString().split("T")[0],
      due_date:
        clean(draft.due_date) || new Date(Date.now() + 30 * 86400000).toISOString().split("T")[0],
      notes: clean(draft.notes),
      payment_link: null,
      ...(nextStatus === "Sent" ? { sent_at: new Date().toISOString() } : {}),
      invoice_data: {
        ...invoiceDataWithoutLegacyPayment,
        fiscalReceiptType: draft.fiscalReceiptType || "none",
        fiscalSequence: draft.fiscalSequence || 380,
        fiscalNcf: previousInvoiceData.fiscalNcf || draft.fiscalNcf || null,
        currency: clean(draft.currency) || "USD",
        clientName: clean(draft.clientName),
        clientCompany: clean(draft.clientCompany),
        clientEmail: clean(draft.clientEmail),
        clientPhone: clean(draft.clientPhone),
        clientAddress: clean(draft.clientAddress),
        clientTaxId: clean(draft.clientTaxId),
        issuerName:
          clean(companyIssuer?.company_name) ||
          clean(draft.issuerName) ||
          clean(previousInvoiceData.issuerName),
        issuerTaxId:
          clean(companyIssuer?.tax_id) ||
          clean(draft.issuerTaxId) ||
          clean(previousInvoiceData.issuerTaxId),
        issuerEmail:
          clean(companyIssuer?.email) ||
          clean(draft.issuerEmail) ||
          clean(previousInvoiceData.issuerEmail),
        issuerPhone:
          clean(companyIssuer?.phone) ||
          clean(draft.issuerPhone) ||
          clean(previousInvoiceData.issuerPhone),
        issuerAddress:
          issuerAddress || clean(draft.issuerAddress) || clean(previousInvoiceData.issuerAddress),
        issuerWebsite:
          clean(companyIssuer?.website) ||
          clean(draft.issuerWebsite) ||
          clean(previousInvoiceData.issuerWebsite),
        relatedProposalNumber: clean(draft.relatedProposalNumber),
        relatedProposalTitle: clean(draft.relatedProposalTitle),
        productName: clean(draft.productName),
        taxId: clean(draft.taxId),
        taxName: clean(draft.taxName),
        taxRate: draft.taxRate ?? null,
      },
    };

    setEditorSaving(true);
    setEditorError(null);
    try {
      const db = supabase as any;
      const { data: savedResult, error: saveError } = await db.rpc("save_invoice_with_estimate", {
        p_invoice_id: editItem?.id || null,
        p_invoice: record,
        p_items: rows.map((row) => ({
          product_id: row.product_id,
          item_name: row.item_name,
          description: row.description,
          quantity: row.quantity,
          unit_type: row.unit_type,
          unit_price: row.unit_price,
          is_optional: row.is_optional,
          document_currency: row.document_currency,
          original_currency: row.original_currency,
          original_unit_price: row.original_unit_price,
          converted_unit_price: row.converted_unit_price,
          exchange_rate: row.exchange_rate,
          exchange_rate_source: row.exchange_rate_source,
          exchange_rate_updated_at: row.exchange_rate_updated_at,
          tax_id: row.tax_id,
          tax_name: row.tax_name,
          tax_rate: row.tax_rate,
          tax_amount: row.tax_amount,
        })),
      });
      if (saveError) throw saveError;
      const rpcRow = Array.isArray(savedResult) ? savedResult[0] : savedResult;
      const invoiceId = String(rpcRow?.invoice_id || "");
      if (!invoiceId) throw new Error("No se pudo confirmar el ID de la factura guardada.");

      const { data: saved, error: invoiceLoadError } = await db
        .from("invoices")
        .select("*")
        .eq("company_id", companyId)
        .eq("id", invoiceId)
        .single();
      if (invoiceLoadError) throw invoiceLoadError;

      const { data: savedItems, error: itemsLoadError } = await db
        .from("invoice_items")
        .select(
          "id, product_id, item_name, description, quantity, unit_type, unit_price, total, is_optional, document_currency, original_currency, original_unit_price, converted_unit_price, exchange_rate, exchange_rate_source, exchange_rate_updated_at, tax_id, tax_name, tax_rate, tax_amount",
        )
        .eq("company_id", companyId)
        .eq("invoice_id", invoiceId)
        .order("sort_order", { ascending: true })
        .order("created_at", { ascending: true })
        .order("id", { ascending: true });
      if (itemsLoadError) throw itemsLoadError;

      setItemsDraft(
        (savedItems || []).length
          ? (savedItems || []).map((row: any) => ({
              id: row.id,
              product_id: row.product_id || null,
              item_name: String(row.item_name || row.description || ""),
              description: String(row.description || ""),
              quantity: Number(row.quantity || 0) || 0,
              unit_type: row.unit_type || "qty",
              unit_price: Number(row.unit_price || 0) || 0,
              total: Number(row.total || 0) || 0,
              is_optional: row.is_optional === true,
              document_currency: row.document_currency || null,
              original_currency: row.original_currency || null,
              original_unit_price:
                row.original_unit_price === null || row.original_unit_price === undefined
                  ? null
                  : Number(row.original_unit_price),
              converted_unit_price:
                row.converted_unit_price === null || row.converted_unit_price === undefined
                  ? null
                  : Number(row.converted_unit_price),
              exchange_rate:
                row.exchange_rate === null || row.exchange_rate === undefined
                  ? null
                  : Number(row.exchange_rate),
              exchange_rate_source: row.exchange_rate_source || null,
              exchange_rate_updated_at: row.exchange_rate_updated_at || null,
              tax_id: row.tax_id || null,
              tax_name: row.tax_name || null,
              tax_rate:
                row.tax_rate === null || row.tax_rate === undefined ? 0 : Number(row.tax_rate),
              tax_amount:
                row.tax_amount === null || row.tax_amount === undefined
                  ? 0
                  : Number(row.tax_amount),
            }))
          : [],
      );
      setLoadedInvoiceItemCount((savedItems || []).length);
      setSelected(saved as Invoice);
      await fetch();
      if (draft.estimate_id) await fetchEstimates();
      if (closeAfterSave) {
        setDrawerOpen(false);
        setDrawerMode("view");
        setEditItem(null);
      } else if (options.returnToView) {
        setSelected(saved as Invoice);
        setEditItem(null);
        setDrawerMode("view");
        setDrawerOpen(true);
      } else {
        setEditItem(saved as Invoice);
        setDrawerMode("edit");
      }
      if (!silent) {
        const savedAsSent = nextStatus === "Sent";
        const savedAsDraft = nextStatus === "Draft";
        void sendInvoiceNotification(
          savedAsSent
            ? "Factura enviada"
            : editItem
              ? "Factura actualizada"
              : "Borrador de factura guardado",
          savedAsSent
            ? `${record.number} fue marcada como enviada.`
            : savedAsDraft
              ? `${record.number} fue guardada como borrador.`
              : `${record.number} fue actualizada y mantiene su estado actual.`,
        );
        toast.success(
          savedAsSent
            ? "Factura marcada como enviada."
            : savedAsDraft
              ? "Borrador guardado."
              : "Factura actualizada.",
        );
      }
      return saved;
    } catch (err: any) {
      const message = err?.message || "No se pudo guardar la factura.";
      setEditorError(message);
      toast.error(message);
      return null;
    } finally {
      setEditorSaving(false);
    }
  };

  const editorInitialDraft = useMemo<InvoiceEditorDraft>(() => {
    const sourceData = readObject(editItem?.invoice_data);
    const today = new Date().toISOString().split("T")[0];
    const dueDefault = new Date(Date.now() + 30 * 86400000).toISOString().split("T")[0];
    const product = editItem?.product_id
      ? products.find((item) => item.id === editItem.product_id)
      : null;
    const proposal = editItem?.proposal_id
      ? proposals.find((item) => item.id === editItem.proposal_id)
      : null;
    const currency =
      getInvoiceDisplayCurrency(
        editItem ||
          ({
            product_id: product?.id || null,
            proposal_id: proposal?.id || null,
            invoice_data: sourceData,
          } as Invoice),
      ) ||
      product?.currency ||
      proposal?.currency ||
      "USD";
    return {
      number: editItem?.number || `FACT-${Date.now().toString().slice(-6)}`,
      fiscalReceiptType: readTextValue(sourceData.fiscalReceiptType) === "B01" ? "B01" : "none",
      fiscalSequence: Number(sourceData.fiscalSequence || 380),
      fiscalNcf: readTextValue(sourceData.fiscalNcf) || null,
      status: editItem?.status || "Draft",
      client_id: editItem?.client_id || null,
      proposal_id: editItem?.proposal_id || null,
      estimate_id: editItem?.estimate_id || null,
      product_id: editItem?.product_id || null,
      currency,
      date_issued: editItem?.date_issued || today,
      due_date: editItem?.due_date || dueDefault,
      notes: editItem?.notes || null,
      clientName: readTextValue(sourceData.clientName) || null,
      clientCompany: readTextValue(sourceData.clientCompany) || null,
      clientEmail: readTextValue(sourceData.clientEmail) || null,
      clientPhone: readTextValue(sourceData.clientPhone) || null,
      clientAddress: readTextValue(sourceData.clientAddress) || null,
      clientTaxId: readTextValue(sourceData.clientTaxId) || null,
      issuerName: readTextValue(sourceData.issuerName) || null,
      issuerTaxId: readTextValue(sourceData.issuerTaxId) || null,
      issuerEmail: readTextValue(sourceData.issuerEmail) || null,
      issuerPhone: readTextValue(sourceData.issuerPhone) || null,
      issuerAddress: readTextValue(sourceData.issuerAddress) || null,
      issuerWebsite: readTextValue(sourceData.issuerWebsite) || null,
      relatedProposalNumber:
        readTextValue(sourceData.relatedProposalNumber) || proposal?.number || null,
      relatedProposalTitle:
        readTextValue(sourceData.relatedProposalTitle) || proposal?.title || null,
      productName: readTextValue(sourceData.productName) || product?.name || null,
      taxId: readTextValue(sourceData.taxId) || null,
      taxName: readTextValue(sourceData.taxName) || null,
      taxRate: sourceData.taxRate == null ? null : Number(sourceData.taxRate),
      tax: Number(editItem?.tax || 0) || 0,
      discount: Number(editItem?.discount || 0) || 0,
      legacySubtotal: Number(editItem?.subtotal || 0) || 0,
      items: itemsDraft.map((item) => ({
        id: item.id,
        product_id: item.product_id || null,
        item_name: item.item_name || item.description || "",
        description: item.description,
        quantity: Number(item.quantity || 0) || 0,
        unit_type: item.unit_type || "qty",
        unit_price: Number(item.unit_price || 0) || 0,
        total: Number(item.total || 0) || 0,
        is_optional: item.is_optional === true,
        document_currency: item.document_currency || currency,
        original_currency: item.original_currency || currency,
        original_unit_price: item.original_unit_price ?? item.unit_price ?? 0,
        converted_unit_price: item.converted_unit_price ?? item.unit_price ?? 0,
        exchange_rate: item.exchange_rate ?? null,
        exchange_rate_source: item.exchange_rate_source || null,
        exchange_rate_updated_at: item.exchange_rate_updated_at || null,
        tax_id: item.tax_id || null,
        tax_name: item.tax_name || null,
        tax_rate: item.tax_rate ?? 0,
        tax_amount: item.tax_amount ?? 0,
      })),
    };
  }, [editItem, itemsDraft, products, proposals]);

  if (loading || !financialBalancesReady) return <LoadingState />;

  const invData =
    editItem?.invoice_data && typeof editItem.invoice_data === "object"
      ? (editItem.invoice_data as Record<string, any>)
      : {};
  const selectedInvoiceData = readObject(selected?.invoice_data);
  const selectedCurrency = selected ? getInvoiceDisplayCurrency(selected) : "USD";
  const selectedClient = selected?.client_id ? clientsById[selected.client_id] : null;
  const selectedProposal = selected?.proposal_id ? proposalsById[selected.proposal_id] : null;
  const selectedEstimate = selected?.estimate_id
    ? estimates.find((estimate) => estimate.id === selected.estimate_id)
    : null;
  const selectedProduct = selected?.product_id ? productsById[selected.product_id] : null;
  const selectedBalance =
    selectedFinancialBalance ??
    (selected
      ? (getFinancialBalance(selected)?.outstandingBalance ?? getInvoiceBalance(selected))
      : 0);
  const selectedSummaryFields = selected
    ? [
        ...(getInvoiceFiscalNumber(selected)
          ? [
              { label: "NCF", value: getInvoiceFiscalNumber(selected), mono: true },
              { label: "Número interno", value: selected.number, mono: true },
            ]
          : [{ label: "Número", value: selected.number, mono: true }]),
        { label: "Cliente", value: getClientLabel(selected) },
        {
          label: "Contacto",
          value:
            readTextValue(selectedInvoiceData.clientName) ||
            selectedClient?.contact_person ||
            readTextValue(selectedInvoiceData.clientEmail) ||
            selectedClient?.email ||
            null,
        },
        { label: "Producto / servicio", value: getProductName(selected) },
        {
          label: "Cotización",
          value: selectedEstimate
            ? `${selectedEstimate.number ? `EST-${selectedEstimate.number} · ` : ""}${selectedEstimate.title}`
            : selected.estimate_id ? "Cotización vinculada" : null,
        },
        {
          label: "Propuesta",
          value:
            getProposalNumber(selected) !== "—"
              ? `${getProposalNumber(selected)}${getProposalTitle(selected) !== "—" ? ` · ${getProposalTitle(selected)}` : ""}`
              : null,
        },
        { label: "Proyecto", value: linkedProjectId ? "Proyecto confirmado" : null },
        { label: "Fecha emitida", value: formatInvoiceDate(selected.date_issued) },
        { label: "Vencimiento", value: formatInvoiceDueDate(selected.due_date) },
        { label: "Enviada", value: formatInvoiceDateTime(selected.sent_at) },
        { label: "Vista", value: formatInvoiceDateTime(selected.viewed_at) },
        {
          label: "Pagada",
          value: isFinanciallyPaid(selected) ? formatInvoiceDateTime(selected.paid_at) : null,
        },
      ]
    : [];
  const issuerCompanyAddress = [issuerCompany?.address, issuerCompany?.city, issuerCompany?.country]
    .map((value) => readTextValue(value))
    .filter(Boolean)
    .join(", ");

  const selectedIssuerFields = [
    {
      label: "Nombre",
      value: readTextValue(selectedInvoiceData.issuerName) || issuerCompany?.company_name || null,
    },
    {
      label: "ID fiscal",
      value: readTextValue(selectedInvoiceData.issuerTaxId) || issuerCompany?.tax_id || null,
    },
    {
      label: "Registro mercantil",
      value:
        readTextValue(selectedInvoiceData.issuerCommercialRegistrationNumber) ||
        issuerCompany?.commercial_registration_number ||
        null,
    },
    {
      label: "Correo",
      value: readTextValue(selectedInvoiceData.issuerEmail) || issuerCompany?.email || null,
    },
    {
      label: "Teléfono",
      value: readTextValue(selectedInvoiceData.issuerPhone) || issuerCompany?.phone || null,
    },
    {
      label: "Dirección",
      value: readTextValue(selectedInvoiceData.issuerAddress) || issuerCompanyAddress || null,
    },
    {
      label: "Sitio web",
      value: readTextValue(selectedInvoiceData.issuerWebsite) || issuerCompany?.website || null,
    },
  ];
  const selectedClientFields = selected
    ? [
        {
          label: "Nombre",
          value: readTextValue(selectedInvoiceData.clientName) || selectedClient?.contact_person,
        },
        {
          label: "Empresa",
          value:
            readTextValue(selectedInvoiceData.clientCompany) ||
            selectedClient?.company_name ||
            readTextValue(selectedInvoiceData.clientName) ||
            selectedClient?.contact_person,
        },
        {
          label: "Correo",
          value: readTextValue(selectedInvoiceData.clientEmail) || selectedClient?.email,
        },
        { label: "Teléfono", value: readTextValue(selectedInvoiceData.clientPhone) },
        { label: "ID fiscal", value: readTextValue(selectedInvoiceData.clientTaxId) },
        {
          label: "Dirección",
          value: mergeAddressParts(
            selectedInvoiceData.clientAddress,
            selectedClient?.address,
            selectedClient?.city,
            selectedClient?.country,
          ),
        },
        {
          label: "Producto / servicio",
          value:
            selectedProduct?.name ||
            readTextValue(selectedInvoiceData.productName) ||
            readTextValue(selectedProposal?.title),
        },
      ]
    : [];
  const selectedActivity = selected
    ? ([
        {
          key: "created",
          title: "Factura creada",
          description: selected.number,
          rawDate: selected.created_at,
        },
        {
          key: "updated",
          title: "Factura actualizada",
          description: selected.number,
          rawDate:
            selected.updated_at && selected.updated_at !== selected.created_at
              ? selected.updated_at
              : null,
        },
        {
          key: "sent",
          title: "Factura enviada",
          description: "La factura tiene fecha de envío registrada.",
          rawDate: selected.sent_at,
        },
        {
          key: "viewed",
          title: "Factura vista",
          description: "La factura tiene fecha de visualización registrada.",
          rawDate: selected.viewed_at,
        },
        {
          key: "paid",
          title: "Factura pagada",
          description: "La factura tiene fecha de pago registrada.",
          rawDate: isFinanciallyPaid(selected) ? selected.paid_at : null,
        },
      ]
        .filter((event) => event.rawDate)
        .sort(
          (a, b) => new Date(String(b.rawDate)).getTime() - new Date(String(a.rawDate)).getTime(),
        )
        .map((event) => ({
          key: event.key,
          title: event.title,
          description: event.description,
          date: formatInvoiceDateTime(event.rawDate),
        })) as InvoiceActivityEvent[])
    : [];
  const selectedDetailActions = selected ? renderActionsMenu(selected, { inline: true }) : null;
  const workspaceInvoice =
    selected ||
    editItem ||
    (drawerMode === "create"
      ? ({
          id: "__new_invoice__",
          company_id: profile?.company_id || "",
          number: editorInitialDraft.number,
          client_id: null,
          status: "Draft",
          date_issued: editorInitialDraft.date_issued,
          due_date: editorInitialDraft.due_date,
          total: 0,
          subtotal: 0,
          tax: 0,
          discount: 0,
          invoice_data: {},
        } as Invoice)
      : null);

  return (
    <div data-demo="invoices-main" className="min-h-dvh space-y-3 bg-white p-4 sm:p-6 md:space-y-5">
      <GlobalKpiStrip
        title="Facturas"
        subtitle="Cobros, vencimientos y facturación"
        actionLabel="Nueva factura"
        onAction={() => {
          setSelected(null);
          setEditItem(null);
          setEditorPaymentFeedback(null);
          setDrawerMode("create");
          setDrawerOpen(true);
        }}
        items={[
          {
            key: "pending",
            label: "Pendiente por cobrar",
            value:
              invoiceMetrics.find((metric) => metric.key === "pending")?.value ||
              formatInvoiceMoney(0, currencySettings.baseCurrency),
            helper: `${filtered.length} visibles de ${data.length} facturas`,
            icon: Receipt,
            tone: "orange",
            onClick: () => {
              setOperationalFilter((current) => (current === "pending" ? "all" : "pending"));
              setStatusFilter("all");
            },
            meta: [
              {
                label: "Vencidas",
                value: data.filter((invoice) => invoiceState(invoice).isOverdue).length,
                tone: "red",
              },
              {
                label: "Pagadas",
                value: data.filter((invoice) => isFinanciallyPaid(invoice)).length,
                tone: "green",
              },
              {
                label: "Borradores",
                value: data.filter((invoice) => isInvoiceDraft(invoice)).length,
                tone: "neutral",
              },
            ],
          },
        ]}
      >
        <div className="grid min-w-0 flex-1 grid-cols-2 gap-2">
          <Select value={statusFilter} onValueChange={setStatusFilter}>
            <CrmDetailSelectTrigger className="h-9 text-[12px]">
              <SelectValue placeholder="Documento" />
            </CrmDetailSelectTrigger>
            <SelectContent align="end">
              <SelectItem value="all">Todos los documentos</SelectItem>
              {INVOICE_DOCUMENT_STATUSES.map((status) => (
                <SelectItem key={status} value={status}>
                  {displayInvoiceStatus(status)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select
            value={dueFilter}
            onValueChange={(value) => setDueFilter(value as InvoiceDueFilter)}
          >
            <CrmDetailSelectTrigger className="h-9 text-[12px]">
              <SelectValue placeholder="Vencimiento" />
            </CrmDetailSelectTrigger>
            <SelectContent align="end">
              <SelectItem value="all">Todo vencimiento</SelectItem>
              <SelectItem value="today">Hoy</SelectItem>
              <SelectItem value="week">Próximos 7 días</SelectItem>
              <SelectItem value="month">Próximos 31 días</SelectItem>
              <SelectItem value="overdue">Vencidas</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </GlobalKpiStrip>
      <div className="max-md:hidden">
        <PageHeader title="Facturas" subtitle={`${filtered.length} facturas`} />
      </div>
      <div className="hidden gap-3 md:grid md:grid-cols-4">
        {invoiceMetrics.map((metric) => (
          <InvoiceKpi
            key={metric.key}
            label={metric.label}
            value={metric.value}
            active={metric.active}
            tone={
              metric.tone === "success"
                ? "success"
                : metric.tone === "danger"
                  ? "danger"
                  : metric.key === "pending"
                    ? "warning"
                    : "neutral"
            }
            onClick={() => {
              const next = metric.key as InvoiceOperationalFilter;
              setOperationalFilter((current) => (current === next ? "all" : next));
              setStatusFilter("all");
            }}
          />
        ))}
      </div>

      <DataCard
        className="rounded-none border-x-0 border-y border-slate-100 bg-white shadow-none max-md:overflow-hidden max-md:border-0 max-md:bg-transparent"
        noPadding
      >
        <div data-demo="invoices-list" className="space-y-0 p-0">
          <div className="hidden border-b border-slate-100 px-4 py-3 md:flex md:items-center md:gap-3 sm:px-5">
            <Select
              value={operationalFilter}
              onValueChange={(value) => setOperationalFilter(value as InvoiceOperationalFilter)}
            >
              <CrmDetailSelectTrigger className="w-36">
                <SelectValue placeholder="Operación" />
              </CrmDetailSelectTrigger>
              <SelectContent>
                <SelectItem value="all">Operación</SelectItem>
                <SelectItem value="pending">Pendientes</SelectItem>
                <SelectItem value="overdue">Vencidas</SelectItem>
                <SelectItem value="paid">Pagadas</SelectItem>
                <SelectItem value="draft">Borradores</SelectItem>
              </SelectContent>
            </Select>
            <Select value={statusFilter} onValueChange={setStatusFilter}>
              <CrmDetailSelectTrigger className="w-36">
                <SelectValue placeholder="Documento" />
              </CrmDetailSelectTrigger>
              <SelectContent>
                <SelectItem value="all">Documento</SelectItem>
                {INVOICE_DOCUMENT_STATUSES.map((status) => (
                  <SelectItem key={status} value={status}>
                    {displayInvoiceStatus(status)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={clientFilter} onValueChange={setClientFilter}>
              <CrmDetailSelectTrigger className="w-44">
                <SelectValue placeholder="Cliente" />
              </CrmDetailSelectTrigger>
              <SelectContent>
                <SelectItem value="all">Cliente</SelectItem>
                {clients.map((client) => (
                  <SelectItem key={client.id} value={client.id}>
                    {client.contact_person
                      ? `${client.company_name} · ${client.contact_person}`
                      : client.company_name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select
              value={dueFilter}
              onValueChange={(value) => setDueFilter(value as InvoiceDueFilter)}
            >
              <CrmDetailSelectTrigger className="w-40">
                <SelectValue placeholder="Vencimiento" />
              </CrmDetailSelectTrigger>
              <SelectContent>
                <SelectItem value="all">Vencimiento</SelectItem>
                <SelectItem value="today">Hoy</SelectItem>
                <SelectItem value="week">Próximos 7 días</SelectItem>
                <SelectItem value="month">Próximos 31 días</SelectItem>
                <SelectItem value="overdue">Vencidas</SelectItem>
              </SelectContent>
            </Select>
            <Select
              value={amountFilter}
              onValueChange={(value) => setAmountFilter(value as InvoiceAmountFilter)}
            >
              <CrmDetailSelectTrigger className="w-36">
                <SelectValue placeholder="Monto" />
              </CrmDetailSelectTrigger>
              <SelectContent>
                <SelectItem value="all">Monto</SelectItem>
                <SelectItem value="lt1000">Menos de 1K</SelectItem>
                <SelectItem value="1000_5000">1K a 5K</SelectItem>
                <SelectItem value="5000_10000">5K a 10K</SelectItem>
                <SelectItem value="gte10000">10K o más</SelectItem>
              </SelectContent>
            </Select>
            <Button
              type="button"
              className="h-9 rounded-md bg-blue-600 px-3 text-sm font-normal text-white shadow-none hover:bg-blue-700"
              onClick={() => {
                setSelected(null);
                setEditItem(null);
                setEditorPaymentFeedback(null);
                setDrawerMode("create");
                setDrawerOpen(true);
              }}
            >
              Nueva factura
            </Button>
          </div>

          {activeFilterCount > 0 ? (
            <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 px-4 py-2 text-xs font-normal text-slate-500 sm:px-5">
              <span>
                {activeFilterCount} filtro{activeFilterCount === 1 ? "" : "s"} activo
                {activeFilterCount === 1 ? "" : "s"}
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 rounded-none border-0 border-b border-slate-200 bg-white px-0 font-normal shadow-none hover:bg-white"
                onClick={resetFilters}
              >
                Restablecer filtros
              </Button>
            </div>
          ) : null}

          {error ? (
            <div className="rounded-lg border bg-destructive/5 px-3 py-2 text-sm text-destructive">
              Error al cargar facturas: {error}
            </div>
          ) : null}

          {filtered.length === 0 ? (
            <EmptyState
              icon={<Receipt className="h-6 w-6" />}
              title="No hay facturas"
              description={
                activeFilterCount > 0
                  ? "No hay facturas que coincidan con los filtros activos."
                  : "Crea tu primera factura."
              }
              actionLabel={activeFilterCount > 0 ? "Restablecer filtros" : "Nueva factura"}
              onAction={() => {
                if (activeFilterCount > 0) {
                  resetFilters();
                  return;
                }
                setSelected(null);
                setEditItem(null);
                setEditorPaymentFeedback(null);
                setDrawerMode("create");
                setDrawerOpen(true);
              }}
            />
          ) : (
            <>
              <div className="hidden overflow-x-auto border-y border-slate-100 md:block">
                <Table>
                  <TableHeader>
                    <TableRow className="bg-white">
                      <TableHead className="min-w-[280px] pl-4">Factura</TableHead>
                      <TableHead>Documento</TableHead>
                      <TableHead className="min-w-[120px]">Emitida</TableHead>
                      <TableHead className="min-w-[140px]">Vencimiento</TableHead>
                      <TableHead className="min-w-[140px] text-right">Total</TableHead>
                      <TableHead className="min-w-[150px]">Cobro</TableHead>
                      <TableHead className="min-w-[160px] pr-4 text-right">Acción</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filtered.map((invoice, index) => {
                      const hasProject = Boolean(projectByInvoiceId[invoice.id]);
                      const currency = getInvoiceDisplayCurrency(invoice);
                      return (
                        <TableRow
                          key={invoice.id}
                          className="cursor-pointer hover:bg-muted/40"
                          onClick={() => openInvoiceDetail(invoice)}
                        >
                          <TableCell
                            data-demo={index === 0 ? "invoice-first-row" : undefined}
                            className="pl-4"
                          >
                            <div className="min-w-0">
                              <div className="flex min-w-0 items-center gap-2">
                                <span className="truncate font-normal text-slate-950">
                                  {getInvoiceDisplayNumber(invoice)}
                                </span>
                                <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-500">
                                  {getProposalNumber(invoice)}
                                </span>
                              </div>
                              <div className="mt-1 truncate text-sm text-muted-foreground">
                                {getClientLabel(invoice)}
                              </div>
                              <div className="mt-0.5 truncate text-xs text-muted-foreground">
                                {getProductName(invoice)}
                              </div>
                            </div>
                          </TableCell>
                          <TableCell data-demo={index === 0 ? "invoice-status" : undefined}>
                            <InlineStatusSelect
                              value={invoiceState(invoice).documentStatus}
                              options={documentActionOptions(invoice)}
                              onChange={(nextStatus) => applyStatusQuick(invoice, nextStatus)}
                            />
                          </TableCell>
                          <TableCell className="text-sm text-muted-foreground">
                            {formatInvoiceDate(invoice.date_issued)}
                          </TableCell>
                          <TableCell className="text-sm text-muted-foreground">
                            {invoiceDueLabel(invoice)}
                          </TableCell>
                          <TableCell className="text-right font-normal">
                            {formatInvoiceMoney(invoice.total, currency)}
                          </TableCell>
                          <TableCell className="text-sm font-normal text-muted-foreground">
                            {collectionLabel(invoice)}
                          </TableCell>
                          <TableCell className="pr-4 text-right">
                            <div
                              className="flex items-center justify-end gap-2"
                              onClick={(event) => {
                                event.preventDefault();
                                event.stopPropagation();
                              }}
                            >
                              <CrmDetailLineButton
                                type="button"
                                className="h-8 bg-transparent px-0 hover:bg-transparent"
                                onClick={() => runPrimaryInvoiceAction(invoice)}
                              >
                                {getInvoicePrimaryAction(
                                  { ...invoice, status: getFinancialInvoiceStatus(invoice) },
                                  hasProject,
                                )}
                              </CrmDetailLineButton>
                              {renderActionsMenu(invoice)}
                            </div>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>

              <div className="grid min-w-0 gap-3 overflow-hidden md:hidden">
                {filtered.map((invoice) => {
                  const hasProject = Boolean(projectByInvoiceId[invoice.id]);
                  return (
                    <InvoiceMobileCard
                      key={invoice.id}
                      number={getInvoiceDisplayNumber(invoice)}
                      client={getClientLabel(invoice)}
                      service={getProductName(invoice)}
                      proposal={getProposalNumber(invoice)}
                      status={invoiceState(invoice).documentStatus}
                      total={formatInvoiceMoney(invoice.total, getInvoiceDisplayCurrency(invoice))}
                      dueLabel={invoiceDueLabel(invoice)}
                      collectionLabel={collectionLabel(invoice)}
                      actionMenu={renderActionsMenu(invoice)}
                      statusOptions={documentActionOptions(invoice)}
                      onStatusChange={(nextStatus) => applyStatusQuick(invoice, nextStatus)}
                      onOpen={() => openInvoiceDetail(invoice)}
                      onOpenProject={
                        hasProject ? () => viewProject(projectByInvoiceId[invoice.id]) : undefined
                      }
                    />
                  );
                })}
              </div>
            </>
          )}
        </div>
      </DataCard>

      {drawerOpen && workspaceInvoice ? (
        <InvoiceWorkspaceDialog
          open={drawerOpen}
          onOpenChange={(open) => {
            setDrawerOpen(open);
            if (!open) {
              setSelected(null);
              setEditItem(null);
              setDrawerMode("view");
            }
          }}
          invoice={workspaceInvoice}
          workspaceMode={drawerMode}
          editorConfig={
            drawerMode !== "view"
              ? {
                  initialDraft: editorInitialDraft,
                  clients,
                  products,
                  estimates,
                  taxes: salesTaxes,
                  livePreview: true,
                  issuerDefaults: issuerCompany,
                  saving: editorSaving,
                  error: editorError,
                  onCancel: () => {
                    if (drawerMode === "edit" && editItem) {
                      setSelected(editItem);
                      setEditItem(null);
                      setDrawerMode("view");
                    } else {
                      setDrawerOpen(false);
                      setDrawerMode("view");
                      setEditItem(null);
                    }
                  },
                  onSaveDraft: async (draft) => {
                    await saveEditorDraft(draft, drawerMode === "edit" ? draft.status : "Draft", {
                      closeAfterSave: false,
                      returnToView: true,
                    });
                  },
                  onConfirmSend: async (draft) => {
                    await saveEditorDraft(draft, "Sent", {
                      closeAfterSave: false,
                      returnToView: true,
                    });
                  },
                }
              : undefined
          }
          financialStatus={selected ? getFinancialInvoiceStatus(selected) : "Draft"}
          hasPartialPayment={selected ? invoiceState(selected).hasPartialPayment : false}
          actions={drawerMode === "view" ? selectedDetailActions : null}
          summaryFields={selected ? selectedSummaryFields : []}
          issuerFields={selected ? selectedIssuerFields : []}
          clientFields={selected ? selectedClientFields : []}
          items={selected ? detailItems : []}
          itemsLoading={selected ? detailItemsLoading : false}
          itemsError={selected ? detailItemsError : null}
          activity={selected ? selectedActivity : []}
          currency={selected ? selectedCurrency : editorInitialDraft.currency}
          total={formatInvoiceMoney(selected?.total || 0, selectedCurrency)}
          balance={formatInvoiceMoney(selectedBalance, selectedCurrency)}
          subtotal={formatInvoiceMoney(selected?.subtotal || 0, selectedCurrency)}
          tax={formatInvoiceMoney(selected?.tax || 0, selectedCurrency)}
          discount={formatInvoiceMoney(selected?.discount || 0, selectedCurrency)}
          notes={selected?.notes}
          formatMoney={formatInvoiceMoney}
          paymentReceiptsRefreshKey={paymentReceiptsRefreshKey}
          canEditNotes={can("invoices.edit")}
          canManageReminders={can("invoices.edit")}
          canRegisterPayment={canCreatePayment}
          registerPaymentDisabledReason={
            selected && isInvoiceCancelled(selected)
              ? "No se pueden registrar pagos en una factura cancelada."
              : selected && isInvoiceDraft(selected)
                ? DRAFT_INVOICE_PAYMENT_MESSAGE
                : selected && !isFinanciallyPending(selected)
                  ? "Esta factura no tiene saldo pendiente. Puedes gestionar los pagos existentes."
                  : undefined
          }
          onRegisterPayment={() => selected && void registerPayment(selected)}
        />
      ) : null}

      <PaymentFormDialog
        open={paymentDialogOpen}
        mode="invoice"
        onOpenChange={(open) => {
          setPaymentDialogOpen(open);
          if (
            !open &&
            !paymentCreatedRef.current &&
            editorPaymentFeedback?.status === "preparing"
          ) {
            setEditorPaymentFeedback(null);
          }
        }}
        initialValues={paymentInitialValues}
        onCreated={(result: PaymentFormCreatedResult) => {
          paymentCreatedRef.current = true;
          setPaymentReceiptsRefreshKey((current) => current + 1);
          const amount = Number(result.payment.amount || 0) || 0;
          const reference = String(result.payment.reference || "").trim();
          if (result.projectId && result.payment.invoice_id) {
            const invoiceId = String(result.payment.invoice_id);
            setLinkedProjectId(result.projectId);
            setProjectByInvoiceId((prev) => ({ ...prev, [invoiceId]: result.projectId! }));
          }
          void fetch();
          setEditorPaymentFeedback({
            status: "registered",
            title: "Pago registrado",
            description: [
              reference ? reference : null,
              amount > 0 ? formatInvoiceMoney(amount, selectedCurrency) : null,
              result.becamePaid ? "Factura pagada." : null,
              result.remainingBalance != null && result.remainingBalance > 0
                ? `Saldo pendiente: ${formatInvoiceMoney(result.remainingBalance, selectedCurrency)}`
                : null,
              result.projectCreated ? "Proyecto creado." : null,
              result.receiptUploaded
                ? "Comprobante adjunto."
                : result.receiptUploadError
                  ? "No se pudo adjuntar el comprobante."
                  : "Sin comprobante adjunto.",
            ]
              .filter(Boolean)
              .join(" · "),
          });
          toast.success("Pago registrado en la factura.");
        }}
      />

      <Dialog
        open={Boolean(voidInvoiceTarget)}
        onOpenChange={(open) => {
          if (open || voidInvoiceSaving) return;
          setVoidInvoiceTarget(null);
          setVoidInvoiceReason("");
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Anular factura</DialogTitle>
            <DialogDescription>
              {voidInvoiceTarget?.number
                ? `La factura ${voidInvoiceTarget.number} pasará a Cancelada. La factura no se eliminará.`
                : "La factura pasará a Cancelada. La factura no se eliminará."}{" "}
              Anota el motivo. Si tiene pagos aplicados o ya está pagada, primero habrá que
              revertirlos o reembolsarlos.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <label htmlFor="invoice-void-reason" className="text-sm font-medium text-slate-700">
              Motivo de anulación <span className="text-destructive">*</span>
            </label>
            <Textarea
              id="invoice-void-reason"
              value={voidInvoiceReason}
              onChange={(event) => setVoidInvoiceReason(event.target.value)}
              placeholder="Ej. Se emitió al cliente equivocado"
              maxLength={1000}
              disabled={voidInvoiceSaving}
              autoFocus
            />
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setVoidInvoiceTarget(null);
                setVoidInvoiceReason("");
              }}
              disabled={voidInvoiceSaving}
            >
              Volver
            </Button>
            <Button
              type="button"
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => void confirmVoidInvoice()}
              disabled={voidInvoiceSaving || !voidInvoiceReason.trim()}
            >
              {voidInvoiceSaving ? "Anulando…" : "Confirmar anulación"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={!!deleteId}
        onOpenChange={(o) => {
          if (!o) setDeleteId(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Eliminar factura</AlertDialogTitle>
            <AlertDialogDescription>Esta acción no se puede deshacer.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={async () => {
                try {
                  await remove(deleteId!);
                  toast.success("Factura eliminada");
                  setDeleteId(null);
                  setSelected(null);
                  setEditItem(null);
                  setDrawerOpen(false);
                  setDrawerMode("view");
                } catch (err: any) {
                  toast.error(err.message);
                }
              }}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Eliminar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Drawer handles view/create/edit */}
    </div>
  );
}
