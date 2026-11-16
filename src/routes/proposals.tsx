import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/crm/page-header";
import { ProposalDocumentDialog } from "@/components/proposals/proposal-document-dialog";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/use-auth";

export const Route = createFileRoute("/proposals")({
  validateSearch: (search: Record<string, unknown>) => ({
    new: typeof search.new === "string" ? search.new : undefined,
    proposalId: typeof search.proposalId === "string" ? search.proposalId : undefined,
    clientId: typeof search.clientId === "string" ? search.clientId : undefined,
    dealId: typeof search.dealId === "string" ? search.dealId : undefined,
  }),
  component: ProposalsPage,
  head: () => ({ meta: [{ title: "Propuestas — Corevix CRM" }] }),
});

type Proposal = {
  id: string;
  title: string;
  status: string;
  proposal_date: string | null;
  created_at: string;
  client_id: string | null;
  deal_id: string | null;
  executive_summary?: string | null;
};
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

function ProposalsPage() {
  const search = Route.useSearch();
  const { profile } = useAuth();
  const [proposals, setProposals] = useState<Proposal[]>([]);
  const [clients, setClients] = useState<Record<string, string>>({});
  const [open, setOpen] = useState(Boolean(search.new || search.proposalId));
  const [selectedId, setSelectedId] = useState<string | null>(search.proposalId || null);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    if (!profile?.company_id) return;
    let active = true;
    void Promise.all([
      supabase
        .from("proposals")
        .select("id,title,status,proposal_date,created_at,client_id,deal_id")
        .eq("company_id", profile.company_id)
        .order("created_at", { ascending: false }),
      supabase.from("clients").select("id,company_name").eq("company_id", profile.company_id),
    ]).then(([p, c]) => {
      if (!active) return;
      setProposals((p.data || []) as Proposal[]);
      setClients(Object.fromEntries((c.data || []).map((row) => [row.id, row.company_name])));
    });
    return () => {
      active = false;
    };
  }, [profile?.company_id, revision]);
  return (
    <div className="min-h-dvh space-y-5 bg-white p-4 sm:p-6">
      <PageHeader
        title="Propuestas"
        subtitle="Presenta soluciones, alcance y documentos vinculados a clientes y oportunidades."
      />
      <Button
        onClick={() => {
          setSelectedId(null);
          setOpen(true);
        }}
      >
        <Plus className="mr-2 h-4 w-4" /> Nueva propuesta
      </Button>
      <div className="divide-y rounded-md border">
        {proposals.map((proposal) => (
          <button
            key={proposal.id}
            type="button"
            className="flex w-full items-center justify-between gap-4 px-4 py-4 text-left hover:bg-slate-50"
            onClick={() => {
              setSelectedId(proposal.id);
              setOpen(true);
            }}
          >
            <span>
              <strong className="block font-medium">{proposal.title}</strong>
              <span className="text-sm text-slate-500">
                {clients[proposal.client_id || ""] || "Sin cliente"} ·{" "}
                {proposal.proposal_date ||
                  new Date(proposal.created_at).toLocaleDateString("es-DO")}
              </span>
            </span>
            <span className="shrink-0 rounded-full bg-slate-100 px-2 py-1 text-xs">
              {labels[proposal.status] || proposal.status}
            </span>
          </button>
        ))}
        {!proposals.length ? (
          <p className="px-4 py-10 text-center text-sm text-slate-500">
            Todavía no hay propuestas.
          </p>
        ) : null}
      </div>
      <ProposalDocumentDialog
        open={open}
        onOpenChange={setOpen}
        proposalId={selectedId}
        initialClientId={search.clientId}
        initialDealId={search.dealId}
        onChanged={() => setRevision((n) => n + 1)}
      />
    </div>
  );
}
