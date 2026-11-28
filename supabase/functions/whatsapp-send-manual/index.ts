/// <reference lib="deno.ns" />

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.105.1";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function requiredEnv(name: string) {
  const value = Deno.env.get(name);
  if (!value) throw new Error(`Missing env var: ${name}`);
  return value;
}

const isUuid = (value: unknown): value is string =>
  typeof value === "string" &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const jwt = req.headers.get("Authorization")?.match(/^Bearer (.+)$/i)?.[1];
    if (!jwt) return json({ error: "Inicia sesión para responder" }, 401);
    const body = await req.json().catch(() => null);
    const conversationId = body?.conversationId;
    const content = typeof body?.content === "string" ? body.content.trim() : "";
    if (!isUuid(conversationId) || !content || content.length > 4000) {
      return json({ error: "Conversación o mensaje inválido" }, 400);
    }

    const url = requiredEnv("SUPABASE_URL");
    const publishableKey = Deno.env.get("SUPABASE_PUBLISHABLE_KEY") || requiredEnv("SUPABASE_ANON_KEY");
    const caller = createClient(url, publishableKey, {
      global: { headers: { Authorization: `Bearer ${jwt}` } },
      auth: { persistSession: false },
    });
    const { data: auth, error: authError } = await caller.auth.getUser(jwt);
    if (authError || !auth.user) return json({ error: "Sesión inválida" }, 401);

    const [{ data: companyId, error: companyError }, { data: member, error: memberError }] =
      await Promise.all([
        caller.rpc("get_current_company_id"),
        caller.rpc("is_company_member"),
      ]);
    if (companyError || memberError || !companyId || !member) {
      return json({ error: "No tienes acceso a esta empresa" }, 403);
    }

    const service = createClient(url, requiredEnv("SUPABASE_SERVICE_ROLE_KEY"), {
      auth: { persistSession: false },
    });
    const { data: conversation, error: conversationError } = await service
      .from("whatsapp_conversations")
      .select("id, company_id, contact_id")
      .eq("id", conversationId)
      .eq("company_id", companyId)
      .maybeSingle();
    if (conversationError) throw conversationError;
    if (!conversation?.contact_id) return json({ error: "Conversación no encontrada" }, 404);

    const [{ data: contact, error: contactError }, { data: inbound, error: inboundError },
      { data: settings, error: settingsError }, { data: secrets, error: secretsError }] =
      await Promise.all([
        service.from("whatsapp_contacts").select("phone").eq("id", conversation.contact_id)
          .eq("company_id", companyId).maybeSingle(),
        service.from("whatsapp_conversation_messages").select("created_at")
          .eq("company_id", companyId).eq("conversation_id", conversationId)
          .eq("direction", "inbound").order("created_at", { ascending: false })
          .limit(1).maybeSingle(),
        service.from("company_whatsapp_settings")
          .select("phone_number_id, meta_graph_version")
          .eq("company_id", companyId).maybeSingle(),
        service.from("company_whatsapp_secrets").select("access_token")
          .eq("company_id", companyId).maybeSingle(),
      ]);
    if (contactError || inboundError || settingsError || secretsError) {
      throw contactError || inboundError || settingsError || secretsError;
    }
    const phone = String(contact?.phone || "").replace(/\D/g, "");
    if (!/^\d{7,15}$/.test(phone)) return json({ error: "El contacto no tiene un teléfono válido" }, 400);
    if (!inbound?.created_at ||
        Date.now() - new Date(inbound.created_at).getTime() >= 24 * 60 * 60 * 1000) {
      return json({ error: "La ventana de atención está cerrada. Usa una plantilla aprobada." }, 409);
    }
    const phoneNumberId = String(settings?.phone_number_id || "");
    const accessToken = String(secrets?.access_token || "");
    if (!/^\d+$/.test(phoneNumberId) || !accessToken) {
      return json({ error: "Configura el Phone Number ID y el token de WhatsApp en el CRM" }, 409);
    }
    const graphVersion = /^v\d+\.\d+$/.test(String(settings?.meta_graph_version || ""))
      ? String(settings.meta_graph_version) : "v27.0";
    const metaResponse = await fetch(`https://graph.facebook.com/${graphVersion}/${phoneNumberId}/messages`, {
      method: "POST",
      headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ messaging_product: "whatsapp", recipient_type: "individual",
        to: phone, type: "text", text: { preview_url: false, body: content } }),
      signal: AbortSignal.timeout(15_000),
    });
    const meta = await metaResponse.json().catch(() => null);
    if (!metaResponse.ok) {
      const detail = typeof meta?.error?.message === "string" ? meta.error.message : "Meta rechazó el mensaje";
      return json({ error: detail, code: meta?.error?.code ?? null }, 502);
    }
    const providerMessageId = meta?.messages?.[0]?.id;
    if (typeof providerMessageId !== "string" || !providerMessageId) {
      return json({ error: "Meta aceptó la solicitud sin devolver un ID de mensaje" }, 502);
    }

    const { data: messageId, error: saveError } = await service.rpc("record_whatsapp_manual_reply", {
      p_company_id: companyId,
      p_conversation_id: conversationId,
      p_staff_user_id: auth.user.id,
      p_content: content,
      p_provider_message_id: providerMessageId,
    });
    if (saveError) {
      console.error("whatsapp_manual_save_failed", { providerMessageId, error: saveError.message });
      return json({ error: "Meta envió el mensaje, pero el CRM no pudo guardarlo. Verifica el chat antes de reenviarlo.",
        providerMessageId }, 500);
    }
    return json({ ok: true, success: true, messageId, providerMessageId });
  } catch (error) {
    console.error("whatsapp_manual_send_failed", error instanceof Error ? error.message : "unknown");
    return json({ error: "No se pudo enviar el mensaje. Intenta de nuevo." }, 500);
  }
});
