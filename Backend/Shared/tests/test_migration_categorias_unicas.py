"""Lista única de categorias (a1d3c5e7f9b2): tabela categorias_despesa.

O teste de ordem não precisa de banco. Os demais descem o banco de teste até o esquema
vazio, então só rodam com TEST_DATABASE_URL apontando para um banco descartável.
"""

import os
from pathlib import Path

import pytest
import sqlalchemy as sa
from alembic import command
from alembic.config import Config
from alembic.script import ScriptDirectory
from sqlalchemy.engine import make_url

SHARED_DIR = Path(__file__).resolve().parents[1]
TEST_DATABASE_URL = os.environ.get("TEST_DATABASE_URL")

REVISAO = "a1d3c5e7f9b2"
ANTERIOR = "c6e8a0b2d4f7"
PADRAO = {"Alimentação", "Material", "Transporte", "Serviços", "Outros"}

precisa_de_banco = pytest.mark.skipif(
    not TEST_DATABASE_URL,
    reason="TEST_DATABASE_URL not set; migration tests need a disposable Postgres",
)


def _alembic_config() -> Config:
    config = Config(str(SHARED_DIR / "alembic.ini"))
    config.set_main_option("script_location", str(SHARED_DIR / "migrations"))
    if TEST_DATABASE_URL:
        config.set_main_option("sqlalchemy.url", TEST_DATABASE_URL.replace("%", "%%"))
    return config


def test_categorias_vem_depois_da_rede_de_protecao():
    revisao = ScriptDirectory.from_config(_alembic_config()).get_revision(REVISAO)

    assert revisao.down_revision == ANTERIOR


def _url_sqlalchemy(url: str) -> str:
    parsed = make_url(url)
    if parsed.drivername in ("postgresql", "postgres"):
        parsed = parsed.set(drivername="postgresql+psycopg")
    return parsed.render_as_string(hide_password=False)


def _garantir_banco_descartavel(url: str) -> None:
    nome = make_url(url).database or ""
    if "test" not in nome:
        pytest.fail(f"TEST_DATABASE_URL must point at a test database, got {nome!r}")
    if url == os.environ.get("DATABASE_URL"):
        pytest.fail("TEST_DATABASE_URL must differ from DATABASE_URL")


@pytest.fixture
def banco_antes():
    """Banco na revisão anterior, com um lançamento de categoria fora do padrão."""
    _garantir_banco_descartavel(TEST_DATABASE_URL)
    config = _alembic_config()
    command.downgrade(config, "base")
    command.upgrade(config, ANTERIOR)
    engine = sa.create_engine(_url_sqlalchemy(TEST_DATABASE_URL))
    with engine.begin() as conn:
        conn.execute(sa.text("INSERT INTO projetos (id, nome) VALUES ('p-1', 'Semear')"))
        conn.execute(
            sa.text(
                "INSERT INTO orcamentos (id, projeto_id, valor_total, periodo_inicio, periodo_fim, categorias) "
                "VALUES ('o-1', 'p-1', 1000, '2026-01-01', '2026-12-31', '{materiais,Material}')"
            )
        )
        conn.execute(
            sa.text(
                "INSERT INTO lancamentos (id, projeto_id, orcamento_id, categoria, valor, data, descricao, status) "
                "VALUES ('l-1', 'p-1', 'o-1', 'Oficinas e Eventos', 50, '2026-05-01', 'Tinta', 'aprovado')"
            )
        )
    try:
        yield engine, config
    finally:
        engine.dispose()
        command.downgrade(config, "base")


@pytest.fixture
def migrado(banco_antes):
    engine, config = banco_antes
    command.upgrade(config, REVISAO)
    return engine


def _nomes(engine) -> set:
    with engine.connect() as conn:
        return {l.nome for l in conn.execute(sa.text("SELECT nome FROM categorias_despesa"))}


@precisa_de_banco
def test_upgrade_cria_a_tabela_com_o_padrao_e_o_que_ja_estava_em_uso(migrado):
    colunas = {c["name"]: c for c in sa.inspect(migrado).get_columns("categorias_despesa")}

    assert set(colunas) == {"nome", "criada_em"}
    assert not colunas["criada_em"]["nullable"]
    # Padrão, mais a categoria do lançamento antigo e as dos orçamentos antigos.
    assert _nomes(migrado) == PADRAO | {"Oficinas e Eventos", "materiais"}


@precisa_de_banco
def test_nome_nao_se_repete(migrado):
    with migrado.connect() as conn:
        with pytest.raises(sa.exc.IntegrityError):
            conn.execute(sa.text("INSERT INTO categorias_despesa (nome) VALUES ('Material')"))
        conn.rollback()


@precisa_de_banco
def test_downgrade_remove_so_a_tabela(migrado, banco_antes):
    _, config = banco_antes
    command.downgrade(config, ANTERIOR)
    inspetor = sa.inspect(migrado)

    assert "categorias_despesa" not in inspetor.get_table_names()
    with migrado.connect() as conn:
        assert conn.execute(sa.text("SELECT count(*) FROM lancamentos")).scalar_one() == 1


@precisa_de_banco
def test_upgrade_downgrade_upgrade(migrado, banco_antes):
    _, config = banco_antes
    command.downgrade(config, ANTERIOR)
    command.upgrade(config, REVISAO)

    assert _nomes(migrado) >= PADRAO
