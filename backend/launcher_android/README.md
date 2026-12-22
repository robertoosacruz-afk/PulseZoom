# Pulse Zoom Launcher (Android TV Box)

Projeto pronto para abrir no **Android Studio** (Hedgehog ou mais novo), compilar e assinar com a sua chave.

## 1. Configurar
Em `app/build.gradle.kts`, troque:
- `PANEL_URL`: o endereço do seu painel (ex.: `https://pulsezoom.online` ou o domínio da sua VPS);
- `COMPANY`: o código da sua empresa (aparece em Launcher Box > Baixar launcher, no endereço `/tv/CODIGO`).

## 2. Compilar e assinar
Android Studio > **Build > Generate Signed App Bundle / APK > APK** > crie ou escolha a sua chave (.jks) > **release**.
Guarde a chave: as atualizações precisam ser assinadas com a mesma chave.

## 3. Publicar
Suba o APK num link público e cole em **Launcher Box > Configurações > Administração > Link para baixar a launcher**.

## 4. Atualização automática da launcher
1. Aumente `versionCode` (ex.: 2 → 3) e `versionName` no `app/build.gradle.kts`.
2. Gere o APK assinado com **a mesma chave** de antes.
3. Em **Launcher Box > Configurações > Administração > Atualização da launcher**, envie o APK e salve.
As TV Boxes procuram versão nova ao ligar e a cada 6 horas; quando o código da versão é maior, baixam e instalam
(no Android 12+ a atualização pode pedir uma confirmação na tela na primeira vez).

## O que o app faz
- Abre como **tela inicial** (botão Home) e carrega a tela da TV do painel.
- Gera o **ID do dispositivo** (10 caracteres, sem a letra O) que você cadastra em Clientes.
- Baixa e instala apps com progresso pelo instalador oficial do Android (Android 5 a 14) e avisa a tela quando termina.
- Mostra **Atualizar** nos apps com versão mais nova no painel e o botão **Instalar/atualizar todos**.
- Envia ao painel a versão da launcher, o Android, o modelo e os apps instalados.
- Lista **Todos os apps** (nome, versão, pacote) com abrir, forçar parada (abre a tela do app) e desinstalar.
- Limpa a memória, abre Wi-Fi, configurações e data/hora (protegidos pela senha do painel).

## Precisa testar no aparelho
Instalação de apps, launcher padrão e bloqueios dependem do modelo/Android (MXQ, Android 13+). Teste numa TV Box real antes de distribuir.

## 5. Abrir ao ligar e botão Home (versão 1.2.0)
Na tela da TV aparece "Configure a launcher nesta TV Box" enquanto faltar algo:
- **Definir como tela inicial**: abre a escolha da tela inicial do Android. Com isso o botão Home já volta para a Pulse Zoom.
- **Abrir sozinha ao ligar a TV Box**: no Android 10+ é preciso permitir "Sobrepor a outros apps" para a Pulse Zoom.
- **Botão Home volta para a launcher**: para TVs que não deixam trocar a tela inicial (ex.: Google TV). Ligue "Pulse Zoom - botão Home"
  em Configurações > Acessibilidade; quando a tela inicial original abrir, a Pulse Zoom volta para a frente.

## 6. Tela azul de ativação (versão 1.2.0)
- O código do dispositivo é gerado uma vez e guardado no aparelho: é o mesmo depois de desligar/religar; só muda se limpar os dados do app ou formatar.
- Sem internet ou com o painel fora do ar, o app abre a tela azul guardada dentro dele (assets/offline.html) com o código grande, QR Code,
  "Sem conexão com o painel — verifique o Wi-Fi", Tentar novamente e Wi-Fi; tenta de novo sozinho a cada 30 s.

## 7. Botões do controle (sem root)
Em Administração > "Botões do controle", uma linha por botão: `VERMELHO | com.app.pacote` abre o app; `APPS` ou `SETUP` sem pacote pede a
senha da launcher antes de abrir (botões das MXQ). Precisa do serviço "Pulse Zoom - botão Home" ligado em Acessibilidade.
Congelar apps do sistema e instalar sem nenhuma confirmação só é possível com root.
