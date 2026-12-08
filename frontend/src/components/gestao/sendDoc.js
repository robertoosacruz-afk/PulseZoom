import { toast } from "sonner";
import { api } from "@/lib/api";

// Sends a Gestão PDF (receipt/quote) or reminder through the customer's WhatsApp chat.
export async function sendDoc(url, what) {
  const id = toast.loading(`Enviando ${what.toLowerCase()} pelo WhatsApp…`);
  try {
    const r = await api.post(url);
    if (r.data.delivery === "failed") toast.error(`${what} salvo na conversa, mas o WhatsApp não está conectado`, { id });
    else toast.success(`${what} enviado pelo WhatsApp`, { id });
  } catch (e) {
    toast.error(typeof e.response?.data?.detail === "string" ? e.response.data.detail : `Não foi possível enviar`, { id });
  }
}
