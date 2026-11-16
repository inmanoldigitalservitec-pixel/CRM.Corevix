import { useCallback, useEffect, useState } from "react";
import { Activity, ExternalLink, FileText, Pencil } from "lucide-react";
import { toast } from "sonner";
import { EstimateStatusActions } from "@/components/estimates/estimate-status-actions";
import {
  EstimateDetailsView,
  type EstimateDetailItem,
  type EstimateRecipient,
} from "@/components/estimates/estimate-details-view";
import { SalesDocumentWorkspaceDialog } from "@/components/sales/sales-document-workspace-dialog";
import { Button } from "@/components/ui/button";
import { TabsContent } from "@/components/ui/tabs";
import { useAuth } from "@/hooks/use-auth";
import { supabase } from "@/integrations/supabase/client";
import { formatCurrencyAmount } from "@/lib/currency";
import { estimateStatusActions } from "@/lib/estimates/status";

type Estimate = {
  id: string;
  number: number | null;
  title: string;
  status: string;
  client_id: string | null;
  lead_id: string | null;
  deal_id: string | null;
  is_primary: boolean;
  currency: string | null;
  date_issued: string | null;
  expiry_date: string | null;
  subtotal: number | null;
  tax: number | null;
  total: number | null;
  discount_type: string | null;
  discount_value: number | null;
  adjustment: number | null;
  notes: string | null;
  client_note: string | null;
  terms: string | null;
  estimate_data: Record<string, unknown> | null;
  public_token: string | null;
  created_at: string;
};
type Log = { id: string; action: string; detail: string | null; created_at: string };

export function EstimateWorkspaceDialog({
  estimateId,
  open,
  onOpenChange,
  onChanged,
  onEdit,
}: {
  estimateId: string | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onChanged?: () => void;
  onEdit?: (estimateId: string) => void;
}) {
  const { profile } = useAuth();
  const [tab, setTab] = useState("estimate");
  const [estimate, setEstimate] = useState<Estimate | null>(null);
  const [items, setItems] = useState<EstimateDetailItem[]>([]);
  const [logs, setLogs] = useState<Log[]>([]);
  const [recipient, setRecipient] = useState<EstimateRecipient | null>(null);
  const [dealName, setDealName] = useState<string | null>(null);
  const [invoiceId, setInvoiceId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    if (!estimateId || !profile?.company_id) return;
    setLoading(true);
    const db = supabase as any;
    const cid = profile.company_id;
    const [estimateRes, itemsRes, invoiceRes, logsRes] = await Promise.all([
      db.from("estimates").select("*").eq("company_id", cid).eq("id", estimateId).single(),
      db
        .from("estimate_items")
        .select("id,item_name,description,quantity,rate,tax_name,tax_rate,amount,is_optional")
        .eq("company_id", cid)
        .eq("estimate_id", estimateId)
        .order("sort_order", { ascending: true }),
      db
        .from("invoices")
        .select("id")
        .eq("company_id", cid)
        .eq("estimate_id", estimateId)
        .maybeSingle(),
      db
        .from("activity_logs")
        .select("id,action,detail,created_at")
        .eq("company_id", cid)
        .eq("entity_id", estimateId)
        .order("created_at", { ascending: false })
        .limit(100),
    ]);
    setLoading(false);
    if (estimateRes.error) {
      toast.error(estimateRes.error.message);
      return;
    }
    const row = estimateRes.data as Estimate;
    setEstimate(row);
    setItems((itemsRes.data || []) as EstimateDetailItem[]);
    setInvoiceId(invoiceRes.data?.id || null);
    setLogs((logsRes.data || []) as Log[]);
    const [clientRes, leadRes, dealRes] = await Promise.all([
      row.client_id
        ? db
            .from("clients")
            .select(
              "company_name,contact_person,email,phone,address,city,state,country,postal_code,tax_id",
            )
            .eq("company_id", cid)
            .eq("id", row.client_id)
            .maybeSingle()
        : Promise.resolve({ data: null }),
      row.lead_id
        ? db
            .from("leads")
            .select(
              "company_name,first_name,last_name,email,phone,address,city,state,country,postal_code",
            )
            .eq("company_id", cid)
            .eq("id", row.lead_id)
            .maybeSingle()
        : Promise.resolve({ data: null }),
      row.deal_id
        ? db.from("deals").select("name").eq("company_id", cid).eq("id", row.deal_id).maybeSingle()
        : Promise.resolve({ data: null }),
    ]);
    setRecipient((clientRes.data || leadRes.data || null) as EstimateRecipient | null);
    setDealName(dealRes.data?.name || null);
  }, [estimateId, profile?.company_id]);

  useEffect(() => {
    if (open) {
      setTab("estimate");
      setEstimate(null);
      setItems([]);
      setLogs([]);
      setRecipient(null);
      setDealName(null);
      setInvoiceId(null);
      void load();
    }
  }, [open, load]);
  const money = (value: number | null | undefined) =>
    formatCurrencyAmount(value || 0, estimate?.currency || "USD");
  const changeStatus = async (status: string) => {
    if (
      !estimate ||
      !profile?.company_id ||
      !estimateStatusActions(estimate.status).some((a) => a.status === status)
    )
      return;
    setBusy(true);
    const { error } = await (supabase as any)
      .from("estimates")
      .update({ status })
      .eq("company_id", profile.company_id)
      .eq("id", estimate.id);
    setBusy(false);
    if (error) {
      toast.error(error.message);
      return;
    }
    await load();
    onChanged?.();
  };
  const convert = async () => {
    if (!estimate || estimate.status !== "Accepted" || (estimate.deal_id && !estimate.is_primary))
      return;
    setBusy(true);
    const { data: result, error } = await (supabase as any).rpc("convert_estimate_to_invoice", {
      p_estimate_id: estimate.id,
    });
    setBusy(false);
    if (error) {
      toast.error(error.message);
      return;
    }
    await load();
    const converted = Array.isArray(result) ? result[0] : result;
    if (converted?.invoice_id) setInvoiceId(converted.invoice_id);
    onChanged?.();
    toast.success("Cotización convertida en factura.");
  };
  const canConvert =
    estimate?.status === "Accepted" && !invoiceId && (!estimate.deal_id || estimate.is_primary);
  const viewInvoice = () => {
    if (invoiceId) window.location.href = `/invoices?invoiceId=${encodeURIComponent(invoiceId)}`;
  };

  return (
    <SalesDocumentWorkspaceDialog
      open={open}
      onOpenChange={onOpenChange}
      title={estimate?.number ? `EST-${estimate.number}` : "Cotización"}
      status={
        estimate ? (
          <EstimateStatusActions
            status={estimate.status}
            disabled={busy}
            onTransition={changeStatus}
          />
        ) : null
      }
      meta={
        estimate ? (
          <>
            <span>{estimate.title}</span>
            <span>·</span>
            <span>{money(estimate.total)}</span>
          </>
        ) : null
      }
      actions={
        estimate ? (
          <>
            {estimate.public_token ? (
              <Button
                variant="ghost"
                size="sm"
                className="border-b border-slate-200 rounded-none shadow-none"
                onClick={() =>
                  window.open(
                    `/estimate/public/${estimate.public_token}`,
                    "_blank",
                    "noopener,noreferrer",
                  )
                }
              >
                <ExternalLink className="mr-2 h-4 w-4" />
                Ver pública
              </Button>
            ) : null}
            <Button
              variant="ghost"
              size="sm"
              className="rounded-none border-b border-slate-200 shadow-none"
              onClick={() =>
                onEdit
                  ? onEdit(estimate.id)
                  : window.location.assign(`/estimates?editId=${encodeURIComponent(estimate.id)}`)
              }
              disabled={busy}
            >
              <Pencil className="mr-2 h-4 w-4" />
              Editar
            </Button>
            {invoiceId ? (
              <Button
                variant="ghost"
                size="sm"
                className="rounded-none border-b border-slate-200 shadow-none"
                onClick={viewInvoice}
              >
                <FileText className="mr-2 h-4 w-4" />
                Ver factura
              </Button>
            ) : canConvert ? (
              <Button
                variant="ghost"
                size="sm"
                className="rounded-none border-b border-slate-200 shadow-none"
                onClick={() => void convert()}
                disabled={busy}
              >
                <FileText className="mr-2 h-4 w-4" />
                Convertir en factura
              </Button>
            ) : null}
          </>
        ) : null
      }
      tabs={[
        { value: "estimate", label: "Cotización", icon: FileText },
        { value: "activity", label: "Actividad", icon: Activity },
      ]}
      activeTab={tab}
      onActiveTabChange={setTab}
    >
      <TabsContent value="estimate" className="mt-0 space-y-6">
        {loading && !estimate ? (
          <p className="text-sm text-slate-500">Cargando cotización...</p>
        ) : estimate ? (
          <EstimateDetailsView
            estimate={estimate}
            items={items}
            recipient={recipient}
            dealName={dealName}
          />
        ) : (
          <p className="text-sm text-slate-500">No se pudo cargar la cotización.</p>
        )}
      </TabsContent>
      <TabsContent value="activity" className="mt-0">
        <div className="divide-y divide-slate-100">
          {logs.map((log) => (
            <div key={log.id} className="py-3 text-sm">
              <p className="text-slate-950">{log.detail || log.action.replaceAll("_", " ")}</p>
              <p className="mt-1 text-xs text-slate-500">
                {new Date(log.created_at).toLocaleString("es-DO")}
              </p>
            </div>
          ))}
          {estimate ? (
            <div className="py-3 text-sm">
              <p className="text-slate-950">Cotización creada</p>
              <p className="mt-1 text-xs text-slate-500">
                {new Date(estimate.created_at).toLocaleString("es-DO")}
              </p>
            </div>
          ) : null}
        </div>
      </TabsContent>
    </SalesDocumentWorkspaceDialog>
  );
}
