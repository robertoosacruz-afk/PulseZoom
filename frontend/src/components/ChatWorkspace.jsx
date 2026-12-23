import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { initials } from "@/lib/initials";
import { useAuth } from "@/context/AuthContext";
import { api } from "@/lib/api";
import { useLiveEvents } from "@/lib/realtime";
import { VoiceRecorder } from "@/components/VoiceRecorder";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarImage, AvatarFallback } from "@/components/ui/avatar";
import { avatarSrc, waCallLink } from "@/lib/avatar";
import { AgentAvatar } from "@/components/AgentAvatar";
import { CompleteContactBanner } from "@/components/CompleteContactBanner";
import { ImageLightbox } from "@/components/ImageLightbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuSub, DropdownMenuSubTrigger, DropdownMenuSubContent } from "@/components/ui/dropdown-menu";
import { Send, Zap, MessageCircle, StickyNote, Phone, PhoneCall, MoreVertical, Tag, CheckCircle2, UserPlus, X, Paperclip, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { motion, AnimatePresence } from "framer-motion";
import { MessageBubble } from "@/components/MessageBubble";
import { ChatNameEdit } from "@/components/ChatNameEdit";
import { ContactFormDialog, typeTone } from "@/components/ContactFormDialog";
import { MediaGallery } from "@/components/MediaGallery";
const TYPE_CHIP = { cyan: "bg-cyan-500/10 text-cyan-300", fuchsia: "bg-fuchsia-500/10 text-fuchsia-300", amber: "bg-amber-500/10 text-amber-300" };
import { ArrowLeft, ClipboardList, Users } from "lucide-react";
import { PendingNoteDialog } from "@/components/PendingNoteDialog";
import { ChatSearch } from "@/components/ChatSearch";
import { PresenceBar } from "@/components/PresenceBar";
import { usePresence } from "@/lib/usePresence";
import { Search, FileText, Contact, Images } from "lucide-react";
import { ContactPickerDialog } from "@/components/ContactPickerDialog";
import { ForwardDialog } from "@/components/ForwardDialog";
import { prepareUpload } from "@/lib/chunkedUpload";
import { AppCatalogButton } from "@/components/apps/AppCatalogButton";
import { quoteLabel } from "@/components/MessageActions";
import { Reply } from "lucide-react";
import { BlockMenuItem, BlockedBanner, NewClientMenuItem } from "@/components/BlockContact";
import { DueDateControl } from "@/components/DueDate";
import { GestaoChatCard } from "@/components/gestao/GestaoChatCard";
import { StickerPicker } from "@/components/StickerPicker";
import { EmojiButton } from "@/components/EmojiButton";
import { QuickSlash, slashTerm, filterQuick } from "@/components/QuickSlash";
import { QuickFileBadge } from "@/components/QuickFile";
import { DaySeparator, dayKey } from "@/components/DaySeparator";
import { EditMessageDialog } from "@/components/EditMessageDialog";
import { ImageEditor, CROPPABLE } from "@/components/ImageEditor";

const DOC_ACCEPT = "application/pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.odt,.ods,.txt,.csv,.rtf,.zip,.rar,.7z,.xml,.json,.apk,.apks,.xapk,application/vnd.android.package-archive";

const MAX_FILE_BYTES = 2 * 1024 * 1024 * 1024;

const PAGE = 150;
const STATUS_LABELS = { open: "Aberto", in_progress: "Em Atendimento", pending: "Pendências", resolved: "Resolvido" };

export default function ChatWorkspace({ conversationId, onChange, onBack, onOpen }) {
  const [conv, setConv] = useState(null);
  const [messages, setMessages] = useState([]);
  const [hasOlder, setHasOlder] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [text, setText] = useState("");
  const [kind, setKind] = useState("message"); // "message" | "note"
  const [team, setTeam] = useState([]);
  const [quick, setQuick] = useState([]);
  const [tagInput, setTagInput] = useState("");
  const [slashIdx, setSlashIdx] = useState(0);
  const [slashOff, setSlashOff] = useState(false);
  const [quickFile, setQuickFile] = useState(null);
  const [pendingOpen, setPendingOpen] = useState(false);
  const [uploadPct, setUploadPct] = useState(null);
  const [contact, setContact] = useState(null);
  const [contactOpen, setContactOpen] = useState(false);
  const [photoOpen, setPhotoOpen] = useState(false);
  const scrollRef = useRef(null);
  const { user: me } = useAuth();
  const [voiceActive, setVoiceActive] = useState(false);
  const fileRef = useRef(null);
  const [replyTo, setReplyTo] = useState(null);
  const [forwardMsg, setForwardMsg] = useState(null);
  const [editMsg, setEditMsg] = useState(null);
  const [cropFile, setCropFile] = useState(null);
  const [galleryOpen, setGalleryOpen] = useState(false);
  useEffect(() => { setReplyTo(null); setQuickFile(null); }, [conversationId]);
  const docRef = useRef(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const { others, signal } = usePresence(conversationId);
  const [searchOpen, setSearchOpen] = useState(false);
  const [hit, setHit] = useState({ id: null, q: "" });
  useEffect(() => { setSearchOpen(false); setHit({ id: null, q: "" }); }, [conversationId]);
  useEffect(() => {
    if (hit.id) document.getElementById(`msg-${hit.id}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [hit.id]);

  const load = async () => {
    if (!conversationId) return;
    const [c, m] = await Promise.all([
      api.get(`/conversations/${conversationId}`),
      api.get(`/conversations/${conversationId}/messages`, { params: { limit: PAGE } }),
    ]);
    setConv(c.data);
    setMessages((prev) => {  // keep older pages already loaded above the newest one
      const first = m.data[0];
      const older = first && prev[0]?.conversation_id === conversationId ? prev.filter((x) => x.created_at < first.created_at) : [];
      if (!older.length) setHasOlder(m.data.length >= PAGE);
      return [...older, ...m.data];
    });
  };
  const loadOlder = async () => {
    const el = scrollRef.current;
    setLoadingOlder(true);
    try {
      const r = await api.get(`/conversations/${conversationId}/messages`, { params: { limit: PAGE, before: messages[0].created_at } });
      keepScroll.current = el ? el.scrollHeight - el.scrollTop : null;
      setHasOlder(r.data.length >= PAGE);
      setMessages((prev) => [...r.data, ...prev]);
    } catch { toast.error("Não foi possível carregar as mensagens anteriores"); }
    finally { setLoadingOlder(false); }
  };
  useEffect(() => {
    setContact(null);
    if (conv?.customer_phone || conv?.phone_key) api.get("/contacts/by-phone", { params: { phone: conv.customer_phone || conv.phone_key } }).then((r) => setContact(r.data)).catch(() => {});
  }, [conv?.id, conv?.customer_phone]);
  useEffect(() => { if (conversationId) api.post(`/conversations/${conversationId}/avatar`).catch(() => {}); }, [conversationId]);
  const liveTimer = useRef(null);
  useLiveEvents((ev) => {
    if (ev.kind === "presence" || (ev.kind !== "reconnected" && ev.conv_id !== conversationId)) return;
    clearTimeout(liveTimer.current);
    liveTimer.current = setTimeout(load, 100);
  });
  useEffect(() => {
    load();
    const i = setInterval(load, 30000);
    return () => clearInterval(i);
    /* eslint-disable-next-line */
  }, [conversationId]);
  useEffect(() => {
    api.get("/team").then((r) => setTeam(r.data));
    api.get("/quick-replies").then((r) => setQuick(r.data));
  }, []);
  const scrolledConv = useRef(null);
  const lastId = useRef(null);
  const keepScroll = useRef(null);
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el || !messages.length || messages[0].conversation_id !== conversationId) return;
    const last = messages[messages.length - 1].id;
    if (keepScroll.current !== null) { el.scrollTop = el.scrollHeight - keepScroll.current; keepScroll.current = null; }
    else if (scrolledConv.current !== conversationId) { el.scrollTop = el.scrollHeight; scrolledConv.current = conversationId; }
    else if (last !== lastId.current) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
    lastId.current = last;
  }, [messages, conversationId]);
  // media that finishes loading after the first paint must not leave the chat above the last message
  const onMediaLoad = () => {
    const el = scrollRef.current;
    if (el && el.scrollHeight - el.scrollTop - el.clientHeight < 400) el.scrollTop = el.scrollHeight;
  };

  if (!conversationId)
    return (
      <div className="flex-1 chat-bg hidden lg:grid place-items-center text-slate-500 text-sm">
        <div className="text-center">
          <MessageCircle className="h-10 w-10 mx-auto text-slate-700" />
          <p className="mt-3">Selecione uma conversa para começar</p>
        </div>
      </div>
    );
  if (!conv) return <div className="flex-1 chat-bg grid place-items-center text-slate-500 text-sm">Carregando…</div>;

  const send = async () => {
    const t = text.trim();
    const withFile = quickFile?.attachments.length > 0 && kind === "message";
    if (!t && !withFile) return;
    const r = withFile
      ? await api.post(`/conversations/${conversationId}/quick-file`, { quick_reply_id: quickFile.id, caption: t, reply_to_id: replyTo?.id, file_ids: quickFile.attachments.map((a) => a.file_id) })
      : await api.post(`/conversations/${conversationId}/messages`, { text: t, kind, reply_to_id: kind === "message" ? replyTo?.id : undefined });
    setText("");
    setQuickFile(null);
    setReplyTo(null);
    signal("viewing");
    if (r.data.delivery === "failed") toast.error("Mensagem salva, mas não foi entregue no WhatsApp");
    else toast.success(kind === "note" ? "Nota interna salva" : "Mensagem enviada");
    await load();
    onChange?.();
  };

  const setStatus = async (status, note) => {
    if (status === "pending" && !note) return setPendingOpen(true);
    await api.post(`/conversations/${conversationId}/status`, { status, note });
    setPendingOpen(false);
    toast.success(`Status alterado para ${STATUS_LABELS[status]}`);
    await load(); onChange?.();
  };
  const assign = async (userId) => {
    await api.post(`/conversations/${conversationId}/assign`, { user_id: userId });
    toast.success(userId ? "Conversa atribuída" : "Atribuição removida");
    await load(); onChange?.();
  };
  const addTag = async () => {
    const t = tagInput.trim(); if (!t) return;
    await api.post(`/conversations/${conversationId}/tags`, { tag: t });
    setTagInput(""); await load(); onChange?.();
  };
  const removeTag = async (t) => {
    await api.delete(`/conversations/${conversationId}/tags/${encodeURIComponent(t)}`);
    await load(); onChange?.();
  };

  const insertQuick = (q) => { setKind("message"); setText((prev) => (prev ? prev + "\n" : "") + q.content); if (q.attachments?.length) setQuickFile(q); };
  const term = slashOff ? null : slashTerm(text);
  const slashItems = term === null ? [] : filterQuick(quick, term);
  const pickSlash = (q) => {
    setText(text.replace(/\/\S*$/, "") + q.content); setSlashIdx(0);
    if (q.attachments?.length) { setKind("message"); setQuickFile(q); }
    setTimeout(() => document.querySelector('[data-testid="composer-input"]')?.focus(), 0);
  };
  const slashKey = (e) => {
    if (term === null) return false;
    if (e.key === "Escape") { setSlashOff(true); return true; }
    if (!slashItems.length) return false;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { setSlashIdx((i) => (i + (e.key === "ArrowDown" ? 1 : slashItems.length - 1)) % slashItems.length); return true; }
    if ((e.key === "Enter" && !e.shiftKey) || e.key === "Tab") { pickSlash(slashItems[Math.min(slashIdx, slashItems.length - 1)]); return true; }
    return false;
  };

  const sendVoice = async (blob, seconds) => {
    const form = new FormData();
    const ext = blob.type.includes("mp4") ? "m4a" : blob.type.includes("ogg") ? "ogg" : "webm";
    form.append("file", blob, `audio-${Date.now()}.${ext}`);
    form.append("voice", "true");
    form.append("seconds", String(seconds));
    if (replyTo) form.append("reply_to_id", replyTo.id);
    try {
      const r = await api.post(`/conversations/${conversationId}/attachments`, form);
      setReplyTo(null);
      if (r.data.delivery === "failed") toast.error("Áudio salvo, mas não foi entregue no WhatsApp");
      else toast.success("Áudio enviado");
      await load(); onChange?.();
    } catch (err) {
      toast.error(err.response?.data?.detail || "Falha ao enviar áudio");
      throw err;
    }
  };

  const openContactChat = async (c) => {
    try {
      const r = await api.post("/conversations/start", { name: c.name, phone: c.phone });
      onOpen?.(r.data.id);
    } catch (err) { toast.error(err.response?.data?.detail || "Não foi possível abrir a conversa"); }
  };

  const sendContactCard = async (c) => {
    try {
      const r = await api.post(`/conversations/${conversationId}/contact-card`, { name: c.name, phone: c.phone });
      if (r.data.delivery === "failed") toast.error("Contato salvo, mas não foi entregue no WhatsApp");
      else toast.success("Contato enviado");
      await load(); onChange?.();
    } catch (err) {
      toast.error(err.response?.data?.detail || "Falha ao enviar contato");
      throw err;
    }
  };

  const insertEmoji = (emoji) => {
    const el = document.querySelector('[data-testid="composer-input"]');
    const start = el?.selectionStart ?? text.length, end = el?.selectionEnd ?? text.length;
    setText(text.slice(0, start) + emoji + text.slice(end));
    setTimeout(() => { if (el) { el.focus(); el.setSelectionRange(start + emoji.length, start + emoji.length); } }, 0);
  };

  const react = async (m, emoji) => {
    try { await api.post(`/messages/${m.id}/react`, { emoji }); await load(); }
    catch (err) { toast.error(err.response?.data?.detail || "Não foi possível reagir"); }
  };

  const deleteMessage = async (m) => {
    if (!window.confirm("Apagar esta mensagem para todos? O cliente verá \"Mensagem apagada\".")) return;
    try {
      await api.delete(`/messages/${m.id}`);
      toast.success("Mensagem apagada");
      await load(); onChange?.();
    } catch (err) { toast.error(err.response?.data?.detail || "Não foi possível apagar"); }
  };

  const sendSticker = async (s) => {
    try {
      const r = await api.post(`/conversations/${conversationId}/sticker`, { sticker_id: s.id, reply_to_id: replyTo?.id });
      setReplyTo(null);
      if (r.data.delivery === "failed") toast.error("Figurinha salva, mas não foi entregue no WhatsApp");
      await load(); onChange?.();
    } catch (err) { toast.error(err.response?.data?.detail || "Falha ao enviar figurinha"); }
  };

  const uploadFile = async (e) => {
    const files = [...(e.target.files || [])];
    e.target.value = "";
    const photos = files.filter((f) => CROPPABLE.includes(f.type) && f.size < 25 * 1024 * 1024);
    const docs = files.filter((x) => !photos.includes(x));
    // The composer text / quoted reply go with the photos when there are any, otherwise with the first file only.
    for (const [i, f] of docs.entries()) await sendFile(f, i === 0 && !photos.length ? text.trim() : "", i === 0 && !photos.length ? replyTo : null);
    if (photos.length) setCropFile(photos.slice(0, 20));
  };

  const sendPhotos = async (list) => {
    setCropFile(null);
    for (const [i, p] of list.entries()) await sendFile(p.file, p.caption, i === 0 ? replyTo : null);
  };

  const sendFile = async (file, caption = text.trim(), reply = replyTo) => {
    if (file.size > MAX_FILE_BYTES) return toast.error("Arquivo maior que 2 GB, o limite do WhatsApp.");
    setUploadPct(0);
    try {
      const fields = await prepareUpload(file, setUploadPct);
      const form = new FormData();
      if (fields.file) form.append("file", fields.file);
      else form.append("upload_id", fields.upload_id);
      form.append("caption", caption);
      if (reply) form.append("reply_to_id", reply.id);
      const r = await api.post(`/conversations/${conversationId}/attachments`, form, {
        onUploadProgress: (p) => fields.file && p.total && setUploadPct(Math.round((p.loaded / p.total) * 100)),
      });
      setText("");
      setReplyTo(null);
      if (r.data.delivery === "failed") toast.error("Arquivo salvo, mas não foi entregue no WhatsApp");
      else toast.success("Arquivo enviado");
      await load(); onChange?.();
    } catch (err) {
      toast.error(err.response?.data?.detail || "Falha ao enviar arquivo");
    } finally { setUploadPct(null); }
  };

  return (
    <section className={`flex-1 flex-col min-w-0 chat-bg ${conversationId ? "flex" : "hidden lg:flex"}`}>
      <ContactFormDialog open={contactOpen} onOpenChange={setContactOpen} contact={contact} conversationId={conversationId}
        defaults={{ name: conv.customer_name, phone: conv.customer_phone }}
        onSaved={(c) => { setContact(c); load(); onChange?.(); }} />
      {/* Header */}
      <header className="min-h-16 shrink-0 border-b border-white/[0.06] px-2 sm:px-4 py-2 flex flex-wrap gap-2 items-center justify-between bg-[#0A0D14]/70 backdrop-blur">
        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          <Button data-testid="chat-back-btn" variant="ghost" size="icon" onClick={onBack} className="lg:hidden h-9 w-9 shrink-0 text-slate-300" title="Voltar para a lista">
            <ArrowLeft className="h-5 w-5" />
          </Button>
          <Avatar data-testid="chat-avatar" className={`h-10 w-10 ${conv.customer_avatar ? "cursor-zoom-in" : ""}`} onClick={() => conv.customer_avatar && setPhotoOpen(true)}>
            <AvatarImage src={avatarSrc(conv.customer_avatar)} className="object-cover" />
            <AvatarFallback className="bg-slate-800 text-slate-300 text-xs">{initials(conv.customer_name)}</AvatarFallback>
          </Avatar>
          <div className="min-w-0">
            <ChatNameEdit conv={conv} onSaved={() => { load(); onChange?.(); }} />
            <p className="text-xs text-slate-400 flex items-center gap-1.5 truncate">
              {conv.is_group ? <><Users className="h-3 w-3" /> Grupo do WhatsApp</> : <><Phone className="h-3 w-3" /> {conv.customer_phone}</>}
              {contact?.client_type && <span data-testid="chat-contact-type" className={`ml-1 px-1.5 rounded text-[10px] ${TYPE_CHIP[typeTone(contact.client_type)]}`}>{contact.client_type}{contact.points ? ` · ${contact.points} pt${contact.points > 1 ? "s" : ""}` : ""}</span>}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 flex-wrap justify-end">
          <Button data-testid="chat-search-btn" variant="ghost" size="icon" onClick={() => setSearchOpen((v) => !v)} title="Buscar na conversa"
            className={`hidden sm:inline-flex h-9 w-9 ${searchOpen ? "text-emerald-300 bg-emerald-500/10" : "text-slate-300"}`}>
            <Search className="h-4 w-4" />
          </Button>
          {!conv.is_group && conv.customer_phone && (
            <Button asChild data-testid="chat-call-btn" variant="ghost" size="icon" title="Ligar pelo WhatsApp" className="hidden sm:inline-flex h-9 w-9 text-slate-300 hover:text-emerald-300">
              <a href={waCallLink(conv.customer_phone)} target="_blank" rel="noopener noreferrer"><PhoneCall className="h-4 w-4" /></a>
            </Button>
          )}
          <MediaGallery conversationId={conversationId} open={galleryOpen} onOpenChange={setGalleryOpen} triggerClassName="hidden sm:inline-flex" />
          {!conv.is_group && <GestaoChatCard phone={conv.customer_phone || conv.phone_key} conversationId={conv.id} name={conv.customer_name} />}
          {!conv.is_group && <DueDateControl conversationId={conversationId} billing={conv.billing} onSaved={() => { load(); onChange?.(); }} />}
          <AppCatalogButton conversationId={conversationId} onSent={load} />
          <Select value={conv.status} onValueChange={setStatus}>
            <SelectTrigger data-testid="status-select" className="h-9 w-[132px] sm:w-[160px] bg-[#111622] border-white/[0.08] text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent className="bg-[#111622] border-white/[0.08] text-slate-100">
              <SelectItem value="open">Aberto</SelectItem>
              <SelectItem value="in_progress">Em Atendimento</SelectItem>
              <SelectItem value="pending" data-testid="status-option-pending">Pendência</SelectItem>
              <SelectItem value="resolved">Resolvido</SelectItem>
            </SelectContent>
          </Select>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button data-testid="assign-btn" variant="outline" className="hidden sm:inline-flex h-9 bg-transparent border-white/[0.08] text-xs">
                {conv.assigned_to ? <AgentAvatar userId={conv.assigned_to} name={conv.assigned_to_name} className="h-5 w-5 mr-1.5" testId="assign-btn-avatar" /> : <UserPlus className="h-3.5 w-3.5 mr-1.5" />}
                {conv.assigned_to_name ? `Atribuído: ${conv.assigned_to_name.split(" ")[0]}` : "Atribuir"}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent className="bg-[#111622] border-white/[0.08] text-slate-100">
              <DropdownMenuLabel>Atribuir atendente</DropdownMenuLabel>
              <DropdownMenuSeparator />
              {team.map((t) => (
                <DropdownMenuItem key={t.id} data-testid={`assign-to-${t.email}`} onClick={() => assign(t.id)} className="gap-2">
                  <AgentAvatar userId={t.id} name={t.name || t.email} picture={t.picture} />{t.name || t.email}
                </DropdownMenuItem>
              ))}
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => assign(null)}>Remover atribuição</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button data-testid="chat-more-btn" variant="ghost" size="icon" title="Mais" className="h-9 w-9 text-slate-300"><MoreVertical className="h-4 w-4" /></Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="bg-[#111622] border-white/[0.08] text-slate-100">
              <div className="sm:hidden">
                <DropdownMenuItem data-testid="more-search" onClick={() => setSearchOpen((v) => !v)}><Search className="h-4 w-4 mr-2" /> Buscar na conversa</DropdownMenuItem>
                <DropdownMenuItem data-testid="more-gallery" onClick={() => setGalleryOpen(true)}><Images className="h-4 w-4 mr-2" /> Fotos e arquivos</DropdownMenuItem>
                {!conv.is_group && conv.customer_phone && (
                  <DropdownMenuItem asChild data-testid="more-call">
                    <a href={waCallLink(conv.customer_phone)} target="_blank" rel="noopener noreferrer"><PhoneCall className="h-4 w-4 mr-2" /> Ligar pelo WhatsApp</a>
                  </DropdownMenuItem>
                )}
                <DropdownMenuSub>
                  <DropdownMenuSubTrigger data-testid="more-assign"><UserPlus className="h-4 w-4 mr-2" /> {conv.assigned_to_name ? `Atribuído: ${conv.assigned_to_name.split(" ")[0]}` : "Atribuir"}</DropdownMenuSubTrigger>
                  <DropdownMenuSubContent className="bg-[#111622] border-white/[0.08] text-slate-100">
                    {team.map((t) => <DropdownMenuItem key={t.id} data-testid={`more-assign-to-${t.email}`} onClick={() => assign(t.id)} className="gap-2"><AgentAvatar userId={t.id} name={t.name || t.email} picture={t.picture} />{t.name || t.email}</DropdownMenuItem>)}
                    <DropdownMenuSeparator />
                    <DropdownMenuItem onClick={() => assign(null)}>Remover atribuição</DropdownMenuItem>
                  </DropdownMenuSubContent>
                </DropdownMenuSub>
                <DropdownMenuSeparator />
              </div>
              <DropdownMenuItem data-testid="mark-pending-btn" onClick={() => setStatus("pending")}><ClipboardList className="h-4 w-4 mr-2" /> Marcar como pendência</DropdownMenuItem>
              <DropdownMenuItem onClick={() => setStatus("resolved")}><CheckCircle2 className="h-4 w-4 mr-2" /> Marcar como resolvido</DropdownMenuItem>
              <DropdownMenuItem onClick={() => setStatus("open")}>Reabrir atendimento</DropdownMenuItem>
              <DropdownMenuSeparator />
              <NewClientMenuItem conv={conv} onDone={() => { load(); onChange?.(); }} />
              <BlockMenuItem conv={conv} onDone={() => { load(); onChange?.(); }} />
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>
      <BlockedBanner conv={conv} />
      {contact?.needs_review && <CompleteContactBanner onComplete={() => setContactOpen(true)} />}
      {photoOpen && <ImageLightbox src={avatarSrc(conv.customer_avatar)} fileId={conv.customer_avatar?.split("/api/media/")[1]}
        filename={`Foto de ${conv.customer_name}.jpg`} onClose={() => setPhotoOpen(false)} />}
      <PresenceBar others={others} />
      {searchOpen && <ChatSearch messages={messages} onClose={() => { setSearchOpen(false); setHit({ id: null, q: "" }); }}
        onActive={(id, q) => setHit({ id, q })} />}

      {conv.status === "pending" && conv.pending_note && (
        <div data-testid="pending-banner" className="px-4 py-2 border-b border-orange-500/20 bg-orange-500/10 text-xs text-orange-200 flex items-start gap-2">
          <ClipboardList className="h-3.5 w-3.5 mt-0.5 shrink-0" />
          <p className="flex-1 min-w-0"><span className="font-semibold">Pendência{conv.pending_by_name ? ` (${conv.pending_by_name})` : ""}:</span> {conv.pending_note}</p>
          <button data-testid="pending-resolve-btn" onClick={() => setStatus("in_progress")} className="shrink-0 underline hover:text-white">Retomar atendimento</button>
        </div>
      )}
      <PendingNoteDialog open={pendingOpen} onClose={() => setPendingOpen(false)} onConfirm={(n) => setStatus("pending", n)} />

      {/* Tags row */}
      <div className="px-4 py-2 border-b border-white/[0.06] flex items-center gap-2 flex-wrap bg-[#0A0D14]/50">
        <Tag className="h-3.5 w-3.5 text-slate-500" />
        {(conv.tags || []).map((t) => (
          <Badge key={t} data-testid={`tag-${t}`} variant="outline" className="bg-emerald-500/10 text-emerald-300 border-emerald-500/30 gap-1">
            {t}
            <button onClick={() => removeTag(t)} className="hover:text-rose-400"><X className="h-3 w-3" /></button>
          </Badge>
        ))}
        <input data-testid="tag-input" value={tagInput} onChange={(e) => setTagInput(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && addTag()}
          placeholder="+ adicionar etiqueta"
          className="bg-transparent border-none outline-none text-xs text-slate-400 placeholder:text-slate-600 w-40" />
      </div>

      {/* Messages */}
      <div ref={scrollRef} onLoadCapture={onMediaLoad} data-testid="messages-scroll" className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-8 py-6 space-y-3">
        {hasOlder && (
          <div className="flex justify-center">
            <button type="button" data-testid="load-older-messages-btn" onClick={loadOlder} disabled={loadingOlder}
              className="text-xs px-3 py-1.5 rounded-full border border-white/[0.08] bg-[#111622] text-slate-300 hover:text-emerald-300 hover:border-emerald-500/40 transition-colors inline-flex items-center gap-1.5">
              {loadingOlder && <Loader2 className="h-3 w-3 animate-spin" />} Carregar mensagens anteriores
            </button>
          </div>
        )}
        <AnimatePresence initial={false}>
          {messages.map((m, i) => (
            <motion.div key={m.id} id={`msg-${m.id}`} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.15 }}
              data-testid={hit.id === m.id ? "chat-search-active" : undefined}>
              {(i === 0 || dayKey(messages[i - 1].created_at) !== dayKey(m.created_at)) && <DaySeparator at={m.created_at} />}
              <MessageBubble m={m} group={conv.is_group} hl={searchOpen ? hit.q : ""} active={hit.id === m.id} onOpenContact={onOpen ? openContactChat : undefined}
                onReply={(msg) => { setReplyTo(msg); setKind("message"); setTimeout(() => document.querySelector('[data-testid="composer-input"]')?.focus(), 50); }} onForward={setForwardMsg}
                onEdit={setEditMsg} onDelete={deleteMessage} onReact={conv.is_group ? undefined : react} />
            </motion.div>
          ))}
        </AnimatePresence>
      </div>

      {/* Composer */}
      <div className="border-t border-white/[0.06] p-3 bg-[#0A0D14]">
        <div className="flex items-center gap-1 mb-2">
          <button data-testid="composer-tab-message" onClick={() => setKind("message")}
            className={`shrink-0 text-xs px-2 sm:px-3 py-1.5 rounded-md flex items-center gap-1.5 ${kind === "message" ? "bg-emerald-500/15 text-emerald-300" : "text-slate-500 hover:text-slate-300"}`}>
            <MessageCircle className="h-3 w-3" /> Mensagem
          </button>
          <button data-testid="composer-tab-note" onClick={() => setKind("note")}
            className={`shrink-0 text-xs px-2 sm:px-3 py-1.5 rounded-md flex items-center gap-1.5 ${kind === "note" ? "bg-amber-500/15 text-amber-300" : "text-slate-500 hover:text-slate-300"}`}>
            <StickyNote className="h-3 w-3" /> Nota<span className="hidden sm:inline"> interna</span>
          </button>

          <div className="ml-auto flex items-center gap-0.5">
          <Button data-testid="attach-btn" type="button" variant="ghost" size="icon" disabled={uploadPct !== null || kind === "note"}
            onClick={() => fileRef.current?.click()} title="Enviar foto, vídeo, áudio ou documento"
            className="hidden sm:inline-flex h-8 w-8 shrink-0 text-slate-300 hover:text-emerald-300 hover:bg-emerald-500/10">
            {uploadPct !== null ? <Loader2 className="h-4 w-4 animate-spin" /> : <Paperclip className="h-4 w-4" />}
          </Button>
          {!voiceActive && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button data-testid="attach-menu-btn" type="button" variant="ghost" size="icon" disabled={uploadPct !== null || kind === "note"}
                className="sm:hidden h-8 w-8 shrink-0 text-slate-300 hover:text-emerald-300 hover:bg-emerald-500/10">
                {uploadPct !== null ? <Loader2 className="h-4 w-4 animate-spin" /> : <Paperclip className="h-4 w-4" />}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="bg-[#111622] border-white/[0.08] text-slate-100">
              <DropdownMenuItem data-testid="attach-menu-media" onClick={() => fileRef.current?.click()}><Paperclip className="h-4 w-4 mr-2" /> Foto, vídeo ou arquivo</DropdownMenuItem>
              <DropdownMenuItem data-testid="attach-menu-document" onClick={() => docRef.current?.click()}><FileText className="h-4 w-4 mr-2" /> Documento</DropdownMenuItem>
              <DropdownMenuItem data-testid="attach-menu-contact" onClick={() => setPickerOpen(true)}><Contact className="h-4 w-4 mr-2" /> Contato</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          )}
          {!voiceActive && (<>
          <Button data-testid="document-btn" type="button" variant="ghost" size="icon" disabled={uploadPct !== null || kind === "note"}
            onClick={() => docRef.current?.click()} title="Enviar documento (PDF, Word, Excel…)"
            className="hidden sm:inline-flex h-8 w-8 shrink-0 text-slate-300 hover:text-sky-300 hover:bg-sky-500/10">
            <FileText className="h-4 w-4" />
          </Button>
          <Button data-testid="contact-share-btn" type="button" variant="ghost" size="icon" disabled={kind === "note"}
            onClick={() => setPickerOpen(true)} title="Enviar contato da agenda"
            className="hidden sm:inline-flex h-8 w-8 shrink-0 text-slate-300 hover:text-violet-300 hover:bg-violet-500/10">
            <Contact className="h-4 w-4" />
          </Button>
          </>)}
          {!voiceActive && <EmojiButton onPick={insertEmoji} className="h-8 w-8" />}
          {!voiceActive && <StickerPicker disabled={kind === "note"} onPick={sendSticker} className="h-8 w-8" />}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button data-testid="quick-replies-btn" variant="ghost" size="sm" title="Respostas rápidas" className="h-8 px-2 text-xs text-slate-300 hover:text-emerald-300 hover:bg-emerald-500/10">
                  <Zap className="h-3.5 w-3.5 sm:mr-1" /><span className="hidden sm:inline">Respostas rápidas</span>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent className="bg-[#111622] border-white/[0.08] text-slate-100 w-72">
                <DropdownMenuLabel>Modelos</DropdownMenuLabel>
                <DropdownMenuSeparator />
                {quick.length === 0 && <div className="px-2 py-3 text-xs text-slate-500">Nenhum modelo criado.</div>}
                {quick.map((q) => (
                  <DropdownMenuItem key={q.id} data-testid={`quick-${q.shortcut}`} onClick={() => insertQuick(q)} className="flex-col items-start gap-0.5">
                    <span className="font-mono text-emerald-300 text-[11px]">/{q.shortcut}</span>
                    <span className="text-xs text-slate-300 line-clamp-1">{q.content}</span>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>

          </div>
        </div>

        {replyTo && kind === "message" && (
          <div data-testid="reply-bar" className="mb-2 flex items-center gap-2 rounded-md bg-[#111622] border-l-[3px] border-sky-400 px-3 py-1.5">
            <Reply className="h-4 w-4 text-sky-300 shrink-0" />
            <div className="min-w-0 flex-1">
              <p className="text-[11px] font-semibold text-sky-300 truncate">Respondendo a {quoteLabel(replyTo)}</p>
              <p data-testid="reply-bar-text" className="text-xs text-slate-400 truncate">{replyTo.text || (replyTo.attachment ? replyTo.attachment.filename : replyTo.contact?.name) || "Mensagem"}</p>
            </div>
            <button data-testid="reply-cancel" type="button" onClick={() => setReplyTo(null)} className="p-1 rounded text-slate-400 hover:text-rose-300"><X className="h-4 w-4" /></button>
          </div>
        )}
        {quickFile?.attachments.length > 0 && kind === "message" && (
          <div data-testid="quick-file-pending" className="mb-2 flex items-center gap-2 flex-wrap text-[11px] text-slate-400">
            Vai junto ({quickFile.attachments.length}):
            {quickFile.attachments.map((a, i) => (
              <QuickFileBadge key={a.file_id} a={a} testId={`quick-file-chip-${i}`}
                onRemove={() => setQuickFile({ ...quickFile, attachments: quickFile.attachments.filter((_, j) => j !== i) })} />
            ))}
          </div>
        )}
        {term !== null && <QuickSlash items={slashItems} active={Math.min(slashIdx, slashItems.length - 1)} onHover={setSlashIdx} onPick={pickSlash} />}
        <ForwardDialog message={forwardMsg} onOpenChange={(o) => !o && setForwardMsg(null)} currentId={conversationId} onDone={onChange} />
        <EditMessageDialog message={editMsg} onOpenChange={(o) => !o && setEditMsg(null)} onDone={() => { load(); onChange?.(); }} />
        {cropFile && <ImageEditor files={cropFile} initialCaption={text.trim()} onCancel={() => setCropFile(null)} onSend={sendPhotos} />}
        <div className="flex items-end gap-2">
          <input ref={fileRef} type="file" multiple className="hidden" data-testid="attachment-input" onChange={uploadFile} />
          <input ref={docRef} type="file" className="hidden" data-testid="document-input" accept={DOC_ACCEPT} onChange={uploadFile} />
          {uploadPct !== null && <span data-testid="upload-progress" className="self-center text-xs text-emerald-300 w-10">{uploadPct}%</span>}
          <ContactPickerDialog open={pickerOpen} onOpenChange={setPickerOpen} onPick={sendContactCard} />
          {!voiceActive && (<>
          <Textarea data-testid="composer-input" value={text} onChange={(e) => { setText(e.target.value); setSlashIdx(0); setSlashOff(false); if (kind === "message") signal(e.target.value.trim() ? "typing" : "viewing"); }}
            onKeyDown={(e) => { if (slashKey(e)) { e.preventDefault(); return; } if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); } }}
            rows={2}
            placeholder={kind === "note" ? "Nota interna — visível só para a equipe" : `Mensagem · assinada como ${me?.signature_name || ""}`}
            className={`flex-1 resize-none min-h-[44px] bg-[#111622] border-white/[0.08] text-sm ${kind === "note" ? "focus-visible:ring-amber-500/40" : ""}`} />
          </>)}
          {(voiceActive || !text.trim()) && <VoiceRecorder key={conversationId} disabled={uploadPct !== null || kind === "note"} onActiveChange={(a) => { setVoiceActive(a); signal(a ? "recording" : "viewing"); }} onSend={sendVoice} />}
          {!voiceActive && (
          <Button data-testid="send-btn" onClick={send}
            className={`h-11 px-3 sm:px-4 font-semibold shrink-0 ${kind === "note" ? "bg-amber-500 hover:bg-amber-400 text-amber-950" : "bg-emerald-500 hover:bg-emerald-400 text-emerald-950"}`}>
            <Send className="h-4 w-4 sm:mr-1.5" /><span className="hidden sm:inline">Enviar</span>
          </Button>
          )}
        </div>
      </div>
    </section>
  );
}
