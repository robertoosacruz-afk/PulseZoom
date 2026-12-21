# Pulse Zoom Launcher Box — Launcher para Android TV Box + painel de revenda

Módulo completo dentro do Pulse Zoom Launcher Box para revendedores montarem a tela inicial das TV Boxes dos clientes (layouts, apps, banners, temas), controlarem vencimentos e créditos, e cobrarem pela própria TV.
A TV Box mostra a tela inicial montada no painel, bloqueia ao vencer e se libera sozinha quando o cliente paga.

## Para quem é
- **Administrador (dono):** define limites, branding e pacotes de crédito, vende e lança créditos para as revendas, vê tudo.
- **Revendedor:** monta seus layouts e apps, cadastra os dispositivos dos clientes, gasta créditos, cria sub-revendas e recebe os pagamentos dos clientes na própria conta.
- **Cliente final:** usa a TV Box, vê plano e validade e paga pelo QR Code na TV. Não acessa o painel.

## Funcionalidades e experiência

### Painel web (dentro do Launcher Box atual)
- **Início:** créditos ANUAL e 2 ANOS com validade, validade do branding, limites de layouts e apps, total de clientes, expirando e revendas.
- **Layouts (limite de 50, editável pelo administrador):**
  - Criar em etapas (dados, logomarca, plano de fundo), copiar, editar e excluir.
  - Opções do layout: posição do logo, tamanho dos ícones e da data/hora, posição dos banners e tema.
  - Apps: 0 a 3 principais e 0 a 10 secundários, ordem de cada um e "liberar após vencer" por app.
  - Banners do layout. Trocar o app principal mantendo a posição. Notificar todos os clientes do layout.
- **Aplicativos (limite de 50, editável):**
  - Formas de cadastro:
    - **Automático por APK:** extrai nome, ícone e versão.
    - **Manual:** em 4 passos.
    - **Por pacote:** sem APK, para app já instalado no aparelho.
  - Editar sem trocar o APK.
  - Atualizar o APK, com a opção de desinstalar a versão antiga antes.
  - Ativar, desativar ou excluir, com o selo ATIVO e a quantidade de layouts que usam o app.
- **Gavetas** (pastas de apps e links), **links**, **banners** com rotação automática na TV, **planos de fundo e packs**.
- **Planos de cliente:** nome, valor, dias, tipo (mensal até anual), tipo de cobrança ("somar na validade atual" ou "somar na data do pagamento") e dispositivos por plano.
- **Temas:** cores de textos, cards, seleção e ícones, transparência, tamanho dos cards, card extra, tema padrão e prévia de como fica na TV.
- **Clientes e dispositivos:**
  - **Lista:** status verde (ativo), laranja (vence em até 5 dias) e vermelho (expirado ou bloqueado), com busca e paginação.
  - **Cadastro em 4 passos:** consome crédito e avisa que o ID não tem a letra O.
  - **Edição:** nome, WhatsApp, plano, vencimento e as opções de bloquear os apps ao vencer, bloquear o Wi-Fi com senha e permitir abrir a data e hora.
  - **Ações:**
    - Recarregar a launcher, alterar o vencimento, bloquear ou desbloquear e excluir.
    - Desativar as senhas por cerca de 15 minutos e desabilitar o cache temporário.
    - Trocar o dispositivo, migrando a ativação para um novo ID.
    - Ver os logs, abrir o WhatsApp do cliente, enviar notificação e fazer anotações.
    - Renovar em massa.
- **Revendas:**
  - Criar em passos: login e senha com no mínimo 5 caracteres, e créditos iniciais saindo do saldo de quem cria.
  - Adicionar ou deduzir créditos, alterar senha e nome, bloquear e ver logs.
  - Cada revenda vê só os próprios dados e os das suas sub-revendas.
- **Créditos:**
  - O administrador lança créditos à mão.
  - A revenda também pode **comprar créditos no painel** pelo Mercado Pago, e eles entram sozinhos depois do pagamento.
  - Toda movimentação gera log.
- **Notificações:**
  - Assunto e texto, com imagem ou vídeo MP4 opcional.
  - Destino: um cliente, todos de um layout ou todos.
  - Aparecem na TV com data e hora.
  - Aviso automático de dispositivo expirando em 15 dias.
- **Logs:** gerais (90 dias), créditos recebidos (1 ano, com filtro por tipo e responsável), créditos enviados e recargas, com 20 por página.
- **Configurações:**
  - **Perfil da empresa:** nome da loja, telefone, Pix e horário de atendimento. Esses dados aparecem nas telas de cobrança da TV.
  - **Cobranças:** Mercado Pago e Asaas de cada revendedor, com as chaves mascaradas e a opção de ativar ou desativar.
  - **Avisos no WhatsApp:**
    - Usa a conexão de WhatsApp que já existe no Pulse Zoom.
    - Cada aviso pode ser ligado ou desligado: rejeitar chamadas, cobrança 24 h antes do vencimento, pagamento recebido, nova revenda e alteração de créditos.
  - **Branding:** nome, logomarca e cores.
- **Baixar launcher:** botão, link e código Downloader, além da senha padrão.
  - A **consulta da senha padrão** é feita pelos 3 primeiros dígitos, com uma conta de soma para conferir ("Nova Soma" e "Consultar senha") e limite de tentativas.
- **Vídeos tutoriais** por tema.
- **Guia de instalação na TV Box:** Downloader, launcher padrão, Android 13+, root, Android TV sem root, MXQ e remapear o controle.

### Tela da TV
- **Formato:** abre no navegador da TV ou do computador para testar, e é a mesma tela que o app Android carrega. Funciona só com o controle remoto (setas, OK e voltar), com foco grande e visível.
- **Tela inicial:** logo, data e hora, ícones de Wi-Fi, configurações e sino protegidos por senha, banners rotativos, apps principais e secundários, e gavetas que abrem como pasta.
- **Avisos de vencimento:**
  - Aviso 3 dias antes de vencer e aviso urgente quando faltam poucas horas.
  - Tela de ativação expirada com saudação, código do dispositivo, validade, revendedor, WhatsApp, plano, valor e QR Code de pagamento, além do botão RECARREGAR.
  - Tela de licença ativa, para renovar antes de vencer.
- **Dispositivo não registrado:** mostra o código e o QR Code, com a orientação de se registrar com o revendedor.
- **Notificações recebidas:** ficam listadas na tela.
- **Depois do pagamento automático** (Mercado Pago ou Asaas): o vencimento avança conforme o tipo de cobrança do plano, a tela inicial é liberada e o sistema gera notificação, registro no log e mensagem no WhatsApp, se esse aviso estiver ligado.
- **Bloqueio ao vencer:** os apps marcados "liberar após vencer" continuam abrindo; os demais mostram a tela de expirado.

### Projeto do APK (Android TV)
- Projeto Android pronto para abrir no Android Studio, compilar e assinar com a chave do dono.
- Abre como tela inicial ao ligar e carrega a tela da TV.
- Baixa e instala apps com barra de progresso, com aviso para desinstalar a versão antiga quando configurado.
- Atualiza a própria launcher sozinho.
- Mostra Apps / Todos os apps com nome, versão e pacote, e as opções abrir, forçar parada e desinstalar.
- Limpa a memória.

## Fluxo de uso
1. O administrador define limites e branding e lança créditos ou libera a compra de créditos para as revendas.
2. O revendedor cadastra apps, gavetas, banners, tema e plano, monta o layout e adiciona os apps nele.
3. O revendedor cadastra o dispositivo com o ID da TV Box (gasta crédito) e escolhe o layout e o plano.
4. A TV sai de "não ativado" e mostra a tela inicial do layout.
5. Perto de vencer, a TV avisa. Ao vencer, bloqueia e mostra o QR Code.
6. O cliente paga (Mercado Pago ou Asaas) e toca em RECARREGAR. A TV libera e o vencimento avança sozinho.
7. O revendedor acompanha os logs, as notificações e os avisos no WhatsApp.

## Visual
- **Painel:** mesmo estilo escuro do Pulse Zoom, com tema claro opcional. Funciona no celular, com listas que se abrem em cada item e passos numerados nos cadastros.
- **Tela da TV:** própria para ver de longe, com cards grandes, foco destacado com a cor de seleção do tema, letras grandes e animações leves para não travar TV Box fraca.

## Fases
1. **Fase 1 (MVP, construída agora):**
   - Todo o painel descrito acima, incluindo créditos lançados à mão e comprados pelo Mercado Pago.
   - Tela da TV completa no navegador.
   - Pagamento automático do cliente por Mercado Pago e Asaas.
   - Avisos de WhatsApp pela conexão atual.
   - Projeto do APK entregue para compilar.
2. **Fase 2:** download e instalação de apps conferidos em aparelhos reais, update automático da launcher testado em campo, ajustes por modelo (MXQ, Android 13+) e remapear os botões do controle.
3. **Fase 3:** Pix direto com QR no padrão do Banco Central e baixa manual, compra de créditos pelo Asaas, relatórios de vendas por revenda e API externa.

## Suposições
- **Primeiro passo antes de tudo:** corrigir a tela preta da última atualização. Faltou uma linha de código na foto de perfil do menu e da Equipe.
- O módulo Launcher Box atual é ampliado e reaproveitado. Os dados que já existem nele continuam valendo.
- O sistema usa o mesmo login do Pulse Zoom e a separação por empresa:
  - Administrador = dono da plataforma.
  - Revendedor = empresa ou usuário com papel de revenda no Launcher Box.
  - Revendas e sub-revendas têm um login simples (usuário e senha) criado pelo painel.
- **Sobre o APK:**
  - Eu não consigo compilar nem assinar o APK aqui. Entrego o projeto pronto para o Android Studio.
  - O teste em TV Box real fica com o dono.
  - Instalar apps, rodar como launcher padrão e bloquear as configurações do Android dependem do aparelho e só podem ser confirmados no app compilado.
- **Pagamentos:**
  - Cada revendedor conecta o próprio Mercado Pago e Asaas no painel. As chaves ficam guardadas de forma segura e mascaradas.
  - A compra de créditos pela revenda usa o Mercado Pago do administrador.
  - O preço dos pacotes de crédito ANUAL e 2 ANOS é definido pelo administrador no painel.
- **Créditos e recarga:**
  - 1 crédito ANUAL ativa um dispositivo por 1 ano, e 1 crédito 2 ANOS ativa por 2 anos.
  - Cada recarga gasta 1 crédito anual.
  - A validade dos créditos é configurável.
- **Extração do APK:** o nome, o ícone e a versão saem do próprio arquivo, em segundo plano, com aviso de até 10 minutos. Os arquivos ficam no armazenamento de arquivos do Pulse Zoom.
- **Senha padrão:** tem 7 dígitos e é calculada a partir do ID do dispositivo.
- **Rejeitar chamadas:** depende do WhatsApp conectado. Pode falhar em alguns telefones, e o painel avisa isso.
- **Fora da fase 1:** Pix direto sem API, API externa e as pastas de ROM, que ficam só como referência de suporte e não são redistribuídas.
- Os dados de exemplo são fictícios e vêm marcados como exemplo.
