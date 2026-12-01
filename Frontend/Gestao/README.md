# Frontend/Gestao

Frontend do Módulo de Gestão, publicado no Cloudflare Pages em `/Gestao/`.

Dono: time de Gestão.

A aplicação parte do protótipo da E2 (`Design/Gestao`): mesmo design system, mesmo
menu lateral e mesmas telas. Elas passam a usar a API aos poucos, uma US por vez.
Enquanto uma tela não está ligada à API, ela mostra os dados fictícios do protótipo e
o aviso **Demonstração** no topo.

## Estrutura

```
Gestao/
  index.html      # entrada (carrega app.js como módulo)
  sw.js           # service worker: guarda os arquivos do app para abrir sem rede no navegador
  app.js          # moldura, rotas e telas de demonstração vindas do protótipo
  style.css       # estilos da Gestão sobre o visual do Financeiro (T-00j)
  base/
    api.js        # cliente único da API: toda chamada HTTP passa por aqui
    estados.js    # estados carregando, erro e acesso restrito
    papeis.js     # perfis e menu por perfil
    dom.js        # montagem de DOM sem innerHTML
    formulario.js # formulário em diálogo que mostra a recusa da API sem fechar
    fila.js       # fila do aparelho (IndexedDB) do registro em campo e sincronização
    copia-local.js # última agenda e lista da turma, para a chamada sem rede
  telas/          # telas ligadas à API (início, programas, turmas, pessoas, atividades, alertas…)
  tests/          # node --test + jsdom
```

## Telas ligadas à API

| Tela | Rota da API | Situação |
|---|---|---|
| Início por papel (`#/inicio`, `telas/inicio.js`): saudação, cartão com a ação principal do papel e "Seus programas"; na Direção, o total da MDCA e a tabela por programa | `GET /gestao/indicadores`, `GET /gestao/programas`, agenda, alertas, `GET /admin/usuarios` e, pelo Financeiro, `/lancamentos`, `/orcamentos?vigentes_em=`, `/projetos` | ligada (redesenho) |
| Programas (`#/programas`, `telas/programas.js`): lista com a meta do mês de cada programa | `GET /gestao/programas` | ligada (redesenho) |
| Novo programa (`#/programas/novo`) e Editar programa (`#/programas/{id}/editar`) | `POST /gestao/programas`, `PATCH /gestao/programas/{id}` | ligada (T-45) |
| Programa, tela única (`#/programas/{id}`, `telas/programa.js`): resumo, metas e, em texto, o orçamento (Restam R$ X de R$ Y) | `GET /gestao/programas/{id}`, `…/painel` e, pelo Financeiro, `/orcamentos` | ligada (redesenho) |
| Plano e metas (`#/programas/{id}/plano`) | `…/objetivos`, `…/acoes`, `…/metas`, `…/metas/{meta}/registros`, `…/painel` | ligada (T-45) |
| Equipe e espaços do programa (`#/programas/{id}/equipe`) | `…/equipe`, `…/equipe/{vinculo}/desligamento`, `…/espacos`, `/gestao/usuarios`, `/gestao/papeis` | ligada (T-40) |
| Turmas (`#/turmas`, `telas/turmas.js`): participantes e fila de espera separados | `…/turmas`, `…/turmas/{turma}` | ligada (redesenho) |
| Pessoas (`#/pessoas`, `telas/pessoas.js`): busca que filtra enquanto se digita, cadastro em uma página e perfil sem abas | `GET /gestao/pessoas`, `POST /gestao/pessoas` | ligada (redesenho) |
| Atividades e frequência (`#/atividades`, `#/atividades/{programa}`): agenda por dia, com a semana em setas | `…/agenda` | ligada (T-57; redesenho) |
| Registrar o encontro, com a chamada em uma página (`#/atividades/{programa}/registro/{turma}?data=`) | `…/turmas/{turma}` (lista), `…/turmas/{turma}/atividades`, `…/atividades/{id}/evidencias` (pela fila) | ligada (T-57; redesenho) |
| Registros no dispositivo · fila local (`#/sincronizacao`) | a fila do aparelho | ligada (T-57) |
| Encontro registrado: chamada e evidências (`#/atividades/{programa}/encontro/{atividade}`, aberto pela agenda, pela trajetória e pelo alerta) | `…/atividades/{id}`, `…/evidencias/{id}/arquivo` | ligada (T-89) |
| Alertas (`#/alertas`, `#/alertas/{id}`): uma ação principal por alerta | `GET /gestao/alertas`, `GET /gestao/alertas/{id}`, `…/acoes`, `…/encerramento` | ligada (T-60; redesenho) |
| Indicadores (`#/indicadores`): mês com setas, totais e um cartão por programa | `GET /gestao/indicadores` | ligada (redesenho) |
| Relatórios (`#/relatorios`, `telas/relatorios.js`): prestação de contas, com prévia, PDF e planilha | `GET /relatorios/prestacao-contas` e os relatórios da Gestão | ligada (redesenho) |
| Auditoria (`#/auditoria`, `telas/auditoria.js`): ações em frases, com chips e seletor de período; módulos Gestão, Financeiro e plataforma | `GET /auditoria` | ligada (redesenho) |
| Avisos da equipe: contador de alertas abertos no item Alertas do menu (`base/avisos.js`) | `GET /gestao/alertas?situacao=aberto`, só para quem acompanha alertas; os avisos fictícios de infrequência saem, os de rede de proteção e aprendizagem seguem na demonstração | ligada (T-90) |
| Aprendizagem, Importação e piloto, Atendimentos, Rede de proteção, Guia, Mapa e Prévia para celular | — | demonstração, até a US de cada uma |

- **Equipe e espaços:** aberta pelo link de cada programa na lista. Mostra a equipe com
  o histórico (quem saiu aparece como Desligado) e os espaços. Coordenação e
  administração veem os botões de vincular, desligar (com data de saída obrigatória) e
  cadastrar espaço. Os programas fictícios do protótipo (`p1`…) continuam na
  demonstração.
- **Programas (T-45):** cada programa do cadastro real tem a tela única do programa e as
  páginas Plano e metas e Equipe e espaços. O cadastro bloqueia o envio quando falta campo obrigatório e mostra
  a recusa da API (ex.: identificador repetido). No plano, cada meta mostra planejado,
  realizado e percentual; a ação mostra a média dos percentuais das suas metas, porque
  metas da mesma ação podem ter unidades diferentes. Os botões de cadastro, edição e
  registro aparecem para coordenação e administração; quem gerencia de fato será
  conferido pela API na T-87.
- **Contas (Administração):** a criação e edição de contas fica na tela Contas de
  `Frontend/Admin/`, aberta pelo menu da plataforma; a Gestão não tem mais tela de
  usuários (`#/usuarios` leva para lá).
- **Menu único:** o menu de cada papel vem de `Frontend/Shared/menu-plataforma.js` e é o
  mesmo na Gestão, no Financeiro e na Administração; Visão geral e Visão integrada saíram
  (o dinheiro do programa aparece na tela do programa).

Para ligar uma tela nova:

1. Adicione a chamada em `base/api.js` (ex.: `export const listarTurmas = () => requisitar("/gestao/turmas")`).
2. Crie `telas/<tela>.js` com `carregarNaTela(container, buscar, mostrar)`, que já cuida de
   carregando, erro (com "Tentar de novo") e acesso restrito (401 pede o código; 400 sem
   usuário pede o usuário; 403 avisa que o perfil não tem acesso).
3. Em `app.js`, troque a tela de demonstração pela nova e não mostre o aviso de
   demonstração nela (veja `programsApiPage` e `apiScreen` em `render`).
4. Teste em `tests/`.

Nenhum outro arquivo deve chamar `fetch`: o teste `estrutura.test.js` falha se isso acontecer.

## Registro em campo sem conexão (T-57)

- **Tudo passa pela fila do aparelho** (`base/fila.js`): salvar o registro grava o
  encontro (com a chamada) e cada evidência no IndexedDB. Com conexão, a fila envia em
  seguida; sem conexão, o registro fica no aparelho e a fila envia sozinha quando a rede
  volta (evento `online`) ou quando o app é aberto.
- **Sem duplicar:** cada item tem um `registro_id` gerado no aparelho. A API (T-56)
  responde 200 com o que já estava gravado se o mesmo registro chega de novo, então
  reenviar é seguro, mesmo quando a resposta do primeiro envio se perdeu.
- **Aviso na agenda:** com chamadas no aparelho esperando envio, a agenda mostra o aviso
  amarelo "N chamada(s) salva(s) no celular, esperando internet", com o link para a fila.
- **Fila local** (`#/sincronizacao`, "Registros no dispositivo") mostra cada registro com a confirmação
  ("Enviado em 05/10 às 17:32") ou o erro. Falha de conexão ou do servidor é tentada de
  novo sozinha; recusa da API (por exemplo, pessoa fora da turma) fica com a mensagem e
  os botões "Tentar de novo" e "Descartar". Os enviados saem da lista depois de 7 dias.
- **Sem rede**, a agenda e a lista da turma vêm da última consulta salva no aparelho
  (`base/copia-local.js`), com o aviso da data da cópia. Essas cópias têm nomes de
  crianças e saem ao clicar em "Sair".
- **Abrir sem rede no navegador:** o sistema roda no navegador do celular, sem instalar.
  `sw.js` guarda os arquivos do app (rede primeiro, cópia sem rede) e só atende arquivos
  do próprio site; a API não passa por ele. Ao mudar a lista de arquivos do app, atualize
  `ARQUIVOS` no `sw.js` (o teste `pwa.test.js` confere) e troque a `VERSAO`.

## Acesso e perfis

- **Login único (T-35):** a pessoa entra pela página inicial da plataforma
  (`Frontend/index.html`, e-mail e senha), que grava a sessão em `mdca.sessao`. A Gestão
  manda o token dessa sessão em toda chamada, e a API lê quem é a pessoa e os papéis
  dela no banco (veja `docs/login.md`).
- **Sem sessão** (nunca entrou ou expirou), a Gestão manda para a página inicial, como o
  Financeiro. Se a sessão vencer com uma tela aberta, a tela mostra "Sessão encerrada"
  com o botão "Entrar de novo". Não há mais código de acesso nem usuário digitado na tela.
  Exceções: as prévias do mapa de telas (`?mini=1`), que só usam dados fictícios, e o
  aparelho sem conexão, que abre do cache para o registro em campo.
- **Servidor (avançado):** na tela de erro, troca o endereço da API para testar com o
  backend local. Fica em `mdca.api`, a mesma chave da página inicial; em branco, volta
  para a API publicada.
- **Perfil:** vem dos papéis da pessoa logada (`usuarios_papeis`), em `base/papeis.js`
  (`perfisDaSessao`): Administração → admin, Coordenação → coord, Direção → director,
  Assistente social → social, Psicólogo → psych, Educador → educator. A pessoa entra com
  o mais amplo; se tiver mais de um, escolhe entre os dela em "Entrar como" no menu do
  usuário (a escolha fica em `mdca.gestao.papel`). Quem não tem papel na Gestão (ex.:
  voluntário financeiro) vê uma página que leva ao Financeiro. Os perfis fictícios do
  protótipo (Ana, Jéssica…) só aparecem nas prévias sem login. O perfil só define o que
  aparece no menu; quem protege os dados é a API.

## Rodar localmente

```bash
python3 -m http.server 8080 --directory Frontend
# abrir http://localhost:8080/Gestao/
```

Para usar o backend local, suba a API em outra porta (ex.: 8000; o CORS já aceita
`http://localhost:8080`), entre pela página inicial (`http://localhost:8080/`) e informe
`http://localhost:8000` no servidor da página inicial ou em "Servidor (avançado)".

## Testes

```bash
cd Frontend/Gestao
npm install
npm test
```

## Visual

A Gestão usa o mesmo visual do Financeiro ("B · Neutro e funcional": Inter, branco,
verde `#3f8a3a`, bordas finas). O `index.html` carrega, antes do `style.css`, os arquivos
`../Financeiro/base/tokens.css`, `../Financeiro/base/componentes.css` e
`../Financeiro/style.css`, só para leitura, como a página de Administração
(`Frontend/Admin`). O `sw.js` guarda os três, para o registro em campo abrir sem internet.

A estrutura das telas usa as classes do Financeiro (T-00k): barra lateral `.lateral` (marca,
menu com `.lateral__item`, contador de alertas abertos no item Alertas e a pessoa com
"Sair" embaixo) e área `.principal`, sem barra superior. Adaptações da Gestão, montadas com
as peças deles: o seletor de módulo (dois `.filtro`), os grupos do menu, o menu do perfil do
protótipo e, no celular, a barra lateral como menu que abre por cima.

O `style.css` não cria cor nem fonte própria: as variáveis que as telas já usavam
(`--color-*`, `--pine`, `--line`…) apontam para as do Financeiro, e a seção do fim dá aos
componentes da Gestão (botões, etiquetas, caixas, tabelas, campos, abas, avisos e
diálogo) os tamanhos e o acabamento do Financeiro. O teste `tests/visual.test.js`
confere isso. Plano completo: `plano-identidade-visual-gestao.md` (arquivo de contexto
da Gestão), cards T-00j a T-00m.


### Caixas e espaçamento (T-00l e T-00m)

- **Caixa (`.card`) só para tabelas, formulários, diálogos e painéis.** Texto, dados, linha
  do tempo e listas curtas vão numa **seção**: `secao(titulo, subtitulo, corpo, acao)` de
  `base/dom.js` (no `app.js`, a função `secao` do protótipo). Nunca caixa dentro de caixa.
- **O espaço entre blocos vem do contêiner, nunca da margem do bloco.** Blocos irmãos
  (caixas, seções, avisos, abas, tabelas) ficam dentro de `.stack` (22 px entre blocos da
  tela) ou `.pilha-justa` (12 px, dentro de uma caixa ou seção). A área da página (`.main`),
  `.card-body` e `.secao__corpo` já dão esse espaço.
- **Os testes conferem:** `tests/ajuda-layout.js` roda depois de cada teste de tela e em
  todas as rotas do protótipo (`app.test.js`) e falha com caixa dentro de caixa ou blocos
  sem contêiner; `tests/visual.test.js` falha com cor, fonte, tamanho de texto ou raio fora
  do Financeiro, margem própria em caixas, avisos, abas e tabelas, ou `style="..."` fixo.
- **Celular:** para conferir em 390 px, abra a tela dentro de um quadro (iframe) dessa
  largura. A captura do Chrome sem janela não desce de ~500 px e corta a imagem, o que
  parece conteúdo passando da borda sem ser.
