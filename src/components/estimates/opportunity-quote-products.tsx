import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";

type Quote = { id: string; number: number | null; title: string; status: string; is_primary: boolean };
type Item = { id: string; estimate_id: string; item_name: string; quantity: number | null };
type Interest = { id: string; product_id: string | null; custom_name: string | null };

export function OpportunityQuoteProducts({ companyId, dealId, leadId }: {
  companyId: string | null | undefined;
  dealId: string | null | undefined;
  leadId?: string | null;
}) {
  const [quotes, setQuotes] = useState<Quote[]>([]);
  const [items, setItems] = useState<Item[]>([]);
  const [interests, setInterests] = useState<Array<{ id: string; name: string }>>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!companyId || !dealId) {
      setQuotes([]); setItems([]); setInterests([]); setLoading(false);
      return;
    }
    let active = true;
    setLoading(true);
    void (async () => {
      const db = supabase as any;
      const result = await db.from("estimates")
        .select("id,number,title,status,is_primary")
        .eq("company_id", companyId).eq("deal_id", dealId)
        .order("created_at", { ascending: false });
      if (!active) return;
      if (result.error) { setLoading(false); return; }
      const nextQuotes = (result.data || []) as Quote[];
      if (nextQuotes.length) {
        const itemResult = await db.from("estimate_items")
          .select("id,estimate_id,item_name,quantity")
          .eq("company_id", companyId)
          .in("estimate_id", nextQuotes.map((quote) => quote.id));
        if (!active) return;
        setQuotes(nextQuotes);
        setItems((itemResult.data || []) as Item[]);
        setInterests([]);
      } else {
        const interestResult = leadId
          ? await db.from("lead_products").select("id,product_id,custom_name")
              .eq("company_id", companyId).eq("lead_id", leadId)
              .order("created_at", { ascending: true })
          : { data: [], error: null };
        if (!active) return;
        const rows = (interestResult.data || []) as Interest[];
        const ids = rows.map((row) => row.product_id).filter(Boolean) as string[];
        const productResult = ids.length
          ? await db.from("products").select("id,name").eq("company_id", companyId).in("id", ids)
          : { data: [] };
        if (!active) return;
        const names = new Map<string, string>((productResult.data || []).map((row: any) => [row.id, row.name]));
        setQuotes([]);
        setItems([]);
        setInterests(rows.map((row) => ({ id: row.id, name: (row.product_id && names.get(row.product_id)) || row.custom_name || "Producto" })));
      }
      setLoading(false);
    })();
    return () => { active = false; };
  }, [companyId, dealId, leadId]);

  return <section className="space-y-2">
    <h3 className="text-xs font-normal uppercase tracking-wide text-slate-500">
      {quotes.length ? "Productos en cotizaciones" : "Productos de interés"}
    </h3>
    {loading ? <p className="text-sm text-slate-500">Cargando productos...</p> : quotes.length ? (
      <div className="divide-y divide-slate-100">
        {quotes.map((quote) => <div key={quote.id} className="py-3">
          <div className="text-sm text-slate-950">
            {quote.number ? `EST-${quote.number} · ` : ""}{quote.title}{quote.is_primary ? " · Principal" : ""}
          </div>
          <div className="mt-1 text-xs text-slate-500">{quote.status}</div>
          {items.filter((item) => item.estimate_id === quote.id).map((item) =>
            <div key={item.id} className="mt-1 flex justify-between gap-3 text-sm text-slate-700">
              <span>{item.item_name}</span><span>× {item.quantity || 1}</span>
            </div>)}
          {!items.some((item) => item.estimate_id === quote.id) &&
            <p className="mt-1 text-sm text-slate-500">Sin partidas.</p>}
        </div>)}
      </div>
    ) : interests.length ? (
      <div className="divide-y divide-slate-100 border-y border-slate-100">
        {interests.map((interest) => <div key={interest.id} className="py-2 text-sm text-slate-950">{interest.name}</div>)}
      </div>
    ) : <p className="text-sm text-slate-500">Esta oportunidad no tiene productos de interés.</p>}
  </section>;
}
