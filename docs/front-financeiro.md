# Financeiro no computador (redesign)

Visual B "Neutro e funcional" (esboços em
`docs/superpowers/specs/2026-10-27-redesign-financeiro/telas-computador.html` e
`telas-celular.html`; desenho em `docs/superpowers/specs/2026-10-27-redesign-financeiro-design.md`).
O celular do educador está em `docs/lancamento-celular.md`.

- Endereço publicado: `https://mdca-sistema.pages.dev/Financeiro/`
- Arquivos: `Frontend/Financeiro/` (`index.html`, `app.js`, `style.css`), `base/`
  (tokens, API, sessão, rotas, DOM), `telas/` (uma tela por arquivo, com o módulo
  `-dados.js` ao lado quando há regra) e `lancamento/` (celular)
- Testes: `cd Frontend/Financeiro && node --test` e `cd Backend && .venv/bin/python -m pytest -q`

## Como rodar local

Siga "Rodar local com Postgres" em `docs/login.md` (a API integrada precisa rodar a
partir de `Backend/`, com `DATABASE_URL`). Sem as variáveis `R2_*`, a API responde 503
ao receber fotos; para testar sem R2, veja `docs/lancamento-celular.md`. Depois,
abra `http://localhost:8090/`, entre e escolha Financeiro.
Com `DATABASE_URL`, os dados do Financeiro vão para esse banco (cuidado para não
apontar para o de produção); `FINANCEIRO_ARMAZENAMENTO=memoria` força a memória. Veja
`docs/persistencia-financeiro.md`.

## Login e papel

O Financeiro não tem tela de entrada própria: usa a sessão do login único
(`docs/login.md`, chave `mdca.sessao`). Sem sessão, a página volta para a página
inicial. Quem tem mais de um papel financeiro (coordenação, direção, voluntário
financeiro) escolhe em "Entrar como"; a escolha fica em `mdca.financeiro.papel`.
"Trocar papel" na barra lateral reabre a escolha e "Sair" encerra a sessão da
plataforma. A API recebe `Authorization: Bearer <token da sessão>` e
`X-Papel-Usuario` (que precisa ser um dos papéis da pessoa); `X-Usuario-Id` não é
mais enviado. Quem só tem o papel educador é levado ao app do celular (`lancamento/`).

## Telas por papel

| Tela | Coordenação | Direção | Voluntário financeiro |
| --- | --- | --- | --- |
| Início (`#/inicio`) | Despesas aguardando aprovação e alertas de orçamento (>= 80%) | Vai para o Início da Gestão | Aprovados sem conciliação |
| Despesas (`#/despesas`, no lugar de Lançamentos e Conciliação) | Abre em "Aguardando aprovação"; ao abrir a despesa, o comprovante, **Aprovar**, Rejeitar (motivo obrigatório) e o Histórico (`GET /lancamentos/{id}/historico`); o menu ⋯ traz Importar extrato e Categorias (`GET/POST /categorias`, `DELETE /categorias/{nome}`) | não aparece | Abre em "A conciliar": ao escolher uma despesa, os itens do extrato com o mesmo valor e **Conciliar** (`PATCH /lancamentos/{id}/conciliar`); sem extrato, só o convite para importar (`POST /extrato`) |
| Programas | Na Gestão (`#/programas`): lista, tela do programa, orçamento (um por vez em cada programa) e Criar orçamento | Na Gestão, só leitura | não aparece |
| Relatórios | Na Gestão (`#/relatorios`): prestação de contas com prévia e arquivo oficial da API em PDF ou Planilha (XLSX) (`GET /relatorios/prestacao-contas`) | Igual | não aparece |
| Auditoria | Na Gestão (`#/auditoria`): trilha do Financeiro e dos outros módulos (`GET /auditoria`) | Igual | não aparece |

Lançamentos, Conciliação, Projetos, Detalhe do projeto, Painel e Relatórios deixaram de
existir no Financeiro. Os endereços antigos (`#/lancamentos`, `#/conciliacao`) levam a
Despesas, e `#/projetos`, `#/painel`, `#/relatorios` e `#/auditoria` levam à Gestão.
O menu é o único da plataforma (`Frontend/Shared/menu-plataforma.js`), igual nos três
módulos.

O papel **Educador** vai direto para o app do celular (`lancamento/`). A gestão de
pessoas e papéis fica na tela Administração da página inicial (`Frontend/Admin/`,
veja `docs/login.md`), não no Financeiro.

O dinheiro aparece sempre escrito ("Restam R$ X de R$ Y"), nunca em barra. A partir de
80% usado há um aviso amarelo ("N% do orçamento já foi usado"); orçamento estourado diz
"Passou R$ X do orçamento de R$ Y" (campo `nivel_alerta`: normal, atencao, estourado).
Rotas fora do papel voltam para o Início.

### Dados de exemplo

Nenhum. `telas/dados-exemplo.js` (extrato fixo) saiu: Despesas usa o extrato da
API. A geração do relatório também deixou de ser feita no navegador
(saíram o CSV montado no front e a impressão com `window.print`): o arquivo é o oficial
do backend, com o nome do `Content-Disposition` (ou
`prestacao-de-contas-<projeto>-<início>-a-<fim>.<pdf|xlsx>` se o cabeçalho não vier).
A prévia na tela continua calculada dos lançamentos aprovados.

Detalhes das telas ligadas à API:

- **Despesas**: o extrato tem saída negativa; "mesmo valor" e o aviso de valor diferente
  comparam sem o sinal. A importação mostra "N itens importados, M repetidos ignorados."
  ou o erro da API, que diz a linha ("Linha 3: valor inválido."). Arquivo acima de 1 MB
  nem é enviado. O extrato fica no banco (tabela `extrato_itens`, junto dos
  lançamentos; veja `docs/persistencia-financeiro.md`), e a importação e a conciliação
  vão para a auditoria do Financeiro.
- **Pendência**: aparece só como contador no item Despesas do menu de quem a resolve
  (aguardando aprovação na Coordenação, a conciliar no voluntário financeiro).

## Rotas do backend adicionadas na parte 1

- `GET /lancamentos` — filtros `status`, `orcamento_id`, `conciliado` e `meus`;
  mais antigos primeiro; exige papel.
- `POST /rascunhos`, `GET /rascunhos`, `POST /rascunhos/{id}/completar` — foto agora,
  dados depois.
- `PATCH /lancamentos/{id}/reenviar` — corrige e reenvia despesa rejeitada.
- `PATCH /orcamentos/{id}` — edita valor, vigência e categorias (o valor não pode
  ficar abaixo do gasto; o servidor responde 400).
- `POST /projetos` e `GET /projetos` — cadastro de projetos; `POST /orcamentos` só
  aceita projeto cadastrado.
- `GET /orcamentos` (lista com `projeto_nome`, `realizado`, `percentual_consumido`,
  `nivel_alerta`) e `aprovado_em` nos lançamentos.

CORS só permite GET, POST, PATCH e OPTIONS; por isso não há PUT nem DELETE.

## Falta no backend

- Quem rejeitou e quando, para mostrar no aviso da despesa rejeitada no celular.

Tickets de acompanhamento:

- **Trocar foto de rascunho**: em "A completar" só dá para completar; falta trocar a
  foto antes de enviar (em despesa rejeitada já existe "Trocar foto").
- **Segundo orçamento por programa**: só existe um orçamento vigente por vez em cada
  programa; um novo só entra depois do fim do anterior (a API responde 409 se o período
  cruza).
