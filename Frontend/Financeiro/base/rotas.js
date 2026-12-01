// Rotas do computador: o hash da página vira {tela, parametros}.
import { telasDoPapel } from "./sessao.js";

// Dos endereços antigos de Lançamentos e Conciliação, o que ainda vale em Despesas.
const VALEM_EM_DESPESAS = ["status", "abrir"];

/**
 * "#/despesas?status=aprovado" → {tela: "despesas", parametros: {status: "aprovado"}}.
 * Endereço antigo que mudou traz `endereco`, o novo hash para pôr no lugar.
 */
export function lerRota(hash) {
  const [caminho, consulta = ""] = String(hash || "").replace(/^#\/?/, "").split("?");
  const [nome = ""] = caminho.split("/").filter(Boolean);
  const parametros = Object.fromEntries(new URLSearchParams(consulta));
  if (nome === "despesas") return { tela: "despesas", parametros };
  // Lançamentos e Conciliação viraram Despesas (uma tela só).
  if (nome === "lancamentos" || nome === "conciliacao") {
    const novos = nome === "lancamentos" ? Object.fromEntries(VALEM_EM_DESPESAS.filter((c) => parametros[c]).map((c) => [c, parametros[c]])) : {};
    const texto = new URLSearchParams(novos).toString();
    return { tela: "despesas", parametros: novos, endereco: texto ? `#/despesas?${texto}` : "#/despesas" };
  }
  if (nome === "papel") return { tela: "papel", parametros: {} };
  // Projetos, Projeto e Painel viraram a tela de Programas, na Gestão (o app leva para lá).
  if (nome === "projetos" || nome === "painel") return { tela: "programas", parametros: {} };
  // Relatórios e Auditoria ficam na Gestão: são lidas só para levar os links antigos para lá.
  if (nome === "relatorios" || nome === "auditoria") return { tela: nome, parametros: {} };
  return { tela: "inicio", parametros: {} };
}

/** O papel abre esta tela no Financeiro? "papel" (Entrar como) é sempre livre. */
export function rotaPermitida(tela, papel) {
  if (tela === "papel") return true;
  return telasDoPapel(papel).includes(tela);
}
