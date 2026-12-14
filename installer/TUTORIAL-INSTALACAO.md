# Tutorial de Instalação

Este guia mostra, passo a passo, como colocar o sistema de multiatendimento WhatsApp no ar no **seu próprio servidor**. Não é preciso saber programar: você vai copiar e colar alguns comandos.

**Tempo estimado:** de 15 a 30 minutos (a maior parte é espera).

---

## O que você precisa

| Item | Detalhe |
|---|---|
| **Servidor VPS** | Ubuntu 22.04 ou 24.04, com **mínimo de 2 GB de memória** (recomendado 4 GB), 2 núcleos e 40 GB de disco. Exemplos: Hostinger, Contabo, DigitalOcean, Vultr, Hetzner. |
| **Domínio ou subdomínio** | Por exemplo `atendimento.suaempresa.com.br`. Pode ser um subdomínio de um site que você já tem. |
| **O comando de instalação** | Uma linha de comando enviada pelo vendedor. |
| **Um celular com WhatsApp** | É o número que vai atender os clientes. |

> O servidor precisa ficar ligado 24 horas, porque é ele que mantém o WhatsApp conectado.

---

## Passo 1: Contratar o servidor (VPS)

1. Contrate uma VPS com **Ubuntu 22.04 ou 24.04** (sem painel, "Ubuntu puro").
2. Anote três informações que o provedor envia: o **IP do servidor** (ex.: `203.0.113.10`), o **usuário** (normalmente `root`) e a **senha**.

---

## Passo 2: Apontar o domínio para o servidor

No painel onde o seu domínio foi registrado (Registro.br, Hostinger, GoDaddy, Cloudflare etc.), crie um **registro DNS**:

| Tipo | Nome | Valor |
|---|---|---|
| **A** | `atendimento` (ou o subdomínio que quiser) | o **IP do servidor** |

- Se usar o Cloudflare, deixe a nuvem **cinza** ("Somente DNS") durante a instalação.
- A mudança pode levar de 5 minutos a algumas horas para valer. Para conferir, abra `https://dnschecker.org` e pesquise o seu domínio: ele deve mostrar o IP do servidor.

---

## Passo 3: Acessar o servidor

**No Windows:** abra o **PowerShell** (procure "PowerShell" no menu Iniciar).
**No Mac ou Linux:** abra o **Terminal**.

Digite (trocando pelo IP do seu servidor) e aperte Enter:

```bash
ssh root@203.0.113.10
```

- Na primeira vez, ele pergunta se confia no servidor: digite `yes` e aperte Enter.
- Digite a senha do servidor. **Ela não aparece enquanto você digita**, isso é normal. Depois, aperte Enter.

Você está dentro do servidor quando aparecer algo como `root@servidor:~#`.

---

## Passo 4: Testar o servidor (opcional, recomendado)

O vendedor envia dois comandos com o **seu código de instalação** (ex.: `PZ-ABCD-EFGH-JKLM-NPQR`). Primeiro, cole o comando de **teste** no servidor:

```bash
curl -fsSL https://pulsezoom.online/api/releases/verificar | sudo bash -s SEU-CODIGO
```

Ele não instala nada: só confere o sistema, a memória, o disco, a internet, as portas e se há algum painel instalado. Depois mostra **APROVADO**, **APROVADO COM AVISOS** ou **REPROVADO**, com o motivo de cada item. O resultado também chega ao vendedor, que pode ajudar a resolver o que faltar.

---

## Passo 4.1: Instalar com um comando

No servidor, cole o **comando de instalação** que o vendedor enviou e aperte Enter. Ele é parecido com este:

```bash
curl -fsSL https://pulsezoom.online/api/releases/instalar | sudo bash -s SEU-CODIGO
```

> Para colar no PowerShell ou no Terminal, clique com o **botão direito** do mouse (ou use Ctrl+Shift+V).

O instalador confere o servidor (sistema, memória, disco e internet) e baixa o sistema **já pronto**, sem montar nada no servidor. Depois ele pede:

1. **Domínio do sistema:** o mesmo do Passo 2 (ex.: `atendimento.suaempresa.com.br`).
2. **E-mail do administrador:** o seu e-mail.
3. **Senha do administrador:** mínimo de 8 caracteres. Digite duas vezes (ela não aparece na tela).

O resto é automático: instala o Docker, libera as portas do site, cria memória extra se o servidor tiver pouca, gera o cadeado (HTTPS) e liga o sistema.

> A instalação leva **de 5 a 15 minutos**. **Logo no começo** ela faz as 3 perguntas acima: digite cada resposta e aperte Enter. Depois disso não precisa digitar mais nada.

> **A conexão caiu?** (ex.: no terminal do navegador da Hostinger aparece "Could not reconnect – your session has ended"). A instalação **continua rodando**. Entre de novo na VPS e digite `tail -f /var/log/pulsezoom-instalacao.log` para voltar a acompanhar. Se preferir, rode o comando de instalação de novo: ele continua de onde parou.

> **Dica:** dá para já mandar as respostas no comando e não precisar digitar nada (troque pelos seus dados):
> ```bash
> curl -fsSL https://pulsezoom.online/api/releases/instalar | sudo DOMAIN=atendimento.suaempresa.com.br ADMIN_EMAIL=voce@email.com ADMIN_PASSWORD='SuaSenha123' bash -s SEU-CODIGO
> ```

No final, aparece:

```
✔ Instalação concluída!
  Acesse:   https://atendimento.suaempresa.com.br
```

**Se aparecer um erro:** o instalador mostra em qual etapa parou. Rode o mesmo comando de novo, porque é seguro repetir e ele continua de onde estava. Se o erro se repetir, veja [Suporte](#suporte).

### Instalação sem internet de download (só se o suporte pedir)
Se recebeu o arquivo `pulsezoom-instalador.zip`, envie para o servidor e rode:

```bash
apt-get update && apt-get install -y unzip
unzip -o pulsezoom-instalador.zip -d /opt
sudo bash /opt/pulsezoom/instalar.sh
```

Para enviar o arquivo do seu computador, use (no seu computador, trocando o caminho e o IP):

```bash
scp C:\Users\SeuUsuario\Downloads\pulsezoom-instalador.zip root@203.0.113.10:/root/
```

---

## Passo 5: Se o site ainda não abrir

Se a instalação terminar com "o sistema está ligado, mas o endereço ainda não respondeu", quase sempre o domínio ainda não aponta para o servidor (Passo 2). Quando o DNS atualizar, o cadeado é criado sozinho em alguns minutos. **Não precisa reinstalar.**

---

## Passo 6: Primeiro acesso

1. Abra o endereço no navegador (computador ou celular).
2. Entre com o **e-mail e a senha de administrador** do Passo 4.
3. No menu **Configurações**, em **Marca do sistema**, coloque o **nome e a logo da sua empresa**. Eles aparecem na tela de login, no menu e na assinatura das mensagens do WhatsApp.

---

## Passo 7: Conectar o WhatsApp

1. No sistema, abra o menu **Conexão**.
2. No celular, abra o WhatsApp e toque em **⋮ (ou Configurações) > Dispositivos conectados > Conectar um dispositivo**.
3. Aponte a câmera para o **QR Code** que aparece na tela.

Pronto! As conversas começam a chegar em **Atendimentos**.

---

## Passo 8: Cadastrar a equipe

Há dois jeitos de cadastrar:

**Jeito 1: você cria o acesso (recomendado)**
1. Menu **Equipe > Cadastrar atendente**: informe o nome e o e-mail.
2. Na linha do atendente, clique no ícone de **chave** e defina uma senha.
3. Envie o endereço do sistema, o e-mail e a senha para a pessoa.

**Jeito 2: a pessoa se cadastra**
1. A pessoa abre o sistema e clica em **Criar cadastro**.
2. Ela aparece em **Equipe** como "Aguardando". Clique em **Aprovar** para liberar.

> **Esqueceu a senha?** O administrador define uma nova pelo ícone de chave em **Equipe**. Cada pessoa também pode trocar a própria senha pelo ícone de chave ao lado do botão de sair.

---

## Instalar como aplicativo no celular

- **Android (Chrome):** abra o sistema e toque em **⋮ > Instalar app** (ou "Adicionar à tela inicial").
- **iPhone (Safari):** toque em **Compartilhar > Adicionar à Tela de Início**.

---

## Uso no dia a dia

### Cópias de segurança (backup)
- O sistema salva automaticamente uma cópia das conversas **todo dia às 3h da manhã**. Para ver ou baixar, use **Configurações > Backups**.
- Para copiar o banco de dados inteiro para o servidor, rode:

```bash
cd /opt/pulsezoom
mkdir -p copias
docker compose exec -T mongo mongodump --archive --gzip --db pulsezoom > copias/banco-$(date +%F).gz
```

### Atualizações automáticas
O sistema se **atualiza sozinho todo dia de madrugada (por volta das 4h)**, sempre que houver uma versão nova. Antes de atualizar, ele faz um backup do banco. Seus dados, senhas, marca e a conexão do WhatsApp são mantidos. Você não precisa fazer nada. Depois de cada atualização, o administrador vê um aviso **"Sistema atualizado"** com o que mudou. A versão instalada, a data da última atualização e as novidades também ficam em **Configurações > Versão do sistema**.

| O que fazer | Comando |
|---|---|
| Ver a versão instalada | `cat /opt/pulsezoom/VERSION` |
| Ver o histórico de atualizações | `tail -n 30 /var/log/pulsezoom-atualizacao.log` |
| Atualizar agora, sem esperar a madrugada | `sudo bash /opt/pulsezoom/auto-atualizar.sh` |

### Atualizar manualmente com um arquivo novo
Só use isto se o suporte pedir.
Rode de novo o comando de instalação (Passo 4). Ele baixa a versão mais nova e mantém tudo o que já existe.

Seus dados, senhas e a conexão do WhatsApp são mantidos. O script faz um backup do banco antes de atualizar.

### Comandos úteis (rode antes: `cd /opt/pulsezoom`)

| O que fazer | Comando |
|---|---|
| Ver se está tudo ligado | `docker compose ps` |
| Reiniciar o sistema | `docker compose restart` |
| Ver os registros de erro | `docker compose logs --tail 100 backend` |
| Desligar | `docker compose down` |
| Ligar de novo | `docker compose up -d` |

> **Nunca** rode `docker compose down -v`: o `-v` apaga todos os dados.

---

## Problemas comuns

| Problema | Solução |
|---|---|
| **"O domínio aponta para outro IP"** durante a instalação | O DNS ainda não atualizou ou foi configurado errado. Confira o Passo 2, espere alguns minutos e rode o comando de instalação de novo. |
| **O site não abre ou não tem cadeado** | Confira se o domínio aponta para o servidor e se as portas 80 e 443 estão liberadas no painel do provedor (firewall). Depois rode `docker compose restart web`. |
| **A instalação parou com "Killed" ou falta de memória** | O servidor tem pouca memória. Rode o comando de instalação de novo, porque o instalador cria memória extra (swap). Se continuar, aumente a VPS para 4 GB. |
| **"Outro programa está usando a porta 80 ou 443"** | O servidor veio com um painel ou site instalado. Use uma VPS com Ubuntu limpo, ou peça ao provedor para remover o painel. |
| **"Docker não iniciou"** | Reinicie o servidor com `reboot`, entre de novo e rode o comando de instalação. |
| **O QR Code não aparece** | Rode `docker compose restart backend`, espere 1 minuto e atualize a página **Conexão**. |
| **O WhatsApp desconectou** | Abra **Conexão** e escaneie o QR Code de novo. |
| **Esqueci a senha do administrador** | Rode o comando abaixo, trocando o e-mail e a nova senha. |

Para redefinir a senha do administrador pelo servidor:

```bash
cd /opt/pulsezoom
docker compose exec backend python -c "
import asyncio, bcrypt
from core import db
async def main():
    r = await db.users.update_one({'email': 'SEU-EMAIL@exemplo.com'}, {'\$set': {'password_hash': bcrypt.hashpw(b'NOVA-SENHA-AQUI', bcrypt.gensalt()).decode()}})
    print('Senha alterada' if r.modified_count else 'E-mail não encontrado')
asyncio.run(main())
"
```

---

## Suporte

Se algo não funcionar, rode no servidor:

```bash
sudo bash /opt/pulsezoom/diagnostico.sh
```

Ele cria um arquivo com tudo o que o suporte precisa (sem senhas). Envie esse arquivo, ou o conteúdo que aparece com o comando `cat` mostrado no final, junto com uma foto da tela do erro.

O registro completo da instalação fica em `/var/log/pulsezoom-instalacao.log`.
