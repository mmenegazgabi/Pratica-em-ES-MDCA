"""T-69 · US-09: apprenticeship contracts, partner companies and hours done.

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

# Revision right before this migration (categorias únicas, #143); a relative "-1" would
# break once newer migrations are added.
REV_ANTERIOR = "a1d3c5e7f9b2"
TABELAS = {"empresas_parceiras", "contratos_aprendizagem", "jornadas_aprendizagem"}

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
    """Programa, coordenação, uma aprendiz, uma empresa e um contrato com uma jornada."""
    _executar(conn, "INSERT INTO projetos (id, nome) VALUES ('p-2', 'Aprendiz')")
    _executar(conn, "INSERT INTO usuarios (id, nome) VALUES ('ana', 'Ana Martins')")
    _executar(conn, "INSERT INTO nucleos_familiares (id, nome) VALUES ('f-1', 'Lima')")
    _executar(
        conn,
        """
        INSERT INTO pessoas (id, nome, nome_normalizado, data_nascimento, nucleo_familiar_id, programa_id)
        VALUES ('pe-1', 'Beatriz Lima', 'beatriz lima', '2009-09-20', 'f-1', 'p-2')
        """,
    )
    _executar(conn, "INSERT INTO empresas_parceiras (id, nome) VALUES ('e-1', 'Cooperativa Amanhã')")
    _executar(
        conn,
        """
        INSERT INTO contratos_aprendizagem (id, programa_id, pessoa_id, empresa_id, supervisor, funcao, inicio, fim,
                                            horas_semanais, horas_teoricas_previstas, horas_praticas_previstas, criado_por)
        VALUES ('c-1', 'p-2', 'pe-1', 'e-1', 'Paulo Ribeiro', 'Aprendiz de atendimento', '2026-02-01', '2027-02-01',
                20, 400, 800, 'ana')
        """,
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


CONTRATO = {
    "empresa": "e-1",
    "supervisor": "Clara Mendes",
    "funcao": "Aprendiz administrativo",
    "inicio": "2026-03-01",
    "fim": "2027-03-01",
    "semanais": 20,
    "teoricas": 400,
    "praticas": 800,
    "pessoa": "pe-1",
    "programa": "p-2",
    "por": "ana",
}
INSERIR_CONTRATO = (
    "INSERT INTO contratos_aprendizagem (id, programa_id, pessoa_id, empresa_id, supervisor, funcao, inicio, fim, "
    "horas_semanais, horas_teoricas_previstas, horas_praticas_previstas, criado_por) "
    "VALUES ('c-9', :programa, :pessoa, :empresa, :supervisor, :funcao, :inicio, :fim, :semanais, :teoricas, :praticas, :por)"
)
INSERIR_JORNADA = (
    "INSERT INTO jornadas_aprendizagem (id, contrato_id, data, horas_teoricas, horas_praticas, registrado_por) "
    "VALUES ('j-9', :contrato, '2026-03-02', :teoricas, :praticas, :por)"
)


# --- Estrutura -----------------------------------------------------------------


def test_migration_cria_as_tres_tabelas_com_colunas_esperadas(migrated_db):
    engine, _ = migrated_db
    inspetor = sa.inspect(engine)

    assert TABELAS <= set(inspetor.get_table_names())
    colunas = {c["name"] for c in inspetor.get_columns("contratos_aprendizagem")}
    assert {
        "programa_id", "pessoa_id", "empresa_id", "supervisor", "funcao", "inicio", "fim",
        "horas_semanais", "horas_teoricas_previstas", "horas_praticas_previstas", "criado_por",
    } <= colunas
    obrigatorias = {c["name"] for c in inspetor.get_columns("contratos_aprendizagem") if not c["nullable"]}
    assert {"empresa_id", "supervisor", "funcao", "inicio", "fim", "horas_semanais"} <= obrigatorias
    assert {c["name"] for c in inspetor.get_columns("jornadas_aprendizagem")} >= {
        "contrato_id", "data", "horas_teoricas", "horas_praticas", "observacao", "registrado_por",
    }


def test_contrato_e_jornada_validos_sao_aceitos(com_base):
    with com_base.begin() as conn:
        _executar(conn, INSERIR_CONTRATO, **CONTRATO)
        _executar(conn, INSERIR_JORNADA, contrato="c-9", teoricas=4, praticas=0, por="ana")
        assert _executar(conn, "SELECT count(*) FROM jornadas_aprendizagem").scalar_one() == 1


# --- Empresas parceiras --------------------------------------------------------


@pytest.mark.parametrize("nome", ["Cooperativa Amanhã", "  cooperativa amanhã ", "COOPERATIVA AMANHÃ"])
def test_empresa_e_unica_sem_diferenciar_maiusculas_nem_espacos(com_base, nome):
    sql = "INSERT INTO empresas_parceiras (id, nome) VALUES ('e-9', :nome)"
    assert _erro(com_base, sql, nome=nome) == UNIQUE_VIOLATION


def test_empresa_sem_nome_e_recusada(com_base):
    assert _erro(com_base, "INSERT INTO empresas_parceiras (id, nome) VALUES ('e-9', '  ')") == CHECK_VIOLATION


# --- Contrato ------------------------------------------------------------------


@pytest.mark.parametrize(
    "campos",
    [
        {"supervisor": " "},
        {"funcao": ""},
        {"fim": "2026-03-01"},
        {"fim": "2026-02-01"},
        {"semanais": 0},
        {"teoricas": 0},
        {"praticas": -1},
    ],
    ids=["supervisor-vazio", "funcao-vazia", "fim-igual-ao-inicio", "fim-antes-do-inicio", "sem-carga-horaria", "sem-horas-teoricas", "horas-praticas-negativas"],
)
def test_check_do_contrato(com_base, campos):
    assert _erro(com_base, INSERIR_CONTRATO, **{**CONTRATO, **campos}) == CHECK_VIOLATION


@pytest.mark.parametrize("campo", ["empresa", "supervisor", "funcao", "inicio", "fim", "semanais"])
def test_contrato_sem_campo_obrigatorio_e_recusado(com_base, campo):
    with com_base.connect() as conn:
        with pytest.raises(IntegrityError):
            _executar(conn, INSERIR_CONTRATO, **{**CONTRATO, campo: None})
        conn.rollback()


@pytest.mark.parametrize("campo, valor", [("empresa", "e-x"), ("pessoa", "pe-x"), ("programa", "p-x"), ("por", "u-x")])
def test_fk_impede_contrato_com_referencia_inexistente(com_base, campo, valor):
    assert _erro(com_base, INSERIR_CONTRATO, **{**CONTRATO, campo: valor}) == FOREIGN_KEY_VIOLATION


# --- Jornada -------------------------------------------------------------------


@pytest.mark.parametrize("teoricas, praticas", [(0, 0), (-1, 3), (2, -0.5)])
def test_jornada_sem_horas_ou_com_horas_negativas_e_recusada(com_base, teoricas, praticas):
    assert _erro(com_base, INSERIR_JORNADA, contrato="c-1", teoricas=teoricas, praticas=praticas, por="ana") == CHECK_VIOLATION


def test_jornada_de_contrato_inexistente_e_recusada(com_base):
    assert _erro(com_base, INSERIR_JORNADA, contrato="c-x", teoricas=2, praticas=0, por="ana") == FOREIGN_KEY_VIOLATION


# --- Reversibilidade -----------------------------------------------------------


def test_downgrade_remove_so_as_tabelas_novas_e_upgrade_recria(migrated_db):
    engine, config = migrated_db

    command.downgrade(config, REV_ANTERIOR)
    tabelas = set(sa.inspect(engine).get_table_names())
    assert not TABELAS & tabelas
    assert {"pessoas", "registros_rede"} <= tabelas

    command.upgrade(config, "head")
    assert TABELAS <= set(sa.inspect(engine).get_table_names())
