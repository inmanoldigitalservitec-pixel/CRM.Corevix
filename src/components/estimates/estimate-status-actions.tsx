import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  ESTIMATE_STATUS_COLORS,
  ESTIMATE_STATUS_LABELS,
  estimateStatusActions,
  type EstimateStatus,
} from "@/lib/estimates/status";

export function EstimateStatusActions({
  status,
  onTransition,
  disabled = false,
}: {
  status: string;
  onTransition: (status: EstimateStatus) => void | Promise<void>;
  disabled?: boolean;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2" onClick={(event) => event.stopPropagation()}>
      {estimateStatusActions(status).length ? (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              className={`rounded-full px-2 py-1 text-xs ring-1 ring-inset transition-opacity ${ESTIMATE_STATUS_COLORS[status as EstimateStatus] || "bg-slate-100 text-slate-700 ring-slate-200"} ${disabled ? "cursor-not-allowed opacity-60" : "cursor-pointer hover:opacity-80"}`}
              aria-label={`Estado: ${ESTIMATE_STATUS_LABELS[status as EstimateStatus] || status}. Abrir acciones`}
              disabled={disabled}
            >
              {ESTIMATE_STATUS_LABELS[status as EstimateStatus] || status}
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {estimateStatusActions(status).map((action) => (
              <DropdownMenuItem
                key={action.status}
                onSelect={() => void onTransition(action.status)}
              >
                <span
                  className={`h-2 w-2 rounded-full ${action.status === "Sent" ? "bg-blue-500" : action.status === "Accepted" ? "bg-emerald-500" : "bg-rose-500"}`}
                />
                {action.label}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : (
        <span
          className={`rounded-full px-2 py-1 text-xs ring-1 ring-inset ${ESTIMATE_STATUS_COLORS[status as EstimateStatus] || "bg-slate-100 text-slate-700 ring-slate-200"}`}
        >
          {ESTIMATE_STATUS_LABELS[status as EstimateStatus] || status}
        </span>
      )}
    </div>
  );
}
