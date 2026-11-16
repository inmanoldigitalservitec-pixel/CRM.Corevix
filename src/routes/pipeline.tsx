import { createFileRoute } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BriefcaseBusiness,
  Calendar as CalendarIcon,
  Archive,
  Check,
  Grid2X2,
  List,
  SlidersHorizontal,
  Trophy,
  DollarSign,
  Eye,
  ExternalLink,
  Info,
  Mail,
  MessageCircle,
  MoreHorizontal,
  Phone,
  Plus,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { openCommercialFollowUp } from "@/components/commercial-follow-ups/global-commercial-follow-up-host";
import { CommercialTimelinePanel } from "@/components/commercial-follow-ups/commercial-timeline-panel";
import { openGlobalReminderCreate } from "@/components/calendar/global-reminder-create-host";
import { TaskCreateDialog } from "@/components/tasks/task-detail-dialog";
import { useCompanyCurrencySettings } from "@/hooks/use-company-currency";
import { useIsMobile } from "@/hooks/use-mobile";
import {
  convertToBaseCurrency,
  formatCurrencyAmount,
  getCurrencyInputMode,
  getCurrencyStep,
  normalizeCurrency,
  normalizeCurrencyAmount,
  type CurrencyCode,
} from "@/lib/currency";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { crmFormStyles } from "@/components/crm/crm-form-shell";
import { ClientProspectSearchSelect } from "@/components/crm/client-prospect-search-select";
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
import { DetailSheet } from "@/components/crm/detail-sheet";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  CrmDetailActionGrid,
  CrmDetailLineButton,
  CrmDetailSelectTrigger,
  CrmDetailSummaryGrid,
} from "@/components/crm/crm-detail-layout";
import { toast } from "sonner";
import { LoadingMetrics } from "@/components/crm/loading-state";
import { EmptyState } from "@/components/crm/empty-state";
import { PageHeader } from "@/components/crm/page-header";
import { EstimateStatusActions } from "@/components/estimates/estimate-status-actions";
import { ProposalDocumentDialog } from "@/components/proposals/proposal-document-dialog";
import { OpportunityQuoteProducts } from "@/components/estimates/opportunity-quote-products";
import { acceptedOpportunityProducts } from "@/lib/estimates/opportunity-products";
import { estimateStatusActions } from "@/lib/estimates/status";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { useRealtimeTable } from "@/hooks/use-realtime-table";
import { usePermissions } from "@/hooks/use-permissions";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Checkbox } from "@/components/ui/checkbox";
import { logActivityEvent } from "@/lib/activity-log";
import { isLostDealStageValue, isWonDealStageValue, normalizeStage } from "@/lib/crm/status";
import { fetchAllPages } from "@/lib/fetch-all-pages";
import { findLeadClientMatches } from "@/lib/lead-client-match";
import { projectBudgetFromSale } from "@/lib/crm/project-budget";

export const Route = createFileRoute("/pipeline")({
  validateSearch: (search: Record<string, unknown>): { dealId?: string } => ({
    dealId: typeof search.dealId === "string" ? search.dealId : undefined,
  }),
  component: PipelinePage,
  head: () => ({ meta: [{ title: "Pipeline — Corevix CRM" }] }),
});

interface DealStage {
  id: string;
  name: string;
  display_order: number;
  color: string | null;
}

interface Deal {
  id: string;
  name: string;
  value: number;
  currency?: string | null;
  base_currency?: string | null;
  exchange_rate?: number | null;
  exchange_rate_source?: string | null;
  exchange_rate_updated_at?: string | null;
  value_base?: number | null;
  probability: number | null;
  expected_close: string | null;
  stage: string;
  lead_id?: string | null;
  client_id?: string | null;
  assigned_to?: string | null;
  notes: string | null;
  created_at?: string;
  updated_at?: string;
}

type OpportunityEstimate = {
  id: string;
  deal_id: string;
  number: number | null;
  title: string;
  status: string;
  total: number | null;
  total_base: number | null;
  currency: string | null;
  date_issued: string | null;
  expiry_date: string | null;
  public_token: string | null;
  is_primary: boolean;
};

type ProductRow = {
  id: string;
  company_id: string;
  name: string;
  category: string | null;
  base_price: number | null;
  currency: string | null;
  is_active: boolean | null;
};

type ProposalRow = {
  id: string;
  deal_id: string | null;
  lead_id: string | null;
  product_id: string | null;
  created_at: string;
};

type ViewMode = "board" | "list";
type DealStatusFilter = "active" | "won" | "lost" | "all";
type AssignedFilter = "all" | "me" | "team" | "unassigned";
type CloseDatePreset = "any" | "today" | "week" | "month" | "range" | "none";

type CompanyTeamMember = {
  profile_id: string;
  user_id: string;
  full_name: string | null;
  email: string | null;
  is_active: boolean;
  role: string;
};

type LeadRow = {
  id: string;
  company_id: string;
  first_name: string | null;
  last_name: string | null;
  email: string | null;
  phone: string | null;
  whatsapp: string | null;
  company_name: string | null;
  source: string | null;
  source_channel: string | null;
  estimated_value?: number | null;
  currency?: string | null;
  notes?: string | null;
  product_interest?: string | null;
  status: string;
  assigned_to: string | null;
};

type ClientRow = {
  id: string;
  company_id: string;
  company_name: string | null;
  contact_person: string | null;
  email: string | null;
  phone: string | null;
  whatsapp: string | null;
  status: string | null;
};

type WonDealClientMatch = {
  client: ClientRow;
  reasons: Array<"email" | "phone" | "whatsapp">;
};

type TaskRow = {
  id: string;
  title: string;
  due_date: string | null;
  priority: string | null;
  status: string;
  assigned_to: string | null;
};

type DealReminderRow = {
  id: string;
  title: string;
  description: string | null;
  type: string;
  status: string;
  start_at: string;
  end_at: string | null;
  all_day: boolean;
};

function toNumber(value: unknown) {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : 0;
}

function money(value: unknown, currency?: string | null) {
  return formatCurrencyAmount(toNumber(value), currency || "USD");
}

function readDealBaseValue(deal: Deal, baseCurrency: CurrencyCode, usdToDopRate: number) {
  return convertToBaseCurrency(deal.value || 0, deal.currency || baseCurrency, {
    baseCurrency,
    usdToDopRate,
    rateSource: "manual",
    rateUpdatedAt: null,
  });
}

function clamp(n: number, min: number, max: number) {
  return Math.min(max, Math.max(min, n));
}

function normalizeHex(input: string) {
  const c = input.trim();
  if (!c) return null;
  if (c.startsWith("#")) {
    const hex = c.slice(1);
    if (hex.length === 3)
      return `#${hex[0]}${hex[0]}${hex[1]}${hex[1]}${hex[2]}${hex[2]}`.toLowerCase();
    if (hex.length === 6) return `#${hex}`.toLowerCase();
  }
  return null;
}

function hexToRgb(hex: string) {
  const n = hex.startsWith("#") ? hex.slice(1) : hex;
  const r = parseInt(n.slice(0, 2), 16);
  const g = parseInt(n.slice(2, 4), 16);
  const b = parseInt(n.slice(4, 6), 16);
  return { r, g, b };
}

function rgba(hex: string, a: number) {
  const h = normalizeHex(hex);
  if (!h) return `rgba(29, 98, 249, ${a})`;
  const { r, g, b } = hexToRgb(h);
  return `rgba(${r}, ${g}, ${b}, ${a})`;
}

function stageDefaults(name: string) {
  // Match the reference palette per stage name (falls back to keyword heuristics).
  const exact = name.trim();
  const exactMap: Record<string, string> = {
    "New Opportunity": "#1d62f9",
    Discovery: "#0891b2",
    Qualified: "#16a34a",
    "Proposal Preparation": "#7c3aed",
    "Proposal Sent": "#7c3aed",
    Negotiation: "#f97316",
    "Contract Sent": "#d97706",
    Won: "#16a34a",
    Lost: "#e11d48",
  };
  if (exactMap[exact]) return exactMap[exact];

  const s = exact.toLowerCase();
  if (s.includes("new")) return "#1d62f9";
  if (s.includes("discover")) return "#0891b2";
  if (s.includes("qualif")) return "#16a34a";
  if (s.includes("proposal")) return "#7c3aed";
  if (s.includes("negot")) return "#f97316";
  if (s.includes("contract")) return "#d97706";
  if (s.includes("won")) return "#16a34a";
  if (s.includes("lost")) return "#e11d48";
  return "#1d62f9";
}

const PIPELINE_STAGE_LABELS: Record<string, string> = {
  "new opportunity": "Nueva oportunidad",
  discovery: "Primer contacto",
  qualified: "Calificada",
  "proposal preparation": "Preparación de propuesta",
  "proposal sent": "Propuesta enviada",
  negotiation: "Negociación",
  "contract sent": "Contrato enviado",
  won: "Ganada",
  lost: "Perdida",
};

function getPipelineStageLabel(stageName: string) {
  return PIPELINE_STAGE_LABELS[stageName.trim().toLocaleLowerCase()] || stageName;
}

type PipelineKpiTone = "neutral" | "success" | "warning" | "danger" | "info";

function pipelineRiskTone(value: number, warningAt: number, dangerAt: number): PipelineKpiTone {
  if (value >= dangerAt) return "danger";
  if (value >= warningAt) return "warning";
  return "success";
}

function PipelineKpi({
  label,
  value,
  tone = "neutral",
  description,
}: {
  label: string;
  value: string | number;
  tone?: PipelineKpiTone;
  description?: string;
}) {
  const toneClass: Record<PipelineKpiTone, string> = {
    neutral: "text-slate-950",
    success: "text-emerald-600",
    warning: "text-orange-500",
    danger: "text-rose-600",
    info: "text-blue-600",
  };

  return (
    <div className="min-w-0 border-b border-slate-100 pb-3">
      <div className="flex items-center gap-1 text-xs font-normal uppercase text-slate-500">
        {label}
        {description ? (
          <span
            title={description}
            aria-label={description}
            tabIndex={0}
            className="inline-flex cursor-help normal-case outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
          >
            <Info aria-hidden="true" className="h-3.5 w-3.5" />
          </span>
        ) : null}
      </div>
      <div className={`mt-2 truncate text-xl font-normal ${toneClass[tone]}`}>{value}</div>
    </div>
  );
}

function isWonStageName(name: string) {
  return isWonDealStageValue(name);
}

function isLostStageName(name: string) {
  return isLostDealStageValue(name);
}

function parseIsoDateOnly(input: string) {
  // Expects YYYY-MM-DD. Returns Date at local midnight.
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(input);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (!Number.isFinite(y) || !Number.isFinite(mo) || !Number.isFinite(d)) return null;
  return new Date(y, mo - 1, d);
}

function startOfDay(date: Date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function normalizePhoneForWhatsApp(phone?: string | null) {
  if (!phone) return null;
  const digits = phone.replace(/\D/g, "");
  if (!digits) return null;
  if (digits.length === 10) return `1${digits}`;
  return digits;
}

function formatPersonName(first?: string | null, last?: string | null) {
  const full = `${first || ""} ${last || ""}`.trim();
  return full || null;
}

function formatDateLabel(input?: string | null) {
  if (!input) return "—";
  const d = parseIsoDateOnly(input) || new Date(input);
  if (Number.isNaN(d.getTime())) return input;
  return d.toLocaleDateString();
}

function formatDateTimeLabel(input?: string | null) {
  if (!input) return "—";
  const date = new Date(input);
  return Number.isNaN(date.getTime()) ? input : date.toLocaleString();
}

function estimateStatusLabel(status: string) {
  const labels: Record<string, string> = {
    Draft: "Borrador",
    Sent: "Enviada",
    Accepted: "Aceptada",
    Declined: "Rechazada",
    Expired: "Expirada",
    Converted: "Convertida",
  };
  return labels[status] || status;
}

function estimateStatusTone(status: string) {
  if (status === "Accepted" || status === "Converted") {
    return "bg-emerald-50 text-emerald-700";
  }
  if (status === "Declined" || status === "Expired") {
    return "bg-rose-50 text-rose-700";
  }
  if (status === "Sent") return "bg-blue-50 text-blue-700";
  return "bg-slate-100 text-slate-600";
}

function toIsoDateOnly(d: Date) {
  return d.toISOString().slice(0, 10);
}

function PipelinePage() {
  const routeSearch = Route.useSearch();
  const { settings: currencySettings } = useCompanyCurrencySettings();
  const { profile, user, roles } = useAuth();
  const { can } = usePermissions();
  const isMobile = useIsMobile();
  const [stages, setStages] = useState<DealStage[]>([]);
  const [deals, setDeals] = useState<Deal[]>([]);
  const [opportunityEstimates, setOpportunityEstimates] = useState<OpportunityEstimate[]>([]);
  const [invoiceByEstimateId, setInvoiceByEstimateId] = useState<Record<string, string>>({});
  const [updatingEstimateStatusId, setUpdatingEstimateStatusId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [selectedDeal, setSelectedDeal] = useState<Deal | null>(null);
  const [dealProposals, setDealProposals] = useState<
    Array<{
      id: string;
      title: string;
      status: string;
      created_at: string;
      client_id: string | null;
    }>
  >([]);
  const [proposalDialogOpen, setProposalDialogOpen] = useState(false);
  const [selectedProposalId, setSelectedProposalId] = useState<string | null>(null);
  const [proposalRevision, setProposalRevision] = useState(0);
  useEffect(() => {
    if (!selectedDeal?.id || !profile?.company_id) {
      setDealProposals([]);
      return;
    }
    let active = true;
    void (supabase as any)
      .from("proposals")
      .select("id,title,status,created_at,client_id")
      .eq("company_id", profile.company_id)
      .eq("deal_id", selectedDeal.id)
      .order("created_at", { ascending: false })
      .then(({ data }: any) => {
        if (active) setDealProposals(data || []);
      });
    return () => {
      active = false;
    };
  }, [selectedDeal?.id, profile?.company_id, proposalRevision]);
  useEffect(() => {
    if (!profile?.company_id || !opportunityEstimates.length) return;
    let active = true;
    const ids = opportunityEstimates.map((estimate) => estimate.id);
    void (supabase as any)
      .from("invoices")
      .select("id,estimate_id")
      .eq("company_id", profile.company_id)
      .in("estimate_id", ids)
      .then(({ data }: any) => {
        if (active)
          setInvoiceByEstimateId(
            Object.fromEntries(
              (data || []).map((invoice: any) => [invoice.estimate_id, invoice.id]),
            ),
          );
      });
    return () => {
      active = false;
    };
  }, [profile?.company_id, opportunityEstimates]);
  const [activeOpportunityTab, setActiveOpportunityTab] = useState("summary");
  const openedDealSearchRef = useRef<string | null>(null);
  const [editDeal, setEditDeal] = useState<Deal | null>(null);
  const [deleteDealId, setDeleteDealId] = useState<string | null>(null);
  const [archivedOpen, setArchivedOpen] = useState(false);
  const [archivedSearch, setArchivedSearch] = useState("");
  const [newDealStageOverride, setNewDealStageOverride] = useState<string | null>(null);
  const [draggedDealId, setDraggedDealId] = useState<string | null>(null);
  const [dragOverStage, setDragOverStage] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<ViewMode>(() =>
    typeof window !== "undefined" && window.matchMedia("(max-width: 767px)").matches
      ? "list"
      : "board",
  );
  const [boardStagePage, setBoardStagePage] = useState(0);
  const [newDeal, setNewDeal] = useState({
    name: "",
    value: "",
    currency: currencySettings.baseCurrency,
    probability: "0",
    expected_close: "",
    stage: "",
    source_type: "none",
    lead_id: "",
    client_id: "",
  });
  const [dealIdsByStage, setDealIdsByStage] = useState<Record<string, string[]>>({});
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [filters, setFilters] = useState<{
    status: DealStatusFilter;
    selectedStages: string[];
    assigned: AssignedFilter;
    valueMin: string;
    valueMax: string;
    probMin: string;
    probMax: string;
    closePreset: CloseDatePreset;
    closeFrom: string;
    closeTo: string;
    followUpStaleDays: string; // empty = off
  }>({
    status: "active",
    selectedStages: [],
    assigned: "all",
    valueMin: "",
    valueMax: "",
    probMin: "",
    probMax: "",
    closePreset: "any",
    closeFrom: "",
    closeTo: "",
    followUpStaleDays: "",
  });

  useEffect(() => {
    if (isMobile) setViewMode("list");
  }, [isMobile]);

  const effectiveViewMode = isMobile ? "list" : viewMode;

  const [team, setTeam] = useState<CompanyTeamMember[]>([]);
  const [closingAsWon, setClosingAsWon] = useState(false);
  const [closingAsLost, setClosingAsLost] = useState(false);
  const [lostDialogOpen, setLostDialogOpen] = useState(false);
  const [lostReason, setLostReason] = useState<string>("Precio");
  const [lostNote, setLostNote] = useState<string>("");
  const [convertClientDialogOpen, setConvertClientDialogOpen] = useState(false);
  const [convertingClient, setConvertingClient] = useState(false);
  const [pendingWonDealId, setPendingWonDealId] = useState<string | null>(null);
  const [wonDealClientMatches, setWonDealClientMatches] = useState<WonDealClientMatch[]>([]);
  const [selectedWonDealClientId, setSelectedWonDealClientId] = useState<string | null>(null);

  const [createProjectDialogOpen, setCreateProjectDialogOpen] = useState(false);
  const [creatingProject, setCreatingProject] = useState(false);
  const [projectCandidateDealId, setProjectCandidateDealId] = useState<string | null>(null);
  const [productCandidates, setProductCandidates] = useState<ProductRow[]>([]);

  const [dealLeadOptions, setDealLeadOptions] = useState<LeadRow[]>([]);
  const [dealClientOptions, setDealClientOptions] = useState<ClientRow[]>([]);
  const [dealSourceOptionsLoading, setDealSourceOptionsLoading] = useState(false);

  useEffect(() => {
    if (!profile?.company_id || !dialogOpen) return;

    const loadDealSourceOptions = async () => {
      setDealSourceOptionsLoading(true);
      try {
        const db = supabase as any;
        const [{ data: leadsData, error: leadsError }, { data: clientsData }] = await Promise.all([
          db
            .from("leads")
            .select(
              "id,company_id,first_name,last_name,company_name,email,phone,whatsapp,status,source,source_channel,estimated_value,currency,notes,product_interest,created_at,updated_at",
            )
            .eq("company_id", profile.company_id)
            .order("updated_at", { ascending: false })
            .limit(50),
          db
            .from("clients")
            .select(
              "id,company_id,company_name,contact_person,email,phone,whatsapp,status,created_at,updated_at",
            )
            .eq("company_id", profile.company_id)
            .order("updated_at", { ascending: false })
            .limit(50),
        ]);

        if (leadsError) {
          const { data: fallbackLeadsData } = await db
            .from("leads")
            .select(
              "id,company_id,first_name,last_name,company_name,email,phone,whatsapp,status,source,source_channel,created_at,updated_at",
            )
            .eq("company_id", profile.company_id)
            .order("updated_at", { ascending: false })
            .limit(50);
          setDealLeadOptions((fallbackLeadsData || []) as LeadRow[]);
        } else {
          setDealLeadOptions((leadsData || []) as LeadRow[]);
        }
        setDealClientOptions((clientsData || []) as ClientRow[]);
      } finally {
        setDealSourceOptionsLoading(false);
      }
    };

    void loadDealSourceOptions();
  }, [dialogOpen, profile?.company_id]);

  const openWhatsappForDeal = async (deal: Deal) => {
    if (!profile?.company_id) return;

    try {
      const db = supabase as any;
      const leadId = deal.lead_id ? String(deal.lead_id) : null;

      if (leadId) {
        const { data, error } = await db
          .from("crm_whatsapp_conversation_list")
          .select("conversation_id")
          .eq("company_id", profile.company_id)
          .eq("lead_id", leadId)
          .order("last_message_at", { ascending: false, nullsFirst: false })
          .limit(1)
          .maybeSingle();
        if (error) throw error;
        if (data?.conversation_id) {
          window.location.href = `/whatsapp?conversationId=${encodeURIComponent(String(data.conversation_id))}`;
          return;
        }
      }

      toast.info("No encontré una conversación de WhatsApp para esta oportunidad.");
      window.location.href = "/whatsapp";
    } catch (e: any) {
      toast.error(e?.message || "No se pudo abrir WhatsApp.");
      window.location.href = "/whatsapp";
    }
  };
  const [dealProductsByProductId, setDealProductsByProductId] = useState<
    Record<string, { quantity: number | null } | undefined>
  >({});
  const [selectedProductId, setSelectedProductId] = useState<string | null>(null);

  const [relatedLeadById, setRelatedLeadById] = useState<Record<string, LeadRow | undefined>>({});
  const [relatedClientById, setRelatedClientById] = useState<Record<string, ClientRow | undefined>>(
    {},
  );
  useEffect(() => {
    const leadIds = [...new Set(deals.map((deal) => deal.lead_id).filter(Boolean))] as string[];
    if (!profile?.company_id || leadIds.length === 0) {
      setRelatedLeadById({});
      return;
    }
    let cancelled = false;
    void (supabase as any)
      .from("leads")
      .select(
        "id,company_id,first_name,last_name,company_name,email,phone,whatsapp,status,source,source_channel,created_at,updated_at",
      )
      .eq("company_id", profile.company_id)
      .in("id", leadIds)
      .then(({ data, error }: { data: LeadRow[] | null; error: unknown }) => {
        if (!cancelled && !error) {
          const byId: Record<string, LeadRow> = {};
          for (const lead of data || []) byId[String(lead.id)] = lead;
          setRelatedLeadById(byId);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [deals, profile?.company_id]);
  useEffect(() => {
    const clientIds = [...new Set(deals.map((deal) => deal.client_id).filter(Boolean))] as string[];
    if (!profile?.company_id || clientIds.length === 0) {
      setRelatedClientById({});
      return;
    }
    let cancelled = false;
    void (supabase as any)
      .from("clients")
      .select("id,company_id,company_name,contact_person,email,phone,whatsapp,status")
      .eq("company_id", profile.company_id)
      .in("id", clientIds)
      .then(({ data, error }: { data: ClientRow[] | null; error: unknown }) => {
        if (!cancelled && !error) {
          const byId: Record<string, ClientRow> = {};
          for (const client of data || []) byId[String(client.id)] = client;
          setRelatedClientById(byId);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [deals, profile?.company_id]);
  const [nextTaskByDealId, setNextTaskByDealId] = useState<Record<string, TaskRow | undefined>>({});
  const [tasksByDealId, setTasksByDealId] = useState<Record<string, TaskRow[] | undefined>>({});
  const [remindersByDealId, setRemindersByDealId] = useState<
    Record<string, DealReminderRow[] | undefined>
  >({});
  const [relatedLoadedDealId, setRelatedLoadedDealId] = useState<string | null>(null);
  const [taskCreateOpen, setTaskCreateOpen] = useState(false);

  useEffect(() => {
    const dealId = routeSearch.dealId;
    if (!dealId || !profile?.company_id || openedDealSearchRef.current === dealId) return;
    const found = deals.find((deal) => deal.id === dealId);
    if (found) {
      openedDealSearchRef.current = dealId;
      setSelectedDeal(found);
      return;
    }
    let cancelled = false;
    void (supabase as any)
      .from("deals")
      .select("*")
      .eq("company_id", profile.company_id)
      .eq("id", dealId)
      .maybeSingle()
      .then(({ data, error }: { data: Deal | null; error: { message: string } | null }) => {
        if (cancelled) return;
        if (error) {
          toast.error(error.message || "No se pudo abrir la oportunidad");
          return;
        }
        if (data) {
          openedDealSearchRef.current = dealId;
          setSelectedDeal(data);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [routeSearch.dealId, profile?.company_id, deals]);

  useEffect(() => {
    const onDemoOpenDealDetail = (event: Event) => {
      const detail = (event as CustomEvent<{ dealId?: string; open?: boolean }>).detail;
      const dealId = detail?.dealId || "10000000-0000-4000-8000-000000000105";

      if (detail?.open === false) {
        setSelectedDeal(null);
        return;
      }

      const foundDeal = deals.find((d) => String(d.id) === String(dealId));

      if (foundDeal) {
        setSelectedDeal((current) => (current?.id === foundDeal.id ? current : foundDeal));
        return;
      }

      try {
        localStorage.setItem("crm_demo_pending_deal_id", dealId);
      } catch {}
    };

    try {
      const pendingDealId = localStorage.getItem("crm_demo_pending_deal_id");
      if (pendingDealId) {
        const foundDeal = deals.find((d) => String(d.id) === String(pendingDealId));
        if (foundDeal) {
          setSelectedDeal(foundDeal);
          localStorage.removeItem("crm_demo_pending_deal_id");
        }
      }
    } catch {}

    window.addEventListener("crm-demo-open-deal-detail", onDemoOpenDealDetail);
    return () => window.removeEventListener("crm-demo-open-deal-detail", onDemoOpenDealDetail);
  }, [deals]);

  const closePipelineDetailSafely = () => {
    try {
      const storedTour = localStorage.getItem("crm_demo_tour_v1");
      const storedDemoDealId = localStorage.getItem("crm_demo_deal_id");

      if (storedTour && storedDemoDealId && selectedDeal?.id === storedDemoDealId) {
        return;
      }
    } catch {}

    setSelectedDeal(null);
  };

  useEffect(() => {
    setActiveOpportunityTab("summary");
  }, [selectedDeal?.id]);

  const selectedLead = selectedDeal?.lead_id
    ? relatedLeadById[String(selectedDeal.lead_id)]
    : undefined;
  const selectedClient = selectedDeal?.client_id
    ? relatedClientById[String(selectedDeal.client_id)]
    : undefined;
  const selectedNextTask = selectedDeal ? nextTaskByDealId[String(selectedDeal.id)] : undefined;
  const selectedDealTasks = selectedDeal ? tasksByDealId[String(selectedDeal.id)] || [] : [];
  const selectedDealReminders = selectedDeal
    ? remindersByDealId[String(selectedDeal.id)] || []
    : [];
  const selectedSourceLead = useMemo(
    () =>
      newDeal.source_type === "lead" && newDeal.lead_id
        ? dealLeadOptions.find((lead) => String(lead.id) === String(newDeal.lead_id)) || null
        : null,
    [dealLeadOptions, newDeal.lead_id, newDeal.source_type],
  );
  const selectedSourceClient = useMemo(
    () =>
      newDeal.source_type === "client" && newDeal.client_id
        ? dealClientOptions.find((client) => String(client.id) === String(newDeal.client_id)) ||
          null
        : null,
    [dealClientOptions, newDeal.client_id, newDeal.source_type],
  );

  const db = supabase as any;

  const dealRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const autoSuggestedDealNameRef = useRef<string | null>(null);

  useEffect(() => {
    if (!selectedDeal?.id) return;
    const freshDeal = deals.find((deal) => String(deal.id) === String(selectedDeal.id));
    if (!freshDeal || freshDeal === selectedDeal) return;
    setSelectedDeal(freshDeal);
  }, [deals, selectedDeal]);

  // If React re-renders during a drag (we update order on dragover), the DOM node can be replaced and
  // the native `dragend` event might not fire on the original element. This global fallback ensures
  // we don't leave a card "stuck" in the dragging visual state.
  useEffect(() => {
    const onEnd = () => {
      setDraggedDealId(null);
      setDragOverStage(null);
    };
    window.addEventListener("dragend", onEnd);
    return () => window.removeEventListener("dragend", onEnd);
  }, []);

  const pipelineStages = useMemo(
    () => stages.filter((s) => !isWonStageName(s.name) && !isLostStageName(s.name)),
    [stages],
  );
  const displayedViewMode =
    pipelineStages.length === 0 && deals.length > 0 ? "list" : effectiveViewMode;
  const DESKTOP_STAGES_PER_PAGE = 6;
  const stagePages = useMemo(() => {
    const pages: { label: string; from: number; to: number }[] = [];
    for (let i = 0; i < pipelineStages.length; i += DESKTOP_STAGES_PER_PAGE) {
      const from = i;
      const to = Math.min(pipelineStages.length, i + DESKTOP_STAGES_PER_PAGE);
      pages.push({ label: `${from + 1}–${to}`, from, to });
    }
    return pages;
  }, [pipelineStages.length]);

  const visiblePipelineStages = useMemo(() => {
    if (pipelineStages.length <= DESKTOP_STAGES_PER_PAGE) return pipelineStages;
    const page = Math.min(Math.max(0, boardStagePage), stagePages.length - 1);
    const window = stagePages[page];
    return pipelineStages.slice(window.from, window.to);
  }, [boardStagePage, pipelineStages, stagePages]);
  const wonStageNames = useMemo(
    () =>
      new Set([
        ...stages.filter((s) => isWonStageName(s.name)).map((s) => s.name),
        ...deals.filter((deal) => isWonStageName(deal.stage)).map((deal) => deal.stage),
      ]),
    [deals, stages],
  );
  const lostStageNames = useMemo(() => {
    // Fallback: even if the company doesn't have a `deal_stages` row for "Lost",
    // deals can still be in enum stage "Lost". Treat it as archived.
    const set = new Set(stages.filter((s) => isLostStageName(s.name)).map((s) => s.name));
    set.add("Lost");
    deals.filter((deal) => isLostStageName(deal.stage)).forEach((deal) => set.add(deal.stage));
    return set;
  }, [deals, stages]);
  const archiveStageName = useMemo(() => {
    const lost = stages.find((s) => isLostStageName(s.name))?.name;
    return lost || "Lost";
  }, [stages]);

  const isAssignedScopeUser = useMemo(
    () => roles?.some((role) => role === "sales_agent" || role === "collaborator") ?? false,
    [roles],
  );

  const isDealAssignedToCurrentUser = useCallback(
    (assignedTo?: string | null) => {
      if (!assignedTo) return false;
      return assignedTo === profile?.user_id || assignedTo === user?.id;
    },
    [profile?.user_id, user?.id],
  );

  function canEditDeal(deal: Deal) {
    if (!can("deals.edit")) return false;
    if (!isAssignedScopeUser) return true;
    return isDealAssignedToCurrentUser(deal.assigned_to);
  }

  function canCreateTaskForDeal(deal: Deal) {
    if (!can("tasks.create")) return false;
    if (!isAssignedScopeUser) return true;
    return isDealAssignedToCurrentUser(deal.assigned_to);
  }

  function findWonStageName() {
    const preferred = ["Won", "Closed Won", "Ganado", "Cerrado ganado", "Cerrado Ganado"];
    for (const name of preferred) {
      const hit = stages.find((s) => s.name === name);
      if (hit) return hit.name;
    }
    const flagged = stages.find((s) => isWonStageName(s.name));
    if (flagged) return flagged.name;
    const fuzzy = stages.find((s) => {
      const n = s.name.toLowerCase();
      return n.includes("won") || n.includes("ganad");
    });
    return fuzzy?.name || "Won";
  }

  function findLostStageName() {
    const preferred = ["Lost", "Closed Lost", "Perdido", "Cerrado perdido", "Cerrado Perdido"];
    for (const name of preferred) {
      const hit = stages.find((s) => s.name === name);
      if (hit) return hit.name;
    }
    const flagged = stages.find((s) => isLostStageName(s.name));
    if (flagged) return flagged.name;
    const fuzzy = stages.find((s) => {
      const n = s.name.toLowerCase();
      return n.includes("lost") || n.includes("perdid");
    });
    return fuzzy?.name || "Lost";
  }

  function appendNote(existing: string | null, line: string) {
    const base = (existing || "").trim();
    if (!base) return line;
    return `${base}\n${line}`;
  }

  async function loadProductCandidatesForDeal(deal: Deal) {
    if (!profile?.company_id) return { products: [] as ProductRow[], quotedProducts: [] as Array<{ product_id: string; quantity: number | null }> };
    const quotedProducts = await acceptedOpportunityProducts(profile.company_id, deal.id);
    const ids = [...new Set(quotedProducts.map((item) => item.product_id))];
    if (!ids.length) return { products: [] as ProductRow[], quotedProducts };
    const { data, error } = await db.from("products")
      .select("id,company_id,name,category,base_price,currency,is_active")
      .eq("company_id", profile.company_id).in("id", ids).order("name", { ascending: true });
    if (error) throw error;
    return { products: (data || []) as ProductRow[], quotedProducts };
  }

  async function openCreateProjectPromptForDeal(deal: Deal) {
    if (!profile?.company_id) return;
    setProjectCandidateDealId(deal.id);
    setCreateProjectDialogOpen(true);
    setProductCandidates([]);
    setSelectedProductId(null);
    setDealProductsByProductId({});

    try {
      const lead = deal.lead_id ? relatedLeadById[String(deal.lead_id)] || null : null;
      const { products, quotedProducts } = await loadProductCandidatesForDeal(deal);
      setProductCandidates(products);
      const map: Record<string, { quantity: number | null } | undefined> = {};
      for (const item of quotedProducts) map[item.product_id] = item;
      setDealProductsByProductId(map);

      if (!products.length) {
        toast.message(
          "La cotización aceptada y principal no tiene productos de catálogo para crear el proyecto.",
        );
        return;
      }

      const initialProductId = products[0]?.id ? String(products[0].id) : null;
      setSelectedProductId(initialProductId);
    } catch (e) {
      const msg = e instanceof Error ? e.message : "No se pudo preparar la creación de proyecto";
      toast.error(msg);
      setCreateProjectDialogOpen(false);
    }
  }

  async function handleCreateProjectFromWonDeal() {
    if (!profile?.company_id || !profile?.id) return;
    if (!projectCandidateDealId) return;

    const deal = deals.find((d) => d.id === projectCandidateDealId) || selectedDeal;
    if (!deal) return;

    if (!selectedProductId) {
      toast.error("Selecciona un producto para crear el proyecto.");
      return;
    }

    const product =
      productCandidates.find((p) => String(p.id) === String(selectedProductId)) || null;
    if (!product) {
      toast.error("No se pudo cargar el producto seleccionado.");
      return;
    }

    setCreatingProject(true);
    try {
      const cid = profile.company_id;
      const lead = deal.lead_id ? relatedLeadById[String(deal.lead_id)] || null : null;
      const { data: existingProject, error: existingErr } = await db
        .from("projects")
        .select("id")
        .eq("company_id", cid)
        .eq("deal_id", deal.id)
        .eq("product_id", product.id)
        .limit(1)
        .maybeSingle();
      if (existingErr) {
        toast.error(existingErr.message || "No se pudo validar duplicados de proyecto");
        return;
      }
      if (existingProject?.id) {
        toast.message("Esta oportunidad ya tiene un proyecto para este producto.");
        setCreateProjectDialogOpen(false);
        return;
      }

      const projectName = lead?.company_name?.trim()
        ? `${product.name} — ${lead.company_name}`
        : `${product.name} — ${deal.name}`;
      const projectBudget = projectBudgetFromSale(
        deal,
        currencySettings.baseCurrency,
        currencySettings.usdToDopRate,
        product.currency,
      );
      const { error: createErr } = await db.from("projects").insert({
        company_id: cid,
        name: projectName,
        deal_id: deal.id,
        lead_id: deal.lead_id || null,
        product_id: product.id,
        manager: null,
        start_date: toIsoDateOnly(new Date()),
        due_date: null,
        status: "Not Started",
        ...projectBudget,
        description: `Proyecto creado desde oportunidad ganada.\nProducto: ${product.name}`,
        progress: 0,
      });
      if (createErr) {
        toast.error(createErr.message || "No se pudo crear el proyecto");
        return;
      }

      toast.success("Proyecto creado correctamente. Puedes añadir tareas desde el módulo Tareas.");
      setCreateProjectDialogOpen(false);
    } finally {
      setCreatingProject(false);
    }
  }

  async function updateOpportunityEstimateStatus(
    estimate: OpportunityEstimate,
    nextStatus: string,
  ) {
    if (!profile?.company_id || !selectedDeal || !nextStatus || estimate.status === nextStatus)
      return;
    if (!estimateStatusActions(estimate.status).some((action) => action.status === nextStatus))
      return;
    if (!can("estimates.edit")) {
      toast.error("No tienes permiso para cambiar el estado de las cotizaciones.");
      return;
    }

    setUpdatingEstimateStatusId(estimate.id);
    try {
      const { error } = await db
        .from("estimates")
        .update({ status: nextStatus })
        .eq("company_id", profile.company_id)
        .eq("id", estimate.id);
      if (error) throw error;

      const { data, error: refreshError } = await db
        .from("estimates")
        .select(
          "id,deal_id,number,title,status,total,total_base,currency,date_issued,expiry_date,public_token,is_primary",
        )
        .eq("company_id", profile.company_id)
        .eq("deal_id", selectedDeal.id);
      if (refreshError) throw refreshError;

      setOpportunityEstimates((current) => [
        ...current.filter((item) => item.deal_id !== selectedDeal.id),
        ...((data || []) as OpportunityEstimate[]),
      ]);
      toast.success("Estado de la cotización actualizado.");
    } catch (error: any) {
      toast.error(error?.message || "No se pudo actualizar el estado de la cotización.");
    } finally {
      setUpdatingEstimateStatusId(null);
    }
  }

  async function convertOpportunityEstimate(estimate: OpportunityEstimate) {
    if (estimate.status !== "Accepted" || (estimate.deal_id && !estimate.is_primary)) return;
    const { data, error } = await db.rpc("convert_estimate_to_invoice", {
      p_estimate_id: estimate.id,
    });
    if (error) {
      toast.error(error.message);
      return;
    }
    const result = Array.isArray(data) ? data[0] : data;
    if (result?.invoice_id)
      setInvoiceByEstimateId((current) => ({ ...current, [estimate.id]: result.invoice_id }));
    setOpportunityEstimates((current) =>
      current.map((item) => (item.id === estimate.id ? { ...item, status: "Converted" } : item)),
    );
    toast.success(
      result?.created
        ? "Cotización convertida en factura."
        : "Ya existe una factura para esta cotización.",
    );
  }

  async function viewOpportunityEstimateInvoice(estimate: OpportunityEstimate) {
    let invoiceId = invoiceByEstimateId[estimate.id];
    if (!invoiceId && profile?.company_id) {
      const { data } = await db
        .from("invoices")
        .select("id")
        .eq("company_id", profile.company_id)
        .eq("estimate_id", estimate.id)
        .limit(1)
        .maybeSingle();
      invoiceId = data?.id;
    }
    if (!invoiceId) {
      toast.error("Esta cotización no tiene una factura vinculada.");
      return;
    }
    window.location.href = `/invoices?invoiceId=${encodeURIComponent(invoiceId)}`;
  }

  const loadPipelineData = useCallback(async () => {
    if (!profile?.company_id) {
      setStages([]);
      setDeals([]);
      setOpportunityEstimates([]);
      setDealIdsByStage({});
      setLoading(false);
      return;
    }

    setLoading(true);
    const cid = profile.company_id;
    const [{ data: s, error: sErr }, { data: d, error: dErr }, { data: quotes, error: qErr }] =
      await Promise.all([
        db
          .from("deal_stages")
          .select("id,company_id,name,display_order,color,created_at,updated_at")
          .eq("company_id", cid)
          .order("display_order"),
        db
          .from("deals")
          .select(
            "id,company_id,name,value,currency,base_currency,exchange_rate,exchange_rate_source,exchange_rate_updated_at,value_base,probability,expected_close,stage,lead_id,client_id,assigned_to,notes,created_at,updated_at",
          )
          .eq("company_id", cid)
          .order("created_at", { ascending: false }),
        db
          .from("estimates")
          .select(
            "id,deal_id,number,title,status,total,total_base,currency,date_issued,expiry_date,public_token,is_primary",
          )
          .eq("company_id", cid)
          .not("deal_id", "is", null),
      ]);
    if (sErr) toast.error(sErr.message);
    if (dErr) toast.error(dErr.message);
    if (qErr) toast.error(qErr.message);
    const nextStages = (s || []) as DealStage[];
    const nextDeals = (d || []) as Deal[];
    setStages(nextStages);
    setDeals(nextDeals);
    setOpportunityEstimates((quotes || []) as OpportunityEstimate[]);

    const byStage: Record<string, string[]> = {};
    for (const stage of nextStages.filter(
      (st) => !isWonStageName(st.name) && !isLostStageName(st.name),
    )) {
      byStage[stage.name] = [];
    }
    for (const deal of nextDeals) {
      if (!byStage[deal.stage]) byStage[deal.stage] = [];
      byStage[deal.stage].push(deal.id);
    }
    setDealIdsByStage(byStage);

    if (nextStages.length && !newDeal.stage) {
      setNewDeal((p) => ({ ...p, stage: nextStages[0].name }));
    }
    setLoading(false);
  }, [db, newDeal.stage, profile?.company_id]);

  useEffect(() => {
    void loadPipelineData();
  }, [loadPipelineData]);

  const loadTeam = useCallback(async () => {
    if (!profile?.company_id) {
      setTeam([]);
      return;
    }

    const { data: rpcData, error: rpcErr } = await (supabase as any).rpc(
      "get_company_team_members",
      {
        _search: null,
        _role: null,
        _is_active: true,
        _department: null,
      },
    );

    if (!rpcErr && Array.isArray(rpcData)) {
      setTeam(
        rpcData.map((r: any) => ({
          profile_id: r.profile_id,
          user_id: r.user_id,
          full_name: r.full_name ?? null,
          email: r.email ?? null,
          is_active: r.is_active !== false,
          role: r.role,
        })),
      );
      return;
    }

    const [{ data: profiles, error: pErr }, { data: roles, error: rErr }] = await Promise.all([
      (supabase as any)
        .from("profiles")
        .select("id, user_id, full_name, email, is_active")
        .eq("company_id", profile.company_id)
        .eq("is_active", true),
      (supabase as any).from("user_roles").select("user_id, role"),
    ]);

    if (pErr || rErr) {
      setTeam([]);
      return;
    }

    const roleByUserId = new Map<string, string>();
    for (const row of roles || []) {
      if (!roleByUserId.has(row.user_id)) roleByUserId.set(row.user_id, row.role);
    }

    setTeam(
      (profiles || []).map((p: any) => ({
        profile_id: p.id,
        user_id: p.user_id,
        full_name: p.full_name ?? null,
        email: p.email ?? null,
        is_active: p.is_active !== false,
        role: roleByUserId.get(p.user_id) || "viewer",
      })),
    );
  }, [profile?.company_id]);

  useEffect(() => {
    void loadTeam();
  }, [loadTeam]);

  useRealtimeTable({
    table: "deal_stages",
    companyId: profile?.company_id || null,
    enabled: Boolean(profile?.company_id),
    onChange: () => {
      void loadPipelineData();
    },
  });

  useRealtimeTable({
    table: "deals",
    companyId: profile?.company_id || null,
    enabled: Boolean(profile?.company_id),
    onChange: () => {
      void loadPipelineData();
    },
  });

  useRealtimeTable({
    table: "estimates",
    companyId: profile?.company_id || null,
    enabled: Boolean(profile?.company_id),
    onChange: () => {
      void loadPipelineData();
    },
  });

  const teamByUserId = useMemo(() => {
    const m = new Map<string, CompanyTeamMember>();
    for (const member of team) {
      if (member?.user_id) m.set(member.user_id, member);
    }
    return m;
  }, [team]);

  const teamByProfileId = useMemo(() => {
    const m = new Map<string, CompanyTeamMember>();
    for (const member of team) {
      if (member?.profile_id) m.set(member.profile_id, member);
    }
    return m;
  }, [team]);

  const selectedResponsible = selectedDeal?.assigned_to
    ? teamByProfileId.get(String(selectedDeal.assigned_to))?.full_name ||
      teamByUserId.get(String(selectedDeal.assigned_to))?.full_name ||
      "Asignado"
    : "Sin asignar";

  const resolveAssigneeUserId = useCallback(
    (assignedTo?: string | null) => {
      const currentUserId = profile?.user_id || user?.id || null;
      if (!assignedTo) return currentUserId;

      const raw = String(assignedTo);

      const byUser = teamByUserId.get(raw);
      if (byUser?.user_id) return byUser.user_id;

      const byProfile = teamByProfileId.get(raw);
      if (byProfile?.user_id) return byProfile.user_id;

      if (raw === String(user?.id || "") || raw === String(profile?.user_id || "")) return raw;
      if (raw === String(profile?.id || "")) return currentUserId;

      return currentUserId;
    },
    [profile?.id, profile?.user_id, teamByProfileId, teamByUserId, user?.id],
  );

  const loadRelated = useCallback(async () => {
    if (!profile?.company_id || !selectedDeal) return;

    const dealId = String(selectedDeal.id);
    const leadId = selectedDeal.lead_id ? String(selectedDeal.lead_id) : null;
    const clientId = selectedDeal.client_id ? String(selectedDeal.client_id) : null;
    try {
      const tasksPromise = (supabase as any)
        .from("tasks")
        .select("id,title,due_date,priority,status,assigned_to")
        .eq("company_id", profile.company_id)
        .eq("related_deal_id", dealId)
        .order("due_date", { ascending: true, nullsFirst: false })
        .order("created_at", { ascending: false })
        .limit(50);
      const remindersPromise = (supabase as any)
        .from("calendar_events")
        .select("id,title,description,type,status,start_at,end_at,all_day")
        .eq("company_id", profile.company_id)
        .eq("related_deal_id", dealId)
        .order("start_at", { ascending: true })
        .limit(50);

      const [leadRes, clientRes, taskRes, reminderRes] = await Promise.all([
        leadId
          ? (supabase as any)
              .from("leads")
              .select(
                "id,company_id,first_name,last_name,email,phone,whatsapp,company_name,source,source_channel,status,assigned_to",
              )
              .eq("company_id", profile.company_id)
              .eq("id", leadId)
              .maybeSingle()
          : Promise.resolve({ data: null, error: null }),
        clientId
          ? (supabase as any)
              .from("clients")
              .select("id,company_id,company_name,contact_person,email,phone,whatsapp,status")
              .eq("company_id", profile.company_id)
              .eq("id", clientId)
              .maybeSingle()
          : Promise.resolve({ data: null, error: null }),
        tasksPromise,
        remindersPromise,
      ]);

      if (!leadRes.error && leadRes.data && leadId) {
        setRelatedLeadById((prev) => ({ ...prev, [leadId]: leadRes.data as LeadRow }));
      }
      if (!clientRes.error && clientRes.data && clientId) {
        setRelatedClientById((prev) => ({ ...prev, [clientId]: clientRes.data as ClientRow }));
      }
      const taskRows =
        !taskRes.error && Array.isArray(taskRes.data) ? (taskRes.data as TaskRow[]) : [];
      const openTask = taskRows.find((task) =>
        ["To Do", "In Progress", "Waiting"].includes(task.status),
      );
      setTasksByDealId((prev) => ({ ...prev, [dealId]: taskRows }));
      setNextTaskByDealId((prev) => ({ ...prev, [dealId]: openTask }));
      setRemindersByDealId((prev) => ({
        ...prev,
        [dealId]:
          !reminderRes.error && Array.isArray(reminderRes.data)
            ? (reminderRes.data as DealReminderRow[])
            : [],
      }));
    } finally {
      setRelatedLoadedDealId(dealId);
    }
  }, [profile?.company_id, selectedDeal]);

  useEffect(() => {
    void loadRelated();
  }, [loadRelated]);

  useRealtimeTable({
    table: "tasks",
    companyId: profile?.company_id || null,
    enabled: Boolean(profile?.company_id),
    onChange: () => {
      void loadRelated();
    },
  });

  useRealtimeTable({
    table: "calendar_events",
    companyId: profile?.company_id || null,
    enabled: Boolean(profile?.company_id),
    onChange: () => {
      void loadRelated();
    },
  });

  useEffect(() => {
    const onReminderCreated = (event: Event) => {
      const detail = (event as CustomEvent<{ event?: { related_deal_id?: string | null } }>).detail;
      if (String(detail?.event?.related_deal_id || "") === String(selectedDeal?.id || "")) {
        void loadRelated();
      }
    };
    window.addEventListener("corevix:reminder-created", onReminderCreated);
    return () => window.removeEventListener("corevix:reminder-created", onReminderCreated);
  }, [loadRelated, selectedDeal?.id]);

  useRealtimeTable({
    table: "leads",
    companyId: profile?.company_id || null,
    enabled: Boolean(profile?.company_id),
    onChange: () => {
      void loadRelated();
    },
  });

  useRealtimeTable({
    table: "clients",
    companyId: profile?.company_id || null,
    enabled: Boolean(profile?.company_id),
    onChange: () => {
      void loadRelated();
    },
  });

  const dealById = useMemo(() => {
    const m = new Map<string, Deal>();
    deals.forEach((d) => m.set(d.id, d));
    return m;
  }, [deals]);

  const primaryEstimateByDealId = useMemo(
    () =>
      new Map(
        opportunityEstimates
          .filter((estimate) => estimate.is_primary)
          .map((estimate) => [estimate.deal_id, estimate]),
      ),
    [opportunityEstimates],
  );
  const estimatesByDealId = useMemo(() => {
    const grouped = new Map<string, OpportunityEstimate[]>();
    for (const estimate of opportunityEstimates) {
      const rows = grouped.get(estimate.deal_id) || [];
      rows.push(estimate);
      grouped.set(estimate.deal_id, rows);
    }
    for (const rows of grouped.values()) {
      rows.sort((a, b) => {
        if (a.is_primary !== b.is_primary) return a.is_primary ? -1 : 1;
        return (b.date_issued || "").localeCompare(a.date_issued || "");
      });
    }
    return grouped;
  }, [opportunityEstimates]);
  const effectiveDealAmount = useCallback(
    (deal: Deal) => primaryEstimateByDealId.get(deal.id)?.total ?? deal.value,
    [primaryEstimateByDealId],
  );
  const effectiveDealCurrency = useCallback(
    (deal: Deal) => primaryEstimateByDealId.get(deal.id)?.currency || deal.currency || "USD",
    [primaryEstimateByDealId],
  );
  const readEffectiveDealBaseValue = useCallback(
    (deal: Deal) => {
      const estimate = primaryEstimateByDealId.get(deal.id);
      if (estimate?.total_base != null) return toNumber(estimate.total_base);
      return readDealBaseValue(
        { ...deal, value: effectiveDealAmount(deal), currency: effectiveDealCurrency(deal) },
        currencySettings.baseCurrency,
        currencySettings.usdToDopRate,
      );
    },
    [
      currencySettings.baseCurrency,
      currencySettings.usdToDopRate,
      effectiveDealAmount,
      effectiveDealCurrency,
      primaryEstimateByDealId,
    ],
  );
  const formatEffectiveDealMoney = useCallback(
    (deal: Deal) => money(effectiveDealAmount(deal), effectiveDealCurrency(deal)),
    [effectiveDealAmount, effectiveDealCurrency],
  );

  const pipelineTotal = useMemo(() => {
    return deals
      .filter((d) => !wonStageNames.has(d.stage) && !lostStageNames.has(d.stage))
      .reduce((s, d) => s + readEffectiveDealBaseValue(d), 0);
  }, [deals, wonStageNames, lostStageNames, readEffectiveDealBaseValue]);

  const wonTotal = useMemo(
    () =>
      deals
        .filter((d) => wonStageNames.has(d.stage))
        .reduce((s, d) => s + readEffectiveDealBaseValue(d), 0),
    [deals, wonStageNames, readEffectiveDealBaseValue],
  );
  const openDealsCount = useMemo(
    () => deals.filter((d) => !wonStageNames.has(d.stage) && !lostStageNames.has(d.stage)).length,
    [deals, wonStageNames, lostStageNames],
  );
  const avgDeal = useMemo(
    () => (openDealsCount > 0 ? Math.round(pipelineTotal / openDealsCount) : 0),
    [pipelineTotal, openDealsCount],
  );
  const winRate = useMemo(() => {
    const closed = deals.filter(
      (d) => wonStageNames.has(d.stage) || lostStageNames.has(d.stage),
    ).length;
    const won = deals.filter((d) => wonStageNames.has(d.stage)).length;
    return closed > 0 ? Math.round((won / closed) * 100) : 0;
  }, [deals, wonStageNames, lostStageNames]);

  const archivedDeals = useMemo(() => {
    const base = deals.filter((d) => lostStageNames.has(d.stage));
    const q = archivedSearch.trim().toLowerCase();
    if (!q) return base;
    return base.filter((d) => {
      const hay = `${d.name} ${d.notes || ""} ${d.stage}`.toLowerCase();
      return hay.includes(q);
    });
  }, [deals, lostStageNames, archivedSearch]);

  const selectedStagesSet = useMemo(
    () => new Set(filters.selectedStages),
    [filters.selectedStages],
  );

  const dealMatchesFilters = useMemo(() => {
    const now = new Date();
    const today = startOfDay(now);
    const dayMs = 1000 * 60 * 60 * 24;

    const valueMin = filters.valueMin.trim() === "" ? null : Number(filters.valueMin);
    const valueMax = filters.valueMax.trim() === "" ? null : Number(filters.valueMax);
    const probMin = filters.probMin.trim() === "" ? null : Number(filters.probMin);
    const probMax = filters.probMax.trim() === "" ? null : Number(filters.probMax);
    const staleDays =
      filters.followUpStaleDays.trim() === "" ? null : Number(filters.followUpStaleDays);

    const closeFrom = filters.closeFrom ? parseIsoDateOnly(filters.closeFrom) : null;
    const closeTo = filters.closeTo ? parseIsoDateOnly(filters.closeTo) : null;

    return (deal: Deal) => {
      // Status
      if (filters.status === "active") {
        if (wonStageNames.has(deal.stage) || lostStageNames.has(deal.stage)) return false;
      } else if (filters.status === "won") {
        if (!wonStageNames.has(deal.stage)) return false;
      } else if (filters.status === "lost") {
        if (!lostStageNames.has(deal.stage)) return false;
      }

      // Stage selection
      if (selectedStagesSet.size > 0 && !selectedStagesSet.has(deal.stage)) return false;

      // Assigned
      if (filters.assigned === "me") {
        if (!isDealAssignedToCurrentUser(deal.assigned_to)) return false;
      } else if (filters.assigned === "team") {
        if (!deal.assigned_to) return false;
      } else if (filters.assigned === "unassigned") {
        if (deal.assigned_to) return false;
      }

      // Value range
      const valueBase = readEffectiveDealBaseValue(deal);
      if (valueMin !== null && valueBase < valueMin) return false;
      if (valueMax !== null && valueBase > valueMax) return false;

      // Probability range
      const prob = clamp(deal.probability ?? 0, 0, 100);
      if (probMin !== null && prob < probMin) return false;
      if (probMax !== null && prob > probMax) return false;

      // Expected close date
      if (filters.closePreset !== "any") {
        const close = deal.expected_close ? parseIsoDateOnly(deal.expected_close) : null;
        if (filters.closePreset === "none") {
          if (close) return false;
        } else {
          if (!close) return false;
          const closeDay = startOfDay(close);

          if (filters.closePreset === "today") {
            if (closeDay.getTime() !== today.getTime()) return false;
          } else if (filters.closePreset === "week") {
            const end = new Date(today);
            end.setDate(end.getDate() + 7);
            if (!(closeDay >= today && closeDay < end)) return false;
          } else if (filters.closePreset === "month") {
            const end = new Date(today);
            end.setMonth(end.getMonth() + 1);
            if (!(closeDay >= today && closeDay < end)) return false;
          } else if (filters.closePreset === "range") {
            if (closeFrom && closeDay < closeFrom) return false;
            if (closeTo && closeDay > closeTo) return false;
          }
        }
      }

      // Follow-up (stale)
      if (staleDays !== null && Number.isFinite(staleDays) && staleDays > 0) {
        const ts = deal.updated_at || deal.created_at;
        if (!ts) return false;
        const ageDays = Math.floor((Date.now() - new Date(ts).getTime()) / dayMs);
        if (ageDays < staleDays) return false;
      }

      return true;
    };
  }, [
    filters.status,
    filters.selectedStages,
    filters.assigned,
    filters.valueMin,
    filters.valueMax,
    filters.probMin,
    filters.probMax,
    filters.closePreset,
    filters.closeFrom,
    filters.closeTo,
    filters.followUpStaleDays,
    profile?.user_id,
    isDealAssignedToCurrentUser,
    wonStageNames,
    lostStageNames,
    selectedStagesSet,
    readEffectiveDealBaseValue,
  ]);

  const activeFilterCount = useMemo(() => {
    let n = 0;
    if (filters.selectedStages.length) n++;
    if (filters.assigned !== "all") n++;
    if (filters.valueMin.trim() || filters.valueMax.trim()) n++;
    if (filters.probMin.trim() || filters.probMax.trim()) n++;
    if (filters.closePreset !== "any") n++;
    if (filters.followUpStaleDays.trim()) n++;
    if (filters.status !== "active") n++;
    return n;
  }, [filters]);

  const moveDealInState = (dealId: string, toStage: string, insertBeforeId: string | null) => {
    const current = dealById.get(dealId);
    const fromStage = current?.stage || null;
    setDealIdsByStage((prev) => {
      const next: Record<string, string[]> = { ...prev };
      const ensure = (stage: string) => {
        if (!next[stage]) next[stage] = [];
      };
      ensure(toStage);
      if (fromStage) ensure(fromStage);

      // Remove from all stages (ensures id isn't duplicated).
      for (const key of Object.keys(next)) {
        next[key] = next[key].filter((id) => id !== dealId);
      }

      const list = [...next[toStage]];
      if (insertBeforeId) {
        const idx = list.indexOf(insertBeforeId);
        if (idx >= 0) list.splice(idx, 0, dealId);
        else list.push(dealId);
      } else {
        list.push(dealId);
      }
      next[toStage] = list;
      return next;
    });
  };

  const moveDealStage = async (dealId: string, stageName: string) => {
    if (!can("deals.edit")) {
      toast.error("No tienes permiso para editar oportunidades");
      return;
    }
    const deal = dealById.get(dealId);
    if (!deal) return;

    moveDealInState(dealId, stageName, null);
    setDeals((prev) => prev.map((d) => (d.id === dealId ? { ...d, stage: stageName } : d)));
    setSelectedDeal((prev) => (prev?.id === dealId ? { ...prev, stage: stageName } : prev));

    const { error } = await db.from("deals").update({ stage: stageName }).eq("id", dealId);
    if (error) {
      toast.error(error.message || "No se pudo mover la oportunidad");
      return;
    }
    void logActivityEvent({
      companyId: profile?.company_id ?? "",
      userId: profile?.id || null,
      action: "deal_moved",
      entityType: "deals",
      entityId: dealId,
      detail: `Oportunidad movida a ${stageName}: ${deal.name}`,
      metadata: { stage: stageName, source: "manual" },
    }).catch(() => {});
    toast.success(`Oportunidad movida a ${stageName}`);
  };

  const getNextStageName = (currentStageName: string) => {
    const idx = pipelineStages.findIndex((s) => s.name === currentStageName);
    if (idx < 0) return null;
    return pipelineStages[idx + 1]?.name || null;
  };

  function openFollowUpDialogForDeal(deal: Deal) {
    if (!can("deals.edit")) {
      toast.error("No tienes permiso para crear seguimiento");
      return;
    }
    openCommercialFollowUp({
      mode: "schedule",
      entity: { type: "deal", id: deal.id },
      entityLabel: deal.name || "Oportunidad",
      assigneeUserId: deal.assigned_to || profile?.user_id || undefined,
      objective: `Contactar sobre ${deal.name || "la oportunidad"}`,
    });
  }

  function openReminderDialogForDeal(deal: Deal) {
    const label = deal.name || "oportunidad";
    openGlobalReminderCreate({
      initialValues: {
        title: `Dar seguimiento a ${label}`,
        description: `Recordatorio creado desde Pipeline.\\nOportunidad: ${deal.name}`,
        relatedLeadId: deal.lead_id || null,
        relatedDealId: deal.id,
        contextLabel: `Oportunidad: ${label}`,
      },
    });
  }

  async function handleOpenWhatsAppFromLead(lead: LeadRow) {
    if (!profile?.company_id) {
      toast.error("No hay contexto de empresa");
      return;
    }
    try {
      const { data, error } = await (supabase as any)
        .from("crm_whatsapp_conversation_list")
        .select("conversation_id, last_message_at, conversation_updated_at")
        .eq("company_id", profile.company_id)
        .eq("lead_id", lead.id)
        .order("last_message_at", { ascending: false, nullsFirst: false })
        .order("conversation_updated_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (error) {
        toast.error(error.message || "No se pudo buscar la conversación");
        return;
      }

      const conversationId = data?.conversation_id ? String(data.conversation_id) : null;
      if (conversationId) {
        window.location.href = `/whatsapp?conversationId=${encodeURIComponent(conversationId)}`;
        return;
      }

      const normalized = normalizePhoneForWhatsApp(lead.whatsapp || lead.phone);
      if (!normalized) {
        toast.error("Este prospecto no tiene teléfono disponible.");
        return;
      }

      window.open(`https://wa.me/${normalized}`, "_blank", "noopener,noreferrer");
    } catch (e) {
      const message = e instanceof Error ? e.message : "No se pudo abrir WhatsApp";
      toast.error(message);
    }
  }

  async function handleMarkDealAsWon(deal: Deal) {
    if (!canEditDeal(deal)) {
      toast.error("No tienes permiso para realizar esta acción.");
      return;
    }
    const wonStage = findWonStageName();
    if (!wonStage) {
      toast.error("No se encontró una etapa de ganado en el pipeline.");
      return;
    }

    setClosingAsWon(true);
    try {
      const ts = new Date().toISOString();
      const nextNotes = appendNote(deal.notes, `[${ts}] Oportunidad marcada como ganada.`);
      const { error } = await db
        .from("deals")
        .update({ stage: wonStage, notes: nextNotes })
        .eq("id", deal.id);
      if (error) {
        toast.error(error.message || "No se pudo actualizar la oportunidad.");
        return;
      }

      void logActivityEvent({
        companyId: profile?.company_id ?? "",
        userId: profile?.id || null,
        action: "deal_moved",
        entityType: "deals",
        entityId: deal.id,
        detail: `Oportunidad marcada como ganada: ${deal.name}`,
        metadata: { stage: wonStage, outcome: "won" },
      }).catch(() => {});

      setDeals((prev) =>
        prev.map((d) => (d.id === deal.id ? { ...d, stage: wonStage, notes: nextNotes } : d)),
      );
      setSelectedDeal((prev) =>
        prev?.id === deal.id ? { ...prev, stage: wonStage, notes: nextNotes } : prev,
      );

      toast.success("Oportunidad marcada como ganada.");

      if (deal.lead_id) {
        setPendingWonDealId(deal.id);
        setConvertClientDialogOpen(true);
        return;
      }
    } finally {
      setClosingAsWon(false);
    }
  }

  async function loadPossibleWonDealClientMatches(lead: LeadRow) {
    if (!profile?.company_id) throw new Error("No hay contexto de empresa");

    const clients = await fetchAllPages(async (from, to) => {
      const { data, error } = await db
        .from("clients")
        .select("id,company_id,company_name,contact_person,email,phone,whatsapp,status")
        .eq("company_id", profile.company_id)
        .order("created_at", { ascending: false })
        .range(from, to);
      if (error) throw new Error(error.message || "No se pudieron comprobar coincidencias");
      return (data || []) as ClientRow[];
    }, 500);

    return findLeadClientMatches(lead, clients) as WonDealClientMatch[];
  }

  async function convertWonDealLeadToClient(
    lead: LeadRow,
    deal: Deal,
    existingClientId: string | null,
  ) {
    if (!profile?.company_id) throw new Error("No hay contexto de empresa");

    const { data, error } = await db.rpc("convert_lead_to_client", {
      p_lead_id: lead.id,
      p_existing_client_id: existingClientId,
    });
    if (error) throw new Error(error.message || "No se pudo convertir el prospecto");

    const clientId = String(data?.client_id || "");
    if (!clientId) throw new Error("La conversión no devolvió el cliente asociado");

    // The canonical RPC updates every deal linked to the lead. Keep this won
    // deal synchronized if the lead had already been converted earlier.
    const { error: dealError } = await db
      .from("deals")
      .update({ client_id: clientId })
      .eq("company_id", profile.company_id)
      .eq("id", deal.id)
      .eq("lead_id", lead.id);
    if (dealError) {
      throw new Error(
        dealError.message ||
          "El prospecto se convirtió, pero la oportunidad no se pudo vincular al cliente",
      );
    }

    await loadPipelineData();
    toast.success(
      existingClientId
        ? "Prospecto asociado al cliente seleccionado."
        : data?.already_converted
          ? "El prospecto ya estaba convertido y la oportunidad quedó vinculada."
          : "Prospecto convertido en cliente.",
    );
    setConvertClientDialogOpen(false);
    setWonDealClientMatches([]);
    setSelectedWonDealClientId(null);
    setPendingWonDealId(null);
  }

  async function handleConvertWonDealToClient(existingClientId: string | null = null) {
    if (!pendingWonDealId) return;
    const deal = deals.find((d) => d.id === pendingWonDealId) || selectedDeal;
    if (!deal) return;

    if (!can("clients.create")) {
      toast.error("No tienes permiso para crear clientes.");
      return;
    }
    if (!canEditDeal(deal)) {
      toast.error("No tienes permiso para realizar esta acción.");
      return;
    }
    if (!deal.lead_id) {
      toast.error("Esta oportunidad no tiene prospecto conectado.");
      return;
    }

    const lead = relatedLeadById[String(deal.lead_id)];
    if (!lead) {
      toast.error("No se pudo cargar el prospecto relacionado.");
      return;
    }

    setConvertingClient(true);
    try {
      if (wonDealClientMatches.length === 0 && existingClientId === null) {
        const matches = await loadPossibleWonDealClientMatches(lead);
        if (matches.length > 0) {
          setWonDealClientMatches(matches);
          setSelectedWonDealClientId(matches.length === 1 ? matches[0].client.id : null);
          return;
        }
      }

      await convertWonDealLeadToClient(lead, deal, existingClientId);
    } catch (e) {
      const message =
        e instanceof Error
          ? e.message
          : "La oportunidad fue marcada como ganada, pero no se pudo crear el cliente.";
      toast.error(message);
    } finally {
      setConvertingClient(false);
    }
  }

  async function handleMarkDealAsLost(deal: Deal, reason: string, note: string) {
    if (!canEditDeal(deal)) {
      toast.error("No tienes permiso para realizar esta acción.");
      return;
    }
    const lostStage = findLostStageName();
    if (!lostStage) {
      toast.error("No se encontró una etapa de perdido en el pipeline.");
      return;
    }

    setClosingAsLost(true);
    try {
      const ts = new Date().toISOString();
      const msg = note?.trim()
        ? `[${ts}] Oportunidad marcada como perdida. Razón: ${reason}. Nota: ${note.trim()}`
        : `[${ts}] Oportunidad marcada como perdida. Razón: ${reason}.`;
      const nextNotes = appendNote(deal.notes, msg);

      const { error } = await db
        .from("deals")
        .update({ stage: lostStage, notes: nextNotes })
        .eq("id", deal.id);
      if (error) {
        toast.error(error.message || "No se pudo actualizar la oportunidad.");
        return;
      }

      void logActivityEvent({
        companyId: profile?.company_id ?? "",
        userId: profile?.id || null,
        action: "deal_moved",
        entityType: "deals",
        entityId: deal.id,
        detail: `Oportunidad marcada como perdida: ${deal.name}`,
        metadata: { stage: lostStage, outcome: "lost", reason },
      }).catch(() => {});

      setDeals((prev) =>
        prev.map((d) => (d.id === deal.id ? { ...d, stage: lostStage, notes: nextNotes } : d)),
      );
      setSelectedDeal((prev) =>
        prev?.id === deal.id ? { ...prev, stage: lostStage, notes: nextNotes } : prev,
      );
      toast.success("Oportunidad marcada como perdida.");
      setLostDialogOpen(false);
      setLostNote("");
    } finally {
      setClosingAsLost(false);
    }
  }

  const getDragAfterId = (orderedIds: string[], draggingId: string, y: number) => {
    let closestId: string | null = null;
    let closestOffset = Number.NEGATIVE_INFINITY;
    for (const id of orderedIds) {
      if (id === draggingId) continue;
      const el = dealRefs.current[id];
      if (!el) continue;
      const box = el.getBoundingClientRect();
      const offset = y - box.top - box.height / 2;
      if (offset < 0 && offset > closestOffset) {
        closestOffset = offset;
        closestId = id;
      }
    }
    return closestId;
  };

  const handleDropCommit = async (stageName: string) => {
    if (!draggedDealId) return;
    if (!can("deals.edit")) {
      toast.error("No tienes permiso para editar oportunidades");
      setDraggedDealId(null);
      setDragOverStage(null);
      return;
    }
    const deal = dealById.get(draggedDealId);
    if (!deal) return;
    setDragOverStage(null);

    if (normalizeStage(deal.stage) === normalizeStage(stageName)) {
      toast.success(`Oportunidad movida a ${getPipelineStageLabel(stageName)}`);
      setDraggedDealId(null);
      return;
    }

    // Optimistic UI (dealIdsByStage already updated during dragover).
    setDeals((prev) => prev.map((d) => (d.id === draggedDealId ? { ...d, stage: stageName } : d)));

    const { error } = await db.from("deals").update({ stage: stageName }).eq("id", draggedDealId);
    if (error) {
      toast.error(error.message || "No se pudo mover la oportunidad");
      // Rollback: refetch is safest (no order column to reconcile).
      // eslint-disable-next-line @typescript-eslint/no-floating-promises
      (async () => {
        if (!profile?.company_id) return;
        const cid = profile.company_id;
        const [{ data: d2 }] = await Promise.all([
          db
            .from("deals")
            .select(
              "id,company_id,name,value,currency,base_currency,exchange_rate,exchange_rate_source,exchange_rate_updated_at,value_base,probability,expected_close,stage,lead_id,assigned_to,notes,created_at,updated_at",
            )
            .eq("company_id", cid)
            .order("created_at", { ascending: false }),
        ]);
        setDeals((d2 || []) as Deal[]);
      })();
      return;
    }

    void logActivityEvent({
      companyId: profile?.company_id ?? "",
      userId: profile?.id || null,
      action: "deal_moved",
      entityType: "deals",
      entityId: draggedDealId,
      detail: `Oportunidad movida a ${stageName}: ${deal.name}`,
      metadata: { stage: stageName, source: "drag" },
    }).catch(() => {});

    toast.success(`Oportunidad movida a ${getPipelineStageLabel(stageName)}`);
    setDraggedDealId(null);
  };

  const handleCreateOrUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile?.company_id) return;
    if (!can(editDeal ? "deals.edit" : "deals.create")) {
      toast.error("No tienes permiso para realizar esta acción");
      return;
    }
    if (!editDeal) {
      if (newDeal.source_type === "lead" && !newDeal.lead_id) {
        toast.error("Selecciona un prospecto para conectar la oportunidad.");
        return;
      }
      if (newDeal.source_type === "client" && !newDeal.client_id) {
        toast.error("Selecciona un cliente para conectar la oportunidad.");
        return;
      }
    }

    if (editDeal) {
      const currency = normalizeCurrency(
        newDeal.currency || editDeal.currency || currencySettings.baseCurrency,
      );
      const value = normalizeCurrencyAmount(newDeal.value, currency);
      const { error } = await db
        .from("deals")
        .update({
          name: newDeal.name,
          value,
          currency,
          probability: Number(newDeal.probability) || 0,
          expected_close: newDeal.expected_close || null,
          stage: newDealStageOverride || newDeal.stage,
          lead_id: editDeal.lead_id || null,
          client_id: editDeal.client_id || null,
        })
        .eq("id", editDeal.id);
      if (error) {
        toast.error(error.message);
        return;
      }
      void logActivityEvent({
        companyId: profile?.company_id ?? "",
        userId: profile?.id || null,
        action: "deal_updated",
        entityType: "deals",
        entityId: editDeal.id,
        detail: `Oportunidad actualizada: ${newDeal.name}`,
        metadata: { stage: newDealStageOverride || newDeal.stage },
      }).catch(() => {});
      toast.success("Oportunidad actualizada");
      setDialogOpen(false);
      setEditDeal(null);
    } else {
      const currency = normalizeCurrency(newDeal.currency || currencySettings.baseCurrency);
      const value = normalizeCurrencyAmount(newDeal.value, currency);
      const { error } = await db.from("deals").insert({
        company_id: profile.company_id,
        name: newDeal.name,
        value,
        currency,
        probability: Number(newDeal.probability) || 0,
        expected_close: newDeal.expected_close || null,
        stage: newDealStageOverride || newDeal.stage,
        lead_id: newDeal.source_type === "lead" && newDeal.lead_id ? newDeal.lead_id : null,
        client_id: newDeal.source_type === "client" && newDeal.client_id ? newDeal.client_id : null,
        assigned_to: profile?.user_id || user?.id || null,
        created_by: profile?.id || null,
      });
      if (error) {
        toast.error(error.message);
        return;
      }
      void logActivityEvent({
        companyId: profile?.company_id ?? "",
        userId: profile?.id || null,
        action: "deal_created",
        entityType: "deals",
        detail: `Oportunidad creada: ${newDeal.name}`,
        metadata: {
          stage: newDealStageOverride || newDeal.stage,
          lead_id: newDeal.source_type === "lead" ? newDeal.lead_id || null : null,
          client_id: newDeal.source_type === "client" ? newDeal.client_id || null : null,
        },
      }).catch(() => {});
      toast.success("Oportunidad creada");
      setDialogOpen(false);
    }

    setNewDealStageOverride(null);
    autoSuggestedDealNameRef.current = null;
    setNewDeal({
      name: "",
      value: "",
      currency: currencySettings.baseCurrency,
      probability: "0",
      expected_close: "",
      stage: stages[0]?.name || "",
      source_type: "none",
      lead_id: "",
      client_id: "",
    });
    // Refetch deals only
    if (!profile?.company_id) return;
    const cid = profile.company_id;
    const { data: d2 } = await db
      .from("deals")
      .select(
        "id,company_id,name,value,currency,base_currency,exchange_rate,exchange_rate_source,exchange_rate_updated_at,value_base,probability,expected_close,stage,lead_id,assigned_to,notes,created_at,updated_at",
      )
      .eq("company_id", cid)
      .order("created_at", { ascending: false });
    const nextDeals = (d2 || []) as Deal[];
    setDeals(nextDeals);
    const byStage: Record<string, string[]> = {};
    for (const stage of stages.filter(
      (st) => !isWonStageName(st.name) && !isLostStageName(st.name),
    )) {
      byStage[stage.name] = [];
    }
    for (const deal of nextDeals) {
      if (!byStage[deal.stage]) byStage[deal.stage] = [];
      byStage[deal.stage].push(deal.id);
    }
    setDealIdsByStage(byStage);
  };

  const restoreArchivedDeal = async (dealId: string) => {
    if (!profile?.company_id) return;
    const firstActive = pipelineStages[0]?.name;
    if (!firstActive) {
      toast.error("No hay etapas activas para restaurar");
      return;
    }

    const { error } = await db.from("deals").update({ stage: firstActive }).eq("id", dealId);
    if (error) {
      toast.error(error.message || "No se pudo restaurar");
      return;
    }

    setDeals((prev) => prev.map((d) => (d.id === dealId ? { ...d, stage: firstActive } : d)));
    setDealIdsByStage((prev) => {
      const next: Record<string, string[]> = { ...prev };
      for (const k of Object.keys(next)) next[k] = next[k].filter((id) => id !== dealId);
      if (!next[firstActive]) next[firstActive] = [];
      next[firstActive] = [dealId, ...next[firstActive]];
      return next;
    });
    toast.success("Oportunidad restaurada");
  };

  if (loading)
    return (
      <div className="p-6">
        <LoadingMetrics count={6} />
      </div>
    );

  return (
    <div data-demo="pipeline-main" className="min-h-[calc(100vh-72px)] bg-white text-[#101828]">
      <div className="px-3 sm:px-4 lg:px-5 py-3">
        <div className="w-full min-w-0">
          <div className="mb-3">
            <PageHeader
              title="Pipeline de ventas"
              subtitle="Administra oportunidades, etapas, cierres esperados y seguimiento comercial."
            />
          </div>

          <section className="mb-4 grid grid-cols-2 gap-x-4 gap-y-4 lg:grid-cols-5 lg:gap-x-8">
            <PipelineKpi
              label="Pipeline"
              value={money(pipelineTotal, currencySettings.baseCurrency)}
              tone="info"
            />
            <PipelineKpi
              label="Abiertas"
              value={openDealsCount}
              tone={pipelineRiskTone(openDealsCount, 8, 18)}
            />
            <PipelineKpi
              label="Ticket promedio"
              value={money(avgDeal, currencySettings.baseCurrency)}
            />
            <PipelineKpi
              label="Tasa de cierre"
              description="Porcentaje de oportunidades cerradas que se ganaron."
              value={`${winRate}%`}
              tone={winRate >= 50 ? "success" : winRate >= 25 ? "warning" : "danger"}
            />
            <PipelineKpi
              label="Ganado"
              value={money(wonTotal, currencySettings.baseCurrency)}
              tone="success"
            />
          </section>

          <div className="relative z-20 mb-3 overflow-visible border-y border-slate-100 bg-white">
            <div className="px-4 py-3">
              <div className="flex flex-wrap items-center gap-2">
                {can("deals.create") && (
                  <CrmDetailLineButton
                    data-demo="pipeline-new-deal-button"
                    className="h-9 border-blue-600 bg-blue-600 px-3 text-white hover:border-blue-700 hover:bg-blue-700 hover:text-white"
                    icon={<Plus className="h-4 w-4" />}
                    onClick={() => {
                      setEditDeal(null);
                      setNewDealStageOverride(null);
                      autoSuggestedDealNameRef.current = null;
                                        setNewDeal({
                        name: "",
                        value: "",
                        currency: currencySettings.baseCurrency,
                        probability: "0",
                        expected_close: "",
                        stage: stages[0]?.name || "",
                        source_type: "none",
                        lead_id: "",
                        client_id: "",
                      });
                      setDialogOpen(true);
                    }}
                  >
                    Nueva oportunidad
                  </CrmDetailLineButton>
                )}

                <div className="inline-flex h-9 items-center gap-3">
                  <button
                    className={
                      "hidden h-9 border-b px-1 text-[12px] font-normal items-center gap-1.5 transition md:flex " +
                      (displayedViewMode === "board"
                        ? "border-blue-600 text-blue-600"
                        : "border-transparent text-slate-500 hover:border-slate-300 hover:text-slate-950")
                    }
                    onClick={() => setViewMode("board")}
                  >
                    <Grid2X2 className="h-4 w-4" />
                    Tablero
                  </button>

                  <button
                    className={
                      "h-9 border-b px-1 text-[12px] font-normal flex items-center gap-1.5 transition " +
                      (displayedViewMode === "list"
                        ? "border-blue-600 text-blue-600"
                        : "border-transparent text-slate-500 hover:border-slate-300 hover:text-slate-950")
                    }
                    onClick={() => setViewMode("list")}
                  >
                    <List className="h-4 w-4" />
                    Lista
                  </button>

                  <button
                    className={
                      "h-9 border-b px-1 text-[12px] font-normal flex items-center gap-1.5 transition " +
                      (archivedOpen
                        ? "border-blue-600 text-blue-600"
                        : "border-transparent text-slate-500 hover:border-slate-300 hover:text-slate-950")
                    }
                    onClick={() => setArchivedOpen(true)}
                    type="button"
                  >
                    <Archive className="h-4 w-4" />
                    Archivados
                  </button>
                </div>

                <div className="ml-auto flex min-w-0 flex-1 items-center justify-end gap-2">
                  <button
                    className="h-9 shrink-0 border-b border-slate-200 bg-white px-0 text-[12px] font-normal text-slate-950 transition hover:border-slate-400 flex items-center gap-1.5"
                    onClick={() => setFiltersOpen((open) => !open)}
                    type="button"
                  >
                    <SlidersHorizontal className="h-4 w-4" />
                    Filtros
                    {activeFilterCount > 0 && (
                      <span className="ml-1 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-blue-50 px-1.5 text-[11px] font-normal text-blue-600">
                        {activeFilterCount}
                      </span>
                    )}
                  </button>
                </div>
              </div>
            </div>

            {filtersOpen ? (
              <div
                data-demo="pipeline-inline-filters"
                className="absolute right-3 top-[calc(100%+8px)] z-50 w-[270px] aspect-[3/5] overflow-y-auto border border-slate-200 bg-white p-3 shadow-none"
              >
                <div className="mb-3 flex items-start justify-between gap-3">
                  <div>
                    <div className="text-[13px] font-semibold text-[#101828]">Filtros</div>
                    <div className="mt-0.5 text-[11px] font-medium text-[#98a2b3]">
                      {activeFilterCount} activos
                    </div>
                  </div>

                  <Button
                    variant="ghost"
                    className="h-7 px-2 text-xs text-[#667085]"
                    onClick={() => setFiltersOpen(false)}
                    type="button"
                  >
                    Cerrar
                  </Button>
                </div>

                <div className="grid gap-3">
                  <div className="grid gap-1.5">
                    <Label className="text-[11px] font-normal uppercase text-slate-500">
                      Estado
                    </Label>
                    <Select
                      value={filters.status}
                      onValueChange={(v) =>
                        setFilters((prev) => ({ ...prev, status: v as DealStatusFilter }))
                      }
                    >
                      <CrmDetailSelectTrigger className="text-xs">
                        <SelectValue />
                      </CrmDetailSelectTrigger>
                      <SelectContent>
                        <SelectItem value="active">Activos</SelectItem>
                        <SelectItem value="won">Ganados</SelectItem>
                        <SelectItem value="lost">Archivados</SelectItem>
                        <SelectItem value="all">Todos</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="grid gap-1.5">
                    <Label className="text-[11px] font-normal uppercase text-slate-500">
                      Asignado
                    </Label>
                    <Select
                      value={filters.assigned}
                      onValueChange={(v) =>
                        setFilters((prev) => ({ ...prev, assigned: v as AssignedFilter }))
                      }
                    >
                      <CrmDetailSelectTrigger className="text-xs">
                        <SelectValue />
                      </CrmDetailSelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">Todos</SelectItem>
                        <SelectItem value="me">Solo yo</SelectItem>
                        <SelectItem value="team">Asignados</SelectItem>
                        <SelectItem value="unassigned">Sin asignar</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="grid gap-1.5">
                    <Label className="text-[11px] font-normal uppercase text-slate-500">
                      Cierre
                    </Label>
                    <Select
                      value={filters.closePreset}
                      onValueChange={(v) =>
                        setFilters((prev) => ({ ...prev, closePreset: v as CloseDatePreset }))
                      }
                    >
                      <CrmDetailSelectTrigger className="text-xs">
                        <SelectValue />
                      </CrmDetailSelectTrigger>
                      <SelectContent>
                        <SelectItem value="any">Cualquiera</SelectItem>
                        <SelectItem value="today">Hoy</SelectItem>
                        <SelectItem value="week">Semana</SelectItem>
                        <SelectItem value="month">Mes</SelectItem>
                        <SelectItem value="none">Sin fecha</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="grid gap-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <Label className="text-[11px] font-normal uppercase text-slate-500">
                        Etapas
                      </Label>
                      <Button
                        variant="ghost"
                        className="h-7 px-2 text-xs"
                        onClick={() => {
                          const all = stages.map((stage) => stage.name);
                          setFilters((prev) => ({
                            ...prev,
                            selectedStages: prev.selectedStages.length === all.length ? [] : all,
                          }));
                        }}
                        type="button"
                      >
                        {filters.selectedStages.length === stages.length ? "Limpiar" : "Todas"}
                      </Button>
                    </div>

                    <div className="grid max-h-[135px] gap-1.5 overflow-y-auto pr-1">
                      {stages.map((stage) => {
                        const checked = selectedStagesSet.has(stage.name);
                        const stageColor =
                          normalizeHex(stage.color || "") || stageDefaults(stage.name);

                        return (
                          <button
                            key={stage.id}
                            type="button"
                            onClick={() => {
                              setFilters((prev) => {
                                const set = new Set(prev.selectedStages);
                                if (checked) set.delete(stage.name);
                                else set.add(stage.name);
                                return { ...prev, selectedStages: Array.from(set) };
                              });
                            }}
                            className={
                              "flex h-8 items-center justify-between border-b px-0 text-left text-[11px] font-normal transition " +
                              (checked ? "bg-white" : "bg-white text-[#667085]")
                            }
                            style={{
                              borderColor: checked ? stageColor : "#edf1f7",
                              color: checked ? stageColor : undefined,
                            }}
                          >
                            <span className="truncate">{getPipelineStageLabel(stage.name)}</span>
                            {checked ? <span>✓</span> : null}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <Button
                    variant="outline"
                    className="mt-1 h-9 rounded-none border-0 border-b border-slate-200 bg-white px-0 text-xs font-normal shadow-none hover:bg-white"
                    onClick={() =>
                      setFilters({
                        status: "active",
                        selectedStages: [],
                        assigned: "all",
                        valueMin: "",
                        valueMax: "",
                        probMin: "",
                        probMax: "",
                        closePreset: "any",
                        closeFrom: "",
                        closeTo: "",
                        followUpStaleDays: "",
                      })
                    }
                    type="button"
                  >
                    Reset filtros
                  </Button>
                </div>
              </div>
            ) : null}
          </div>

          {pipelineStages.length === 0 && deals.length === 0 ? (
            <EmptyState
              icon={<DollarSign className="h-6 w-6" />}
              title="No hay etapas en el pipeline"
              description="Configura etapas para empezar a mover oportunidades."
            />
          ) : (
            <>
              {displayedViewMode === "list" ? (
                <div className="overflow-hidden border-y border-slate-100 bg-white">
                  <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-4 py-3">
                    <div>
                      <div className="text-[15px] font-normal text-[#101828]">
                        Lista de oportunidades
                      </div>
                      <div className="mt-0.5 text-[12px] font-normal text-[#667085]">
                        Vista rápida para revisar, buscar y abrir oportunidades.
                      </div>
                    </div>

                    <div className="border-b border-slate-200 px-0 py-1 text-[12px] font-normal text-[#475467]">
                      {deals.filter((deal) => dealMatchesFilters(deal)).length} resultados
                    </div>
                  </div>

                  <div className="grid grid-cols-[minmax(260px,1.5fr)_minmax(180px,1fr)_150px_120px_120px_130px] gap-3 border-b border-slate-100 bg-white px-4 py-2.5 text-[11px] font-normal uppercase text-slate-500 max-md:hidden">
                    <div>Oportunidad</div>
                    <div>Contacto</div>
                    <div>Etapa</div>
                    <div>Valor</div>
                    <div>Prob.</div>
                    <div>Cierre</div>
                  </div>

                  <div className="grid gap-2.5 p-3 md:hidden">
                    {deals
                      .filter((deal) => dealMatchesFilters(deal))
                      .map((deal) => {
                        const lead = deal.lead_id
                          ? relatedLeadById[String(deal.lead_id)]
                          : undefined;
                        const client = deal.client_id
                          ? relatedClientById[String(deal.client_id)]
                          : undefined;
                        const linkedName =
                          client?.company_name ||
                          client?.contact_person ||
                          lead?.company_name ||
                          formatPersonName(lead?.first_name, lead?.last_name) ||
                          client?.email ||
                          lead?.email ||
                          null;
                        const stageColor =
                          normalizeHex(
                            stages.find((stage) => stage.name === deal.stage)?.color || "",
                          ) || stageDefaults(deal.stage);
                        const prob = clamp(deal.probability ?? 0, 0, 100);

                        return (
                          <button
                            key={deal.id}
                            type="button"
                            className="grid min-w-0 gap-3 rounded-lg border border-slate-200 bg-white p-3 text-left transition-colors active:scale-[0.992] hover:bg-slate-50/40"
                            onClick={() => setSelectedDeal(deal)}
                          >
                            <div className="flex min-w-0 items-start justify-between gap-3">
                              <div className="min-w-0">
                                <div className="truncate text-[14px] font-semibold text-[#101828]">
                                  {deal.name}
                                </div>
                                {linkedName ? (
                                  <div className="mt-1 truncate text-[12px] text-[#667085]">
                                    {linkedName}
                                  </div>
                                ) : null}
                              </div>
                              <span
                                className="shrink-0 rounded-full px-2 py-1 text-[11px] font-semibold"
                                style={{ background: rgba(stageColor, 0.1), color: stageColor }}
                              >
                                {getPipelineStageLabel(deal.stage)}
                              </span>
                            </div>
                            <div className="grid grid-cols-2 gap-3 text-[12px]">
                              <div className="min-w-0">
                                <div className="uppercase text-[10px] text-[#98a2b3]">
                                  {primaryEstimateByDealId.has(deal.id)
                                    ? "Valor · cotización principal"
                                    : "Valor"}
                                </div>
                                <div className="mt-1 truncate font-semibold text-[#101828]">
                                  {formatEffectiveDealMoney(deal)}
                                </div>
                              </div>
                              <div className="min-w-0">
                                <div className="uppercase text-[10px] text-[#98a2b3]">Cierre</div>
                                <div className="mt-1 truncate text-[#475467]">
                                  {deal.expected_close
                                    ? formatDateLabel(deal.expected_close)
                                    : "Sin fecha"}
                                </div>
                              </div>
                            </div>
                            <div
                              className={
                                prob > 0
                                  ? "flex items-center gap-2 text-[11px] text-[#667085]"
                                  : "hidden"
                              }
                            >
                              <span
                                className="shrink-0"
                                title={`Probabilidad estimada: ${prob}%`}
                                aria-label={`Probabilidad estimada: ${prob}%`}
                              >
                                Prob. {prob}%
                              </span>
                              <div className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-[#e8edf3]">
                                <span
                                  className="block h-full rounded-full"
                                  style={{ width: `${prob}%`, background: stageColor }}
                                />
                              </div>
                            </div>
                          </button>
                        );
                      })}
                  </div>

                  <div className="max-h-[calc(100vh-280px)] overflow-y-auto max-md:hidden">
                    {deals
                      .filter((deal) => dealMatchesFilters(deal))
                      .sort((a, b) => {
                        const aTime = a.expected_close ? new Date(a.expected_close).getTime() : 0;
                        const bTime = b.expected_close ? new Date(b.expected_close).getTime() : 0;
                        return bTime - aTime;
                      })
                      .map((deal) => {
                        const client = deal.client_id
                          ? relatedClientById[String(deal.client_id)]
                          : undefined;
                        const lead = deal.lead_id
                          ? relatedLeadById[String(deal.lead_id)]
                          : undefined;
                        const contactLabel =
                          client?.company_name ||
                          client?.contact_person ||
                          lead?.company_name ||
                          formatPersonName(lead?.first_name, lead?.last_name) ||
                          client?.email ||
                          client?.phone ||
                          lead?.email ||
                          lead?.phone ||
                          "Sin contacto";
                        const linkedName =
                          client?.company_name ||
                          client?.contact_person ||
                          lead?.company_name ||
                          formatPersonName(lead?.first_name, lead?.last_name) ||
                          client?.email ||
                          lead?.email ||
                          null;
                        const stageColor =
                          normalizeHex(
                            stages.find((stage) => stage.name === deal.stage)?.color || "",
                          ) || stageDefaults(deal.stage);
                        const prob = clamp(deal.probability ?? 0, 0, 100);
                        const isWon = wonStageNames.has(deal.stage);
                        const isLost = lostStageNames.has(deal.stage);
                        const stageInitial = deal.stage.trim().slice(0, 1).toUpperCase() || "•";

                        return (
                          <button
                            key={deal.id}
                            type="button"
                            className="grid w-full grid-cols-[minmax(260px,1.5fr)_minmax(180px,1fr)_150px_120px_120px_130px] items-center gap-3 border-b border-slate-100 px-4 py-3 text-left transition hover:bg-slate-50/40"
                            onClick={() => setSelectedDeal(deal)}
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <div
                                  className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-white"
                                  style={{ background: stageColor }}
                                >
                                  {isWon ? (
                                    <Trophy className="h-4 w-4" />
                                  ) : isLost ? (
                                    <Trash2 className="h-4 w-4" />
                                  ) : (
                                    <span className="text-[12px] font-normal">{stageInitial}</span>
                                  )}
                                </div>
                                <div className="min-w-0">
                                  <div className="truncate text-[13px] font-normal text-[#101828]">
                                    {deal.name}
                                  </div>
                                  {linkedName ? (
                                    <div className="mt-0.5 truncate text-[11px] font-normal text-[#667085]">
                                      {linkedName}
                                    </div>
                                  ) : null}
                                </div>
                              </div>
                            </div>

                            <div className="min-w-0">
                              <div className="truncate text-[13px] font-normal text-[#344054]">
                                {contactLabel}
                              </div>
                              <div className="mt-0.5 truncate text-[11px] font-normal text-[#98a2b3]">
                                {client?.email ||
                                  client?.phone ||
                                  lead?.email ||
                                  lead?.phone ||
                                  "Sin datos de contacto"}
                              </div>
                            </div>

                            <div>
                              <span
                                className="inline-flex max-w-full items-center rounded-full px-2.5 py-1 text-[11px] font-normal"
                                style={{ background: rgba(stageColor, 0.1), color: stageColor }}
                              >
                                <span className="truncate">
                                  {getPipelineStageLabel(deal.stage)}
                                </span>
                              </span>
                            </div>

                            <div className="text-[13px] font-normal text-[#101828]">
                              {formatEffectiveDealMoney(deal)}
                            </div>

                            <div className={prob > 0 ? "flex items-center gap-2" : "hidden"}>
                              <span
                                className="shrink-0 whitespace-nowrap text-[12px] font-normal text-[#475467]"
                                title={`Probabilidad estimada: ${prob}%`}
                                aria-label={`Probabilidad estimada: ${prob}%`}
                              >
                                Prob. {prob}%
                              </span>
                              <div className="h-1.5 w-14 overflow-hidden rounded-full bg-[#e8edf3]">
                                <span
                                  className="block h-full rounded-full"
                                  style={{ width: `${prob}%`, background: stageColor }}
                                />
                              </div>
                            </div>

                            <div className="text-[12px] font-normal text-[#475467]">
                              {deal.expected_close
                                ? formatDateLabel(deal.expected_close)
                                : "Sin fecha"}
                            </div>
                          </button>
                        );
                      })}

                    {deals.filter((deal) => dealMatchesFilters(deal)).length === 0 ? (
                      <div className="px-4 py-10 text-center">
                        <div className="text-[14px] font-normal text-[#344054]">
                          No hay oportunidades con estos filtros.
                        </div>
                        <div className="mt-1 text-[12px] font-normal text-[#98a2b3]">
                          Ajusta los filtros o crea una nueva oportunidad.
                        </div>
                      </div>
                    ) : null}
                  </div>
                </div>
              ) : (
                <>
                  {pipelineStages.length > DESKTOP_STAGES_PER_PAGE ? (
                    <div className="hidden lg:flex items-center justify-end gap-2 mb-3">
                      <span className="text-[12px] font-semibold text-[#667085]">
                        Etapas visibles
                      </span>
                      <Select
                        value={String(Math.min(boardStagePage, stagePages.length - 1))}
                        onValueChange={(v) => setBoardStagePage(Number(v) || 0)}
                      >
                        <SelectTrigger className="h-9 w-[140px] bg-white">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {stagePages.map((p, i) => (
                            <SelectItem key={p.label} value={String(i)}>
                              {p.label}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  ) : null}

                  <div
                    data-demo="pipeline-board"
                    className="flex min-w-0 gap-1.5 overflow-x-auto pb-4 lg:grid lg:overflow-x-hidden lg:pb-0"
                    style={{
                      gridTemplateColumns: `repeat(${visiblePipelineStages.length || 1}, minmax(0, 1fr))`,
                    }}
                  >
                    {visiblePipelineStages.map((stage, localIdx) => {
                      const pageOffset =
                        pipelineStages.length > DESKTOP_STAGES_PER_PAGE
                          ? stagePages[Math.min(Math.max(0, boardStagePage), stagePages.length - 1)]
                              ?.from || 0
                          : 0;
                      const idx = pageOffset + localIdx;
                      const stageColor =
                        normalizeHex(stage.color || "") || stageDefaults(stage.name);
                      const stageSoft = rgba(stageColor, 0.1);
                      const stageIds = dealIdsByStage[stage.name] || [];
                      const stageDeals = stageIds
                        .map((id) => dealById.get(id))
                        .filter((d): d is Deal => Boolean(d) && dealMatchesFilters(d as Deal));
                      const isDragOver = dragOverStage === stage.name;
                      const stageValueTotal = stageDeals.reduce(
                        (s, d) => s + readEffectiveDealBaseValue(d),
                        0,
                      );

                      return (
                        <div
                          key={stage.id}
                          data-demo={`pipeline-stage-${idx + 1}`}
                          data-stage={stage.name}
                          className={
                            "relative min-w-0 overflow-hidden border border-transparent bg-transparent transition-all flex flex-col flex-none w-[272px] lg:w-auto lg:flex-1 lg:min-w-0 lg:h-[calc(100vh-218px)] " +
                            (isDragOver ? " -translate-y-[2px]" : "")
                          }
                          style={{
                            borderColor: isDragOver ? stageColor : "transparent",
                          }}
                          onDragOver={(e) => {
                            e.preventDefault();
                            if (!draggedDealId) return;
                            setDragOverStage(stage.name);
                            const ordered = dealIdsByStage[stage.name] || [];
                            const afterId = getDragAfterId(ordered, draggedDealId, e.clientY);
                            moveDealInState(draggedDealId, stage.name, afterId);
                          }}
                          onDragLeave={(e) => {
                            const related = e.relatedTarget as Node | null;
                            if (related && (e.currentTarget as HTMLElement).contains(related))
                              return;
                            setDragOverStage((prev) => (prev === stage.name ? null : prev));
                          }}
                          onDrop={(e) => {
                            e.preventDefault();
                            setDragOverStage(null);
                            setDraggedDealId(null);
                            // eslint-disable-next-line @typescript-eslint/no-floating-promises
                            handleDropCommit(stage.name);
                          }}
                        >
                          <div
                            className="absolute left-2 right-2 top-0 h-1 rounded-full"
                            style={{ background: stageColor }}
                          />
                          <div className="border-b border-slate-100 px-2.5 pt-2.5 pb-2 grid gap-1">
                            <div className="flex items-start justify-between gap-2">
                              <div className="flex items-center gap-2 min-w-0">
                                <div
                                  className="h-6 w-6 rounded-[9px] grid place-items-center text-white text-[12px] font-black shrink-0"
                                  style={{
                                    background: stageColor,
                                  }}
                                >
                                  {idx + 1}
                                </div>
                                <div className="min-w-0">
                                  <h3
                                    className="text-[13px] font-normal truncate"
                                    style={{ color: stageColor }}
                                  >
                                    {getPipelineStageLabel(stage.name)}
                                  </h3>
                                  <div className="mt-0.5 text-[11px] font-normal text-[#667085]">
                                    {stageDeals.length} oportunidades ·{" "}
                                    {money(stageValueTotal, currencySettings.baseCurrency)}
                                  </div>
                                </div>
                              </div>

                              {can("deals.create") ? (
                                <button
                                  type="button"
                                  className="h-8 w-8 border-b border-blue-200 bg-white text-[#1d62f9] grid place-items-center hover:border-blue-500 shrink-0"
                                  onClick={() => {
                                    setNewDealStageOverride(stage.name);
                                    autoSuggestedDealNameRef.current = null;
                                                                    setNewDeal({
                                      name: "",
                                      value: "",
                                      currency: currencySettings.baseCurrency,
                                      probability: "0",
                                      expected_close: "",
                                      stage: stage.name,
                                      source_type: "none",
                                      lead_id: "",
                                      client_id: "",
                                    });
                                    setEditDeal(null);
                                    setDialogOpen(true);
                                  }}
                                  aria-label="Nueva oportunidad en esta etapa"
                                >
                                  <Plus className="h-4 w-4" />
                                </button>
                              ) : null}
                            </div>
                            <div className="text-[10.5px] font-normal text-[#98a2b3] hidden lg:block">
                              Arrastra y suelta
                            </div>
                          </div>

                          <div
                            className="grid min-h-[160px] min-w-0 flex-1 auto-rows-max content-start gap-2 overflow-y-auto overflow-x-hidden px-2 py-2.5 transition-colors"
                            style={{
                              background: isDragOver ? rgba(stageColor, 0.07) : "transparent",
                            }}
                          >
                            {stageDeals.length === 0 ? (
                              <div className="border-y border-dashed border-[#dbe3ee] bg-white px-3 py-3 text-center text-[12px] font-normal text-[#98a2b3]">
                                No hay oportunidades en esta etapa.
                              </div>
                            ) : null}
                            {stageDeals.map((deal) => {
                              const prob = clamp(deal.probability ?? 0, 0, 100);
                              const borderHover = rgba(stageColor, 0.38);
                              const client = deal.client_id
                                ? relatedClientById[String(deal.client_id)]
                                : undefined;
                              const lead = deal.lead_id
                                ? relatedLeadById[String(deal.lead_id)]
                                : undefined;
                              const linkedName =
                                client?.company_name ||
                                client?.contact_person ||
                                lead?.company_name ||
                                formatPersonName(lead?.first_name, lead?.last_name) ||
                                client?.email ||
                                lead?.email ||
                                null;
                              return (
                                <div
                                  key={deal.id}
                                  ref={(el) => {
                                    dealRefs.current[deal.id] = el;
                                  }}
                                  draggable
                                  onClick={() => setSelectedDeal(deal)}
                                  onDragStart={(e) => {
                                    setDraggedDealId(deal.id);
                                    setDragOverStage(stage.name);
                                    // Some browsers require dataTransfer to be set to enable drag.
                                    e.dataTransfer.setData("text/plain", deal.id);
                                  }}
                                  onDragEnd={() => {
                                    setDraggedDealId(null);
                                    setDragOverStage(null);
                                  }}
                                  className={
                                    "group relative w-full min-w-0 max-w-full select-none overflow-hidden rounded-lg border bg-white p-3 transition-colors hover:bg-slate-50/40 " +
                                    (draggedDealId === deal.id
                                      ? "opacity-50 rotate-[2deg] scale-[0.98] cursor-grabbing"
                                      : "")
                                  }
                                  style={{ borderColor: "#e6eaf0" }}
                                  onMouseEnter={(e) => {
                                    (e.currentTarget as HTMLDivElement).style.borderColor =
                                      borderHover;
                                  }}
                                  onMouseLeave={(e) => {
                                    (e.currentTarget as HTMLDivElement).style.borderColor =
                                      "#e6eaf0";
                                  }}
                                >
                                  <div className="flex items-start justify-between gap-2 mb-2.5">
                                    <div className="min-w-0">
                                      <strong className="block text-[13.5px] font-normal line-clamp-2">
                                        {deal.name}
                                      </strong>
                                      {linkedName ? (
                                        <span className="block text-[11px] font-normal text-[#667085] line-clamp-1">
                                          {linkedName}
                                        </span>
                                      ) : null}
                                    </div>
                                  </div>

                                  <div className="mb-2.5 flex min-w-0 flex-wrap items-center justify-between gap-2">
                                    <div
                                      className="min-w-0 truncate text-[16px] font-semibold tracking-[-0.02em]"
                                      style={{ color: stageColor }}
                                    >
                                      {formatEffectiveDealMoney(deal)}
                                    </div>
                                    <div
                                      className={
                                        prob > 0
                                          ? "flex min-w-[110px] flex-1 items-center justify-end gap-2"
                                          : "hidden"
                                      }
                                    >
                                      <div className="shrink-0 text-[12px] font-normal text-[#475467]">
                                        {prob}%
                                      </div>
                                      <div className="h-1.5 min-w-[48px] max-w-[84px] flex-1 overflow-hidden rounded-full bg-[#e8edf3]">
                                        <span
                                          className="block h-full rounded-full"
                                          style={{ width: `${prob}%`, background: stageColor }}
                                        />
                                      </div>
                                    </div>
                                  </div>

                                  {deal.expected_close && (
                                    <div className="flex items-center gap-2 text-[11px] font-normal text-[#475467] mb-2">
                                      <CalendarIcon className="h-4 w-4" />
                                      <span>{formatDateLabel(deal.expected_close)}</span>
                                    </div>
                                  )}

                                  <div className="flex flex-wrap gap-2">
                                    <span
                                      className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-[11px] font-normal"
                                      style={{ background: stageSoft, color: stageColor }}
                                    >
                                      <DollarSign className="h-3.5 w-3.5" /> Oportunidad
                                    </span>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </>
              )}
            </>
          )}

          <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
            <DialogContent className="flex h-[100dvh] w-screen max-w-none flex-col gap-0 overflow-hidden border-0 bg-white p-0 shadow-none max-sm:!left-0 max-sm:!top-0 max-sm:!translate-x-0 max-sm:!translate-y-0 max-sm:rounded-none sm:h-[min(720px,calc(100dvh-2rem))] sm:max-h-[calc(100dvh-2rem)] sm:w-[calc(100vw-2rem)] sm:max-w-2xl sm:rounded-2xl sm:border sm:border-slate-200">
              <DialogHeader className="shrink-0 border-b border-slate-100 bg-white px-4 py-4 pr-14 text-left sm:px-6">
                <DialogTitle className="text-xl font-normal tracking-normal text-slate-950">
                  {editDeal ? "Editar oportunidad" : "Nueva oportunidad"}
                </DialogTitle>
                <DialogDescription className="sr-only">
                  {editDeal
                    ? "Actualiza los datos comerciales de esta oportunidad."
                    : "Crea una oportunidad comercial y, si corresponde, vincúlala con un cliente o prospecto."}
                </DialogDescription>
              </DialogHeader>
              <form
                onSubmit={handleCreateOrUpdate}
                className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-5 sm:px-6"
              >
                {!editDeal ? (
                  <div className="rounded-2xl border border-slate-100 bg-slate-50/60 p-4">
                    <div className="mt-3">
                      <Label className={crmFormStyles.label}>Cliente o prospecto</Label>
                      <ClientProspectSearchSelect
                        clients={dealClientOptions.map((client) => ({
                          id: String(client.id),
                          label:
                            client.company_name ||
                            client.contact_person ||
                            client.email ||
                            client.phone ||
                            String(client.id),
                          secondaryLabel:
                            [client.contact_person, client.email, client.phone]
                              .filter(Boolean)
                              .join(" · ") || null,
                          searchText: [
                            client.company_name,
                            client.contact_person,
                            client.email,
                            client.phone,
                          ]
                            .filter(Boolean)
                            .join(" "),
                          data: client,
                        }))}
                        prospects={dealLeadOptions.map((lead) => ({
                          id: String(lead.id),
                          label:
                            lead.company_name ||
                            [lead.first_name, lead.last_name].filter(Boolean).join(" ") ||
                            lead.email ||
                            lead.phone ||
                            String(lead.id),
                          secondaryLabel:
                            [lead.email, lead.phone].filter(Boolean).join(" · ") || null,
                          searchText: [
                            lead.company_name,
                            lead.first_name,
                            lead.last_name,
                            lead.email,
                            lead.phone,
                          ]
                            .filter(Boolean)
                            .join(" "),
                          data: lead,
                        }))}
                        value={
                          newDeal.source_type === "lead" && newDeal.lead_id
                            ? { type: "lead", id: newDeal.lead_id }
                            : newDeal.source_type === "client" && newDeal.client_id
                              ? { type: "client", id: newDeal.client_id }
                              : null
                        }
                        placeholder={
                          dealSourceOptionsLoading
                            ? "Cargando clientes y prospectos…"
                            : "Buscar cliente o prospecto"
                        }
                        onChange={(value, option) => {
                          const data = (option?.data || {}) as Record<string, unknown>;
                          const label = String(
                            option?.label ||
                              data.company_name ||
                              data.contact_person ||
                              data.email ||
                              data.phone ||
                              "Nueva oportunidad",
                          );

                          if (value?.type === "lead" && data.id) {
                            const lead = { ...data, id: value.id } as LeadRow;
                            setDealLeadOptions((current) => [
                              lead,
                              ...current.filter((item) => String(item.id) !== value.id),
                            ]);
                          } else if (value?.type === "client" && data.id) {
                            const client = { ...data, id: value.id } as ClientRow;
                            setDealClientOptions((current) => [
                              client,
                              ...current.filter((item) => String(item.id) !== value.id),
                            ]);
                          }

                          const suggestedName = value ? label : "";

                          setNewDeal((current) => {
                            const canUpdateSuggestedName =
                              !current.name.trim() ||
                              current.name === autoSuggestedDealNameRef.current;
                            const nextName = canUpdateSuggestedName ? suggestedName : current.name;

                            if (canUpdateSuggestedName) {
                              autoSuggestedDealNameRef.current = nextName || null;
                            }

                            return {
                              ...current,
                              source_type: value?.type || "none",
                              lead_id: value?.type === "lead" ? value.id : "",
                              client_id: value?.type === "client" ? value.id : "",
                              name: nextName,
                              currency: normalizeCurrency(
                                String(data.currency || currencySettings.baseCurrency),
                              ),
                              value:
                                current.value ||
                                (value?.type === "lead" && data.estimated_value
                                  ? String(data.estimated_value)
                                  : ""),
                            };
                          });
                        }}
                      />
                    </div>

                    {!editDeal && (selectedSourceLead || selectedSourceClient) ? (
                      <div className="mt-3 rounded-[12px] border bg-white px-3 py-2.5 text-xs text-muted-foreground space-y-1.5">
                        <div className="font-medium text-foreground">
                          Usa la información del prospecto o cliente para crear la oportunidad más
                          rápido.
                        </div>
                        <div>
                          Los datos de contacto se muestran como referencia y no se guardan dentro
                          de la oportunidad.
                        </div>

                        {selectedSourceLead ? (
                          <div className="grid gap-1 pt-1">
                            <div>
                              <span className="font-medium text-foreground">Prospecto:</span>{" "}
                              {selectedSourceLead.company_name ||
                                formatPersonName(
                                  selectedSourceLead.first_name,
                                  selectedSourceLead.last_name,
                                ) ||
                                "—"}
                            </div>
                            <div>
                              <span className="font-medium text-foreground">Contacto:</span>{" "}
                              {formatPersonName(
                                selectedSourceLead.first_name,
                                selectedSourceLead.last_name,
                              ) || "—"}
                            </div>
                            <div>
                              <span className="font-medium text-foreground">Teléfono:</span>{" "}
                              {selectedSourceLead.phone || "—"}
                            </div>
                            <div>
                              <span className="font-medium text-foreground">WhatsApp:</span>{" "}
                              {selectedSourceLead.whatsapp || "—"}
                            </div>
                            <div>
                              <span className="font-medium text-foreground">Email:</span>{" "}
                              {selectedSourceLead.email || "—"}
                            </div>
                            <div>
                              <span className="font-medium text-foreground">Origen:</span>{" "}
                              {selectedSourceLead.source_channel ||
                                selectedSourceLead.source ||
                                "—"}
                            </div>
                            <div>
                              <span className="font-medium text-foreground">Valor estimado:</span>{" "}
                              {selectedSourceLead.estimated_value != null
                                ? money(
                                    selectedSourceLead.estimated_value,
                                    selectedSourceLead.currency || currencySettings.baseCurrency,
                                  )
                                : "—"}
                            </div>
                            <div>
                              <span className="font-medium text-foreground">
                                Interés de producto:
                              </span>{" "}
                              {selectedSourceLead.product_interest || "—"}
                            </div>
                            <div>
                              <span className="font-medium text-foreground">
                                Contexto comercial:
                              </span>{" "}
                              {selectedSourceLead.notes || "—"}
                            </div>
                          </div>
                        ) : null}

                        {selectedSourceClient ? (
                          <div className="grid gap-1 pt-1">
                            <div>
                              <span className="font-medium text-foreground">Empresa:</span>{" "}
                              {selectedSourceClient.company_name || "—"}
                            </div>
                            <div>
                              <span className="font-medium text-foreground">Contacto:</span>{" "}
                              {selectedSourceClient.contact_person || "—"}
                            </div>
                            <div>
                              <span className="font-medium text-foreground">Teléfono:</span>{" "}
                              {selectedSourceClient.phone || "—"}
                            </div>
                            <div>
                              <span className="font-medium text-foreground">WhatsApp:</span>{" "}
                              {selectedSourceClient.whatsapp || "—"}
                            </div>
                            <div>
                              <span className="font-medium text-foreground">Email:</span>{" "}
                              {selectedSourceClient.email || "—"}
                            </div>
                            <div>
                              <span className="font-medium text-foreground">Estado:</span>{" "}
                              {selectedSourceClient.status || "—"}
                            </div>
                          </div>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                ) : null}

                {editDeal ||
                newDeal.source_type === "none" ||
                (newDeal.source_type === "lead" && newDeal.lead_id) ||
                (newDeal.source_type === "client" && newDeal.client_id) ? (
                  <>
                    <div>
                      <Label className={crmFormStyles.label}>Nombre de la oportunidad</Label>
                      <Input
                        className={crmFormStyles.input}
                        placeholder="Nombre de la oportunidad"
                        value={newDeal.name}
                        onChange={(e) => {
                          autoSuggestedDealNameRef.current = null;
                          setNewDeal((current) => ({ ...current, name: e.target.value }));
                        }}
                        required
                      />
                    </div>
                    <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_150px_minmax(0,1fr)]">
                      <div>
                        <Label className={crmFormStyles.label}>
                          {editDeal && primaryEstimateByDealId.has(editDeal.id)
                            ? "Valor · cotización principal"
                            : "Valor"}
                        </Label>
                        <Input
                          className={crmFormStyles.input}
                          type="number"
                          step={getCurrencyStep(newDeal.currency)}
                          inputMode={getCurrencyInputMode(newDeal.currency)}
                          placeholder="0"
                          value={newDeal.value}
                          onChange={(e) => setNewDeal({ ...newDeal, value: e.target.value })}
                          disabled={Boolean(editDeal && primaryEstimateByDealId.has(editDeal.id))}
                        />
                        {editDeal && primaryEstimateByDealId.has(editDeal.id) ? (
                          <p className="mt-1 text-xs text-slate-500">
                            El importe viene de la cotización principal aceptada.
                          </p>
                        ) : null}
                      </div>
                      <div>
                        <Label className={crmFormStyles.label}>Moneda</Label>
                        <Select
                          value={normalizeCurrency(newDeal.currency)}
                          disabled={Boolean(editDeal && primaryEstimateByDealId.has(editDeal.id))}
                          onValueChange={(value) =>
                            setNewDeal((current) => ({
                              ...current,
                              currency: normalizeCurrency(value),
                              value: current.value
                                ? String(normalizeCurrencyAmount(current.value, value))
                                : current.value,
                            }))
                          }
                        >
                          <SelectTrigger className={crmFormStyles.select}>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="DOP">RD$</SelectItem>
                            <SelectItem value="USD">US$</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                      <div>
                        <Label className={crmFormStyles.label}>Probabilidad (%)</Label>
                        <Input
                          className={crmFormStyles.input}
                          type="number"
                          placeholder="0"
                          value={newDeal.probability}
                          onChange={(e) => setNewDeal({ ...newDeal, probability: e.target.value })}
                          min="0"
                          max="100"
                        />
                      </div>
                    </div>
                    <div>
                      <Label className={crmFormStyles.label}>Cierre esperado</Label>
                      <Input
                        className={crmFormStyles.input}
                        type="date"
                        value={newDeal.expected_close}
                        onChange={(e) => setNewDeal({ ...newDeal, expected_close: e.target.value })}
                        onInput={(e) =>
                          setNewDeal({
                            ...newDeal,
                            expected_close: (e.currentTarget as HTMLInputElement).value,
                          })
                        }
                      />
                    </div>
                    <div>
                      <Label className={crmFormStyles.label}>Etapa</Label>
                      <Select
                        value={newDeal.stage}
                        onValueChange={(v) => setNewDeal({ ...newDeal, stage: v })}
                      >
                        <SelectTrigger className={crmFormStyles.select}>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {stages.map((s) => (
                            <SelectItem key={s.id} value={s.name}>
                              {getPipelineStageLabel(s.name)}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className={crmFormStyles.footer}>
                      <Button
                        type="button"
                        variant="outline"
                        className={crmFormStyles.cancelButton}
                        onClick={() => setDialogOpen(false)}
                      >
                        Cancelar
                      </Button>
                      <Button type="submit" className={crmFormStyles.primaryButton}>
                        {editDeal ? "Guardar" : "Crear oportunidad"}
                      </Button>
                    </div>
                  </>
                ) : (
                  <div className="rounded-[14px] border border-dashed bg-muted/20 p-4 text-sm text-muted-foreground">
                    Selecciona un prospecto, cliente o la opción “Sin contacto todavía” para
                    continuar creando la oportunidad.
                  </div>
                )}
              </form>
            </DialogContent>
          </Dialog>

          {selectedDeal && (
            <DetailSheet
              open={!!selectedDeal}
              onClose={closePipelineDetailSafely}
              title={selectedDeal.name}
              accent="green"
              icon={<BriefcaseBusiness className="h-5 w-5 text-emerald-600" />}
              status={getPipelineStageLabel(selectedDeal.stage)}
              actions={
                <>
                  <Select
                    value={selectedDeal.stage}
                    onValueChange={(stageName) => void moveDealStage(selectedDeal.id, stageName)}
                    disabled={!canEditDeal(selectedDeal)}
                  >
                    <CrmDetailSelectTrigger
                      className="h-9 w-[170px]"
                      aria-label="Cambiar etapa de oportunidad"
                    >
                      <SelectValue />
                    </CrmDetailSelectTrigger>
                    <SelectContent>
                      {pipelineStages.map((stage) => (
                        <SelectItem key={stage.id} value={stage.name}>
                          {getPipelineStageLabel(stage.name)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button type="button" variant="outline" size="sm" className="h-9 gap-1">
                        <MoreHorizontal className="h-4 w-4" /> Acciones
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem
                        disabled={!can("deals.edit")}
                        onSelect={() => {
                          setEditDeal(selectedDeal);
                          setNewDeal({
                            name: selectedDeal.name,
                            value: String(effectiveDealAmount(selectedDeal) ?? 0),
                            currency: normalizeCurrency(
                              effectiveDealCurrency(selectedDeal) || currencySettings.baseCurrency,
                            ),
                            probability: String(selectedDeal.probability ?? 0),
                            expected_close: selectedDeal.expected_close || "",
                            stage: selectedDeal.stage,
                            source_type: selectedDeal.lead_id
                              ? "lead"
                              : selectedDeal.client_id
                                ? "client"
                                : "none",
                            lead_id: selectedDeal.lead_id || "",
                            client_id: selectedDeal.client_id || "",
                          });
                          setDialogOpen(true);
                        }}
                      >
                        Editar
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        disabled={
                          !canEditDeal(selectedDeal) ||
                          wonStageNames.has(selectedDeal.stage) ||
                          lostStageNames.has(selectedDeal.stage) ||
                          closingAsLost ||
                          closingAsWon
                        }
                        onSelect={() => void handleMarkDealAsWon(selectedDeal)}
                      >
                        Marcar como ganada
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        disabled={
                          !canEditDeal(selectedDeal) ||
                          wonStageNames.has(selectedDeal.stage) ||
                          lostStageNames.has(selectedDeal.stage) ||
                          closingAsLost ||
                          closingAsWon
                        }
                        onSelect={() => setLostDialogOpen(true)}
                      >
                        Marcar como perdida
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        disabled={!canEditDeal(selectedDeal)}
                        onSelect={() => void moveDealStage(selectedDeal.id, archiveStageName)}
                      >
                        Archivar
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        disabled={!can("deals.delete")}
                        className="text-rose-600 focus:text-rose-600"
                        onSelect={() => setDeleteDealId(selectedDeal.id)}
                      >
                        Eliminar
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </>
              }
              onEdit={undefined}
              onDelete={undefined}
              fieldGroupDataDemo="pipeline-detail-summary"
              fields={[]}
              notes={selectedDeal.notes || undefined}
              presentation="modal"
              size="xl"
            >
              <Tabs
                value={activeOpportunityTab}
                onValueChange={setActiveOpportunityTab}
                className="w-full"
              >
                <TabsList className="sticky top-0 z-10 -mt-5 flex h-12 w-full justify-start gap-1 overflow-x-auto rounded-none border-b border-slate-100 bg-white px-0 py-0">
                  <TabsTrigger value="summary" className="h-12 shrink-0 rounded-none px-4">
                    Resumen
                  </TabsTrigger>
                  <TabsTrigger value="quotes" className="h-12 shrink-0 rounded-none px-4">
                    Cotizaciones
                  </TabsTrigger>
                  <TabsTrigger value="proposals" className="h-12 shrink-0 rounded-none px-4">
                    Propuestas
                  </TabsTrigger>
                  <TabsTrigger value="activity" className="h-12 shrink-0 rounded-none px-4">
                    Actividad
                  </TabsTrigger>
                  <TabsTrigger value="follow-up" className="h-12 shrink-0 rounded-none px-4">
                    Tareas y recordatorios
                  </TabsTrigger>
                  <TabsTrigger value="products" className="h-12 shrink-0 rounded-none px-4">
                    Productos
                  </TabsTrigger>
                  <TabsTrigger value="details" className="h-12 shrink-0 rounded-none px-4">
                    Detalles
                  </TabsTrigger>
                </TabsList>

                <TabsContent value="summary" className="mt-0 space-y-4 pt-4">
                  <CrmDetailSummaryGrid
                    className="border-b border-slate-100 pb-4"
                    items={[
                      {
                        key: "value",
                        label: primaryEstimateByDealId.has(selectedDeal.id)
                          ? "Valor · cotización principal"
                          : "Valor",
                        value: formatEffectiveDealMoney(selectedDeal),
                      },
                      {
                        key: "probability",
                        label: "Prob.",
                        value: `${clamp(selectedDeal.probability ?? 0, 0, 100)}%`,
                      },
                      {
                        key: "close",
                        label: "Cierre estimado",
                        value: selectedDeal.expected_close
                          ? formatDateLabel(selectedDeal.expected_close)
                          : "—",
                      },
                      { key: "owner", label: "Responsable", value: selectedResponsible },
                    ]}
                  />

                  <section className="border-b border-slate-100 pb-4">
                    <div className="mb-3 flex items-center justify-between gap-3">
                      <div>
                        <div className="text-[11px] font-normal uppercase tracking-wide text-slate-500">
                          "Cotizaciones vinculadas"
                        </div>
                        <div className="mt-1 text-sm text-slate-500">
                          {estimatesByDealId.get(selectedDeal.id)?.length || 0} vinculadas a esta
                          oportunidad
                        </div>
                      </div>
                      <CrmDetailLineButton
                        className="h-8 shrink-0"
                        onClick={() => setActiveOpportunityTab("quotes")}
                      >
                        Ver todas
                      </CrmDetailLineButton>
                    </div>

                    {primaryEstimateByDealId.get(selectedDeal.id) ? (
                      (() => {
                        const estimate = primaryEstimateByDealId.get(selectedDeal.id)!;
                        return (
                          <article className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-slate-200 p-3">
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-medium text-slate-950">
                                  EST-{estimate.number || "—"}
                                </span>
                                <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-medium text-emerald-700">
                                  Principal
                                </span>
                                <span
                                  className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${estimateStatusTone(estimate.status)}`}
                                >
                                  {estimateStatusLabel(estimate.status)}
                                </span>
                              </div>
                              <div className="mt-1 truncate text-sm text-slate-600">
                                {estimate.title || "Cotización sin título"}
                              </div>
                              <div className="mt-1 text-xs text-slate-500">
                                Emitida {formatDateLabel(estimate.date_issued)}
                              </div>
                            </div>
                            <div className="flex items-center gap-3">
                              <span className="font-medium text-slate-950">
                                {formatCurrencyAmount(
                                  estimate.total || 0,
                                  estimate.currency || currencySettings.baseCurrency,
                                )}
                              </span>
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                className="h-8 gap-1 px-2 text-xs"
                                disabled={!estimate.public_token}
                                title={
                                  estimate.public_token
                                    ? "Ver cotización pública"
                                    : "Esta cotización no tiene enlace público"
                                }
                                onClick={() => {
                                  if (!estimate.public_token) return;
                                  window.open(
                                    `${window.location.origin}/estimate/public/${estimate.public_token}`,
                                    "_blank",
                                    "noopener,noreferrer",
                                  );
                                }}
                              >
                                <ExternalLink className="h-3.5 w-3.5" />
                                Ver pública
                              </Button>
                            </div>
                          </article>
                        );
                      })()
                    ) : (estimatesByDealId.get(selectedDeal.id) || []).length ? (
                      <div className="rounded-md border border-slate-200 px-3 py-3 text-sm text-slate-600">
                        Hay cotizaciones vinculadas, pero todavía no se ha marcado una como
                        principal.
                      </div>
                    ) : (
                      <div className="rounded-md border border-dashed border-slate-200 px-3 py-4 text-sm text-slate-500">
                        Esta oportunidad todavía no tiene cotizaciones vinculadas.
                      </div>
                    )}
                  </section>

                  {(() => {
                    const isWon = wonStageNames.has(selectedDeal.stage);
                    const isLost = lostStageNames.has(selectedDeal.stage);
                    const contactPending =
                      Boolean(selectedDeal.lead_id || selectedDeal.client_id) &&
                      !selectedLead &&
                      !selectedClient &&
                      relatedLoadedDealId !== String(selectedDeal.id);
                    const contactName =
                      selectedClient?.company_name ||
                      selectedClient?.contact_person ||
                      selectedLead?.company_name ||
                      formatPersonName(selectedLead?.first_name, selectedLead?.last_name) ||
                      selectedLead?.email ||
                      selectedLead?.phone ||
                      (contactPending ? "Cargando contacto…" : "Sin contacto conectado");
                    const phone =
                      selectedClient?.whatsapp ||
                      selectedClient?.phone ||
                      selectedLead?.whatsapp ||
                      selectedLead?.phone ||
                      "";
                    const contactEmail = selectedClient?.email || selectedLead?.email || "";
                    const contactKind = selectedClient
                      ? "Cliente"
                      : selectedLead
                        ? "Prospecto"
                        : null;
                    const taskPending = relatedLoadedDealId !== String(selectedDeal.id);

                    return (
                      <>
                        <div
                          data-demo="pipeline-next-step"
                          className="border-b border-slate-100 pb-4"
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <div className="text-[11px] font-normal uppercase tracking-wide text-slate-500">
                                Próxima tarea operativa
                              </div>
                              {contactKind ? (
                                <div className="mt-1 text-xs font-normal text-slate-500">
                                  {contactKind}
                                </div>
                              ) : null}
                              <div className="mt-1 text-base font-normal text-slate-950">
                                {isWon
                                  ? "Oportunidad ganada"
                                  : isLost
                                    ? "Oportunidad perdida"
                                    : taskPending
                                      ? "Cargando tarea…"
                                      : selectedNextTask
                                        ? selectedNextTask.title
                                        : "Sin tarea vinculada"}
                              </div>
                              <div className="mt-1 text-sm font-normal text-slate-500">
                                {isWon
                                  ? "Ya puedes pasar esta venta a ejecución."
                                  : isLost
                                    ? "Esta oportunidad quedó cerrada."
                                    : selectedNextTask?.due_date
                                      ? `Programado para ${formatDateLabel(selectedNextTask.due_date)}`
                                      : taskPending
                                        ? "Buscando tareas vinculadas a esta oportunidad."
                                        : "No hay una tarea vinculada directamente a esta oportunidad."}
                              </div>
                            </div>

                            <div className="flex shrink-0 flex-wrap gap-2">
                              <CrmDetailLineButton
                                className="h-8"
                                disabled={isWon || isLost || !can("deals.edit")}
                                onClick={() => openFollowUpDialogForDeal(selectedDeal)}
                                icon={<CalendarIcon className="h-4 w-4" />}
                              >
                                Crear seguimiento
                              </CrmDetailLineButton>
                              <CrmDetailLineButton
                                className="h-8"
                                disabled={!can("deals.edit")}
                                onClick={() =>
                                  openCommercialFollowUp({
                                    mode: "interaction",
                                    entity: { type: "deal", id: selectedDeal.id },
                                    entityLabel: selectedDeal.name,
                                  })
                                }
                                icon={<Phone className="h-4 w-4" />}
                              >
                                Registrar contacto
                              </CrmDetailLineButton>
                              <CrmDetailLineButton
                                className="h-8"
                                disabled={isWon || isLost}
                                onClick={() => openReminderDialogForDeal(selectedDeal)}
                                icon={<CalendarIcon className="h-4 w-4" />}
                              >
                                Recordatorio
                              </CrmDetailLineButton>
                            </div>
                          </div>
                        </div>

                        <div className="border-b border-slate-100 pb-4">
                          <CommercialTimelinePanel
                            entity={{ type: "deal", id: selectedDeal.id }}
                            entityLabel={selectedDeal.name}
                            compact
                            preview
                          />
                          <CrmDetailLineButton
                            className="mt-2 h-8"
                            onClick={() => setActiveOpportunityTab("activity")}
                          >
                            Ver historial completo
                          </CrmDetailLineButton>
                        </div>

                        <div
                          data-demo="pipeline-contact"
                          className="border-b border-slate-100 pb-4"
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <div className="text-[11px] font-normal uppercase tracking-wide text-slate-500">
                                Contacto
                              </div>
                              <div className="mt-1 truncate text-base font-normal text-slate-950">
                                {contactName}
                              </div>
                              <div className="mt-1 text-sm font-normal text-slate-500">
                                {selectedLead || selectedClient
                                  ? [contactEmail, phone].filter(Boolean).join(" · ") ||
                                    "Sin email o teléfono"
                                  : contactPending
                                    ? null
                                    : "Esta oportunidad no tiene cliente ni prospecto conectado."}
                              </div>
                            </div>

                            {selectedDeal.lead_id || selectedDeal.client_id ? (
                              <CrmDetailLineButton
                                className="h-8 shrink-0"
                                onClick={() => {
                                  window.location.href = selectedDeal.client_id
                                    ? "/clients"
                                    : selectedDeal.lead_id
                                      ? `/leads?leadId=${encodeURIComponent(String(selectedDeal.lead_id))}`
                                      : "/leads";
                                }}
                                icon={<Eye className="h-4 w-4" />}
                              >
                                Ver
                              </CrmDetailLineButton>
                            ) : null}
                          </div>

                          <CrmDetailActionGrid
                            className="mt-3"
                            columns={3}
                            actions={[
                              {
                                key: "whatsapp",
                                label: "WhatsApp",
                                icon: <MessageCircle className="h-4 w-4" />,
                                disabled:
                                  !selectedLead || !(selectedLead.whatsapp || selectedLead.phone),
                                tone: "success",
                                onClick: () =>
                                  selectedLead && void handleOpenWhatsAppFromLead(selectedLead),
                              },
                              {
                                key: "email",
                                label: "Email",
                                icon: <Mail className="h-4 w-4" />,
                                disabled: !contactEmail,
                                onClick: () => {
                                  if (!contactEmail) return;
                                  window.open(`mailto:${contactEmail}`, "_blank");
                                },
                              },
                              {
                                key: "call",
                                label: "Llamar",
                                icon: <Phone className="h-4 w-4" />,
                                disabled: !phone,
                                onClick: () => {
                                  if (!phone) return;
                                  window.open(`tel:${phone}`, "_self");
                                },
                              },
                            ]}
                          />
                        </div>

                        {isWon ? (
                          <div className="border-b border-slate-100 pb-4">
                            <CrmDetailLineButton
                              className="w-full"
                              disabled={!can("projects.create")}
                              onClick={() => void openCreateProjectPromptForDeal(selectedDeal)}
                            >
                              Crear proyecto desde producto
                            </CrmDetailLineButton>
                          </div>
                        ) : null}

                        <details className="border-b border-slate-100 pb-4">
                          <summary className="cursor-pointer text-[11px] font-normal uppercase tracking-wide text-slate-500">
                            Más detalles
                          </summary>

                          <div className="mt-3 space-y-3 text-sm">
                            <div className="grid grid-cols-2 gap-3">
                              <div>
                                <div className="text-[11px] font-normal text-slate-500">Etapa</div>
                                <div className="font-normal text-slate-950">
                                  {getPipelineStageLabel(selectedDeal.stage)}
                                </div>
                              </div>

                              <div>
                                <div className="text-[11px] font-normal text-slate-500">
                                  {selectedDeal.client_id ? "Cliente" : "Prospecto"}
                                </div>
                                <div className="font-normal text-slate-950">
                                  {selectedDeal.client_id || selectedDeal.lead_id
                                    ? "Conectado"
                                    : "No conectado"}
                                </div>
                              </div>
                            </div>

                            {selectedDeal.notes ? (
                              <div>
                                <div className="text-[11px] font-normal text-slate-500">Notas</div>
                                <div className="mt-1 whitespace-pre-wrap border-t border-slate-100 pt-2 text-slate-500">
                                  {selectedDeal.notes}
                                </div>
                              </div>
                            ) : null}
                          </div>
                        </details>
                      </>
                    );
                  })()}
                </TabsContent>
                <TabsContent value="proposals" className="mt-0 space-y-4 pt-4">
                  <div className="flex items-center justify-between border-b pb-4">
                    <div>
                      <h2 className="text-base font-medium">Propuestas de la oportunidad</h2>
                      <p className="text-sm text-slate-500">
                        {dealProposals.length} propuestas vinculadas
                      </p>
                    </div>
                    <Button
                      size="sm"
                      onClick={() => {
                        setSelectedProposalId(null);
                        setProposalDialogOpen(true);
                      }}
                    >
                      <Plus className="mr-1 h-4 w-4" /> Crear propuesta
                    </Button>
                  </div>
                  <div className="divide-y rounded-md border">
                    {dealProposals.map((proposal) => (
                      <button
                        key={proposal.id}
                        type="button"
                        className="flex w-full items-center justify-between px-4 py-3 text-left hover:bg-slate-50"
                        onClick={() => {
                          setSelectedProposalId(proposal.id);
                          setProposalDialogOpen(true);
                        }}
                      >
                        <span>
                          <strong className="block font-medium">{proposal.title}</strong>
                          <span className="text-xs text-slate-500">
                            {selectedClient?.company_name || "Cliente"} ·{" "}
                            {new Date(proposal.created_at).toLocaleDateString("es-DO")}
                          </span>
                        </span>
                        <span className="text-xs text-slate-500">{proposal.status}</span>
                      </button>
                    ))}
                    {!dealProposals.length ? (
                      <p className="p-6 text-center text-sm text-slate-500">
                        Esta oportunidad todavía no tiene propuestas.
                      </p>
                    ) : null}
                  </div>
                </TabsContent>
                <TabsContent value="quotes" className="mt-0 space-y-4 pt-4">
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
                    <div>
                      <h2 className="text-base font-medium text-slate-950">
                        Cotizaciones de la oportunidad
                      </h2>
                      <p className="mt-1 text-sm text-slate-500">
                        {(estimatesByDealId.get(selectedDeal.id) || []).length} cotizaciones
                        vinculadas. La principal determina el valor mostrado en el resumen.
                      </p>
                    </div>
                    <CrmDetailLineButton
                      className="h-8"
                      onClick={() => {
                        window.location.href = `/estimates?dealId=${encodeURIComponent(selectedDeal.id)}`;
                      }}
                      icon={<Plus className="h-4 w-4" />}
                    >
                      Crear cotización
                    </CrmDetailLineButton>
                  </div>
                  {(estimatesByDealId.get(selectedDeal.id) || []).length ? (
                    <div className="divide-y divide-slate-100 rounded-md border border-slate-200">
                      {(estimatesByDealId.get(selectedDeal.id) || []).map((estimate) => (
                        <article key={estimate.id} className="space-y-2 p-3">
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-medium text-slate-950">
                                  EST-{estimate.number || "—"}
                                </span>
                                {estimate.is_primary ? (
                                  <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-medium text-emerald-700">
                                    Principal
                                  </span>
                                ) : null}
                              </div>
                              <div className="mt-0.5 truncate text-sm text-slate-600">
                                {estimate.title || "Cotización sin título"}
                              </div>
                            </div>
                            <div className="shrink-0 text-right">
                              <div className="font-medium text-slate-950">
                                {formatCurrencyAmount(
                                  estimate.total || 0,
                                  estimate.currency || currencySettings.baseCurrency,
                                )}
                              </div>
                              <div className="mt-1">
                                <EstimateStatusActions
                                  status={estimate.status}
                                  onTransition={(nextStatus) =>
                                    updateOpportunityEstimateStatus(estimate, nextStatus)
                                  }
                                  onConvert={
                                    estimate.status === "Accepted" &&
                                    estimate.is_primary &&
                                    !invoiceByEstimateId[estimate.id]
                                      ? () => convertOpportunityEstimate(estimate)
                                      : undefined
                                  }
                                  onViewInvoice={
                                    invoiceByEstimateId[estimate.id] ||
                                    estimate.status === "Converted"
                                      ? () => void viewOpportunityEstimateInvoice(estimate)
                                      : undefined
                                  }
                                  disabled={
                                    !can("estimates.edit") ||
                                    updatingEstimateStatusId === estimate.id
                                  }
                                />
                              </div>
                            </div>
                          </div>
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                            <span>
                              Emitida {formatDateLabel(estimate.date_issued)}
                              {estimate.expiry_date
                                ? ` · Válida hasta ${formatDateLabel(estimate.expiry_date)}`
                                : ""}
                            </span>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              className="h-7 shrink-0 gap-1 px-2 text-xs"
                              disabled={!estimate.public_token}
                              title={
                                estimate.public_token
                                  ? "Ver cotización pública"
                                  : "Esta cotización no tiene enlace público"
                              }
                              onClick={() => {
                                if (!estimate.public_token) return;
                                window.open(
                                  `${window.location.origin}/estimate/public/${estimate.public_token}`,
                                  "_blank",
                                  "noopener,noreferrer",
                                );
                              }}
                            >
                              <ExternalLink className="h-3.5 w-3.5" />
                              Ver pública
                            </Button>
                          </div>
                        </article>
                      ))}
                    </div>
                  ) : (
                    <div className="rounded-md border border-dashed border-slate-200 px-5 py-8 text-center text-sm text-slate-500">
                      Esta oportunidad todavía no tiene cotizaciones vinculadas.
                    </div>
                  )}
                </TabsContent>
                <TabsContent value="activity" className="mt-0 pt-4">
                  <CommercialTimelinePanel
                    entity={{ type: "deal", id: selectedDeal.id }}
                    entityLabel={selectedDeal.name}
                  />
                </TabsContent>
                <TabsContent value="follow-up" className="mt-0 space-y-5 pt-4">
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
                    <div>
                      <h2 className="text-base font-medium text-slate-950">
                        Tareas y recordatorios
                      </h2>
                      <p className="mt-1 text-sm text-slate-500">
                        Elementos vinculados directamente a esta oportunidad.
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <CrmDetailLineButton
                        className="h-8"
                        disabled={!can("tasks.create")}
                        onClick={() => setTaskCreateOpen(true)}
                      >
                        Nueva tarea
                      </CrmDetailLineButton>
                      <CrmDetailLineButton
                        className="h-8"
                        disabled={
                          wonStageNames.has(selectedDeal.stage) ||
                          lostStageNames.has(selectedDeal.stage)
                        }
                        onClick={() => openReminderDialogForDeal(selectedDeal)}
                      >
                        Nuevo recordatorio
                      </CrmDetailLineButton>
                    </div>
                  </div>

                  {relatedLoadedDealId !== String(selectedDeal.id) ? (
                    <div className="py-4 text-sm text-slate-500">
                      Cargando tareas y recordatorios…
                    </div>
                  ) : (
                    <div className="grid gap-6 lg:grid-cols-2">
                      <section className="min-w-0">
                        <div className="mb-3 flex items-center justify-between">
                          <h3 className="text-sm font-medium text-slate-900">Tareas</h3>
                          <span className="text-xs text-slate-500">{selectedDealTasks.length}</span>
                        </div>
                        {selectedDealTasks.length ? (
                          <div className="divide-y divide-slate-100 rounded-md border border-slate-200">
                            {selectedDealTasks.map((task) => {
                              const assignee = task.assigned_to
                                ? teamByProfileId.get(String(task.assigned_to))?.full_name ||
                                  teamByUserId.get(String(task.assigned_to))?.full_name ||
                                  "Asignado"
                                : "Sin asignar";
                              const statusLabel: Record<string, string> = {
                                "To Do": "Por hacer",
                                "In Progress": "En progreso",
                                Waiting: "En espera",
                                Completed: "Completada",
                                Cancelled: "Cancelada",
                              };
                              return (
                                <article
                                  key={task.id}
                                  className="flex flex-wrap items-center justify-between gap-3 p-3"
                                >
                                  <div className="min-w-0">
                                    <div className="truncate text-sm font-medium text-slate-950">
                                      {task.title}
                                    </div>
                                    <div className="mt-1 text-xs text-slate-500">
                                      {statusLabel[task.status] || task.status}
                                      {task.due_date
                                        ? ` · Vence ${formatDateLabel(task.due_date)}`
                                        : " · Sin fecha"}
                                      {` · ${assignee}`}
                                    </div>
                                  </div>
                                  <CrmDetailLineButton
                                    className="h-7 shrink-0"
                                    onClick={() => {
                                      window.location.href = `/tasks?taskId=${encodeURIComponent(task.id)}`;
                                    }}
                                  >
                                    Abrir tarea
                                  </CrmDetailLineButton>
                                </article>
                              );
                            })}
                          </div>
                        ) : (
                          <div className="rounded-md border border-dashed border-slate-200 px-4 py-6 text-center text-sm text-slate-500">
                            No hay tareas vinculadas directamente a esta oportunidad.
                          </div>
                        )}
                      </section>

                      <section className="min-w-0">
                        <div className="mb-3 flex items-center justify-between">
                          <h3 className="text-sm font-medium text-slate-900">Recordatorios</h3>
                          <span className="text-xs text-slate-500">
                            {selectedDealReminders.length}
                          </span>
                        </div>
                        {selectedDealReminders.length ? (
                          <div className="divide-y divide-slate-100 rounded-md border border-slate-200">
                            {selectedDealReminders.map((reminder) => (
                              <article key={reminder.id} className="p-3">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div className="truncate text-sm font-medium text-slate-950">
                                    {reminder.title}
                                  </div>
                                  <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600">
                                    {reminder.status === "scheduled"
                                      ? "Programado"
                                      : reminder.status}
                                  </span>
                                </div>
                                <div className="mt-1 text-xs text-slate-500">
                                  {formatDateTimeLabel(reminder.start_at)}
                                  {reminder.all_day ? " · Todo el día" : ""}
                                  {reminder.type ? ` · ${reminder.type}` : ""}
                                </div>
                                {reminder.description ? (
                                  <p className="mt-2 line-clamp-3 whitespace-pre-wrap text-sm text-slate-600">
                                    {reminder.description}
                                  </p>
                                ) : null}
                              </article>
                            ))}
                          </div>
                        ) : (
                          <div className="rounded-md border border-dashed border-slate-200 px-4 py-6 text-center text-sm text-slate-500">
                            No hay recordatorios vinculados directamente a esta oportunidad.
                          </div>
                        )}
                      </section>
                    </div>
                  )}
                </TabsContent>
                <TabsContent value="products" className="mt-0 space-y-4 pt-4">
                  <OpportunityQuoteProducts companyId={profile?.company_id} dealId={selectedDeal.id} leadId={selectedDeal.lead_id} />
                </TabsContent>
                <TabsContent value="details" className="mt-0 pt-4">
                  <div className="rounded-md border border-dashed border-slate-200 px-5 py-8 text-center text-sm text-slate-500">
                    La pestaña detalles se completará en su etapa de implementación.
                  </div>
                </TabsContent>
              </Tabs>
            </DetailSheet>
          )}

          <ProposalDocumentDialog
            open={proposalDialogOpen}
            onOpenChange={setProposalDialogOpen}
            proposalId={selectedProposalId}
            initialDealId={selectedDeal?.id}
            initialClientId={selectedDeal?.client_id}
            initialLeadId={selectedDeal?.lead_id}
            onChanged={() => setProposalRevision((current) => current + 1)}
          />

          <TaskCreateDialog
            open={taskCreateOpen}
            onOpenChange={setTaskCreateOpen}
            companyId={profile?.company_id}
            currentUserId={profile?.user_id || user?.id || null}
            initialValues={
              selectedDeal
                ? {
                    title: `Tarea para ${selectedDeal.name}`,
                    dealId: selectedDeal.id,
                    clientId: selectedDeal.client_id || "",
                    leadId: selectedDeal.lead_id || "",
                  }
                : undefined
            }
            canCreate={can("tasks.create")}
            onCreated={() => {
              void loadRelated();
            }}
          />

          <Dialog
            open={lostDialogOpen}
            onOpenChange={(open) => {
              setLostDialogOpen(open);
              if (!open) {
                setLostNote("");
                setLostReason("Precio");
              }
            }}
          >
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Marcar oportunidad como perdida</DialogTitle>
                <DialogDescription>
                  Registra la razón de pérdida y una nota opcional para esta oportunidad.
                </DialogDescription>
              </DialogHeader>
              <form
                className="space-y-2.5"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!selectedDeal) return;
                  void handleMarkDealAsLost(selectedDeal, lostReason, lostNote);
                }}
              >
                <div>
                  <Label>Razón</Label>
                  <Select value={lostReason} onValueChange={setLostReason}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="Precio">Precio</SelectItem>
                      <SelectItem value="No respondió">No respondió</SelectItem>
                      <SelectItem value="No era el momento">No era el momento</SelectItem>
                      <SelectItem value="Eligió otra opción">Eligió otra opción</SelectItem>
                      <SelectItem value="No era buen fit">No era buen fit</SelectItem>
                      <SelectItem value="Otro">Otro</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label>Nota (opcional)</Label>
                  <Input
                    value={lostNote}
                    onChange={(e) => setLostNote(e.target.value)}
                    placeholder="Ej: presupuesto fuera de rango"
                  />
                </div>
                <div className="flex justify-end gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setLostDialogOpen(false)}
                    disabled={closingAsLost}
                  >
                    Cancelar
                  </Button>
                  <Button
                    type="submit"
                    variant="destructive"
                    disabled={closingAsLost || !selectedDeal}
                  >
                    {closingAsLost ? "Guardando..." : "Marcar perdida"}
                  </Button>
                </div>
              </form>
            </DialogContent>
          </Dialog>

          <AlertDialog
            open={convertClientDialogOpen}
            onOpenChange={(open) => {
              setConvertClientDialogOpen(open);
              if (!open) {
                setPendingWonDealId(null);
                setWonDealClientMatches([]);
                setSelectedWonDealClientId(null);
              }
            }}
          >
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Convertir a cliente</AlertDialogTitle>
                <AlertDialogDescription>
                  {wonDealClientMatches.length > 0
                    ? "Encontramos clientes de esta compañía con datos de contacto coincidentes. Revisa las opciones y elige si quieres asociar uno o continuar creando otro cliente. No cambiaremos ningún registro sin tu elección."
                    : "Esta oportunidad no tiene cliente conectado. Revisaremos si ya existe un cliente en esta compañía con el mismo correo, teléfono o WhatsApp antes de convertir el prospecto."}
                </AlertDialogDescription>
              </AlertDialogHeader>
              {wonDealClientMatches.length > 0 ? (
                <div className="space-y-2">
                  {wonDealClientMatches.map(({ client, reasons }) => (
                    <button
                      key={client.id}
                      type="button"
                      aria-pressed={selectedWonDealClientId === client.id}
                      onClick={() => setSelectedWonDealClientId(client.id)}
                      className={`w-full rounded-lg border px-3 py-2 text-left text-sm ${
                        selectedWonDealClientId === client.id
                          ? "border-blue-500 bg-blue-50"
                          : "border-slate-200 bg-white"
                      }`}
                    >
                      <span className="block font-medium text-slate-900">
                        {client.company_name ||
                          client.contact_person ||
                          client.email ||
                          "Cliente sin nombre"}
                      </span>
                      <span className="mt-0.5 block text-xs text-slate-600">
                        {[client.email, client.phone, client.whatsapp].filter(Boolean).join(" · ")}
                        {reasons.length ? ` · Coincide por ${reasons.join(", ")}` : ""}
                      </span>
                    </button>
                  ))}
                </div>
              ) : null}
              <AlertDialogFooter>
                <AlertDialogCancel disabled={convertingClient}>Más tarde</AlertDialogCancel>
                {wonDealClientMatches.length === 0 ? (
                  <AlertDialogAction
                    onClick={(event) => {
                      event.preventDefault();
                      void handleConvertWonDealToClient();
                    }}
                    disabled={convertingClient}
                  >
                    {convertingClient ? "Revisando..." : "Continuar"}
                  </AlertDialogAction>
                ) : (
                  <>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => void handleConvertWonDealToClient(null)}
                      disabled={convertingClient}
                    >
                      {convertingClient ? "Creando..." : "Crear otro cliente"}
                    </Button>
                    <Button
                      type="button"
                      onClick={() =>
                        selectedWonDealClientId &&
                        void handleConvertWonDealToClient(selectedWonDealClientId)
                      }
                      disabled={convertingClient || !selectedWonDealClientId}
                    >
                      {convertingClient ? "Asociando..." : "Asociar cliente seleccionado"}
                    </Button>
                  </>
                )}
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>

          <AlertDialog
            open={createProjectDialogOpen}
            onOpenChange={(open) => {
              setCreateProjectDialogOpen(open);
              if (!open) {
                setProjectCandidateDealId(null);
                setProductCandidates([]);
                setSelectedProductId(null);
                setDealProductsByProductId({});
              }
            }}
          >
            <AlertDialogContent className="max-w-xl">
              <AlertDialogHeader>
                <AlertDialogTitle>Crear proyecto desde producto</AlertDialogTitle>
                <AlertDialogDescription>
                  ¿Quieres crear un proyecto para el producto asociado a esta oportunidad?
                </AlertDialogDescription>
              </AlertDialogHeader>

              <div className="space-y-3">
                {productCandidates.length ? (
                  <div>
                    <Label>Producto</Label>
                    <Select
                      value={selectedProductId || ""}
                      onValueChange={(v) => setSelectedProductId(v || null)}
                    >
                      <SelectTrigger className="mt-1">
                        <SelectValue placeholder="Selecciona un producto" />
                      </SelectTrigger>
                      <SelectContent>
                        {productCandidates.map((p) => (
                          <SelectItem key={p.id} value={p.id}>
                            {p.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    {selectedProductId && dealProductsByProductId[selectedProductId]?.quantity ? (
                      <div className="mt-1 text-xs text-muted-foreground">
                        Cantidad: {dealProductsByProductId[selectedProductId]?.quantity}
                      </div>
                    ) : null}
                  </div>
                ) : (
                  <div className="text-sm text-muted-foreground">
                    Esta oportunidad no tiene producto asociado. Asocia un producto para crear un
                    proyecto automáticamente.
                  </div>
                )}
              </div>

              <AlertDialogFooter>
                <AlertDialogCancel disabled={creatingProject}>Más tarde</AlertDialogCancel>
                <AlertDialogAction
                  onClick={() => void handleCreateProjectFromWonDeal()}
                  disabled={creatingProject || !selectedProductId}
                >
                  {creatingProject ? "Creando..." : "Crear proyecto"}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>

          <AlertDialog
            open={!!deleteDealId}
            onOpenChange={(o) => {
              if (!o) setDeleteDealId(null);
            }}
          >
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Eliminar oportunidad</AlertDialogTitle>
                <AlertDialogDescription>Esto no se puede deshacer.</AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancelar</AlertDialogCancel>
                <AlertDialogAction
                  className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                  onClick={async () => {
                    if (!deleteDealId) return;
                    if (!can("deals.delete")) {
                      toast.error("No tienes permiso para eliminar");
                      return;
                    }
                    const { error } = await db.from("deals").delete().eq("id", deleteDealId);
                    if (error) {
                      toast.error(error.message || "No se pudo eliminar");
                      return;
                    }
                    toast.success("Oportunidad eliminada");
                    setDeals((prev) => prev.filter((d) => d.id !== deleteDealId));
                    setDealIdsByStage((prev) => {
                      const next: Record<string, string[]> = { ...prev };
                      for (const k of Object.keys(next))
                        next[k] = next[k].filter((id) => id !== deleteDealId);
                      return next;
                    });
                    if (selectedDeal?.id === deleteDealId) setSelectedDeal(null);
                    setDeleteDealId(null);
                  }}
                >
                  Eliminar
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>

          <Sheet
            open={archivedOpen}
            onOpenChange={(open) => {
              setArchivedOpen(open);
              if (!open) setArchivedSearch("");
            }}
          >
            <SheetContent side="right" className="w-full sm:max-w-[560px]">
              <SheetHeader>
                <SheetTitle>Archivados</SheetTitle>
                <SheetDescription>
                  Oportunidades movidas a etapa perdida. Puedes restaurarlas o eliminarlas.
                </SheetDescription>
              </SheetHeader>

              <div className="mt-5 grid gap-3">
                {archivedDeals.length === 0 ? (
                  <div className="rounded-[16px] border border-[#e6eaf0] bg-white p-4 text-sm font-normal text-[#667085]">
                    No hay oportunidades archivadas por ahora.
                  </div>
                ) : (
                  <div className="grid gap-3">
                    {archivedDeals
                      .slice()
                      .sort((a, b) => {
                        const at = a.updated_at ? new Date(a.updated_at).getTime() : 0;
                        const bt = b.updated_at ? new Date(b.updated_at).getTime() : 0;
                        return bt - at;
                      })
                      .slice(0, 200)
                      .map((deal) => (
                        <div
                          key={deal.id}
                          className="rounded-[16px] border border-[#e6eaf0] bg-white p-3.5 shadow-[0_10px_22px_rgba(15,23,42,0.055)]"
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <div className="text-[13px] font-semibold tracking-[-0.01em] truncate">
                                {deal.name}
                              </div>
                              <div className="text-[12px] font-normal text-[#667085]">
                                Etapa:{" "}
                                <span className="font-medium text-[#344054]">
                                  {getPipelineStageLabel(deal.stage)}
                                </span>
                              </div>
                            </div>
                            <div className="flex items-center gap-2">
                              <Button
                                variant="outline"
                                className="h-8 px-3 text-xs"
                                onClick={() => setSelectedDeal(deal)}
                              >
                                Ver
                              </Button>
                              <Button
                                className="h-8 px-3 text-xs"
                                onClick={() => {
                                  void restoreArchivedDeal(deal.id);
                                }}
                              >
                                Restaurar
                              </Button>
                            </div>
                          </div>

                          <div className="mt-3 flex items-center justify-end">
                            <Button
                              variant="destructive"
                              className="h-8 px-3 text-xs"
                              onClick={() => {
                                setDeleteDealId(deal.id);
                              }}
                            >
                              Eliminar
                            </Button>
                          </div>
                        </div>
                      ))}
                  </div>
                )}
              </div>
            </SheetContent>
          </Sheet>
        </div>
      </div>
    </div>
  );
}
