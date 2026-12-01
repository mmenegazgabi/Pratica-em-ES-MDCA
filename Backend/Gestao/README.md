# Backend/Gestao

Backend do Módulo de Gestão.

Dono: time de Gestão.

## Estrutura

```
Gestao/
  banco.py        # conexão com o PostgreSQL: reexporta Shared/banco.py (a mesma do Financeiro)
  acesso.py       # quem pode consultar e gerenciar cada programa (provisório até a T-33);
                  # regras documentadas em docs/permissoes-gestao.md
  auditoria.py    # registro de eventos na trilha única (log_auditoria)
  programas.py    # programas (regras e consultas, um arquivo por assunto)
  plano_de_acao.py  # objetivos, ações, metas, registros do realizado e painel
  equipe.py       # equipe e espaços de cada programa
  indicadores.py  # indicadores agregados por programa e período (US-10)
  relatorio_tecnico.py  # relatório técnico do programa (US-11), desenhado por Shared/relatorios.py
  usuarios.py     # usuários e papéis da plataforma (só consulta)
  rede.py         # rede de proteção: visitas, encaminhamentos e providências (US-08)
  atendimentos.py # atendimentos técnicos com sigilo por padrão e versões (US-07)
  aprendizagem.py # aprendizagem profissional: contratos, empresas parceiras e jornadas (US-09)
  importacao.py   # importação de cadastros (CSV) com conferência e pendências (US-14)
  routers/        # rotas FastAPI, todas com prefixo /gestao
    __init__.py   # junta todos os routers de Gestão num só
  tests/          # testes do módulo, rodados pelo job backend-gestao do CI
```

- A API não tem entrada própria: [`Backend/main.py`](../main.py), a entrada única
  publicada no Cloud Run, inclui só o router de `routers/__init__.py`. Uma rota nova
  de Gestão entra nesse arquivo, sem mexer no `main.py` compartilhado com o Financeiro.
- As tabelas são criadas pelas migrations do Alembic em
  [`Backend/Shared/migrations`](../Shared/migrations) (head único, compartilhado com
  o Financeiro). O código de Gestão só lê e grava.
- Sem `DATABASE_URL` configurada ou com o banco fora do ar, as rotas respondem 503.
- Autenticação: a sessão do login único (T-35), a mesma do Financeiro. O token de
  serviço (`FINANCEIRO_API_TOKEN`) só vale em testes e scripts locais; no Cloud Run a API
  o ignora (ver [`docs/login.md`](../../docs/login.md)).

## Rotas

### Programas e plano de ação (US-02)

Sobre o cadastro canônico de Programas/Projetos
(tabela `projetos`, ARQ-02, a mesma que o Financeiro usa em orçamentos e lançamentos):

Quem pode (T-87): **consultar** = equipe ativa do programa, direção, coordenação e
administração; **alterar** = coordenação e administração. A coordenação é uma só: o
papel `coordenacao` na conta (`usuarios_papeis`), que vale para todos os programas. Ela
não existe como vínculo de programa (a API recusa e o banco tem um CHECK). A plataforma
final não terá perfil de administração: a coordenação tem a visão geral, e a equipe fica
limitada aos programas em que está vinculada.

| Rota | O que faz | Quem pode |
|---|---|---|
| `GET /gestao/programas` | Lista os programas (id, nome, identificador e vigência) | Cada um vê só os que pode consultar (direção, coordenação e administração: todos) |
| `POST /gestao/programas` | Cadastra um programa: `nome`, `identificador`, `publico`, `responsavel`, `vigencia_inicio`, `vigencia_fim` e `descricao` opcional | Coordenação e administração (US-02) |
| `GET /gestao/programas/{id}` | Dados completos do programa | Consultar |
| `PATCH /gestao/programas/{id}` | Edita os dados do programa: só os campos enviados mudam, e o resultado segue as regras do cadastro (um programa antigo, só com nome, precisa ganhar os obrigatórios) | Alterar |
| `GET`/`POST …/{id}/objetivos` | Objetivos do plano de ação: `descricao` | Consultar / alterar |
| `GET`/`POST …/{id}/acoes` | Ações de um objetivo: `objetivo_id`, `descricao`, `periodo_inicio`, `periodo_fim`, `resultado_esperado` e `periodicidade` | Consultar / alterar |
| `GET`/`POST …/{id}/metas` | Metas de uma ação: `acao_id`, `descricao`, `valor_planejado` e `unidade` opcional | Consultar / alterar |
| `GET`/`POST …/{id}/metas/{meta_id}/registros` | O que foi realizado: `data`, `valor_realizado` e `observacao` opcional | Consultar / alterar |
| `GET …/{id}/painel` | Planejado, realizado (soma dos registros) e percentual de cada meta | Consultar |

Regras:

- Campo obrigatório ausente ou em branco responde **400** com a lista do que falta
  (ex.: `Programa sem público e responsável.`). Tipo errado, como uma data mal
  formatada, continua **422**.
- O período de cada ação precisa caber na vigência do programa.
- `periodicidade`: `semanal`, `quinzenal`, `mensal`, `bimestral`, `trimestral`,
  `semestral` ou `anual`.
- Identificador repetido (sem diferenciar maiúsculas) responde **409**. Programa ou meta inexistente: **404**.
- O acesso segue a seção "Acesso às rotas de programa": quem não pode recebe **403**, e a
  tentativa fica em `log_auditoria`. Programa inexistente continua **404**.

### Equipe, espaços e usuários (US-01)

| Rota | O que faz | Quem pode |
|---|---|---|
| `GET /gestao/programas/{programa_id}/equipe` | Vínculos ativos (quem pode ser responsável de turma); `?incluir_desligados=true` traz o histórico | Equipe ativa do programa, direção, administração |
| `POST /gestao/programas/{programa_id}/equipe` | Vincula uma pessoa: `usuario_id`, `papel_id`, `data_entrada` | Coordenação, administração |
| `PATCH /gestao/programas/{programa_id}/equipe/{vinculo_id}/desligamento` | Registra a `data_saida`; o vínculo não é apagado | Coordenação, administração |
| `GET /gestao/programas/{programa_id}/espacos` | Espaços do programa | Equipe ativa do programa, direção, administração |
| `POST /gestao/programas/{programa_id}/espacos` | Cadastra um espaço: `nome`, `capacidade` opcional | Coordenação, administração |
| `GET /gestao/usuarios` | Usuários da plataforma (ativos e desativados) com papéis da plataforma e vínculos ativos; alimenta "Usuários e acessos" e a escolha de quem vincular | Administração, coordenação |
| `GET /gestao/papeis` | Catálogo de papéis (`id`, `nome`) | Qualquer usuário identificado |

Respostas de erro: 404 (programa ou vínculo inexistente), 403 (sem permissão),
409 (vínculo ativo repetido, desligamento já registrado, espaço com nome repetido),
400 (usuário ou papel inexistente, papel `coordenacao` — que é da conta, não de vínculo —,
saída antes da entrada) e 422 (corpo inválido).

### Indicadores (US-10)

`GET /gestao/indicadores?programa_id=&inicio=&fim=` devolve os indicadores do período
(sem datas, o mês atual; com só uma das datas, o mês dela), por programa e no total. É
o cálculo único que a tela de Indicadores, a Visão geral e o relatório técnico usam.

- **Quem vê:** cada pessoa vê os programas que pode consultar (equipe: os do seu vínculo
  ativo; direção, coordenação e administração: todos). Com `programa_id` fora do
  recorte, **403** registrado em `log_auditoria`; programa inexistente, **404**.
- **Período fechado:** `periodo.fechado` é verdadeiro quando o fim já passou. Um
  período que inclui hoje ainda pode mudar. Não há fechamento manual.
- **Números:** pessoas acompanhadas (matrícula na turma durante o período, sem lista de
  espera), encontros realizados, presenças e ausências (falta justificada conta como
  ausência), frequência, horas (duração da turma em cada encontro) e a média das metas
  com o realizado acumulado até o fim do período.
- **Sem dado pessoal:** só contagens, somas e percentuais.
- Período invertido ou com mais de 366 dias: **400**.

`GET /gestao/pendencias` (T-91, Visão geral) usa os mesmos filtros, o mesmo recorte e o
mesmo acesso, e devolve só contagens do que falta antes de fechar o período:

- **Chamadas sem registro:** dias previstos da turma (dias da semana), desde a criação
  da turma até ontem, sem encontro registrado.
- **Encontros sem evidência:** encontros do período sem foto ou documento.
- **Autorizações de imagem vencidas ou revogadas:** pessoas ativas do programa sem
  autorização vigente hoje (quem nunca teve não entra).

### Relatório técnico (US-11)

| Rota | O que faz |
|---|---|
| `POST /gestao/relatorios-tecnicos/previa` | O conteúdo do relatório (mesmas seções e linhas do arquivo) e as pendências |
| `POST /gestao/relatorios-tecnicos/exportacao?formato=pdf\|xlsx` | O arquivo; a emissão fica na trilha (`relatorio_tecnico_emitido`) |
| `GET /gestao/relatorios-tecnicos/emissoes` | Histórico das emissões, lido da trilha |

Corpo da prévia e da exportação: `programa_id`, `inicio`, `fim` (sem datas, o mês atual),
`finalidade` (`interna` ou `externa`), `secoes` (`plano`, `pessoas`, `atividades`,
`indicadores`, `evidencias`, `financeiro`) e `evidencias` (ids; vazio = todas do período).

- **Quem emite:** coordenação e administração, nas duas finalidades; direção, só
  `externa`; a equipe não emite. A seção financeira só entra para quem vê valores
  financeiros.
- **Circulação externa sem dados pessoais:**
  - pessoas aparecem só em número por turma;
  - os encontros saem sem o conteúdo digitado;
  - entram só as evidências em que todas as pessoas presentes têm autorização de imagem
    vigente, sem descrição nem nome do arquivo.
- **Pendências antes da versão final:** chamadas sem registro, encontros sem evidência,
  autorizações de imagem vencidas e evidências barradas. Aparecem na prévia, mas não
  bloqueiam a emissão.

### Rede de proteção (US-08)

Visitas domiciliares, encaminhamentos à rede e providências de proteção de direitos
(tabela `registros_rede`, T-66). Quem pode está em `docs/permissoes-gestao.md`: a
assistência social do programa e a administração acompanham; a coordenação só consulta e
não abre os registros com sigilo reforçado.

| Rota | O que faz |
|---|---|
| `GET /gestao/rede` | Registros dos programas que a pessoa consulta, pendentes primeiro (pelo prazo). Filtros: `programa_id`, `pessoa_id` e `situacao`. Um registro com sigilo reforçado que a pessoa não pode abrir vem com `conteudo_restrito: true` e sem destino, participantes, relato, providências e retorno |
| `POST /gestao/rede` | Registra: `pessoa_id`, `tipo` (`encaminhamento`, `visita_domiciliar` ou `protecao_direitos`), `data`, `relato`, e opcionais `prazo_retorno`, `destino`, `participantes` e `providencias`. Quem registra é o profissional responsável |
| `GET /gestao/rede/avisos` | Registros da própria pessoa com o retorno vencido (o aviso ao responsável) |
| `GET /gestao/rede/{id}` | Registro completo (a consulta vai para a auditoria) |
| `POST /gestao/rede/{id}/retorno` | Retorno da rede: `data` e `relato`. Conclui o acompanhamento (uma vez só: depois, 409) |

Regras:

- O nível de sigilo vem do tipo: `protecao_direitos` → `sigilo_reforcado`; os demais →
  `equipe_tecnica`. O cliente não escolhe.
- Proteção de direitos sem providência, encaminhamento sem prazo de retorno, registro sem
  relato e prazo antes da data respondem **400**.
- O registro guarda o programa e o núcleo familiar que a pessoa tem na hora (`familia`
  na resposta).
- `situacao` é calculada no dia: `concluido` (há retorno), `retorno_vencido` (prazo
  passou sem retorno), `aguardando_retorno` (ainda no prazo) ou `registrado` (sem prazo).
  O prazo vale até o fim do dia: o registro vence no dia seguinte.
- A tela é a Rede de proteção da Gestão (`Frontend/Gestao/telas/rede.js`, T-67). O
  retorno vencido fica em destaque na lista, e `GET /gestao/rede/avisos` alimenta as
  notificações e a Visão geral de quem registrou.
- Os critérios da US-08 (T-68) estão em `tests/test_gestao_us08_criterios.py`.

### Aprendizagem profissional (US-09)

Contratos de aprendizagem com empresa parceira e o registro das horas teóricas e práticas
(tabelas `empresas_parceiras`, `contratos_aprendizagem` e `jornadas_aprendizagem`, T-69).
Quem pode está em `docs/permissoes-gestao.md`: a coordenação e a administração cadastram,
editam e registram horas; a direção consulta todos os programas e a assistência social,
os programas em que tem vínculo.

| Rota | O que faz |
|---|---|
| `GET /gestao/aprendizagem/contratos` | Contratos dos programas que a pessoa consulta, com o painel de horas. Os que terminam antes vêm primeiro e os encerrados por último. Filtros: `programa_id`, `pessoa_id` e `situacao` (`a_iniciar`, `vigente`, `encerrado`) |
| `POST /gestao/aprendizagem/contratos` | Cadastra: `pessoa_id`, `empresa` (nome), `supervisor`, `funcao`, `inicio`, `fim`, `horas_semanais`, `horas_teoricas_previstas` e `horas_praticas_previstas`, todos obrigatórios |
| `GET /gestao/aprendizagem/contratos/{id}` | Contrato com o painel e as jornadas, da mais recente para a mais antiga |
| `PATCH /gestao/aprendizagem/contratos/{id}` | Troca os dados do contrato (todos os campos de novo; a pessoa e o programa não mudam) |
| `POST /gestao/aprendizagem/contratos/{id}/jornadas` | Horas realizadas numa data: `data`, `horas_teoricas`, `horas_praticas` e `observacao` opcional. Devolve o painel atualizado |
| `GET /gestao/aprendizagem/avisos` | Contratos a até 60 dias do fim (o aviso de término, só para a coordenação e a administração) |
| `GET /gestao/aprendizagem/empresas` | Empresas parceiras já cadastradas |

Regras:

- Campo obrigatório faltando ou só com espaços responde **400** (`campos_obrigatorios`,
  com a lista em `campos`); fim igual ou antes do início e horas zeradas também.
- A empresa é informada pelo nome e reaproveitada quando já existe, sem diferenciar
  maiúsculas nem espaços nas pontas.
- O contrato fica no programa que a pessoa tem na hora do cadastro.
- Cada jornada tem horas teóricas e/ou práticas (no máximo 24 no dia), numa data dentro
  da vigência e nunca no futuro.
- Painel: `previstas`, `realizadas` (soma das jornadas) e `pendentes` (o que falta, nunca
  negativo), em `teoricas` e `praticas`.
- `situacao` é calculada no dia. `aviso_de_termino` vale do dia em que faltam 60 dias até
  o último dia do contrato (61 dias: ainda não).
- Cadastro, edição e registro de horas ficam na auditoria, com a descrição "Contrato de
  aprendizagem · Programa", sem nome de pessoa.
- Os critérios da US-09 (T-71) estão em `tests/test_gestao_us09_criterios.py`.

### Auditoria (US-13)

Tudo vai para a trilha única (`log_auditoria`), por `Gestao/auditoria.py`, na mesma
transação da ação: se ela falhar, o evento também não fica. A consulta é a tela única de
Auditoria (`GET /auditoria`), com filtros por módulo, pessoa, ação e período.

- **Consultas a dados sensíveis:** cadastro e trajetória de uma pessoa, chamada de um
  encontro e alerta de infrequência. Listas não entram, só a abertura de um registro.
- **Alterações:** programas, plano de ação, equipe, espaços, pessoas, responsáveis,
  documentos, autorizações, turmas, matrículas, lista de espera, encontros e evidências.
  O reenvio de um encontro ou evidência pela fila offline não duplica o evento.
- **Também:** acessos negados, downloads, alertas automáticos e relatórios emitidos.
- **Cada evento** guarda quem fez, quando, a ação, o item (`alvo_tipo` e `alvo_id`) e o
  programa. O detalhe mostra o tipo e o programa (ex.: "Pessoa atendida · Semear"), sem
  nome de pessoa atendida.
- **Rótulos da tela** ("Consultou cadastro de pessoa atendida"): ficam em `ROTULOS`, em
  `Gestao/auditoria.py`. O `Financeiro/auditoria.py` lê de lá. Um teste confere que toda
  ação gravada pela Gestão tem rótulo.

### Atendimentos técnicos (US-07)

Atendimentos sociais e psicológicos com sigilo por padrão e versões (tabelas
`atendimentos` e `atendimentos_versoes`, T-62; API da T-63). Quem pode está em
`docs/permissoes-gestao.md`.

| Rota | O que faz |
|---|---|
| `GET /gestao/atendimentos` | Atendimentos dos programas que a pessoa vê, os mais recentes primeiro, sem o relato. Filtros: `programa_id` e `pessoa_id`. O que a pessoa não pode abrir vem com `conteudo_restrito: true` |
| `POST /gestao/atendimentos` | Registra (versão 1): `pessoa_id`, `tipo` (`social` ou `psicologico`, o do papel de quem registra), `data`, `relato`, e opcionais `modalidade` (`individual`, `familiar`, `em_grupo`), `participantes`, `providencias` e `nivel_sigilo` (só o social escolhe) |
| `GET /gestao/atendimentos/{id}` | Registro com a versão atual (`atual`), o histórico (`versoes`, da mais recente para a mais antiga, com autor e horário) e `pode_editar`. A consulta vai para a auditoria |
| `POST /gestao/atendimentos/{id}/versoes` | Edição confirmada: uma versão nova e completa (`data`, `relato`, `modalidade`, `participantes`, `providencias`) |

Regras:

- O psicológico é sempre `restrito`: só o profissional que registrou (e a administração)
  lê o conteúdo. O psicólogo vê só os próprios registros. Pedir `equipe_tecnica` num
  psicológico responde **400**.
- O social é `equipe_tecnica` por padrão: a assistência social e a psicologia do programa
  leem. Marcado como `restrito`, só quem registrou lê.
- O atendimento guarda o programa e o núcleo familiar que a pessoa tem na hora.
- As versões nunca mudam (o banco barra UPDATE e DELETE); duas edições ao mesmo tempo
  respondem **409** para a segunda.
- Os atendimentos entram na trajetória da pessoa; quem não lê o registro vê só "Registro
  técnico restrito".
- Os critérios da US-07 (T-65) estão em `tests/test_gestao_us07_criterios.py`.

### Importação de cadastros (US-14)

Carga em lote dos cadastros ativos para a migração inicial (tabelas `importacoes` e
`importacoes_linhas`, T-84). Só a coordenação e a administração.

| Rota | O que faz |
|---|---|
| `POST /gestao/importacoes/previa` | `nome_arquivo` e `conteudo` (o texto do CSV). Devolve o resultado de cada linha e os totais, sem gravar nada |
| `POST /gestao/importacoes` | O mesmo corpo. Grava os cadastros, a carga e o resultado de cada linha, e confere uma amostra com a origem |
| `GET /gestao/importacoes` | Histórico de cargas, com os totais |
| `GET /gestao/importacoes/{id}` | Uma carga com todas as linhas, a amostra conferida e as divergências |

Regras:

- Colunas: `nome`, `nascimento`, `responsavel`, `familia` e `programa` (vírgula ou ponto e
  vírgula; cabeçalho com ou sem acento). Data em AAAA-MM-DD ou DD/MM/AAAA; programa pelo
  nome, pelo identificador ou pelo id. Até 5000 linhas por carga.
- **Não importado:** sem nome, sem nascimento válido (o cadastro exige a data), nascimento
  no futuro, programa inexistente ou linha repetida no arquivo.
- **Já cadastrado:** mesma pessoa (nome e nascimento) no banco. Reimportar o mesmo arquivo
  não duplica ninguém.
- **Importado com pendência:** sem família ou, para menor de idade, sem responsável legal.
  A pessoa entra com a situação `pendente` e a pendência na observação; as outras linhas
  seguem normalmente.
- Linhas com a mesma família no arquivo ficam no mesmo núcleo familiar.
- Os totais batem com a origem (CHECK no banco: cada linha tem um resultado só). Até 10
  cadastros criados, espalhados pela carga, são lidos de novo e comparados com a origem
  (`confere` ou `divergente`).
- Os critérios da US-14 (T-86) estão em `tests/test_gestao_us14_criterios.py`.

## Acesso às rotas de programa (provisório até a T-33)

- O backend aceita a sessão do login único (`docs/login.md`): com o token da sessão,
  quem chama é o dono dela. Também aceita o token de serviço com o cabeçalho
  `X-Usuario-Id`, como no Financeiro (sem ele, 400). O front da Gestão usa a sessão
  quando a pessoa entrou pela tela inicial (`mdca.sessao`); sem sessão, cai no código de
  acesso e no `X-Usuario-Id`, como antes.
- Os papéis vêm do banco, não de cabeçalho: os da plataforma em `usuarios_papeis`
  (direção, coordenação e administração) e os do programa em `vinculos_equipe`.
- **Vínculo ativo** é o que não tem data de saída ou tem a saída no futuro. A partir
  da data de saída o acesso ao programa é bloqueado, e o vínculo fica no histórico.
- Usuário inexistente ou desativado não acessa nenhum programa.
- Toda negação grava em `log_auditoria` (módulo `gestao`, ação `acesso_negado`,
  programa, método e rota) antes de responder 403. Na lista de usuários o alvo é
  `usuarios`, sem id.
- No modo serviço, quem tem o token pode se identificar como qualquer usuário; a
  proteção real vem quando o front migrar para a sessão e com a T-33 (RBAC).
- O cadastro de pessoas e papéis da plataforma é feito na tela Administração (ou com
  `python -m Acesso.criar_admin`, veja `docs/login.md`). Para testar as telas de Gestão, vale incluir também
  um programa, uma coordenação e uma educadora:

  ```sql
  INSERT INTO usuarios (id, nome) VALUES ('admin', 'Administração');
  INSERT INTO usuarios_papeis (usuario_id, papel_id) VALUES ('admin', 'administracao');

  -- Opcional, para testar o frontend:
  INSERT INTO projetos (id, nome) VALUES ('p-semear', 'Semear');
  INSERT INTO usuarios (id, nome) VALUES ('ana', 'Ana Martins'), ('jessica', 'Jéssica Almeida');
  INSERT INTO usuarios_papeis (usuario_id, papel_id) VALUES ('ana', 'coordenacao');
  INSERT INTO vinculos_equipe (id, usuario_id, programa_id, papel_id, data_entrada) VALUES
    ('v-jessica', 'jessica', 'p-semear', 'educador', '2026-03-01');
  ```

## Testes

```bash
cd Backend/Gestao
pip install -r requirements.txt
pytest
```

Os testes que leem do banco precisam de um PostgreSQL descartável em
`TEST_DATABASE_URL` (o nome do banco deve conter `test`; as fixtures apagam dados e
aplicam as migrations). Sem a variável, eles são pulados localmente; no CI a falta
do banco faz o job falhar. Um jeito rápido de subir um banco local:

```bash
docker run --rm -d --name mdca-test -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=mdca_test -p 5432:5432 postgres:16
TEST_DATABASE_URL=postgresql://postgres:postgres@localhost:5432/mdca_test pytest
```
