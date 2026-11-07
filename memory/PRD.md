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

## Backlog
- P0: Bridge real WhatsApp (whatsapp-web.js/Baileys) em Node chamando /api/conversations/simulate e enviando mensagens de saída
- P1: Envio de mídia/anexos; tempo real via WebSocket; painel de detalhes do cliente
- P2: Distribuição automática (round-robin), horário de atendimento, pesquisa de satisfação
