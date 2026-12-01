// Auditoria única da plataforma (tela em Gestao/telas/auditoria.js): regras sem DOM,
// testáveis no Node. A trilha vem de GET /auditoria, com os três módulos.

/** Itens por página pedidos a GET /auditoria (a API aceita até 200). */
export const TAMANHO_DA_PAGINA = 50;

/** Opções do filtro "Módulo" (valor do parâmetro `modulo` → texto na tela). */
export const MODULOS = Object.freeze([
  ["todos", "Todos"],
  ["gestao", "Gestão"],
  ["financeiro", "Financeiro"],
  ["plataforma", "Acesso e contas"],
]);

/** "gestao" → "Gestão"; um módulo desconhecido aparece como veio. */
export function rotuloDoModulo(modulo) {
  const achado = MODULOS.find(([valor]) => valor === modulo && valor !== "todos");
  return achado ? achado[1] : String(modulo ?? "");
}

/** Filtra o histórico por texto (quem, ação, detalhe ou módulo), sem diferenciar maiúsculas. */
export function filtrarAuditoria(registros, texto) {
  const busca = String(texto || "").trim().toLowerCase();
  if (!busca) return registros;
  return registros.filter((r) =>
    [r.quem, r.acao, r.alvo, r.modulo ? rotuloDoModulo(r.modulo) : "", ...Object.values(fraseDoEvento(r))].some((campo) => String(campo ?? "").toLowerCase().includes(busca)),
  );
}

/** "2026-11-11T21:06:20+00:00" → "11/11/2026 18:06", no horário de Brasília (o da ONG). */
export function formatarQuando(iso) {
  const data = new Date(iso);
  if (Number.isNaN(data.getTime())) return String(iso ?? "");
  const partes = Object.fromEntries(
    new Intl.DateTimeFormat("pt-BR", {
      timeZone: "America/Sao_Paulo",
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(data)
      .map((p) => [p.type, p.value]),
  );
  return `${partes.day}/${partes.month}/${partes.year} ${partes.hour}:${partes.minute}`;
}

/** Filtros da tela → parâmetros de GET /auditoria (sem módulo escolhido, todos). */
export function filtrosDaApi({ modulo, desde, ate, pagina }) {
  return { modulo: modulo || "todos", desde: desde || "", ate: ate || "", pagina: pagina || 1, tamanho: TAMANHO_DA_PAGINA };
}

/** "1–50 de 120"; "Nenhum registro" quando não há nada. */
export function intervaloDaPagina(pagina, tamanho, total) {
  if (!total) return "Nenhum registro";
  const primeiro = (pagina - 1) * tamanho + 1;
  const ultimo = Math.min(pagina * tamanho, total);
  return `${primeiro}–${ultimo} de ${total}`;
}

export function ultimaPagina(tamanho, total) {
  return Math.max(1, Math.ceil((total || 0) / tamanho));
}

/** Chips da tela: rótulo curto → valor do parâmetro `modulo` (os mesmos de MODULOS). */
export const CHIPS_DE_MODULO = Object.freeze([
  ["todos", "Tudo"],
  ["gestao", "Gestão"],
  ["financeiro", "Financeiro"],
  ["plataforma", "Acesso"],
]);

/** Opções do seletor de período (valor → texto). */
export const PERIODOS = Object.freeze([
  ["30dias", "Últimos 30 dias"],
  ["mes", "Este mês"],
  ["datas", "Escolher datas…"],
]);

/** Hoje (AAAA-MM-DD) no horário de Brasília, o da ONG. */
export function hojeEmBrasilia(agora = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(agora);
}

/**
 * Período do seletor → `{desde, ate}` (AAAA-MM-DD). "30dias" vai de 30 dias antes de
 * `hoje` até `hoje`; "mes" do dia 1 até `hoje`; "datas" devolve as datas escolhidas.
 */
export function periodoEscolhido(opcao, hoje, datas = {}) {
  if (opcao === "datas") return { desde: datas.desde || "", ate: datas.ate || "" };
  if (opcao === "mes") return { desde: `${hoje.slice(0, 7)}-01`, ate: hoje };
  const dia = new Date(`${hoje}T00:00:00Z`);
  dia.setUTCDate(dia.getUTCDate() - 30);
  return { desde: dia.toISOString().slice(0, 10), ate: hoje };
}

// Ações conhecidas → verbo no passado (3ª pessoa). `objeto` marca as que têm um item
// principal ("Bolas e coletes", 1ª parte do detalhe) que vai entre aspas na frase.
const FRASES = {
  // Financeiro
  criar_lancamento: { verbo: "lançou a despesa", objeto: true },
  aprovar_lancamento: { verbo: "aprovou a despesa", objeto: true },
  rejeitar_lancamento: { verbo: "rejeitou a despesa", objeto: true },
  reenviar_lancamento: { verbo: "reenviou a despesa", objeto: true },
  conciliar_lancamento: { verbo: "conciliou o lançamento", objeto: true },
  incluir_categoria: { verbo: "incluiu uma categoria no orçamento" },
  retirar_categoria: { verbo: "retirou uma categoria do orçamento" },
  criar_orcamento: { verbo: "criou um orçamento" },
  editar_orcamento: { verbo: "editou um orçamento" },
  criar_projeto: { verbo: "cadastrou um projeto" },
  encerrar_projeto: { verbo: "encerrou um projeto" },
  reabrir_projeto: { verbo: "reabriu um projeto" },
  importar_extrato: { verbo: "importou um extrato bancário" },
  gerar_relatorio: { verbo: "gerou uma prestação de contas" },
  // Gestão
  consulta_visao_integrada: { verbo: "consultou a visão integrada" },
  alerta_infrequencia: { verbo: "criou um alerta de infrequência" },
  acao_busca_ativa: { verbo: "registrou uma ação de busca ativa" },
  alerta_encerrado: { verbo: "encerrou um alerta de infrequência" },
  download_evidencia: { verbo: "baixou uma evidência de atividade" },
  download_documento: { verbo: "baixou um documento de pessoa atendida" },
  duplicidade_confirmada: { verbo: "cadastrou uma pessoa com possível duplicidade" },
  autorizacao_revogada: { verbo: "revogou uma autorização" },
  conflito_de_horario: { verbo: "matriculou com conflito de horário" },
  rede_registrada: { verbo: "registrou uma ação da rede de proteção" },
  consulta_rede: { verbo: "consultou um registro da rede de proteção" },
  retorno_rede_registrado: { verbo: "registrou um retorno da rede de proteção" },
  // Acesso e contas
  login: { verbo: "entrou no sistema" },
  login_falhou: { verbo: "tentou entrar sem sucesso" },
  login_bloqueado: { verbo: "teve o login bloqueado por muitas tentativas" },
  logout: { verbo: "saiu do sistema" },
  primeiro_acesso: { verbo: "fez o primeiro acesso" },
  usuario_criado: { verbo: "cadastrou uma conta" },
  usuario_editado: { verbo: "editou uma conta" },
  usuario_desativado: { verbo: "desativou uma conta" },
  usuario_reativado: { verbo: "reativou uma conta" },
  codigo_gerado: { verbo: "gerou um código de acesso" },
  codigo_emitido: { verbo: "emitiu um código de primeiro acesso" },
  acesso_negado: { verbo: "teve um acesso negado" },
};

/** Códigos de ação com frase própria (os demais caem em "<quem> · <ação>"). */
export const CODIGOS_COM_FRASE = Object.freeze(Object.keys(FRASES));

/**
 * Evento da trilha → `{frase, detalhe}`: "Luana aprovou a despesa "Bolas e coletes"" e,
 * embaixo, "R$ 180,00 · Semear". Ação sem frase conhecida: "<quem> · <ação>".
 */
export function fraseDoEvento(evento) {
  const quem = String(evento?.quem || "").trim();
  const alvo = String(evento?.alvo || "").trim();
  const conhecida = FRASES[evento?.codigo];
  if (!conhecida) return { frase: `${quem || "—"} · ${evento?.acao ?? ""}`, detalhe: alvo };
  const nome = quem.split(/\s+/)[0] || "Alguém";
  if (conhecida.objeto && alvo) {
    const [principal, ...resto] = alvo.split(" · ");
    return { frase: `${nome} ${conhecida.verbo} "${principal}"`, detalhe: resto.join(" · ") };
  }
  return { frase: `${nome} ${conhecida.verbo}`, detalhe: alvo };
}
