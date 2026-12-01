// Importação de cadastros ligada à API da T-84 (T-85 · US-14), só a carga (sem o piloto
// do protótipo):
//
// - Carga de dados: escolher o CSV, conferir a prévia (o resultado de cada linha, sem
//   gravar nada), corrigir na própria conferência as linhas com pendência ou que não
//   entrariam (a prévia é refeita na hora) e importar. Depois da carga, o resultado: totais comparados com a origem,
//   a amostra conferida e as divergências.
// - Histórico: as cargas realizadas, cada uma com o seu resultado.
//
// Quem decide o acesso é a API (coordenação e administração); a tela mostra o 403 como
// acesso restrito.

import * as api from "../base/api.js";
import { ErroApi } from "../base/api.js";
import { carregarNaTela } from "../base/estados.js";
import { el, secao } from "../base/dom.js";
import { abrirFormulario, campo, selecao } from "../base/formulario.js";

const API_PADRAO = {
  previaDeImportacao: api.previaDeImportacao,
  importarCadastros: api.importarCadastros,
  listarImportacoes: api.listarImportacoes,
  obterImportacao: api.obterImportacao,
  listarProgramas: api.listarProgramas,
};

export const COLUNAS = ["nome", "nascimento", "responsavel", "familia", "programa"];
/** Linhas que podem ser corrigidas na conferência (as que não entram completas). */
export const corrigivel = (l) => l.resultado === "importado_com_pendencia" || l.resultado === "nao_importado";

export const ARQUIVO_DE_EXEMPLO = [
  "nome,nascimento,responsavel,familia,programa",
  "Helena Exemplo,2014-04-10,Marina Exemplo,Exemplo,Semear",
  "Arthur Exemplo,2012-06-20,Marina Exemplo,Exemplo,Semear",
  "Cadastro sem responsavel,2013-02-01,,Modelo,Semear",
  "Cadastro sem nascimento,,Joana Modelo,Modelo,Semear",
  "",
].join("\n");

// Arquivos maiores que isto passam do limite da API.
const TAMANHO_MAXIMO = 1_900_000;

const TOM_DO_RESULTADO = { importado: "green", importado_com_pendencia: "amber", nao_importado: "red", ja_cadastrado: "gray" };

// --- Apoio ---------------------------------------------------------------------------

export const dataBr = (iso) => (iso ? String(iso).slice(0, 10).split("-").reverse().join("/") : "—");
const hora = (iso) => (iso ? new Date(iso).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }) : "");
const badge = (texto, tom = "") => el("span", { class: `badge ${tom}`.trim() }, texto);
const vazio = (titulo, texto) => el("div", { class: "empty" }, el("h2", {}, titulo), el("p", {}, texto));
const aviso = (texto, tom = "") => el("div", { class: `info-box ${tom}`.trim() }, el("span", {}, texto));
const stat = (rotulo, valor, nota) =>
  el("div", { class: "stat" }, el("div", { class: "stat-top" }, rotulo), el("div", { class: "stat-value" }, String(valor)), el("div", { class: "stat-note" }, nota));

function cartao(titulo, subtitulo, corpo) {
  return el(
    "section",
    { class: "card" },
    el("div", { class: "card-head" }, el("div", {}, el("h2", {}, titulo), subtitulo ? el("small", {}, subtitulo) : null)),
    el("div", { class: "card-body" }, corpo),
  );
}

function tabela(cabecalhos, linhas) {
  return el(
    "div",
    { class: "table-wrap" },
    el("table", {}, el("thead", {}, el("tr", {}, cabecalhos.map((c) => el("th", { scope: "col" }, c)))), el("tbody", {}, linhas)),
  );
}

/** Campo do CSV entre aspas quando tem separador, aspas ou quebra de linha. */
const celula = (valor) => {
  const texto = String(valor ?? "");
  return /[",;\n\r]/.test(texto) ? `"${texto.replace(/"/g, '""')}"` : texto;
};

/** O arquivo de novo, a partir das linhas da conferência (na mesma ordem). */
export function montarCsv(linhas) {
  return [COLUNAS.join(","), ...linhas.map((l) => COLUNAS.map((c) => celula(l[c])).join(","))].join("\n") + "\n";
}

/** "10/04/2014" ou "2014-04-10" → "2014-04-10" (para o campo de data); outro formato → "". */
export function dataIso(texto) {
  const valor = String(texto || "").trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(valor)) return valor;
  const br = valor.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  return br ? `${br[3]}-${br[2]}-${br[1]}` : "";
}

const motivoDoErro = (erro) => (erro instanceof ErroApi ? erro.detalhe || erro.message : "Não foi possível ler o arquivo. Tente de novo.");

/** Quantas linhas entram no banco (completas e com pendência). */
export const importaveis = (totais) => totais.importados + totais.com_pendencia;

/** Problema do arquivo escolhido (ou vazio). */
export function validarArquivo(arquivo) {
  if (!arquivo) return "Escolha o arquivo CSV de cadastros.";
  if (!/\.csv$/i.test(arquivo.name)) return "Use um arquivo .csv (no Excel: Salvar como → CSV).";
  if (arquivo.size > TAMANHO_MAXIMO) return "O arquivo passa de 1,9 MB. Divida os cadastros em mais de uma carga.";
  return "";
}

function baixarExemplo() {
  const link = el("a", { href: `data:text/csv;charset=utf-8,${encodeURIComponent(ARQUIVO_DE_EXEMPLO)}`, download: "cadastros-exemplo-mdca.csv" });
  document.body.append(link);
  link.click();
  link.remove();
}

function totais(t, { carga = false } = {}) {
  return el(
    "div",
    { class: "stats" },
    stat("Linhas de origem", t.total_linhas, "registros lidos no arquivo"),
    stat(carga ? "Importados" : "Prontos", t.importados, carga ? "cadastros criados completos" : "entram completos"),
    stat("Com pendência", t.com_pendencia, carga ? "importados para conferência" : "entram para conferência"),
    stat("Não importados", t.nao_importados + t.ja_cadastrados, t.ja_cadastrados ? `${t.ja_cadastrados} já cadastrados` : "corrigir na origem"),
  );
}

function tabelaDeLinhas(linhas, { conferencia = false, corrigir = null, editadas = new Set() } = {}) {
  return tabela(
    ["Linha", "Nome", "Nascimento", "Programa", "Resultado", ...(conferencia ? ["Amostra"] : []), ...(corrigir ? [""] : [])],
    linhas.map((l, i) =>
      el(
        "tr",
        {},
        el("td", {}, String(l.linha)),
        el("td", {}, l.nome || "Não informado", l.responsavel ? el("small", {}, `Responsável: ${l.responsavel}`) : null),
        el("td", {}, l.nascimento || "—"),
        el("td", {}, l.programa || "—"),
        el(
          "td",
          {},
          badge(l.resultado_nome, TOM_DO_RESULTADO[l.resultado]),
          l.motivo && l.motivo !== l.resultado_nome ? el("small", {}, l.motivo) : null,
          editadas.has(i) ? el("small", { class: "texto-corrigido" }, "Corrigida na conferência") : null,
        ),
        ...(conferencia ? [el("td", {}, l.conferencia ? badge(l.conferencia === "confere" ? "Confere" : "Divergente", l.conferencia === "confere" ? "green" : "red") : "—")] : []),
        ...(corrigir ? [el("td", {}, corrigivel(l) ? el("button", { type: "button", class: "btn small", onclick: () => corrigir(i) }, "Corrigir") : null)] : []),
      ),
    ),
  );
}

// --- Resultado de uma carga ------------------------------------------------------------

function resultado(carga) {
  const amostra = carga.linhas.filter((l) => l.conferencia);
  return el(
    "div",
    { class: "stack" },
    aviso(
      `${carga.nome_arquivo} · importado por ${carga.usuario} em ${dataBr(carga.criado_em)} às ${hora(carga.criado_em)}. ` +
        "Os totais batem com a origem: cada linha do arquivo tem um resultado.",
    ),
    totais(carga.totais, { carga: true }),
    secao(
      "Amostra conferida",
      `${carga.amostra_conferida} cadastros lidos de novo e comparados com a linha de origem · ${carga.amostra_divergente} divergentes`,
      amostra.length ? tabelaDeLinhas(amostra, { conferencia: true }) : el("p", { class: "muted" }, "Nenhum cadastro criado nesta carga."),
    ),
    secao(
      "Divergências registradas",
      "Linhas que não entraram completas: corrija na origem e importe de novo (quem já entrou não é duplicado)",
      carga.divergencias.length ? tabelaDeLinhas(carga.divergencias) : el("p", { class: "muted" }, "Nenhuma divergência nesta carga."),
    ),
    el("div", { class: "actions" }, el("a", { class: "btn primary", href: "#/pessoas" }, "Consultar pessoas"), el("a", { class: "btn", href: "#/importacao" }, "Nova carga")),
  );
}

/** Uma carga do histórico, com o resultado completo. */
export function mostrarCarga(container, importacaoId, substitutos = {}) {
  const chamadas = { ...API_PADRAO, ...substitutos };
  return carregarNaTela(container, () => chamadas.obterImportacao(importacaoId), resultado);
}

// --- Carga de dados ---------------------------------------------------------------------

/** Escolher o arquivo → prévia → importar → resultado. */
export function mostrarImportacao(container, { avisar = () => {}, ...substitutos } = {}) {
  const chamadas = { ...API_PADRAO, ...substitutos };

  function escolher(problema = "") {
    const arquivo = el("input", { type: "file", name: "csv", accept: ".csv,text/csv", "aria-label": "Arquivo CSV de cadastros" });
    const erro = el("div", { class: "error-message", role: "alert", hidden: !problema }, problema);
    const conferir = el("button", { type: "submit", class: "btn primary" }, "Conferir arquivo");

    async function enviar(evento) {
      evento.preventDefault();
      // O app tem um tratador global de submit para os formulários do protótipo.
      evento.stopPropagation();
      const escolhido = arquivo.files?.[0];
      const motivo = validarArquivo(escolhido);
      if (motivo) {
        erro.textContent = motivo;
        erro.hidden = false;
        return;
      }
      conferir.disabled = true;
      const conteudo = await escolhido.text();
      try {
        const previa = await chamadas.previaDeImportacao({ nome_arquivo: escolhido.name, conteudo });
        container.replaceChildren(conferencia(escolhido.name, conteudo, previa));
      } catch (e) {
        conferir.disabled = false;
        erro.textContent = motivoDoErro(e);
        erro.hidden = false;
      }
    }

    container.replaceChildren(
      cartao(
        "Trazer os cadastros existentes",
        "Primeiro a conferência do arquivo; nada é gravado até você confirmar",
        el(
          "div",
          {},
          aviso(
            "CSV com as colunas nome, nascimento, responsavel, familia e programa (vírgula ou ponto e vírgula). " +
              "Data em AAAA-MM-DD ou DD/MM/AAAA; programa pelo nome. Registros incompletos entram com pendência, " +
              "sem bloquear os demais, e reimportar o mesmo arquivo não duplica ninguém.",
          ),
          el("div", { class: "actions afastado-baixo" }, el("button", { type: "button", class: "btn", onclick: baixarExemplo }, "Baixar arquivo de exemplo")),
          el(
            "form",
            { novalidate: true, onsubmit: enviar },
            erro,
            el("div", { class: "dropzone" }, el("p", {}, "Selecione o arquivo de cadastros"), arquivo),
            el("div", { class: "afastado actions" }, conferir),
          ),
        ),
      ),
    );
  }

  function conferencia(nome, conteudo, previa, editadas = new Set()) {
    async function corrigir(indice) {
      const linha = previa.linhas[indice];
      const programas = await chamadas.listarProgramas().catch(() => []);
      const entradas = {
        nome: el("input", { name: "nome", type: "text", maxlength: 200 }),
        nascimento: el("input", { name: "nascimento", type: "date" }),
        responsavel: el("input", { name: "responsavel", type: "text", maxlength: 200 }),
        familia: el("input", { name: "familia", type: "text", maxlength: 200 }),
        programa: selecao("programa", programas.map((p) => [p.nome, p.nome]), { vazio: "Selecione o programa" }),
      };
      entradas.nome.value = linha.nome || "";
      entradas.nascimento.value = dataIso(linha.nascimento);
      entradas.responsavel.value = linha.responsavel || "";
      entradas.familia.value = linha.familia || "";
      const atual = programas.find((p) => [p.nome, p.id, p.identificador].some((v) => v && String(v).toLowerCase() === String(linha.programa || "").toLowerCase()));
      entradas.programa.value = atual ? atual.nome : "";
      let novaPrevia;
      let novoConteudo;
      abrirFormulario({
        titulo: `Corrigir a linha ${linha.linha}`,
        aviso: aviso(`${linha.resultado_nome}${linha.motivo && linha.motivo !== linha.resultado_nome ? `: ${linha.motivo}` : ""}. A correção vale só para esta carga; o arquivo de origem não muda.`, "amber"),
        campos: [
          campo("corrigir-nome", "Nome", entradas.nome, { largo: true }),
          campo("corrigir-nascimento", "Nascimento", entradas.nascimento),
          campo("corrigir-programa", "Programa", entradas.programa),
          campo("corrigir-responsavel", "Responsável legal", entradas.responsavel),
          campo("corrigir-familia", "Família", entradas.familia),
        ],
        botao: "Salvar e conferir de novo",
        enviar: async () => {
          const corrigida = Object.fromEntries(COLUNAS.map((c) => [c, entradas[c].value.trim()]));
          const linhas = previa.linhas.map((l, i) => (i === indice ? { ...l, ...corrigida } : l));
          novoConteudo = montarCsv(linhas);
          novaPrevia = await chamadas.previaDeImportacao({ nome_arquivo: nome, conteudo: novoConteudo });
        },
        aoConcluir: () => container.replaceChildren(conferencia(nome, novoConteudo, novaPrevia, new Set([...editadas, indice]))),
      });
    }

    const quantos = importaveis(previa.totais);
    const importar = el("button", { type: "button", class: "btn primary", disabled: quantos === 0 }, quantos === 1 ? "Importar 1 registro" : `Importar ${quantos} registros`);
    const erro = el("div", { class: "error-message", role: "alert", hidden: true });
    importar.addEventListener("click", async () => {
      importar.disabled = true;
      try {
        const carga = await chamadas.importarCadastros({ nome_arquivo: nome, conteudo });
        avisar(`${importaveis(carga.totais)} cadastros importados.`);
        container.replaceChildren(resultado(carga));
      } catch (e) {
        importar.disabled = false;
        erro.textContent = motivoDoErro(e);
        erro.hidden = false;
      }
    });
    return el(
      "div",
      { class: "stack" },
      totais(previa.totais),
      cartao(
        "Conferência da importação",
        `${nome}${editadas.size ? ` · ${editadas.size === 1 ? "1 linha corrigida" : `${editadas.size} linhas corrigidas`}` : ""} · nada foi gravado ainda`,
        el(
          "div",
          { class: "stack" },
          previa.linhas.some(corrigivel) ? aviso("Use Corrigir para completar uma linha aqui mesmo, sem mexer no arquivo: a conferência é refeita na hora.") : null,
          tabelaDeLinhas(previa.linhas, { corrigir, editadas }),
          erro,
          el(
            "div",
            { class: "actions" },
            el("button", { type: "button", class: "btn", onclick: () => escolher() }, "Escolher outro arquivo"),
            importar,
          ),
        ),
      ),
    );
  }

  escolher();
  return Promise.resolve();
}

// --- Histórico -------------------------------------------------------------------------

/** Cargas realizadas, da mais recente para a mais antiga. */
export function mostrarHistorico(container, substitutos = {}) {
  const chamadas = { ...API_PADRAO, ...substitutos };
  return carregarNaTela(container, () => chamadas.listarImportacoes(), (cargas) =>
    cartao(
      "Cargas realizadas",
      "Cada carga guarda o resultado de todas as linhas do arquivo",
      cargas.length
        ? tabela(
            ["Arquivo", "Data", "Linhas de origem", "Importados", "Com pendência", "Não importados", ""],
            cargas.map((c) =>
              el(
                "tr",
                {},
                el("td", {}, c.nome_arquivo, el("small", {}, c.usuario)),
                el("td", {}, dataBr(c.criado_em), el("small", {}, hora(c.criado_em))),
                el("td", {}, String(c.totais.total_linhas)),
                el("td", {}, String(c.totais.importados)),
                el("td", {}, String(c.totais.com_pendencia)),
                el("td", {}, String(c.totais.nao_importados + c.totais.ja_cadastrados)),
                el("td", {}, el("a", { class: "btn small", href: `#/importacao/${encodeURIComponent(c.id)}` }, "Ver carga")),
              ),
            ),
          )
        : vazio("Nenhuma carga realizada", "As cargas importadas aparecem aqui."),
    ),
  );
}
