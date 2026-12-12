# Pulse Zoom online — plano técnico das Fases 2 e 3 (multi-empresa)

Contexto: a Fase 1 está pronta (saas.py, coleção `companies`, Mercado Pago). O usuário aprovou: mesmo endereço para todos e o login leva à empresa; a loja atual vira a "Empresa 1" sem perder dados; plano único de R$ 50/mês.

## Fase 2: dados separados por empresa
1. **Modelo**
   - `users.company_id` (obrigatório) e `companies._id`.
   - Migração única e idempotente na inicialização: cria a empresa `company_1` ("Empresa 1", dona = ADMIN_EMAIL, status `owner`). Faz `update_many({"company_id": {"$exists": False}}, {"$set": {"company_id": "company_1"}})` em TODAS as coleções de dados: conversations, messages, contacts, quick_replies, tags, notes, settings (passa a ter `_id` = `"{company_id}"`, ou chave por empresa), servers, links, lessons, banners, broadcasts, stickers, files, gestao_* (clients, products, sales, receivables, quotes, expenses, cash, imports, bulk), response_waits, presence, backups, outage_rounds, billing.
2. **Dependência de escopo**
   - `tenant_user` = approved_user + `company_id`.
   - Helper `scoped(q, user)` que soma `{"company_id": user["company_id"]}`, e toda inserção grava `company_id`.
   - Passar por todos os endpoints de server.py, gestao*.py, contacts.py, billing.py, banners.py, stickers.py, lessons.py, links.py, backups.py e automation.py, com grep de `db.` arquivo por arquivo.
   - Índices únicos passam a incluir `company_id`: customer_jid, phone_key e doc_key/phone_key da Gestão.
3. **Configurações por empresa:** get_settings(company_id) e settings da Gestão por empresa. Branding opcional por empresa.
4. **Cadastro → espaço**
   - Quando o webhook confirma `authorized` (trial ou active), cria o espaço da empresa; o 1º login (Clerk) com o e-mail do responsável vira admin dessa empresa.
   - Atendentes convidados herdam o `company_id` de quem convidou.
   - Empresa `suspended` ou `cancelled`: 402 na API, com tela "Assinatura suspensa" e link para regularizar.
5. **Super-admin (dono do Pulse Zoom):** usuários da `company_1` com role admin veem /empresas, /versoes e podem entrar como uma empresa para dar suporte.
6. **Crons** (lembretes, backup, cobranças de plano, provisões): rodar por empresa.
7. **Testes obrigatórios:** duas empresas e nenhuma vê nada da outra (lista, busca, by-phone, mídia /api/media, eventos SSE, métricas, exportações). Usar a skill `backend-authorization`.

## Fase 3: um WhatsApp para cada empresa
- wa_bridge.py hoje tem um cliente neonize único, com lease em `wa_lease`, sessão em WA_SESSION_DB e snapshot no storage. Passa a ser um gerenciador com dicionário `company_id → bridge`:
  - sessão em `data/wa/{company_id}.db`, com snapshot por empresa no storage;
  - lease por empresa (`wa_lease._id = company_id`);
  - `wa_outbox` e `wa_commands` com company_id;
  - eventos recebidos levam o company_id da bridge para o ingest;
  - QR e estado (wa_connection) por empresa.
- Limite de memória: cerca de 40–60 MB por número. Monitorar e definir um teto de empresas por réplica.
- A Conexão (QRConnection.jsx) usa o company_id do usuário. Empresa suspensa: desconecta a bridge.

## Ordem sugerida
Fase 2 em sub-etapas testáveis:
1. migração e campo company_id;
2. escopo em conversas e mensagens;
3. escopo em clientes, respostas, servidores, links, aulas, banners e figurinhas;
4. escopo na Gestão;
5. configurações, crons, métricas e backups;
6. ligação com o cadastro (Clerk + webhook) e o bloqueio por status.

Testing agent ao fim de cada sub-etapa, com 2 empresas de teste. Depois disso, a Fase 3.
