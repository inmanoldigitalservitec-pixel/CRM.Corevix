type InvoiceNumberSource = {
  number?: string | null;
  invoice_data?: object | null;
};

export function getInvoiceFiscalNumber(invoice: InvoiceNumberSource) {
  const data = (invoice.invoice_data || {}) as Record<string, unknown>;
  return data.fiscalReceiptType === "B01" && typeof data.fiscalNcf === "string"
    ? data.fiscalNcf
    : null;
}

export function getInvoiceDisplayNumber(invoice: InvoiceNumberSource) {
  return getInvoiceFiscalNumber(invoice) || invoice.number || "Factura";
}
