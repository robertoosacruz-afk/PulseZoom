# ZapFlow — Multi-Atendimento WhatsApp

## Problema original
"Quero criar um sistema de multi atendimento para minha empresa. Conectar um único número do whatsapp para minha equipe trabalhar."

## Escolhas do usuário
- WhatsApp via integração não oficial por QR Code (bridge configurado manualmente depois) — MOCKED no app
- Login: e-mail/senha + Google (Emergent Auth)
- Todos os atendentes iguais (sem admin)
- Features: inbox compartilhado com atribuição, tags/status, notas internas, respostas rápidas, métricas, sugestões de IA

## Arquitetura
- FastAPI (/api) + MongoDB + React (CRA, shadcn, tema escuro esmeralda)
- Auth: Emergent hosted auth -> /api/auth/session -> cookie httpOnly session_token
- IA: emergentintegrations, OpenAI gpt-5.4, EMERGENT_LLM_KEY
- Collections: users, sessions, conversations, messages, quick_replies, wa_connection

## Implementado (jun/2026)
- Login, callback, rotas protegidas
- Tela de conexão QR (MOCK: gera QR visual, "Simular leitura")
- Inbox 2 colunas: filtros (todos/meus/não atribuídos, status), busca, chat, notas internas, atribuição, status, tags, respostas rápidas, sugestões IA com tom, simular mensagem recebida, atualização a cada 5s
- CRUD respostas rápidas; Dashboard de métricas; Página de equipe
- Dados demo: 5 conversas + 4 respostas rápidas

## Implementado — iteração 2
- WhatsApp REAL via QR (neonize/whatsmeow dentro do FastAPI, sessão em /app/backend/data, reconecta sozinho se pareado)
- Recebe/envia texto, fotos, vídeos, áudios e documentos (Object Storage, limite 2 GB = limite do WhatsApp). Sem ffmpeg: vídeo/áudio enviados viram documento se o envio nativo falhar
- Distribuição automática (menos conversas abertas OU rodízio) entre atendentes "Disponíveis" (toggle na barra lateral)
- Horário de atendimento editável com resposta automática (1x a cada 12h por conversa)
- Bloqueio de ligações: recusa e envia aviso (1x a cada 10 min por contato)
- Página Configurações

## Implementado — iteração 3
- Cadastro de clientes (página Clientes + botão Cadastro/Cadastrar no chat): nome, telefone, Dispositivo, Aplicativo, MAC, Key, Tipo (P2P ou IPTV, um só), Possui ponto celular (Sim/Não)
- Importar agenda: arquivo .vcf/.csv (até 10 mil números) ou puxar do WhatsApp conectado; não sobrescreve cadastros existentes
- Telefones casados por chave normalizada (com/sem +55, 0, 9º dígito); nome do cadastro vira o nome da conversa

## Segurança (auditoria) — iteração 4/5
- Removido token fixo de teste; sessões expiram (7 dias; QA 24h com token aleatório via /app/scripts/seed_test_session.py)
- Mídia: só jpg/png/gif/webp/pdf/vídeo/áudio abrem no navegador; o resto baixa como arquivo, com nosniff + CSP sandbox
- Busca com regex escapado; CORS sem curinga; cookie SameSite=Lax; tom da IA validado e histórico isolado no prompt

## Conexão persistente — iteração 6
- Sessão do WhatsApp copiada (snapshot sqlite) para o Emergent Object Storage a cada 2 min + ao conectar + ao desligar; restaurada sozinha se o disco for apagado
- Vigia (watchdog) reconecta o número pareado automaticamente; preview e produção têm cópias separadas (install_id por banco)
- Desconectar apaga o pareamento e sobrescreve a cópia na nuvem

## Aprovação de cadastros — iteração 7
- Novos cadastros entram como "pendente" (tela "Cadastro em análise", 403 em toda a API); admin (ADMIN_EMAIL=robertoosacruz@gmail.com, aplicado no 1º login) aprova/recusa/bloqueia/promove na página Equipe
- Usuários antigos (sem status) continuam liberados; pendentes/bloqueados não recebem nem podem receber conversas; bloquear derruba a sessão
- Sempre resta pelo menos 1 admin liberado

## Cadastro de atendentes — iteração 8/9
- Admin cadastra Nome completo, E-mail e Perfil (Administrador/Atendente) em Equipe → "Cadastrar atendente"; conta já liberada ("Aguardando 1º acesso")
- Senha: criada/trocada pelo próprio atendente na tela de login do Emergent (o admin não define senha de terceiros); no 1º login a conta herda nome, perfil e aprovação
- Editar nome/perfil; excluir cadastro que ainda não fez o 1º acesso

## Correções — iterações 10-12
- Inbox no celular/tablet (<1024px): lista e conversa em tela única com botão voltar (antes a conversa abria com largura zero)
- Aba "Pendências": conversas não resolvidas cuja última mensagem é do cliente
- Equipe mostra administradores primeiro
- Produção tem 2 réplicas: WhatsApp com dono único via lease no Mongo (wa_lease), comandos (wa_commands) e envios (wa_outbox) por fila; status do WhatsApp só do banco (heartbeat) — número pareado nunca volta ao QR
- Envio para conversa real sem WhatsApp pareado falha na hora; filas limpas por TTL (7 dias)

## Backlog
- P1: Tempo real via WebSocket; painel de detalhes do cliente; instalar ffmpeg para áudio/vídeo nativos
- P2: Pesquisa de satisfação, transferência com aviso, relatórios exportáveis
- Observação: em produção o disco pode ser recriado a cada publicação → pode ser preciso escanear o QR de novo

## 2026-06 — Session updates
- Pendências moved from top tab to a conversation status (next to "Em Atendimento"); marking requires a note (stored on conv + internal note); "Retomar atendimento" clears it.
- Servidores page (/servidores, nav below Configurações): CRUD with Nome, Link do Painel, DNS 1, DNS 2, Link do APK, Ntdown, Downloader + copy buttons; all approved users can edit.
- Auth migrated to Emergent-managed auth (Clerk), email + password only. First sign-in links to existing user by verified e-mail (keeps _id). New users pending until admin approves. ADMIN_EMAIL=robertoosacruz@gmail.com.
- Production broke (blank page) because a publish happened mid-migration; fixed in preview — needs republish.
- SendGrid: user declined (do not add).

## Backlog
- P1: Auto-reject WhatsApp calls with warning message (verify CallOfferEv in wa_bridge.py)
- P2: Richer metrics (response time per attendant, volume by tag, pendências count card)
- Rebrand to Pulse Zoom: logo (/frontend/public/pulse-zoom-logo.jpg) on login, sidebar and pending screen; Clerk app_name "Pulse Zoom"; Clerk UI localized pt-BR (src/components/auth/localization.js fills gaps); English UI labels translated.
- Password 8–10 chars: Clerk min 8 (cannot go lower); max 10 enforced via maxLength on password inputs (src/lib/usePasswordLimit.js) + hint under form.
- Clerk instance enforces password min 15 (not configurable via provisioning); 10-char cap removed, hints say "mínimo 15". User still undecided on custom login (min 8).
- Equipe: admins can delete any user except self (last-admin guard 409); open conversations become unassigned; deleted user re-signing in becomes pending.
- Servidores: added Login and Senha fields (after Link do Painel), shown in plain text with copy buttons.
- Métricas: "Pendências" card + "Pendências em aberto por atendente" panel (incl. Sem responsável); each row links to /?status=pending&assigned=<id>&name=<n>; ConversationList reads these URL params and shows a "Mostrando: X · Limpar filtro" banner for a specific attendant. API: /metrics/overview returns pending_by_agent; /conversations?assigned=<user_id> filters by assignee.
- WA handover fix (prod RCA: two replicas briefly held sockets for the same device -> WhatsApp "device_removed" -> session wiped). Now: lease renewed in its own 5s loop (TTL 60s); owner drops its socket if it couldn't renew for 40s; socket fencing via wa_connection.socket_pod/socket_seen_at — a new owner only connects when socket_pod is cleared (graceful stop) or stale >90s; bridge.shutdown() cancels lease renewal before releasing. Prod is tier_0 (2 replicas, 50m CPU) — tier upgrade reduces flapping.
- Real-time inbox: backend realtime.py — notify(conv_id) inserts into db.events (TTL 10 min); each replica's fanout_loop tails events every 0.4s and pushes to its SSE clients at GET /api/events (Bearer auth, ping every 15s). Frontend lib/realtime.js (fetch stream + auto-reconnect) used by ConversationList and ChatWorkspace; polling fallback 30s. Bell toggle in inbox header plays a sound on new customer messages (localStorage pz-sound). Measured ~0.8s end-to-end in preview. NOTE for tests: pages never reach "networkidle" (open stream) — use wait_until="load".
- WhatsApp contact import is now a background job: POST /contacts/import-whatsapp creates db.import_jobs doc + wa_commands "import_contacts"; the owner replica runs it (waits up to 30s for the socket), stores result/error; GET /contacts/import-whatsapp/latest (stale >5min → failed). Contacts page shows WhatsAppImportStatus banner + toast on completion.
- Signature: WA texts/captions sent as "*<signature_name> | PulseZoom:*\n<text>" (server.signed; COMPANY_SIGNATURE const); users.signature_name editable via PUT /me/signature (sidebar SignatureDialog / avatar) and admin PUT /admin/users/{id}; default first name. Stored message text has no prefix.
- Chat opens at last message (useLayoutEffect + scrolledConv/prevLen refs; onLoadCapture for media).
- "Todos status" excludes resolved (unless searching); unread badge hidden on resolved.
- SSE /api/events responses end after 8s (client reconnects with ?since=, server sends 'hello' ts) so reloads/deploy shutdown never hang on open streams.
- Prod data issue (not code): two "Roberto Cruz" accounts — robertoosacruz@gmail.com (Clerk-linked _id 114998659863721628825) and legacy roberto1706@gmail.com (_id 116999883863488150073) holding his in-progress conversations; "Meus" empty for that reason. Awaiting user decision: merge accounts / delete legacy / keep.
- Clerk re-provisioned sign_in ["email"] (Google button had reappeared in preview).
- Conversation backups (backend/backups.py): gzip JSON-lines (header + {c,d} rows for conversations/messages/files) stored in Object Storage zapflow/backups/; db.backups records (kind auto|manual, status, counts, size). Admin API /api/admin/backups (list, POST create, /{id}/download, /{id}/restore, /restore-upload ≤500MB). Restore only inserts missing docs ($setOnInsert). Daily cron .emergent/crons.yml "daily-chat-backup" 03:00 America/Sao_Paulo → POST /api/cron/daily-backup (Bearer WEBHOOK_CRON_SECRET, idempotent via db.cron_runs). Keeps last 30 auto. UI: Configurações → "Backup das conversas" (admin only).
- Where attendants edit WhatsApp name: sidebar bottom ("WhatsApp: nome" or avatar).
- Voice notes: VoiceRecorder (opus-recorder → Ogg/Opus, worker /public/encoderWorker.min.js) record→preview→send; POST attachments with voice=true&seconds; outbox voice job → bridge.send_voice builds PTT AudioMessage manually (no ffprobe on server). Keyed by conversation (switching drops recording). Toasts moved to top-center.
- Links úteis (/links, nav below Servidores): shared team list; backend links.py CRUD (/api/links, approved users); url normalized to https if no scheme; server-side check of X-Frame-Options / CSP frame-ancestors (+ http/mixed-content, private hosts) stores `embeddable`. Page: list + in-app iframe viewer (sandboxed) with reload/"Abrir em nova guia"; blocked sites show fallback with "Tentar abrir aqui mesmo assim".
- WhatsApp groups: bridge ingests group messages (group name cached 10 min, sender = Pushname/+number); conversations is_group=true, shown only in "Grupos" tab (assigned=groups); no auto-reply, no auto-distribution, no auto-assign on reply; excluded from metrics. Messages show sender name. Past group messages (before this change) were never stored.
- Voice fix (silent audio): replaced opus-recorder with native MediaRecorder (ogg/webm/mp4); backend voice.py (PyAV av==18.1.0, bundled ffmpeg) converts to Ogg/Opus mono 48k, computes duration, rejects silent (peak<0.003) or unreadable with 422. Test asset /app/memory/tone.webm.

## 2026-06 — Histórico compartilhado
- Todos os atendentes veem e respondem qualquer conversa (individual e grupos), inclusive finalizadas.
- Filtro "Todos status" agora inclui conversas finalizadas; lista até 1000 conversas.
- Histórico de mensagens retorna as 3000 mais recentes (antes cortava nas 500 mais antigas).

## 2026-06 — Busca no histórico + aviso de colega
- Lupa no topo do chat: busca sem acento/maiúsculas, destaca termos, setas pulam entre resultados ("1 de N").
- Presença: barra mostra colegas com a conversa aberta, digitando ou gravando áudio (POST/GET /api/conversations/{id}/presence, coleção `presence` com TTL).

## 2026-06 — Documento e contato no chat
- Botão "Documento" (só PDF/Office/etc.) e botão "Contato" (agenda do sistema ou agenda do celular via Contact Picker, Chrome Android). No celular ficam no menu do clipe.
- POST /api/conversations/{id}/contact-card {name, phone} → cartão vCard via neonize send_contact (outbox `contact`). Cartões recebidos viram bolha de contato.
- Login produção: e-mails convidados sem conta Clerk precisam usar "Cadastre-se" primeiro; Google não está habilitado na instância live.

## 2026-06 — Login Google + e-mail/senha
- Clerk re-provisionado com sign_in ["email","google"] (preview ativo; produção após publicar).

## 2026-06 — Áudio do notebook + "Conversar" no contato
- voice.py: normaliza volume (até 30x), usa o canal mais forte quando o mic estéreo se cancela, loga pico/ganho.
- Gravador: medidor de nível, aviso de microfone sem som, seletor de microfone (lembrado), sem supressão de ruído/eco.
- /api/media de áudio suporta Range (duração visível); attachment.seconds exibido.
- Cartão de contato tem botão "Conversar" (POST /api/conversations/start); vCard e conversas novas resolvem o número real via is_on_whatsapp (9º dígito BR), mesclando com conversa existente.
- Cartão de contato recebido: botão "Salvar contato" abre formulário pré-preenchido; mostra "Salvo na agenda" se o número já existe.

## 2026-06 — Histórico completo para todos
- Mensagens enviadas direto do celular/WhatsApp (IsFromMe) agora entram na conversa como "WhatsApp (celular)".
- Conversa é encontrada pelo JID, JID alternativo (@lid ↔ número) ou telefone, evitando conversas duplicadas que dividiam o histórico.
- Falha ao baixar mídia não descarta mais a mensagem do cliente.
- Criação de conversa atômica (upsert) + índice único em customer_jid; no startup, conversas duplicadas pelo mesmo JID são unidas automaticamente (mensagens, etiquetas, não lidas).
- Fix: resolve_number preserva o servidor (@lid vs @s.whatsapp.net); startup repara conversas abertas pela agenda com JID mal formado; botão "Reenviar" em mensagens não entregues (POST /api/messages/{id}/retry).

## 2026-06 — Revisão de código aplicada
- `outbox.py` novo (filas enqueue_*), removendo import circular contacts ↔ wa_bridge.
- `ingest_customer_message(Inbound)` com dataclass + helpers; `_on_message` dividido; `_link_account`, `get_media`, `ai_suggest`, `metrics`, `parse_vcf/parse_csv/import_entries` divididos em funções menores.
- `random` → `secrets.SystemRandom()`; token de teste falso explícito. `is None` mantido (correto).

## 2026-06 — Vencimento do cliente + ticks
- `billing.py`: vencimento salvo no contato (ou na conversa sem telefone). Campos: due_date (original, só muda manualmente), next_due (avança 1 mês no "Pago", mantendo o dia), rescheduled_to (reagendar, sem data passada). Status: verde em dia, vermelho atrasado, amarelo reagendado. Badge no topo do chat e na lista.
- Ticks: outbox salva o ID do WhatsApp; ReceiptEv atualiza sent → delivered → read (nunca regride). 1 tick enviado, 2 cinza recebido, 2 azuis lido.
- Filtros de vencimento na lista (Atrasados, Reagendados, Vencem hoje, Próx. 3 dias) com contagem; GET /api/conversations?due=… e /api/conversations/due-counts.

## 2026-06 — Instalável pelo Chrome (PWA)
- manifest.json (standalone, ícones + maskable), sw.js mínimo (rede sempre; página offline simples), botão "Instalar app" no menu lateral (beforeinstallprompt).
- APK/Play Store: via "Add Mobile App" no painel de Deploy (app Expo nativo, plano pago + conta Google Play + Firebase para push).

## 2026-06 — APK, responder citando e encaminhar
- Upload aceita qualquer arquivo (APK incluído; botão Documento lista .apk/.apks/.xapk).
- Responder: menu na bolha → barra de resposta; mensagem salva `reply_to`; no WhatsApp vai com ContextInfo (stanzaID/participant/quotedMessage). Respostas citadas recebidas do cliente também aparecem com a citação.
- Encaminhar: POST /api/messages/{id}/forward {conversation_ids, phones} → cópia marcada `forwarded` (isForwarded no WhatsApp), sem assinatura; números novos abrem conversa.
- Fix "sessão expirada" em arquivos grandes: arquivos >1 MB vão em partes de 1 MB (POST /api/uploads → PUT /api/uploads/{id}/chunks/{i} sem token, upload_id é a credencial, validade 6h → POST attachments com upload_id, reivindicação atômica). Axios refaz 1x com token novo em qualquer 401.

## 2026-06 — Treinamentos (aulas)
- Menu "Treinamentos" (/treinamentos): lista de aulas + página da aula com 3 blocos empilhados: player de vídeo (YouTube/Vimeo/Drive/Loom/.mp4), texto rico (editor simples, HTML limpo no servidor com nh3, links abrem em nova aba) e PDF (arquivo enviado — em partes se >1 MB — ou link; visualizar/abrir/baixar).
- Qualquer atendente cria/edita/exclui. API: /api/lessons CRUD, POST /api/lessons/pdf (só PDF real, conferido nos registros do servidor).

## Banners e Figurinhas — iteração 28 (jun/2026)
- Página "Banners" (abaixo de Treinamentos, /banners): qualquer atendente adiciona/apaga; botões Baixar e Enviar (escolhe conversas ou digita números; vai como imagem assinada)
- Figurinhas no chat (botão carinha no composer): biblioteca única da equipe; adiciona imagens PNG/JPG/WEBP/GIF ou ZIP; convertidas para WebP 512x512 (GIF vira figurinha animada); envio real como sticker do WhatsApp; figurinhas recebidas aparecem sem balão
- Arquivos órfãos: PDF trocado/excluído de aula, banner e figurinha apagados são ocultados (só se nenhuma mensagem/aula/banner ainda usa)
- Backend: stickers.py, banners.py, storage.drop_file; endpoints /api/stickers, /api/conversations/{id}/sticker, /api/banners, /api/banners/{id}/send
## Backlog
- Pastas/pacotes de figurinhas; legenda opcional ao enviar banner; busca de banners

## Pastas, legenda e envio em massa — iteração 29 (jun/2026)
- Figurinhas: tudo entra em "Geral"; modo "Organizar" seleciona várias e move para pasta (nova ou existente) e permite apagar; aba "Mais usadas" (top 16 por uso da equipe) abre primeiro
- Banner: legenda opcional ao enviar (vai junto com a imagem, assinada)
- Envio em massa do banner: clientes atrasados + vencendo nos próximos 7 dias (inclui reagendados); um por vez com 5–10 s aleatórios entre envios (fila do WhatsApp com horário agendado); sem duplicar cliente; bloqueia 2º envio em massa do mesmo banner enquanto o 1º roda; exige WhatsApp conectado
- Endpoints: POST /api/stickers/move, GET /api/banners/audience, POST /api/banners/{id}/broadcast

## Editar / apagar mensagem enviada — iteração 30 (jun/2026)
- Menu da mensagem (qualquer atendente): "Editar" (só texto, até 15 min — limite do WhatsApp) e "Apagar para todos" (até 48 h); cliente vê "Editada"/"Mensagem apagada" no WhatsApp
- Equipe vê só o aviso ("Editada" / "Mensagem apagada"), sem texto antigo; citações e prévia da lista de conversas acompanham
- Se a mensagem ainda estava na fila, editar troca o texto do envio e apagar cancela; durante o envio em andamento retorna "Aguarde"
- Endpoints: PUT/DELETE /api/messages/{id}; fila wa_outbox com action edit/revoke (edit_delivery/revoke_delivery)

## Iteração 31 (jun/2026)
- Visualizador de foto dentro do app (botão voltar do celular/PWA fecha), com baixar
- Recorte ao anexar foto: livre, 1:1, 4:3, 16:9 e girar; sem mexer, envia a original
- Editar legenda de foto/vídeo/documento/banner já enviados (até 15 min)
- Cliente editou/apagou no WhatsApp: chat mostra "Editada" / "Apagada pelo cliente · só a equipe vê" (texto mantido para a equipe)
- Envio em massa: painel de progresso (enviados, falhas, restantes) com Pausar/Continuar/Cancelar (db.broadcasts; jobs com broadcast_id)
- Legenda personalizada: {primeiro_nome}, {nome}, {vencimento} com prévia
- Player de áudio com barra para avançar/retroceder, ±10 s e velocidade 1x/1,5x/2x

## Iteração 32 (jun/2026) — Visualizar documentos
- PDF abre dentro do app (leitor próprio react-pdf 7.7/pdfjs 3.11, worker em public/pdf.worker.min.js): páginas roláveis, "Página x de n", zoom, baixar; botão voltar do celular fecha
- Outros arquivos (APK, Word, Excel, ZIP): tocar abre tela com nome, tamanho, tipo e "Baixar arquivo"; seta no balão baixa direto
- Material PDF das aulas (Treinamentos) também abre no leitor do app
- Base comum: MediaOverlay + useBackClose (foto, PDF, arquivo)

## Iteração 33 (jun/2026)
- Galeria do cliente no chat (ícone de imagens): abas Fotos e vídeos / PDFs / Arquivos; abre foto, PDF, vídeo ou detalhes do arquivo e volta para a galeria
- Cadastro: tipo "IPTV + P2P" e campo "Quantos pontos" (0–999) para todos os tipos; aparece na lista de clientes e no chip do chat
- Contadores nas abas de status (Aberto, Em Atendimento, Pendências) — GET /api/conversations/status-counts
- Clientes: botão "Chamar" abre/cria o chat e leva ao Inbox
- Bug corrigido: renomear no chat contato salvo com o número como nome — se o telefone já existe, confirma e atualiza esse cadastro; chat sem telefone passa a ficar vinculado (customer_phone/phone_key)

## Correção produção (jun/2026) — "Não entregue" com WhatsApp conectado
- Causa (RCA deployer): conexão do WhatsApp caiu (websocket EOF) e o cliente ficou "morto" ("client is nil"), mas o sistema continuava como conectado e marcava cada envio como falha
- Correção wa_bridge.py: trata DisconnectedEv/StreamReplacedEv; o watchdog checa client.is_connected e, se não voltar em 45 s (ou envio der "client is nil"), recria o cliente a partir do backup da sessão; mensagens ficam na fila e saem após reconectar (só falham após 10 min); status mostra "conectando" durante a queda

## Iteração 34 (jun/2026)
- Chat: separador de dia (Hoje/Ontem/DD/MM/AAAA) + data ao lado do horário em cada mensagem (DD/MM HH:mm)
- "Vencimento" sempre em amarelo (rótulo do filtro e botão no chat); opções do filtro só coloridas quando selecionadas
- Celular: topo do chat enxuto — Buscar, Fotos e arquivos, Cadastro e Atribuir ficam no menu "Mais" (⋮)
- Relatório do envio em massa: Leu / Recebeu / Enviado / Falhou / Na fila / Pausado / Cancelado por cliente (GET /api/broadcasts/{id}/report)
- Faixa amarela "WhatsApp reconectando…" no topo do app (status "reconnecting" quando a conexão não está realmente ativa)

## Iteração 35 (jun/2026) — Editor de foto estilo WhatsApp
- Ao anexar foto abre editor em tela cheia: baixar, recortar/girar (livre, 1:1, 4:3, 16:9), emojis, texto (Aa, 9 cores, arrastar, aumentar/diminuir, editar, remover), desenho à mão (9 cores, desfazer)
- Sem edição envia o arquivo original; botão voltar do celular fecha o editor
- Arquivos: components/ImageEditor.jsx + components/editor/{render.js, CropStep, DrawLayer, OverlayItem, Panels}

## Iteração 36 (jun/2026)
- Editor de foto: legenda por foto, várias fotos de uma vez (miniaturas, remover, contador no enviar), edição separada por foto
- Banners: editar ao criar, botão "Editar" no banner salvo (PUT /api/banners/{id}/image) e "Editar imagem só para este envio" no envio em massa (POST /api/banners/images + image_file_id)
- Ligação recebida: sempre cria/atualiza a conversa e salva o número em Clientes (source "call"); recusa e resposta automática só se o bloqueio estiver ligado
- Número fora da agenda: conversa mostra "+55 DD NNNNN-NNNN · Nome do perfil" (também renomeia conversas antigas na próxima mensagem); LID resolvido para número quando possível; avatar usa iniciais do perfil ou "#"
- Upload de arquivos: até 3 tentativas quando o armazenamento devolve erro 5xx

## Iteração 37 (jun/2026) — Emojis no chat
- Botão de emoji no campo de mensagem: todos os emojis (emoji-mart, categorias, busca em português, usados recentemente, tons de pele), insere onde está o cursor
- Reações: menu da mensagem com 👍 ❤️ 😂 😮 😢 🙏 (tocar de novo remove); chega no WhatsApp do cliente (fila action "react"); reações do cliente aparecem na mensagem (POST /api/messages/{id}/react; reactionMessage recebido)
- Celular: microfone some enquanto digita, sobrando espaço para o texto

- 2026-11-28: Reações — botão "+" abre o seletor completo de emojis (qualquer emoji); reação fora dos 6 rápidos aparece destacada na linha do menu; limite do emoji no backend aumentado para 32 caracteres.
- 2026-11-28: Chat — removidos seletor de tom (Profissional) e botão Sugerir (IA); anexos, emoji, figurinhas ficam na linha de Respostas rápidas (ícone no celular); campo de texto ocupa a largura toda.
- 2026-11-28: Chat — digitar "/" abre as respostas rápidas acima do campo (filtra por atalho/texto, ↑↓, Enter/Tab insere, Esc fecha). Componente QuickSlash.jsx.
- 2026-12-03: Instalador self-hosted (venda): `installer/` (docker-compose: mongo + backend + Caddy/HTTPS + agendador de backup 3h; instalar.sh, atualizar.sh, gerar-pacote.sh → dist/pulsezoom-instalador.zip + TUTORIAL-INSTALACAO.md/.html). Modo AUTH_MODE=local: login próprio e-mail+senha (local_auth.py, bcrypt+JWT HS256, bloqueio 5 tentativas/15min, admin criado do ADMIN_EMAIL/ADMIN_PASSWORD, admin define senha de atendentes, troca da própria senha); STORAGE_DIR=arquivos em disco (storage.py); sem dados demo. Marca editável (branding.py + BrandCard em Configurações: nome+logo, usado no login, menu, título e assinatura WhatsApp). Versão hospedada (Clerk) inalterada.
- 2026-12-03: Atualização automática dos clientes self-hosted: o app hospedado (pulsezoom.online) publica o pacote em backend/release/ (zip + version.json + token.sha256) via GET /api/releases/latest e /api/releases/download (Bearer token = installer/update-token.txt, NÃO trocar ou os clientes param de atualizar). Servidor do cliente: systemd timer 4h (America/Sao_Paulo, ±30min) roda auto-atualizar.sh (confere versão, baixa, valida sha256, troca arquivos mantendo .env/volumes, backup do banco, docker compose up --build).

## REGRA PARA TODO AGENTE (obrigatório)
Atualize o tutorial em /app/frontend/src/lib/tutorialContent.js a cada recurso novo ou alterado: edite ou crie a seção, coloque a data em `updated` e mude também TUTORIAL_UPDATED.
Depois de QUALQUER alteração no sistema, rode `bash /app/installer/gerar-pacote.sh` antes de finalizar, para que backend/release tenha a versão nova. Ao publicar (Deploy), os clientes recebem às 4h.
- 2026-12-03: Versão no painel (system.py: VERSION + atualizacao.conf no backend do pacote; Configurações > Versão do sistema; aviso "Sistema atualizado" para admins, 1x por versão), Notas da versão e Lista de instalações (página /versoes "Versões e clientes", só no app hospedado para admin; clientes fazem check-in a cada 6h em POST /api/releases/heartbeat), Nome/ícone no celular (manifest dinâmico /api/branding/manifest.json + ícones gerados da logo /api/branding/icon/{id}/{192|512|180}.png).
- 2026-12-03: Foto do cliente (wa_bridge.refresh_avatar: foto de perfil do WhatsApp salva no storage, 1x/dia, ao receber mensagem/ligação e ao abrir o chat; clique amplia), botão Ligar pelo WhatsApp (wa.me no topo do chat e no menu Mais), aviso Completar cadastro (contatos source=call sem reviewed: faixa amarela no chat + selo/filtro em Clientes; salvar marca reviewed). Self-hosted: cookie pz_session para imagens/áudio.
- 2026-12-04: Instalador reforçado: pacote já montado (telas pré-compiladas em frontend/build servidas por caddy:2-alpine, sem Node no VPS; backend com requirements enxuto de 44 pacotes em installer/requirements.txt), instalação em 1 comando (GET /api/releases/instalar público → bootstrap.sh baixa com o código e instala em /opt/pulsezoom; comando aparece em Versões e clientes), instalar.sh com checagens (SO, arquitetura, disco, internet), espera de trava do apt, Docker com 3 alternativas, libera portas 80/443 (apache/nginx), swap, retentativas, log /var/log/pulsezoom-instalacao.log, erro com etapa, diagnostico.sh para suporte, tutorial atualizado.
- 2026-12-04: Códigos de instalação por cliente (coleção install_codes; criar/ativar/desativar em Versões e clientes; desativado = não instala, não verifica, não atualiza; token compartilhado antigo segue aceito só para instalações anteriores e não vai mais no pacote; bootstrap grava o código do cliente em atualizacao.conf, preservado nas atualizações). Teste de VPS: GET /api/releases/verificar (verificar.sh) envia sistema/arquitetura/memória/disco/núcleos/internet/portas/painel/AVX para POST /api/releases/precheck (avaliação em vps_check.py, resultado no terminal e no painel); instalar.sh também envia a verificação e o andamento por etapa (POST /api/releases/report), exibido no cartão do código.
- 2026-12-04: Validade do código (expires_at, vale até o fim do dia em São Paulo; vencido = 403 em instalar/verificar/atualizar; data no cartão e ao criar). Aviso de sem contato (settings reseller.alert_phone; loop a cada 30 min no app hospedado envia 1 WhatsApp por ocorrência para installs com last_seen > 48h, marcando alerted_at). Enviar comandos ao cliente pelo WhatsApp do cartão (POST /api/releases/admin/codes/{id}/send abre/usa a conversa e envia teste + instalação).
- 2026-12-08: Editar respostas rápidas (PUT /api/quick-replies/{id}, lápis no cartão). Aviso de problema no sistema (settings.outage: liga/desliga na hora em Configurações; cada cliente recebe a mensagem 1x por ativação via outage_notified_at < started_at; tem prioridade sobre horário de atendimento; faixa amarela no topo para toda a equipe enquanto ligado).
- 2026-12-08: Aviso de volta (outage.back_enabled/back_message: ao desligar, send_back_notices envia 1x a quem recebeu o aviso naquela rodada, 2-4s entre cada, via bridge._send_auto). Modelos de aviso (outage.templates, padrão Queda/Manutenção/Feriado; tocar liga com o texto; salvar texto atual como modelo; apagar). Respostas rápidas com foto/PDF (POST /api/quick-replies/file até 50MB; attachment_file_id resolvido no servidor; no chat o arquivo aparece como 'Vai junto' e é enviado com o texto como legenda via POST /api/conversations/{id}/quick-file).

## 2026-12-08 — Vários arquivos em respostas rápidas + Relatório do aviso
- Respostas rápidas aceitam até 10 fotos/PDFs (`attachments`); no chat, os arquivos vão na ordem e o texto é a legenda do primeiro arquivo; cada arquivo pode ser removido antes do envio. Os registros antigos com um único `attachment` são normalizados.
- `GET /api/outage/report`: rodadas do aviso (coleção `outage_rounds`) com o número de clientes avisados e o status de entrega das mensagens de "normalizado", vindo das mensagens marcadas com `outage_back`. Fica no cartão do aviso em Configurações.
- O "normalizado" agora usa a fila persistente (wa_outbox) com intervalo de 2–4 s. Funciona em qualquer réplica e sobrevive a reinício.
- Quando o aviso de problema não é entregue, a marcação do cliente é liberada (`release_outage_claim`), e ele volta a receber o aviso na próxima mensagem.
- Pontos em aberto da revisão (antes destas mudanças): rascunho do chat mantido ao trocar de conversa (R-BUG-022) e itens de segurança do modo self-hosted (R-BUG-009/010/028).

## 2026-12-08: Pulse Gestão (Fase 1)
- backend/gestao.py (/api/gestao/*): clientes próprios, produtos, vendas (valores em centavos, parcelas a prazo mensais com o resto na 1ª parcela), contas a receber (marcar como paga) e resumo (total do mês, contadores e gráfico de 6 meses). Cancelar uma venda marca as parcelas em aberto como canceladas.
- Frontend: /gestao (painel), /gestao/clientes, /gestao/produtos, /gestao/vendas e /gestao/financeiro; botão Gestão no menu.
- As coleções da Gestão entraram no backup. O pacote de revenda foi gerado de novo (2026.12.08-1157) e chega aos clientes após o Deploy.
- Backlog Fase 2: Orçamentos→venda, Caixa diário, Receitas/Despesas. Fase 3: estoque, recibo em PDF pelo WhatsApp, relatórios por vendedor/produto.
- Pontos em aberto da revisão: dados da Gestão compartilhados por todas as contas aprovadas (por desenho do plano); gravação da venda e das parcelas sem transação; "Recebido no mês" soma também as vendas à vista.

## 2026-12-08: Pulse Gestão (Fase 2)
- Recibo de venda e orçamento em PDF (fpdf2, gestao_docs.py) enviados pela conversa de WhatsApp do cliente (POST /api/gestao/sales/{id}/send-receipt e /api/gestao/quotes/{id}/send).
- Lembrete de parcelas: cron diário às 9h (America/Sao_Paulo) em /api/cron/gestao-reminders, também no agendador do docker-compose. Vai uma mensagem por cliente, todo dia até pagar, e cada parcela recebe no máximo um lembrete por dia. Há um botão "Enviar lembretes agora" e um lembrete por parcela; o texto e a opção de ligar/desligar ficam em /api/gestao/settings.
- Orçamentos (gestao_extra.py): numeração sequencial; "Aprovar e virar venda" reserva o orçamento de forma atômica e grava a venda para o cliente do orçamento.
- Despesas: lucro do mês = total vendido − despesas.
- Caixa único da loja: um índice único impede dois caixas abertos ao mesmo tempo, e o fechamento guarda os valores daquele momento.
- O pacote de revenda foi gerado de novo (2026.12.08-1223).
- Pontos em aberto: a mensagem "enviado" aparece quando o envio entra na fila, mesmo antes de o WhatsApp confirmar a entrega; o lembrete individual não respeita o limite de um por dia; as gravações não usam transações ou chaves de repetição (idempotência).

## 2026-12-08: Importar backup (Gestão)
- /gestao/importar: importa planilhas .xlsx, .xls ou .csv (de qualquer sistema, como o Vendas Plus) com clientes, produtos, vendas antigas e parcelas. As colunas são reconhecidas pelo título e a pessoa pode ajustar; há prévia e envio em lotes de 500 linhas, com barra de progresso.
- Backend gestao_import.py:
  - Clientes: se já existir um com o mesmo CPF/CNPJ (doc_key) ou telefone (phone_key), ele é atualizado.
  - Produtos: atualizados pelo código ou pelo nome.
  - Vendas e parcelas: ligadas ao cliente pelo CPF, telefone ou nome; se não houver, o cliente é criado pelo nome. Importar o mesmo backup de novo não duplica.
  - O histórico fica em gestao_imports, e "Desfazer" remove o que aquela importação criou.
  - Leitura de CSV Latin-1/cp1252; detecção de situação "pago" e da forma de pagamento corrigidas.
- O pacote de revenda foi gerado de novo com o importador.
- Pontos em aberto: phone_key usa os 10 últimos dígitos (DDD + 8); vendas importadas em várias linhas de itens viram uma venda por linha, a não ser que tenham o mesmo número de venda; parcelas importadas não ficam ligadas à venda.

## 2026-12-08: Reorganização da Gestão
- Cartões na ordem: Clientes, Vendas, Produtos, Orçamentos, Financeiro, Caixa, Despesas e lucro.
- O gráfico agora cobre 12 meses, com vendas (verde) e cancelamentos (vermelho) e os totais do período (summary.chart traz cancelled_cents e cancelled_count).
- Cliente: "Cancelar cadastro" (status=cancelled) tira o cliente da contagem e da escolha nas vendas e orçamentos, guarda o histórico e permite reativar (POST /clients/{id}/cancel e /reactivate; GET /clients?status=active|cancelled|all). A exclusão continua disponível.
- 2026-12-08: Despesas: categorias novas criadas pelo seletor ('+ Criar nova categoria'), salvas em settings.gestao.expense_categories (POST/DELETE /api/gestao/expenses/categories).

## 2026-12-08: Gestão: chat, avisos por horário, foto, categorias, pagamento estilo Vendas Plus
- Chat: o botão "Gestão" no cabeçalho da conversa mostra o que o cliente deve, quanto está vencido, as próximas parcelas e as últimas compras (GET /api/gestao/by-phone). O phone_key agora usa DDD + número, sem o 55 (keys_v=2), e é recalculado ao iniciar o servidor.
- Gráfico: mês abreviado em cima e o ano embaixo.
- Lembretes: três tipos (vence em 3 dias, vence hoje, vencidos), cada um com sua chave de ligar/desligar, horário e mensagem. O cron roda a cada 15 minutos, cada tipo sai uma vez por dia (reminder_runs) e, se der erro, a marcação do dia é desfeita para tentar de novo.
- Produtos: foto (POST /products/photo, exibida por /api/media/{id}).
- Categorias de despesa e formas de pagamento: listas editáveis (criar, renomear e remover; ListManager). Renomear uma categoria atualiza as despesas já lançadas.
- Venda: desconto em % ou R$ (o % é recalculado quando o subtotal muda), forma de pagamento e chave "Parcelas" com Pagamento, Quantidade, Prazo e uma tabela editável (vencimento, forma, valor, pago?).
- Assinatura: cobrança mensal sem fim. São criados 12 meses de uma vez, e quando falta menos de 1 mês para a última parcela o sistema gera mais 12, com reserva atômica (subscription.provisioned_from); se a venda for cancelada nesse meio-tempo, essas parcelas novas são canceladas.
- Pontos em aberto: os dados da Gestão são de uma loja só (sem separar por conta/loja); Boleto é tratado como forma parcelada; a tabela de parcelas é gerada de novo quando se muda quantidade, prazo ou valores; a deduplicação na importação pode juntar vendas legítimas iguais.

## 2026-12-08: Chat ↔ Gestão, Formas no editor, custo, prévia de lembrete, foto na venda
- O cartão da Gestão no chat ganhou os botões "Abrir ficha" (/gestao/clientes?abrir=id) e "Lançar venda" (/gestao/vendas?nova=1&cliente=id).
- Foto com zoom no visualizador: a imagem fica dentro da tela (flex + max 100%); a miniatura não passa da largura do balão. O problema foi relatado em produção e a correção vale depois do Deploy.
- Editor de foto: "Formas" no estilo do WhatsApp (seta, círculo, quadrado, pensamento, balão, caixa de fala), com cor, tamanho, arrastar e aplicação na imagem final.
- Produtos: preço de custo (cost_cents) e lucro/margem no formulário.
- Prévia do lembrete: GET /api/gestao/reminders/preview mostra, por tipo, quem vai receber, quantos não têm telefone, quantos já foram avisados hoje e um balão com a mensagem de exemplo.
- Foto do produto no seletor da venda, nas linhas de itens e no recibo em PDF (product_photos).
- Correções:
  - phone_key passa a aceitar celular sem o 9º dígito (keys_v=3);
  - a reserva da renovação da assinatura é liberada se a gravação falhar;
  - a ficha do cliente ignora respostas atrasadas e avisa quando o cliente não existe;
  - a prévia avisa quando o tipo de lembrete está desligado.

## 2026-12-08: Relatório de lucro real
- Cada item de venda guarda o custo do produto no momento da venda (unit_cost_cents). Vendas antigas usam o custo atual do produto.
- GET /api/gestao/sales passa a trazer cost_cents, profit_cents e cost_missing.
- Novo GET /api/gestao/profit?month=YYYY-MM com vendido, custo, lucro bruto, despesas, lucro real e lucro por venda.
- Na tela "Despesas e lucro" há 5 cartões e a lista "Lucro por venda" (com %). Há aviso quando algum produto está sem custo.
- Em Vendas, cada venda mostra o lucro. Em Produtos, a margem aparece com uma casa decimal.

## 2026-12-08: Importação da planilha de clientes do usuário (1.445 linhas)
- Testada no preview: 1.443 clientes criados e 2 mesclados (eram a mesma pessoa repetida).
- Correção: quando o telefone é o mesmo mas o nome é diferente (família no mesmo número) e não há CPF igual, o cliente entra como novo em vez de sobrescrever o outro.
- Correção: o apóstrofo do Excel ("'+55…") é removido das células.

## 2026-12-09: Ficha com plano e segundo telefone
- Ficha do cliente com as abas Dados, Pagamento e Info:
  - Pagamento: servidor, plano, valor, forma de pagamento, vencimento, telas, custo total, créditos e pix;
  - Info: captação, indicado por, dispositivo, aplicativo, vencimento do aplicativo, mac, device key e m3u;
  - Dados: telefone secundário.
- Listas editáveis (servers, plans, devices, apps, sources) em /api/gestao/lists/{key}. A importação acrescenta valores novos às listas, inclusive formas de pagamento.
- Cobrança do plano (gestao_plan.py): no máximo uma mensalidade em aberto por cliente (plan_client_id, of=0).
  - Dar baixa avança o vencimento conforme o período do plano (1, 3, 6 ou 12 meses) e cria a próxima.
  - A cron também se recupera quando o pagamento foi registrado mas o vencimento não avançou.
  - Desligar a cobrança, cancelar ou excluir o cliente cancela a mensalidade em aberto.
  - A importação só cria cobrança para vencimentos de hoje em diante e nunca religa uma cobrança que o dono desligou.
- by-phone procura também no phone2_key. Quando várias pessoas dividem o número, o cartão do chat permite escolher o cliente (matches).

## 2026-12-09: Filtros, renovação no chat, vencimento fixo, aviso de aplicativo
- GET /gestao/clients?plan=&server=&due=today|week|overdue, usado pelo ClientFilters.
- Cartão do chat (ChatPlanBox): mostra plano e vencimento e tem "Dar baixa" na mensalidade em aberto (sem as formas Assinatura e Parcelamento).
- plan.due_day guarda o dia de vencimento; add_months(iso, n, day) mantém esse dia (31 → 28/02 → 31/03). O backfill preenche o due_day dos clientes que já existiam.
- GET /gestao/app-alerts: aplicativos que vencem em até 3 dias ou venceram nos últimos 30. Aparece como painel "Aplicativos vencendo" no início da Gestão e é visto só pela loja.
- Correções:
  - salvar uma ficha aberta antes de uma baixa não volta o vencimento para uma data já paga;
  - ao trocar o cliente num número compartilhado, os botões ficam bloqueados até os dados carregarem e o nome completo aparece;
  - reimportar a mesma data mantém o dia fixo.

## 2026-12-09: Dia fixo na assinatura, cobrança pelo filtro, recibo da baixa
- Assinatura: subscription.due_day guarda o dia de vencimento. Nas vendas antigas vale o dia da 1ª parcela. As renovações mantêm esse dia.
- Cobrar pelo filtro (BulkChargeDialog):
  - POST /gestao/charge-bulk/preview e /gestao/charge-bulk, GET /gestao/charge-bulk/{id} e POST .../stop;
  - envia em segundo plano, uma mensagem a cada 4–8 segundos, e cada cliente recebe no máximo uma por dia (bulk_charged_on);
  - se o envio falhar, o cliente pode ser cobrado de novo no mesmo dia;
  - quem pagou durante o envio fica de fora (o vencimento mudou);
  - variáveis da mensagem: {nome} {valor} {vencimento} {plano} {servidor} {pix} {empresa}.
- Recibo da baixa: POST /gestao/receivables/{rid}/send-receipt {message, conversation_id} gera o PDF do pagamento (build_payment_pdf) e envia na conversa aberta. No chat, depois de "Dar baixa", aparece a mensagem para editar antes de enviar.
- Pendências apontadas pelo teste:
  - o envio em massa conta mensagens enfileiradas como enviadas;
  - parar o envio não cancela as mensagens já enfileiradas;
  - o andamento do envio se perde ao recarregar a página;
  - clientes só com o telefone secundário ficam fora do envio em massa.

## 2026-12-09: Progresso salvo da cobrança em massa
- GET /gestao/charge-bulk/latest devolve o envio em andamento ou o último das 12 horas anteriores.
- Na tela de Clientes, o BulkProgressBanner mostra a barra, as contagens e o botão Parar, atualizando a cada 3 segundos. Depois de recarregar a página, o banner continua lá.
- Envio concluído ou interrompido: o aviso fica até ser fechado (o id fechado fica salvo no navegador).
- Se já houver um envio rodando, o diálogo de cobrança abre direto no andamento.

## 2026-12-09: Correções da revisão de código
- O "lucro" no início da Gestão agora é vendido − custo dos produtos − despesas, o mesmo da tela Despesas e lucro.
- Excluir cliente cancela todas as parcelas em aberto dele (do plano e importadas).
- O índice único de mensalidade em aberto cancela as cópias duplicadas antes de ser criado, para não dar erro 500.
- Mantido de propósito: o aviso de vencidas sai todo dia até pagar (escolha do usuário).

## 2026-12-09: Verificação de prontidão para deploy (sem bloqueios)
- Conversas duplicadas não são mais apagadas. core.retire_conversation as aposenta (merged_into, sem jid nem phone_key, resolvida) e _list_query e as métricas filtram merged_into None.
- Backups automáticos antigos são aposentados (retired) em vez de apagados.
- wa_outbox e wa_commands sem TTL: o índice antigo finished_ttl é removido na inicialização.
- Backup diário: grava em streaming num arquivo gzip temporário, sem carregar tudo na memória.
- /metrics/overview: tempo da primeira resposta calculado numa única agregação.
- CORS: aceita também https://*.emergent.host.
- .gitignore: tiradas as linhas de .env (test_credentials continua ignorado). O valor de WA_SESSION_DB foi posto entre aspas.

## 2026-12-09: Velocidade de atendimento
- Alerta de espera:
  - conversations.waiting_since é preenchido na mensagem do cliente e limpo quando uma pessoa responde (end_wait no _deliver, menos quando a entrega falha, ou resposta pelo celular);
  - GET /inbox/waiting devolve as conversas esperando além do limite;
  - o WaitAlertWatcher (no AppShell) consulta a cada 20 segundos e toca o alarme com aviso "Abrir", e a conversa fica vermelha na lista;
  - configurável em Configurações (wait_alert: enabled, minutes=5).
- Saudação imediata: settings.greeting {enabled false, message}, enviada como mensagem automática no início de um contato (conversa nova, resolvida ou parada há 2 horas ou mais). Fora do horário vale a mensagem de horário. Não conta como atendimento.
- Métrica por contato: coleção response_waits (uma por espera) e GET /metrics/response?period=today|week|month (semana desde segunda, mês desde o dia 1).
  - Mostra média, quantidade, acima do limite, esperando agora e os números por atendente.
  - O card aparece em Métricas.
- O alarme destrava o áudio na primeira interação com a página.
- Em aberto, apontado pelo teste: conversas que já tinham respostas antes desta versão não entram no histórico; o backup não inclui response_waits.

## 2026-12-10: Meta do dia
- settings.goals, igual para toda a equipe, com três metas que podem ser ligadas e desligadas:
  - fast: % de respostas dentro do limite do alerta de espera (90%);
  - avg: tempo médio até 5 minutos;
  - count: 30 atendimentos.
- GET /metrics/goals devolve a meta do usuário logado (day_stats e goal_status) e a da equipe.
- GoalBadge na barra lateral: mostra o progresso, vira selo dourado "Meta batida!" e avisa com uma comemoração uma vez por dia.
- Em Métricas, o quadro GoalTeamCard mostra a meta da equipe. Em Configurações, o GoalsCard edita as metas.

## 2026-12-10: Tutorial do sistema
- Novo item no menu "Tutorial" (/tutorial): pages/Tutorial.jsx com o conteúdo em lib/tutorialContent.js.
- São 9 capítulos e 30 seções, com passos numerados e dicas.
- Tem busca sem acento, índice lateral, "Marcar como lido" com progresso (guardado no navegador) e selo NOVO nas seções atualizadas nos últimos 15 dias.

## 2026-12-10: SaaS Fase 1 (venda online com Mercado Pago)
- Escolhas do usuário: "Seu próprio Pulse Zoom online" (várias empresas no mesmo pulsezoom.online, cada uma no seu espaço), plano único de R$ 50/mês, 15 dias grátis, Mercado Pago com cobrança automática, mesmo endereço para todos. Fases: 1) venda + pagamento, 2) dados separados por empresa (a atual vira a Empresa 1), 3) um WhatsApp para cada empresa.
- backend/saas.py:
  - POST /api/signup/company (público) cria a empresa (companies) e a assinatura no Mercado Pago (POST /preapproval, status pending, 15 dias grátis) e devolve o init_point;
  - GET /api/signup/company/{id} devolve o status;
  - POST /api/webhooks/mercadopago confere o HMAC x-signature, evita eventos repetidos (mp_events) e sincroniza com /preapproval e /v1/payments ou /authorized_payments;
  - admin: GET /api/admin/companies e POST /{id}/action (suspend, reactivate, cancel) e /{id}/sync.
- Chaves necessárias: MP_ACCESS_TOKEN e MP_WEBHOOK_SECRET. Webhook a cadastrar: https://pulsezoom.online/api/webhooks/mercadopago (tópicos subscription_preapproval, subscription_authorized_payment, payment).
- Frontend: /assinar (página de venda + cadastro), /assinar/obrigado (status), /empresas (painel do dono, só admin no app hospedado).
- PENDENTE Fase 2: a empresa ainda não ganha espaço próprio; por enquanto o dono entra em contato com o cliente.

## 2026-12-10: Aviso de nova assinatura
- saas._alert envia no máximo 1 aviso por empresa, tipo e dia (companies.alerts.{kind}) e chama server.alert_company_event, que manda WhatsApp para settings.reseller.alert_phone (o mesmo número dos avisos de VPS) na conversa "Avisos da revenda".
- Tipos de aviso: new (pending_payment → trial/active), payment_failed (pagamento rejected/cancelled/refunded/charged_back) e suspended.
- O número fica editável também em /empresas.
- Fases 2 e 3 NÃO feitas. O plano técnico detalhado está em /app/memory/SAAS_PLAN.md e deve ser feito em sub-etapas com testes de isolamento.

## 2026-12-12: Fase 2, etapas 1 e 2 + tela de assinatura
- tenancy.py:
  - migrate_to_company_1 roda na inicialização e é idempotente: cria companies._id=company_1 e coloca company_id em todas as coleções de dados (menos as GLOBAL);
  - CURRENT_COMPANY (contextvar) é definida em approved_user;
  - scoped(q) inclui os documentos sem marcação quando a empresa é a company_1;
  - visible(doc).
- Conversas separadas: _list_query, status/due counts, inbox/waiting, métricas, equipe (users) e encaminhamento usam scoped; get_conv_or_404, get_conversation, mensagens, presença, encaminhamento e avatar usam visible; o SSE /events filtra pela company_id do evento; mensagens e conversas novas gravam company_id.
- _open_chat dá 409 para quem não é da company_1 (o WhatsApp próprio vem na Fase 3). /api/admin/companies é só para admin da company_1.
- Tela de assinatura pública /assinatura?empresa=<id>: mostra status, fim do teste e último pagamento, tem "Concluir no Mercado Pago" (init_point) e "Atualizar cartão" (mercadopago.com.br/subscriptions). Em /empresas há o botão para copiar o link.
- Correções:
  - falha ou timeout no Mercado Pago libera o e-mail (checkout_error);
  - assinatura cancelada não volta por um pagamento atrasado;
  - o webhook processa dentro da requisição e responde 500 se falhar, para o Mercado Pago tentar de novo.
- PRÓXIMAS ETAPAS (SAAS_PLAN.md): 3) clientes, respostas, servidores, links, aulas, banners e figurinhas, além de media/files, billing, equipe (ações de admin e convites com company_id) e auto_assign por empresa; 4) Gestão; 5) configurações, crons e backups; 6) cadastro → espaço (usuário da empresa e bloqueio por status). Até a etapa 6 nenhum usuário novo entra fora da company_1, então não há vazamento em produção.

## 2026-12-12: Fase 2, etapas 3, 4 e 6
- core.py: `db` agora é um _ScopedDB.
  - Toda coleção fora de GLOBAL é limitada à empresa da requisição (CURRENT_COMPANY): find, update, aggregate, insert, bulk e o resto.
  - Settings e counters de outras empresas usam o _id "<empresa>:<id>".
  - `raw_db` continua sem escopo.
- Os índices únicos agora são por empresa: customer_jid, phone_key de contacts e caixa aberto.
- Empresas que não são a Empresa 1 ainda não têm WhatsApp: start, logout, simulate e toda a outbox respondem 409 (fica para a Fase 3).
- Rotas da plataforma (empresas, versões, sistema, marca) usam platform_admin, ou seja, só admin da company_1.
- Etapa 6:
  - o e-mail do dono de uma empresa em trial ou ativa entra como admin dela (no primeiro login, ou passando de pendente na company_1);
  - empresa em outro status recebe 402 e vê a tela SubscriptionBlocked;
  - um 402 em qualquer chamada recarrega /auth/me.
- A suspensão feita pelo dono (admin_suspended) não é desfeita pelo sync do Mercado Pago.
- Ao restaurar um backup, a empresa só recebe os próprios registros, e um arquivo só volta se o storage_path não for de outra empresa.
- Os crons de provisão rodam por empresa; os lembretes por WhatsApp e o backup automático rodam só para a Empresa 1.
- Teste: backend/tests/tenant_check.py (duas empresas), tudo passando.
- PENDENTE:
  - Fase 3 (WhatsApp por empresa);
  - backup automático por empresa;
  - o login local (VPS) não deve promover dono por e-mail;
  - assinante cancelado que volta;
  - dedupe de JID no startup por empresa.

## 2026-12-12: backup por empresa e volta do assinante
- O cron daily-backup chama backup_all_companies: faz um backup separado, um depois do outro, para a Empresa 1 e para cada empresa em trial ou ativa. Cada empresa vê só os próprios backups.
- current_user (_needs_own_company): quem está pendente na company_1, ou cuja empresa não está mais ativa, passa a admin da empresa ativa mais nova que tem o seu e-mail. No modo local (VPS) não há promoção por e-mail.
- Teste: o assinante que volta entra na empresa nova; o backup da company_qa2 saiu separado, só com os dados dela.

## 2026-12-12: WhatsApp por empresa, primeiros passos e aviso de fim do teste
- WhatsApp próprio:
  - wa_connection, wa_lease, wa_outbox e wa_commands passaram a ter escopo por empresa (wa_connection e wa_lease usam id fixo: "<cid>:singleton" e "<cid>:owner").
  - wa_bridge: WhatsAppBridge(cid) com sessão própria, bridge_for(cid) e start_all, que procura empresas novas a cada 60 s. Todos os loops e eventos rodam com CURRENT_COMPANY=cid.
  - Empresa suspensa: o número é desconectado.
  - shutdown_all roda dentro do contexto de cada empresa.
- Primeiros passos: GET /api/onboarding e POST /api/onboarding/dismiss, com o cartão OnboardingChecklist na tela inicial. Aparece só para empresas que não são a Empresa 1.
- Aviso de fim do teste: saas.send_trial_notices roda no cron de 15 min e manda um único e-mail (Emergent managed, emailer.py; resposta para robertoosacruz@gmail.com) 3 dias antes de trial_ends_at.
- O cron da Gestão roda por empresa. Os lembretes esperam enquanto o WhatsApp da empresa não estiver pareado.
- Mudança de status pelo Mercado Pago agora é condicional (_apply): suspensão ou cancelamento feitos pelo dono sempre prevalecem.
- PENDENTE:
  - conexão do WhatsApp restrita a admin (hoje qualquer atendente aprovado pode);
  - promoção de usuários já aprovados da company_1 ou locais que assinam.

## 2026-12-12: conexão só para admin, entrada do assinante, e-mail de boas-vindas
- WhatsApp: start e logout exigem admin_user. Só o admin recebe o qr_image; atendentes veem apenas o status e o aviso wa-admin-only-note.
- Entrada do assinante: qualquer usuário da company_1 (pendente ou aprovado) que não esteja em ADMIN_EMAIL passa para a empresa ativa que tem o seu e-mail, como admin.
- saas.send_welcome manda um único e-mail com 5 primeiros passos e o botão de entrar. Dispara quando o sync muda pending_payment para trial ou ativa (welcome_email_at).

## 2026-12-12: teste sem cartão, painel do assinante, indique e ganhe
- O cadastro cria a empresa direto em "trial" (15 dias, sem cartão) e manda para /assinatura. Lá o cliente pode cadastrar o cartão quando quiser (POST /signup/company/{id}/checkout, os dias de teste que faltam continuam grátis, arredondados para cima).
- Fim do teste sem cartão: trial_over ou o cron marcam "expired". A API responde 402 e a tela SubscriptionBlocked mostra "Assinar agora".
- Quem cancelou e volta ganha um espaço novo, mas já em "expired" (sem segundo teste grátis). Suspensos e expirados recebem 409 no cadastro.
- Indique e Ganhe:
  - o link é /assinar?ref=<cid>;
  - o 1º pagamento aprovado da indicada dá referral_credits+1 a quem indicou (idempotente via referral_from);
  - em /empresas, o botão "Mês grátis dado" desconta um crédito.
- Painel: CompanySummary no topo de Métricas (GET /api/company/summary, só admin), com o cartão de indicação para assinantes.
- PENDENTE (revisão iteration_14):
  - corrida de checkout duplicado;
  - botão de crédito sem trava;
  - status "processed" de pagamento autorizado;
  - suspenso sem cartão sem opção de cartão.

## 2026-12-12: trava do pagamento e contagem do teste
- signup_checkout:
  - trava atômica checkout_lock_until (45 s); os outros cliques esperam e recebem o mesmo link;
  - _reuse_or_create reaproveita o preapproval pendente e só cria um novo se o antigo não servir mais.
  - Teste: 4 cliques ao mesmo tempo deram 1 link só.
- TrialBanner no topo do AppShell, para assinantes em trial: mostra os dias que faltam e "Assinar agora" (só admin, sem cartão). /auth/me agora devolve trial_ends_at e has_card.

## 2026-12-12: ajustes na Gestão
- Custo por plano:
  - settings gestao.plan_costs, com GET/PUT /api/gestao/plan-costs;
  - em PlanTab, escolher o plano preenche "Custo total";
  - a caixa "Custo do plano" salva o valor.
- Saíram dos campos: "Pix exclusivo do servidor" e "Link m3u". Os dados antigos continuam guardados.
- "Indicado por": busca de clientes (ClientSearchField).
- Telefones: botão "Verificar WhatsApp" (WaCheck), que chama POST /api/gestao/check-whatsapp pelo número da empresa.
- Lembretes:
  - etiquetas clicáveis {dia}, {plano}, {pix} e as outras;
  - campo Chave Pix (pix_key);
  - foto ou vídeo por tipo de aviso (media), com opção de apagar; quando tem mídia, a mensagem vai como legenda;
  - drop_file não apaga um arquivo que ainda é mídia de lembrete.
- Caixa automático: auto_cash, no cron de 15 min por empresa. Abre com R$ 0 às 00:00 (opened_at = meia-noite de São Paulo) e fecha o dia anterior às 23:59:59. Um dia que já foi fechado à mão não é reaberto.
- PENDENTE (iteration_15):
  - fechamento automático grava counted = esperado (aparece "Conferido");
  - corrida de movimento durante o fechamento automático;
  - lembrete manual com WhatsApp desconectado marca o dia como já avisado.

## 2026-12-12: lucro por plano
- GET /api/gestao/plan-profit?month=YYYY-MM devolve, por plano, as mensalidades pagas no mês (paid_date), o custo de cada uma (total_cost_cents do cliente ou, se vazio, plan_costs[plano]), o lucro, os clientes ativos e o valor dos planos.
- No Financeiro, o cartão PlanProfit fica acima dos lembretes e tem navegação por mês.

## 2026-12-12: excluir empresa (definitivo, pedido do dono)
- POST /api/admin/companies/{cid}/delete {confirm: nome da empresa}. Só o platform admin pode, e nunca na company_1.
- O que faz, nesta ordem:
  - cancela o preapproval no Mercado Pago (se falhar, não apaga nada);
  - desconecta o WhatsApp (logout) e remove o arquivo de sessão;
  - apaga com delete_many({company_id: cid}) cada coleção que não está em GLOBAL;
  - apaga o registro da empresa.
- Os arquivos no object storage ficam órfãos.
- UI: DeleteCompanyButton em /empresas, com diálogo onde é preciso digitar o nome.
- 2026-12-12: excluir empresa agora também apaga os arquivos dela (fotos, vídeos, documentos, backups e cópia da sessão do WhatsApp) com storage.erase_object. No disco local o arquivo é removido; na nuvem, que não tem API de exclusão, é sobrescrito com 0 bytes. Caminhos usados por outra empresa nunca são tocados.
- Backup independente por empresa já existia (o manual em /admin/backups e o diário, com escopo pela empresa). Testado: a empresa B faz o próprio backup só com os dados dela, e a Empresa 1 não vê esse backup.
- 2026-12-12: a importação de clientes aceita mais três colunas, conferidas com a planilha clientes_2026-12-12.xlsx do usuário:
  - data_cadastro, que vira info.signup_date;
  - receber_mensagem Sim/Não, que vira info.no_messages;
  - nao_receber_mensagem_ate, que vira info.no_messages_until.
- Os lembretes automáticos (due_by_client) pulam clientes com no_messages ou com no_messages_until >= hoje.
- A importação tira o apóstrofo inicial dos telefones.
- A ficha do cliente (InfoTab) e o ClientDetail mostram e editam esses três campos.
- 2026-12-12: foto ou vídeo na cobrança em massa e no recibo da baixa.
  - GBulkIn.media: cada cliente recebe o arquivo com a mensagem como legenda.
  - GMessageIn.media: a mídia vai logo depois do PDF do recibo.
  - _media_ok só aceita arquivos que pertencem à empresa.
  - UI: ReminderMedia em BulkChargeDialog (id bulk) e em ChatReceiptBox (id receipt).
- 2026-12-12: Galeria de Mídias.
  - Coleção gestao_media (por empresa), com GET/POST /api/gestao/media e POST /api/gestao/media/{id}/hide.
  - O ReminderMedia guarda cada envio na galeria e tem o botão "Galeria" (MediaGallery), para escolher de novo com um toque, nos lembretes, na cobrança em massa e no recibo.
  - drop_file não apaga um arquivo que está na galeria.
- 2026-12-12 BUG (produção): excluir ou cancelar uma empresa dava erro quando a assinatura dela já estava cancelada no Mercado Pago (o MP responde 400 "You can not modify a cancelled preapproval"). Corrigido com _cancel_at_mp: consulta o status antes e, se já estiver cancelada, segue em frente; se o PUT falhar, consulta de novo. Usado na exclusão e na ação "cancel".
- 2026-12-12: logotipo por empresa.
  - POST/DELETE /api/company/logo (só admin; para a company_1 continua valendo a "Marca do sistema"). O arquivo fica em settings "<cid>:company_logo".
  - /auth/me agora devolve company_logo_id.
  - O AppShell mostra esse logo no menu lateral. Em Configurações, o assinante tem o CompanyLogoCard.
  - A tela de login continua com a marca da plataforma, porque o endereço é o mesmo para todos.
- 2026-12-12: nome nas mídias da galeria.
  - POST /api/gestao/media/{id}/label grava o campo label.
  - A galeria tem busca pelo nome e um lápis para nomear cada mídia (Enter salva, Esc cancela).
  - O nome escolhido aparece no anexo.
- 2026-12-12: Vendas — editar e excluir.
  - PUT /api/gestao/sales/{id} regrava a venda e as parcelas; parcelas já pagas mantêm data, forma e caixa.
  - DELETE /api/gestao/sales/{id} apaga a venda e as parcelas só dessa venda e reabre o orçamento de origem.
  - GET /api/gestao/sales/{id} carrega a venda para edição; a edição reaproveita o SaleForm (planKey preserva as parcelas salvas).
- 2026-12-12: ficha do cliente (Gestão) — Info.
  - Novos campos: Tipo de cliente (P2P / IPTV / IPTV + P2P) e Possui ponto celular (Sim/Não), salvos em info.client_type e info.has_cell_point.
  - Os dois aparecem também nos detalhes do cliente.
  - Saiu do chat o botão/menu "Cadastro"; o aviso de completar contato de ligação continua.
  - Na inicialização, uma cópia idempotente (copy_contact_types) traz para a ficha da Gestão os tipos já salvos no antigo cadastro do chat, pelo mesmo telefone e empresa.
- 2026-12-12: vencimento do chat sincronizado com a Gestão.
  - Se a conversa tem cliente da Gestão (telefone principal ou secundário) com plan.due_date, o selo do chat mostra essa data (billing.gestao_client_id).
  - Alterar a data pelo chat grava na ficha e na cobrança em aberto.
  - "Dar baixa" na Gestão avança o vencimento e avisa o chat ao vivo.
  - Pelo chat, "Pago" e "Remover" ficam bloqueados para esses clientes; o reagendamento só vale enquanto for posterior ao vencimento da ficha.
- 2026-12-12: mensalidade ligada às parcelas da venda.
  - Se o cliente tem uma parcela de venda em aberto com a mesma data e o mesmo valor da mensalidade, essa parcela vira a cobrança do mês (recebe plan_client_id); não é criada uma segunda cobrança.
  - "Dar baixa" quita a parcela e avança o vencimento.
  - Ao criar, editar, cancelar ou excluir a venda, o vínculo é refeito (sync_plan_charge).
  - Acerto na inicialização (merge_paid_duplicates, idempotente): uma mensalidade já paga que duplicava uma parcela em aberto passa o pagamento para a parcela e fica cancelada com merged_into, sem contar o valor duas vezes.
- 2026-12-12: tipo de cliente, filtros e autoria.
  - Cartão da Gestão no chat: selos de tipo de cliente e de ponto celular.
  - Lista de clientes: filtros ctype (P2P / IPTV / IPTV + P2P) e cell (yes/no), aplicados também na cobrança em massa.
  - Autoria: clientes, produtos, vendas, orçamentos e baixas gravam created_by_name, updated_by_name e cancelled_by_name, além de rejected_by_name (orçamentos) e paid_by_name (baixas).
  - O componente <Author> mostra a autoria nos cartões de clientes, na ficha do cliente, em vendas, produtos e orçamentos; no Financeiro aparece "baixa por".
- 2026-12-12: histórico da ficha, dias do plano e pausa de mensagens.
  - Histórico de alterações (gestao_client_history; também entra no backup e sai ao excluir o cliente):
    - registra criação, edição (campo de → para), cancelamento, reativação, baixa, mudança de vencimento pelo chat e pausa de mensagens;
    - mostra quem fez e quando, na ficha do cliente.
  - Selo do tipo de cliente e do ponto celular no cartão da lista de clientes.
  - plan.period_days: se preenchido, a baixa avança o vencimento por esse número de dias; vazio segue os meses do plano.
  - info.no_messages_until_time: hora limite da pausa; a função muted() respeita data e hora.
  - Chat (popover do vencimento): "Não receber mensagem até" com data e hora, além de "Nunca receber" e "Voltar a receber", via POST /api/gestao/clients/{id}/mute.
  - CURRENT_USER_NAME (contextvar) guarda o nome do usuário logado em cada requisição.
  - Pendente: o usuário vai enviar o print do Financeiro do Rocket para copiar a opção.
- 2026-12-12: painel "Vencimentos" no Financeiro (igual ao Rocket).
  - GET /api/gestao/due-overview considera os clientes ativos com plan.due_date e devolve:
    - Ativos (em dia) e Vencidos, que somados dão 100%;
    - Ontem, Hoje, Amanhã e Em 2 dias;
    - para cada grupo: quantidade e soma do valor do plano.
  - Componente DueOverview mostra quantidade, % do total e valor; o olho esconde os valores e a escolha fica salva no navegador.
- 2026-12-12: cartões clicáveis do painel Vencimentos.
  - Cada cartão abre /gestao/clientes?venc=<grupo> com a lista já filtrada e o botão "Cobrar pelo WhatsApp".
  - Novos filtros de vencimento: active, yesterday, tomorrow e in2 (lista e cobrança em massa).
  - Os totais da lista conferem com os do painel.
- 2026-12-13: PIX automático, nome no chat, busca na venda e abas no Financeiro.
  - PIX automático: settings.pix_reply {enabled, quick_reply_id, keywords}.
    - Quando a mensagem do cliente tem uma das palavras (sem diferença de acento ou maiúscula, palavra inteira), envia o texto da resposta rápida escolhida.
    - No máximo 1 vez a cada 30 min por conversa (last_pix_reply_at); tem prioridade sobre saudação e horário, mas não sobre o aviso de instabilidade.
    - Configuração no card "PIX automático" em Configurações.
  - Nome no chat: tocar no nome do cabeçalho permite editar só o nome (PUT /api/contacts/rename-chat/{conv}); o contato é criado se não existir e todas as conversas do número são atualizadas.
  - Nova venda: o cliente é escolhido por busca pelo nome (ClientSearchField em modo strict).
  - Financeiro em abas: Resumo (em aberto, recebido e Vencimentos), Lucro por plano, Lembretes automáticos e Contas (filtros e lista); a última aba aberta fica salva.
- 2026-12-14: desconto de indicação, status no WhatsApp e notificação no celular.
  - Desconto de indicação (cartão da Gestão no chat → POST /api/gestao/clients/{id}/discount {cents, note, when: now|next}):
    - "now" baixa o valor da mensalidade em aberto e grava discount_cents e discount_note;
    - "next" salva client.discount_next, aplicado uma vez na próxima mensalidade criada;
    - depois da baixa, a mensalidade volta ao valor normal; tudo entra no histórico do cliente.
  - Status no WhatsApp (wa_status.py, toda a equipe da empresa desde 14/12; cartão na página Conexão):
    - texto sobre fundo colorido, ou foto/vídeo com legenda, enviado para status@broadcast pela fila de envio;
    - histórico das postagens em wa_status_posts.
  - Notificação no celular (Web Push com pywebpush; chaves VAPID no backend/.env; push.py):
    - botão "Ativar notificações" na barra lateral, por aparelho;
    - mensagem nova de cliente avisa o atendente da conversa, ou toda a equipe se ninguém pegou;
    - tocar abre a conversa; os aparelhos que desligaram são removidos.
  - O envio real de status e de notificação ainda não foi testado em aparelho, porque o WhatsApp do preview está desconectado e não há celular para o teste.
- 2026-12-14: status agendado, indicação automática e contador no ícone.
  - Status agendado: o formulário aceita "at" (ISO); o envio fica na fila com created_at no futuro (a fila só envia quando chega a hora).
    - Situações: scheduled, depois sent/failed; dá para cancelar (DELETE /api/whatsapp/status/{id}).
    - O WhatsApp precisa estar conectado na hora marcada; a tolerância é de 10 min, depois falha.
  - Indicação automática (settings gestao.referral {enabled, cents}; cartão na aba Lembretes do Financeiro):
    - na 1ª mensalidade paga do cliente indicado, quem consta em "Indicado por" (nome exato, sem diferenciar maiúsculas) ganha o desconto;
    - vai na mensalidade em aberto ou, se ela já tem desconto ou não existe, soma ao desconto da próxima;
    - acontece uma vez por cliente (marca referral_credited) e entra no histórico de quem ganhou.
  - Contador no ícone: GET /api/conversations/unread-count + navigator.setAppBadge (AppBadge, a cada 20 s e ao voltar para o app).
- 2026-12-14: status repetido toda semana (wa_status_repeats: dias da semana, hora em horário de Brasília, conteúdo, ativo).
  - Cada repetição tem sempre a próxima postagem agendada na fila; o cron de 15 min (ensure_repeats) agenda a seguinte depois de cada envio ou falha.
  - "Parar" desativa a repetição e cancela a postagem agendada.
- 2026-12-14: resumo diário no WhatsApp e galeria no status.
  - Resumo diário (settings gestao.daily_summary {enabled, time, phone}; cartão na aba Lembretes do Financeiro):
    - o cron de 15 min envia uma vez por dia (daily_summary_run), depois do horário escolhido, para o número do dono;
    - conteúdo: vencem hoje, vencem amanhã, vencidos e em dia, com quantidade e valor;
    - só envia com o WhatsApp da empresa pareado.
  - Galeria no status: "Da galeria" escolhe uma foto ou vídeo de gestao_media (campo gallery_id em POST /api/whatsapp/status); funciona para postar agora, agendar ou repetir.
- 2026-12-14: correção do instalador da VPS (Hostinger, Ubuntu 26.04).
  - Problema relatado pelo usuário: a instalação ficou mais de 1 h parada em "Configurando" e terminou com "Could not reconnect - your session has ended".
  - Causa: as perguntas (domínio, e-mail, senha) passavam pelo canal do log e não apareciam na tela; o instalador esperava a resposta sem mostrar nada, até o terminal do navegador expirar.
  - Correção:
    - as perguntas são escritas direto no terminal (/dev/tty), em destaque;
    - o bootstrap roda a instalação dentro do tmux (para voltar: tmux attach -t pulsezoom);
    - o tutorial explica a etapa e mostra como passar DOMAIN/ADMIN_EMAIL/ADMIN_PASSWORD já no comando.
  - Problema encontrado no mesmo pacote: faltava pywebpush (e aiohttp, http-ece, py-vapid) no installer/requirements.txt, e o sistema não iniciaria na VPS. As bibliotecas foram adicionadas.
  - As chaves VAPID passam a ser geradas uma vez e guardadas no banco (app_secrets) quando não existem no ambiente.
- 2026-12-14 (2): o instalador ainda travou na 1ª pergunta (o Enter não avançava no terminal do navegador da Hostinger).
  - Correção: as respostas são lidas tecla por tecla (aceita \\r e \\n, com backspace; testado num pseudo-terminal), há stty sane antes das perguntas, e o bootstrap passa DOMAIN/ADMIN_EMAIL/ADMIN_PASSWORD para dentro da sessão tmux.
  - Recomendado: instalar mandando as respostas já no comando, sem digitar nada.
- 2026-12-14: lentidão do WhatsApp em produção (RCA do deployer).
  - Sintomas: o socket caía cerca de 1 vez por minuto (EOF / código 515), o envio de mensagens demorava de 17 s a 6 min, e houve 1 crash do backend (exit 1).
  - Correções no código:
    - push com timeout de 10 s, pool próprio de 2 threads e no máximo 4 envios simultâneos (acima disso, pula em vez de enfileirar);
    - pool padrão de threads ampliado para 32.
  - Pendente com o usuário: conferir se o mesmo número não está conectado em outro lugar ao mesmo tempo (VPS, outro aparelho com WhatsApp Web), que é a causa clássica do 515.
- 2026-12-15: lembretes, indicação, exportação de clientes, venda pelo chat e vídeo.
  - Meus lembretes (settings gestao.custom_reminders; GET/PUT /api/gestao/custom-reminders):
    - nome, dias antes ou depois do vencimento (offset), hora, mensagem, mídia e liga/desliga;
    - rodam no mesmo motor dos avisos (chave c_<id>: cron, prévia e "enviar agora");
    - cartões com Info (quando envia e prévia com a mídia), Editar e Apagar.
  - Avisos padrão: botão "Salvar mensagem" em cada aviso, erro detalhado ao salvar, e a prévia mostra a foto ou o vídeo.
  - Indicação: desconto por telas do plano de quem indicou (cents = 1 tela, cents_multi = 2 ou mais).
    - A cada bonus_every indicações (padrão 3) cria gestao_referral_bonus pendente e manda WhatsApp ao número do Resumo diário (send_owner_text).
    - "Pix pago" marca o bônus como pago e registra no histórico do cliente.
  - Clientes: botões Exportar (GET /api/gestao/clients/export, CSV ";" com BOM, respeita os filtros) e Importar (abre /gestao/importar).
  - "Lançar venda" pelo cartão do chat volta para a conversa ao salvar ou fechar (param chat=).
  - A Inbox abre ?c=<conversa> (usado pelas notificações do celular).
  - Vídeo no chat: /api/media responde por pedaços (Range 206, cópia local em /tmp/pz-video-cache) para avançar e voltar; botão Expandir (tela cheia).

## 2026-12-14
- Nova venda: 1º vencimento das parcelas (campo ou linha 1) move os demais meses para o mesmo dia, mantendo valores.
- Ficha do cliente aberta pelo chat volta ao mesmo chat ao fechar (?chat=).
- Corrigido: fechar foto no chat trocava o cliente (Inbox agora limpa location.state.open após aplicar).
- Nova venda: botão "Dividir igualmente" (gsale-split-equal) reparte o total entre as parcelas (centavos restantes na 1ª).
- Visualizador de fotos do chat: setas, teclas ←/→ e deslizar entre todas as fotos da conversa, contador "N de M".
- Visualizador de fotos: zoom (pinça, toque/clique duplo, roda do mouse, botões +/-), arrastar quando ampliado; galeria do cliente (chat-gallery-btn) agora navega com setas entre as fotos.
- Instalador VPS: perguntas no início; detecta o terminal real (console web Hostinger com /dev/tty inutilizável travava em "Configurando"); sem terminal mostra comando com DOMAIN/ADMIN_EMAIL/ADMIN_PASSWORD.
- Instalador: sem tmux (console Hostinger não exibia a tela). Perguntas em primeiro plano (instalar.sh --perguntas grava .env), instalação em segundo plano com setsid/nohup e acompanhamento por tail -f do log.
- Instalador: backend.Dockerfile instala libmagic1 (neonize importa python-magic; build falhava "failed to find libmagic").
- Painel Revenda (/versoes): andamento da instalação ao vivo (install_log, atualiza a cada 10s, aviso de travada após 15 min sem novidade) e Teste de domínio (POST /api/releases/admin/codes/{id}/domain-check; instalador chama /api/releases/domain-check antes das etapas longas, detecta sem registro A, IP diferente, Cloudflare laranja).
- Erro Cloudflare "origin ... could not parse" em produção = queda passageira na troca de versão do Deploy (RCA deployer). api.js agora repete leituras (GET) até 3x em falhas 502/503/504/52x/sem resposta e mostra mensagem amigável nas demais.
- Instalador: backend.Dockerfile fixado em python:3.11-slim-bookworm (glibc 2.36). Imagem slim padrão virou Debian trixie (glibc 2.41) e a biblioteca Go do neonize dava Segmentation fault (exit 139) no build.
- 2026-12-15: Exportar clientes em .xlsx (36 colunas, uma por campo). Admin edita senha de atendente também no modo hospedado (Clerk PATCH /users). Comprovante da baixa vai como TEXTO no chat, modelo editável em Lembretes automáticos (GET receivables/{id}/receipt-text, PUT settings/receipt; pdf=false padrão). Comprovante só vai para o chat do próprio pagador. Rotas /api/whatsapp/status exigem login.
- Comprovante: modelo voltou a aceitar foto/vídeo (Adicionar/Galeria), aparece na prévia e já vem no envio pelo chat (removível).
- Etiquetas de mensagens (lembretes e comprovante) aceitam maiúsculas/acentos/apelidos ({NOME}, {VENCIMENTO}, {próximo_vencimento}); no comprovante {vencimento} = próximo vencimento. Caixa "Enviar comprovante" mostra prévia estilo WhatsApp com a mídia.
- Caixa "Enviar comprovante": prévia agora fica AO LADO (popover à direita) em telas >=1024px; no celular vira "Ver como o cliente vai receber" recolhível.
- Caixa "Enviar comprovante": botão "Deixar salva para os próximos comprovantes" (PUT /api/gestao/settings/receipt-media) salva a foto/vídeo escolhida como padrão; remover mídia + botão tira o padrão.
- Despesas e lucro: /api/gestao/profit agora soma mensalidades pagas no mês (plan charges sem sale_id) + custo do plano; tela mostra quebra Vendas/Mensalidades.
- BUG corrigido: Financeiro quebrava (tela branca "NOME is not defined") ao abrir a aba Lembretes — texto {NOME} solto no JSX do ReceiptTemplateCard. A aba fica salva no localStorage, então a página toda não abria.
- 2026-12-16: Cobrança em massa: etiquetas em maiúsculas funcionam (fill_tags), opção "enviar também para quem já foi cobrado hoje" (repeat), intervalo configurável 5-600s (interval_s, jitter 0.8-1.3), alerta de envio lento + tempo estimado, clientes com mensagens pausadas ficam de fora. Reagendar no chat pausa cobranças/lembretes do cliente da Gestão até o dia anterior à nova data (info.no_messages_until + histórico). Bloquear/desbloquear número no menu ⋮ do chat (POST /api/conversations/{id}/block -> comando "block" no neonize update_blocklist; envios para número bloqueado retornam 409; lembretes pulam).
- 2026-12-16: Cobrança em massa agendada: "Quando enviar: Agora | Agendar" (dia + hora em passos de 15 min, horário de Brasília). Job status scheduled em gestao_bulk (params/run_at); o cron de 15 min (_company_gestao_cron -> start_scheduled_bulk) inicia quando chega a hora, um por vez, se o WhatsApp estiver conectado. Lista "Cobranças agendadas" com cancelar (GET /api/gestao/charge-bulk/scheduled, POST /{id}/cancel).
- 2026-12-16: Aviso de fim de envio: cobrança agendada concluída manda WhatsApp ao número do Resumo diário (receberam/falhas/puladas/sem telefone/duração), uma vez só (flag alerted). Agendada que não encontra clientes também avisa.
- 2026-12-16: REVENDAS. Dono (Empresas assinantes) liga "Tornar revenda" numa empresa e define quanto ela paga por empresa ativa (POST /api/admin/companies/{id}/reseller). Revenda (admin da empresa, menu "Minha revenda" /revenda): link /assinar?rev=<id>, mensalidade, dias de teste, marca e WhatsApp de suporte (PUT /api/reseller/settings), Mercado Pago próprio (PUT /api/reseller/mercadopago valida /users/me; token nunca volta), lista das empresas dela com suspender/reativar, valor a pagar à plataforma. Cadastro pelo link usa preço/teste/marca da revenda; checkout, cancelar e sincronizar usam o token da revenda (saas.MP_ACCOUNT ContextVar); webhook ?rev=<id> valida com a assinatura secreta da revenda e só altera empresas daquela revenda (_same_account).
- 2026-12-16: Mensalidade da revenda: no 1º run de cada mês (cron 15 min) cria reseller_invoices (empresas ativas × taxa) + link Checkout Pro no Mercado Pago da PLATAFORMA (external_reference rfee:<rid>:<YYYY-MM>); webhook de pagamento marca paga; lembrete após 7 dias em aberto. Painel da revenda mostra faturas com Pagar; dono vê "Mensalidades das revendas" em Empresas assinantes. Avisos WhatsApp para a revenda (do WhatsApp da plataforma, para reseller.alert_phone ou telefone da empresa): novo cadastro, assinou, pagou, pagamento recusado, suspensa, teste terminou sem pagamento, fatura e pagamento da fatura.
- 2026-12-16: Revenda em atraso: fatura aberta há 15 dias -> revenda + empresas dela suspensas (admin_suspended + debt_suspended{invoice, prev_status}); pagamento da fatura devolve o status anterior sozinho. Avisos WhatsApp para revenda e dono. Relatório (12 meses: cadastros, ativas no dia 1º via faturas + atual, cancelamentos via cancelled_at) em Minha revenda e botão Relatório no dono (GET /api/reseller/report, /api/admin/companies/{id}/reseller-report).
- 2026-12-16: Tela de revenda suspensa por atraso (DebtBlocked via GET /api/company/debt): revenda vê mês, ativas × taxa, total e botão Pagar (link Mercado Pago) + Já paguei; clientes da revenda veem "Acesso pausado pela revenda" com botão WhatsApp de suporte da revenda.

## 2026-12 — Revenda: tela de pagamento ao suspender + aviso 3 dias antes
- DebtBlocked.jsx: revenda suspensa vê valor, mês, empresas × tarifa e botão Pagar (Mercado Pago); empresas dos clientes veem "Acesso pausado pela revenda".
- saas.warn_before_suspension (cron 15 min, 1x por fatura via warned_at): WhatsApp para a revenda no 12º dia da fatura em aberto, com valor, data da suspensão, nº de empresas e link de pagamento.

## 2026-12 — Bloqueio de número completo + banner em massa por grupo
- Número bloqueado: mensagens recebidas são descartadas (não entram no chat) e ligações são recusadas em silêncio; bloqueios feitos com WhatsApp offline são reaplicados ao reconectar (_resync_blocklist).
- Banners > Enviar em massa: escolha de grupos (Vencidos, Vencem hoje, Vão vencer 7 dias) com contagem; mesmas variáveis das cobranças ({nome},{valor},{vencimento},{plano},{servidor},{pix},{empresa}); números bloqueados ficam de fora.

## 2026-12 — Inbox: Novos clientes + grupos rápidos
- Filtro "Novos clientes" (status=new → flag new_client): conversa criada pela 1ª mensagem do cliente ou movida pelo menu ⋮ (POST /conversations/{id}/new-client); sai ao marcar Resolvido.
- Abertura de chats/grupos paginada: GET /conversations/{id}/messages?limit=150&before=<created_at>; botão "Carregar mensagens anteriores" mantendo a posição. RCA produção: grupos com 9k+ mensagens carregavam 3.000 por abertura e a cada evento.
- Aviso de cliente novo (NewClientWatcher no AppShell): som próprio (4 notas) + toast "Novo cliente" com Abrir, em qualquer tela, quando alguém entra em Novos clientes; respeita o sino de som.

## 2026-12 — Menus Integração + Launcher Box
- /integracao (toda a equipe): integrações Sigma, Warez, Uniplay, FastPlay (campos iguais aos do RocketGestor). Coleção panel_integrations (senha/secret/proxy/sessão nunca saem da API).
- Sigma AO VIVO (panels_sigma.py): login de revenda com CAP proof-of-work (porte validado com vetor real 80/80), sessão reaproveitada, saldo de créditos, renovar (POST /api/customers/{id}/renew), bloquear/desbloquear (toggle-status só quando difere). Proxy opcional para painéis atrás de Cloudflare.
- Warez/Uniplay/FastPlay: dados salvos, conexão automática PENDENTE (sem API pública conhecida).
- Ficha do cliente (Gestão): bloco Painel IPTV — liga usuário do painel; Renovar / Bloquear / Desbloquear mesmo vencido (keep_unlocked até a próxima baixa).
- Baixa na mensalidade (on_charge_paid) → panels.on_paid em segundo plano: desbloqueia se bloqueado por atraso + renova. Cron 15 min: bloqueia vencidos nas integrações com "Bloquear quem venceu".
- /launcher-box: página "Em preparação" aguardando vídeo/detalhes do usuário.
- FastPlay AO VIVO (2026-12): Painel Cliente API v2 (spec pública em https://painelcliente.com/openapi.json). POST https://api.painelcliente.com/{rota}/{token} com {"secret"} no corpo: profile (saldo), renew_client {username, month}, block_client {username, status} (assumido status=true → bloqueado; CONFIRMAR com cliente de teste real), get_client. Meses de renovação = period_days/30 do plano.
- Warez AO VIVO (2026-12): API https://mcapi.knewcms.com:2087 com header x-api-key (wz_...). GET /lines?generalSearch (acha id), PATCH /lines/v2/extend/{id} {months}, PATCH /lines/{id} {status 0/1}. API não tem rota de saldo (só valida a key). Formulário Warez pede só API Key.
- Uniplay: ainda aguardando manual.
- Botão Ativa/Desativada por integração (PUT /integrations/{id}/enabled): desativada não renova na baixa, não bloqueia vencidos e recusa ações manuais.

## 2026-12 — Launcher Box (painel; app Android fica para depois)
- backend/launcher.py (/api/launcher): itens (app/banner/background) com imagem (POST /files, purpose=launcher), layouts (logo, fundo, banners e apps em ordem, mensagem), aparelhos (código/MAC normalizado, layout, revenda, cliente da Gestão), créditos anual/2 anos (carteira lb_wallet; recarga só admin), ativar consome 1 crédito (+365/+730 dias), bloquear/desbloquear/liberar mesmo vencido, revendas (enviar/recolher créditos), logs (gerais/enviados/recargas), resumo.
- Vencido = expires_at passou OU cliente da Gestão com mensalidade vencida (libera sozinho ao dar baixa); keep_unlocked libera até a próxima ativação.
- PÚBLICO p/ o app da TV Box: GET /api/launcher/{company_id}/device/{codigo} → status unknown|inactive|active|expired|blocked + layout com URLs públicas /api/launcher/{company}/img/{file_id}; vencido traz mensagem + pix.
- Frontend /launcher-box: abas Página inicial, Gerenciar launcher (layouts com prévia da TV, apps, banners, fundos), Dispositivos/clientes, Revendas e créditos, Logs. Testado: iteration_35 (backend 15/15; bug de toast corrigido).
- Pendente: aplicativo Android da TV Box (consumir o endpoint público); temas, gavetas, links, packs de fundo.
- Sigma Reseller API oficial (2026-12, doc do painel Azonix): base {url}/api/reseller-api/v1, Bearer token (escopos me.read, customers.read, customers.renew). /me → creditsBalance; GET /customers/by-username/{u}; POST /customers/{id}/renew. API NÃO tem bloquear/desbloquear: com token usa API p/ saldo+renovar; bloquear/desbloquear usa login do painel (CAP) se usuário+senha preenchidos; sem senha o cron não tenta bloquear.

## 2026-12 — Ajustes (revendas, cadastro, loader, chat)
- Mensalidades das revendas (/empresas): botão "Dar baixa" manual (POST /admin/companies/reseller-invoices/{id}/pay) → paga (paid_manually), reativa se suspensa, avisa a revenda no WhatsApp.
- Cadastro do cliente: listas (Servidor, Plano, Forma de pagamento, Dispositivo, Aplicativo, Captação) viraram combobox com pesquisa (ListSelect); custo do plano sempre visível (dica sem plano; opções mostram "custo R$").
- Loader de página: "P" do logo girando (/pz-logo-p.png) no index.html e no Protected.
- Vencimento da ficha chega ao chat ao vivo: notify_client_chats casa chave do chat (55+DDD sem 9º dígito) e é chamado também ao criar cliente.
- Chat sem ficha (ex.: empresas de revendas): botão "Gestão +" cria a ficha já com nome e telefone. Testado: iteration_36.
- Lucro por plano (Financeiro): + Margem %, Lucro previsto (valor dos planos ativos − custo) e aviso "sem custo cadastrado".
- Fix 2026-12: custo do plano agora entra no Lucro mesmo quando o cliente tem "Custo total" 0/vazio (antes o 0 do cliente anulava o custo do plano); PUT /plan-costs mescla por plano (não apaga os outros). lb_wallet entrou em KEYED (carteira da Launcher por empresa).
- Financeiro > Lucro por plano: card "Custo dos planos" (PlanCostsEditor) edita o custo de todos os planos da lista e salva junto; tabela recarrega.

## 2026-12 — Assinar agora com PIX (aprovação automática)
- "Assinar agora" (TrialBanner, SubscriptionBlocked, /assinatura) abre SubscribeDialog: PIX (1 mês) ou Cartão (assinatura Mercado Pago).
- POST /api/signup/company/{cid}/pix → pagamento PIX no Mercado Pago da conta certa (revenda: conta própria, notification_url ?rev=) com QR + copia-e-cola (30 min). GET /api/signup/company/{cid}/pix/{pid} (polling 5s) aplica o pagamento se o webhook atrasar.
- sync_payment: PIX aprovado (sem preapproval) soma 30 dias em pix_paid_until (idempotente por pix_paid_ids) e ativa. trial_over() bloqueia quando pix_paid_until passa e não há cartão.
- 2026-12: Botão "Dar baixa mensalidade" em cada revenda (Empresas assinantes). POST /api/admin/companies/{cid}/reseller-pay-month: paga a mensalidade em aberto mais antiga (reativa se suspensa) ou cria/paga a do mês atual se ainda não gerada.
- 2026-12: Desfazer baixa manual: POST /api/admin/companies/reseller-invoices/{iid}/unpay (só paid_manually) volta para em aberto, limpa suspended_at para a regra de 15 dias valer de novo. Botão 'Desfazer baixa' em Mensalidades das revendas.
- 2026-12: Editar cliente: voltar o vencimento para a data de uma mensalidade já paga desfaz essa baixa (receivable cancelled + undone_payment, histórico 'Baixa desfeita'). PUT /gestao/clients/{id}?loaded_due= distingue formulário desatualizado (mantém data nova) de correção intencional.
- 2026-12: Botão 'Desfazer baixa' (UndoPayButton) em Financeiro > Contas > Pagas e em 'Últimas baixas' no detalhe do cliente. POST /api/gestao/receivables/{id}/undo: reabre a parcela; se mensalidade, cancela a cobrança aberta seguinte e volta o vencimento do cliente.
- 2026-12: Comprovante anexado na baixa (POST /gestao/receivables/{id}/proof, foto/PDF ≤15MB, Object Storage) — PayDialog, chat Gestão, Pagas e Últimas baixas; desfazer baixa remove o comprovante.
- 2026-12: Financeiro > Envios (GET /gestao/send-log): log de todas as mensagens automáticas (lembretes, cobrança em massa, comprovantes, recibos, orçamentos, resumo diário) com status ao vivo.
- 2026-12: Gráfico da Gestão com Mensalidades recebidas e cancelamentos de clientes; Caixa mostra "Recebido no período (todas as formas)"; preço do plano por telas (GET/PUT /gestao/plan-prices) preenche Valor; Data de cadastro = hoje no novo cliente.
- 2026-12: Lembretes automáticos com 'Tempo entre um envio e outro' (reminder_interval_s, 5–600s, padrão 20s); envio manual roda em segundo plano. due_by_client ignora parcelas sem client_id.
- 2026-12: Barra de progresso dos lembretes (gestao_reminder_runs; GET /api/gestao/reminders/progress) com enviados/falhas/pulados e tempo restante, atualiza a cada 3s.
- 2026-12: Comprovante abre em visualizador interno com Fechar (ProofViewer); no chat, após a baixa aparece o comprovante salvo ou "Anexar comprovante".
- 2026-12: Lembretes: Pausar/Continuar/Cancelar (POST /api/gestao/reminders/progress/{pause|resume|cancel}).
- 2026-12: Preço por telas até 5; quantidade de itens/parcelas editável; botões copiar Mac/Device key (ficha e formulário); popovers com scroll do mouse/toque (ui/popover.jsx).
- 2026-12: Indicação: desconto entra para quem indicou assim que o indicado é salvo (credit_referrer on_signup), também ao preencher depois.
- 2026-12: Banner em massa: grupo "Todos os clientes ativos (promoção)" (_active_clients, fila em segundo plano _promo_queue, chats novos criados como resolvidos e sem responsável, log em Envios).
- 2026-12: Promoção em massa (Gestão > Clientes, botão 'Promoção em massa'): texto + até 5 arquivos (imagem/banner, vídeo, PDF, áudio), filtros da lista, intervalo, agendamento, progresso; POST /gestao/charge-bulk kind=promo files=[ids]; log 'Promoção em massa' em Envios.
- 2026-12: Cobrança em massa sem trava diária: pode reenviar quantas vezes precisar (switch removido; done_today só informativo).
- 2026-12: Contador nos filtros de vencimento (GET /api/gestao/due-counts) e Modelos de promoção (GET/POST/DELETE /api/gestao/promo-templates) no diálogo de Promoção em massa.
- 2026-12: Catálogo de Apps no chat (botão Apps ao lado do status): logo, códigos Downloader/NTDown, APK (upload em partes), link e observações; Enviar manda logo+legenda e o APK (opcional). /api/app-catalog CRUD, /app-catalog/file, /conversations/{id}/send-app/{aid}.
- 2026-12: Apps no chat: botões Downloader / NTDown / Link / APK (todos ligados; atendente desliga o que não quer enviar).
- 2026-12-20: Instalador VPS: etapa 'Preparando o servidor' mais robusta (confere disco, baixa imagem base com novas tentativas 30/60s, build com --progress=plain, fallback sem BuildKit) e envia as últimas 30 linhas do erro ao painel (StageIn.detail, mostrado em Instalações). av 18.1.1. Pacote 2026.12.20-0100 gerado.
- 2026-12-20: RCA instalação VPS: neonize download() salva a lib e dá segfault ao sair do Python (exit 139) -> build falhava. backend.Dockerfile agora ignora o código de saída e confere o .so. Pacote 2026.12.20-0156.
- 2026-12-20: RCA site VPS sem HTTPS: domínio salvo com caractere invisível \x16 (Ctrl+V no terminal) -> Let's Encrypt recusava. Instalador limpa/valida domínio (limpar_dominio/dominio_ok), corrige .env salvo e aceita DOMAIN=novo na reexecução. Pacote 2026.12.20-0247.
- 2026-12-20: Trocar domínio pelo painel (Versões e clientes): POST /api/releases/admin/codes/{id}/change-domain; VPS consulta GET /api/releases/command a cada 5 min (comandos.sh + pulsezoom-comandos.timer, instalado também pelo atualizar.sh), confere DNS, troca .env, recria web/backend e responde em /command-result. Pacote 2026.12.20-0257.
- 2026-12-20: Backup diário agora inclui fotos e PDFs (conteúdo embutido), todos os clientes da Gestão, mídias, indicações e catálogo de apps; restauração por streaming recoloca arquivos que faltam.
- 2026-12-20: Reagendar no chat até/após o próximo vencimento soma as mensalidades (carried_cents na cobrança aberta, vencimento avança 1 ciclo); reagendar dias sem mudança.
- 2026-12-20 (lote): Aviso de falha de instalação no WhatsApp (releases.ALERT_HOOK); Reiniciar/Reinstalar VPS pelo painel (install_codes.command, comandos.sh actions); "Sistema completo" por código (code.full -> heartbeat -> edition.FULL na VPS libera Versões/Empresas, Mercado Pago da plataforma em /empresas, pacote publicado em ./publicar); app catalog lembra itens (last_parts); backup: APKs sempre, vídeos/áudios opcional, partes de 8MB, restauração em segundo plano, upload até 50GB (uploads purpose=backup), cópia no Google Drive (GOOGLEDRIVE_CONNECTION_ID, só Empresa 1 hospedada), aviso WhatsApp do backup diário; desfazer reagendamento (plan.combined_stack, /billing/uncombine); filtro "Mensalidades somadas"; pausa de mensagens recua junto com o reagendamento (info.mute_by_reschedule). Pacote 2026.12.20-1707.
- 2026-12-20: Indicação cobrindo a mensalidade inteira dá baixa automática (pay_with_credit, método Indicação, R$0 no caixa); crédito salvo também é usado na cobrança aberta.
- 2026-12-20: Aviso da indicação no WhatsApp (send_referral_thanks, texto editável em Indicação automática, registrado em Envios).
- 2026-12-20: Empresas: 'Dar baixa mensalidade' agora é da assinatura da empresa (encerra teste, +30 dias, desfazer); taxa da revenda virou 'Baixa taxa revenda'.
- 2026-12-21: Botão 'Atualizar agora' por VPS (action update -> auto-atualizar.sh). Pacote 2026.12.21-0213.
- 2026-12-21: Foto de perfil por atendente (POST/DELETE /api/me/photo, recorte 320x320, GET público /api/users/photo/{id}); diálogo 'Meu perfil' ao tocar no avatar.
- 2026-12-21: Launcher Box Fase 1 (launcher.py reescrito): mesmo painel para dono (/api/launcher) e revendas/sub-revendas com login próprio (/api/launcher-r, X-LB-Token); layouts (3 principais + 10 secundários, liberar após vencer, copiar, notificar), apps (APK automático via pyaxmlparser com upload em partes, manual, por pacote), gavetas, links, banners, fundos, temas, planos; dispositivos (cadastro gasta crédito, licença + vencimento, ações, logs, renovar em massa); créditos (lançar, enviar/deduzir, compra Pix MP); notificações; logs paginados; configurações (perfil, MP/Asaas mascarados, avisos WhatsApp, branding) + admin (limites, preços, validade, download, tutoriais, projeto Android). Tela da TV /tv/{empresa} (controle remoto, vencimento, Pix QR + RECARREGAR). Portal /revenda-tv. Projeto Android em backend/launcher_android (baixável no painel). Testes: iteration_43/44.

## 2026-12-21 — Correção WhatsApp sem QR
- Causa: WhatsApp rejeitava a biblioteca antiga (Client outdated 405, neonize 0.10.0).
- Correção: neonize atualizado para 0.13.0 (backend e installer requirements). QR volta a ser gerado no preview.
- Pacote instalador 2026.12.21-2315 gerado.
- 2026-12-21: neonize 0.13 tornou client.is_connected assíncrono -> corrigido (await) em _socket_dead/_client_alive. start() só abre socket se for dono do lease (fencing testado). Fila de envio espera 30s após conectar e envia 1 msg/s (evitar bloqueio do WhatsApp após parear). Logs de posse agora mostram pod e empresa. Produção: 401 "logged out from another device" ~50s após parear; RCA do deployer apontou 2 réplicas, mas lease verificado correto no preview.

## 2026-12-22 — Launcher Box Fase 2
- Instalar/atualizar apps na TV Box: app Android 1.1.0 (versionCode 2) usa PackageInstaller (Android 5–14) com retorno para a tela (window.__pzInstallDone); selos Baixar/Atualizar por versionCode (APK lido pelo painel) ou versionName; botão Instalar/atualizar todos (fila); pedido de permissão de instalar apps. A TV envia ao painel versão da launcher, Android, modelo e apps (POST /{empresa}/device/{codigo}/report → linha no dispositivo).
- Launcher se atualiza sozinha: Administração > Atualização automática (upload do APK em partes, versionCode, notas); público GET /{empresa}/launcher-update; app checa ao abrir e a cada 6h.
- Pagamento na TV por revenda (billing.tv_mode auto|pix_key|both): Pix estático BR Code (CRC16 validado, chave normalizada, cidade no perfil) + baixa manual (ação paid → confirm_payment, sem gastar crédito); Pix automático continua MP/Asaas.
- Compra de créditos pelo Asaas (admin buy_asaas, chave Asaas do painel principal; CPF/CNPJ; fatura Pix/boleto; status por consulta). /me retorna buy_providers.
- Testes: iteration_45 (backend 16/18 → 2 falhas de 500 corrigidas, frontend 100
## 2026-12-22 — Launcher Box Fase 2
- Instalar/atualizar apps na TV Box: app Android 1.1.0 (versionCode 2) usa PackageInstaller (Android 5–14) com retorno para a tela (window.__pzInstallDone); selos Baixar/Atualizar por versionCode ou versionName; botão Instalar/atualizar todos (fila); pedido de permissão. A TV envia ao painel versão da launcher, Android, modelo e apps (POST /{empresa}/device/{codigo}/report).
- Launcher se atualiza sozinha: Administração > Atualização automática (upload do APK, versionCode, notas); público GET /{empresa}/launcher-update; app checa ao abrir e a cada 6h.
- Pagamento na TV por revenda (billing.tv_mode auto|pix_key|both): Pix estático BR Code (CRC16 validado, chave normalizada, cidade no perfil) + baixa manual (ação paid, sem gastar crédito).
- Compra de créditos pelo Asaas (admin buy_asaas, chave Asaas do painel principal; CPF/CNPJ; fatura Pix/boleto). /me retorna buy_providers.
- Testes: iteration_45 (frontend 100%; 500s de entrada inválida corrigidos e demais apontamentos corrigidos). Pacote 2026.12.22-0019.
- Pendente: compilar/assinar o APK no Android Studio e testar em TV Android 11–14; pagamentos reais MP/Asaas sem chaves no preview.
- 2026-12-22: Apps obrigatórios: layouts.required_ids (até 13, campo "Apps obrigatórios" no passo Apps); device_config marca required; a TV (com o app Android) instala/atualiza sozinha os obrigatórios que faltam ou estão desatualizados, em fila, só com a tela visível, no máximo 1 tentativa por app por hora. Primeira instalação de app novo ainda mostra a confirmação do Android (instalação 100% silenciosa só como app de sistema/dono do dispositivo). Verificado com ponte falsa no navegador (só o obrigatório foi instalado).
- 2026-12-22: Novo assistente "Adicionar aplicativo" (components/launcher/ApkWizard.jsx) igual ao vídeo do usuário: botões ADD APK AUTOMÁTICO / ADD APK MANUAL / ADD PACOTE em Aplicativos; etapas 1 Arquivo APK (ATENÇÃO, escolher apk, upload em partes com %, 4 etapas com check), 2 Dados (DICA, nome/versão editáveis, ícone extraído, usar ícone SIM/NÃO com envio de outro), 3 Conclusão (resumo, SIM salva / NÃO volta). Testado com F-Droid.apk real (nome, versão 2.0.3, código 2000053, pacote e ícone extraídos e salvos).
- 2026-12-22: Trocar APK (botão em cada app; mesmo assistente; PUT mantém layouts, mostra versão anterior e avisa pacote diferente) e Adicionar por link (POST /launcher/apk-link e /launcher-r/apk-link: baixa até 500 MB, converte links Google Drive/Dropbox, bloqueia IPs internos a cada redirecionamento, exige arquivo PK/APK). Testado E2E com https://f-droid.org/F-Droid.apk.
- 2026-12-22: Painel Launcher redesenhado no padrão do protótipo do usuário, em página própria /launcher (menu Launcher Box leva direto; /launcher-box redireciona): cabeçalho Painel/Tela da TV Box, menu lateral (Página inicial, Gerenciar launcher com sub-abas, clientes, revendas, notificações, 4 logs, Configurações, Baixar Launcher, Senha padrão, Vídeos tutoriais, Tema escuro/claro em html.lb-light), menu recolhível no celular. Configurações em abas: Perfil (Dados atuais, campo em branco = manter, tipo de pix, nova senha da revenda), Cobranças (cartões Pix direto/Mercado Pago/Asaas → tv_mode, Public Key MP, webhooks /launcher/{empresa}/pixasaas_notificar e /mp_notificar que reconsultam o provedor), API do WhatsApp (status/número, rejeitar chamadas com texto ≥16, avisos), Personalizar, Administração (+ validade do branding). Testes iteration_46 (14/14 backend, frontend ~95%; 5 bugs baixos corrigidos).
- 2026-12-22: Criar créditos (admin): diálogo CreateCredits (1 ANO/2 ANOS, adicionar/remover, quantidade) no botão "Criar" dos cards de crédito da Página inicial e em Gerenciar revendas > Criar créditos (substitui os prompts). Removidos cards duplicados de saldo em Revendas.
- 2026-12-22: App Android 1.2.0 (versionCode 3): BootReceiver (BOOT_COMPLETED/QUICKBOOT) abre a launcher ao ligar (Android 10+ com "Sobrepor a outros apps" ou acessibilidade); HomeService (acessibilidade) traz a launcher de volta quando a tela inicial original abre (TVs que não deixam trocar, ex. Google TV); ponte homeStatus/askDefaultHome (RoleManager ROLE_HOME ou HOME_SETTINGS)/askOverlay/askAccessibility; a tela da TV mostra "Configure a launcher nesta TV Box" com os botões que faltam. Inspirado nas funções do APK com.rightside.launcher enviado pelo usuário, sem copiar código/arte.
- 2026-12-22: Trocar dispositivo: diálogo (ID antigo, ID novo, nome, aviso da letra O, sugestões de TV Boxes aguardando ativação nas últimas 24h via GET /launcher/waiting-devices — device_config registra IDs desconhecidos em lb_waiting); ação swap guarda histórico swaps, limpa box/last_seen, recarrega a TV e não gasta crédito.
- 2026-12-22: Documento + protótipo v2 (aprovado: teste 1x/aparelho 24h, login de cliente ver plano/pagar, banners provisórios). ENTREGUE 1ª versão: tela azul de ativação (código grande, QR, logo, Liberar teste, Tentar novamente; offline com aviso; navegador gera código sem O e guarda; cfg guardado para uso sem internet; app Android guarda o ID e abre assets/offline.html com QR local qrcodegen MIT), POST /launcher/{empresa}/device/{codigo}/trial (lb_trials 1x, trial_until exato, layout Padrao do dono, conversão ao ativar mantém layout), painel: caixa "Launcher bloqueada esperando ativação" com códigos (ocultar), ADD DISPOSITIVO preenchido, selo TESTE, admin: Liberar teste on/off + horas, botão Instalar dados padrão (POST /launcher/seed-default: 6 apps+YouTube/PremiumTube, 4 banners gerados, 4 planos, layout Padrao com banner à direita), banners giram a cada 5 s, banner_pos "right". iteration_47: backend 100%, frontend 100%; ajustes aplicados.
- PENDENTE do documento v2 (próximas entregas): pacotes de planos de fundo; tipos de plano 2/3 anos/TESTE + tela de confirmação; prévia do tema + cartão extra; filtros/ordem na lista de clientes; anotações por cliente; dados do aparelho (ativação/validade); API Externa (chave revogável); fila de envios do WhatsApp; rodapé com marca/Termos; login de cliente (ver plano/vencimento e pagar); telas da TV do protótipo (licença ativa etc. revisar); remapear botões sem root e botões Apps/Setup MXQ; ícones/pacotes/APKs reais dos apps (dono envia).
- 2026-12-22: Itens 4/5/6 do documento v2 entregues: pacotes de planos de fundo (kind bgpack, mín. 2, só itens do painel, TV troca a cada 30 s); planos 2 ANOS/3 ANOS/TESTE + confirmação antes de salvar (FormDialog confirmText); prévia do tema com card extra; filtros/ordem de clientes (state/sort); anotações por cliente (lb_notes, busca, 10/página, exclusão lógica); Dados do aparelho; senha do cliente (client_pw_hash) + portal /cliente?empresa= (login código+senha, só falhas contam no limite, ver plano/vencimento/pagamentos e pagar; não marca TV online); API Externa (chave pzl_ só hash, gerar/revogar, X-API-Key, GET ext/devices/{codigo}, POST .../renew, 120/min); fila de envios do WhatsApp (lb_wa_log); rodapé © marca + Termos de uso (admin.terms); botões do controle (admin.keymap → TV → app Android 1.3.0 HomeService.onKeyEvent: cores/GUIA/TV abrem app, APPS/SETUP pedem senha via __pzGuard). Menu do dispositivo com DropdownMenu modal={false} (corrige clique travado após fechar diálogo). iteration_48: backend 22/22; bug do seletor de fundos corrigido.

## 2026-12-23
- WhatsApp drops in prod (deployer RCA): no split-brain/OOM; phone-side 403 "primary device logged out" (re-pair) + transient 503/515 auto-reconnects.
- Backups: prod large (~200MB) uploads failed (SSL EOF/500 at objstore). Now uploaded in 32MB parts with retries (backups.py _upload_parts/open_backup); stuck "running" backups auto-marked failed after 30 min. Verified 240MB backup in 8 parts + download.
- Reminders: chat reschedule date is now the base for "today"/custom offset reminders (gestao_docs.due_by_client).
- Chat "Atrasados" filter sorted oldest due first.
- Chat Gestão card: "Enviar fatura" (all open charges) + "Convidar p/ indicar" (template in Indicação automática, invite_text).
- Gestão dashboard: monthly new-clients goal (PUT /api/gestao/new-clients-goal).
- Earlier: referral badge, screens warning, attendant photos, team ranking + Atendente do mês, chart new clients/cancellations.
- Tests: iteration_49, iteration_50 passed (minor issues fixed).
