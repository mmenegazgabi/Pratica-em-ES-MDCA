# Redesign da plataforma MDCA — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Gestão, Financeiro e Administração passam a parecer uma plataforma só: menu único por papel, sem telas redundantes, uma ação principal por tela e menos informação em cada uma.

**Architecture:** Os três frontends continuam páginas separadas (`Frontend/Gestao`, `Frontend/Financeiro`, `Frontend/Admin`). Ficam em `Frontend/Shared` duas coisas: a definição do menu por papel (`menu-plataforma.js`) e os componentes das regras visuais (`visual.js` + `visual.css`), que os três usam. Cada tela redesenhada é um módulo em `telas/` que recebe as chamadas da API por injeção (padrão atual da Gestão). As mudanças de backend ficam restritas ao Financeiro: categorias únicas, um orçamento por vez e histórico da despesa.

**Tech Stack:** JS puro (ES modules) testado com `node --test` + jsdom; FastAPI + SQLAlchemy/Alembic + pytest; PostgreSQL.

**Spec:** `docs/superpowers/specs/2026-11-30-redesign-plataforma-design.md`. Os números de seção (§) citados abaixo se referem a ela. Os esboços aprovados estão em `.superpowers/brainstorm/45090-1796079057/content/` (lista no fim da spec).

## Global Constraints

- Abordagem A: tudo em `feature/redesign-plataforma`. Um commit por tarefa.
- Nenhum papel vê ou faz algo além do que vê/faz hoje na Gestão (`docs/permissoes-gestao.md`), nem além do que o documento de personas dá no Financeiro (§6).
- Uma ação principal por tela, como `.btn` verde cheio. Telas de consulta não têm nenhuma.
- Uma ação secundária → botão de contorno (`.btn--sec`). Duas ou mais → menu ⋯. Nunca ⋯ com uma opção só.
- Barra só para metas: verde, com o texto "N% da meta" (ou "N% das metas" em médias).
- Dinheiro sempre escrito: `Restam R$ X de R$ Y`. Nunca em barra.
- Aviso amarelo escrito a partir de 80% usado: `N% do orçamento já foi usado`.
- Sem filtro de período nas telas. Exceções: Indicadores (mês com setas), Atividades (semana com setas), Auditoria (seletor de período), Relatórios (período do relatório).
- Busca filtra enquanto se digita (evento `input`), sem botão "Buscar".
- Só tokens de `Frontend/Financeiro/base/tokens.css` e ícones de `Frontend/Financeiro/base/icones.js`. Proibido emoji. Ícone novo só no mesmo traço.
- Pendência só como contador no item de menu do papel que a resolve.
- `Frontend/Gestao`: só `base/api.js` chama `fetch` (`tests/estrutura.test.js`).
- Toda mudança de backend vale nos dois repositórios (`RepositorioMemoria` e `RepositorioBanco`) e passa em `test_paridade_memoria_banco.py`.
- Telas demo (Aprendizagem, Importação e piloto, Atendimentos, Rede de proteção) ficam como estão e continuam alcançáveis para quem as vê hoje.

## Review Focus

1. **Programa sem orçamento vigente:** a coluna de dinheiro mostra "Sem orçamento vigente"; para a Coordenação, mostra também o botão de contorno "Criar orçamento". → Task 5 (`textoDoOrcamento`) e Task 7.
2. **Orçamento estourado (saldo < 0):** o texto vira `Passou R$ X do orçamento de R$ Y`, com o aviso `N% do orçamento já foi usado`. Nunca aparece "Restam R$ -600". → Task 5.
3. **Programa sem metas:** a linha mostra "Sem metas cadastradas" no lugar de uma barra em 0%. → Task 5 (`barraDeMeta(null)`) e Task 6.
4. **Pessoa com dois papéis (ex.: coordenação + educador):** o menu e o Início seguem o papel em uso, e trocar de papel troca os dois nos três módulos. → Task 4.
5. **Orçamentos antigos sobrepostos (dados legados):** quando há mais de um orçamento vigente hoje, a tela usa o de `data_inicio` mais recente e não quebra. → Task 5 (`orcamentoVigente`).

---

## Mapa de arquivos

| Arquivo | Responsabilidade |
|---|---|
| `Backend/Financeiro/categorias.py` (novo) | Lista única de categorias: validação e padrão |
| `Backend/Financeiro/routers/categorias.py` (novo) | `GET/POST /categorias`, `DELETE /categorias/{nome}` |
| `Backend/Shared/migrations/versions/<rev>_categorias_unicas_e_um_orcamento.py` (novo) | Tabela `categorias_despesa` com carga inicial |
| `Backend/Financeiro/orcamento.py`, `persistencia.py`, `routers/orcamentos.py`, `routers/lancamentos.py`, `routers/rascunhos.py` | Orçamento sem categorias; um por vez; histórico |
| `Frontend/Shared/menu-plataforma.js` (novo, substitui `menu-unificado.js`) | Itens de menu por papel (§5) |
| `Frontend/Shared/visual.js` + `visual.css` (novos) | Componentes das regras visuais (§4) |
| `Frontend/Gestao/telas/inicio.js` (novo, substitui `visao-geral.js`) | Início de todos os papéis, menos o voluntário |
| `Frontend/Gestao/telas/programa.js` (novo) | Tela de um programa (§7.2) |
| `Frontend/Gestao/telas/relatorios.js` (novo) | Relatórios (§7.4) |
| `Frontend/Financeiro/telas/despesas.js` (novo, substitui `lancamentos.js` + `conciliacao.js`) | Despesas (§7.3) |
| `Frontend/Financeiro/telas/inicio.js` (reescrito) | Início do voluntário financeiro |
| Telas existentes reescritas | `Gestao/telas/{programas,turmas,atividades,pessoas,alertas,indicadores,auditoria}.js`, `Financeiro/lancamento/lancamento.js`, `Admin/admin.js` |

---

### Task 1: Lista única de categorias (backend)

**Files:**
- Create: `Backend/Financeiro/categorias.py`, `Backend/Financeiro/routers/categorias.py`, `Backend/Shared/migrations/versions/a1d3c5e7f9b2_categorias_unicas.py`
- Modify: `Backend/Financeiro/persistencia.py`, `Backend/Financeiro/orcamento.py:402-420`, `Backend/Financeiro/routers/lancamentos.py` (validação em `_validar_dados_da_despesa`), `Backend/Financeiro/routers/rascunhos.py:108-135`, `Backend/Financeiro/main.py` (incluir router), `Backend/main.py` se ele monta os routers
- Test: `Backend/Financeiro/tests/test_categorias.py`, `Backend/Shared/tests/test_migration_categorias_unicas.py`

**Interfaces:**
- Produces:
  - `categorias.CATEGORIAS_PADRAO: tuple[str, ...] = ("Alimentação", "Material", "Transporte", "Serviços", "Outros")`
  - `categorias.normalizar(nome: str) -> str` (tira espaços; recusa vazio ou mais de 60 caracteres com `CategoriaInvalida`)
  - Repositório: `listar_categorias() -> list[str]` (ordem alfabética), `incluir_categoria(nome: str) -> None` (repetida → `CategoriaInvalida`), `retirar_categoria(nome: str) -> None`
  - `GET /categorias` → `["Alimentação", …]`: papéis coordenacao, direcao, voluntario_financeiro, educador
  - `POST /categorias {"nome": "..."}` → 201: só coordenacao. Auditoria `acao="incluir_categoria"`
  - `DELETE /categorias/{nome}` → 204: só coordenacao. Auditoria `acao="retirar_categoria"`. Retirar não mexe nos lançamentos que já usam a categoria
  - `Orcamento.validar_lancamento(self, valor: float, data_despesa: Optional[date]) -> None` (sem o parâmetro categoria)
  - Lançamento e rascunho completado: categoria fora de `listar_categorias()` → 400 `"Categoria inválida. Categorias válidas: …"`

- [ ] **Step 1: Write the failing tests** em `test_categorias.py`, com cabeçalhos `{"Authorization": f"Bearer {TOKEN}", "X-Papel-Usuario": papel}` como em `test_orcamento.py`:
  - `test_lista_comeca_com_o_padrao`: `GET /categorias` == `sorted(CATEGORIAS_PADRAO)`
  - `test_coordenacao_inclui_e_retira`: depois de `POST` "Oficinas", a lista contém "Oficinas"; depois de `DELETE`, não contém mais
  - `test_so_coordenacao_altera`: `POST` como `direcao`, `voluntario_financeiro` ou `educador` → 403
  - `test_categoria_repetida_400`: `POST` "Material" → 400
  - `test_lancamento_com_categoria_fora_da_lista_400`: `POST /lancamentos` com `categoria="Inexistente"` → 400 e `"Categoria inválida"` no detail
  - `test_lancamento_aceita_categoria_da_lista_mesmo_fora_do_orcamento`: orçamento criado sem categorias; lançamento com "Material" → 201
  - `test_paridade` com a fixture `banco_financeiro`: as três operações dão o mesmo resultado nos dois repositórios
- [ ] **Step 2: Run** `pytest Backend/Financeiro/tests/test_categorias.py -v`. Expected: FAIL (`/categorias` 404).
- [ ] **Step 3: Implement.** Migração `a1d3c5e7f9b2` com `down_revision = "c6e8a0b2d4f7"`: tabela `categorias_despesa(nome text primary key, criada_em timestamptz not null default now())`, carregada com `CATEGORIAS_PADRAO` ∪ (nomes distintos de `orcamentos.categorias_despesa` e de `lancamentos.categoria`). Assim, nenhum lançamento antigo fica com categoria fora da lista. Memória: lista inicial = `CATEGORIAS_PADRAO`, restaurada em `esvaziar_memoria()`. Router segue o padrão de `routers/orcamentos.py` (`exigir_papel`, `auditar`).
- [ ] **Step 4: Migration test** `test_migration_categorias_unicas.py`, no padrão de `test_migration_extrato_itens.py`: upgrade cria a tabela com o padrão e com a categoria de um lançamento antigo; downgrade remove a tabela.
- [ ] **Step 5: Run** `pytest Backend/Financeiro Backend/Shared -q`. Expected: PASS, exceto os testes que ainda usam categorias no orçamento, que a Task 2 atualiza. Anote quais são.
- [ ] **Step 6: Commit** `feat(financeiro): lista única de categorias da instituição`

### Task 2: Orçamento sem categorias e um vigente por programa (backend)

**Files:**
- Modify: `Backend/Financeiro/routers/orcamentos.py:50-160,232-340`, `Backend/Financeiro/orcamento.py` (`validar_categorias`, `realizado_por_categoria`, `categorias` saem), `Backend/Financeiro/persistencia.py` (`_gravar_categorias` sai; `inserir_orcamento` grava `categorias_despesa = []`), `docs/permissoes-financeiro.md`
- Test: `Backend/Financeiro/tests/test_orcamento.py`, `test_editar_orcamento.py`, `test_listar_orcamentos.py`. Delete: `test_valor_por_categoria.py`

**Interfaces:**
- Produces:
  - `OrcamentoCreate {projeto_id, valor_total, data_inicio, data_fim}`. Os campos `categorias` e `categorias_despesa` deixam de existir; se vierem, 422.
  - `OrcamentoEdicao {valor_total?, data_inicio?, data_fim?}`
  - `OrcamentoDetalhe` sem `categorias` nem `categorias_despesa`; continua com `realizado`, `saldo`, `percentual_consumido` e `nivel_alerta` (normal / atencao ≥80 / estourado ≥100)
  - `orcamento.vigencias_se_cruzam(a_inicio: date, a_fim: date, b_inicio: date, b_fim: date) -> bool` (inclusivo)
  - `POST /orcamentos` e `PATCH /orcamentos/{id}` → 409 `"O programa já tem um orçamento nesse período. Um novo orçamento só pode começar depois do fim do atual."` quando o período cruza o de outro orçamento do mesmo projeto

- [ ] **Step 1: Write the failing tests:**
  - `test_cria_sem_categorias` → 201, e a resposta não tem a chave `categorias`
  - `test_recusa_campo_categorias` → 422
  - `test_segundo_orcamento_sobreposto_409`: o primeiro vai de 2026-01-01 a 2026-12-31; o segundo, de 2026-06-01 a 2027-05-31 → 409
  - `test_novo_orcamento_depois_do_fim_201`: o segundo começa em 2027-01-01 → 201
  - `test_editar_para_sobrepor_409`
  - `test_aviso_80_e_100_so_no_total`: lançamentos aprovados de 800 e de 1000 sobre um total de 1000 → `nivel_alerta` "atencao" e depois "estourado"
  - paridade com `banco_financeiro`
- [ ] **Step 2: Run** `pytest Backend/Financeiro/tests/test_orcamento.py -v`. Expected: FAIL.
- [ ] **Step 3: Implement.** Apague `test_valor_por_categoria.py` e as asserções de categoria por orçamento nos outros testes. A tabela `orcamento_categorias` fica no banco sem uso (§9: quem constrói decide; aqui fica, sem migração de remoção). Em `docs/permissoes-financeiro.md`, troque "Criar orçamento" para dizer "valor total e vigência; um por vez por programa" e acrescente `/categorias` à matriz.
- [ ] **Step 4: Run** `pytest Backend/Financeiro -q`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(financeiro): orçamento sem categorias, um por vez em cada programa`

### Task 3: Histórico de uma despesa (backend)

**Files:**
- Modify: `Backend/Financeiro/persistencia.py:102-124,244-264,739-780` (filtro por alvo), `Backend/Financeiro/routers/lancamentos.py`
- Test: `Backend/Financeiro/tests/test_historico_lancamento.py`

**Interfaces:**
- Produces:
  - `listar_auditoria(..., alvo: Optional[tuple[str, str]] = None)`, nos dois repositórios, filtrando `alvo_tipo`/`alvo_id`
  - `GET /lancamentos/{id}/historico` → `[{"quando": datetime, "quem": str (nome), "acao": str, "descricao": str|None}]`, do mais antigo para o mais novo. Ações: `criar_lancamento`, `aprovar_lancamento`, `rejeitar_lancamento`, `reenviar_lancamento`, `conciliar_lancamento` (use os nomes que `routers/lancamentos.py` já grava)
  - Acesso = o mesmo de `GET /lancamentos/{id}` (coordenacao, direcao, voluntario_financeiro; educador só nas próprias, 404 nas outras)

- [ ] **Step 1: Write the failing tests:** `test_historico_na_ordem` (lançar → aprovar → conciliar dá três itens, nessa ordem, com os nomes); `test_voluntario_ve`; `test_educador_ve_so_o_proprio` (outro lançamento → 404); `test_auditoria_completa_continua_403_para_voluntario` (`GET /auditoria` → 403); paridade.
- [ ] **Step 2: Run** `pytest Backend/Financeiro/tests/test_historico_lancamento.py -v`. Expected: FAIL.
- [ ] **Step 3: Implement.** O nome de quem fez vem do mesmo lugar que `GET /auditoria` usa para preencher o nome.
- [ ] **Step 4: Run** `pytest Backend/Financeiro -q`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(financeiro): histórico de cada despesa`

### Task 4: Menu único da plataforma

**Files:**
- Create: `Frontend/Shared/menu-plataforma.js`
- Delete: `Frontend/Shared/menu-unificado.js`, `Frontend/Gestao/tests/menu-unificado.test.js`, `Frontend/Financeiro/tests/menu-unificado.test.js`, `Frontend/Financeiro/tests/app-menu-unificado.test.js`
- Modify: `Frontend/Gestao/app.js:190-198` (`navigationMenu`, `itemDoMenu`, `hrefDoItem`), `Frontend/Gestao/base/papeis.js` (`MENU`, `rotaPermitida`), `Frontend/Financeiro/app.js:35-75`, `Frontend/Financeiro/base/sessao.js:71-90`, `Frontend/Financeiro/base/rotas.js`, `Frontend/Admin/admin.js` (barra lateral), `Frontend/Gestao/base/api.js` (Financeiro via Gestão)
- Test: `Frontend/Gestao/tests/menu-plataforma.test.js`; atualizar `menu-admin.test.js`, `menu-so-gestao.test.js`, `perfil-sem-gestao.test.js`, `Financeiro/tests/rotas.test.js`, `Financeiro/tests/admin.test.js`

**Interfaces:**
- Produces:
  - `menuDaPlataforma(papel: string, { modulo: "gestao"|"financeiro"|"admin", atual?: string, contadores?: {alertas?: number, despesas?: number} }) -> Array<{id, rotulo, href, ativo: boolean, icone: string, contador?: number}>`. `papel` é o id da plataforma (`coordenacao`…). `icone` é um nome de `Financeiro/base/icones.js`; `href` é relativo ao `modulo` atual.
  - Itens (id → rótulo, destino, ícone):
    - `inicio` → Início: Gestão `#/inicio` (todos, menos o voluntário) ou Financeiro `#/inicio` (voluntário); `inicio`
    - `programas` → Programas, Gestão `#/programas`; `projetos`
    - `pessoas` → Pessoas, Gestão `#/pessoas`; `perfil`
    - `atividades` → Atividades, Gestão `#/atividades`; `calendario`
    - `alertas` → Alertas, Gestão `#/alertas`; `sino`
    - `despesas` → Despesas: Financeiro `#/despesas` (coordenação, voluntário) ou `Financeiro/lancamento/` (educador); `lancamentos`
    - `indicadores` → Indicadores, Gestão `#/indicadores`; `relatorios`
    - `relatorios` → Relatórios, Gestão `#/relatorios`; `baixar`
    - `auditoria` → Auditoria, Gestão `#/auditoria`; `auditoria`
    - `contas` → Contas, `Admin/`; `perfil`
    - Demos, como hoje: `aprendizagem` (Gestão `#/aprendizagem`) e `importacao` (Gestão `#/importacao`) para quem `rotaPermitida` deixa hoje; para o psicólogo, `atendimentos` → "Atendimentos" (Gestão `#/atendimentos`)
  - Ordem e papéis: a tabela "Menu de cada papel" da §5, com os demos no fim. Administração = todos os itens da Gestão + `contas`, sem `despesas`.
  - Contador: `alertas` para coordenacao e assistente_social; `despesas` para coordenacao (aguardando aprovação) e voluntario_financeiro (a conciliar).
  - `Gestao/base/papeis.js rotaPermitida`: `integracao`, `projetos`, `usuarios` e `sincronizacao` deixam de ser seções do menu. `#/turmas` sem programa → `#/programas`; `#/integracao` → `#/programas/{id}`; `#/usuarios` → `../Admin/`. A Direção perde `programas` no menu, mas `#/programas/{id}` continua permitido.
  - `Gestao/base/api.js`: `requisitarFinanceiro(caminho: string, { papel: string, metodo?, dados?, formulario? })` manda `X-Papel-Usuario: papel` e reusa `requisitar`. Mais `listarOrcamentosVigentes(papel, hoje: string)` → `GET /orcamentos?vigentes_em=hoje`, `listarDespesas(papel, filtros)` → `GET /lancamentos`, `baixarPrestacaoDeContas(papel, {projeto_id, data_inicio, data_fim, formato})`.
  - `Financeiro/base/sessao.js MENU_POR_PAPEL` some. `Financeiro/base/rotas.js lerRota`: telas `inicio` e `despesas`. `lancamentos`, `conciliacao`, `projetos`, `painel`, `relatorios` e `auditoria` redirecionam para o destino novo: despesas, ou o mesmo item na Gestão.

- [ ] **Step 1: Write the failing tests** em `menu-plataforma.test.js`, uma asserção por papel com os `id`s exatos e na ordem:
  - `coordenacao` → `["inicio","programas","pessoas","atividades","alertas","despesas","indicadores","relatorios","auditoria", …demos]`
  - `direcao` → `["inicio","atividades","indicadores","relatorios","auditoria", …demos]`
  - `educador` → `["inicio","programas","pessoas","atividades","despesas"]`, com `despesas.href` terminando em `lancamento/`
  - `assistente_social`, `psicologo`, `voluntario_financeiro` (`["inicio","despesas"]`, com Início no Financeiro) e `administracao` (contém `contas`, não contém `despesas`)
  - `test_href_relativo_ao_modulo`: `inicio` visto do Financeiro → `../Gestao/#/inicio`
  - `test_contador_so_para_quem_resolve`: com `contadores: {alertas: 3}`, a direção não recebe contador
  - `test_nenhum_item_fora_do_que_rotaPermitida_deixa`: cada item de Gestão do menu passa em `rotaPermitida` do perfil
- [ ] **Step 2: Run** `cd Frontend/Gestao && node --test tests/menu-plataforma.test.js`. Expected: FAIL.
- [ ] **Step 3: Implement** `menuDaPlataforma` e troque as três barras laterais para renderizar a lista: Gestão em string, com `icone(nome).outerHTML`; Financeiro e Admin com `el`. Os grupos ("Programas e público"…) somem. `sincronizarPapel` passa de `menu-unificado.js` para `menu-plataforma.js`, com a mesma assinatura. O Admin ganha "Trocar papel" e o mesmo rodapé de usuário dos outros módulos.
- [ ] **Step 4: Run** `cd Frontend/Gestao && npm test` e `cd Frontend/Financeiro && npm test`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(plataforma): menu único por papel nos três módulos`

### Task 5: Componentes das regras visuais

**Files:**
- Create: `Frontend/Shared/visual.js`, `Frontend/Shared/visual.css` (importado por `Gestao/index.html`, `Financeiro/index.html`, `Financeiro/lancamento/index.html` e `Admin/index.html`)
- Test: `Frontend/Gestao/tests/visual.test.js` (já existe: acrescente)

**Interfaces:**
- Produces (todas devolvem `Element`; montadas com `Financeiro/base/dom.js el`):
  - `barraDeMeta(percentual: number|null, { rotulo = "da meta" } = {})`: barra verde com largura limitada a 0–100 e o texto `"40% da meta"`. Com `null`, o texto `"Sem metas cadastradas"` e nenhuma barra.
  - `textoDoOrcamento(orcamento: {valor_total, saldo, percentual_consumido}|null, { podeCriar = false, aoCriar } = {})`:
    - saldo ≥ 0 → `"Restam R$ 3.100 de R$ 22.000"`
    - saldo < 0 → `"Passou R$ 600 do orçamento de R$ 22.000"`
    - `percentual_consumido ≥ 80` → também o aviso amarelo `"86% do orçamento já foi usado"`
    - `null` → `"Sem orçamento vigente"` e, com `podeCriar`, o botão de contorno "Criar orçamento"
    - Formatação: `formatarMoeda` de `Financeiro/base/formatar.js`; percentual com `Math.floor`
  - `orcamentoVigente(orcamentos: Array, projetoId: string, hoje: string) -> objeto|null`: entre os do projeto com `data_inicio ≤ hoje ≤ data_fim`, o de `data_inicio` mais recente
  - `acoes({ principal?: {rotulo, aoClicar}, secundarias?: Array<{rotulo, aoClicar}> })`: uma secundária → `.btn--sec`; duas ou mais → botão "⋯" com `aria-haspopup="menu"` que abre a lista
  - `aviso(texto)`: aviso amarelo escrito (classe `aviso-atencao`)
  - `iconeDoIndicador(nome, { destaque = false })`: o ícone de `icones.js` dentro de um quadrado. Com destaque, fundo `--ativo-fundo` e cor `--ativo-texto`; sem destaque, fundo `--fundo-suave` e cor `--texto-medio`. Acrescente `relogio: ["M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z", "M12 7v5l3 2"]` a `icones.js`
- [ ] **Step 1: Write the failing tests:** um caso para cada linha acima, inclusive os itens 1, 2, 3 e 5 do Review Focus. Também `test_acoes_uma_secundaria_sem_menu` (nenhum "⋯" no DOM) e `test_acoes_duas_secundarias_viram_menu`.
- [ ] **Step 2: Run** `cd Frontend/Gestao && node --test tests/visual.test.js`. Expected: FAIL.
- [ ] **Step 3: Implement.** O CSS usa só variáveis de `tokens.css`.
- [ ] **Step 4: Run** de novo. Expected: PASS.
- [ ] **Step 5: Commit** `feat(plataforma): componentes das regras visuais`

### Task 6: Início por papel

**Files:**
- Create: `Frontend/Gestao/telas/inicio.js`, `Frontend/Gestao/tests/inicio.test.js`
- Delete: `Frontend/Gestao/telas/visao-geral.js`, `tests/visao-geral.test.js`
- Rewrite: `Frontend/Financeiro/telas/inicio.js`, `inicio-dados.js` (só o voluntário), `tests/inicio-tela.test.js`, `tests/inicio-dados.test.js`
- Modify: `Frontend/Gestao/app.js` (`case 'inicio'` monta `mostrarInicio`; o sino e os avisos de "Pontos de atenção" e "Precisam do seu olhar" saem; o contador de alertas passa ao item de menu)

**Interfaces:**
- Consumes: `menuDaPlataforma` (Task 4), `barraDeMeta`, `textoDoOrcamento`, `orcamentoVigente` (Task 5), `requisitarFinanceiro` e companhia (Task 4), `api.obterIndicadores`, `api.obterAgenda`, `api.listarAlertas`, e `api.listarContas()` (nova em `Gestao/base/api.js` → `GET /admin/usuarios`, para o Início da Administração)
- Produces: `mostrarInicio(container, { papel, nome, hoje, ...substitutos })`, com `papel` = id da plataforma

Conteúdo por papel (§7.1; esboços `inicio-densidade-v2.html` versão A e `direcao-visao-unica.html`):
- Todos: `h1` "Boa tarde, <primeiro nome>", via `saudacao(hora)`, que passa para `visual.js`.
- **Cartão de destaque:**
  - coordenacao: "N despesas aguardando aprovação", com o botão "Revisar despesas" → `../Financeiro/#/despesas`. Com 0, o texto "Nenhuma despesa aguardando aprovação" e o mesmo botão.
  - educador: "Próximo encontro: <turma> · <dia> <hora>", com o botão "Fazer chamada" → a rota do registro quando é hoje ou está atrasado. Senão, "Ver agenda" em contorno.
  - assistente_social: "N alertas abertos", com o botão "Ver alertas".
  - psicologo: cartão sem botão, com o texto "Seus programas e atividades estão abaixo" (§10).
  - administracao: "N contas aguardando primeiro acesso", com o botão "Nova conta" → `../Admin/`.
- **"Seus programas"** (todos, menos a Direção): a linha `nome` + `barraDeMeta(percentual_medio_das_metas, {rotulo: "das metas"})`, que leva a `#/programas/{id}`.
- **Direção:** botão de destaque "Exportar relatório" → `#/relatorios`. O total vem de `somarVigentes(orcamentos, programasAtivos, hoje)` → `{saldo, valor_total}` e aparece como "Restam no orçamento da MDCA" + `textoDoOrcamento`, sem o aviso. Depois, a tabela com cabeçalhos exatos "Programa", "Metas", "Restam do orçamento" e o link "Ver encerrados" → `#/programas?situacao=encerrado`.
- **Financeiro, voluntário:** destaque "Conciliar" (N a conciliar) → `#/despesas`. Sem extrato importado, o texto "Importe o extrato do banco para começar" e o botão "Importar extrato". Nenhum número de orçamento.

- [ ] **Step 1: Write the failing tests** (`inicio.test.js`, com substitutos como em `visao-geral.test.js`): um teste por papel, que confere o texto do botão de destaque, que existe exatamente um `.btn:not(.btn--sec)` e que "Seus programas" mostra uma linha por programa. Na Direção: os cabeçalhos exatos e nenhum `.aviso-atencao`. `test_sem_pendencia_nao_fica_em_branco` (coordenação com 0 despesas ainda mostra o cartão e os programas). `test_psicologo_sem_botao`. No Financeiro: `test_voluntario_sem_numeros_de_orcamento` (nenhum "R$" no container).
- [ ] **Step 2: Run** `node --test tests/inicio.test.js` nos dois módulos. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test` nos dois módulos. Expected: PASS.
- [ ] **Step 5: Commit** `feat(plataforma): Início por papel`

### Task 7: Programas e tela do programa

**Files:**
- Create: `Frontend/Gestao/telas/programa.js`, `tests/programa.test.js`
- Modify: `Frontend/Gestao/telas/programas.js` (lista), `Frontend/Gestao/app.js:212-231` (`programApiTabs` sai; `#/programas/{id}` monta `mostrarTelaDoPrograma`; `#/programas/{id}/plano`, `/equipe`, `/editar` e `/turmas` continuam como telas de destino)
- Delete: `Frontend/Gestao/telas/visao-integrada.js`, `tests/visao-integrada.test.js`; `Frontend/Financeiro/telas/{projetos,projeto,projetos-dados,painel,painel-dados}.js` e os testes deles. `orcamento-dialogo.js` fica e é reusado.

**Interfaces:**
- Consumes: Task 4 (`requisitarFinanceiro`, `listarOrcamentosVigentes`, `listarDespesas`), Task 5, `plano.js` (`mostrarPlano` e o diálogo de registrar realizado), `Financeiro/telas/orcamento-dialogo.js abrirDialogoOrcamento` (sem os campos de categoria, que saem na Task 2)
- Produces:
  - `mostrarTelaDoPrograma(container, programaId, { papel, hoje, ...substitutos })`
  - `mostrarProgramas(container, { papel, situacao = "ativo", ...substitutos })`: a lista no formato de "Seus programas"; para a coordenação, destaque "Novo programa"

Layout (§7.2; `direcao-programa.html`, `programa-coord-educador.html`):
- Cabeçalho: nome; abaixo, `Ativo até MM/AAAA · Responsável: <nome>` (ou `Encerrado`).
- Esquerda, `h2` "Metas": uma linha por meta com a descrição + `barraDeMeta(percentual)`. Para a coordenação, o link "Registrar realizado" em cada meta abre o diálogo de `plano.js`.
- Direita (coordenação, direção, educador): `h2` "Restam do orçamento" + `textoDoOrcamento(orcamentoVigente(...))`. Coordenação e direção também veem `h2` "Últimas despesas aprovadas": até 5, com descrição, `categoria · DD/MM` e valor. Assistente social e psicólogo não têm a coluna direita.
- Embaixo: os links "Turmas", "Equipe e espaços" e "Sobre o programa" (→ `mostrarPrograma`, o resumo atual).
- Ações:
  - coordenação: `acoes({secundarias: [Editar programa, Editar plano e metas, Editar orçamento, Encerrar]})`, que vira ⋯. "Editar plano e metas" → `#/programas/{id}/plano` (o cadastro de objetivos, ações e metas continua lá). Sem orçamento vigente → "Criar orçamento" em contorno, pelo `textoDoOrcamento`.
  - direção: uma secundária, "Encerrar programa" ou "Reabrir programa", pela rota de status do Financeiro.
  - demais papéis: nenhuma.

- [ ] **Step 1: Write the failing tests:**
  - `test_coordenacao_ve_metas_orcamento_e_despesas` e `test_coordenacao_tem_menu_mais_com_4_acoes`
  - `test_direcao_sem_destaque_com_um_contorno`: nenhum `.btn:not(.btn--sec)`, um `.btn--sec` com o texto "Encerrar programa"
  - `test_educador_ve_restam_sem_despesas`: texto "Restam R$ 3.100,00 de R$ 22.000,00", sem "Últimas despesas aprovadas"
  - `test_social_e_psicologo_sem_dinheiro`: nenhum "R$"
  - `test_sem_orcamento_vigente` (Review Focus 1)
  - `test_lista_direcao_encerrados` (`situacao=encerrado` lista só os encerrados)
- [ ] **Step 2: Run** `node --test tests/programa.test.js`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test` nos dois módulos. Expected: PASS.
- [ ] **Step 5: Commit** `feat(plataforma): tela única de programa`

### Task 8: Turmas

**Files:** Modify `Frontend/Gestao/telas/turmas.js:107-468`, `tests/turmas.test.js`, `app.js` (`case 'turmas'` sem programa redireciona para `#/programas`)

**Interfaces:** mantém `mostrarTurmas(container, {programaInicial, programaFixo: true, podeGerenciar})` e `mostrarTurma(...)`; o parâmetro `aba` sai.

- Lista (§7.2; `turmas.html`): uma linha por turma, `nome` / `<dias>, <hora> · <educador>`, e à direita `"18 de 20 vagas"` ou `"Lotada · N na espera"`. Para a coordenação, destaque "Nova turma". O seletor de programa só aparece fora do programa, o que não acontece mais.
- Turma (`turma-v2.html`):
  - Cabeçalho `nome` / `<dia>, <hora> · <local> · <educador>`. Para a coordenação, destaque "Inscrever pessoa" e contorno "Editar turma".
  - Duas colunas. **Participantes**: `h2` + `"20 de 20 vagas · turma lotada"`; "Desligar" em cada linha; o aviso de conflito de horário na linha.
  - **Fila de espera**, em `section.fila-de-espera` com fundo `--fundo-suave`: `h2` + `"N pessoas aguardando vaga, em ordem de inscrição"`, e cada linha com `span.posicao` (o número). Com vaga livre, o botão `"Chamar <primeiro nome>"` dentro da caixa. A caixa não existe quando a fila está vazia.
  - Link `"Ver desligados (N)"` abre a lista de desligamentos.
- [ ] **Step 1: Failing tests:**
  - `test_fila_em_caixa_separada_com_posicoes` (`.fila-de-espera .posicao` com textos "1" e "2")
  - `test_fila_vazia_sem_caixa`
  - `test_chamar_aparece_so_com_vaga`
  - `test_participantes_e_fila_nao_se_misturam`: nenhum nome da fila dentro da coluna de participantes
- [ ] **Step 2: Run** `node --test tests/turmas.test.js`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(gestao): turmas com participantes e fila separados`

### Task 9: Despesas (computador)

**Files:**
- Create: `Frontend/Financeiro/telas/despesas.js`, `despesas-dados.js`, `tests/despesas-tela.test.js`, `tests/despesas-dados.test.js`
- Delete: `telas/lancamentos.js`, `lancamentos-dados.js`, `conciliacao.js`, `conciliacao-dados.js`, `relatorios.js`, `relatorios-dados.js` e os testes deles (o que for reaproveitado passa para `despesas-dados.js`)
- Modify: `Frontend/Financeiro/base/api.js` (`listarCategorias`, `incluirCategoria`, `retirarCategoria`, `historicoDoLancamento(id)`)

**Interfaces:**
- Consumes: Tasks 1, 3 e 5
- Produces:
  - `mostrar(container, { sessao, navegar, parametros })`
  - `despesas-dados.js`: `diasSemConciliar(aprovadoEm: string, agora: Date) -> number`; `precisaDestaque(lancamento, agora) -> boolean` (aprovada, não conciliada, `diasSemConciliar > 7`); `itensDoExtratoComMesmoValor(lancamento, extrato) -> Array`

Por papel (§7.3; `despesas-por-papel-v2.html`, `despesas-v3.html`):
- **Coordenação:** seletor `"Aguardando aprovação ▾"`, com Aprovadas, Rejeitadas e Todas no parâmetro `status`. Linha: `descrição` / `<autor> · <programa> · <categoria>` e o valor. Ao abrir: o comprovante, destaque "Aprovar" e contorno "Rejeitar" (o diálogo de motivo reaproveita o de `lancamentos.js`). Ações da tela: `acoes({secundarias: [Importar extrato, Categorias]})`, que vira ⋯. "Categorias" abre um diálogo com a lista, um campo + "Incluir" e "Retirar" em cada item.
- **Voluntário:** seletor `"A conciliar ▾"`, com Conciliadas e Todas. Linha com a tag "+7 dias" quando `precisaDestaque`. Ao escolher: os itens do extrato com o mesmo valor, destaque "Conciliar" no item escolhido e, abaixo, `h2` "Histórico" com as linhas `DD/MM · <quem> <ação>`. Sem extrato importado, a tela inteira vira o texto "Importe o extrato do banco para começar" + o botão de destaque "Importar extrato". Com extrato, "Importar extrato" é a única secundária (contorno).
- A Direção não tem esta tela.
- [ ] **Step 1: Failing tests:**
  - `test_coordenacao_abre_em_aguardando` (pede `status=pendente`)
  - `test_aprovar_destaque_rejeitar_contorno`
  - `test_menu_mais_com_importar_e_categorias`
  - `test_dialogo_de_categorias_inclui` (POST `/categorias`)
  - `test_voluntario_abre_em_a_conciliar`
  - `test_tag_7_dias`: aprovado há 8 dias → tag; há 6 → sem tag
  - `test_historico_aparece_ao_escolher` (GET `/lancamentos/l1/historico`)
  - `test_voluntario_sem_extrato_ve_so_importar`
  - `test_voluntario_nao_ve_numero_de_orcamento`
- [ ] **Step 2: Run** `node --test tests/despesas-tela.test.js tests/despesas-dados.test.js`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(financeiro): tela única de Despesas`

### Task 10: Despesas no celular do educador

**Files:** Modify `Frontend/Financeiro/lancamento/lancamento.js:208-240` (`telaDespesas`), `lancamento/despesas-dados.js` (`agruparDespesas`), `lancamento/formulario.js:63-102` (a categoria vem de `GET /categorias`), `tests/despesas-dados.test.js`, `tests/lancamento-tela.test.js`, `tests/lancamento-formulario.test.js`

**Interfaces:**
- Produces: `ordenarDespesas(lancamentos, rascunhos) -> Array<{tipo: "lancamento"|"rascunho", situacao: "Precisa de ajuste"|"A completar"|"Em análise"|"Aprovada", item}>`, nesta ordem de situação (ajuste, completar, análise, aprovada) e, dentro de cada situação, da mais nova para a mais antiga. Substitui `agruparDespesas`.
- `validarFormulario` deixa de conferir `orcamento.categorias_despesa` e passa a usar a lista recebida: `validarFormulario(dados, { categorias, exigirArquivo })`.

Tela (§7.3; `despesas-v3.html`): `h1` "Minhas despesas"; uma linha com `textoDoOrcamento` do programa do vínculo (com mais de um programa, uma linha por programa); destaque "Fotografar comprovante" (o botão atual) e o link "Escolher da galeria ou arquivo"; **uma lista só**, cada item com a situação escrita. O motivo só aparece em `#/despesa/<id>`, como hoje. "Ver todas" continua para as aprovadas antigas.
- [ ] **Step 1: Failing tests:**
  - `test_lista_unica_sem_secoes` (nenhum `#secao-ajuste`, `#secao-completar` ou `#secao-enviadas`)
  - `test_ajuste_primeiro`
  - `test_situacao_escrita_em_cada_item`
  - `test_restam_do_programa_aparece`
  - `test_formulario_usa_lista_unica` (categoria fora da lista → erro "Escolha a categoria.")
- [ ] **Step 2: Run** `node --test tests/despesas-dados.test.js tests/lancamento-tela.test.js tests/lancamento-formulario.test.js`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(financeiro): celular do educador com lista única e saldo`

### Task 11: Relatórios

**Files:** Create `Frontend/Gestao/telas/relatorios.js`, `tests/relatorios.test.js`. Modify `Frontend/Gestao/base/api.js` (`obterPreviaDoRelatorio(dados)` → `POST /gestao/relatorios/previa`; `exportarRelatorio(dados)` → `POST /gestao/relatorios/exportacao`; `listarEmissoes()` → `GET /gestao/relatorios/emissoes`. Confira os caminhos e corpos em `Backend/Gestao/routers/relatorios.py`). Modify `app.js` (`case 'relatorios'` monta `mostrarRelatorios`; `reportPage` e as funções de demo do relatório saem)

**Interfaces:** `mostrarRelatorios(container, { papel, hoje, ...substitutos })`

Tela (§7.4; `relatorios.html`): `h1` "Relatórios"; o grupo de rádio "Qual relatório?" com "Prestação de contas" ("Orçado, realizado, saldo e despesas com comprovantes") e "Relatório técnico" ("Metas, atividades, pessoas atendidas e evidências"); os campos Programa, Período (início e fim, preenchidos com a vigência do orçamento vigente) e Formato (PDF/XLSX; o técnico oferece os formatos que a API aceita). Destaque **"Gerar relatório"**:
- Prestação → `baixarPrestacaoDeContas` (Task 4), que baixa o arquivo.
- Técnico → chama `obterPreviaDoRelatorio` e troca a tela pela prévia, com as pendências e a seleção de evidências que a API devolve, e o botão "Exportar".
Abaixo, `h2` "Gerados recentemente", vindo de `listarEmissoes`, com "Baixar".
- [ ] **Step 1: Failing tests:**
  - `test_um_destaque`
  - `test_escolhe_tipo`
  - `test_prestacao_baixa_arquivo`
  - `test_tecnico_mostra_previa_depois_do_clique` (antes do clique, nenhum elemento de prévia)
  - `test_gerados_recentemente`
  - `test_so_coordenacao_e_direcao` (`rotaPermitida('relatorios')` continua `report`)
- [ ] **Step 2: Run** `node --test tests/relatorios.test.js`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(plataforma): tela única de Relatórios`

### Task 12: Atividades

**Files:** Modify `Frontend/Gestao/telas/atividades.js:131-480`, `tests/atividades.test.js`, `tests/us05-criterios.test.js`

**Interfaces:** mantém `mostrarAgenda`, `mostrarRegistro`, `situacaoDoEncontro`, `validarArquivo` e `presencasParaApi`. `PASSOS` sai. `validarPasso` vira `validarChamada({ data, conteudo, presencas, pessoas }, hoje) -> string` (a mensagem do primeiro erro, ou ""), com as mesmas regras dos passos de hoje somadas.

- Agenda (§7.5; `atividades.html`):
  - Educador, no celular: lista agrupada por dia (`h3` "Hoje · seg 30/11"), com a linha `turma` / `hora–hora · local`. "Fazer chamada" (`.btn`) só quando `!registrado && data <= hoje`; "Registrada ›" como link; senão, "Agendada".
  - Demais papéis: a tabela com cabeçalhos exatos "Quando", "Turma", "Educador", "Chamada" e o chip "Pendente" só quando atrasado.
  - O link fixo "Fila local de registros no dispositivo" sai. Com itens na fila, aparece o aviso `"N chamada(s) salva(s) no celular, esperando internet"` com o link para `#/sincronizacao`.
- Registro: uma página com o cabeçalho (turma, data, horário, local), `h2` "Quem veio?" + "Todos presentes", três botões por pessoa (Veio / Faltou / Justif., e com Justif. aparece o campo do motivo), `h2` "O que aconteceu?", `h2` "Fotos" (opcional) e o destaque "Salvar chamada". Salvar continua indo para a fila.
- [ ] **Step 1: Failing tests:**
  - `test_registro_em_uma_pagina` (nenhum `.stepper`; os três `h2` existem)
  - `test_tres_botoes_de_presenca_e_motivo_so_em_justificada`
  - `test_validar_chamada_mensagens` (sem conteúdo; pessoa sem marcação; data futura)
  - `test_agenda_educador_fazer_chamada_so_hoje_e_atrasado`
  - `test_tabela_coordenacao_cabecalhos`
  - `test_aviso_de_fila_so_com_itens`
  - Ajuste os testes atuais que navegam pelos passos.
- [ ] **Step 2: Run** `node --test tests/atividades.test.js tests/us05-criterios.test.js`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(gestao): agenda por dia e chamada em uma página`

### Task 13: Pessoas

**Files:** Modify `Frontend/Gestao/telas/pessoas.js:112-800`, `tests/pessoas.test.js`

**Interfaces:** mantém `mostrarPessoas`, `mostrarCadastroDePessoa` e `mostrarPessoa` (o parâmetro `aba` sai). `ETAPAS` e `validarEtapa` saem; entra `validarCadastro(rascunho, hoje) -> string`, com as regras das etapas somadas.

- Lista (§7.6; `pessoas.html`): campo de busca com evento `input` (com debounce de 300 ms), sem botão nem seletor de programa. Cabeçalhos exatos "Pessoa", "Programa", "Responsável". A idade vai abaixo do nome; o chip "Sem autorização de imagem" só aparece quando `autorizacao_imagem !== "vigente"`. Destaque "Cadastrar pessoa" quando `pode(perfil,'people')`.
- Cadastro: uma página com `h3` "Dados pessoais", "Família" e "Documentos e autorização de imagem" (esta última com a nota "(pode completar depois)") e o destaque "Salvar cadastro". Ao salvar, roda `verificarDuplicidade`: se houver semelhantes, um aviso com a lista e a confirmação "É outra pessoa" antes de enviar. Menor sem responsável legal: a mensagem de erro de hoje.
- Perfil: sem abas. Cabeçalho `nome` / `N anos · programa · família · situação`. Esquerda, `h2` "Trajetória"; direita, `h2` "Família", "Uso de imagem" e "Documentos". As ações de cadastro, quando `podeCadastrar`, vão para `acoes({secundarias: [Editar cadastro, Incluir responsável, Nova autorização, Registrar documento]})`, que vira ⋯. "Revogar" fica na linha da autorização vigente.
- [ ] **Step 1: Failing tests:**
  - `test_busca_sem_botao`
  - `test_cabecalhos_da_lista`
  - `test_chip_so_sem_autorizacao`
  - `test_cadastro_uma_pagina`
  - `test_duplicidade_pede_confirmacao_ao_salvar`
  - `test_menor_sem_responsavel_bloqueia`
  - `test_perfil_sem_abas_tres_blocos_a_direita`
  - `test_menu_mais_so_para_quem_cadastra`
- [ ] **Step 2: Run** `node --test tests/pessoas.test.js`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(gestao): pessoas com busca direta, cadastro em uma página e perfil sem abas`

### Task 14: Alertas

**Files:** Modify `Frontend/Gestao/telas/alertas.js:105-293`, `tests/alertas.test.js`; `app.js` (`alertsApiPage` sem o sino do topo; as abas Atendimentos e Rede de proteção continuam via `sectionNav('acompanhamento')`)

- Lista (§7.7; `alertas-v2.html`): seletor `"Abertos ▾"` (situacao `aberto` / `encerrado`); cada linha com `pessoa` / `"N faltas seguidas · <turma>"` → detalhe.
- Detalhe: o cabeçalho `pessoa` / `"N faltas seguidas em <turma> · <programa> · aberto em DD/MM"`; destaque "Registrar ação" e contorno "Encerrar alerta" (os dois somem quando o alerta está encerrado). Esquerda, `h2` "O que já foi feito" (linha do tempo); direita, `h2` "Faltas" (cada uma com o link "ver chamada") e `h2` "Responsável".
- [ ] **Step 1: Failing tests:**
  - `test_lista_so_abertos_por_padrao`
  - `test_linha_resumida`
  - `test_detalhe_um_destaque_um_contorno`
  - `test_encerrado_sem_botoes`
  - `test_sem_menu_mais` (nenhum "⋯")
- [ ] **Step 2: Run** `node --test tests/alertas.test.js`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(gestao): alertas com uma ação principal`

### Task 15: Indicadores

**Files:** Modify `Frontend/Gestao/telas/indicadores.js:60-219`, `tests/indicadores.test.js`; `app.js` (`indicatorsApiPage` sem "Gerar relatório" e sem `sectionNav('resultados')`)

- Tela (§7.8; `indicadores-v3.html`): `h1` "Indicadores"; o mês com os botões ‹ › (`aria-label` "Mês anterior" / "Próximo mês"); a nota de período em andamento (`avisoDoPeriodo`, que já existe).
  - Quatro `.indicador-total`: `iconeDoIndicador` com destaque (perfil, calendario, auditoria, relogio), o número e os rótulos exatos "pessoas acompanhadas", "encontros realizados", "de frequência", "de atividades".
  - `h2` "Por programa" e um `.indicador-programa` por programa: o nome + os quatro números com `iconeDoIndicador` sem destaque e os rótulos "pessoas", "encontros", "frequência", "atividades".
  - Saem o gráfico, o bloco de metas e o filtro de programa.
- [ ] **Step 1: Failing tests:**
  - `test_quatro_totais_com_rotulos`
  - `test_um_cartao_por_programa`
  - `test_sem_grafico_sem_metas_sem_filtro`
  - `test_setas_mudam_o_mes` (a consulta seguinte pede `inicio` do mês anterior)
  - `test_sem_emoji`: o texto do container não casa com `/\p{Extended_Pictographic}/u`
- [ ] **Step 2: Run** `node --test tests/indicadores.test.js`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(gestao): indicadores com totais e cartões por programa`

### Task 16: Auditoria

**Files:** Modify `Frontend/Gestao/telas/auditoria.js`, `Frontend/Shared/auditoria-dados.js`, `tests/auditoria.test.js`

**Interfaces:** `auditoria-dados.js` ganha `periodoEscolhido(opcao: "30dias"|"mes"|"datas", hoje: string, datas?) -> {desde, ate}` e `fraseDoEvento(evento) -> {frase, detalhe}` (ex.: `"Luana aprovou a despesa \"Bolas e coletes\""`; para ações sem frase conhecida, `"<quem> · <ação>"`).

- Tela (§7.9; `auditoria-contas-v2.html`): busca (`input`); chips "Tudo", "Gestão", "Financeiro", "Acesso" (mapeados para os `MODULOS` atuais); seletor "Últimos 30 dias ▾" com "Este mês" e "Escolher datas…" (este último mostra as duas datas). Muda e consulta, sem "Aplicar". Linha: `DD/MM HH:MM` / a frase / o detalhe + a etiqueta do módulo. A paginação continua.
- [ ] **Step 1: Failing tests:**
  - `test_sem_botao_aplicar`
  - `test_chip_filtra_modulo`
  - `test_periodo_30_dias` (`periodoEscolhido("30dias","2026-11-30")` → `{desde:"2026-10-31", ate:"2026-11-30"}`)
  - `test_frase_aprovacao`
  - `test_psicologo_continua_so_proprios` (o aviso de escopo atual continua)
- [ ] **Step 2: Run** `node --test tests/auditoria.test.js`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(plataforma): auditoria em frases, com chips e período`

### Task 17: Contas (Administração)

**Files:** Modify `Frontend/Admin/admin.js:100-372`, `Frontend/Admin/admin.css`, `Frontend/Financeiro/tests/admin.test.js`. Delete `Frontend/Gestao/telas/usuarios.js`, `tests/usuarios.test.js`, e `usersApiPage` + `case 'usuarios'` em `app.js` (que redireciona para `../Admin/`)

- Tela (§7.10; `auditoria-contas-v2.html`): a barra lateral única (Task 4); `h1` "Contas", sub "Quem entra na plataforma e com qual papel"; destaque "Nova conta" (o diálogo atual "Cadastrar pessoa" passa a se chamar "Nova conta"); busca por nome ou e-mail (`input`, filtrando no navegador a lista carregada); cabeçalhos exatos "Pessoa", "Papéis" e uma coluna sem título; o e-mail abaixo do nome; o chip da situação só quando a situação não é `ativo`; uma ação por linha: "Gerar código" quando `aguardando_primeiro_acesso`, senão "Editar".
- [ ] **Step 1: Failing tests:**
  - `test_titulo_contas_e_nova_conta`
  - `test_busca_por_nome_e_email`
  - `test_uma_acao_por_linha`
  - `test_situacao_ativo_nao_aparece`
  - `test_usa_menu_da_plataforma` (o item `contas` está ativo)
- [ ] **Step 2: Run** `cd Frontend/Financeiro && node --test tests/admin.test.js`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test` nos dois módulos. Expected: PASS.
- [ ] **Step 5: Commit** `feat(admin): tela de Contas no menu da plataforma`

### Task 18: Limpeza e verificação final

**Files:** `Frontend/Gestao/app.js` (funções de demo que ficaram sem uso pelas rotas removidas: `dashboard`, `programDetail`, `integrationApiPage`, `classesPage`, `peoplePage`…; **mantenha** as das telas demo que continuam: aprendizagem, importacao, atendimentos, rede, guia, mapa, mobile), `Frontend/Gestao/README.md` (tabela "Telas ligadas à API"), `docs/front-financeiro.md`, `docs/permissoes-gestao.md` (só se alguma rota de tela mudou de nome), `Frontend/Gestao/tests/estrutura.test.js`, `Frontend/Financeiro/tests/estrutura.test.js`

- [ ] **Step 1:** `rg -n "visao-geral|visao-integrada|menu-unificado|telas/(lancamentos|conciliacao|projetos|projeto|painel|relatorios)\.js|usuarios\.js" Frontend docs`. Expected: nenhuma ocorrência fora de `docs/superpowers/`.
- [ ] **Step 2:** `rg -nP "\p{Extended_Pictographic}" Frontend --glob '!**/node_modules/**' --glob '!**/tests/**'`. Expected: nenhuma ocorrência nova em relação a `main`.
- [ ] **Step 3:** atualize READMEs e docs para os nomes novos (Início, Programas, Despesas, Relatórios, Contas).
- [ ] **Step 4: Run tudo:** `cd Frontend/Gestao && npm test`, `cd Frontend/Financeiro && npm test`, `pytest Backend -q`. Expected: tudo PASS.
- [ ] **Step 5:** abra cada papel no navegador (skill `run`) contra o backend local com `scripts/carga-demonstracao.py` e confira, papel por papel, o menu da §5 e uma ação principal por tela.
- [ ] **Step 6: Commit** `chore(plataforma): remove telas substituídas e atualiza a documentação`
