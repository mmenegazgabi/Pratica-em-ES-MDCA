// Rotas do computador: o hash da página vira {tela, parametros}.
import { itensDeMenu } from "./sessao.js";

/** "#/lancamentos?status=aprovado" → {tela: "lancamentos", parametros: {status: "aprovado"}}. */
export function lerRota(hash) {
  const [caminho, consulta = ""] = String(hash || "").replace(/^#\/?/, "").split("?");
  const [nome = "", id = ""] = caminho.split("/").filter(Boolean);
  const parametros = Object.fromEntries(new URLSearchParams(consulta));
  if (nome === "lancamentos") return { tela: "lancamentos", parametros };
  if (nome === "papel") return { tela: "papel", parametros: {} };
  // Projetos, Projeto e Painel viraram a tela de Programas, na Gestão (o app leva para lá).
  if (nome === "projetos" || nome === "painel") return { tela: "programas", parametros: {} };
  if (["conciliacao", "relatorios", "auditoria"].includes(nome)) return { tela: nome, parametros };
  // "auditoria" continua sendo lida para levar links antigos à tela única, na Gestão.
  return { tela: "inicio", parametros: {} };
}

/** A tela está no menu do papel? "papel" (Entrar como) é sempre livre. */
export function rotaPermitida(tela, papel) {
  if (tela === "papel") return true;
  return itensDeMenu(papel).some((i) => i.id === tela);
}
