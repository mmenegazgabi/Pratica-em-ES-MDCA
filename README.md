# Pratica-em-ES-MDCA

Monorepo compartilhado entre o **Módulo Financeiro** e o **Módulo de Gestão**.
Cada módulo vive em sua própria subpasta de domínio dentro de `Backend/` e
`Frontend/`, e código comum aos dois fica em `Shared/`.

## Estrutura

```
Backend/
  Financeiro/   # backend do Módulo Financeiro — dono: time Financeiro
  Gestao/       # backend do Módulo de Gestão   — dono: time de Gestão
  Acesso/       # login único, sessões e administração de pessoas (docs/login.md)
  Shared/       # código de backend comum aos dois módulos
Frontend/
  Financeiro/   # frontend do Módulo Financeiro — dono: time Financeiro
  Gestao/       # frontend do Módulo de Gestão   — dono: time de Gestão
  Admin/        # administração de pessoas e papéis (docs/login.md)
  Shared/       # código de frontend comum aos dois módulos
```

Regra geral: só mexa fora do seu domínio (`Shared/` ou a pasta do outro
time) combinando antes com o time dono.

## Como rodar localmente

**Vídeo:** [instalação e execução no Windows, do zero](https://www.youtube.com/watch?v=5lyaOc3AlQQ)
(Grupos 2 e 4, 01/12/2026).

Precisa de **Python 3.12**, de um **PostgreSQL** com um banco vazio (ex.: `mdca_local`)
e, para os testes das telas, de Node 22.

### Backend

A API é uma só (`Backend/main.py`: Financeiro, Gestão e login) e roda **a partir de
`Backend/`**. Rodar de dentro de `Backend/Financeiro` ou `Backend/Gestao` quebra as rotas
com login.

```bash
cd Backend
python3 -m venv .venv
source .venv/bin/activate        # Windows (PowerShell): .venv\Scripts\Activate.ps1
pip install -r requirements.txt
export DATABASE_URL=postgresql://postgres:<senha>@localhost:5432/mdca_local
                                 # Windows: $env:DATABASE_URL="postgresql://..."
alembic -c Shared/alembic.ini upgrade head
python ../scripts/carga-demonstracao.py   # contas e dados de demonstração (pede a senha e SIM)
python -m uvicorn main:app --port 8081
```

A carga cria as contas `luana.ferraz`, `jane.almeida`, `lucas.prado` e `marcos.vieira`
(`@demo.mdca`), com a senha digitada; `--remover` apaga tudo depois. Para começar sem
dados de demonstração, crie só a primeira administradora com
`python -m Acesso.criar_admin` (ver [docs/login.md](docs/login.md)). Sem as variáveis
`R2_*`, o envio de foto de comprovante responde 503
([docs/lancamento-celular.md](docs/lancamento-celular.md)).

### Frontend

As telas são arquivos estáticos; sirva a pasta `Frontend/` inteira:

```bash
cd Frontend
python3 -m http.server 8080
```

Abra `http://localhost:8080`, em **Servidor (avançado)** informe `http://localhost:8081` e
entre com uma das contas.

### Testes

```bash
# Financeiro
cd Backend/Financeiro && pip install -r requirements.txt && pytest

# Gestão
cd Backend/Gestao && pip install -r requirements.txt && pytest

# Telas (Node 22, jsdom): uma vez `npm ci`, depois `npm test`
cd Frontend/Financeiro && npm ci && npm test
cd Frontend/Gestao && npm ci && npm test
```

## CI

A API integrada e o deploy no Cloud Run estão descritos em
[docs/deploy-backend.md](docs/deploy-backend.md). O frontend publicado continua
usando a pasta `Frontend/`; configurações privadas do backend ficam em
`Backend/.env`, fora do Git.

O workflow em [.github/workflows/ci.yml](.github/workflows/ci.yml) roda os
testes de `Backend/Financeiro` e `Backend/Gestao` em jobs independentes, para
que uma alteração em um módulo não quebre o build do outro.
Também verifica a API integrada. Os jobs `Frontend · Financeiro` e
`Frontend · Gestão` rodam os testes das telas (`npm ci` e `npm test`, com Node 22
e jsdom), então um PR que quebra uma tela fica vermelho como um que quebra a API.
Em pushes na `main`, publica o backend no
Cloud Run somente após todos os testes passarem (backend e telas), usando credenciais temporárias
via Workload Identity Federation e verificando `/health` após o deploy.
PRs não publicam o backend. Veja os detalhes em
[docs/deploy-backend.md](docs/deploy-backend.md).

## Documentação

- [docs/relatorio-prestacao-contas.md](docs/relatorio-prestacao-contas.md) —
  estrutura do relatório de prestação de contas (US-06): campos, origem no
  banco e exemplo.
- [docs/permissoes-financeiro.md](docs/permissoes-financeiro.md) — matriz de
  permissões do Financeiro: papel vindo do login, o que cada papel pode fazer e a
  auditoria (T-33 a T-37).
- [docs/persistencia-financeiro.md](docs/persistencia-financeiro.md) — onde o
  Financeiro grava os dados (PostgreSQL compartilhado com a Gestão), a migration a
  aplicar na produção e como rodar com e sem banco.
- [docs/permissoes-gestao.md](docs/permissoes-gestao.md) — matriz de
  permissões do Módulo de Gestão: o que cada papel pode fazer, por
  funcionalidade (US-01).
