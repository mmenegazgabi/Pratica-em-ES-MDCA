"""T-84 · US-14: batch imports of people records and the result of each source line.

Like test_migrations.py, these tests downgrade the target database to an empty
schema, so they only run when TEST_DATABASE_URL points at a disposable database.
The helpers are repeated here so this file does not depend on the others.
"""

import os
from pathlib import Path

import pytest
import sqlalchemy as sa
from alembic import command
from alembic.config import Config
from sqlalchemy.engine import make_url
from sqlalchemy.exc import IntegrityError

SHARED_DIR = Path(__file__).resolve().parents[1]
TEST_DATABASE_URL = os.environ.get("TEST_DATABASE_URL")

FOREIGN_KEY_VIOLATION = "23503"
CHECK_VIOLATION = "23514"
UNIQUE_VIOLATION = "23505"

# Revision right before this migration (T-69); a relative "-1" would break once newer
# migrations are added.
REV_ANTERIOR = "d7f1a3c5e9b2"
TABELAS = {"importacoes", "importacoes_linhas"}

pytestmark = pytest.mark.skipif(
    not TEST_DATABASE_URL,
    reason="TEST_DATABASE_URL not set; migration tests need a disposable Postgres",
)


def _sqlalchemy_url(url: str) -> str:
    parsed = make_url(url)
    if parsed.drivername in ("postgresql", "postgres"):
        parsed = parsed.set(drivername="postgresql+psycopg")
    return parsed.render_as_string(hide_password=False)


def _alembic_config() -> Config:
    config = Config(str(SHARED_DIR / "alembic.ini"))
    config.set_main_option("script_location", str(SHARED_DIR / "migrations"))
    config.set_main_option("sqlalchemy.url", TEST_DATABASE_URL.replace("%", "%%"))
    return config


def _garantir_banco_descartavel(url: str) -> None:
    nome = make_url(url).database or ""
    if "test" not in nome:
        pytest.fail(f"TEST_DATABASE_URL must point at a test database, got {nome!r}")
    if url == os.environ.get("DATABASE_URL"):
        pytest.fail("TEST_DATABASE_URL must differ from DATABASE_URL")


@pytest.fixture
def migrated_db():
    _garantir_banco_descartavel(TEST_DATABASE_URL)

    config = _alembic_config()
    command.downgrade(config, "base")
    command.upgrade(config, "head")

    engine = sa.create_engine(_sqlalchemy_url(TEST_DATABASE_URL))
    try:
        yield engine, config
    finally:
        engine.dispose()
        command.downgrade(config, "base")


def _executar(conn, sql, **params):
    return conn.execute(sa.text(sql), params)


def _base(conn) -> None:
    """Coordenação e uma carga com uma linha."""
    _executar(conn, "INSERT INTO usuarios (id, nome) VALUES ('ana', 'Ana Martins')")
    _executar(
        conn,
        "INSERT INTO importacoes (id, nome_arquivo, usuario_id, total_linhas, importados) VALUES ('i-1', 'a.csv', 'ana', 1, 1)",
    )
    _executar(
        conn,
        "INSERT INTO importacoes_linhas (id, importacao_id, linha, nome, resultado) VALUES ('l-1', 'i-1', 2, 'Helena', 'importado')",
    )


def _erro(engine, sql, **params) -> str:
    with engine.connect() as conn:
        with pytest.raises(IntegrityError) as erro:
            _executar(conn, sql, **params)
        conn.rollback()
    return erro.value.orig.sqlstate


@pytest.fixture
def com_base(migrated_db):
    engine, _ = migrated_db
    with engine.begin() as conn:
        _base(conn)
    return engine


def test_migration_cria_as_tabelas_com_colunas_esperadas(migrated_db):
    engine, _ = migrated_db
    inspetor = sa.inspect(engine)

    assert TABELAS <= set(inspetor.get_table_names())
    assert {c["name"] for c in inspetor.get_columns("importacoes")} >= {
        "nome_arquivo", "usuario_id", "total_linhas", "importados", "com_pendencia", "nao_importados",
        "ja_cadastrados", "amostra_conferida", "amostra_divergente",
    }
    assert {c["name"] for c in inspetor.get_columns("importacoes_linhas")} >= {
        "importacao_id", "linha", "nome", "nascimento", "programa", "resultado", "motivo", "pessoa_id", "conferencia",
    }


@pytest.mark.parametrize(
    "total, importados, pendencia, nao, ja",
    [(3, 1, 1, 0, 0), (1, 1, 1, 0, 0), (2, 0, 0, 0, 1)],
)
def test_totais_precisam_fechar_com_a_origem(com_base, total, importados, pendencia, nao, ja):
    sql = (
        "INSERT INTO importacoes (id, nome_arquivo, usuario_id, total_linhas, importados, com_pendencia, nao_importados, ja_cadastrados) "
        "VALUES ('i-9', 'b.csv', 'ana', :t, :i, :p, :n, :j)"
    )
    assert _erro(com_base, sql, t=total, i=importados, p=pendencia, n=nao, j=ja) == CHECK_VIOLATION


@pytest.mark.parametrize("campo, valor", [("resultado", "talvez"), ("conferencia", "quase")])
def test_check_da_linha(com_base, campo, valor):
    sql = f"INSERT INTO importacoes_linhas (id, importacao_id, linha, resultado, conferencia) VALUES ('l-9', 'i-1', 3, :resultado, :conferencia)"
    params = {"resultado": "importado", "conferencia": None, campo: valor}
    assert _erro(com_base, sql, **params) == CHECK_VIOLATION


def test_a_mesma_linha_nao_entra_duas_vezes_na_carga(com_base):
    sql = "INSERT INTO importacoes_linhas (id, importacao_id, linha, resultado) VALUES ('l-9', 'i-1', 2, 'importado')"
    assert _erro(com_base, sql) == UNIQUE_VIOLATION


def test_downgrade_remove_so_as_tabelas_novas_e_upgrade_recria(migrated_db):
    engine, config = migrated_db

    command.downgrade(config, REV_ANTERIOR)
    tabelas = set(sa.inspect(engine).get_table_names())
    assert not TABELAS & tabelas
    assert {"pessoas", "contratos_aprendizagem"} <= tabelas

    command.upgrade(config, "head")
    assert TABELAS <= set(sa.inspect(engine).get_table_names())
