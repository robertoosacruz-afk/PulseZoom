import { useEffect, useState } from "react";
import { BookmarkCheck, UserPlus } from "lucide-react";
import { api } from "@/lib/api";
import { ContactFormDialog } from "@/components/ContactFormDialog";

const known = new Map(); // phone -> saved contact or null, shared across bubbles

// Lets the attendant add a contact card the customer sent to the system's contact book.
export const SaveContactButton = ({ contact }) => {
  const [saved, setSaved] = useState(known.get(contact.phone));
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (known.has(contact.phone)) return;
    api.get("/contacts/by-phone", { params: { phone: contact.phone } })
      .then((r) => { known.set(contact.phone, r.data); setSaved(r.data); }).catch(() => {});
  }, [contact.phone]);

  if (saved)
    return (
      <span data-testid="contact-card-saved" title={`Salvo como ${saved.name}`}
        className="flex-1 whitespace-nowrap text-xs opacity-75 inline-flex items-center justify-center gap-1.5"><BookmarkCheck className="h-3.5 w-3.5" /> Salvo na agenda</span>
    );
  return (
    <>
      <button data-testid="contact-card-save-btn" type="button" onClick={() => setOpen(true)}
        className="flex-1 whitespace-nowrap text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:opacity-80 transition-opacity">
        <UserPlus className="h-3.5 w-3.5" /> Salvar contato
      </button>
      <ContactFormDialog open={open} onOpenChange={setOpen} defaults={{ name: contact.name, phone: contact.phone }}
        onSaved={(c) => { known.set(contact.phone, c); setSaved(c); }} />
    </>
  );
};
