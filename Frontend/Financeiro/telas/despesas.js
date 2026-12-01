// Despesas (computador, spec §7.3): uma tela só no lugar de Lançamentos e Conciliação.
// Coordenação: abre em "Aguardando aprovação"; ao abrir a despesa, o comprovante, Aprovar
// (destaque) e Rejeitar (contorno). O ⋯ traz Importar extrato e Categorias.
// Voluntário financeiro: abre em "A conciliar"; ao escolher, os itens do extrato com o
// mesmo valor, Conciliar e o Histórico. Sem extrato importado, só o convite para importar.
// A Direção não tem esta tela (o app a leva ao Início dela).
import { el, limpar } from "../base/dom.js";
import { icone } from "../base/icones.js";
import { definirContador } from "../base/contador.js";
import { formatarData, formatarDataCurta, formatarMoeda, tempoRelativo } from "../base/formatar.js";
import { nomeDoAutor } from "../base/sessao.js";
import {
  aprovarLancamento,
  baixarArquivo,
  conciliarLancamento,
  historicoDoLancamento,
  importarExtrato,
  incluirCategoria,
  listarCategorias,
  listarExtrato,
  listarLancamentos,
  listarOrcamentos,
  obterLancamento,
  rejeitarLancamento,
  retirarCategoria,
} from "../base/api.js";
import { acoes } from "../../Shared/visual.js";
import { atualizarContadorDePendencias } from "./inicio.js";
import { abrirDocumento, falhou, mensagemDeErro } from "./orcamento-dialogo.js";
import {
  LIMITE_ARQUIVO_EXTRATO,
  MOTIVO_MAXIMO,
  ehPendenciaDoPapel,
  filtroDaLista,
  itensDoExtratoComMesmoValor,
  linhaDoHistorico,
  mensagemDaImportacao,
  opcoesDoSeletor,
  ordenarDespesas,
  precisaDestaque,
  statusDoSeletor,
  validarMotivo,
  valorDoExtrato,
} from "./despesas-dados.js";

const ROTULO_STATUS = { pendente: "Aguardando aprovação", aprovado: "Aprovada", rejeitado: "Rejeitada" };

function linhaDeDados(rotulo, valor, classe) {
  return [el("dt", { style: "color:var(--texto-suave)" }, rotulo), el("dd", { class: classe, style: "margin:0" }, valor)];
}

function marcador(selecionado) {
  const estilo = selecionado ? "border:4px solid var(--verde)" : "border:1.5px solid var(--borda-campo)";
  return el("span", { "aria-hidden": "true", style: `width:13px;height:13px;border-radius:50%;flex:none;box-sizing:border-box;${estilo}` });
}

export async function mostrar(container, { parametros = {}, sessao, navegar }) {
  const papel = sessao.papel;
  const status = statusDoSeletor(papel, parametros.status);
  if (!status) {
    limpar(container).append(el("h1", {}, "Despesas"), el("p", { class: "aviso-tela" }, "Esta tela é da Coordenação e do voluntário financeiro."));
    return;
  }
  const ehCoordenacao = papel === "coordenacao";

  let lancamentos = [];
  let orcamentos = [];
  let extrato = [];
  let extratoOk = true;
  let abertoId = null;
  // { meta, detalhe, erro, ocupado, comprovante, historico: null | [] | {erro}, itemId }
  let painel = null;
  let vez = 0; // descarta respostas de um painel que já foi trocado ou fechado
  let urlComprovante = null;
  let mensagem = null; // { texto, erro }
  let importando = false;

  const arquivo = el("input", { type: "file", accept: ".csv,text/csv", hidden: true, "aria-label": "Arquivo CSV do extrato" });
  arquivo.addEventListener("change", () => {
    const escolhido = arquivo.files?.[0];
    arquivo.value = "";
    if (escolhido) importar(escolhido);
  });
  // Uma coisa por vez: nem importa durante uma conciliação, nem importa duas vezes.
  const escolherArquivo = () => {
    if (!importando && !painel?.ocupado) arquivo.click();
  };

  const liberarComprovante = () => {
    if (urlComprovante) URL.revokeObjectURL(urlComprovante);
    urlComprovante = null;
  };

  const nomeDoPrograma = (l) => orcamentos.find((o) => o.id === l.orcamento_id)?.projeto_nome || "";

  // "Conciliada" + o item do extrato (descrição e data) quando ele está na lista carregada;
  // o id interno do item nunca aparece.
  const textoDaConciliacao = (referencia, lancamentoId) => {
    const item = extrato.find((i) => (referencia && i.id === referencia) || (lancamentoId && i.conciliado_com === lancamentoId));
    return item ? ` ${item.descricao} · ${formatarDataCurta(item.data)}` : "";
  };

  async function carregar() {
    // O voluntário não vê números de orçamento (US-08): nem pede os orçamentos.
    const [l, segunda] = await Promise.all([listarLancamentos(filtroDaLista(papel, status)), ehCoordenacao ? listarOrcamentos() : listarExtrato()]);
    if (falhou(l) || !Array.isArray(l.corpo)) return false;
    if (ehCoordenacao) {
      if (falhou(segunda)) return false;
      orcamentos = segunda.corpo;
    } else {
      extratoOk = !falhou(segunda) && Array.isArray(segunda.corpo);
      extrato = extratoOk ? segunda.corpo : [];
    }
    lancamentos = ordenarDespesas(l.corpo, status);
    // A lista da pendência do papel é o contador do menu; nas outras, ele é calculado à parte.
    if (ehPendenciaDoPapel(papel, status)) definirContador(lancamentos.length);
    else atualizarContadorDePendencias(papel);
    return true;
  }

  // ---------- painel da despesa ----------

  function fecharPainel() {
    vez += 1;
    liberarComprovante();
    abertoId = null;
    painel = null;
    desenhar();
  }

  async function carregarHistorico(id, minhaVez) {
    const resposta = await historicoDoLancamento(id);
    if (minhaVez !== vez || !painel) return;
    painel.historico = !falhou(resposta) && Array.isArray(resposta.corpo) ? resposta.corpo : { erro: true };
    desenhar();
  }

  async function carregarDetalhe(lancamento, minhaVez) {
    const resposta = await obterLancamento(lancamento.id);
    if (minhaVez !== vez) return;
    if (falhou(resposta)) {
      painel.erro = mensagemDeErro(resposta, "Não foi possível carregar esta despesa.");
      return desenhar();
    }
    painel.detalhe = resposta.corpo;
    desenhar();
    if (!resposta.corpo.comprovante_url) return;
    const baixado = await baixarArquivo(resposta.corpo.comprovante_url);
    if (minhaVez !== vez) return;
    if (baixado.blob) {
      urlComprovante = URL.createObjectURL(baixado.blob);
      painel.comprovante = { url: urlComprovante, ehPdf: baixado.blob.type === "application/pdf" };
    } else {
      painel.comprovante = { indisponivel: true };
    }
    desenhar();
  }

  async function abrirPainel(lancamento) {
    const minhaVez = ++vez;
    liberarComprovante();
    abertoId = lancamento.id;
    const mesmoValor = itensDoExtratoComMesmoValor(lancamento, extrato);
    painel = { meta: lancamento, detalhe: null, erro: "", ocupado: false, comprovante: null, historico: null, itemId: mesmoValor.length === 1 ? mesmoValor[0].id : null };
    mensagem = null;
    desenhar();
    await Promise.all([carregarHistorico(lancamento.id, minhaVez), ehCoordenacao ? carregarDetalhe(lancamento, minhaVez) : null]);
  }

  async function decidir(acao) {
    const minhaVez = vez;
    painel.ocupado = true;
    painel.erro = "";
    desenhar();
    const resposta = await acao();
    if (minhaVez !== vez) return;
    if (falhou(resposta)) {
      painel.ocupado = false;
      painel.erro = mensagemDeErro(resposta, "Não foi possível concluir. Tente de novo.");
      return desenhar();
    }
    liberarComprovante();
    vez += 1;
    abertoId = null;
    painel = null;
    if (!(await carregar())) lancamentos = lancamentos.filter((l) => l.id !== resposta.corpo?.id);
    desenhar();
  }

  // O mesmo diálogo de motivo da antiga tela de Lançamentos.
  function abrirDialogoDeRejeicao() {
    if (container.querySelector("dialog.dialogo")) return;
    const campo = el("textarea", { id: "motivo", rows: "4", maxlength: String(MOTIVO_MAXIMO + 100), style: "width:100%;box-sizing:border-box;font:13px var(--fonte);padding:8px;border:1px solid var(--borda-campo);border-radius:7px;resize:vertical" });
    const erro = el("p", { role: "alert", style: "color:var(--perigo-texto);font-size:12px;margin:6px 0 0", hidden: true });
    const cancelar = el("button", { type: "button", class: "btn btn--sec" }, "Cancelar");
    const confirmar = el("button", { type: "submit", class: "btn btn--perigo" }, "Rejeitar despesa");
    const dialogo = el(
      "dialog",
      { class: "dialogo", "aria-labelledby": "motivo-titulo" },
      el(
        "form",
        { method: "dialog", novalidate: true },
        el("h2", { id: "motivo-titulo", style: "font-size:15px;margin:0 0 4px" }, "Rejeitar despesa"),
        el("p", { style: "color:var(--texto-suave);font-size:12px;margin:0 0 12px" }, "O motivo aparece para quem enviou, que poderá corrigir e reenviar."),
        el("label", { for: "motivo", class: "campo__rotulo" }, "Motivo da rejeição"),
        campo,
        erro,
        el("div", { style: "display:flex;gap:8px;justify-content:flex-end;margin-top:14px" }, cancelar, confirmar),
      ),
    );
    const fechar = () => dialogo.remove();
    cancelar.addEventListener("click", fechar);
    dialogo.addEventListener("cancel", fechar);
    dialogo.querySelector("form").addEventListener("submit", async (evento) => {
      evento.preventDefault();
      const problema = validarMotivo(campo.value);
      erro.hidden = !problema;
      erro.textContent = problema || "";
      if (problema) return campo.focus();
      confirmar.disabled = true;
      cancelar.disabled = true;
      const resposta = await rejeitarLancamento(painel.meta.id, campo.value.trim());
      if (!falhou(resposta)) {
        fechar();
        return decidir(async () => resposta);
      }
      confirmar.disabled = false;
      cancelar.disabled = false;
      if (resposta.status === 409) {
        fechar();
        painel.erro = mensagemDeErro(resposta, "Esta despesa já foi analisada.");
        return desenhar();
      }
      erro.hidden = false;
      erro.textContent = mensagemDeErro(resposta, "Não foi possível rejeitar. Tente de novo.");
    });
    abrirDocumento(container, dialogo, campo);
  }

  // Aprovar debita o saldo, então pede confirmação antes de enviar (como em Lançamentos).
  function abrirDialogoDeAprovacao() {
    if (container.querySelector("dialog.dialogo")) return;
    const { meta } = painel;
    const origem = document.activeElement;
    const cancelar = el("button", { type: "button", class: "btn btn--sec" }, "Cancelar");
    const confirmar = el("button", { type: "submit", class: "btn primary" }, "Confirmar aprovação");
    const dialogo = el(
      "dialog",
      { class: "dialogo", "aria-labelledby": "aprovar-titulo" },
      el(
        "form",
        { method: "dialog", novalidate: true },
        el("h2", { id: "aprovar-titulo", style: "font-size:15px;margin:0 0 4px" }, "Aprovar despesa"),
        el("p", { style: "color:var(--texto-suave);font-size:12px;margin:0 0 12px" }, `${formatarMoeda(meta.valor)} ${nomeDoPrograma(meta) ? `de ${nomeDoPrograma(meta)}` : "do programa"} serão debitados do saldo do orçamento.`),
        el("div", { style: "display:flex;gap:8px;justify-content:flex-end;margin-top:14px" }, cancelar, confirmar),
      ),
    );
    const fechar = () => {
      dialogo.remove();
      if (origem?.isConnected) origem.focus();
    };
    cancelar.addEventListener("click", fechar);
    dialogo.addEventListener("cancel", fechar);
    dialogo.querySelector("form").addEventListener("submit", (evento) => {
      evento.preventDefault();
      dialogo.remove();
      // Sem showModal o painel continua clicável: só aprova se ainda for a mesma despesa.
      if (painel?.meta?.id === meta.id) decidir(() => aprovarLancamento(meta.id));
    });
    abrirDocumento(container, dialogo, confirmar);
  }

  async function conciliar(item, lancamento) {
    const resposta = await decidirConciliacao(item, lancamento);
    if (resposta) mensagem = { texto: `${formatarMoeda(lancamento.valor)} · ${lancamento.descricao} conciliada com ${item.descricao}.`, erro: false };
    desenhar();
  }

  async function decidirConciliacao(item, lancamento) {
    const minhaVez = vez;
    painel.ocupado = true;
    painel.erro = "";
    desenhar();
    const resposta = await conciliarLancamento(lancamento.id, item.id);
    if (minhaVez !== vez) return null;
    if (falhou(resposta)) {
      painel.ocupado = false;
      painel.erro = mensagemDeErro(resposta, "Não foi possível conciliar. Tente de novo.");
      return null;
    }
    vez += 1;
    abertoId = null;
    painel = null;
    if (!(await carregar())) {
      mensagem = { texto: "Conciliada, mas não foi possível atualizar a lista. Recarregue a página.", erro: true };
      return null;
    }
    return resposta;
  }

  // ---------- importar extrato (o que era da Conciliação) ----------

  async function importar(escolhido) {
    if (escolhido.size > LIMITE_ARQUIVO_EXTRATO) {
      mensagem = { texto: "Arquivo acima de 1 MB.", erro: true };
      return desenhar();
    }
    importando = true;
    mensagem = null;
    desenhar();
    const resposta = await importarExtrato(escolhido);
    importando = false;
    if (falhou(resposta)) {
      mensagem = { texto: mensagemDeErro(resposta, "Não foi possível importar o extrato. Tente de novo."), erro: true };
      return desenhar();
    }
    mensagem = { texto: mensagemDaImportacao(resposta.corpo || {}), erro: false };
    if (!(await carregar())) mensagem = { texto: "Extrato importado, mas não foi possível atualizar a lista. Recarregue a página.", erro: true };
    desenhar();
  }

  // ---------- categorias (lista única da instituição; só a Coordenação) ----------

  function abrirCategorias() {
    if (container.querySelector("dialog.dialogo")) return;
    let lista = [];
    const itens = el("ul", { class: "categorias" });
    const erro = el("p", { role: "alert", style: "color:var(--perigo-texto);font-size:12px;margin:8px 0 0", hidden: true });
    const campo = el("input", { id: "nova-categoria", class: "entrada", type: "text", maxlength: "60", autocomplete: "off" });
    const incluir = el("button", { type: "submit", class: "btn primary" }, "Incluir");
    const fecharBotao = el("button", { type: "button", class: "btn btn--sec" }, "Fechar");

    const mostrarErro = (texto) => {
      erro.hidden = !texto;
      erro.textContent = texto || "";
    };

    function desenharLista() {
      limpar(itens).append(
        ...(lista.length
          ? lista.map((nome) =>
              el(
                "li",
                { class: "categoria" },
                el("span", { class: "categoria__nome" }, nome),
                el("button", { type: "button", class: "btn btn--sec btn--pequeno", "aria-label": `Retirar ${nome}`, onclick: () => retirar(nome) }, "Retirar"),
              ),
            )
          : [el("li", { class: "categoria categoria--vazia" }, "Nenhuma categoria cadastrada.")]),
      );
    }

    async function recarregar() {
      const resposta = await listarCategorias();
      if (falhou(resposta) || !Array.isArray(resposta.corpo)) return mostrarErro(mensagemDeErro(resposta, "Não foi possível carregar as categorias."));
      lista = resposta.corpo;
      desenharLista();
    }

    async function retirar(nome) {
      mostrarErro("");
      const resposta = await retirarCategoria(nome);
      if (falhou(resposta)) return mostrarErro(mensagemDeErro(resposta, "Não foi possível retirar a categoria. Tente de novo."));
      await recarregar();
    }

    const dialogo = el(
      "dialog",
      { class: "dialogo", "aria-labelledby": "categorias-titulo" },
      el(
        "form",
        { method: "dialog", novalidate: true },
        el("h2", { id: "categorias-titulo", style: "font-size:15px;margin:0 0 4px" }, "Categorias"),
        el("p", { style: "color:var(--texto-suave);font-size:12px;margin:0 0 8px" }, "A lista única que a equipe usa ao lançar uma despesa. Retirar não muda as despesas já lançadas."),
        itens,
        el("label", { for: "nova-categoria", class: "campo__rotulo" }, "Nova categoria"),
        el("div", { style: "display:flex;gap:8px" }, campo, incluir),
        erro,
        el("div", { style: "display:flex;justify-content:flex-end;margin-top:14px" }, fecharBotao),
      ),
    );
    const fechar = () => dialogo.remove();
    fecharBotao.addEventListener("click", fechar);
    dialogo.addEventListener("cancel", fechar);
    dialogo.querySelector("form").addEventListener("submit", async (evento) => {
      evento.preventDefault();
      const nome = campo.value.trim();
      if (!nome) {
        mostrarErro("Informe o nome da categoria.");
        return campo.focus();
      }
      mostrarErro("");
      incluir.disabled = true;
      const resposta = await incluirCategoria(nome);
      incluir.disabled = false;
      if (falhou(resposta)) return mostrarErro(mensagemDeErro(resposta, "Não foi possível incluir a categoria. Tente de novo."));
      campo.value = "";
      await recarregar();
    });
    desenharLista();
    abrirDocumento(container, dialogo, campo);
    return recarregar();
  }

  // ---------- desenho ----------

  function comprovante(p) {
    if (!p.detalhe?.comprovante_url) return null;
    const caixa = { style: "margin:12px 0;border:1px solid var(--borda);border-radius:8px;background:var(--fundo-suave);min-height:120px;display:flex;align-items:center;justify-content:center;overflow:hidden" };
    if (!p.comprovante) return el("div", caixa, el("span", { style: "color:var(--texto-suave);font-size:12px" }, "Carregando comprovante…"));
    if (p.comprovante.indisponivel) return el("div", caixa, el("span", { style: "color:var(--texto-suave);font-size:12px" }, "Comprovante indisponível agora."));
    if (p.comprovante.ehPdf) {
      return el("div", caixa, el("a", { class: "btn btn--sec", href: p.comprovante.url, target: "_blank", rel: "noopener" }, "Abrir comprovante"));
    }
    return el("div", caixa, el("img", { src: p.comprovante.url, alt: "Comprovante da despesa", style: "max-width:100%;max-height:260px;display:block" }));
  }

  function historico(p) {
    let corpo;
    if (p.historico === null) corpo = el("p", { class: "carregando" }, "Carregando…");
    else if (p.historico.erro) corpo = el("p", { style: "color:var(--texto-suave);font-size:12px;margin:0" }, "Não foi possível carregar o histórico.");
    else if (!p.historico.length) corpo = el("p", { style: "color:var(--texto-suave);font-size:12px;margin:0" }, "Nada registrado ainda.");
    else corpo = el("ul", { class: "despesas__historico" }, p.historico.map((evento) => el("li", {}, linhaDoHistorico(evento))));
    return el("section", { class: "despesas__secao" }, el("h2", {}, "Histórico"), corpo);
  }

  /** Desabilita os botões de `acoes` enquanto a despesa é enviada. */
  function bloqueadas(bloco, ocupado) {
    if (ocupado) bloco.querySelectorAll("button").forEach((b) => { b.disabled = true; });
    return bloco;
  }

  function cabecalhoDoPainel(etiqueta) {
    return el(
      "div",
      { style: "display:flex;justify-content:space-between;align-items:center;gap:8px" },
      etiqueta,
      el("button", { type: "button", class: "btn btn--sec btn--pequeno", "aria-label": "Fechar painel", onclick: fecharPainel }, icone("fechar")),
    );
  }

  function painelDaCoordenacao() {
    const { meta, detalhe, erro, ocupado } = painel;
    const situacao = detalhe?.status || meta.status;
    const dados = [linhaDeDados("Programa", nomeDoPrograma(meta)), linhaDeDados("Categoria", detalhe?.categoria || meta.categoria)];
    const data = detalhe?.data_despesa || meta.data_despesa;
    if (data) dados.push(linhaDeDados("Data", formatarData(data), "num"));
    const autor = nomeDoAutor(meta.autor_id);
    if (autor) dados.push(linhaDeDados("Lançada por", autor));
    return el(
      "aside",
      { class: "painel-lateral", "aria-label": "Despesa" },
      cabecalhoDoPainel(el("span", { class: `etiqueta etiqueta--${situacao}` }, ROTULO_STATUS[situacao] || situacao)),
      el("div", { class: "num", style: "font-size:22px;font-weight:600;margin-top:10px" }, formatarMoeda(meta.valor)),
      el("div", { style: "color:var(--texto-medio)" }, detalhe?.descricao || meta.descricao),
      detalhe ? comprovante(painel) : erro ? null : el("p", { class: "carregando" }, "Carregando…"),
      el("dl", { style: "display:grid;grid-template-columns:auto 1fr;gap:6px 14px;font-size:12px;margin:8px 0 0" }, dados.flat()),
      situacao === "rejeitado" && (detalhe?.motivo_rejeicao || meta.motivo_rejeicao)
        ? el("p", { style: "font-size:12px;margin:12px 0 0;color:var(--rejeitado-texto)" }, el("strong", {}, "Motivo: "), detalhe?.motivo_rejeicao || meta.motivo_rejeicao)
        : null,
      situacao === "pendente" && detalhe?.motivos_rejeicao_anteriores?.length
        ? el("p", { style: "font-size:12px;margin:12px 0 0;color:var(--texto-suave)" }, el("strong", {}, "Rejeitada antes: "), detalhe.motivos_rejeicao_anteriores.join(" · "))
        : null,
      (detalhe || meta).conciliado
        ? el("p", { style: "margin:12px 0 0;font-size:12px" }, el("span", { class: "etiqueta etiqueta--conciliado" }, "Conciliada"), textoDaConciliacao(detalhe?.referencia_extrato, meta.id))
        : null,
      erro ? el("p", { role: "alert", style: "color:var(--perigo-texto);font-size:12px;margin:12px 0 0" }, erro) : null,
      detalhe && situacao === "pendente"
        ? el("div", { style: "margin-top:16px;display:flex;justify-content:flex-end" }, bloqueadas(acoes({ principal: { rotulo: "Aprovar", aoClicar: abrirDialogoDeAprovacao }, secundarias: [{ rotulo: "Rejeitar", aoClicar: abrirDialogoDeRejeicao }] }), ocupado))
        : null,
      historico(painel),
    );
  }

  function painelDoVoluntario() {
    const { meta, erro, ocupado, itemId } = painel;
    let conciliacao;
    if (meta.conciliado) {
      conciliacao = el("p", { style: "margin:12px 0 0;font-size:12px" }, el("span", { class: "etiqueta etiqueta--conciliado" }, "Conciliada"), textoDaConciliacao(meta.referencia_extrato, meta.id));
    } else {
      const candidatos = itensDoExtratoComMesmoValor(meta, extrato);
      const escolhido = candidatos.find((i) => i.id === itemId) || null;
      const linhas = candidatos.map((i) => {
        const marcado = i.id === itemId;
        return el(
          "button",
          { type: "button", role: "radio", "aria-checked": String(marcado), class: `despesas__item-extrato${marcado ? " despesas__item-extrato--escolhido" : ""}`, onclick: () => { painel.itemId = i.id; desenhar(); } },
          el("span", { style: "display:flex;gap:8px;align-items:center;min-width:0" }, marcador(marcado), el("span", {}, i.descricao, el("small", {}, formatarDataCurta(i.data)))),
          el("span", { class: "num" }, valorDoExtrato(i.valor)),
        );
      });
      conciliacao = el(
        "section",
        { class: "despesas__secao" },
        el("p", { class: "despesas__rotulo" }, "No extrato, mesmo valor:"),
        !extratoOk
          ? el("p", { role: "alert", style: "color:var(--perigo-texto);font-size:12px;margin:0" }, "Não foi possível carregar o extrato. Verifique a conexão e tente de novo.")
          : linhas.length
            ? el("div", { class: "despesas__extrato", role: "radiogroup", "aria-label": "Itens do extrato com o mesmo valor" }, linhas)
            : el("p", { style: "color:var(--texto-suave);font-size:12px;margin:0" }, "Nenhum item do extrato com o mesmo valor."),
        escolhido
          ? el("div", { style: "margin-top:10px;display:flex;justify-content:flex-end" }, bloqueadas(acoes({ principal: { rotulo: "Conciliar", aoClicar: () => conciliar(escolhido, meta) } }), ocupado || importando))
          : null,
      );
    }
    return el(
      "aside",
      { class: "painel-lateral", "aria-label": "Despesa" },
      cabecalhoDoPainel(el("strong", {}, meta.descricao)),
      el("div", { class: "num", style: "font-size:22px;font-weight:600;margin-top:10px" }, formatarMoeda(meta.valor)),
      meta.aprovado_em ? el("div", { style: "color:var(--texto-suave);font-size:12px" }, `aprovada ${tempoRelativo(meta.aprovado_em)}`) : null,
      conciliacao,
      erro ? el("p", { role: "alert", style: "color:var(--perigo-texto);font-size:12px;margin:12px 0 0" }, erro) : null,
      historico(painel),
    );
  }

  function detalheDaLinha(l, agora) {
    if (ehCoordenacao) return [nomeDoAutor(l.autor_id), nomeDoPrograma(l), l.categoria].filter(Boolean).join(" · ");
    if (l.conciliado) return "conciliada";
    return l.aprovado_em ? `aprovada ${tempoRelativo(l.aprovado_em, agora)}` : "";
  }

  function linha(l, agora) {
    return el(
      "button",
      { type: "button", class: `despesas__linha${l.id === abertoId ? " despesas__linha--aberta" : ""}`, "aria-pressed": String(l.id === abertoId), onclick: () => abrirPainel(l) },
      el(
        "span",
        { class: "despesas__texto" },
        el("span", { class: "despesas__descricao" }, l.descricao || l.categoria),
        status === "todos" && ehCoordenacao ? el("span", { class: `etiqueta etiqueta--${l.status}`, style: "margin-left:8px" }, ROTULO_STATUS[l.status] || l.status) : null,
        el("small", {}, detalheDaLinha(l, agora)),
      ),
      el(
        "span",
        { class: "despesas__valor" },
        el("span", { class: "num" }, formatarMoeda(l.valor)),
        !ehCoordenacao && precisaDestaque(l, agora) ? el("span", { class: "etiqueta etiqueta--atraso" }, "+7 dias") : null,
      ),
    );
  }

  function aviso() {
    if (!mensagem) return null;
    return el("p", { role: mensagem.erro ? "alert" : "status", style: `margin:0 0 12px;color:${mensagem.erro ? "var(--perigo-texto)" : "var(--ativo-texto)"}` }, mensagem.texto);
  }

  function semExtrato() {
    return [
      el("div", { class: "despesas__topo" }, el("h1", {}, "Despesas")),
      arquivo,
      aviso(),
      el(
        "section",
        { class: "caixa inicio__destaque" },
        el("p", { class: "inicio__destaque-texto" }, "Importe o extrato do banco para começar"),
        el("button", { type: "button", class: "btn primary", disabled: importando, onclick: escolherArquivo }, importando ? "Importando…" : "Importar extrato"),
      ),
    ];
  }

  function desenhar() {
    // Sem extrato importado, o voluntário não tem o que conciliar: só o convite para importar.
    if (!ehCoordenacao && extratoOk && extrato.length === 0) return limpar(raiz).append(...semExtrato().filter(Boolean));

    const agora = new Date();
    const secundarias = [{ rotulo: "Importar extrato", aoClicar: escolherArquivo }];
    if (ehCoordenacao) secundarias.push({ rotulo: "Categorias", aoClicar: abrirCategorias });
    const seletor = el(
      "select",
      { class: "despesas__seletor entrada", "aria-label": "Quais despesas", onchange: (e) => navegar(`#/despesas?status=${encodeURIComponent(e.target.value)}`) },
      opcoesDoSeletor(papel).map((o) => el("option", { value: o.status, selected: o.status === status }, o.rotulo)),
    );
    const lista = lancamentos.length
      ? el("div", { class: "despesas__lista" }, lancamentos.map((l) => linha(l, agora)))
      : el("p", { class: "vazio" }, "Nenhuma despesa aqui.");
    limpar(raiz).append(
      ...[
        el("div", { class: "despesas__topo" }, el("h1", {}, "Despesas"), acoes({ secundarias })),
        arquivo,
        el("div", { style: "margin-bottom:12px" }, seletor),
        importando ? el("p", { class: "carregando", role: "status" }, "Importando…") : aviso(),
        el(
          "div",
          { style: "position:relative;min-height:440px" },
          el("div", { class: "caixa", style: painel ? "width:calc(100% - 316px)" : "" }, lista),
          painel ? (ehCoordenacao ? painelDaCoordenacao() : painelDoVoluntario()) : null,
        ),
      ].filter(Boolean),
    );
  }

  // Os diálogos ficam fora de "raiz" para sobreviver aos redesenhos.
  const raiz = el("div", { class: "despesas" });
  limpar(container).append(raiz, el("p", { class: "carregando" }, "Carregando…"));
  if (!(await carregar())) {
    limpar(container).append(el("h1", {}, "Despesas"), el("p", { class: "aviso-tela", role: "alert" }, "Não foi possível carregar as despesas. Verifique a conexão e tente de novo."));
    return;
  }
  container.querySelector(".carregando")?.remove();
  desenhar();
  const alvo = parametros.abrir ? lancamentos.find((l) => l.id === parametros.abrir) : null;
  if (alvo) await abrirPainel(alvo);
}
