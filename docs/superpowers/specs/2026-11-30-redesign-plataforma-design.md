# Redesign da plataforma MDCA — Gestão + Financeiro como uma coisa só

Data: 2026-11-30 · Branch: `feature/redesign-plataforma`
Esboços aprovados (referência visual): `.superpowers/brainstorm/45090-1796079057/content/`
(não versionado; ver a lista no fim).

## 1. Intenção

Hoje a plataforma é percebida como dois sistemas costurados: cada módulo tem seu
Início, o menu junta abas renomeadas para não colidir ("Resumo financeiro",
"Prestação de contas"), o mesmo programa é "Programa" na Gestão e "Projeto" no
Financeiro, e os mesmos números aparecem em várias telas (orçado/realizado/saldo em
cinco lugares; progresso das metas em quatro; alertas três vezes na mesma tela).
Várias telas têm informação demais e nenhum elemento em destaque.

O redesign quer que quem usa sinta **uma plataforma só**, onde:

- **não há telas redundantes** — cada informação tem um lugar;
- **cada tela tem uma única ação principal**, e ela é o elemento de destaque;
- **cada tela mostra pouco**, e o que mostra é fácil de entender.

## 2. Objetivos, não-objetivos e antiobjetivos

**Objetivos**
- Menu e moldura (layout) únicos para Gestão, Financeiro e Administração.
- Um Início por papel, com a ação principal em destaque.
- Juntar telas redundantes (lista abaixo, §5).
- Aplicar as regras visuais da §4 em todas as telas redesenhadas.
- Cobrir as lacunas do documento de personas do Financeiro (E1, `T1-PráticaES.pdf`)
  listadas na §6.

**Não-objetivos**
- Não muda **o que cada papel pode ver ou fazer na Gestão**: vale o que as telas e a
  matriz (`docs/permissoes-gestao.md`) definem hoje. No Financeiro, vale o documento de
  personas (§6).
- Não fundir os módulos num único app/pasta: `Frontend/Gestao`, `Frontend/Financeiro` e
  `Frontend/Admin` continuam páginas separadas; a unidade vem da moldura compartilhada.
- Não redesenhar as telas que ainda são só demonstração (Aprendizagem, Importação e
  piloto, Atendimentos, Rede de proteção). **Elas continuam no menu como estão.**
- Não calcular automaticamente o realizado das metas: continua o registro manual da
  Coordenação.
- Não integrar com banco (a conciliação continua por CSV importado).

**Antiobjetivos** (seria um fracasso mesmo que funcionasse)
- Uma tela que mostra a um papel algo que ele não vê hoje (ou que o documento de
  personas não dá a ele).
- Uma tela com dois botões disputando o destaque, ou um número sem rótulo em palavras.
- Barra cheia que às vezes é boa (meta) e às vezes é ruim (orçamento).
- Uma tela que fica em branco quando não há pendência.
- Visual que destoa da plataforma (emoji, paleta nova, ícones de outro estilo).

## 3. Abordagem de construção

Consideradas:

- **A · Tudo de uma vez (escolhida).** Uma branch que troca a moldura, o menu e todas
  as telas juntas; as telas redundantes saem na mesma entrega. A plataforma muda de
  cara de uma vez, sem período em que telas velhas e novas convivem. Custo: PR grande,
  difícil de revisar e testar; trava os dois times até o fim.
- **B · Moldura primeiro, depois tela por tela.** PRs pequenos; convivência temporária
  de telas velhas e novas. Não escolhida.
- **C · Fundir Gestão, Financeiro e Admin num app só.** Rompe a divisão por time do
  README e reescreve roteamento, testes e deploy sem ganho para quem usa. Descartada.

A escolha foi da usuária (A). Sugestão ao planejar: mesmo numa branch só, organizar os
commits por tela para a revisão conseguir seguir.

## 4. Regras que valem para a plataforma toda

1. **Uma ação principal por tela**, como botão verde cheio. Telas de consulta não têm
   botão em destaque.
2. **Ações secundárias:** uma só vira **botão de contorno** ao lado da principal (ex.:
   Rejeitar ao lado de Aprovar). Duas ou mais vão para um menu **⋯**. Nunca ⋯ com uma
   opção só. Lixeira só para o que de fato apaga.
3. **Barra só para metas.** Verde, cresce com o realizado; cheia = bom. Ao lado, o
   texto "40% da meta".
4. **Dinheiro nunca em barra.** Sempre escrito: **"Restam R$ X de R$ Y"**.
5. **Amarelo = atenção**, só como aviso escrito (ex.: "86% do orçamento já foi
   usado", a partir de 80%). Nunca como cor de barra.
6. **Todo número tem rótulo em palavras.** No máximo um número em destaque por bloco.
7. **Sem filtro de período nas telas**: elas mostram a vigência atual. Período só se
   escolhe na hora de exportar/gerar relatório (exceções: Indicadores, mês com setas;
   Atividades, semana com setas; Auditoria, seletor de período).
8. **Sem abas** quando o conteúdo cabe numa página com duas colunas (programa, pessoa,
   turma); assistentes em vários passos viram uma página (chamada, cadastro de pessoa).
9. **Busca filtra enquanto se digita**, sem botão "Buscar".
10. **Pendência aparece só para o papel que a resolve**, como contador no item do menu
    (ex.: "Alertas 3"). Não há faixa de pendências no Início.
11. **Visual da plataforma:** só os tokens de `Frontend/Financeiro/base/tokens.css`
    (Inter, verde `#3f8a3a`, cinzas, raios 6/8px) e os ícones de
    `Frontend/Financeiro/base/icones.js`. Ícone novo só no mesmo traço (ex.: relógio).
12. **Coluna ou campo que só importa quando há problema vira aviso condicional** (ex.:
    "Sem autorização de imagem" só aparece quando falta).

## 5. O que sai, o que se junta

| Hoje | Depois |
|---|---|
| Visão geral (Gestão) + Início do Financeiro ("Resumo financeiro") | **Início** único por papel |
| Programas (Gestão) + Projetos e Projeto (Financeiro) + Painel (Direção) + Visão integrada + tabela de projetos do Início da Direção | **Programas** (lista e tela do programa). Para a Direção, a lista é o próprio Início |
| Lançamentos + Conciliação | **Despesas** |
| Relatório técnico + Prestação de contas | **Relatórios** |
| Indicadores e relatórios (abas) | **Indicadores** (só os indicadores) |
| Turmas no menu + aba Turmas do programa | Turmas **só dentro do programa** |
| Usuários e acessos (Gestão) + Pessoas e papéis (Admin) | **Contas** |
| Registros no dispositivo (`#/sincronizacao`) como link fixo | Aviso amarelo que só aparece quando há registro esperando envio (a tela da fila continua acessível por ele) |
| Alertas no sino + "Pontos de atenção" + "Precisam do seu olhar" | **Alertas** + contador no menu |

### Menu de cada papel

| Papel | Menu |
|---|---|
| Coordenação | Início · Programas · Pessoas · Atividades · Alertas · Despesas · Indicadores · Relatórios · Auditoria |
| Direção | Início · Atividades · Indicadores · Relatórios · Auditoria |
| Educador | Início · Programas · Pessoas · Atividades · Despesas (celular, `Financeiro/lancamento/`) |
| Assistente social | Início · Programas · Pessoas · Atividades · Alertas · Indicadores |
| Psicólogo | Início · Programas · Pessoas · Atividades · Indicadores · Auditoria (só os próprios registros) |
| Voluntário financeiro | Início · Despesas |
| Administração | o mesmo menu da Gestão que tem hoje (tudo da Gestão) + Contas. **Sem itens do Financeiro**: a API do Financeiro não aceita a Administração (`exigir_papel` em `Backend/Financeiro/autenticacao.py`) e o redesign não amplia acesso |

As telas de demonstração (Aprendizagem, Importação e piloto, Atendimentos, Rede de
proteção) continuam nos menus onde aparecem hoje.

## 6. Financeiro: o que cada papel vê (documento de personas)

Fonte: E1 · `T1-PráticaES.pdf` (US-01 a US-08). Diferenças em relação ao código de
hoje que **entram** no redesign:

- **Educador vê o saldo do orçamento do próprio programa** (só leitura), na tela do
  programa e no celular. O componente `Financeiro/componentes/indicador-saldo.js`
  existe e não é usado; a API já dá orçamentos "do vínculo" ao educador.
- **Voluntário financeiro não vê números consolidados** (US-08): não tem tela de
  programa nem números de orçamento no Início. Sua "ajuda nos relatórios" é a
  conciliação; não ganha tela de Relatórios.
- **Histórico de cada despesa** (quem lançou, quem aprovou, quem conciliou), aberto na
  própria despesa, a partir da trilha existente (`GET /auditoria`).
- **Aviso "+7 dias" sem conciliar** (US-05), na lista do voluntário.
- **Orçamento sem valores por categoria** (decisão da usuária): o orçamento é um valor
  total com vigência. A despesa **mantém categoria obrigatória**, escolhida de **uma
  lista única da instituição**; aprovada, sai do total. O aviso de 80%/100% (US-02)
  passa a valer só para o total. Muda as US-01 e US-03 do documento.

**Um orçamento por vez em cada programa** (decisão da usuária). O programa tem no
máximo um orçamento vigente. Só depois que a vigência acaba é possível criar um novo,
para o período seguinte. Todo "Restam R$ X de R$ Y" e o aviso de 80% usam o orçamento
vigente hoje. Sem orçamento vigente, a tela mostra "Sem orçamento vigente" e, para a
Coordenação, o botão "Criar orçamento". Os orçamentos encerrados continuam guardados,
porque a prestação de contas de períodos passados precisa deles. O Início da Direção
soma os orçamentos vigentes dos programas ativos.

Quem aprova despesas é a **Coordenação** (a Direção só consulta). A API continua
aceitando a Direção em aprovar/rejeitar (`routers/lancamentos.py`); o redesign só não
mostra essas ações a ela (ver §10). A prestação de contas
continua com as despesas **aprovadas**, conciliadas ou não (US-06, como hoje).

## 7. As telas

Cada tela abaixo foi aprovada com esboço. "Destaque" = a ação principal.

### 7.1 Início

- **Coordenação, Educador, Assistente social, Psicólogo:** saudação; **cartão com a
  ação principal do papel** (sempre presente, mesmo sem pendência); **"Seus
  programas"**: uma linha por programa com o nome e a barra de metas ("78% das
  metas"), cada linha leva ao programa.
  - Destaque por papel: Coordenação → "Revisar despesas" (despesas aguardando
    aprovação); Educador → "Fazer chamada" (próximo encontro); Assistente social →
    alertas abertos; Psicólogo → ver §10.
- **Direção:** saudação; destaque **"Exportar relatório"**; no topo, **"Restam no
  orçamento da MDCA R$ X de R$ Y"** (soma de todos os programas ativos); abaixo, tabela
  com os títulos de coluna **Programa · Metas · Restam do orçamento** (barra de metas +
  "R$ X de R$ Y"). Sem avisos. Clicar abre o programa. No fim, link **"Ver
  encerrados"**. A Direção não tem "Programas" no menu.
- **Voluntário financeiro:** destaque "Conciliar" (ou "Importar extrato" quando não há
  extrato); sem programas nem números de orçamento.
- **Administração:** destaque "Nova conta"; abaixo, as contas aguardando primeiro
  acesso.

### 7.2 Programas

- **Lista (Coordenação, Educador, Assistente social, Psicólogo):** uma linha por
  programa no mesmo formato de "Seus programas". Coordenação: destaque "Novo programa".
- **Tela de um programa** — sem abas, duas colunas:
  - **Esquerda, Metas:** cada meta com barra verde e "%".
  - **Direita, dinheiro:** "Restam R$ X de R$ Y"; aviso amarelo escrito a partir de
    80%; **"Últimas despesas aprovadas"** (descrição, categoria, data, valor).
  - **Embaixo:** links Turmas · Equipe e espaços · Sobre o programa.
  - Por papel:
    - **Coordenação:** link "Registrar realizado" em cada meta (como hoje); ⋯ com
      Editar programa · Editar orçamento · Encerrar. **Sem destaque.**
    - **Direção:** sem destaque; Encerrar/Reabrir como botão de contorno (uma ação só).
    - **Educador:** direita só com "Restam R$ X de R$ Y" (sem despesas).
    - **Assistente social e Psicólogo:** sem a coluna de dinheiro.
- **Turmas** (dentro do programa): linha por turma com dias/horário/educador e
  vagas escritas ("18 de 20 vagas", "Lotada · 2 na espera"). Coordenação: destaque
  "Nova turma".
- **Uma turma:** uma página. Destaque "Inscrever pessoa"; "Editar turma" como
  contorno. Esquerda, **Participantes** (título + "20 de 20 vagas", "Desligar" por
  pessoa, aviso de conflito de horário na linha). Direita, **Fila de espera** numa
  caixa cinza separada, com a posição de cada pessoa num círculo; "Chamar <nome>"
  aparece no primeiro quando há vaga; a caixa some se a fila está vazia. Link "Ver
  desligados (N)".

### 7.3 Despesas

- **Coordenação:** abre em **"Aguardando aprovação"** (seletor ▾ para Aprovadas,
  Rejeitadas, Todas). Linha: descrição, quem lançou, programa, categoria, valor. Ao
  abrir: comprovante, destaque **Aprovar**, **Rejeitar** em contorno (motivo
  obrigatório, como hoje). ⋯ com Importar extrato · Categorias (ver §10).
- **Voluntário financeiro:** abre em **"A conciliar"**. Linha com aviso "+7 dias"
  quando aprovada há mais de 7 dias sem conciliação. Ao escolher: o item do extrato
  com o mesmo valor (como hoje), destaque **Conciliar**, e o **Histórico** da despesa.
  "Importar extrato" fica no ⋯; sem extrato importado, a tela mostra só "Importe o
  extrato do banco para começar" com o botão em destaque.
- **Educador (celular, `Financeiro/lancamento/`):** título "Minhas despesas";
  "Restam R$ X de R$ Y" do programa; destaque **Fotografar comprovante**; **uma lista
  só**, cada despesa com a situação escrita (Precisa de ajuste · Em análise ·
  Aprovada), as que precisam de ajuste no topo. O motivo do ajuste aparece ao abrir a
  despesa (como hoje, com "Corrigir e reenviar"). Some a divisão "Precisa de ajuste /
  A completar / Enviadas" — rascunhos a completar entram na mesma lista com a
  situação "A completar".

### 7.4 Relatórios (Coordenação e Direção)

Uma tela: **"Qual relatório?"** (Prestação de contas · Relatório técnico, cada um com
uma linha explicando o que traz), Programa, Período, Formato; destaque **Gerar
relatório**. Prévia (e, no técnico, o passo de pendências e evidências) aparecem
**depois** do clique. Embaixo, "Gerados recentemente" com "Baixar". O relatório
técnico passa a usar a API existente (`Backend/Gestao/routers/relatorios.py`:
`/previa`, `/exportacao`, `/emissoes`); hoje a tela é de demonstração.

### 7.5 Atividades

- **Educador (celular):** agenda em lista por dia, semana com setas; **"Fazer
  chamada"** só no encontro de hoje e nos atrasados; registrados como "Registrada ›".
- **Fazer a chamada:** uma página (sai o assistente de 4 passos). Cabeçalho com turma,
  data, horário e local. **Quem veio?** com três botões por pessoa (Veio · Faltou ·
  Justif., com motivo quando justificada) e "Todos presentes"; **O que aconteceu?**;
  **Fotos** (opcional); destaque **Salvar chamada**. Continua gravando pela fila do
  aparelho, com as mesmas validações.
- **Demais papéis:** tabela Quando · Turma · Educador · Chamada, chip "Pendente" só
  no atrasado; sem destaque. A Coordenação continua podendo fazer a chamada pela linha.
- Fila do aparelho: aviso amarelo "N chamadas salvas no celular, esperando internet",
  só quando houver.

### 7.6 Pessoas

- **Lista:** busca direta; colunas Pessoa (com idade) · Programa · Responsável; aviso
  "Sem autorização de imagem" só quando falta. Destaque **Cadastrar pessoa** para
  Coordenação e Assistente social. A Direção continua sem acesso.
- **Cadastro:** uma página — Dados pessoais · Família · Documentos e autorização de
  imagem (pode completar depois); destaque **Salvar cadastro**. Duplicidade e
  responsável legal continuam, como aviso ao salvar (a confirmação explícita de "é
  outra pessoa" continua obrigatória).
- **Perfil:** sem abas. Esquerda, Trajetória. Direita, Família, Uso de imagem,
  Documentos (Baixar). Edições (editar cadastro, incluir responsável, nova
  autorização, revogar, registrar documento) no ⋯, só para quem pode hoje.

### 7.7 Alertas (Coordenação e Assistente social)

- **Lista:** só abertos (seletor ▾ para encerrados); linha = nome + "N faltas
  seguidas · turma".
- **Detalhe:** cabeçalho com o resumo numa linha; destaque **Registrar ação**;
  **Encerrar alerta** como contorno (justificativa obrigatória, como hoje). Esquerda,
  "O que já foi feito"; direita, as faltas (cada uma abre a chamada) e o responsável.

### 7.8 Indicadores

Mês com setas e o aviso de mês em andamento. Quatro totais em destaque (pessoas
acompanhadas, encontros realizados, frequência, horas de atividades), cada um com
ícone da plataforma em verde sobre fundo verde-claro. Abaixo, **um cartão por
programa** com os mesmos quatro números e os mesmos ícones em cinza. Sem gráfico, sem
metas, sem filtro de programa. Sem destaque.

### 7.9 Auditoria

Busca; chips de módulo (Tudo · Gestão · Financeiro · Acesso); seletor de período que
se aplica sozinho (Últimos 30 dias · Este mês · Escolher datas…). Cada linha é uma
frase "quem + ação" com o detalhe embaixo e a etiqueta do módulo. Só leitura, sem
destaque. Quem vê o quê não muda.

### 7.10 Contas (Administração)

Busca por nome ou e-mail; destaque **Nova conta**; colunas Pessoa (com e-mail) ·
Papéis; a situação só aparece quando não é "Ativo"; uma ação por linha: "Gerar código"
para quem aguarda primeiro acesso, "Editar" para os demais. `Frontend/Admin` passa a
usar a moldura e o menu únicos. Some a tela "Usuários e acessos" da Gestão.

## 8. Mudanças de backend

1. **Orçamento sem valores por categoria** (`Backend/Financeiro/orcamento.py`,
   `routers/orcamentos.py`, tabela `orcamento_categorias`): criar/editar orçamento
   deixa de pedir categorias e valores por categoria.
2. **Lista única de categorias da instituição**: fonte nova, usada pelo formulário do
   educador e pela validação de `POST /lancamentos` / `rascunhos/.../completar` (hoje a
   validação é "categoria pertence ao orçamento").
3. **Direção no Início:** a soma da MDCA e as metas por programa (de
   `GET /gestao/indicadores`, `percentual_medio_das_metas`) e o dinheiro por programa
   (`GET /dashboard/projetos`, que já responde à Direção).
4. **Histórico da despesa:** rota nova e restrita, `GET /lancamentos/{id}/historico`,
   que lê da trilha (`log_auditoria`) só os eventos daquela despesa (lançou, aprovou ou
   rejeitou, reenviou, conciliou), com nome de quem fez e quando. Acesso: quem já pode
   ver a despesa (`GET /lancamentos/{id}`): Coordenação, Direção, Voluntário financeiro
   e o educador nas próprias. `GET /auditoria` continua como está (o voluntário segue
   sem acesso à trilha completa). Base: a persona do voluntário pede "histórico/trilha
   de auditoria de cada lançamento (quem, quando, o quê)".
5. **"+7 dias":** sem mudança de backend; usa `aprovado_em`, que já existe no
   lançamento (`Backend/Financeiro/orcamento.py`).

6. **Um orçamento vigente por programa:** `POST /orcamentos` recusa um orçamento novo
   enquanto houver outro vigente no programa, ou com vigência que se sobreponha.
   `GET /dashboard/projetos` passa a usar só o orçamento vigente. Os dados de hoje com
   sobreposição precisam de um tratamento na migração (fica com quem constrói, avisando
   a Coordenação dos casos encontrados).

## 9. Fica com quem constrói

- Como compartilhar a moldura e o menu entre Gestão, Financeiro e Admin
  (`Frontend/Shared/menu-unificado.js` já existe e é o ponto de partida).
- Organização dos commits e PR(s) dentro da abordagem A.
- Migração dos dados de `orcamento_categorias` (se apagar, arquivar ou ignorar).
- Responsividade fina de cada tela (os esboços de celular cobrem Educador; as demais
  seguem o padrão atual do CSS de cada módulo).
- Textos de estados vazios, carregando e erro, no tom das telas atuais.
- Atualizar os testes existentes das telas que mudam ou saem, e
  `docs/permissoes-financeiro.md` com a regra das categorias.

## 10. Chamadas minhas (a usuária pode corrigir)

- **Quem mantém a lista única de categorias:** a Coordenação, pelo ⋯ de Despesas.
- **Início do Psicólogo:** a ação dele ("registrar atendimento") depende de
  Atendimentos, que ainda é demonstração. Até lá, o cartão em destaque leva a
  Atividades/Pessoas sem botão de ação.
- **Início do Voluntário e da Administração** (§7.1): proposta minha, não vista em
  esboço.
- **Direção, encerrar/reabrir:** botão de contorno (não ⋯), por ser a única ação dela
  no programa.
- **Orçamentos antigos:** ficam guardados, só leitura, para relatórios de períodos
  passados; não aparecem nas telas de programa.
- **Direção e aprovação:** só some da interface; a permissão na API não muda neste
  redesign.
- **Rascunhos "A completar" do educador** entram na lista única com a situação "A
  completar".

## Esboços aprovados

Em `.superpowers/brainstorm/45090-1796079057/content/`: `inicio-densidade-v2.html`
(versão A), `direcao-visao-unica.html`, `direcao-programa.html`,
`programa-coord-educador.html` (com a correção do §7.2: sem "Registrar resultado" em
destaque), `despesas-por-papel-v2.html` e `despesas-v3.html`, `relatorios.html`,
`atividades.html`, `pessoas.html`, `alertas-v2.html`, `turmas.html` e `turma-v2.html`,
`indicadores-v3.html`, `auditoria-contas-v2.html`.
