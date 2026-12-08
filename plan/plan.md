# Pulse Gestão: painel de clientes, produtos, vendas e financeiro dentro do Pulse Zoom

Um sistema de gestão que fica dentro do multiatendimento, com sua própria base de clientes. Abre por um botão próprio no menu.
O painel lembra o da foto enviada: o total vendido no mês aparece em destaque, seguido de cartões para Clientes, Produtos, Vendas e Financeiro, com contadores e um gráfico dos últimos meses.

## Para quem é
- A equipe do Pulse Zoom: o dono e os atendentes aprovados.
- Ele serve para cadastrar clientes, registrar vendas e acompanhar o que há para receber, sem sair do sistema de atendimento.

## Principais recursos e experiência
- **Botão "Gestão" no menu lateral** (e no menu "Mais" do celular), com ícone próprio. Ele abre o painel.
- **Painel inicial**, inspirado na foto:
  - nome de quem está logado e total vendido no mês atual, com um olho para esconder ou mostrar o valor;
  - cartões grandes e tocáveis: Vendas, Clientes (com o contador), Produtos (com o contador) e Financeiro (com um selo vermelho mostrando quantas contas estão em aberto);
  - gráfico das vendas dos últimos 6 meses.
- **Clientes**: base própria, separada da lista de Clientes do atendimento.
  - Campos da ficha: nome, telefone/WhatsApp, CPF/CNPJ, e-mail, endereço (rua, número, bairro, cidade, UF, CEP), data de nascimento e observações.
  - Busca por nome, telefone ou documento.
  - Criar, editar e excluir, sempre com confirmação antes de excluir.
  - A ficha do cliente mostra as compras dele e o quanto ainda falta pagar.
- **Produtos**:
  - Campos: nome, código, preço de venda e situação (ativo ou inativo).
  - Busca, criação, edição e exclusão.
- **Vendas**:
  - Para registrar, escolhe-se o cliente, adicionam-se os produtos com quantidade (o preço do produto já vem preenchido e pode ser alterado), e informa-se um desconto, se houver.
  - Forma de pagamento: dinheiro, Pix, cartão ou a prazo.
  - Na venda a prazo, define-se o número de parcelas e o primeiro vencimento. As parcelas vão para o Financeiro.
  - A lista de vendas pode ser filtrada por mês, e dá para cancelar uma venda.
- **Financeiro (contas a receber)**:
  - Lista das parcelas em aberto, com filtros: vencidas, vencem hoje, próximas e pagas.
  - "Marcar como paga", com a data e a forma de pagamento.
  - Totais em aberto e recebidos no mês.

## Fluxo do usuário
1. O atendente toca em **Gestão** no menu e vê o painel com o total do mês e os cartões.
2. Toca em **Clientes**, depois em **Novo cliente**, preenche a ficha e salva. O contador do painel aumenta.
3. Toca em **Produtos** e cadastra os itens que vende.
4. Toca em **Vendas** e depois em **Nova venda**: escolhe o cliente, adiciona os produtos, escolhe "a prazo em 3x" e salva.
5. O total do mês e o gráfico são atualizados, e o selo do Financeiro mostra as 3 parcelas em aberto.
6. Quando o cliente paga, o atendente abre o **Financeiro**, toca na parcela e escolhe **Marcar como paga**.

## Visual e experiência de uso
- Segue o tema escuro do Pulse Zoom, com o verde como destaque. Os cartões do painel são grandes e fáceis de tocar com o polegar no celular.
- O laranja da foto entra só como inspiração de layout. As cores continuam sendo as do Pulse Zoom, para o sistema parecer uma coisa só.
- No celular, o painel fica com 2 cartões por linha; no computador, com 3 ou 4.
- Valores sempre em reais (R$ 1.234,56) e datas no formato brasileiro.

## Fases de implementação
- **Fase 1 (MVP, construída agora):** botão Gestão no menu, painel com o total do mês, contadores e gráfico, além de Clientes, Produtos, Vendas e Financeiro, tudo como descrito acima.
- **Fase 2:** Pedidos/Orçamentos que viram venda com um toque, Caixa diário (abertura, fechamento e sangria) e Receitas/Despesas, para ver o lucro do mês.
- **Fase 3:** controle de estoque (baixa automática na venda e aviso de estoque baixo), recibo ou comprovante de venda em PDF enviado pelo WhatsApp do atendimento, e relatórios por vendedor e por produto.

## Suposições
- A base de clientes da Gestão é separada da lista de Clientes do atendimento. Um cadastro não aparece no outro, e ela não mexe na mensalidade, nos vencimentos nem nos envios em massa do atendimento.
- Toda a equipe aprovada pode ver, criar, editar e excluir em todas as telas da Gestão. Não haverá permissões diferentes por pessoa nesta fase.
- O nome do módulo é "Gestão". Ele pode ser renomeado depois.
- Cada venda guarda quem a registrou, para servir de base aos relatórios por vendedor na fase 3.
- Não há estoque na fase 1: produtos não têm quantidade disponível, e vender não reduz nada.
- Excluir um cliente que já tem vendas não é permitido. Nesse caso, é preciso cancelar as vendas antes.
- Cancelar uma venda remove do Financeiro as parcelas dela que ainda não foram pagas.
- O gráfico e o total do mês contam só as vendas não canceladas.
- O módulo também funciona nas instalações dos clientes da revenda e chega a elas pela atualização automática da madrugada.
