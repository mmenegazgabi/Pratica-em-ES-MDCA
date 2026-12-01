"""Carga de demonstração (scripts/carga-demonstracao.py): plano de ação e limpeza do extrato.

Carrega e remove num banco descartável na última migration, como na apresentação: a
Visão integrada precisa de metas no Divertidamente, e o ``--remover`` precisa tirar os
itens do extrato importados durante a demonstração sem tocar no extrato real.
"""

import importlib.util
import os
from datetime import date
from pathlib import Path

import pytest
import sqlalchemy as sa
from alembic import command
from alembic.config import Config
from sqlalchemy.engine import make_url

SHARED_DIR = Path(__file__).resolve().parents[1]
SCRIPT = SHARED_DIR.parents[1] / "scripts" / "carga-demonstracao.py"
TEST_DATABASE_URL = os.environ.get("TEST_DATABASE_URL")

pytestmark = pytest.mark.skipif(not TEST_DATABASE_URL, reason="precisa de um Postgres descartável (TEST_DATABASE_URL)")


def _url_sqlalchemy(url: str) -> str:
    parsed = make_url(url)
    if parsed.drivername in ("postgresql", "postgres"):
        parsed = parsed.set(drivername="postgresql+psycopg")
    return parsed.render_as_string(hide_password=False)


@pytest.fixture
def carga(monkeypatch):
    nome = make_url(TEST_DATABASE_URL).database or ""
    if "test" not in nome:
        pytest.fail(f"TEST_DATABASE_URL precisa ser um banco de teste, veio {nome!r}")
    config = Config(str(SHARED_DIR / "alembic.ini"))
    config.set_main_option("script_location", str(SHARED_DIR / "migrations"))
    config.set_main_option("sqlalchemy.url", TEST_DATABASE_URL.replace("%", "%%"))
    command.downgrade(config, "base")
    command.upgrade(config, "head")
    monkeypatch.setenv("DATABASE_URL", TEST_DATABASE_URL)
    monkeypatch.setenv("MDCA_SENHA_DEMO", "senha-de-teste-123")
    especificacao = importlib.util.spec_from_file_location("carga_demonstracao", SCRIPT)
    modulo = importlib.util.module_from_spec(especificacao)
    especificacao.loader.exec_module(modulo)
    motor = sa.create_engine(_url_sqlalchemy(TEST_DATABASE_URL))
    yield modulo, motor
    motor.dispose()
    command.downgrade(config, "base")


def _contar(motor, sql, **params):
    with motor.connect() as c:
        return c.execute(sa.text(sql), params).scalar_one()


def test_carga_cria_o_plano_de_acao_do_divertidamente_e_nao_duplica(carga):
    modulo, motor = carga
    modulo.carregar(sim=True, redefinir=False)
    modulo.carregar(sim=True, redefinir=False)  # pode rodar de novo

    with motor.connect() as c:
        metas = c.execute(
            sa.text(
                """
                SELECT m.descricao, m.valor_planejado, coalesce(sum(r.valor_realizado), 0) AS realizado, o.programa_id
                FROM metas m
                JOIN acoes a ON a.id = m.acao_id
                JOIN objetivos o ON o.id = a.objetivo_id
                LEFT JOIN registros_meta r ON r.meta_id = m.id
                GROUP BY m.id, m.descricao, m.valor_planejado, o.programa_id ORDER BY m.id
                """
            )
        ).all()
    assert [(m.descricao, float(m.valor_planejado), float(m.realizado)) for m in metas] == [
        ("Famílias participando dos encontros", 40.0, 30.0),
        ("Oficinas de arte realizadas", 24.0, 14.0),
    ]
    assert {m.programa_id for m in metas} == {"demo-divertidamente"}


def test_remover_tira_o_extrato_da_demonstracao_e_mantem_o_real(carga):
    modulo, motor = carga
    modulo.carregar(sim=True, redefinir=False)
    with motor.begin() as c:
        inserir = sa.text("INSERT INTO extrato_itens (id, data, descricao, valor, conciliado_com) VALUES (:id, :d, :t, :v, :l)")
        # As quatro linhas do CSV da apresentação, como a importação grava.
        for numero, (dia, texto, valor) in enumerate(
            [
                (date(2026, 11, 12), "DEB MERCADO BOM PRECO", -92.50),
                (date(2026, 3, 29), "PIX PADARIA ESPERANCA", -645.30),
                (date(2026, 4, 10), "UBER *TRIP", -96.00),
                (date(2026, 11, 5), "TAR MANUTENCAO CONTA", -19.90),
            ],
            start=1,
        ):
            c.execute(inserir, {"id": f"x-{numero}", "d": dia, "t": texto, "v": valor, "l": None})
        # Outra linha conciliada com uma despesa da demonstração, e uma linha real.
        c.execute(inserir, {"id": "x-5", "d": date(2026, 3, 28), "t": "PIX LANCHES", "v": -645.30, "l": "demo-lancamento-2"})
        c.execute(inserir, {"id": "real-1", "d": date(2026, 11, 12), "t": "DEB MERCADO BOM PRECO", "v": -50.00, "l": None})

    modulo.remover(sim=True)

    assert _contar(motor, "SELECT count(*) FROM extrato_itens WHERE id LIKE 'x-%'") == 0
    assert _contar(motor, "SELECT count(*) FROM extrato_itens WHERE id = 'real-1'") == 1
    for tabela in ("objetivos", "acoes", "metas", "registros_meta", "lancamentos", "orcamentos", "usuarios"):
        assert _contar(motor, f"SELECT count(*) FROM {tabela} WHERE id LIKE 'demo-%'") == 0, tabela
    assert _contar(motor, "SELECT count(*) FROM projetos WHERE id LIKE 'demo-%'") == 0
