// Diálogo de orçamento (criar para um programa ou editar): valor total e vigência.
// O orçamento não tem categorias (a API recusa o campo): a categoria é da despesa.
import { el } from "../base/dom.js";

export const falhou = (resposta) => resposta.status === 0 || resposta.status >= 400;

export function mensagemDeErro(resposta, padrao) {
  if (resposta.status === 0) return "Não foi possível falar com o servidor. Verifique a conexão e tente de novo.";
  const detalhe = resposta.corpo?.detail;
  return typeof detalhe === "string" && detalhe ? detalhe : padrao;
}

export function abrirDocumento(container, dialogo, foco) {
  container.append(dialogo);
  if (typeof dialogo.showModal === "function") dialogo.showModal();
  else dialogo.setAttribute("open", "");
  foco?.focus();
}

/** Erros por campo do orçamento; `{}` quando pode ir para a API. */
export function validarOrcamento({ valor_total, data_inicio, data_fim }) {
  const erros = {};
  const valor = Number(valor_total);
  if (valor_total === "" || valor_total === null || valor_total === undefined || !(valor > 0)) erros.valor_total = "Informe um valor maior que zero.";
  if (!data_inicio) erros.data_inicio = "Informe o início da vigência.";
  if (!data_fim) erros.data_fim = "Informe o fim da vigência.";
  else if (data_inicio && data_fim < data_inicio) erros.data_fim = "O fim não pode ser antes do início.";
  return erros;
}

/**
 * `salvar(dados)` devolve a resposta da API; em caso de sucesso o diálogo fecha e `aoSalvar` roda.
 * `inicial` = orçamento existente (edição) ou null (criação).
 */
export function abrirDialogoOrcamento(container, { titulo, subtitulo, rotuloSalvar, inicial, salvar, aoSalvar }) {
  const campoTexto = (id, rotulo, atributos, valor) => {
    const entrada = el("input", { id, class: "entrada", ...atributos });
    entrada.value = valor ?? "";
    const erro = el("small", { role: "alert", style: "color:var(--perigo-texto);font-size:11px;display:block;margin-top:3px", hidden: true });
    return { entrada, erro, no: el("div", { class: "campo" }, el("label", { for: id }, rotulo), entrada, erro) };
  };
  const valor = campoTexto("orc-valor", "Valor total (R$)", { type: "number", min: "0", step: "0.01", inputmode: "decimal" }, inicial?.valor_total);
  const inicio = campoTexto("orc-inicio", "Início da vigência", { type: "date" }, inicial?.data_inicio);
  const fim = campoTexto("orc-fim", "Fim da vigência", { type: "date" }, inicial?.data_fim);
  const erroGeral = el("p", { role: "alert", style: "color:var(--perigo-texto);font-size:12px;margin:12px 0 0", hidden: true });
  const cancelar = el("button", { type: "button", class: "btn btn--sec" }, "Cancelar");
  const confirmar = el("button", { type: "submit", class: "btn primary" }, rotuloSalvar);

  function mostrarErro(campo, texto) {
    campo.hidden = !texto;
    campo.textContent = texto || "";
  }

  const dialogo = el(
    "dialog",
    { class: "dialogo", "aria-labelledby": "orc-titulo", style: "width:420px" },
    el(
      "form",
      { method: "dialog", novalidate: true },
      el("h2", { id: "orc-titulo", style: "font-size:15px;margin:0 0 4px" }, titulo),
      subtitulo ? el("p", { style: "color:var(--texto-suave);font-size:12px;margin:0" }, subtitulo) : null,
      valor.no,
      el("div", { style: "display:grid;grid-template-columns:1fr 1fr;gap:10px" }, inicio.no, fim.no),
      erroGeral,
      el("div", { style: "display:flex;gap:8px;justify-content:flex-end;margin-top:16px" }, cancelar, confirmar),
    ),
  );
  const fechar = () => dialogo.remove();
  cancelar.addEventListener("click", fechar);
  dialogo.addEventListener("cancel", fechar);
  dialogo.querySelector("form").addEventListener("submit", async (evento) => {
    evento.preventDefault();
    const dados = { valor_total: valor.entrada.value, data_inicio: inicio.entrada.value, data_fim: fim.entrada.value };
    const erros = validarOrcamento(dados);
    mostrarErro(valor.erro, erros.valor_total);
    mostrarErro(inicio.erro, erros.data_inicio);
    mostrarErro(fim.erro, erros.data_fim);
    mostrarErro(erroGeral, "");
    if (Object.keys(erros).length) return;
    confirmar.disabled = true;
    cancelar.disabled = true;
    const resposta = await salvar({ valor_total: Number(dados.valor_total), data_inicio: dados.data_inicio, data_fim: dados.data_fim });
    if (!falhou(resposta)) {
      fechar();
      return aoSalvar(resposta);
    }
    confirmar.disabled = false;
    cancelar.disabled = false;
    mostrarErro(erroGeral, mensagemDeErro(resposta, "Não foi possível salvar o orçamento. Tente de novo."));
  });
  abrirDocumento(container, dialogo, valor.entrada);
}
