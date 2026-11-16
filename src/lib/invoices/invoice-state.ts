export type InvoiceDocumentStatus = "Draft" | "Sent" | "Cancelled";
export type InvoiceCollectionStatus = "Pending" | "Partially Paid" | "Paid" | "Overdue";

type InvoiceStateInput = {
  status: string;
  due_date?: string | null;
  total?: number | string | null;
};

type InvoiceBalanceInput = {
  outstandingBalance: number;
  completedAmount?: number;
  validCredits?: number;
};

export function getInvoiceState(
  invoice: InvoiceStateInput,
  balance: InvoiceBalanceInput | null | undefined,
  todayIso: string,
): {
  documentStatus: InvoiceDocumentStatus;
  collectionStatus: InvoiceCollectionStatus | null;
  hasPartialPayment: boolean;
  isOverdue: boolean;
} {
  const rawStatus = invoice.status
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_");
  const documentStatus: InvoiceDocumentStatus =
    rawStatus === "draft" || rawStatus === "not_sent"
      ? "Draft"
      : rawStatus === "cancelled" || rawStatus === "canceled" || rawStatus === "void"
        ? "Cancelled"
        : "Sent";

  if (documentStatus !== "Sent") {
    return {
      documentStatus,
      collectionStatus: null,
      hasPartialPayment: false,
      isOverdue: false,
    };
  }

  const hasPositiveTotal = invoice.total == null || Number(invoice.total) > 0;
  const paid = balance ? hasPositiveTotal && balance.outstandingBalance <= 0 : rawStatus === "paid";
  const hasPartialPayment = Boolean(
    balance && balance.outstandingBalance > 0 && (balance.completedAmount || 0) > 0,
  );
  const hasOutstandingBalance = balance
    ? balance.outstandingBalance > 0
    : invoice.total == null || Number(invoice.total) > 0;
  const isOverdue =
    !paid && hasOutstandingBalance && Boolean(invoice.due_date && invoice.due_date < todayIso);
  const collectionStatus: InvoiceCollectionStatus = paid
    ? "Paid"
    : isOverdue
      ? "Overdue"
      : hasPartialPayment
        ? "Partially Paid"
        : "Pending";

  return { documentStatus, collectionStatus, hasPartialPayment, isOverdue };
}
