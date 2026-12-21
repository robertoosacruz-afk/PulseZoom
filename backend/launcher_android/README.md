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
Para a TV se atualizar sozinha, coloque a versão no nome do arquivo, ex.: `pulsezoom-launcher-v1.0.1.apk`
(e aumente `versionCode`/`versionName` no `build.gradle.kts`).

## O que o app faz
- Abre como **tela inicial** (botão Home) e carrega a tela da TV do painel.
- Gera o **ID do dispositivo** (10 caracteres, sem a letra O) que você cadastra em Clientes.
- Baixa e instala apps com progresso; avisa para desinstalar a versão antiga quando o app está marcado assim.
- Lista **Todos os apps** (nome, versão, pacote) com abrir, forçar parada (abre a tela do app) e desinstalar.
- Limpa a memória, abre Wi-Fi, configurações e data/hora (protegidos pela senha do painel).

## Precisa testar no aparelho
Instalação de apps, launcher padrão e bloqueios dependem do modelo/Android (MXQ, Android 13+). Teste numa TV Box real antes de distribuir.
