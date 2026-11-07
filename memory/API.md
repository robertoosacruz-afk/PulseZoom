# Pulse Zoom — Referência da API

Base: `https://pulsezoom.online/api` (preview: `REACT_APP_BACKEND_URL/api`). Todas as respostas são JSON. Datas são texto ISO 8601 (UTC).

## 1. Como funciona o login

1. O login é gerenciado pela Emergent (Clerk), só com **e-mail e senha** (mínimo 15 caracteres), com verificação do e-mail por código.
2. O frontend chama `GET /api/clerk/config` → `{enabled, publishable_key, proxy_url}` e inicia o Clerk. Em produção o tráfego do Clerk passa por `/api/__clerk/*` (mesmo domínio).
3. As telas `/sign-in` e `/sign-up` (componentes do Clerk) fazem o login e criam uma sessão.
4. Em toda chamada, o frontend envia `Authorization: Bearer <token da sessão>` (`window.Clerk.session.getToken()`, válido por cerca de 60s e renovado automaticamente). Imagens e arquivos usam o cookie `__session` do mesmo domínio.
5. O backend valida o token (assinatura RS256 pelas chaves JWKS do Clerk) → `user_id` do Clerk.
6. No primeiro acesso, o backend busca o e-mail verificado no Clerk e:
   - se já existe um usuário com esse e-mail (antigo ou pré-cadastrado pelo admin) → vincula a ele (mesmo `id`, conversas preservadas);
   - se não existe → cria com `status: "pending"`, `role: "member"`;
   - se o e-mail está em `ADMIN_EMAIL` → `role: "admin"`, `status: "approved"`.
7. Níveis de acesso:
   - **logado** (qualquer status): só `/auth/me`;
   - **aprovado** (`status: approved`): todas as rotas normais. Pendente → 403 "Cadastro aguardando aprovação do administrador"; bloqueado → 403 "Acesso bloqueado pelo administrador";
   - **admin**: rotas `/admin/*` (senão 403 "Apenas administradores").
8. Erros de autenticação: 401 `{"detail": "Not signed in" | "Invalid or expired session"}`.
9. Sair: `Clerk.signOut()` no frontend (não existe rota de logout no backend).

## 2. Objetos

**User** `{id, email, name, picture, presence, available, role: "admin"|"member", status: "approved"|"pending"|"blocked", invited}`

**Conversation** `{id, customer_name, customer_phone, customer_avatar, customer_jid?, status: "open"|"in_progress"|"pending"|"resolved", assigned_to, assigned_to_name, tags[], last_message, last_message_at, last_from, unread, created_at, pending_note?, pending_by_name?, pending_at?, resolved_at?}`

**Message** `{id, conversation_id, author: "customer"|"attendant"|"note"|"bot"|"system", author_id, author_name, text, attachment?, delivery: "local"|"queued"|"sent"|"failed", created_at}`

**Attachment** `{file_id, filename, content_type, size, kind: "image"|"video"|"audio"|"document"}`. Para baixar: `GET /api/media/{file_id}`

**Contact** `{id, name, phone, phone_key, device, app, mac, key, client_type: "P2P"|"IPTV"|null, has_cell_point, notes, source, created_at, updated_at}`

**Server** `{id, name, panel_url, login, password, dns1, dns2, apk_url, ntdown, downloader, created_at, updated_at?}`

## 3. Rotas

### Autenticação e equipe
| Método | Rota | Acesso | Corpo / Parâmetros | Resposta |
|---|---|---|---|---|
| GET | /clerk/config | público | — | `{enabled, publishable_key, proxy_url}` |
| GET | /auth/me | logado | — | User |
| GET | /team | aprovado | — | User[] (aprovados, sem pré-cadastros) |
| POST | /me/availability | aprovado | `{available: bool}` | User |
| GET | /admin/users | admin | — | User[] (todos) |
| POST | /admin/users | admin | `{name, email, role}` | User (pré-cadastro `invited: true`) |
| PUT | /admin/users/{id} | admin | `{name}` | User |
| POST | /admin/users/{id}/status | admin | `{status: approved\|pending\|blocked}` | User |
| POST | /admin/users/{id}/role | admin | `{role: admin\|member}` | User |
| DELETE | /admin/users/{id} | admin | — | `{ok}`. Libera as conversas abertas dele; 400 se for você mesmo; 409 se for o último admin |

### WhatsApp
| Método | Rota | Corpo | Resposta |
|---|---|---|---|
| GET | /whatsapp/connection | — | `{status: disconnected\|connecting\|waiting_qr\|connected\|reconnecting, paired, phone, device, backup_at, updated_at, heartbeat_at, qr_image (data URI PNG ou null)}` |
| POST | /whatsapp/start | — | `{ok}` (gera o QR / conecta) |
| POST | /whatsapp/logout | — | `{ok}` (desconecta o número) |

### Conversas e mensagens
| Método | Rota | Corpo / Parâmetros | Resposta |
|---|---|---|---|
| GET | /conversations | `?status=all\|open\|in_progress\|pending\|resolved&assigned=all\|me\|unassigned\|<user_id>&search=` | Conversation[] (até 200, mais recentes primeiro) |
| GET | /conversations/{id} | — | Conversation (zera `unread`) |
| GET | /conversations/{id}/messages | — | Message[] (até 500, em ordem cronológica) |
| POST | /conversations/{id}/messages | `{text, kind: "message"\|"note"}` | Message (`delivery: queued` → enviada pelo WhatsApp) |
| POST | /conversations/{id}/attachments | multipart: `file`, `caption` (até 2 GB) | Message com `attachment` |
| GET | /media/{file_id} | — | o arquivo (stream) |
| POST | /conversations/{id}/assign | `{user_id \| null}` | `{ok}` |
| POST | /conversations/{id}/status | `{status, note}` (`note` obrigatória, mín. 3 caracteres, quando `pending`) | `{ok}` |
| POST | /conversations/{id}/tags | `{tag}` | `{ok}` |
| DELETE | /conversations/{id}/tags/{tag} | — | `{ok}` |
| POST | /conversations/simulate | `{text, customer_name?, customer_phone?, conversation_id?}` | `{conversation_id, auto_reply, assigned_to_name}` (teste) |

### Configurações, respostas rápidas, IA, métricas
| Método | Rota | Corpo | Resposta |
|---|---|---|---|
| GET | /settings | — | `{distribution:{enabled, mode: least_busy\|round_robin}, business_hours:{enabled, timezone, days:[{day 0-6, open, start "HH:MM", end}], message}, calls:{block, message}}` |
| PUT | /settings | mesmo objeto completo | settings |
| GET | /quick-replies | — | `[{id, shortcut, title, content, category, created_at}]` |
| POST | /quick-replies | `{shortcut, title, content, category}` | quick reply |
| DELETE | /quick-replies/{id} | — | `{ok}` |
| POST | /ai/suggest | `{conversation_id, tone: Profissional\|Empático\|Direto e Objetivo\|Foco em Vendas}` | `{suggestions: [3 textos]}` |
| GET | /metrics/overview | — | `{total, open, in_progress, pending, resolved, resolution_rate, avg_first_response_min, by_agent:[{name,count}], pending_by_agent:[{id,name,count}], peak_hours:[{hour,count}]}` |

### Clientes (agenda)
| Método | Rota | Corpo / Parâmetros | Resposta |
|---|---|---|---|
| GET | /contacts | `?search=&client_type=P2P\|IPTV&page=1&limit=50 (máx. 200)` | `{items: Contact[], total, page, limit}` |
| GET | /contacts/by-phone | `?phone=` | Contact ou null |
| POST | /contacts | `{name, phone, device, app, mac, key, client_type, has_cell_point, notes}` | Contact (409 se o telefone já existe) |
| PUT | /contacts/{id} | mesmo corpo | Contact |
| DELETE | /contacts/{id} | — | `{ok}` |
| POST | /contacts/import | multipart `file` (.vcf/.csv, até 20 MB) | `{created, existing, invalid, total}` |
| POST | /contacts/import-whatsapp | — | job `{id, status: queued\|running\|done\|failed, created_at}` (roda em segundo plano no servidor dono do WhatsApp; 409 se não pareado) |
| GET | /contacts/import-whatsapp/latest | — | último job `{id, status, result?: {created, existing, invalid, total}, error?, created_at, started_at?, finished_at?}` ou null |

### Servidores
| Método | Rota | Corpo | Resposta |
|---|---|---|---|
| GET | /servers | — | Server[] (ordenados por nome) |
| POST | /servers | `{name*, panel_url, login, password, dns1, dns2, apk_url, ntdown, downloader}` | Server |
| PUT | /servers/{id} | mesmo corpo | Server |
| DELETE | /servers/{id} | — | `{ok}` |

### Outras
| GET | / | público | `{service: "Pulse Zoom API", version}` |

## 4. Erros comuns
`401` não logado ou sessão expirada · `403` pendente, bloqueado ou não é admin · `404` não encontrado · `409` conflito (duplicado, último admin) · `413` arquivo grande demais · `422` dados inválidos (`detail` traz o campo) · `502` falha da IA · `503` serviço de login indisponível.
