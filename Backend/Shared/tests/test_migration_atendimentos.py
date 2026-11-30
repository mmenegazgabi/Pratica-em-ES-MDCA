"""T-62 · US-07: technical records (atendimentos), their versions and secrecy level.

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
from sqlalchemy.exc import DBAPIError, IntegrityError

SHARED_DIR = Path(__file__).resolve().parents[1]
TEST_DATABASE_URL = os.environ.get("TEST_DATABASE_URL")

FOREIGN_KEY_VIOLATION = "23503"
UNIQUE_VIOLATION = "23505"
CHECK_VIOLATION = "23514"
RAISE_EXCEPTION = "P0001"

# Revision right before this migration; a relative "-1" would break once newer
# migrations are added.
REV_ANTERIOR = "f2b4d6e8a1c3"
TABELAS = {"atendimentos", "atendimentos_versoes"}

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
    """Programa, psicólogo, assistente social, família e uma pessoa, com um atendimento social."""
    _executar(conn, "INSERT INTO projetos (id, nome) VALUES ('p-1', 'Semear')")
    _executar(conn, "INSERT INTO usuarios (id, nome) VALUES ('rafael', 'Rafael Nunes'), ('patricia', 'Patrícia Souza')")
    _executar(conn, "INSERT INTO nucleos_familiares (id, nome) VALUES ('f-1', 'Oliveira')")
    _executar(
        conn,
        """
        INSERT INTO pessoas (id, nome, nome_normalizado, data_nascimento, nucleo_familiar_id, programa_id)
        VALUES ('pe-1', 'Lara Oliveira', 'lara oliveira', '2013-05-12', 'f-1', 'p-1')
        """,
    )
    _executar(
        conn,
        """
        INSERT INTO atendimentos (id, programa_id, pessoa_id, tipo, nivel_sigilo, profissional_id)
        VALUES ('at-1', 'p-1', 'pe-1', 'social', 'equipe_tecnica', 'patricia')
        """,
    )
    _executar(
        conn,
        """
        INSERT INTO atendimentos_versoes (id, atendimento_id, numero, data, relato, autor_id)
        VALUES ('v-1', 'at-1', 1, '2026-09-08', 'Conversa de acompanhamento.', 'patricia')
        """,
    )


def _erro(engine, sql, excecao=IntegrityError, **params) -> str:
    with engine.connect() as conn:
        with pytest.raises(excecao) as erro:
            _executar(conn, sql, **params)
        conn.rollback()
    return erro.value.orig.sqlstate


@pytest.fixture
def com_base(migrated_db):
    engine, _ = migrated_db
    with engine.begin() as conn:
        _base(conn)
    return engine


# --- Estrutura -----------------------------------------------------------------


def test_migration_cria_tabelas_com_colunas_esperadas(migrated_db):
    engine, _ = migrated_db
    inspetor = sa.inspect(engine)
    colunas = lambda tabela: {c["name"] for c in inspetor.get_columns(tabela)}  # noqa: E731

    assert TABELAS <= set(inspetor.get_table_names())
    assert colunas("atendimentos") == {
        "id", "programa_id", "pessoa_id", "nucleo_familiar_id", "tipo", "nivel_sigilo",
        "profissional_id", "criado_em",
    }
    assert colunas("atendimentos_versoes") == {
        "id", "atendimento_id", "numero", "data", "modalidade", "participantes", "relato",
        "providencias", "autor_id", "criado_em",
    }


# --- Referências -----------------------------------------------------------------


def test_atendimento_referencia_pessoa_profissional_programa_e_data(com_base):
    with com_base.connect() as conn:
        linha = _executar(
            conn,
            """
            SELECT a.pessoa_id, a.profissional_id, a.programa_id, v.data, v.modalidade
            FROM atendimentos a JOIN atendimentos_versoes v ON v.atendimento_id = a.id
            """,
        ).one()

    assert (linha.pessoa_id, linha.profissional_id, linha.programa_id, str(linha.data), linha.modalidade) == (
        "pe-1", "patricia", "p-1", "2026-09-08", "individual",
    )


def test_atendimento_familiar_referencia_so_a_familia(com_base):
    with com_base.begin() as conn:
        _executar(
            conn,
            "INSERT INTO atendimentos (id, programa_id, nucleo_familiar_id, tipo, nivel_sigilo, profissional_id) "
            "VALUES ('at-2', 'p-1', 'f-1', 'social', 'equipe_tecnica', 'patricia')",
        )
        familia = _executar(conn, "SELECT nucleo_familiar_id FROM atendimentos WHERE id = 'at-2'").scalar()

    assert familia == "f-1"


def test_atendimento_sem_pessoa_e_sem_familia_e_recusado(com_base):
    sql = (
        "INSERT INTO atendimentos (id, programa_id, tipo, profissional_id) "
        "VALUES ('at-9', 'p-1', 'social', 'patricia')"
    )
    assert _erro(com_base, sql) == CHECK_VIOLATION


@pytest.mark.parametrize(
    "campo, valor",
    [("programa_id", "p-x"), ("pessoa_id", "pe-x"), ("nucleo_familiar_id", "f-x"), ("profissional_id", "ninguem")],
)
def test_fk_impede_atendimento_com_referencia_inexistente(com_base, campo, valor):
    valores = {"programa_id": "p-1", "pessoa_id": "pe-1", "nucleo_familiar_id": None, "profissional_id": "rafael", campo: valor}
    sql = (
        "INSERT INTO atendimentos (id, programa_id, pessoa_id, nucleo_familiar_id, tipo, profissional_id) "
        "VALUES ('at-9', :programa_id, :pessoa_id, :nucleo_familiar_id, 'psicologico', :profissional_id)"
    )
    assert _erro(com_base, sql, **valores) == FOREIGN_KEY_VIOLATION


# --- Sigilo ------------------------------------------------------------------------


def test_sigilo_padrao_e_restrito(com_base):
    with com_base.begin() as conn:
        _executar(
            conn,
            "INSERT INTO atendimentos (id, programa_id, pessoa_id, tipo, profissional_id) "
            "VALUES ('at-2', 'p-1', 'pe-1', 'psicologico', 'rafael')",
        )
        nivel = _executar(conn, "SELECT nivel_sigilo FROM atendimentos WHERE id = 'at-2'").scalar()

    assert nivel == "restrito"


def test_registro_psicologico_nao_pode_ficar_aberto_a_equipe(com_base):
    sql = (
        "INSERT INTO atendimentos (id, programa_id, pessoa_id, tipo, nivel_sigilo, profissional_id) "
        "VALUES ('at-9', 'p-1', 'pe-1', 'psicologico', 'equipe_tecnica', 'rafael')"
    )
    assert _erro(com_base, sql) == CHECK_VIOLATION


@pytest.mark.parametrize(
    "tipo, nivel",
    [("juridico", "restrito"), ("social", "publico")],
    ids=["tipo-invalido", "sigilo-invalido"],
)
def test_check_de_tipo_e_sigilo(com_base, tipo, nivel):
    sql = (
        "INSERT INTO atendimentos (id, programa_id, pessoa_id, tipo, nivel_sigilo, profissional_id) "
        "VALUES ('at-9', 'p-1', 'pe-1', :tipo, :nivel, 'patricia')"
    )
    assert _erro(com_base, sql, tipo=tipo, nivel=nivel) == CHECK_VIOLATION


# --- Versões -------------------------------------------------------------------------


def test_edicao_grava_nova_versao_e_preserva_a_anterior(com_base):
    with com_base.begin() as conn:
        _executar(
            conn,
            "INSERT INTO atendimentos_versoes (id, atendimento_id, numero, data, relato, autor_id) "
            "VALUES ('v-2', 'at-1', 2, '2026-09-08', 'Relato revisto.', 'patricia')",
        )
        versoes = _executar(
            conn,
            "SELECT numero, relato, autor_id, criado_em FROM atendimentos_versoes "
            "WHERE atendimento_id = 'at-1' ORDER BY numero",
        ).all()

    assert [(v.numero, v.relato, v.autor_id) for v in versoes] == [
        (1, "Conversa de acompanhamento.", "patricia"),
        (2, "Relato revisto.", "patricia"),
    ]
    assert all(v.criado_em is not None for v in versoes)


def test_numero_de_versao_nao_se_repete(com_base):
    sql = (
        "INSERT INTO atendimentos_versoes (id, atendimento_id, numero, data, relato, autor_id) "
        "VALUES ('v-9', 'at-1', 1, '2026-09-08', 'Outra.', 'patricia')"
    )
    assert _erro(com_base, sql) == UNIQUE_VIOLATION


@pytest.mark.parametrize(
    "sql",
    [
        "UPDATE atendimentos_versoes SET relato = 'apagado' WHERE id = 'v-1'",
        "DELETE FROM atendimentos_versoes WHERE id = 'v-1'",
    ],
    ids=["update", "delete"],
)
def test_versao_nao_pode_ser_alterada_nem_apagada(com_base, sql):
    assert _erro(com_base, sql, excecao=DBAPIError) == RAISE_EXCEPTION


@pytest.mark.parametrize(
    "modalidade, relato, numero",
    [("presencial", "Relato", 2), ("familiar", "   ", 2), ("individual", "Relato", 0)],
    ids=["modalidade-invalida", "relato-em-branco", "numero-zero"],
)
def test_check_da_versao(com_base, modalidade, relato, numero):
    sql = (
        "INSERT INTO atendimentos_versoes (id, atendimento_id, numero, data, modalidade, relato, autor_id) "
        "VALUES ('v-9', 'at-1', :numero, '2026-09-08', :modalidade, :relato, 'patricia')"
    )
    assert _erro(com_base, sql, modalidade=modalidade, relato=relato, numero=numero) == CHECK_VIOLATION


# --- Reversibilidade -----------------------------------------------------------


def test_downgrade_remove_so_as_tabelas_novas_e_upgrade_recria(migrated_db):
    engine, config = migrated_db

    command.downgrade(config, REV_ANTERIOR)
    tabelas = set(sa.inspect(engine).get_table_names())
    assert not TABELAS & tabelas
    assert {"projetos", "usuarios", "pessoas", "nucleos_familiares"} <= tabelas
    with engine.connect() as conn:
        funcao = _executar(
            conn, "SELECT 1 FROM pg_proc WHERE proname = 'atendimentos_versoes_somente_inclusao'"
        ).first()
    assert funcao is None

    command.upgrade(config, "head")
    assert TABELAS <= set(sa.inspect(engine).get_table_names())
