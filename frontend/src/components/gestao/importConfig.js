// What each import accepts and the column names other systems usually use for it.
const C = (key, label, words, required = false) => ({ key, label, words, required });
const CLIENT_REF = [
  C("client", "Cliente (nome)", ["cliente", "nome cliente", "razao social", "nome", "comprador", "sacado", "devedor"], true),
  C("document", "CPF/CNPJ do cliente", ["cpf", "cnpj", "cpf cnpj", "documento", "doc"]),
  C("phone", "Telefone do cliente", ["celular", "telefone", "whatsapp", "fone", "contato"]),
];

export const KINDS = {
  clients: {
    label: "Clientes", hint: "Ficha completa: nome, telefone, CPF/CNPJ, endereço…",
    fields: [
      C("name", "Nome", ["nome", "cliente", "razao social", "nome completo", "nome fantasia"], true),
      C("phone", "Telefone/WhatsApp", ["celular", "whatsapp", "telefone", "fone", "contato", "tel"]),
      C("document", "CPF/CNPJ", ["cpf", "cnpj", "cpf cnpj", "documento", "doc"]),
      C("email", "E-mail", ["email", "e mail"]),
      C("street", "Rua", ["endereco", "rua", "logradouro"]),
      C("number", "Número", ["numero", "num", "n"]),
      C("district", "Bairro", ["bairro"]),
      C("city", "Cidade", ["cidade", "municipio"]),
      C("state", "UF", ["uf", "estado"]),
      C("zip", "CEP", ["cep"]),
      C("birth_date", "Nascimento", ["nascimento", "data nascimento", "aniversario", "dt nasc"]),
      C("notes", "Observações", ["observacao", "observacoes", "obs", "anotacoes"]),
      C("phone2", "Telefone secundário", ["telefone secundario", "telefone 2", "celular 2", "telefone2", "fone 2"]),
      C("server", "Servidor", ["servidor", "server", "painel"]),
      C("plan", "Plano", ["plano"]),
      C("value", "Valor do plano", ["valor", "mensalidade", "valor plano"]),
      C("payment_method", "Forma de pagamento", ["forma de pagamento", "forma pagamento", "pagamento"]),
      C("due_date", "Vencimento do plano", ["vencimento completo", "vencimento", "data vencimento", "validade"]),
      C("screens", "Telas", ["telas", "conexoes"]),
      C("total_cost", "Custo total", ["custo total", "custo"]),
      C("credits", "Créditos gastos", ["creditos gastos", "creditos"]),
      C("source", "Captação", ["captacao", "origem"]),
      C("referred_by", "Indicado por", ["indicado por", "indicacao"]),
      C("device", "Dispositivo", ["dispositivo", "aparelho"]),
      C("app", "Aplicativo", ["aplicativo", "app"]),
      C("app_due", "Vencimento do aplicativo", ["vencimento aplicativo", "vencimento app"]),
      C("mac", "Mac", ["mac"]),
      C("device_key", "Device key / OTP", ["device key or otp code", "device key", "otp"]),
      C("signup_date", "Data de cadastro", ["data cadastro", "data de cadastro", "cadastro", "cliente desde"]),
      C("receive_messages", "Receber mensagem (Sim/Não)", ["receber mensagem", "receber mensagens", "aceita mensagem"]),
      C("no_messages_until", "Não receber mensagem até", ["nao receber mensagem ate", "nao receber ate", "pausar mensagens ate"]),
    ],
  },
  products: {
    label: "Produtos", hint: "Nome, código e preço de venda",
    fields: [
      C("name", "Nome", ["produto", "nome", "descricao", "item", "servico"], true),
      C("code", "Código", ["codigo", "cod", "sku", "referencia", "ref", "codigo barras"]),
      C("price", "Preço de venda", ["preco venda", "preco", "valor venda", "valor", "vlr venda", "preco unitario"]),
      C("active", "Situação (ativo/inativo)", ["situacao", "status", "ativo"]),
    ],
  },
  sales: {
    label: "Vendas antigas", hint: "Entram no histórico, no total do mês e no gráfico",
    fields: [
      ...CLIENT_REF,
      C("date", "Data da venda", ["data venda", "data", "emissao", "data emissao", "dt venda"], true),
      C("total", "Valor total", ["valor total", "total", "valor", "vlr total", "total venda", "liquido"], true),
      C("product", "Produto", ["produto", "item", "descricao", "servico"]),
      C("qty", "Quantidade", ["quantidade", "qtd", "qtde", "quant"]),
      C("unit_price", "Preço unitário", ["preco unitario", "valor unitario", "vlr unit", "unitario"]),
      C("discount", "Desconto", ["desconto", "desc"]),
      C("payment", "Forma de pagamento", ["forma pagamento", "pagamento", "forma pgto", "condicao", "meio pagamento"]),
      C("installments", "Nº de parcelas", ["parcelas", "qtd parcelas", "n parcelas"]),
      C("status", "Situação (cancelada?)", ["situacao", "status"]),
      C("ref", "Nº da venda no sistema antigo", ["numero venda", "n venda", "pedido", "id", "codigo venda"]),
    ],
  },
  receivables: {
    label: "Parcelas em aberto", hint: "Vão para o Financeiro e recebem lembrete no WhatsApp",
    fields: [
      ...CLIENT_REF,
      C("amount", "Valor da parcela", ["valor parcela", "valor", "vlr parcela", "valor documento", "saldo", "valor aberto"], true),
      C("due_date", "Vencimento", ["vencimento", "data vencimento", "dt venc", "venc"], true),
      C("number", "Nº da parcela", ["parcela", "n parcela", "numero parcela"]),
      C("of", "Total de parcelas", ["total parcelas", "qtd parcelas", "de"]),
      C("status", "Situação (paga/aberta)", ["situacao", "status", "pago"]),
      C("paid_date", "Data do pagamento", ["data pagamento", "pagamento", "dt pagto", "data baixa", "quitacao"]),
      C("description", "Descrição", ["descricao", "historico", "referente"]),
    ],
  },
};

export const norm = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

// Picks, for each field, the best-matching column header (exact synonym first, then "contains").
export function guessMapping(kind, headers) {
  const used = new Set();
  const map = {};
  const hs = headers.map((h, i) => ({ i, n: norm(h) }));
  for (const pass of ["exact", "contains"]) {
    for (const f of KINDS[kind].fields) {
      if (map[f.key] !== undefined) continue;
      for (const w of f.words) {
        const hit = hs.find((h) => !used.has(h.i) && (pass === "exact" ? h.n === w : h.n.includes(w) && w.length > 2));
        if (hit) { map[f.key] = hit.i; used.add(hit.i); break; }
      }
    }
  }
  return map;
}

export function guessKind(sheetName) {
  const n = norm(sheetName);
  if (/parcel|receber|financ|titulo|conta/.test(n)) return "receivables";
  if (/venda|pedido/.test(n)) return "sales";
  if (/produto|item|estoque/.test(n)) return "products";
  if (/cliente/.test(n)) return "clients";
  return null;
}
