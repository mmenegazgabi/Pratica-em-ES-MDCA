# Gestão de tarefas — Trello

As tarefas do projeto ficam no quadro do grupo no **Trello**. O board "Backlog — Módulo
Financeiro MDCA" do GitHub Projects foi usado no começo do projeto e não é mais
atualizado.

## O card

Cada card traz:

- **Módulo:** Financeiro, Gestão, Plataforma (o que é dos dois), Acesso, Infra ou Scripts;
  e, quando houver, a user story do Financeiro (tabela abaixo).
- **Descrição:** o problema, com o arquivo ou a tela onde ele aparece.
- **Critérios de aceitação** em checklist. O card só fecha com todos marcados.

| User story | Assunto |
|---|---|
| `US-01` | Cadastro de orçamento do projeto |
| `US-02` | Acompanhamento de saldo com alertas (80% / 100%) |
| `US-03` | Registro de lançamento com comprovante |
| `US-04` | Aprovação/rejeição de lançamentos |
| `US-05` | Conciliação com o extrato |
| `US-06` | Relatório de prestação de contas (PDF/XLSX) |
| `US-07` | Dashboard executivo |
| `US-08` | Controle de acesso e auditoria |

## Do card ao merge

- Branch a partir da `main`. Quando o card tem identificador de tarefa, ele vai no nome
  (ex.: `feature/T-75-relatorio-tecnico`).
- PR para a `main` com o que muda, os testes e como testar com as contas da carga de
  demonstração (`scripts/carga-demonstracao.py`).
- O CI roda os testes do backend e das telas; o PR só entra com tudo verde.
- Com o PR aberto, o link vai num comentário do card. Com o merge, o card é marcado como
  concluído.
- Migrations só chegam à produção pelo deploy da `main`, nunca a partir de uma branch
  (ver [deploy-backend.md](deploy-backend.md)).
