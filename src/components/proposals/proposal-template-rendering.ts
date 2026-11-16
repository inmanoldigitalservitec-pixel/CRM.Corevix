import { formatCurrencyAmount } from "../../lib/currency.ts";
import { resolveProposalItemPricing } from "../../lib/proposals/explicit-zero-price.ts";

export type ProposalCompanyProfile = {
  company_name?: string | null;
  tax_id?: string | null;
  email?: string | null;
  phone?: string | null;
  address?: string | null;
  city?: string | null;
  country?: string | null;
  website?: string | null;
  logo_url?: string | null;
};

function escapeHtml(value: unknown) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function sanitizeTemplateHtml(html: string) {
  if (typeof window === "undefined" || typeof DOMParser === "undefined") {
    return html.replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, "");
  }

  const doc = new DOMParser().parseFromString(html, "text/html");
  doc.querySelectorAll("script, iframe, object, embed").forEach((node) => node.remove());
  doc.body.querySelectorAll("*").forEach((node) => {
    Array.from(node.attributes).forEach((attr) => {
      const name = attr.name.toLowerCase();
      const value = String(attr.value || "")
        .trim()
        .toLowerCase();
      if (name.startsWith("on") || value.startsWith("javascript:")) {
        node.removeAttribute(attr.name);
      }
    });
  });

  return doc.body.innerHTML;
}

function formatMoney(amount: unknown, currency: unknown) {
  return formatCurrencyAmount(Number(amount || 0), String(currency || "USD"));
}

export function getProposalDiscountAmount(proposal: any) {
  const data = proposalData(proposal);
  const type = String(proposal?.discount_type ?? data?.discountType ?? "none");
  const rawValue = Number(proposal?.discount_value ?? data?.discountValue ?? 0);
  const value = Number.isFinite(rawValue) ? Math.max(0, rawValue) : 0;
  const subtotal = Math.max(
    0,
    Number(proposal?.subtotal ?? proposal?.amount ?? 0) || 0,
  );

  let configuredDiscount = 0;
  if (type === "percent") configuredDiscount = subtotal * (Math.min(value, 100) / 100);
  else if (type === "fixed") configuredDiscount = value;

  if (configuredDiscount > 0) return configuredDiscount;

  // The public RPC historically returned totals without the discount fields.
  // Recover the displayed discount from the persisted totals in that case.
  const total = Number(proposal?.total ?? proposal?.amount);
  if (!Number.isFinite(total)) return 0;
  const tax = Number(proposal?.tax_total ?? 0) || 0;
  const adjustment = Number(
    proposal?.adjustment_value ?? data?.adjustmentValue ?? 0,
  ) || 0;
  return Math.max(0, subtotal + tax + adjustment - total);
}

function clean(value: unknown) {
  return String(value || "").trim();
}

function isTemplateMarkup(value: unknown) {
  const text = clean(value);
  return /\{(?:proposal|client|company)_[^}]+\}/i.test(text);
}

function getClientValue(proposal: any, key: string) {
  const client = proposal?.client && typeof proposal.client === "object" ? proposal.client : {};
  return client?.[key] ?? "";
}

export function buildProposalRecipientAddress(proposal: any) {
  const data = proposalData(proposal);
  const parts: string[] = [];
  const appendUnique = (value: unknown) => {
    const next = clean(value);
    if (!next) return;
    const current = parts.join(", ").toLocaleLowerCase("es");
    if (!current.includes(next.toLocaleLowerCase("es"))) parts.push(next);
  };

  appendUnique(proposal?.recipient_address || data?.recipientAddress || getClientValue(proposal, "address"));
  appendUnique(proposal?.recipient_city || data?.recipientCity || getClientValue(proposal, "city"));
  appendUnique(proposal?.recipient_state || data?.recipientState || getClientValue(proposal, "state"));
  appendUnique(
    proposal?.recipient_country || data?.recipientCountry || getClientValue(proposal, "country"),
  );
  appendUnique(
    proposal?.recipient_zip_code ||
      data?.recipientZipCode ||
      getClientValue(proposal, "postal_code") ||
      getClientValue(proposal, "zip_code"),
  );

  return parts.join(", ");
}

function proposalData(proposal: any) {
  return proposal?.proposal_data && typeof proposal.proposal_data === "object"
    ? proposal.proposal_data
    : {};
}

function getCompanyValue(
  proposal: any,
  company: ProposalCompanyProfile | null | undefined,
  key: keyof ProposalCompanyProfile,
  issuerSnapshotKey: string,
  legacySnapshotKey: string,
) {
  const data = proposalData(proposal);
  return (
    clean(data?.[issuerSnapshotKey]) ||
    clean(data?.[legacySnapshotKey]) ||
    clean(company?.[key])
  );
}

function buildCompanyAddress(
  proposal: any,
  company: ProposalCompanyProfile | null | undefined,
) {
  const address = getCompanyValue(
    proposal,
    company,
    "address",
    "issuerAddress",
    "companyAddress",
  );
  const city = getCompanyValue(
    proposal,
    company,
    "city",
    "issuerCity",
    "companyCity",
  );
  const country = getCompanyValue(
    proposal,
    company,
    "country",
    "issuerCountry",
    "companyCountry",
  );
  const parts: string[] = [];

  const appendUnique = (value: string) => {
    if (!value) return;
    const current = parts.join(", ").toLocaleLowerCase("es");
    if (!current.includes(value.toLocaleLowerCase("es"))) parts.push(value);
  };

  appendUnique(address);
  appendUnique(city);
  appendUnique(country);
  return parts.join(", ");
}

function renderItemsTable(
  items: any[],
  currency: string,
  serializedItems: any[] = [],
) {
  if (!Array.isArray(items) || !items.length) {
    return `<p style="color:#64748b;">No hay ítems agregados todavía.</p>`;
  }

  const rows = items
    .map((item, index) => {
      const pricing = resolveProposalItemPricing(item, serializedItems[index]);
      const name = escapeHtml(item?.item_name || item?.name || item?.description || "Servicio");
      const description = escapeHtml(item?.description || "");
      const quantity = escapeHtml(item?.quantity || 1);
      const rate = escapeHtml(
        pricing.hasPrice ? formatMoney(Number(pricing.rate), currency) : "Por definir",
      );
      const tax = Number(item?.tax_rate || 0);
      const amount = escapeHtml(
        pricing.hasPrice ? formatMoney(item?.amount || 0, currency) : "—",
      );

      return `
        <tr>
          <td style="padding:12px 10px;border-bottom:1px solid #e2e8f0;color:#64748b;">${index + 1}</td>
          <td style="padding:12px 10px;border-bottom:1px solid #e2e8f0;">
            <div style="font-weight:700;color:#0f172a;">${name}</div>
            ${pricing.label ? `<div style="margin-top:4px;color:${pricing.isFree ? "#047857" : "#b45309"};font-size:11px;font-weight:600;">${pricing.label}</div>` : ""}
            ${description ? `<div style="margin-top:4px;color:#64748b;font-size:12px;line-height:1.45;">${description}</div>` : ""}
          </td>
          <td style="padding:12px 10px;border-bottom:1px solid #e2e8f0;text-align:right;">${quantity}</td>
          <td style="padding:12px 10px;border-bottom:1px solid #e2e8f0;text-align:right;">${rate}</td>
          <td style="padding:12px 10px;border-bottom:1px solid #e2e8f0;text-align:right;">${tax ? `${tax}%` : "0%"}</td>
          <td style="padding:12px 10px;border-bottom:1px solid #e2e8f0;text-align:right;font-weight:700;">${amount}</td>
        </tr>
      `;
    })
    .join("");

  return `
    <table style="width:100%;border-collapse:collapse;margin:18px 0;font-size:13px;">
      <thead>
        <tr style="background:#f8fafc;color:#475569;">
          <th style="padding:10px;text-align:left;width:42px;">#</th>
          <th style="padding:10px;text-align:left;">Ítem</th>
          <th style="padding:10px;text-align:right;">Cant.</th>
          <th style="padding:10px;text-align:right;">Tarifa</th>
          <th style="padding:10px;text-align:right;">Imp.</th>
          <th style="padding:10px;text-align:right;">Importe</th>
        </tr>
      </thead>
      <tbody>${rows}</tbody>
    </table>
  `;
}

function buildMergeFields(
  proposal: any,
  items: any[],
  company?: ProposalCompanyProfile | null,
) {
  const data = proposalData(proposal);
  const currency = String(proposal?.currency || "USD");
  const clientName =
    proposal?.recipient_name ||
    getClientValue(proposal, "company_name") ||
    getClientValue(proposal, "contact_person") ||
    data?.companyName ||
    data?.clientName ||
    "Cliente";
  const customContent = clean(data?.customContent);
  const summaryContent = isTemplateMarkup(customContent)
    ? clean(data?.introductionText) ||
      clean(data?.objectiveText) ||
      clean(proposal?.notes) ||
      clean(proposal?.description)
    : customContent ||
      clean(data?.introductionText) ||
      clean(data?.objectiveText) ||
      clean(proposal?.notes) ||
      clean(proposal?.description);
  const companyName = getCompanyValue(
    proposal,
    company,
    "company_name",
    "issuerName",
    "companyName",
  );
  const companyTaxId = getCompanyValue(
    proposal,
    company,
    "tax_id",
    "issuerTaxId",
    "companyTaxId",
  );
  const companyEmail = getCompanyValue(
    proposal,
    company,
    "email",
    "issuerEmail",
    "companyEmail",
  );
  const companyPhone = getCompanyValue(
    proposal,
    company,
    "phone",
    "issuerPhone",
    "companyPhone",
  );
  const companyWebsite = getCompanyValue(
    proposal,
    company,
    "website",
    "issuerWebsite",
    "companyWebsite",
  );
  const companyLogo = getCompanyValue(
    proposal,
    company,
    "logo_url",
    "issuerLogoUrl",
    "companyLogoUrl",
  );
  const discountAmount = getProposalDiscountAmount(proposal);

  return {
    proposal_number: proposal?.number || "PROP",
    proposal_title: proposal?.title || "Propuesta comercial",
    proposal_status: proposal?.status || "Borrador",
    proposal_date: proposal?.proposal_date || proposal?.created_at || "",
    valid_until: proposal?.valid_until || "",
    proposal_description: proposal?.description || data?.serviceDescription || "",
    proposal_content: summaryContent,
    proposal_items: renderItemsTable(items, currency, data?.proposalItems || []),
    proposal_subtotal: formatMoney(proposal?.subtotal ?? proposal?.amount ?? 0, currency),
    proposal_tax_total: formatMoney(proposal?.tax_total ?? 0, currency),
    proposal_discount: formatMoney(discountAmount, currency),
    proposal_total: formatMoney(proposal?.total ?? proposal?.amount ?? 0, currency),
    client_name: clientName,
    client_email: proposal?.recipient_email || getClientValue(proposal, "email"),
    client_phone: proposal?.recipient_phone || getClientValue(proposal, "phone"),
    client_address: buildProposalRecipientAddress(proposal),
    company_name: companyName,
    company_tax_id: companyTaxId,
    company_email: companyEmail,
    company_phone: companyPhone,
    company_address: buildCompanyAddress(proposal, company),
    company_city: getCompanyValue(
      proposal,
      company,
      "city",
      "issuerCity",
      "companyCity",
    ),
    company_country: getCompanyValue(
      proposal,
      company,
      "country",
      "issuerCountry",
      "companyCountry",
    ),
    company_website: companyWebsite,
    company_logo: companyLogo,
  } as Record<string, string>;
}

export function renderProposalTemplateHtml(
  proposal: any,
  items: any[],
  company?: ProposalCompanyProfile | null,
) {
  const fields = buildMergeFields(proposal, items, company);
  let html = String(proposal?.content || "");
  const hasDiscountPlaceholder = /\{proposal_discount\}/i.test(html);

  Object.entries(fields).forEach(([key, value]) => {
    const replacement = key === "proposal_items" ? value : escapeHtml(value);
    html = html.replace(new RegExp(`\\{${key}\\}`, "g"), replacement);
  });

  // Older proposal templates have totals rows but predate the discount field.
  const discountAmount = getProposalDiscountAmount(proposal);
  if (discountAmount > 0 && !hasDiscountPlaceholder) {
    const formattedDiscount = formatMoney(discountAmount, proposal?.currency);
    if (typeof DOMParser !== "undefined") {
      const doc = new DOMParser().parseFromString(html, "text/html");
      const hasDiscountRow = Array.from(doc.body.querySelectorAll("tr, div, p, li")).some(
        (element) => /^descuento\b/i.test(element.textContent?.trim() || ""),
      );

      if (!hasDiscountRow) {
        const subtotalLabel = Array.from(doc.body.querySelectorAll("*"))
          .filter((element) => /^sub\s*total\s*:?$/i.test(element.textContent?.trim() || ""))
          .sort((left, right) => left.querySelectorAll("*").length - right.querySelectorAll("*").length)[0];
        let subtotalRow = subtotalLabel?.parentElement || null;
        while (
          subtotalRow &&
          subtotalRow !== doc.body &&
          (!/^sub\s*total\b/i.test(subtotalRow.textContent?.trim() || "") ||
            !/\d/.test(subtotalRow.textContent || ""))
        ) {
          subtotalRow = subtotalRow.parentElement;
        }

        if (subtotalRow?.parentElement) {
          const discountRow = subtotalRow.cloneNode(true) as HTMLElement;
          const leafElements = Array.from(discountRow.querySelectorAll("*"))
            .filter((element) => !element.children.length);
          const label = leafElements.find((element) =>
            /^sub\s*total\s*:?$/i.test(element.textContent?.trim() || ""),
          );
          const amount = leafElements.find((element) => /\d/.test(element.textContent || ""));

          if (label) label.textContent = "Descuento";
          else {
            discountRow.childNodes.forEach((node) => {
              if (node.nodeType === Node.TEXT_NODE && /sub\s*total/i.test(node.textContent || "")) {
                node.textContent = (node.textContent || "").replace(/sub\s*total\s*:?/i, "Descuento");
              }
            });
          }
          if (amount) amount.textContent = `-${formattedDiscount}`;
          subtotalRow.after(discountRow);
          html = doc.body.innerHTML;
        }
      }
    } else {
      const discountRow = `<div>Descuento: <strong>-${escapeHtml(formattedDiscount)}</strong></div>`;
      html = html.replace(
        /(<div[^>]*>\s*Subtotal:\s*<strong>[^<]*<\/strong>\s*<\/div>)/i,
        `$1\n${discountRow}`,
      );
    }
  }

  // Remove the known accidental QA marker without mutating the persisted proposal.
  html = html.replace(
    /esta propuesta buesadjncsdjknjksdnckjsd ckjsdnckjdsncjsdncsdncjsdncksdncksjn/gi,
    "",
  );

  return sanitizeTemplateHtml(html);
}
