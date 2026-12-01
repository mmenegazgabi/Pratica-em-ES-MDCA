// Computador: barra lateral por papel, rotas por hash e carga de cada tela em telas/<tela>.js.
import { el, limpar } from "./base/dom.js";
import { logo } from "./base/logo.js";
import { icone } from "./base/icones.js";
import { lerRota, rotaPermitida } from "./base/rotas.js";
import { contadorDefinido, reaplicarContador, valorDoContador } from "./base/contador.js";
import { atualizarContadorDePendencias } from "./telas/inicio.js";
import { PAPEIS, escolherPapel, lerSessao, papeisDoFinanceiro } from "./base/sessao.js";
import { atualizarUsuario, lerSessao as lerSessaoDaPlataforma, sair as sairDaPlataforma } from "../Shared/plataforma.js";
import { menuDaPlataforma, sincronizarPapel } from "../Shared/menu-plataforma.js";

const INICIO_DA_PLATAFORMA = "../";
const AUDITORIA_UNICA = "../Gestao/#/auditoria";
const RELATORIOS_NA_GESTAO = "../Gestao/#/relatorios";
const INICIO_DA_DIRECAO = "../Gestao/#/inicio";
// Projetos, Projeto e Painel viraram Programas, na Gestão. A Direção não tem Programas no
// menu: a lista dela é o Início.
const PROGRAMAS_NA_GESTAO = { coordenacao: "../Gestao/#/programas", direcao: INICIO_DA_DIRECAO };

export { definirContador } from "./base/contador.js";

function iniciais(nome) {
  return nome.trim().split(/\s+/).slice(0, 2).map((p) => p[0]?.toUpperCase() || "").join("");
}

/** Monta o aplicativo dentro de `raiz`; `redirecionar` leva à página inicial ou ao app do celular. */
export function iniciar(raiz, { redirecionar = (destino) => window.location.assign(destino) } = {}) {
  let vez = 0;

  const navegar = (hash) => {
    if (window.location.hash === hash) mostrarTela();
    else window.location.hash = hash;
  };

  async function sair() {
    await sairDaPlataforma();
    redirecionar(INICIO_DA_PLATAFORMA);
  }

  function itemDoMenu({ href, rotulo, icone: nomeDoIcone, ativo, contador }) {
    return el(
      "a",
      { class: "lateral__item", href, "aria-current": ativo ? "page" : false },
      icone(nomeDoIcone),
      rotulo,
      // O valor vem de base/contador.js (definirContador), aplicado depois de desenhar.
      contador === undefined ? null : el("span", { class: "lateral__contador", "data-contador": true, hidden: true }, "0"),
    );
  }

  const temNoMenu = (papel, id) => menuDaPlataforma(papel, { modulo: "financeiro" }).some((item) => item.id === id);

  /** Itens do menu único da plataforma (Shared/menu-plataforma.js) para o papel em uso. */
  function itensDoMenu(sessao, tela) {
    return menuDaPlataforma(sessao.papel, { modulo: "financeiro", atual: tela, contadores: { despesas: valorDoContador() } });
  }

  function barraLateral(sessao, itens, variosPapeis) {
    // Os itens da Gestão abrem lá com o mesmo papel.
    sincronizarPapel(sessao.papel, { para: "gestao" });
    return el(
      "aside",
      // Mesma largura nos três módulos, para o menu não pular ao trocar de módulo.
      { class: "lateral lateral--unica" },
      el("div", { class: "lateral__marca" }, logo()),
      el("nav", { class: "lateral__menu", "aria-label": "Seções" }, itens.map(itemDoMenu)),
      el(
        "div",
        { class: "lateral__usuario" },
        el(
          "div",
          { class: "lateral__pessoa" },
          el("div", { class: "lateral__avatar" }, iniciais(sessao.nome)),
          el("div", { class: "lateral__nome" }, sessao.nome, el("small", {}, PAPEIS[sessao.papel])),
        ),
        variosPapeis ? el("button", { type: "button", class: "lateral__trocar", onclick: () => navegar("#/papel") }, "Trocar papel") : null,
        el("button", { type: "button", class: "lateral__trocar", onclick: sair }, "Sair"),
      ),
    );
  }

  async function carregarTela(container, tela, parametros, sessao, minhaVez) {
    let modulo;
    try {
      modulo = await import(`./telas/${tela}.js`);
    } catch {
      if (minhaVez === vez) limpar(container).append(el("p", { class: "aviso-tela" }, "Esta tela ainda não está disponível."));
      return;
    }
    try {
      await modulo.mostrar(container, { parametros, sessao, navegar });
    } catch {
      if (minhaVez === vez) limpar(container).append(el("p", { class: "aviso-tela" }, "Não foi possível abrir esta tela. Tente de novo."));
    }
  }

  function telaSemAcesso() {
    limpar(raiz).append(
      el(
        "section",
        { class: "acesso" },
        el("h1", {}, "Financeiro"),
        el("p", { class: "ajuda" }, "Seu perfil não tem acesso ao Financeiro."),
        el("a", { class: "btn btn--sec", href: INICIO_DA_PLATAFORMA }, "Voltar ao início"),
      ),
    );
  }

  function telaEntrarComo(papeis, tela) {
    const escolher = (papel) => {
      escolherPapel(papel);
      if (tela === "papel") navegar("#/inicio");
      else mostrarTela();
    };
    limpar(raiz).append(
      el(
        "section",
        { class: "acesso" },
        el("h1", {}, "Entrar como"),
        el("p", { class: "ajuda" }, "Escolha com qual papel usar o Financeiro."),
        el(
          "div",
          { class: "acesso__papeis" },
          papeis.map((papel) => el("button", { type: "button", class: "btn btn--sec", onclick: () => escolher(papel) }, PAPEIS[papel])),
        ),
      ),
    );
  }

  function mostrarTela() {
    vez += 1;
    const minhaVez = vez;
    const plataforma = lerSessaoDaPlataforma();
    if (!plataforma) return redirecionar(INICIO_DA_PLATAFORMA);
    const papeis = papeisDoFinanceiro(plataforma);
    if (!papeis.length) return telaSemAcesso();

    const sessao = lerSessao();
    const { tela, parametros, endereco } = lerRota(window.location.hash);
    const variosPapeis = papeis.length > 1;

    if (!sessao.papel || (tela === "papel" && variosPapeis)) return telaEntrarComo(papeis, tela);
    if (sessao.papel === "educador") return redirecionar("lancamento/");
    // A Auditoria é uma tela só, na Gestão (com os três módulos); links antigos vão para lá.
    if (tela === "auditoria") return redirecionar(AUDITORIA_UNICA);
    if (tela === "programas" && PROGRAMAS_NA_GESTAO[sessao.papel]) return redirecionar(PROGRAMAS_NA_GESTAO[sessao.papel]);
    // Relatórios é uma tela só, na Gestão, para quem a tem no menu.
    if (tela === "relatorios" && temNoMenu(sessao.papel, "relatorios")) return redirecionar(RELATORIOS_NA_GESTAO);
    // A Direção não tem Despesas (quem aprova é a Coordenação): vai para o Início dela.
    if (tela === "despesas" && sessao.papel === "direcao") return redirecionar(INICIO_DA_DIRECAO);
    if (tela === "papel" || !rotaPermitida(tela, sessao.papel)) return navegar("#/inicio");
    // Endereço antigo (#/lancamentos, #/conciliacao): fica o novo, sem passo a mais no histórico.
    if (endereco) window.history.replaceState(null, "", endereco);

    const container = el("main", { class: "principal" }, el("p", { class: "carregando", role: "status" }, "Carregando…"));
    const itens = itensDoMenu(sessao, tela);
    limpar(raiz).append(barraLateral(sessao, itens, variosPapeis), container);
    reaplicarContador();
    const temContador = itens.some((item) => item.contador !== undefined);
    if (temContador && !contadorDefinido() && tela !== "inicio" && tela !== "despesas") atualizarContadorDePendencias(sessao.papel);
    return carregarTela(container, tela, parametros, sessao, minhaVez);
  }

  /** Papéis dados ou tirados pela administração desde o login valem ao abrir a página. */
  async function conferirPessoa() {
    const antes = lerSessaoDaPlataforma();
    if (!antes) return;
    const atual = await atualizarUsuario();
    if (!atual) return redirecionar(INICIO_DA_PLATAFORMA); // 401: sessão apagada
    if (JSON.stringify(atual.usuario) !== JSON.stringify(antes.usuario)) mostrarTela();
  }

  window.addEventListener("hashchange", mostrarTela);
  const primeira = mostrarTela();
  conferirPessoa();
  return primeira;
}

const raiz = typeof document !== "undefined" ? document.getElementById("app") : null;
if (raiz) iniciar(raiz);
