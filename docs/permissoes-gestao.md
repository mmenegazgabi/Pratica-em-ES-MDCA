# Matriz de permissões do Módulo de Gestão

O que cada papel pode fazer no Módulo de Gestão (T-42 · US-01). Complementa a matriz do
Financeiro (T-37), que deve ficar ao lado deste arquivo, em `docs/`.

A matriz descreve o que a **API aplica hoje**. Quem decide é o backend
([`Backend/Gestao/acesso.py`](../Backend/Gestao/acesso.py)), sempre com os papéis lidos
do banco. O menu do frontend só esconde telas e não protege nenhum dado. O teste
[`test_matriz_permissoes_doc.py`](../Backend/Gestao/tests/test_matriz_permissoes_doc.py)
compara a seção [Fonte no código](#fonte-no-código) com o `acesso.py`. Se uma regra
mudar no código e não aqui, o CI falha.

Quando o middleware de autorização (T-33) substituir o `acesso.py`, ele precisa manter
estas regras, ou este documento precisa mudar junto.

## Papéis

São os ids da tabela `papeis`, que é a mesma lista usada pelo Financeiro. Cada papel é
atribuído de um destes dois jeitos:

| Papel | id | Onde é atribuído | Alcance |
|---|---|---|---|
| Coordenação | `coordenacao` | papel da plataforma (`usuarios_papeis`) | todos os programas; também cadastra programas novos (T-87) |
| Educadora / Educador social | `educador` | vínculo com o programa | só os programas em que tem vínculo ativo |
| Assistente social | `assistente_social` | vínculo com o programa | só os programas em que tem vínculo ativo |
| Psicóloga / Psicólogo | `psicologo` | vínculo com o programa | só os programas em que tem vínculo ativo |
| Direção | `direcao` | papel da plataforma (`usuarios_papeis`) | todos os programas |
| Administração do sistema | `administracao` | papel da plataforma | todos os programas |

O papel `voluntario_financeiro` é do Financeiro e não dá nenhum acesso na Gestão.

**A coordenação é uma só (T-87).** Ela é dada na conta, na tela de Administração, e vale
para todos os programas: cria e edita qualquer programa e cuida de equipe, turmas,
pessoas, chamadas e alertas. Ela **não existe como vínculo de programa**: a aba Equipe não
oferece o papel, a API recusa (400) e o banco também recusa
(`ck_vinculos_equipe_sem_coordenacao`). É a mesma regra do Financeiro, que já trata
`coordenacao` como "vê todos os programas".

**Vínculo ativo** é um vínculo sem data de saída, ou com a data de saída ainda no
futuro. A partir da data de saída, o acesso ao programa é bloqueado e o vínculo continua
no histórico. Uma pessoa com mais de um vínculo no mesmo programa soma as permissões de
todos eles.

## Matriz por funcionalidade

Legenda: **Todos** = em todos os programas · **Programa** = só nos programas em que
tem vínculo ativo · **—** = não pode (a API responde 403 e registra a tentativa).

### Equipe e espaços do programa (US-01)

| Ação | Coordenação | Educador | Assist. social | Psicólogo | Direção | Administração |
|---|---|---|---|---|---|---|
| Consultar equipe, histórico e espaços | Todos | Programa | Programa | Programa | Todos | Todos |
| Vincular profissional, registrar desligamento e cadastrar espaço | Todos | — | — | — | — | Todos |

Rotas: `GET`/`POST /gestao/programas/{id}/equipe`,
`PATCH …/equipe/{vinculo}/desligamento`, `GET`/`POST …/espacos`.

A lista de equipe ativa é a mesma que será usada para escolher o responsável de uma
turma (T-51).

### Usuários da plataforma (US-01)

| Ação | Coordenação | Educador | Assist. social | Psicólogo | Direção | Administração |
|---|---|---|---|---|---|---|
| Listar usuários e seus vínculos | Sim | — | — | — | — | Sim |
| Consultar o catálogo de papéis | Sim | Sim | Sim | Sim | Sim | Sim |

Rotas: `GET /gestao/usuarios` e `GET /gestao/papeis`. A coordenação precisa da lista
para escolher quem vincular à equipe. Criar e editar contas ainda não tem rota na API.

### Visão integrada do programa (US-12)

| Ação | Coordenação | Educador | Assist. social | Psicólogo | Direção | Administração |
|---|---|---|---|---|---|---|
| Consultar a execução física (metas do plano) | Todos | Programa | Programa | Programa | Todos | Todos |
| Ver os valores financeiros (orçado, realizado, saldo) | Todos | — | — | — | Todos | Todos |

Rota: `GET /gestao/programas/{id}/visao-integrada`. Quem não vê os valores
financeiros recebe a visão com `financeira: null`, sem 403. Toda consulta é registrada
na auditoria (`consulta_visao_integrada`). Os valores financeiros vêm dos orçamentos do
próprio programa no banco (vínculo só pelo id; veja `docs/persistencia-financeiro.md`).

### Indicadores (US-10)

| Ação | Coordenação | Educador | Assist. social | Psicólogo | Direção | Administração |
|---|---|---|---|---|---|---|
| Consultar os indicadores agregados | Todos | Programa | Programa | Programa | Todos | Todos |
| Consultar as pendências do período (em números) | Todos | Programa | Programa | Programa | Todos | Todos |

Rota: `GET /gestao/indicadores`, com `programa_id`, `inicio` e `fim` opcionais (sem
datas, o mês atual). Sem `programa_id`, a resposta traz só os programas que a pessoa
pode consultar; com um programa fora do seu recorte, 403 registrado na trilha. A
resposta só tem números agregados (pessoas acompanhadas, encontros, presenças e
ausências, frequência, horas e média das metas), sem dado pessoal, e diz se o período
já fechou (`fechado`: o fim já passou).

Rota das pendências: `GET /gestao/pendencias`, com os mesmos filtros e o mesmo recorte.
Traz, por programa e no total, só contagens: chamadas sem registro, encontros sem
evidência e autorizações de imagem vencidas ou revogadas. Na Visão geral, o cartão
"Antes de fechar o período" aparece só para quem gera relatórios (coordenação, direção
e administração).

### Relatório técnico (US-11)

| Ação | Coordenação | Educador | Assist. social | Psicólogo | Direção | Administração |
|---|---|---|---|---|---|---|
| Prévia e emissão para consulta interna (com dados pessoais) | Todos | — | — | — | — | Todos |
| Prévia e emissão para circulação externa (sem dados pessoais) | Todos | — | — | — | Todos | Todos |
| Histórico de emissões | Todos | — | — | — | Todos | Todos |

Rotas: `POST /gestao/relatorios-tecnicos/previa`, `POST /gestao/relatorios-tecnicos/exportacao?formato=pdf|xlsx`
e `GET /gestao/relatorios-tecnicos/emissoes`. A seção financeira só entra para quem vê
valores financeiros. Cada exportação fica na trilha (`relatorio_tecnico_emitido`), e é
de lá que vem o histórico. A direção só emite para circulação externa porque não vê
dados individuais das pessoas atendidas.

### Pessoas atendidas (US-03)

Os cadastros têm dados de crianças e famílias. A Direção não vê cadastros individuais.

| Ação | Coordenação | Educador | Assist. social | Psicólogo | Direção | Administração |
|---|---|---|---|---|---|---|
| Listar, consultar o cadastro e a trajetória, buscar núcleos familiares | Todos | Programa | Programa | Programa | — | Todos |
| Verificar o uso de imagem de um material | Todos | Programa | Programa | Programa | — | Todos |
| Cadastrar pessoa (inclui a checagem de duplicidade) | Todos | — | Programa | — | — | Todos |
| Incluir responsável, registrar documento (com o arquivo, T-88) | Todos | — | Programa | — | — | Todos |
| Baixar o arquivo de um documento (registrado na auditoria) | Todos | Programa | Programa | Programa | — | Todos |
| Registrar e revogar autorização (uso de imagem) | Todos | — | Programa | — | — | Todos |

Rotas: `/gestao/pessoas…` e `GET /gestao/nucleos-familiares`. Sem filtro de programa,
a lista de pessoas e a busca de núcleos trazem só os programas da pessoa usuária. Para
a Direção, as duas voltam vazias, sem 403. O programa que vale é sempre o da pessoa
cadastrada.

### Atividades, chamada e evidências (US-05)

| Ação | Coordenação | Educador | Assist. social | Psicólogo | Direção | Administração |
|---|---|---|---|---|---|---|
| Consultar a agenda de encontros (sem nomes) | Todos | Programa | Programa | Programa | Todos | Todos |
| Registrar encontro com a chamada e enviar evidência | Todos | Programa | — | — | — | Todos |
| Consultar o encontro com a chamada e baixar evidência | Todos | Programa | Programa | Programa | — | Todos |

Rotas: `GET /gestao/programas/{id}/agenda`, `POST …/turmas/{turma}/atividades`,
`GET …/atividades/{id}`, `POST …/atividades/{id}/evidencias` e
`GET …/evidencias/{id}/arquivo`. A chamada e as evidências mostram crianças e
adolescentes, então consultá-las segue a regra de pessoas (a Direção não vê). Todo
download de evidência é registrado na auditoria (`download_evidencia`).

### Alertas de infrequência e busca ativa (US-06)

| Ação | Coordenação | Educador | Assist. social | Psicólogo | Direção | Administração |
|---|---|---|---|---|---|---|
| Consultar os alertas e o histórico do acompanhamento | Todos | — | Programa | — | — | Todos |
| Registrar ação de busca ativa e encerrar o alerta (com justificativa) | Todos | — | Programa | — | — | Todos |
| Configurar o limite de faltas do programa (pela edição do programa) | Todos | — | — | — | — | Todos |

Rotas: `GET /gestao/alertas`, `GET /gestao/alertas/{id}`, `POST …/acoes` e
`POST …/encerramento`. Os alertas nascem sozinhos quando uma chamada é registrada; a
geração e cada ação e encerramento ficam na auditoria. O alerta vai para a assistente social
ativa no programa; sem ela, para a coordenação (quem tem o papel na conta há mais tempo). Como no protótipo, educadores e
direção não veem os alertas (o resultado dos contatos com a família é sensível).

Na trajetória da pessoa (T-60), quem vê o cadastro vê também que houve o alerta, cada
ação de busca ativa e o encerramento; o resultado das ações e a justificativa do
encerramento só aparecem para quem acompanha os alertas do programa.

### Rede de proteção (US-08)

Visitas domiciliares, encaminhamentos à rede e providências de proteção de direitos.
Possível violação de direitos ganha sempre **sigilo reforçado**; os demais registros ficam
com a equipe técnica.

| Ação | Coordenação | Educador | Assist. social | Psicólogo | Direção | Administração |
|---|---|---|---|---|---|---|
| Listar os registros (sigilo reforçado aparece sem o conteúdo) | Todos | — | Programa | — | — | Todos |
| Abrir um registro da equipe técnica | Todos | — | Programa | — | — | Todos |
| Abrir um registro com sigilo reforçado | — | — | Programa | — | — | Todos |
| Registrar visita, encaminhamento ou providência e registrar o retorno | — | — | Programa | — | — | Todos |

Rotas: `GET`/`POST /gestao/rede`, `GET /gestao/rede/avisos`, `GET /gestao/rede/{id}` e
`POST …/{id}/retorno`. Como no protótipo, a coordenação consulta sem editar. Os avisos de
retorno vencido vão para o profissional responsável (quem registrou), enquanto ele
acompanha a rede do programa. A abertura de um registro, o registro e o retorno ficam na
auditoria (`consulta_rede`, `rede_registrada`, `retorno_rede_registrado`), sem nome nem
relato na descrição.

Na trajetória da pessoa, quem vê o cadastro vê que houve o acompanhamento da rede; a
situação, as providências e o retorno só aparecem para quem pode abrir aquele registro.

### Aprendizagem profissional (US-09)

Contratos de aprendizagem com empresa parceira, horas teóricas e práticas e o aviso de
término. Como no protótipo, quem cuida dos contratos é a coordenação.

| Ação | Coordenação | Educador | Assist. social | Psicólogo | Direção | Administração |
|---|---|---|---|---|---|---|
| Listar e abrir contratos, com o painel de horas | Todos | — | Programa | — | Todos | Todos |
| Cadastrar e editar contrato e registrar horas | Todos | — | — | — | — | Todos |
| Receber o aviso de término (60 dias) | Todos | — | — | — | — | Todos |

Rotas: `GET`/`POST /gestao/aprendizagem/contratos`, `GET`/`PATCH …/contratos/{id}`,
`POST …/contratos/{id}/jornadas`, `GET /gestao/aprendizagem/avisos` e
`GET /gestao/aprendizagem/empresas`. O cadastro e a edição do contrato e o registro de
horas ficam na auditoria (`contrato_aprendizagem_cadastrado`,
`contrato_aprendizagem_editado`, `jornada_aprendizagem_registrada`), sem nome de pessoa na
descrição.

### Importação de cadastros (US-14)

Carga em lote dos cadastros ativos (CSV), com prévia, pendências e conferência com a origem.

| Ação | Coordenação | Educador | Assist. social | Psicólogo | Direção | Administração |
|---|---|---|---|---|---|---|
| Conferir um arquivo (prévia), importar e consultar as cargas | Todos | — | — | — | — | Todos |

Rotas: `POST /gestao/importacoes/previa`, `GET`/`POST /gestao/importacoes` e
`GET /gestao/importacoes/{id}`. A importação fica na auditoria (`importacao_realizada`), com
o nome do arquivo e os totais, sem nomes de pessoas.

### Programas e plano de ação (US-02)

| Ação | Coordenação | Educador | Assist. social | Psicólogo | Direção | Administração |
|---|---|---|---|---|---|---|
| Listar e consultar programas, plano e painel | Todos | Programa | Programa | Programa | Todos | Todos |
| Cadastrar um programa novo | Sim | — | — | — | — | Sim |
| Editar o programa, cadastrar objetivos, ações, metas e o realizado | Todos | — | — | — | — | Todos |

Rotas: `/gestao/programas`, `/gestao/programas/{id}` e as sub-rotas do plano de ação
(T-87). Vagas ofertadas e convênios saíram do programa; a capacidade fica nas turmas. A lista de programas mostra só os que a pessoa pode
consultar. Cadastrar um programa novo fica com a coordenação e a administração,
porque ainda não há programa para estar vinculado.

### Atendimentos técnicos (US-07)

Atendimentos sociais e psicológicos, com versões: cada edição é uma versão nova e a
anterior fica no histórico com autor e horário. **Todo atendimento psicológico é restrito**
ao profissional que o registrou; o social fica com a equipe técnica, a não ser que quem
registra o marque como restrito.

| Ação | Coordenação | Educador | Assist. social | Psicólogo | Direção | Administração |
|---|---|---|---|---|---|---|
| Listar (que o registro existe, sem relato) | Todos | — | Programa | Programa | — | Todos |
| Abrir um registro da equipe técnica | — | — | Programa | Programa | — | Todos |
| Abrir um registro restrito | — | — | Só o próprio | Só o próprio | — | Todos |
| Registrar atendimento | — | — | Programa (social) | Programa (psicológico) | — | — |
| Editar (nova versão) | — | — | Programa, se lê | Programa, se lê | — | — |

Rotas: `GET`/`POST /gestao/atendimentos`, `GET /gestao/atendimentos/{id}` e
`POST …/{id}/versoes`. Na lista, o registro que a pessoa não pode
abrir vem com `conteudo_restrito: true`. A abertura, o registro e cada edição ficam na
auditoria (`consulta_atendimento`, `atendimento_registrado`, `atendimento_editado`), com a
descrição "Atendimento · Programa", sem relato nem nome. Na trajetória da pessoa, quem não
lê o registro vê só "Registro técnico restrito", sem conteúdo nem link.

### Trilha de auditoria

A consulta à trilha (`GET /auditoria`, tela **Auditoria**) é do Financeiro: Coordenação,
Direção e Administração veem tudo; a Psicologia vê só os próprios registros; detalhes em
[permissoes-financeiro.md](permissoes-financeiro.md).

## Regras gerais

- **Quem chama:** o usuário vem do token de sessão do login único (T-35). Durante a
  transição, a API também aceita o token de serviço junto com o cabeçalho
  `X-Usuario-Id`. Os papéis são sempre lidos do banco, nunca de um cabeçalho.
- **Conta desativada** não acessa nada, mesmo que ainda tenha vínculo aberto.
- **Acesso negado:** a API responde 403, e a tentativa é gravada em `log_auditoria`
  (`modulo = gestao`, `acao = acesso_negado`). O registro guarda quem tentou, o alvo
  (programa, pessoa ou lista de usuários), a operação, o método e a rota. Ele
  permanece mesmo com o 403, e a tabela não aceita alteração nem exclusão.
- **Não são negação de acesso**, e por isso não geram registro: 401 (sem autenticação),
  400 (sem identificação do usuário) e 404 (programa ou pessoa inexistente; o 404 vem
  antes da checagem de papel).

## Fonte no código

Conjuntos de papéis usados pelo `acesso.py`. O teste lê este bloco e compara com o
código.

```python
PAPEIS_COM_TODAS_AS_PESSOAS = {"administracao", "coordenacao"}
PAPEIS_DA_EQUIPE_TECNICA = {"assistente_social", "psicologo"}
PAPEIS_QUE_ACOMPANHAM_ALERTAS = {"assistente_social"}
PAPEIS_QUE_ACOMPANHAM_A_REDE = {"assistente_social"}
PAPEIS_QUE_ACOMPANHAM_A_REDE_DE_TODOS = {"administracao"}
PAPEIS_QUE_CADASTRAM_PESSOAS = {"assistente_social"}
PAPEIS_QUE_CONSULTAM_A_REDE_DE_TODOS = {"administracao", "coordenacao"}
PAPEIS_QUE_CADASTRAM_PROGRAMAS = {"administracao", "coordenacao"}
PAPEIS_QUE_CONSULTAM_A_APRENDIZAGEM = {"assistente_social"}
PAPEIS_QUE_CONSULTAM_TODOS = {"administracao", "coordenacao", "direcao"}
PAPEIS_QUE_EMITEM_RELATORIOS = {"administracao", "coordenacao"}
PAPEIS_QUE_EMITEM_SO_RELATORIOS_EXTERNOS = {"direcao"}
PAPEIS_QUE_GERENCIAM_TODOS = {"administracao", "coordenacao"}
PAPEIS_QUE_LEEM_TODOS_OS_ATENDIMENTOS = {"administracao"}
PAPEIS_QUE_LISTAM_OS_ATENDIMENTOS_DE_TODOS = {"administracao", "coordenacao"}
PAPEIS_QUE_REGISTRAM_ATIVIDADES = {"educador"}
PAPEIS_QUE_VEEM_FINANCEIRO_DE_TODOS = {"administracao", "coordenacao", "direcao"}
```

Os conjuntos `PAPEIS_DA_EQUIPE_TECNICA`, `PAPEIS_QUE_ACOMPANHAM_ALERTAS`,
`PAPEIS_QUE_ACOMPANHAM_A_REDE`, `PAPEIS_QUE_CADASTRAM_PESSOAS`,
`PAPEIS_QUE_CONSULTAM_A_APRENDIZAGEM` e
`PAPEIS_QUE_REGISTRAM_ATIVIDADES` valem só para vínculos;
na rede, os papéis da conta entram por `PAPEIS_QUE_ACOMPANHAM_A_REDE_DE_TODOS` e
`PAPEIS_QUE_CONSULTAM_A_REDE_DE_TODOS`; a coordenação e a
administração chegam a essas ações pelos papéis da conta (`PAPEIS_QUE_GERENCIAM_TODOS` e
`PAPEIS_COM_TODAS_AS_PESSOAS`).

Qualquer vínculo ativo no programa, de qualquer papel, permite consultar o programa e
os cadastros de pessoas dele.
