export type EstimateStatus = "Draft" | "Sent" | "Accepted" | "Declined" | "Expired" | "Converted";

export const ESTIMATE_STATUSES: EstimateStatus[] = [
  "Draft",
  "Sent",
  "Accepted",
  "Declined",
  "Expired",
  "Converted",
];

export const ESTIMATE_STATUS_LABELS: Record<EstimateStatus, string> = {
  Draft: "Borrador",
  Sent: "Enviada",
  Accepted: "Aceptada",
  Declined: "Rechazada",
  Expired: "Expirada",
  Converted: "Convertida",
};

export const ESTIMATE_STATUS_COLORS: Record<EstimateStatus, string> = {
  Draft: "bg-slate-100 text-slate-700 ring-slate-200",
  Sent: "bg-blue-50 text-blue-700 ring-blue-200",
  Accepted: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  Declined: "bg-rose-50 text-rose-700 ring-rose-200",
  Expired: "bg-amber-50 text-amber-800 ring-amber-200",
  Converted: "bg-violet-50 text-violet-700 ring-violet-200",
};

export function estimateStatusActions(
  status: string,
): Array<{ status: EstimateStatus; label: string }> {
  if (status === "Draft") return [{ status: "Sent", label: "Enviar cotización" }];
  if (status === "Sent")
    return [
      { status: "Accepted", label: "Marcar como aceptada" },
      { status: "Declined", label: "Marcar como rechazada" },
    ];
  return [];
}
