import { useEffect, useState } from "react";
import { Archive, Download, FileText, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { CrmDetailLineButton } from "@/components/crm/crm-detail-layout";
import { ClientProspectSearchSelect } from "@/components/crm/client-prospect-search-select";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

const db = supabase as any;
type RecordRow = Record<string, any>;
type Form = {
  title: string;
  client_id: string;
  lead_id: string;
  deal_id: string;
  proposal_date: string;
  executive_summary: string;
  client_need: string;
  proposed_solution: string;
  project_scope: string;
  methodology: string;
  deliverables: string;
  estimated_time: string;
  valid_until: string;
  general_terms: string;
  notes: string;
};
const empty = (clientId = "", dealId = "", leadId = ""): Form => ({
  title: "",
  client_id: clientId,
  lead_id: leadId,
  deal_id: dealId,
  proposal_date: new Date().toISOString().slice(0, 10),
  executive_summary: "",
  client_need: "",
  proposed_solution: "",
  project_scope: "",
  methodology: "",
  deliverables: "",
  estimated_time: "",
  valid_until: "",
  general_terms: "",
  notes: "",
});
const fields: Array<[keyof Form, string]> = [
  ["executive_summary", "Resumen ejecutivo *"],
  ["client_need", "Necesidad del cliente"],
  ["proposed_solution", "Solución propuesta *"],
  ["project_scope", "Alcance del proyecto"],
  ["methodology", "Metodología"],
  ["deliverables", "Entregables"],
  ["estimated_time", "Tiempo estimado"],
  ["general_terms", "Condiciones generales"],
  ["notes", "Notas internas"],
];
const labels: Record<string, string> = {
  Draft: "Borrador",
  PendingSend: "Pendiente de envío",
  Sent: "Enviada",
  Viewed: "Vista",
  Accepted: "Aceptada",
  Approved: "Aceptada",
  Rejected: "Rechazada",
  Expired: "Vencida",
  Archived: "Archivada",
};

const statusTone: Record<string, string> = {
  Draft: "bg-slate-100 text-slate-600",
  PendingSend: "bg-amber-50 text-amber-700",
  Sent: "bg-blue-50 text-blue-700",
  Viewed: "bg-indigo-50 text-indigo-700",
  Accepted: "bg-emerald-50 text-emerald-700",
  Approved: "bg-emerald-50 text-emerald-700",
  Rejected: "bg-rose-50 text-rose-700",
  Expired: "bg-orange-50 text-orange-700",
  Archived: "bg-slate-100 text-slate-500",
};

function proposalStatusActions(status: string) {
  if (status === "Draft" || status === "PendingSend") {
    return [{ status: "Sent", label: "Marcar como enviada" }];
  }
  if (status === "Sent" || status === "Viewed") {
    return [
      { status: "Accepted", label: "Marcar como aceptada" },
      { status: "Rejected", label: "Marcar como rechazada" },
      { status: "Expired", label: "Marcar como vencida" },
    ];
  }
  return [];
}

function DetailText({ label, value }: { label: string; value?: string | null }) {
  return (
    <div className="min-w-0">
      <div className="text-[11px] font-normal uppercase tracking-wide text-slate-500">{label}</div>
      <div className="mt-1 whitespace-pre-wrap break-words text-sm font-normal leading-6 text-slate-950">
        {value || "—"}
      </div>
    </div>
  );
}

export function ProposalDocumentDialog({
  open,
  onOpenChange,
  proposalId,
  initialClientId,
  initialLeadId,
  initialDealId,
  initialClientName,
  initialDealName,
  onChanged,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  proposalId?: string | null;
  initialClientId?: string | null;
  initialLeadId?: string | null;
  initialDealId?: string | null;
  initialClientName?: string | null;
  initialDealName?: string | null;
  onChanged?: () => void;
}) {
  const { profile, user } = useAuth();
  const lockClient = !proposalId && Boolean(initialClientId || initialLeadId);
  const lockDeal = !proposalId && Boolean(initialDealId);
  const [mode, setMode] = useState<"choose" | "form" | "import" | "view">("choose");
  const [proposal, setProposal] = useState<RecordRow | null>(null);
  const [form, setForm] = useState<Form>(empty());
  const [clients, setClients] = useState<RecordRow[]>([]);
  const [leads, setLeads] = useState<RecordRow[]>([]);
  const [deals, setDeals] = useState<RecordRow[]>([]);
  const [quotes, setQuotes] = useState<RecordRow[]>([]);
  const [links, setLinks] = useState<RecordRow[]>([]);
  const [documents, setDocuments] = useState<RecordRow[]>([]);
  const [activity, setActivity] = useState<RecordRow[]>([]);
  const [file, setFile] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  const [attachQuoteId, setAttachQuoteId] = useState("");
  const [selectedQuoteIds, setSelectedQuoteIds] = useState<string[]>([]);
  const compactCreation = mode === "choose" || mode === "import";
  const creationDialogClass = compactCreation
    ? "md:h-auto md:max-h-[88vh] md:w-[min(680px,calc(100vw-32px))] md:max-w-[680px]"
    : mode === "form"
      ? "md:h-[88vh] md:w-[min(900px,calc(100vw-32px))] md:max-w-[900px]"
      : "md:h-[92vh] md:w-[calc(100vw-24px)] md:max-w-[1180px]";

  async function loadProposal(id: string) {
    if (!profile?.company_id) return;
    const [p, l, d, a] = await Promise.all([
      db.from("proposals").select("*").eq("company_id", profile.company_id).eq("id", id).single(),
      db
        .from("proposal_estimates")
        .select("estimate_id")
        .eq("company_id", profile.company_id)
        .eq("proposal_id", id),
      db
        .from("proposal_documents")
        .select("*")
        .eq("company_id", profile.company_id)
        .eq("proposal_id", id)
        .order("created_at"),
      db
        .from("proposal_activity")
        .select("*")
        .eq("company_id", profile.company_id)
        .eq("proposal_id", id)
        .order("created_at", { ascending: false }),
    ]);
    if (p.error) {
      toast.error(p.error.message);
      return;
    }
    setProposal(p.data);
    setLinks(l.data || []);
    setDocuments(d.data || []);
    setActivity(a.data || []);
    setForm({
      ...empty(),
      ...Object.fromEntries(Object.keys(empty()).map((key) => [key, p.data[key] || ""])),
    } as Form);
    setMode("view");
  }

  useEffect(() => {
    if (!open || !profile?.company_id) return;
    setProposal(null);
    setSelectedQuoteIds([]);
    setForm(empty(initialClientId || "", initialDealId || "", initialLeadId || ""));
    setFile(null);
    setMode(proposalId ? "view" : "choose");
    void Promise.all([
      db
        .from("clients")
        .select("id,company_name")
        .eq("company_id", profile.company_id)
        .order("company_name"),
      db
        .from("leads")
        .select("id,first_name,last_name,company_name,email")
        .eq("company_id", profile.company_id)
        .order("created_at", { ascending: false }),
      db.from("deals").select("id,name,client_id,lead_id").eq("company_id", profile.company_id),
      db
        .from("estimates")
        .select("id,number,title,status,client_id,deal_id")
        .eq("company_id", profile.company_id),
    ]).then(([c, l, d, q]) => {
      setClients(c.data || []);
      setLeads(l.data || []);
      setDeals(d.data || []);
      setQuotes(q.data || []);
    });
    if (proposalId) void loadProposal(proposalId);
  }, [open, proposalId, initialClientId, initialDealId, profile?.company_id]);

  const patch = (key: keyof Form, value: string) => {
    if (key === "client_id" || key === "lead_id" || key === "deal_id") setSelectedQuoteIds([]);
    setForm((current) => ({
      ...current,
      [key]: value,
      ...(key === "client_id" ? { lead_id: "", deal_id: "" } : {}),
      ...(key === "lead_id" ? { client_id: "", deal_id: "" } : {}),
    }));
  };
  async function save() {
    if (!profile?.company_id || !user?.id || saving) return;
    const importedDocument = Boolean(
      proposal && documents.length && !proposal.executive_summary && !proposal.proposed_solution,
    );
    if (
      !form.title.trim() ||
      (!form.client_id && !form.lead_id) ||
      (!importedDocument && (!form.executive_summary.trim() || !form.proposed_solution.trim()))
    ) {
      toast.error("Completa nombre, cliente o prospecto, resumen y solución.");
      return;
    }
    setSaving(true);
    let newProposalId: string | null = null;
    try {
      const payload = {
        ...form,
        deal_id: form.deal_id || null,
        client_id: form.client_id || null,
        lead_id: form.lead_id || null,
        valid_until: form.valid_until || null,
        proposal_date: form.proposal_date || null,
      };
      const result = proposal
        ? await db
            .from("proposals")
            .update(payload)
            .eq("company_id", profile.company_id)
            .eq("id", proposal.id)
            .select("id")
            .single()
        : await db
            .from("proposals")
            .insert({
              ...payload,
              company_id: profile.company_id,
              number: `PROP-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
              status: "Draft",
              created_by: user.id,
            })
            .select("id")
            .single();
      if (result.error) throw result.error;
      if (!proposal) newProposalId = result.data.id;
      if (!proposal && selectedQuoteIds.length) {
        const linked = await db.from("proposal_estimates").insert(
          selectedQuoteIds.map((estimateId) => ({
            company_id: profile.company_id,
            proposal_id: result.data.id,
            estimate_id: estimateId,
          })),
        );
        if (linked.error) throw linked.error;
      }
      await loadProposal(result.data.id);
      onChanged?.();
      toast.success("Propuesta guardada.");
    } catch (error: any) {
      if (newProposalId)
        await db
          .from("proposals")
          .delete()
          .eq("id", newProposalId)
          .eq("company_id", profile.company_id);
      toast.error(error.message || "No se pudo guardar.");
    } finally {
      setSaving(false);
    }
  }
  async function uploadDocument(targetId: string, selected: File): Promise<string> {
    if (!profile?.company_id) throw new Error("Falta la empresa.");
    const pdf = selected.type === "application/pdf" || selected.name.toLowerCase().endsWith(".pdf");
    const docx =
      selected.type === "application/vnd.openxmlformats-officedocument.wordprocessingml.document" ||
      selected.name.toLowerCase().endsWith(".docx");
    if (!pdf && !docx) throw new Error("Selecciona un PDF o DOCX.");
    if (selected.size > 20 * 1024 * 1024) throw new Error("El archivo supera 20 MB.");
    const path = `${profile.company_id}/${targetId}/${crypto.randomUUID()}-${selected.name.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
    const mime = pdf
      ? "application/pdf"
      : "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
    const uploaded = await supabase.storage
      .from("proposal-documents")
      .upload(path, selected, { contentType: mime });
    if (uploaded.error) throw uploaded.error;
    const saved = await db.from("proposal_documents").insert({
      company_id: profile.company_id,
      proposal_id: targetId,
      file_name: selected.name,
      file_format: mime,
      file_size: selected.size,
      storage_path: path,
    });
    if (saved.error) {
      await supabase.storage.from("proposal-documents").remove([path]);
      throw saved.error;
    }
    return path;
  }
  async function importFile() {
    if (
      !file ||
      !profile?.company_id ||
      !user?.id ||
      !form.title.trim() ||
      (!form.client_id && !form.lead_id)
    ) {
      toast.error("Indica nombre, cliente o prospecto y archivo.");
      return;
    }
    setSaving(true);
    let createdId: string | null = null;
    let uploadedPath: string | null = null;
    try {
      const created = await db
        .from("proposals")
        .insert({
          company_id: profile.company_id,
          number: `PROP-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
          title: form.title.trim(),
          client_id: form.client_id,
          lead_id: form.lead_id || null,
          deal_id: form.deal_id || null,
          proposal_date: form.proposal_date,
          status: "Draft",
          created_by: user.id,
        })
        .select("id")
        .single();
      if (created.error) throw created.error;
      createdId = created.data.id;
      uploadedPath = await uploadDocument(createdId!, file);
      await db.from("proposal_activity").insert({
        company_id: profile.company_id,
        proposal_id: createdId,
        action: "imported",
        details: file.name,
      });
      if (selectedQuoteIds.length) {
        const linked = await db.from("proposal_estimates").insert(
          selectedQuoteIds.map((estimateId) => ({
            company_id: profile.company_id,
            proposal_id: createdId,
            estimate_id: estimateId,
          })),
        );
        if (linked.error) throw linked.error;
      }
      await loadProposal(createdId!);
      onChanged?.();
      toast.success("Documento importado.");
    } catch (error: any) {
      if (uploadedPath) await supabase.storage.from("proposal-documents").remove([uploadedPath]);
      if (createdId)
        await db
          .from("proposals")
          .delete()
          .eq("id", createdId)
          .eq("company_id", profile.company_id);
      toast.error(error.message || "No se pudo importar.");
    } finally {
      setSaving(false);
    }
  }
  async function download(doc: RecordRow) {
    const result = await supabase.storage
      .from("proposal-documents")
      .createSignedUrl(doc.storage_path, 60);
    if (result.error || !result.data?.signedUrl) {
      toast.error("No se pudo abrir el documento.");
      return;
    }
    window.open(result.data.signedUrl, "_blank", "noopener,noreferrer");
  }
  async function changeStatus(status: string) {
    if (!proposal || !profile?.company_id) return;
    const result = await db
      .from("proposals")
      .update({
        status,
        ...(status === "Archived" ? { archived_at: new Date().toISOString() } : {}),
      })
      .eq("id", proposal.id)
      .eq("company_id", profile.company_id);
    if (result.error) {
      toast.error(result.error.message);
      return;
    }
    await loadProposal(proposal.id);
    onChanged?.();
  }
  function exportPdf() {
    if (!proposal) return;
    const escape = (value: unknown) =>
      String(value || "").replace(
        /[&<>"']/g,
        (char) =>
          ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char] || char,
      );
    const sections = fields
      .filter(([key]) => key !== "notes")
      .map(
        ([key, label]) =>
          `<section><h2>${escape(label.replace(" *", ""))}</h2><p>${escape(proposal[key])}</p></section>`,
      )
      .join("");
    const html = `<!doctype html><html lang="es"><meta charset="utf-8"><title>${escape(proposal.title)}</title><style>body{font-family:Arial,sans-serif;margin:48px;color:#111827}h1{font-size:28px}h2{font-size:14px;text-transform:uppercase;color:#64748b;margin-top:28px}p{white-space:pre-wrap;line-height:1.5}section{break-inside:avoid}</style><h1>${escape(proposal.title)}</h1><p>${escape(proposal.proposal_date)}</p>${sections}</html>`;
    const url = URL.createObjectURL(new Blob([html], { type: "text/html" }));
    const printWindow = window.open(url, "_blank");
    if (!printWindow) {
      URL.revokeObjectURL(url);
      toast.error("Permite abrir la ventana de impresión.");
      return;
    }
    printWindow.addEventListener(
      "load",
      () => {
        printWindow.print();
        setTimeout(() => URL.revokeObjectURL(url), 60000);
      },
      { once: true },
    );
  }
  async function removeProposal() {
    if (!proposal || !profile?.company_id) return;
    if (!window.confirm("¿Eliminar esta propuesta y sus documentos?")) return;
    const paths = documents.map((doc) => doc.storage_path);
    const deleted = await db
      .from("proposals")
      .delete()
      .eq("company_id", profile.company_id)
      .eq("id", proposal.id);
    if (deleted.error) {
      toast.error(deleted.error.message);
      return;
    }
    if (paths.length) await supabase.storage.from("proposal-documents").remove(paths);
    onChanged?.();
    onOpenChange(false);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className={`flex h-[100dvh] w-screen max-w-none flex-col gap-0 overflow-hidden rounded-none border-0 bg-white p-0 shadow-none md:border md:border-slate-200 ${creationDialogClass}`}
      >
        <DialogHeader className="shrink-0 border-b border-slate-100 bg-white px-4 py-4 pr-12 md:px-5 md:pr-12">
          <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
            <div className="min-w-0">
              <DialogTitle className="truncate text-xl font-normal tracking-normal text-slate-950">
                {proposal
                  ? proposal.title
                  : mode === "import"
                    ? "Importar propuesta"
                    : "Nueva propuesta"}
              </DialogTitle>
              {proposal && mode === "view" ? (
                <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-slate-500">
                  {proposalStatusActions(proposal.status).length ? (
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <button
                          type="button"
                          className={`cursor-pointer rounded-full px-2 py-0.5 text-xs transition-opacity hover:opacity-80 ${statusTone[proposal.status] || statusTone.Draft}`}
                          aria-label={`Estado: ${labels[proposal.status] || proposal.status}. Abrir acciones`}
                        >
                          {labels[proposal.status] || proposal.status}
                        </button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="start">
                        {proposalStatusActions(proposal.status).map((action) => (
                          <DropdownMenuItem
                            key={action.status}
                            onSelect={() => void changeStatus(action.status)}
                          >
                            <span
                              className={`h-2 w-2 rounded-full ${action.status === "Sent" ? "bg-blue-500" : action.status === "Accepted" ? "bg-emerald-500" : action.status === "Rejected" ? "bg-rose-500" : "bg-amber-500"}`}
                            />
                            {action.label}
                          </DropdownMenuItem>
                        ))}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  ) : (
                    <span
                      className={`rounded-full px-2 py-0.5 text-xs ${statusTone[proposal.status] || statusTone.Draft}`}
                    >
                      {labels[proposal.status] || proposal.status}
                    </span>
                  )}
                  <span>
                    {clients.find((c) => c.id === proposal.client_id)?.company_name ||
                      "Sin cliente"}
                  </span>
                  {proposal.proposal_date ? <span>· {proposal.proposal_date}</span> : null}
                </div>
              ) : null}
            </div>
            {proposal && mode === "view" ? (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                <CrmDetailLineButton
                  icon={<Pencil className="h-4 w-4" />}
                  onClick={() => setMode("form")}
                >
                  Editar
                </CrmDetailLineButton>
                <CrmDetailLineButton icon={<Download className="h-4 w-4" />} onClick={exportPdf}>
                  Exportar PDF
                </CrmDetailLineButton>
                <CrmDetailLineButton
                  icon={<Archive className="h-4 w-4" />}
                  onClick={() => void changeStatus("Archived")}
                >
                  Archivar
                </CrmDetailLineButton>
                <CrmDetailLineButton
                  tone="danger"
                  icon={<Trash2 className="h-4 w-4" />}
                  onClick={() => void removeProposal()}
                >
                  Eliminar
                </CrmDetailLineButton>
              </div>
            ) : null}
          </div>
        </DialogHeader>
        <div className="min-h-0 flex-1 overflow-y-auto bg-white px-4 py-5 md:px-5">
          {mode === "choose" ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <Button
                className="h-28 rounded-none border-slate-200 shadow-none"
                variant="outline"
                onClick={() => setMode("form")}
              >
                <Plus className="mr-2" /> Crear desde cero
              </Button>
              <Button
                className="h-28 rounded-none border-slate-200 shadow-none"
                variant="outline"
                onClick={() => setMode("import")}
              >
                <FileText className="mr-2" /> Importar PDF o DOCX
              </Button>
            </div>
          ) : null}
          {mode === "form" || mode === "import" ? (
            <div className="space-y-5">
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="space-y-1 text-sm">
                  Nombre *
                  <Input
                    className="rounded-none border-0 border-b border-slate-200 px-0 shadow-none focus-visible:ring-0"
                    value={form.title}
                    onChange={(e) => patch("title", e.target.value)}
                  />
                </label>
                <label className="space-y-1 text-sm">
                  Cliente o prospecto *
                  <ClientProspectSearchSelect
                    clients={[
                      ...(initialClientId && !clients.some((item) => item.id === initialClientId)
                        ? [{ id: initialClientId, label: initialClientName || "Cliente vinculado" }]
                        : []),
                      ...clients.map((client) => ({
                        id: client.id,
                        label: client.company_name || "Cliente sin nombre",
                      })),
                    ]}
                    prospects={[
                      ...(initialLeadId && !leads.some((item) => item.id === initialLeadId)
                        ? [{ id: initialLeadId, label: "Prospecto vinculado" }]
                        : []),
                      ...leads.map((lead) => ({
                        id: lead.id,
                        label:
                          [lead.first_name, lead.last_name].filter(Boolean).join(" ") ||
                          lead.company_name ||
                          "Prospecto sin nombre",
                        searchText: [lead.company_name, lead.email].filter(Boolean).join(" "),
                      })),
                    ]}
                    value={
                      form.client_id
                        ? { type: "client", id: form.client_id }
                        : form.lead_id
                          ? { type: "lead", id: form.lead_id }
                          : null
                    }
                    disabled={lockClient}
                    onChange={(selected) => {
                      setSelectedQuoteIds([]);
                      setForm((current) => ({
                        ...current,
                        client_id: selected?.type === "client" ? selected.id : "",
                        lead_id: selected?.type === "lead" ? selected.id : "",
                        deal_id: lockDeal ? current.deal_id : "",
                      }));
                    }}
                  />
                </label>
                <label className="space-y-1 text-sm">
                  Oportunidad
                  <Select
                    value={form.deal_id || "none"}
                    disabled={lockDeal}
                    onValueChange={(value) => patch("deal_id", value === "none" ? "" : value)}
                  >
                    <SelectTrigger className="h-10 w-full rounded-none border-0 border-b border-slate-200 bg-white px-0 text-sm font-normal shadow-none focus:ring-0 focus:ring-offset-0">
                      <SelectValue placeholder="Vincular a una oportunidad" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">Sin oportunidad</SelectItem>
                      {initialDealId && !deals.some((deal) => deal.id === initialDealId) ? (
                        <SelectItem value={initialDealId}>
                          {initialDealName || "Oportunidad actual"}
                        </SelectItem>
                      ) : null}
                      {deals
                        .filter((d) =>
                          form.client_id
                            ? d.client_id === form.client_id
                            : form.lead_id && d.lead_id === form.lead_id,
                        )
                        .map((d) => (
                          <SelectItem key={d.id} value={d.id}>
                            {d.name}
                          </SelectItem>
                        ))}
                    </SelectContent>
                  </Select>
                </label>
                <label className="space-y-1 text-sm">
                  Fecha
                  <Input
                    className="rounded-none border-0 border-b border-slate-200 px-0 shadow-none focus-visible:ring-0"
                    type="date"
                    value={form.proposal_date}
                    onChange={(e) => patch("proposal_date", e.target.value)}
                  />
                </label>
              </div>
              {mode === "import" ? (
                <label className="block space-y-1 text-sm">
                  Archivo PDF o DOCX
                  <Input
                    className="rounded-none border-0 border-b border-slate-200 px-0 shadow-none focus-visible:ring-0"
                    type="file"
                    accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                    onChange={(e) => setFile(e.target.files?.[0] || null)}
                  />
                </label>
              ) : (
                <>
                  <div className="grid gap-4 sm:grid-cols-2">
                    {fields.map(([key, label]) => (
                      <label key={key} className="space-y-1 text-sm">
                        {label}
                        <Textarea
                          className="rounded-none border-0 border-b border-slate-200 px-0 shadow-none focus-visible:ring-0"
                          value={form[key]}
                          onChange={(e) => patch(key, e.target.value)}
                          rows={3}
                        />
                      </label>
                    ))}
                  </div>
                  <label className="block space-y-1 text-sm">
                    Válida hasta
                    <Input
                      className="rounded-none border-0 border-b border-slate-200 px-0 shadow-none focus-visible:ring-0"
                      type="date"
                      value={form.valid_until}
                      onChange={(e) => patch("valid_until", e.target.value)}
                    />
                  </label>
                </>
              )}
              {!proposal ? (
                <div className="space-y-2 border-t pt-4">
                  <h3 className="text-sm font-medium">Cotizaciones relacionadas</h3>
                  {quotes
                    .filter(
                      (quote) =>
                        quote.client_id === form.client_id &&
                        (!form.deal_id || quote.deal_id === form.deal_id),
                    )
                    .map((quote) => (
                      <label key={quote.id} className="flex items-center gap-2 text-sm">
                        <input
                          type="checkbox"
                          checked={selectedQuoteIds.includes(quote.id)}
                          onChange={(event) =>
                            setSelectedQuoteIds((current) =>
                              event.target.checked
                                ? [...current, quote.id]
                                : current.filter((id) => id !== quote.id),
                            )
                          }
                        />{" "}
                        EST-{quote.number} · {quote.title}
                      </label>
                    ))}
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      window.location.href = `/estimates${form.deal_id ? `?dealId=${encodeURIComponent(form.deal_id)}` : ""}`;
                    }}
                  >
                    Crear cotización
                  </Button>
                </div>
              ) : null}
              <div className="flex gap-2">
                <Button
                  disabled={saving}
                  onClick={() => void (mode === "import" ? importFile() : save())}
                >
                  {saving ? "Guardando…" : "Guardar propuesta"}
                </Button>
                <Button variant="outline" onClick={() => setMode(proposal ? "view" : "choose")}>
                  Cancelar
                </Button>
              </div>
            </div>
          ) : null}
          {mode === "view" && proposal ? (
            <div className="mx-auto max-w-[1080px] space-y-7">
              <section className="border-b border-slate-100 pb-6">
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  <DetailText
                    label="Cliente"
                    value={clients.find((c) => c.id === proposal.client_id)?.company_name}
                  />
                  <DetailText
                    label="Oportunidad"
                    value={deals.find((d) => d.id === proposal.deal_id)?.name}
                  />
                  <DetailText label="Fecha" value={proposal.proposal_date} />
                  <DetailText label="Válida hasta" value={proposal.valid_until} />
                </div>
              </section>
              <section className="border-b border-slate-100 pb-6">
                <h3 className="mb-4 text-sm font-normal text-slate-950">Propuesta</h3>
                <div className="grid gap-x-10 gap-y-6 md:grid-cols-2">
                  <DetailText label="Resumen ejecutivo" value={proposal.executive_summary} />
                  <DetailText label="Necesidad del cliente" value={proposal.client_need} />
                  <DetailText label="Solución propuesta" value={proposal.proposed_solution} />
                  <DetailText label="Alcance del proyecto" value={proposal.project_scope} />
                  <DetailText label="Metodología" value={proposal.methodology} />
                  <DetailText label="Entregables" value={proposal.deliverables} />
                  <DetailText label="Tiempo estimado" value={proposal.estimated_time} />
                  <DetailText label="Condiciones generales" value={proposal.general_terms} />
                </div>
              </section>
              {proposal.notes ? (
                <section className="border-b border-slate-100 pb-6">
                  <DetailText label="Notas internas" value={proposal.notes} />
                </section>
              ) : null}
              <section className="space-y-4 border-b border-slate-100 pb-6">
                <div>
                  <h3 className="text-sm font-normal text-slate-950">Cotizaciones relacionadas</h3>
                  <p className="mt-1 text-xs text-slate-500">
                    Cotizaciones vinculadas a esta propuesta.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <select
                    className="h-9 min-w-48 border-0 border-b border-slate-200 bg-white px-0 text-sm text-slate-950 shadow-none outline-none"
                    value={attachQuoteId}
                    onChange={(e) => setAttachQuoteId(e.target.value)}
                  >
                    <option value="">Asociar cotización</option>
                    {quotes
                      .filter(
                        (q) =>
                          q.client_id === proposal.client_id &&
                          (!proposal.deal_id || q.deal_id === proposal.deal_id) &&
                          !links.some((l) => l.estimate_id === q.id),
                      )
                      .map((q) => (
                        <option key={q.id} value={q.id}>
                          EST-{q.number} · {q.title}
                        </option>
                      ))}
                  </select>
                  <CrmDetailLineButton
                    disabled={!attachQuoteId}
                    onClick={async () => {
                      const r = await db.from("proposal_estimates").insert({
                        company_id: profile?.company_id,
                        proposal_id: proposal.id,
                        estimate_id: attachQuoteId,
                      });
                      if (r.error) toast.error(r.error.message);
                      else {
                        setAttachQuoteId("");
                        void loadProposal(proposal.id);
                        onChanged?.();
                      }
                    }}
                  >
                    Asociar
                  </CrmDetailLineButton>
                  <CrmDetailLineButton
                    icon={<Plus className="h-4 w-4" />}
                    onClick={() => {
                      window.location.href = `/estimates${proposal.deal_id ? `?dealId=${encodeURIComponent(proposal.deal_id)}` : ""}`;
                    }}
                  >
                    Crear cotización
                  </CrmDetailLineButton>
                </div>
                {links.length === 0 ? (
                  <p className="text-sm text-slate-500">Sin cotizaciones asociadas.</p>
                ) : null}
                {links.map((link) => {
                  const q = quotes.find((item) => item.id === link.estimate_id);
                  return (
                    <div
                      key={link.estimate_id}
                      className="flex items-center justify-between gap-4 border-b border-slate-100 py-3 text-sm"
                    >
                      <span>
                        EST-{q?.number || "—"} · {q?.title || "Cotización"}
                      </span>
                      <CrmDetailLineButton
                        onClick={async () => {
                          await db
                            .from("proposal_estimates")
                            .delete()
                            .eq("proposal_id", proposal.id)
                            .eq("estimate_id", link.estimate_id);
                          void loadProposal(proposal.id);
                          onChanged?.();
                        }}
                      >
                        Quitar
                      </CrmDetailLineButton>
                    </div>
                  );
                })}
              </section>
              <section className="space-y-4 border-b border-slate-100 pb-6">
                <div>
                  <h3 className="text-sm font-normal text-slate-950">Documentos</h3>
                  <p className="mt-1 text-xs text-slate-500">Archivos originales y adjuntos.</p>
                </div>
                <Input
                  className="max-w-sm rounded-none border-0 border-b border-slate-200 px-0 shadow-none file:mr-4 file:border-0 file:bg-transparent file:text-sm file:text-slate-950"
                  type="file"
                  accept=".pdf,.docx"
                  onChange={async (e) => {
                    const selected = e.target.files?.[0];
                    if (!selected) return;
                    try {
                      await uploadDocument(proposal.id, selected);
                      await loadProposal(proposal.id);
                      onChanged?.();
                    } catch (error: any) {
                      toast.error(error.message);
                    }
                  }}
                />
                {documents.length === 0 ? (
                  <p className="text-sm text-slate-500">Sin documentos adjuntos.</p>
                ) : null}
                {documents.map((doc) => (
                  <div
                    key={doc.id}
                    className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 py-3 text-sm"
                  >
                    <span>
                      {doc.file_name} · {Math.round(doc.file_size / 1024)} KB
                    </span>
                    <div className="flex gap-2">
                      {doc.file_format === "application/pdf" ? (
                        <CrmDetailLineButton onClick={() => void download(doc)}>
                          Ver
                        </CrmDetailLineButton>
                      ) : null}
                      <CrmDetailLineButton onClick={() => void download(doc)}>
                        Descargar
                      </CrmDetailLineButton>
                      <CrmDetailLineButton
                        onClick={async () => {
                          if (!profile?.company_id) return;
                          const result = await db
                            .from("proposal_documents")
                            .delete()
                            .eq("id", doc.id)
                            .eq("company_id", profile.company_id);
                          if (result.error) {
                            toast.error(result.error.message);
                            return;
                          }
                          await supabase.storage
                            .from("proposal-documents")
                            .remove([doc.storage_path]);
                          await db.from("proposal_activity").insert({
                            company_id: profile.company_id,
                            proposal_id: proposal.id,
                            action: "document_removed",
                            details: doc.file_name,
                          });
                          await loadProposal(proposal.id);
                          onChanged?.();
                        }}
                      >
                        Quitar
                      </CrmDetailLineButton>
                    </div>
                  </div>
                ))}
              </section>
              <section className="space-y-3 pb-4">
                <h3 className="text-sm font-normal text-slate-950">Actividad</h3>
                {activity.length === 0 ? (
                  <p className="text-sm text-slate-500">Sin actividad registrada.</p>
                ) : null}
                {activity.map((event) => (
                  <div
                    key={event.id}
                    className="border-b border-slate-100 py-3 text-sm text-slate-700"
                  >
                    {event.action} {event.details || ""} ·{" "}
                    {new Date(event.created_at).toLocaleString("es-DO")}
                  </div>
                ))}
              </section>
            </div>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}
