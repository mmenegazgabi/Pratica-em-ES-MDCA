"""Carga de demonstração: contas, papéis, vínculos, programas, orçamentos e lançamentos.

Para a apresentação integrada (E3): depois que o Financeiro passou a gravar no banco, o
que estava em memória no Cloud Run sumiu. Este script deixa o banco com dados para
mostrar os dois módulos funcionando juntos, e com as contas para entrar pelo login.

O que ele cria (tudo com id começando em ``demo-``, para não se misturar aos dados reais):

- contas (senha pedida no terminal, a mesma para todas):
  Luana Ferraz (Coordenação), Jane Almeida (Direção), Lucas Prado (voluntário
  financeiro) e Marcos Vieira (educador, com vínculo só no Divertidamente: no
  Financeiro ele só vê esse programa);
- programas Divertidamente e Adolescer (se já existir um programa com esse nome ou
  identificador, ele é usado; não cria outro);
- um orçamento de 2026 em cada programa que ainda não tem orçamento;
- no Divertidamente, lançamentos do Marcos em todos os estados: aprovados (um deles
  conciliado), pendentes e um rejeitado com motivo, com as notificações;
- no Divertidamente, um plano de ação com metas e o realizado de cada uma, para a
  Visão integrada mostrar a execução física ao lado da financeira.

Os arquivos usados na demonstração ao vivo ficam em ``scripts/demonstracao/``: o cupom
que o educador fotografa e o extrato que o voluntário importa.

Pode rodar mais de uma vez: o que já existe fica como está. ``--remover`` apaga o que o
script criou (os ids ``demo-``) e os itens do extrato de demonstração importados durante a
apresentação (as linhas de ``scripts/demonstracao/extrato-demonstracao.csv`` e as que foram
conciliadas com despesas de demonstração). Os registros de auditoria ficam, porque a
trilha não aceita exclusão.

Uso (na raiz do repositório, com a DATABASE_URL no ambiente ou no Backend/.env):

    .venv/bin/python scripts/carga-demonstracao.py
    .venv/bin/python scripts/carga-demonstracao.py --remover

Os lançamentos de demonstração não têm foto de comprovante (o arquivo fica no R2).
"""

import argparse
import getpass
import os
import sys
from datetime import date
from pathlib import Path

BACKEND = Path(__file__).resolve().parents[1] / "Backend"
EXTRATO_DA_DEMONSTRACAO = Path(__file__).resolve().parent / "demonstracao" / "extrato-demonstracao.csv"
sys.path.insert(0, str(BACKEND))

SENHA_MINIMA = 8
DOMINIO = "demo.mdca"

CONTAS = [
    # id, nome, e-mail, papel da plataforma
    ("demo-luana", "Luana Ferraz", f"luana.ferraz@{DOMINIO}", "coordenacao"),
    ("demo-jane", "Jane Almeida", f"jane.almeida@{DOMINIO}", "direcao"),
    ("demo-lucas", "Lucas Prado", f"lucas.prado@{DOMINIO}", "voluntario_financeiro"),
    # O educador precisa do papel na plataforma para a tela do Financeiro reconhecê-lo
    # (o login devolve os papéis de usuarios_papeis); o vínculo diz em que programa atua.
    ("demo-marcos", "Marcos Vieira", f"marcos.vieira@{DOMINIO}", "educador"),
]

PROGRAMAS = [
    {
        "id": "demo-divertidamente",
        "nome": "Divertidamente",
        "identificador": "DIVERTIDAMENTE",
        "publico": "Crianças de 6 a 11 anos",
        "responsavel": "Luana Ferraz",
        "orcamento": (24000, {"Materiais": 8000, "Alimentação": 9000, "Transporte": 4000, "Oficinas e eventos": 3000}),
    },
    {
        "id": "demo-adolescer",
        "nome": "Adolescer",
        "identificador": "ADOLESCER",
        "publico": "Adolescentes de 12 a 17 anos",
        "responsavel": "Luana Ferraz",
        "orcamento": (18000, {"Materiais": 5000, "Alimentação": 7000, "Transporte": 6000}),
    },
]

# Lançamentos do Marcos no Divertidamente: (valor, categoria, descrição, dia, destino).
LANCAMENTOS = [
    (180.00, "Materiais", "Tintas e papel para a oficina de arte", date(2026, 3, 12), "conciliado"),
    (645.30, "Alimentação", "Lanches do mês de março", date(2026, 3, 28), "aprovado"),
    (96.00, "Transporte", "Passagens para o passeio ao museu", date(2026, 4, 9), "aprovado"),
    (64.00, "Alimentação", "Frutas para o encontro com as famílias", date(2026, 5, 6), "rejeitado"),
    (230.50, "Oficinas e eventos", "Material da festa junina", date(2026, 6, 20), "pendente"),
    (412.80, "Materiais", "Jogos pedagógicos", date(2026, 9, 2), "pendente"),
]


# Plano de ação do Divertidamente: (objetivo, ação, [(meta, planejado, unidade, [realizados])]).
PLANO = (
    "demo-objetivo-1",
    "Fortalecer o vínculo das famílias com o programa",
    "demo-acao-1",
    "Encontros mensais com as famílias e oficinas com as crianças",
    "Famílias presentes nos encontros e crianças nas oficinas",
    [
        ("demo-meta-1", "Famílias participando dos encontros", 40, "famílias", [(date(2026, 3, 28), 12), (date(2026, 6, 20), 10), (date(2026, 9, 26), 8)]),
        ("demo-meta-2", "Oficinas de arte realizadas", 24, "oficinas", [(date(2026, 4, 30), 6), (date(2026, 8, 31), 8)]),
    ],
)


def _banco():
    from dotenv import load_dotenv
    import sqlalchemy as sa
    from sqlalchemy.engine import make_url

    from Shared.banco import url_sqlalchemy

    load_dotenv(BACKEND / ".env", override=False)
    url = os.environ.get("DATABASE_URL", "").strip()
    if not url:
        raise SystemExit("DATABASE_URL não definida (no ambiente ou em Backend/.env).")
    destino = make_url(url)
    print(f"Banco: {destino.host} / {destino.database} (usuário {destino.username})")
    return sa.create_engine(url_sqlalchemy(url), connect_args={"connect_timeout": 15})


def _confirmar(pergunta: str, sim: bool) -> None:
    if sim:
        return
    if input(f"{pergunta} Digite SIM para continuar: ").strip() != "SIM":
        raise SystemExit("Nada foi feito.")


def _pedir_senha() -> str:
    senha = os.environ.get("MDCA_SENHA_DEMO")
    if senha:
        return senha
    senha = getpass.getpass("Senha das contas de demonstração (mín. 8 caracteres): ")
    if len(senha) < SENHA_MINIMA:
        raise SystemExit(f"A senha precisa ter pelo menos {SENHA_MINIMA} caracteres.")
    if getpass.getpass("Repita a senha: ") != senha:
        raise SystemExit("As senhas não conferem. Nada foi feito.")
    return senha


def _contas(conexao, senha: str, redefinir: bool) -> None:
    import sqlalchemy as sa

    from Acesso.senhas import gerar_hash

    hash_senha = gerar_hash(senha)
    for usuario_id, nome, email, papel in CONTAS:
        outro = conexao.execute(
            sa.text("SELECT id FROM usuarios WHERE lower(email) = lower(:e) AND id <> :id"),
            {"e": email, "id": usuario_id},
        ).scalar_one_or_none()
        if outro:
            print(f"  ! {email} já é de outra conta ({outro}); {usuario_id} não foi criada.")
            continue
        conexao.execute(
            sa.text(
                "INSERT INTO usuarios (id, nome, email, senha_hash) VALUES (:id, :nome, :email, :h) "
                "ON CONFLICT (id) DO NOTHING"
            ),
            {"id": usuario_id, "nome": nome, "email": email, "h": hash_senha},
        )
        if redefinir:
            conexao.execute(sa.text("UPDATE usuarios SET senha_hash = :h WHERE id = :id"), {"h": hash_senha, "id": usuario_id})
        if papel:
            conexao.execute(
                sa.text(
                    "INSERT INTO usuarios_papeis (usuario_id, papel_id) VALUES (:u, :p) ON CONFLICT DO NOTHING"
                ),
                {"u": usuario_id, "p": papel},
            )
        print(f"  conta {email} ({papel})")


def _programa(conexao, dados) -> str:
    """Id do programa: o que já existe com esse identificador ou nome, ou um novo."""
    import sqlalchemy as sa

    existente = conexao.execute(
        sa.text(
            "SELECT id FROM projetos WHERE lower(identificador) = lower(:i) OR lower(nome) = lower(:n) "
            "ORDER BY (lower(identificador) = lower(:i)) DESC NULLS LAST LIMIT 1"
        ),
        {"i": dados["identificador"], "n": dados["nome"]},
    ).scalar_one_or_none()
    if existente:
        print(f"  programa {dados['nome']}: já existia ({existente})")
        return existente
    conexao.execute(
        sa.text(
            """
            INSERT INTO projetos (id, nome, identificador, publico, responsavel, vigencia_inicio, vigencia_fim)
            VALUES (:id, :nome, :identificador, :publico, :responsavel, '2026-01-01', '2026-12-31')
            """
        ),
        {k: dados[k] for k in ("id", "nome", "identificador", "publico", "responsavel")},
    )
    print(f"  programa {dados['nome']}: criado ({dados['id']})")
    return dados["id"]


def _orcamento_e_lancamentos(conexao, programa_id: str, dados, com_lancamentos: bool) -> None:
    import sqlalchemy as sa

    from Financeiro.categorias import CategoriaInvalida
    from Financeiro.moeda import formatar_reais
    from Financeiro.orcamento import Lancamento, Orcamento, StatusLancamento
    from Financeiro.persistencia import RepositorioBanco

    if conexao.execute(sa.text("SELECT 1 FROM orcamentos WHERE projeto_id = :p LIMIT 1"), {"p": programa_id}).first():
        print(f"  orçamento de {dados['nome']}: já existia (nada mudou)")
        return
    total, categorias = dados["orcamento"]  # as categorias só alimentam a lista da instituição
    orcamento = Orcamento(
        id=f"demo-orcamento-{programa_id.removeprefix('demo-')}",
        projeto_id=programa_id,
        valor_total=total,
        data_inicio=date(2026, 1, 1),
        data_fim=date(2026, 12, 31),
    )
    repositorio = RepositorioBanco(conexao)
    # O orçamento não divide mais o dinheiro por categoria; as categorias dos lançamentos
    # de demonstração vêm da lista da instituição, então entram nela (as que já existem ficam).
    for categoria in dict.fromkeys([c for _, c, *_ in LANCAMENTOS] + list(categorias)):
        try:
            repositorio.incluir_categoria(categoria)
        except CategoriaInvalida:
            pass
    repositorio.inserir_orcamento(orcamento)
    if com_lancamentos:
        for numero, (valor, categoria, descricao, dia, destino) in enumerate(LANCAMENTOS, start=1):
            lancamento = orcamento.registrar_lancamento(
                Lancamento(
                    id=f"demo-lancamento-{numero}",
                    valor=valor,
                    status=StatusLancamento.PENDENTE,
                    descricao=descricao,
                    categoria=categoria,
                    data_despesa=dia,
                    autor_id="demo-marcos",
                )
            )
            if destino in ("aprovado", "conciliado"):
                orcamento.aprovar_lancamento(lancamento.id)
            if destino == "conciliado":
                orcamento.conciliar_lancamento(lancamento.id, "EXT-0312-01")
            if destino == "rejeitado":
                orcamento.rejeitar_lancamento(lancamento.id, "A nota fiscal está ilegível. Envie outra foto.")
            repositorio.salvar_lancamento(orcamento, lancamento)
            repositorio.notificar_resultado(lancamento)
    print(
        f"  orçamento de {dados['nome']}: {formatar_reais(total)}, saldo {formatar_reais(orcamento.saldo)}"
        + (f", {len(LANCAMENTOS)} lançamentos" if com_lancamentos else "")
    )


def _plano_de_acao(conexao, programa_id: str) -> None:
    """Objetivo, ação, metas e o realizado no Divertidamente (só se o plano ainda não existe)."""
    import sqlalchemy as sa

    objetivo_id, objetivo, acao_id, acao, resultado, metas = PLANO
    if conexao.execute(sa.text("SELECT 1 FROM objetivos WHERE id = :id"), {"id": objetivo_id}).first():
        print("  plano de ação do Divertidamente: já existia (nada mudou)")
        return
    conexao.execute(
        sa.text("INSERT INTO objetivos (id, programa_id, descricao) VALUES (:id, :p, :d)"),
        {"id": objetivo_id, "p": programa_id, "d": objetivo},
    )
    conexao.execute(
        sa.text(
            "INSERT INTO acoes (id, objetivo_id, descricao, periodo_inicio, periodo_fim, resultado_esperado, periodicidade) "
            "VALUES (:id, :o, :d, '2026-01-01', '2026-12-31', :r, 'mensal')"
        ),
        {"id": acao_id, "o": objetivo_id, "d": acao, "r": resultado},
    )
    for meta_id, descricao, planejado, unidade, realizados in metas:
        conexao.execute(
            sa.text("INSERT INTO metas (id, acao_id, descricao, valor_planejado, unidade) VALUES (:id, :a, :d, :v, :u)"),
            {"id": meta_id, "a": acao_id, "d": descricao, "v": planejado, "u": unidade},
        )
        for numero, (dia, valor) in enumerate(realizados, start=1):
            conexao.execute(
                sa.text("INSERT INTO registros_meta (id, meta_id, data, valor_realizado) VALUES (:id, :m, :d, :v)"),
                {"id": f"{meta_id}-registro-{numero}", "m": meta_id, "d": dia, "v": valor},
            )
    print(f"  plano de ação do Divertidamente: {len(metas)} metas com o realizado")


def _linhas_do_extrato_da_demonstracao():
    """(data, descrição, valor em centavos) de cada linha do CSV usado na apresentação."""
    from Financeiro.extrato import ler_csv

    itens = ler_csv(EXTRATO_DA_DEMONSTRACAO.read_bytes())
    return [(i.data, i.descricao, round(i.valor * 100)) for i in itens]


def carregar(sim: bool, redefinir: bool) -> None:
    import sqlalchemy as sa

    motor = _banco()
    _confirmar("Vou incluir os dados de demonstração neste banco.", sim)
    senha = _pedir_senha()
    with motor.begin() as conexao:  # tudo numa transação: ou entra tudo, ou nada
        print("Contas:")
        _contas(conexao, senha, redefinir)
        print("Programas e orçamentos:")
        for dados in PROGRAMAS:
            programa_id = _programa(conexao, dados)
            if dados["nome"] == "Divertidamente":
                conexao.execute(
                    sa.text(
                        """
                        INSERT INTO vinculos_equipe (id, usuario_id, programa_id, papel_id, data_entrada)
                        SELECT 'demo-v-marcos', 'demo-marcos', :p, 'educador', '2026-01-05'
                        WHERE EXISTS (SELECT 1 FROM usuarios WHERE id = 'demo-marcos')
                        ON CONFLICT DO NOTHING
                        """
                    ),
                    {"p": programa_id},
                )
            _orcamento_e_lancamentos(conexao, programa_id, dados, com_lancamentos=dados["nome"] == "Divertidamente")
            if dados["nome"] == "Divertidamente":
                _plano_de_acao(conexao, programa_id)
    print("Pronto. Entre com os e-mails acima e a senha que você definiu.")


def remover(sim: bool) -> None:
    import sqlalchemy as sa

    motor = _banco()
    _confirmar("Vou APAGAR os dados de demonstração (ids demo-) deste banco.", sim)
    with motor.begin() as conexao:
        apagados = {}
        # Extrato da apresentação: as linhas do CSV de demonstração e o que foi conciliado
        # com despesas de demonstração (antes de apagar as despesas, que soltam o vínculo).
        extrato = 0
        for dia, descricao, centavos in _linhas_do_extrato_da_demonstracao():
            extrato += conexao.execute(
                sa.text("DELETE FROM extrato_itens WHERE data = :d AND descricao = :t AND round(valor * 100) = :c"),
                {"d": dia, "t": descricao, "c": centavos},
            ).rowcount
        extrato += conexao.execute(
            sa.text(
                "DELETE FROM extrato_itens WHERE conciliado_com IN "
                "(SELECT id FROM lancamentos WHERE id LIKE 'demo-%' OR orcamento_id LIKE 'demo-%')"
            )
        ).rowcount
        apagados["extrato_itens"] = extrato
        for tabela, filtro in (
            ("registros_meta", "meta_id LIKE 'demo-%'"),
            ("metas", "id LIKE 'demo-%'"),
            ("acoes", "id LIKE 'demo-%'"),
            ("objetivos", "id LIKE 'demo-%'"),
            ("lancamentos", "id LIKE 'demo-%' OR orcamento_id LIKE 'demo-%'"),
            ("orcamentos", "id LIKE 'demo-%'"),
            ("vinculos_equipe", "id LIKE 'demo-%' OR usuario_id LIKE 'demo-%'"),
            # O que o uso das contas deixou: sessões do login, códigos de primeiro acesso,
            # notificações e rascunhos. As sessões e os códigos impedem apagar a conta.
            ("sessoes", "usuario_id LIKE 'demo-%'"),
            ("codigos_acesso", "usuario_id LIKE 'demo-%'"),
            ("notificacoes", "destinatario_id LIKE 'demo-%'"),
            ("rascunhos_lancamento", "autor_id LIKE 'demo-%'"),
            ("usuarios_papeis", "usuario_id LIKE 'demo-%'"),
            ("usuarios", "id LIKE 'demo-%'"),
        ):
            apagados[tabela] = conexao.execute(sa.text(f"DELETE FROM {tabela} WHERE {filtro}")).rowcount
        # Programas só se nada mais (da Gestão, por exemplo) estiver ligado a eles.
        for dados in PROGRAMAS:
            try:
                with conexao.begin_nested():
                    if conexao.execute(sa.text("DELETE FROM projetos WHERE id = :id"), {"id": dados["id"]}).rowcount:
                        apagados.setdefault("projetos", 0)
                        apagados["projetos"] += 1
            except sa.exc.IntegrityError:
                print(f"  programa {dados['nome']} mantido: já tem dados da Gestão ligados a ele.")
    print("Removido:", ", ".join(f"{t} {n}" for t, n in apagados.items()))


def main() -> None:
    parser = argparse.ArgumentParser(description="Dados de demonstração da plataforma MDCA.")
    parser.add_argument("--remover", action="store_true", help="apaga o que o script criou (ids demo-)")
    parser.add_argument("--redefinir-senhas", action="store_true", help="troca a senha das contas de demonstração")
    parser.add_argument("--sim", action="store_true", help="não pede confirmação (para testes)")
    args = parser.parse_args()
    if args.remover:
        remover(args.sim)
    else:
        carregar(args.sim, args.redefinir_senhas)


if __name__ == "__main__":
    main()
