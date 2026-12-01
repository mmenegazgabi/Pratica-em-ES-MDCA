// Início do Financeiro: é o Início do voluntário financeiro (spec §7.1). Um cartão com a
// ação principal, "Conciliar" (ou "Importar extrato" quando ainda não há extrato), sem
// programas nem números de orçamento. Os outros papéis têm o Início na Gestão.
import { el, limpar } from "../base/dom.js";
import { definirContador } from "../base/contador.js";
import { listarExtrato, listarLancamentos } from "../base/api.js";
import { menuDaPlataforma } from "../../Shared/menu-plataforma.js";
import { saudacao } from "../../Shared/visual.js";
import { contagemDoMenu, resumoDoVoluntario } from "./inicio-dados.js";

const COM_CONTADOR = ["coordenacao", "voluntario_financeiro"];

function falhou(resposta) {
  return resposta.status === 0 || resposta.status >= 400;
}

/** Destino de um item do menu único do papel (o mesmo link do menu). */
function destinoDoMenu(papel, id, reserva) {
  return menuDaPlataforma(papel, { modulo: "financeiro" }).find((item) => item.id === id)?.href || reserva;
}

/** Preenche o contador de Despesas quando a primeira tela aberta não o calcula (ex.: #/relatorios). */
export async function atualizarContadorDePendencias(papel) {
  if (!COM_CONTADOR.includes(papel)) return;
  const lancamentos = await listarLancamentos();
  if (falhou(lancamentos) || !Array.isArray(lancamentos.corpo)) return;
  definirContador(contagemDoMenu(papel, { lancamentos: lancamentos.corpo }));
}

function cartao(texto, rotulo, href) {
  return el(
    "section",
    { class: "caixa inicio__destaque" },
    el("p", { class: "inicio__destaque-texto" }, texto),
    el("a", { class: "btn primary", href }, rotulo),
  );
}

function textoDoVoluntario({ aConciliar, semExtrato }) {
  if (semExtrato) return ["Importe o extrato do banco para começar", "Importar extrato"];
  const texto = aConciliar === 0 ? "Nenhuma despesa a conciliar" : `${aConciliar} ${aConciliar === 1 ? "despesa" : "despesas"} a conciliar`;
  return [texto, "Conciliar"];
}

export async function mostrar(container, { sessao }) {
  const primeiroNome = String(sessao.nome || "").trim().split(/\s+/)[0];
  const titulo = el("h1", {}, `${saudacao(new Date().getHours())}${primeiroNome ? ", " + primeiroNome : ""}`);

  if (sessao.papel !== "voluntario_financeiro") {
    // Coordenação e Direção chegam aqui por link antigo ou rota fora do menu.
    limpar(container).append(titulo, cartao("Seu Início fica na Gestão.", "Ir para o Início", destinoDoMenu(sessao.papel, "inicio", "../Gestao/#/inicio")));
    atualizarContadorDePendencias(sessao.papel);
    return;
  }

  limpar(container).append(el("p", { class: "carregando" }, "Carregando…"));
  const [lancamentos, extrato] = await Promise.all([listarLancamentos(), listarExtrato()]);
  if (falhou(lancamentos) || !Array.isArray(lancamentos.corpo)) {
    limpar(container).append(titulo, el("p", { class: "aviso-tela", role: "alert" }, "Não foi possível carregar as despesas. Verifique a conexão e tente de novo."));
    return;
  }
  // Sem a lista do extrato não dá para saber se falta importar: segue para Conciliar.
  const linhasDoExtrato = !falhou(extrato) && Array.isArray(extrato.corpo) ? extrato.corpo : null;
  const resumo = resumoDoVoluntario({ lancamentos: lancamentos.corpo, extrato: linhasDoExtrato ?? [{}] });
  definirContador(contagemDoMenu(sessao.papel, { lancamentos: lancamentos.corpo }));

  const [texto, rotulo] = textoDoVoluntario(resumo);
  limpar(container).append(el("div", { class: "inicio" }, titulo, cartao(texto, rotulo, destinoDoMenu(sessao.papel, "despesas", "#/conciliacao"))));
}
