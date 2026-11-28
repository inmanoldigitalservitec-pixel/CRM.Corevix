import { supabase } from "@/integrations/supabase/client";

type BotSendResponse = {
  ok?: boolean;
  success?: boolean;
  messageId?: string;
  providerMessageId?: string;
  error?: string;
};

export async function sendWhatsappMessage(conversationId: string, content: string) {
  const trimmed = String(content ?? "").trim();
  if (!trimmed) throw new Error("El mensaje no puede estar vacío");

  const { data, error } = await supabase.functions.invoke<BotSendResponse>("whatsapp-send-manual", {
    body: { conversationId, content: trimmed },
  });
  if (error) {
    const response = (error as { context?: unknown }).context;
    if (response instanceof Response) {
      const details = await response.json().catch(() => null);
      if (typeof details?.error === "string") throw new Error(details.error);
    }
    throw new Error(error.message || "No se pudo enviar el mensaje por WhatsApp");
  }
  if (!data?.ok) throw new Error(data?.error || "No se pudo enviar el mensaje por WhatsApp");
  return data;
}
