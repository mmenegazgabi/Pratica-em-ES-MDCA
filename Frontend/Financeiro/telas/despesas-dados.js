// Despesas (computador): regras sem DOM, testáveis no Node. Junta o que era de
// lancamentos-dados.js (motivo da rejeição) e de conciliacao-dados.js (extrato).
import { diasDesde, formatarDataCurta, formatarMoeda } from "../base/formatar.js";

export const MOTIVO_MAXIMO = 500;
export const LIMITE_DIAS_SEM_CONCILIAR = 7;
export const LIMITE_ARQUIVO_EXTRATO = 1024 * 1024;

// O que cada papel escolhe no seletor ▾; o primeiro é onde a tela abre.
// `filtro` vai para GET /lancamentos.
const OPCOES = {
  coordenacao: [
    { status: "pendente", rotulo: "Aguardando aprovação", filtro: { status: "pendente" } },
    { status: "aprovado", rotulo: "Aprovadas", filtro: { status: "aprovado" } },
    { status: "rejeitado", rotulo: "Rejeitadas", filtro: { status: "rejeitado" } },
    { status: "todos", rotulo: "Todas", filtro: {} },
  ],
  // O voluntário só trabalha com despesas aprovadas: "Todas" são as aprovadas, conciliadas ou não.
  voluntario_financeiro: [
    { status: "a_conciliar", rotulo: "A conciliar", filtro: { status: "aprovado", conciliado: false } },
    { status: "conciliado", rotulo: "Conciliadas", filtro: { status: "aprovado", conciliado: true } },
    { status: "todos", rotulo: "Todas", filtro: { status: "aprovado" } },
  ],
};

/** Opções do seletor do `papel`: [{status, rotulo}]; vazio para quem não tem a tela. */
export function opcoesDoSeletor(papel) {
  return (OPCOES[papel] || []).map(({ status, rotulo }) => ({ status, rotulo }));
}

/** O `pedido` (parâmetro status da rota) se for do papel; senão a pendência que ele resolve. */
export function statusDoSeletor(papel, pedido) {
  const opcoes = OPCOES[papel] || [];
  return (opcoes.find((o) => o.status === pedido) || opcoes[0])?.status ?? null;
}

/** Filtros de GET /lancamentos para o status escolhido. */
export function filtroDaLista(papel, status) {
  const opcao = (OPCOES[papel] || []).find((o) => o.status === status);
  return opcao ? { ...opcao.filtro } : {};
}

/** A opção que é a pendência do papel (a primeira): a lista dela é o contador do menu. */
export function ehPendenciaDoPapel(papel, status) {
  return OPCOES[papel]?.[0]?.status === status;
}

/**
 * Aguardando aprovação: quem espera há mais tempo primeiro; a conciliar: aprovadas há mais
 * tempo primeiro; as demais: mais novas primeiro. Não altera a entrada.
 */
export function ordenarDespesas(lancamentos, status) {
  const lista = [...lancamentos];
  if (status === "a_conciliar") return lista.sort((a, b) => String(a.aprovado_em ?? "").localeCompare(String(b.aprovado_em ?? "")));
  const sentido = status === "pendente" ? 1 : -1;
  return lista.sort((a, b) => sentido * String(a.criado_em ?? "").localeCompare(String(b.criado_em ?? "")));
}

/** Dias inteiros desde a aprovação (0 sem data). */
export function diasSemConciliar(aprovadoEm, agora = new Date()) {
  return aprovadoEm ? diasDesde(aprovadoEm, agora) : 0;
}

/** Aprovada, não conciliada e há mais de 7 dias assim: leva a tag "+7 dias" (US-05). */
export function precisaDestaque(lancamento, agora = new Date()) {
  return (
    lancamento?.status === "aprovado" &&
    !lancamento.conciliado &&
    diasSemConciliar(lancamento.aprovado_em, agora) > LIMITE_DIAS_SEM_CONCILIAR
  );
}

// No extrato do banco a saída vem negativa e a despesa é sempre positiva:
// a comparação de valores usa o valor sem o sinal, em centavos.
const centavos = (valor) => Math.abs(Math.round(Number(valor) * 100));

/** Itens do extrato ainda em aberto com o mesmo valor da despesa. */
export function itensDoExtratoComMesmoValor(lancamento, extrato = []) {
  if (!lancamento) return [];
  return extrato.filter((i) => !i.conciliado_com && centavos(i.valor) === centavos(lancamento.valor));
}

/** "−R$ 180,00" para saída, "+R$ 50,00" para entrada. */
export function valorDoExtrato(valor) {
  const numero = Number(valor);
  return numero < 0 ? `−${formatarMoeda(-numero)}` : `+${formatarMoeda(numero)}`;
}

/** Resultado do POST /extrato: "3 itens importados, 2 repetidos ignorados." */
export function mensagemDaImportacao({ importados = 0, ignorados_repetidos: repetidos = 0 }) {
  const novos = importados === 1 ? "1 item importado" : `${importados} itens importados`;
  const ignorados = repetidos === 1 ? "1 repetido ignorado" : `${repetidos} repetidos ignorados`;
  return `${novos}, ${ignorados}.`;
}

export function validarMotivo(texto) {
  const motivo = String(texto ?? "").trim();
  if (!motivo) return "Informe o motivo da rejeição.";
  if (motivo.length > MOTIVO_MAXIMO) return `Use no máximo ${MOTIVO_MAXIMO} caracteres.`;
  return null;
}

const VERBO = {
  criar_lancamento: "lançou",
  aprovar_lancamento: "aprovou",
  rejeitar_lancamento: "rejeitou",
  reenviar_lancamento: "reenviou",
  conciliar_lancamento: "conciliou",
};

/** Evento de GET /lancamentos/{id}/historico → "12/11 · Marcos lançou". */
export function linhaDoHistorico({ quando, quem, acao }) {
  const feito = VERBO[acao] || String(acao || "").replace(/_/g, " ");
  return `${formatarDataCurta(quando)} · ${[quem, feito].filter(Boolean).join(" ")}`;
}
