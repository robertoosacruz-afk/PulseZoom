// Tutorial do sistema para a equipe. ATUALIZE ESTE ARQUIVO A CADA NOVO RECURSO (data em `updated` mostra o selo "Novo").
export const TUTORIAL_UPDATED = "2026-12-10";

export const CHAPTERS = [
  {
    id: "inicio", title: "Primeiros passos", icon: "Rocket",
    sections: [
      { id: "acesso", title: "Entrar no sistema", updated: "2026-06-01", steps: [
        "Acesse o endereço do sistema e entre com seu e-mail e senha (ou Google, se estiver liberado).",
        "No primeiro acesso, sua conta fica \"em análise\" até um administrador aprovar em Equipe.",
        "Se o administrador já cadastrou você, use \"Cadastre-se\" com o mesmo e-mail e crie sua senha.",
      ], tips: ["Instale como aplicativo: no menu lateral toque em \"Instalar app\" (Chrome no celular ou no computador)."] },
      { id: "menu", title: "Menu lateral e disponibilidade", updated: "2026-12-10", steps: [
        "O menu da esquerda leva a todas as telas: Atendimentos, Gestão, Clientes, Conexão, Respostas, Métricas, Equipe, Configurações, Servidores, Links úteis, Treinamentos, Tutorial e Banners.",
        "A chave \"Disponível\" diz se você recebe conversas novas pela distribuição automática. Desligue ao sair do turno.",
        "Toque no seu nome / \"WhatsApp: …\" para mudar o nome que aparece para o cliente nas suas mensagens.",
        "\"Meta do dia\" mostra o seu progresso nas metas de atendimento (veja o capítulo Velocidade de atendimento).",
      ] },
      { id: "faixas", title: "Avisos no topo da tela", updated: "2026-12-08", steps: [
        "Faixa amarela \"WhatsApp reconectando…\": a conexão caiu e o sistema está voltando sozinho. As mensagens ficam na fila e saem quando reconectar.",
        "Faixa de \"Aviso de problema\": alguém ligou o aviso de problema no sistema em Configurações (os clientes estão recebendo a mensagem automática).",
      ] },
    ],
  },
  {
    id: "atendimento", title: "Atendimentos (chat)", icon: "MessageSquare",
    sections: [
      { id: "lista", title: "Lista de conversas e filtros", updated: "2026-12-09", steps: [
        "Abas no topo: Todos, Meus, Não atribuídos e Grupos.",
        "Status: Aberto, Em atendimento, Pendências e Finalizadas — os números mostram quantas há em cada um.",
        "Filtro de Vencimento (amarelo): Atrasados, Reagendados, Vencem hoje e Próximos 3 dias.",
        "Use a busca para achar por nome ou telefone.",
        "Conversa em vermelho \"esperando há X min\" = cliente sem resposta além do limite. Responda essas primeiro.",
      ] },
      { id: "enviar", title: "Enviar mensagens, fotos, áudios e arquivos", updated: "2026-12-08", steps: [
        "Digite e envie normalmente. Suas mensagens saem assinadas com o seu nome.",
        "Clipe: foto/vídeo, Documento (PDF, Word, APK…) e Contato (cartão de contato).",
        "Ao anexar foto abre o editor: recortar/girar, texto, emojis, desenho, Formas (seta, círculo, quadrado e balões) e legenda. Dá para mandar várias fotos de uma vez.",
        "Microfone: grave, ouça antes e envie o áudio. Escolha o microfone se o notebook tiver mais de um.",
        "Carinha: emojis e figurinhas da equipe (pasta \"Mais usadas\" primeiro).",
        "Digite \"/\" para abrir as respostas rápidas sem sair do teclado.",
      ] },
      { id: "acoes", title: "Responder, encaminhar, editar e reagir", updated: "2026-11-28", steps: [
        "No menu da mensagem: Responder (cita a mensagem), Encaminhar (para outras conversas ou números), Reagir (emoji).",
        "Editar texto enviado: até 15 minutos. Apagar para todos: até 48 horas.",
        "Mensagem com falha mostra \"Reenviar\".",
        "Ticks: 1 cinza enviado, 2 cinza recebido, 2 azuis lido.",
      ] },
      { id: "organizar", title: "Atribuir, etiquetas, notas e pendências", updated: "2026-06-20", steps: [
        "Atribuir: escolha quem cuida da conversa.",
        "Etiquetas e notas internas ajudam a equipe; o cliente não vê as notas.",
        "Pendência: marque quando a conversa depende de algo (exige uma nota). \"Retomar atendimento\" tira da pendência.",
        "Finalize a conversa quando o atendimento acabar.",
      ] },
      { id: "ferramentas", title: "Busca, galeria, cadastro e ligação", updated: "2026-12-03", steps: [
        "Lupa no topo: procura palavras no histórico da conversa.",
        "Ícone de imagens: galeria com fotos, vídeos, PDFs e arquivos do cliente.",
        "Cadastro: abre ou cria o cadastro do cliente (dispositivo, aplicativo, MAC, tipo, vencimento…).",
        "Ligar: abre a ligação pelo WhatsApp. No celular essas opções ficam no menu \"⋮\".",
        "Faixa \"Completar cadastro\": o número chegou por ligação e precisa ser revisado.",
        "Barra de presença mostra colegas com a mesma conversa aberta ou digitando — evita responder em dobro.",
      ] },
      { id: "vencimento-chat", title: "Vencimento do cliente no chat", updated: "2026-06-25", steps: [
        "Botão Vencimento (amarelo): veja a data, marque \"Pago\" (avança 1 mês mantendo o dia) ou reagende.",
      ] },
      { id: "gestao-chat", title: "Cartão Gestão dentro do chat", updated: "2026-12-09", steps: [
        "Se o número do cliente estiver na Gestão (telefone principal ou secundário), aparece o botão Gestão no topo do chat.",
        "O cartão mostra plano, servidor, valor, vencimento, compras e valores em aberto.",
        "\"Dar baixa\": escolha a forma de pagamento e confirme. Em seguida aparece a mensagem do recibo — você pode reescrever — e \"Enviar recibo\" manda o PDF no chat.",
        "\"Abrir ficha\" leva à ficha completa e \"Lançar venda\" abre a venda já com o cliente.",
        "Quando o número é de mais de uma pessoa, escolha o nome certo no topo do cartão.",
      ] },
    ],
  },
  {
    id: "velocidade", title: "Velocidade de atendimento", icon: "Timer",
    sections: [
      { id: "alerta", title: "Alerta de espera", updated: "2026-12-09", steps: [
        "Quando um cliente fica sem resposta além do limite (padrão 5 minutos), a conversa fica vermelha e toca um alarme para toda a equipe.",
        "O aviso tem o botão \"Abrir\" que leva direto à conversa.",
        "Só para quando uma pessoa responde — mensagens automáticas não contam.",
      ], tips: ["Se o alarme não tocar, clique uma vez em qualquer lugar da tela: o navegador só libera o som depois de um toque."] },
      { id: "saudacao", title: "Saudação imediata", updated: "2026-12-09", steps: [
        "Quando ligada em Configurações, responde na hora \"Oi! Já vamos te atender.\" no início de cada contato (conversa nova, finalizada ou parada há mais de 2h).",
        "Não conta como atendimento: o alerta de espera continua até alguém responder.",
      ] },
      { id: "meta", title: "Meta do dia", updated: "2026-12-10", steps: [
        "No menu lateral, \"Meta do dia\" mostra suas metas: % de respostas rápidas, tempo médio e quantidade de atendimentos.",
        "Ao bater todas, o botão vira o selo dourado \"Meta batida!\".",
        "Em Métricas, \"Meta do dia da equipe\" mostra quem já bateu.",
      ] },
    ],
  },
  {
    id: "clientes", title: "Clientes (agenda do atendimento)", icon: "BookUser",
    sections: [
      { id: "cadastro", title: "Cadastrar e importar", updated: "2026-06-25", steps: [
        "Em Clientes: cadastre nome, telefone, dispositivo, aplicativo, MAC, key, tipo (P2P, IPTV ou os dois), pontos e vencimento.",
        "Importar agenda: arquivo .vcf/.csv ou puxar os contatos do WhatsApp conectado (não sobrescreve quem já existe).",
        "Botão \"Chamar\" abre a conversa com o cliente.",
      ] },
    ],
  },
  {
    id: "respostas", title: "Respostas rápidas", icon: "Zap",
    sections: [
      { id: "criar", title: "Criar e usar", updated: "2026-12-08", steps: [
        "Em Respostas: crie um atalho, o texto e, se quiser, até 10 fotos/PDFs (ex.: tabela de planos completa).",
        "No chat, toque em Respostas rápidas ou digite \"/\" e o atalho. Os arquivos vão juntos, e você pode tirar algum antes de enviar.",
        "O lápis no cartão edita a resposta.",
      ] },
    ],
  },
  {
    id: "gestao", title: "Gestão (vendas e financeiro)", icon: "Store",
    sections: [
      { id: "painel", title: "Painel da Gestão", updated: "2026-12-09", steps: [
        "Mostra clientes ativos, vendas do mês, a receber, vencidos, lucro real e o gráfico de 12 meses (vendas e cancelamentos).",
        "\"Aplicativos vencendo\": clientes com aplicativo vencendo nos próximos 3 dias ou já vencido (só a loja vê).",
      ] },
      { id: "g-clientes", title: "Clientes da Gestão (ficha completa)", updated: "2026-12-09", steps: [
        "Ficha com abas: Dados (inclui telefone secundário), Pagamento (servidor, plano, valor, forma de pagamento, vencimento, telas, custo, créditos, Pix) e Info (captação, indicado por, dispositivo, aplicativo, vencimento do aplicativo, MAC, device key, m3u).",
        "Servidor, Plano, Dispositivo, Aplicativo e Captação vêm de listas: use \"Editar lista\" para criar, renomear ou remover opções.",
        "\"Gerar cobrança no Financeiro\": cria a mensalidade. Ao dar baixa, o vencimento avança conforme o plano (mensal, trimestral, semestral, anual) mantendo o mesmo dia.",
        "Filtros: Plano, Servidor, Vence hoje, Vence na semana e Vencidos.",
        "Cancelar cadastro tira o cliente da contagem sem apagar. Excluir só é possível sem vendas ativas.",
      ] },
      { id: "cobranca-massa", title: "Cobrar pelo WhatsApp (filtro)", updated: "2026-12-09", steps: [
        "Com um filtro ativo em Clientes da Gestão, toque em \"Cobrar pelo WhatsApp\".",
        "Escreva a mensagem usando {nome}, {valor}, {vencimento}, {plano}, {servidor}, {pix} e {empresa}. Veja a prévia e quantos vão receber.",
        "O envio sai aos poucos (uma a cada 4–8 s) para não bloquear o número. O progresso fica visível mesmo recarregando a página, com botão Parar.",
        "Cada cliente recebe no máximo uma cobrança em massa por dia.",
      ] },
      { id: "produtos", title: "Produtos", updated: "2026-12-08", steps: [
        "Cadastre nome, preço de venda, preço de custo (mostra lucro e margem) e foto.",
      ] },
      { id: "vendas", title: "Vendas, orçamentos e recibos", updated: "2026-12-09", steps: [
        "Nova venda: escolha o cliente e os itens (com foto), a forma de pagamento e, se for o caso, o parcelamento.",
        "Assinatura: cobrança mensal sem fim, com mensalidades criadas a cada 12 meses no mesmo dia.",
        "Cada venda mostra o lucro (total menos o custo dos produtos).",
        "Recibo em PDF vai direto para o WhatsApp do cliente.",
        "Orçamentos viram venda com um toque quando o cliente aprova.",
        "Cancelar venda tira do Financeiro as parcelas ainda não pagas.",
      ] },
      { id: "financeiro", title: "Financeiro e lembretes", updated: "2026-12-08", steps: [
        "Contas a receber com filtros (a vencer, vencidas, pagas). Dê baixa informando a forma de pagamento.",
        "Lembretes automáticos por WhatsApp: vence em 3 dias, vence hoje e vencidas — cada um com seu horário.",
        "\"Prévia\" mostra como a mensagem chega e quantos clientes vão receber.",
      ] },
      { id: "caixa", title: "Caixa, despesas e lucro", updated: "2026-12-08", steps: [
        "Caixa único da loja: abra no início e feche no fim do dia.",
        "Despesas com categorias editáveis.",
        "Lucro real = vendido − custo dos produtos − despesas, com a lista de lucro por venda.",
      ] },
      { id: "importar", title: "Importar planilhas", updated: "2026-12-09", steps: [
        "Gestão → Importar backup: envie Excel/CSV de clientes, produtos, vendas ou parcelas.",
        "Confira se as colunas foram reconhecidas e confirme. Quem já existe (mesmo telefone/CPF) é atualizado.",
        "Vencimentos já passados não geram cobrança automática. Dá para desfazer a última importação.",
      ] },
    ],
  },
  {
    id: "marketing", title: "Banners, figurinhas e treinamentos", icon: "Image",
    sections: [
      { id: "banners", title: "Banners e envio em massa", updated: "2026-06-30", steps: [
        "Em Banners: adicione, edite, baixe ou envie para conversas/números, com legenda.",
        "Envio em massa para clientes atrasados e vencendo nos próximos 7 dias, com progresso, pausar e relatório (leu, recebeu, falhou).",
        "Legenda personalizada: {primeiro_nome}, {nome}, {vencimento}.",
      ] },
      { id: "figurinhas", title: "Figurinhas", updated: "2026-06-30", steps: [
        "No chat (carinha): adicione imagens, GIF ou ZIP — viram figurinhas. Use \"Organizar\" para pastas.",
      ] },
      { id: "treinamentos", title: "Treinamentos e Links úteis", updated: "2026-06-28", steps: [
        "Treinamentos: aulas com vídeo, texto e PDF criadas pela equipe.",
        "Links úteis: lista de sites da equipe. Servidores: painel, login, senha, DNS e links com botão copiar.",
      ] },
    ],
  },
  {
    id: "relatorios", title: "Métricas", icon: "BarChart2",
    sections: [
      { id: "metricas", title: "Entender as métricas", updated: "2026-12-10", steps: [
        "Cartões gerais: total de atendimentos, em atendimento, pendências e taxa de resolução.",
        "\"Tempo de resposta por contato\" (Hoje / Semana / Mês): média, respostas acima do limite, quem está esperando agora e cada atendente do mais lento para o mais rápido.",
        "\"Pendências em aberto por atendente\" leva direto à lista filtrada.",
      ] },
    ],
  },
  {
    id: "admin", title: "Administração", icon: "Settings",
    sections: [
      { id: "conexao", title: "Conexão do WhatsApp", updated: "2026-06-15", steps: [
        "Em Conexão: gere o QR Code e leia no celular da empresa (WhatsApp → Aparelhos conectados).",
        "A conexão se mantém e reconecta sozinha. Só desconecte se for trocar de número.",
      ] },
      { id: "equipe", title: "Equipe", updated: "2026-06-20", steps: [
        "Aprove, recuse ou bloqueie cadastros novos. Cadastre atendentes pelo e-mail e defina o perfil (Administrador ou Atendente).",
      ] },
      { id: "empresas", title: "Empresas assinantes (venda online)", updated: "2026-12-10", steps: [
        "Divulgue o link de venda (pulsezoom.online/assinar): a empresa se cadastra e cadastra o pagamento no Mercado Pago — R$ 50/mês com 15 dias grátis.",
        "Em \"Empresas assinantes\" (só administrador) você vê quem está em teste, ativa, aguardando ou suspensa, e a receita mensal prevista.",
        "Botões: atualizar com o Mercado Pago, suspender/reativar o acesso e cancelar a assinatura (definitivo).",
        "Cada empresa assinante conecta o próprio WhatsApp em Conexão (QR Code), tem a própria Gestão, clientes e equipe, e vê uma lista de Primeiros passos no primeiro acesso.",
        "Três dias antes do fim do teste grátis, o dono da empresa recebe um e-mail avisando da cobrança.",
        "Botão de copiar em cada empresa: envia ao cliente o link da página \"Minha assinatura\", onde ele vê o status e atualiza o cartão no Mercado Pago.",
        "Coloque seu número em \"Avisos no WhatsApp\": você recebe uma mensagem quando uma empresa nova assina, quando um pagamento é recusado e quando uma assinatura é suspensa.",
      ] },
      { id: "config", title: "Configurações", updated: "2026-12-10", steps: [
        "Saudação imediata, Alerta de espera e Meta do dia.",
        "Distribuição automática (menos ocupado ou rodízio) e Horário de atendimento com mensagem automática.",
        "Aviso de problema no sistema (com modelos e aviso de volta + relatório).",
        "Bloquear ligações, marca (nome e logo), versão do sistema e backups das conversas.",
      ] },
    ],
  },
];
