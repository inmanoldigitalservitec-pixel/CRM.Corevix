import { supabase } from "@/integrations/supabase/client";

export type QuotedProduct = { product_id: string; quantity: number | null };

/** Products for project creation come from the accepted primary quote only. */
export async function acceptedOpportunityProducts(companyId: string, dealId: string): Promise<QuotedProduct[]> {
  const db = supabase as any;
  const { data: quote, error: quoteError } = await db.from("estimates")
    .select("id")
    .eq("company_id", companyId).eq("deal_id", dealId)
    .in("status", ["Accepted", "Converted"]).eq("is_primary", true)
    .limit(1).maybeSingle();
  if (quoteError) throw quoteError;
  if (!quote?.id) return [];
  const { data: items, error: itemsError } = await db.from("estimate_items")
    .select("product_id,quantity")
    .eq("company_id", companyId).eq("estimate_id", quote.id)
    .not("product_id", "is", null);
  if (itemsError) throw itemsError;
  return (items || []).filter((item: any) => item.product_id).map((item: any) => ({
    product_id: String(item.product_id), quantity: item.quantity == null ? null : Number(item.quantity),
  }));
}
