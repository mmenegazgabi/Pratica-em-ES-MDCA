// Service worker do Módulo de Gestão (T-57 · US-05): guarda os arquivos do app para ele
// abrir no navegador do celular sem conexão (o app não é instalado). Só arquivos do
// próprio site: as chamadas à API (outro domínio) não passam por aqui, e os registros
// feitos sem rede ficam na fila do app (base/fila.js), não neste cache.
//
// Rede primeiro: com conexão, sempre a versão publicada mais recente (e o cache é
// atualizado); sem conexão, a última versão guardada.

const VERSAO = "mdca-gestao-v8";

// O teste tests/pwa.test.js confere que todo arquivo .js do app está nesta lista.
// (Script clássico, sem import/export: nem todo navegador aceita service worker módulo.)
const ARQUIVOS = [
  // Visual do Financeiro (T-00j): carregado pelo index.html, guardado para abrir sem rede.
  "../Financeiro/base/tokens.css",
  "../Financeiro/base/componentes.css",
  "../Financeiro/style.css",
  "../Shared/visual.css",
  "../Shared/visual.js",
  "../Financeiro/base/dom.js",
  "../Financeiro/base/formatar.js",
  // Menu único da plataforma e os ícones dele: importados pelo app.js.
  "../Shared/menu-plataforma.js",
  "../Financeiro/base/icones.js",
  // Diálogo de orçamento: importado pela tela do programa (telas/programa.js).
  "../Financeiro/telas/orcamento-dialogo.js",
  // Auditoria única: regras da tela (telas/auditoria.js).
  "../Shared/auditoria-dados.js",
  "../Shared/plataforma.js",
  "../Financeiro/base/sessao.js",
  "./",
  "index.html",
  "style.css",
  "app.js",
  "base/api.js",
  "base/avisos.js",
  "base/copia-local.js",
  "base/dom.js",
  "base/estados.js",
  "base/fila.js",
  "base/formulario.js",
  "base/papeis.js",
  "telas/alertas.js",
  "telas/aprendizagem.js",
  "telas/atendimentos.js",
  "telas/auditoria.js",
  "telas/atividades.js",
  "telas/equipe.js",
  "telas/importacao.js",
  "telas/indicadores.js",
  "telas/pessoas.js",
  "telas/plano.js",
  "telas/programas.js",
  "telas/rede.js",
  "telas/turmas.js",
  "telas/inicio.js",
  "telas/programa.js",
  "telas/relatorios.js",
];

self.addEventListener("install", (evento) => {
  evento.waitUntil(caches.open(VERSAO).then((cache) => cache.addAll(ARQUIVOS)));
  self.skipWaiting();
});

self.addEventListener("activate", (evento) => {
  evento.waitUntil(
    caches
      .keys()
      .then((nomes) => Promise.all(nomes.filter((n) => n.startsWith("mdca-gestao-") && n !== VERSAO).map((n) => caches.delete(n))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (evento) => {
  const pedido = evento.request;
  if (pedido.method !== "GET" || new URL(pedido.url).origin !== self.location.origin) return;
  evento.respondWith(
    fetch(pedido)
      .then((resposta) => {
        if (resposta.ok) {
          const copia = resposta.clone();
          caches.open(VERSAO).then((cache) => cache.put(pedido, copia));
        }
        return resposta;
      })
      .catch(async () => {
        const guardada = await caches.match(pedido, { ignoreSearch: true });
        if (guardada) return guardada;
        // Navegação para uma rota do app sem conexão: a página do app, que lê o endereço.
        if (pedido.mode === "navigate") return caches.match("index.html");
        return Response.error();
      }),
  );
});
