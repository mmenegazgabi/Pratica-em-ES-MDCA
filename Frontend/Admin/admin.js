// Administração de pessoas e papéis (T-35). Mesmo padrão do Financeiro: iniciar(raiz, { redirecionar }).
import { el, limpar } from "../Financeiro/base/dom.js";
import { logo } from "../Financeiro/base/logo.js";
import { icone } from "../Financeiro/base/icones.js";
import { acoes } from "../Shared/visual.js";
import { menuDaPlataforma, sincronizarPapel } from "../Shared/menu-plataforma.js";
import { atualizarUsuario, encerrarSessaoLocal, lerSessao, sair, temPapel, urlDaApi } from "../Shared/plataforma.js";

const SITUACOES = {
  ativo: "Ativo",
  aguardando_primeiro_acesso: "Aguardando primeiro acesso",
  desativado: "Desativado",
};
const SEM_ACESSO = "Esta área é só da administração.";
const SEM_CONEXAO = "Sem conexão com o servidor. Tente de novo.";
const ERRO_GENERICO = "Não foi possível concluir. Tente de novo.";
const AVISO_CODIGO =
  "Este código não aparece de novo. Entregue à pessoa: ela entra em Primeiro acesso, informa o e-mail e o código e cria a senha.";

const doisDigitos = (n) => String(n).padStart(2, "0");
export function formatarValidade(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return `${doisDigitos(d.getDate())}/${doisDigitos(d.getMonth() + 1)}/${d.getFullYear()} ${doisDigitos(d.getHours())}:${doisDigitos(d.getMinutes())}`;
}

function iniciais(nome) {
  return String(nome || "").trim().split(/\s+/).slice(0, 2).map((p) => p[0]?.toUpperCase() || "").join("");
}

export async function iniciar(raiz, { redirecionar = (destino) => window.location.assign(destino) } = {}) {
  if (!lerSessao()) return redirecionar("../");
  // A administração pode ter dado ou tirado papéis desde o login: vale o que /auth/eu diz.
  // Sem rede, segue com a sessão guardada; 401 apaga a sessão.
  const sessao = await atualizarUsuario();
  if (!sessao) return redirecionar("../");

  raiz.classList.add("admin");
  if (!temPapel(sessao, "administracao")) return limpar(raiz).append(avisoSemAcesso());

  let papeis = [];
  const principal = el("main", { class: "principal" });

  function avisoSemAcesso() {
    return el(
      "div",
      { class: "caixa admin__aviso" },
      el("p", { role: "alert" }, SEM_ACESSO),
      el("a", { href: "../" }, "Voltar ao início"),
    );
  }

  /** Chamada autenticada. Devolve {status, corpo}; status 0 = sem conexão. */
  async function chamar(metodo, caminho, corpo) {
    const atual = lerSessao();
    if (!atual) return { status: 401, corpo: null };
    const headers = { Authorization: `Bearer ${atual.token}` };
    const opcoes = { method: metodo, headers };
    if (corpo !== undefined) {
      headers["Content-Type"] = "application/json";
      opcoes.body = JSON.stringify(corpo);
    }
    let resposta;
    try {
      resposta = await fetch(`${urlDaApi()}${caminho}`, opcoes);
    } catch {
      return { status: 0, corpo: null };
    }
    let dados = null;
    try {
      dados = await resposta.json();
    } catch {
      dados = null;
    }
    if (resposta.status === 401) {
      encerrarSessaoLocal();
      redirecionar("../");
    }
    return { status: resposta.status, corpo: dados, ok: resposta.ok };
  }

  function mensagem(resposta) {
    if (resposta.status === 0) return SEM_CONEXAO;
    if (resposta.status === 403) return SEM_ACESSO;
    const detalhe = resposta.corpo?.detail;
    return typeof detalhe === "string" && detalhe ? detalhe : ERRO_GENERICO;
  }

  async function sairDaConta() {
    await sair();
    redirecionar("../");
  }

  /** Menu único da plataforma (Shared/menu-plataforma.js), com o rodapé de usuário dos módulos. */
  function lateral() {
    // Os itens da Gestão abrem lá com o papel de administração.
    sincronizarPapel("administracao", { para: "gestao" });
    const itens = menuDaPlataforma("administracao", { modulo: "admin", atual: "contas" });
    // Com mais de um papel, a página inicial mostra "Entrar como" para escolher outro.
    const variosPapeis = (sessao.usuario.papeis || []).length > 1;
    return el(
      "aside",
      { class: "lateral lateral--unica" },
      el("div", { class: "lateral__marca" }, logo()),
      el(
        "nav",
        { class: "lateral__menu", "aria-label": "Seções" },
        itens.map((item) =>
          el("a", { class: "lateral__item", href: item.href, "aria-current": item.ativo ? "page" : false }, icone(item.icone), item.rotulo),
        ),
      ),
      el(
        "div",
        { class: "lateral__usuario" },
        el(
          "div",
          { class: "lateral__pessoa" },
          el("div", { class: "lateral__avatar" }, iniciais(sessao.usuario.nome)),
          el("div", { class: "lateral__nome" }, sessao.usuario.nome, el("small", {}, "Administração")),
        ),
        variosPapeis ? el("button", { type: "button", class: "lateral__trocar", onclick: () => redirecionar("../") }, "Trocar papel") : null,
        el("button", { type: "button", class: "lateral__trocar", onclick: sairDaConta }, "Sair"),
      ),
    );
  }

  // ---------- diálogos ----------

  function abrirDialogo(dialogo, foco) {
    raiz.append(dialogo);
    if (typeof dialogo.showModal === "function") dialogo.showModal();
    else dialogo.setAttribute("open", "");
    foco?.focus();
  }

  function dialogoBase(titulo, ...filhos) {
    const dialogo = el("dialog", { class: "dialogo", "aria-label": titulo });
    dialogo.addEventListener("cancel", () => dialogo.remove());
    dialogo.append(...filhos);
    return dialogo;
  }

  function caixasDePapeis(marcados = []) {
    return el(
      "div",
      { class: "admin__papeis" },
      papeis.map((p) =>
        el("label", {}, el("input", { type: "checkbox", name: "papel", value: p.id, checked: marcados.includes(p.id) }), p.nome),
      ),
    );
  }
  const papeisMarcados = (dialogo) => [...dialogo.querySelectorAll('input[name="papel"]:checked')].map((i) => i.value);

  function campo(rotulo, entrada) {
    return el("div", { class: "campo" }, el("label", { for: entrada.id }, rotulo), entrada);
  }

  function rodape(dialogo, rotuloSalvar) {
    const cancelar = el("button", { type: "button", class: "btn btn--sec", onclick: () => dialogo.remove() }, "Cancelar");
    const salvar = el("button", { type: "submit", class: "btn" }, rotuloSalvar);
    return { cancelar, salvar, no: el("div", { class: "admin__rodape" }, cancelar, salvar) };
  }

  function mostrarCodigo(titulo, nome, codigo, expiraEm) {
    const copiar = el("button", { type: "button", class: "btn btn--sec" }, "Copiar");
    copiar.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(codigo);
        copiar.textContent = "Copiado";
      } catch {
        copiar.textContent = "Não foi possível copiar";
      }
    });
    const dialogo = dialogoBase(titulo);
    dialogo.append(
      el("h2", { style: "font-size:15px;margin:0 0 4px" }, titulo),
      el("p", { class: "admin__ajuda", style: "margin:0" }, nome),
      el("div", { class: "admin__codigo" }, codigo),
      el("p", { class: "admin__ajuda" }, `Vale até ${formatarValidade(expiraEm)}.`),
      el("p", { class: "admin__ajuda" }, AVISO_CODIGO),
      el(
        "div",
        { class: "admin__rodape" },
        copiar,
        el("button", { type: "button", class: "btn", onclick: () => dialogo.remove() }, "Fechar"),
      ),
    );
    return dialogo;
  }

  function dialogoCadastro() {
    const nome = el("input", { id: "adm-nome", name: "nome", class: "entrada", type: "text", autocomplete: "off" });
    const email = el("input", { id: "adm-email", name: "email", class: "entrada", type: "email", autocomplete: "off", autocapitalize: "off" });
    const erro = el("p", { class: "admin__erro", role: "alert", hidden: true });
    const form = el("form", { novalidate: true });
    const dialogo = dialogoBase("Nova conta", form);
    const rod = rodape(dialogo, "Cadastrar");
    form.append(
      el("h2", { style: "font-size:15px;margin:0 0 4px" }, "Nova conta"),
      campo("Nome", nome),
      campo("E-mail", email),
      el("div", { class: "campo" }, el("span", { class: "campo__rotulo" }, "Papéis"), caixasDePapeis()),
      erro,
      rod.no,
    );
    const falha = (texto) => {
      erro.textContent = texto;
      erro.hidden = !texto;
    };
    form.addEventListener("submit", async (evento) => {
      evento.preventDefault();
      const dados = { nome: nome.value.trim(), email: email.value.trim(), papeis: papeisMarcados(dialogo) };
      if (!dados.nome) return falha("Informe o nome.");
      if (!dados.email) return falha("Informe o e-mail.");
      if (!dados.papeis.length) return falha("Escolha ao menos um papel.");
      falha("");
      rod.salvar.disabled = true;
      rod.cancelar.disabled = true;
      const resposta = await chamar("POST", "/admin/usuarios", dados);
      if (resposta.status !== 201 || !resposta.corpo?.codigo) {
        rod.salvar.disabled = false;
        rod.cancelar.disabled = false;
        return falha(mensagem(resposta));
      }
      dialogo.remove();
      abrirDialogo(mostrarCodigo("Pessoa cadastrada", dados.nome, resposta.corpo.codigo, resposta.corpo.codigo_expira_em));
      carregarLista();
    });
    return { dialogo, foco: nome };
  }

  function dialogoEdicao(pessoa) {
    const nome = el("input", { id: "adm-nome", name: "nome", class: "entrada", type: "text", autocomplete: "off" });
    nome.value = pessoa.nome;
    const email = el("input", { id: "adm-email", name: "email", class: "entrada", type: "email", autocomplete: "off", autocapitalize: "off" });
    email.value = pessoa.email || "";
    const ativo = el("input", { type: "checkbox", name: "ativo", checked: pessoa.ativo });
    const erro = el("p", { class: "admin__erro", role: "alert", hidden: true });
    const form = el("form", { novalidate: true });
    const dialogo = dialogoBase("Editar pessoa", form);
    const rod = rodape(dialogo, "Salvar");
    const idsAtuais = pessoa.papeis.map((p) => p.id);
    form.append(
      el("h2", { style: "font-size:15px;margin:0 0 4px" }, "Editar pessoa"),
      campo("Nome", nome),
      campo("E-mail", email),
      el("div", { class: "campo" }, el("span", { class: "campo__rotulo" }, "Papéis"), caixasDePapeis(idsAtuais)),
      el("div", { class: "admin__papeis", style: "margin-top:14px" }, el("label", {}, ativo, "Conta ativa")),
      erro,
      rod.no,
    );
    const falha = (texto) => {
      erro.textContent = texto;
      erro.hidden = !texto;
    };
    form.addEventListener("submit", async (evento) => {
      evento.preventDefault();
      const mudancas = {};
      const novoNome = nome.value.trim();
      if (!novoNome) return falha("Informe o nome.");
      if (novoNome !== pessoa.nome) mudancas.nome = novoNome;
      // Quem foi cadastrado antes do login pode não ter e-mail; sem ele, não entra.
      const novoEmail = email.value.trim();
      if (!novoEmail && pessoa.email) return falha("Informe o e-mail.");
      if (novoEmail && novoEmail.toLowerCase() !== String(pessoa.email || "").toLowerCase()) mudancas.email = novoEmail;
      const novosPapeis = papeisMarcados(dialogo);
      if (!novosPapeis.length) return falha("Escolha ao menos um papel.");
      if ([...novosPapeis].sort().join() !== [...idsAtuais].sort().join()) mudancas.papeis = novosPapeis;
      if (ativo.checked !== pessoa.ativo) mudancas.ativo = ativo.checked;
      if (!Object.keys(mudancas).length) return dialogo.remove();
      falha("");
      rod.salvar.disabled = true;
      rod.cancelar.disabled = true;
      const resposta = await chamar("PATCH", `/admin/usuarios/${encodeURIComponent(pessoa.id)}`, mudancas);
      if (resposta.status !== 200) {
        rod.salvar.disabled = false;
        rod.cancelar.disabled = false;
        return falha(mensagem(resposta));
      }
      dialogo.remove();
      carregarLista();
    });
    return { dialogo, foco: nome };
  }

  async function gerarCodigo(pessoa, botao) {
    // Um pedido por vez: cada código novo invalida o anterior.
    if (botao.disabled) return;
    botao.disabled = true;
    let resposta;
    try {
      resposta = await chamar("POST", `/admin/usuarios/${encodeURIComponent(pessoa.id)}/codigo`);
    } finally {
      botao.disabled = false;
    }
    if (resposta.status === 401) return; // chamar() já apagou a sessão e saiu da tela
    if (resposta.status === 200 && resposta.corpo?.codigo) {
      abrirDialogo(mostrarCodigo("Novo código", pessoa.nome, resposta.corpo.codigo, resposta.corpo.codigo_expira_em));
      carregarLista();
      return;
    }
    const fechar = el("button", { type: "button", class: "btn", onclick: () => dialogo.remove() }, "Fechar");
    const dialogo = dialogoBase("Não foi possível gerar o código", el("p", { class: "admin__erro", role: "alert", style: "margin:0 0 12px" }, mensagem(resposta)), el("div", { class: "admin__rodape" }, fechar));
    abrirDialogo(dialogo, fechar);
  }

  function abrir({ dialogo, foco }) {
    abrirDialogo(dialogo, foco);
  }

  // ---------- lista ----------

  let contas = [];
  let termo = "";
  const corpoDaTabela = el("tbody", {});
  const vazio = el("p", { class: "aviso-tela", hidden: true });

  function cabecalho() {
    return el(
      "div",
      { class: "admin__topo" },
      el("div", {}, el("h1", {}, "Contas"), el("p", { class: "sub" }, "Quem entra na plataforma e com qual papel")),
      acoes({ principal: { rotulo: "Nova conta", aoClicar: () => abrir(dialogoCadastro()) } }),
    );
  }

  const normalizar = (t) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

  function linha(p) {
    const aguardando = p.situacao === "aguardando_primeiro_acesso";
    return el(
      "tr",
      {},
      el(
        "td",
        {},
        el("button", { type: "button", class: "admin__nome-link", onclick: () => abrir(dialogoEdicao(p)) }, p.nome),
        el("div", { class: "admin__email" }, p.email || ""),
      ),
      el(
        "td",
        {},
        p.papeis.map((x) => x.nome).join(", "),
        p.situacao !== "ativo" ? el("span", { class: `chip admin__situacao--${p.situacao}` }, SITUACOES[p.situacao] || p.situacao) : null,
      ),
      el(
        "td",
        { class: "admin__acao" },
        el(
          "button",
          { type: "button", class: "btn btn--sec btn--pequeno", onclick: (evento) => (aguardando ? gerarCodigo(p, evento.currentTarget) : abrir(dialogoEdicao(p))) },
          aguardando ? "Gerar código" : "Editar",
        ),
      ),
    );
  }

  function desenharLinhas() {
    const t = normalizar(termo.trim());
    const visiveis = t ? contas.filter((p) => normalizar(p.nome).includes(t) || normalizar(p.email).includes(t)) : contas;
    corpoDaTabela.replaceChildren(...visiveis.map(linha));
    vazio.hidden = visiveis.length > 0;
    vazio.textContent = contas.length ? "Nenhuma conta encontrada." : "Nenhuma conta cadastrada ainda.";
  }

  function tabela() {
    const busca = el("input", {
      type: "search",
      class: "entrada busca",
      placeholder: "Buscar por nome ou e-mail",
      "aria-label": "Buscar por nome ou e-mail",
      autocomplete: "off",
    });
    busca.value = termo;
    busca.addEventListener("input", () => {
      termo = busca.value;
      desenharLinhas();
    });
    desenharLinhas();
    return el(
      "div",
      {},
      el("div", { class: "admin__busca" }, busca),
      el(
        "div",
        { class: "caixa admin__tabela" },
        el("table", { class: "tabela" }, el("thead", {}, el("tr", {}, ["Pessoa", "Papéis", ""].map((t) => el("th", {}, t)))), corpoDaTabela),
      ),
      vazio,
    );
  }

  let vez = 0;
  async function carregarLista() {
    vez += 1;
    const minha = vez;
    const [lista, catalogo] = await Promise.all([chamar("GET", "/admin/usuarios"), chamar("GET", "/gestao/papeis")]);
    if (minha !== vez) return;
    if (lista.status === 401 || catalogo.status === 401) return;
    limpar(principal);
    if (lista.status === 403) {
      principal.append(avisoSemAcesso());
      return;
    }
    principal.append(cabecalho());
    if (lista.status !== 200 || !Array.isArray(lista.corpo)) {
      principal.append(el("p", { class: "admin__erro", role: "alert" }, mensagem(lista)));
      return;
    }
    if (catalogo.status === 200 && Array.isArray(catalogo.corpo)) papeis = catalogo.corpo;
    contas = lista.corpo;
    principal.append(tabela());
  }

  limpar(raiz).append(lateral(), principal);
  principal.append(el("p", { class: "carregando" }, "Carregando…"));
  carregarLista();
}
