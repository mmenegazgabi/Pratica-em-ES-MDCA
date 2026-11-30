"""T-66 · US-08: protection network records (visits, referrals and rights-protection measures).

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

# Revision right before this migration (T-62); a relative "-1" would break once newer
# migrations are added.
REV_ANTERIOR = "a8c3e5f7b9d1"
TABELAS = {"registros_rede"}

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
    """Programa, assistente social, família, uma pessoa e um encaminhamento aguardando retorno."""
    _executar(conn, "INSERT INTO projetos (id, nome) VALUES ('p-1', 'Semear')")
    _executar(conn, "INSERT INTO usuarios (id, nome) VALUES ('patricia', 'Patrícia Souza')")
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
        INSERT INTO registros_rede (id, programa_id, pessoa_id, nucleo_familiar_id, tipo, data, prazo_retorno,
                                    destino, relato, responsavel_id)
        VALUES ('r-1', 'p-1', 'pe-1', 'f-1', 'encaminhamento', '2026-09-08', '2026-09-12',
                'CRAS de referência', 'Articulação com a rede.', 'patricia')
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


INSERIR = (
    "INSERT INTO registros_rede (id, programa_id, pessoa_id, nucleo_familiar_id, tipo, data, prazo_retorno, "
    "relato, providencias, nivel_sigilo, responsavel_id) "
    "VALUES ('r-9', 'p-1', 'pe-1', 'f-1', :tipo, '2026-09-08', :prazo, :relato, :providencias, :nivel, 'patricia')"
)


def _inserir(engine, *, tipo="visita_domiciliar", prazo=None, relato="Relato.", providencias=None, nivel="equipe_tecnica"):
    return _erro(engine, INSERIR, tipo=tipo, prazo=prazo, relato=relato, providencias=providencias, nivel=nivel)


# --- Estrutura -----------------------------------------------------------------


def test_migration_cria_tabela_com_colunas_esperadas(migrated_db):
    engine, _ = migrated_db
    inspetor = sa.inspect(engine)

    assert TABELAS <= set(inspetor.get_table_names())
    assert {c["name"] for c in inspetor.get_columns("registros_rede")} == {
        "id", "programa_id", "pessoa_id", "nucleo_familiar_id", "tipo", "data", "prazo_retorno", "destino",
        "participantes", "relato", "providencias", "nivel_sigilo", "responsavel_id", "retorno_em",
        "retorno_relato", "retorno_por", "criado_em",
    }


def test_indice_dos_pendentes_por_responsavel(migrated_db):
    engine, _ = migrated_db
    indices = {i["name"]: i["column_names"] for i in sa.inspect(engine).get_indexes("registros_rede")}

    assert indices["ix_registros_rede_pendentes_por_responsavel"] == ["responsavel_id", "prazo_retorno"]


# --- Registro ------------------------------------------------------------------


def test_registro_guarda_familia_e_fica_com_a_equipe_tecnica_por_padrao(com_base):
    with com_base.connect() as conn:
        linha = _executar(conn, "SELECT nucleo_familiar_id, nivel_sigilo, retorno_em FROM registros_rede").one()

    assert tuple(linha) == ("f-1", "equipe_tecnica", None)


def test_violacao_com_sigilo_reforcado_e_providencia_e_aceita(com_base):
    with com_base.begin() as conn:
        _executar(
            conn, INSERIR, tipo="protecao_direitos", prazo=None, relato="Relato.",
            providencias="Comunicar o Conselho Tutelar.", nivel="sigilo_reforcado",
        )
        nivel = _executar(conn, "SELECT nivel_sigilo FROM registros_rede WHERE id = 'r-9'").scalar()

    assert nivel == "sigilo_reforcado"


@pytest.mark.parametrize(
    "campos",
    [
        {"tipo": "protecao_direitos", "providencias": "Comunicar.", "nivel": "equipe_tecnica"},
        {"tipo": "protecao_direitos", "providencias": None, "nivel": "sigilo_reforcado"},
        {"tipo": "protecao_direitos", "providencias": "  ", "nivel": "sigilo_reforcado"},
        {"tipo": "encaminhamento", "prazo": None},
        {"prazo": "2026-09-01"},
        {"relato": "  "},
        {"tipo": "denuncia"},
        {"nivel": "publico"},
    ],
    ids=[
        "violacao-sem-sigilo-reforcado", "violacao-sem-providencia", "violacao-providencia-em-branco",
        "encaminhamento-sem-prazo", "prazo-antes-da-data", "relato-em-branco", "tipo-invalido", "sigilo-invalido",
    ],
)
def test_check_do_registro(com_base, campos):
    assert _inserir(com_base, **campos) == CHECK_VIOLATION


@pytest.mark.parametrize(
    "campo, valor",
    [("programa_id", "p-x"), ("pessoa_id", "pe-x"), ("nucleo_familiar_id", "f-x"), ("responsavel_id", "ninguem")],
)
def test_fk_impede_registro_com_referencia_inexistente(com_base, campo, valor):
    valores = {
        "programa_id": "p-1", "pessoa_id": "pe-1", "nucleo_familiar_id": "f-1", "responsavel_id": "patricia", campo: valor,
    }
    sql = (
        "INSERT INTO registros_rede (id, programa_id, pessoa_id, nucleo_familiar_id, tipo, data, relato, responsavel_id) "
        "VALUES ('r-9', :programa_id, :pessoa_id, :nucleo_familiar_id, 'visita_domiciliar', '2026-09-08', 'Relato.', "
        ":responsavel_id)"
    )
    assert _erro(com_base, sql, **valores) == FOREIGN_KEY_VIOLATION


# --- Retorno -------------------------------------------------------------------


def test_retorno_completo_e_aceito(com_base):
    with com_base.begin() as conn:
        _executar(
            conn,
            "UPDATE registros_rede SET retorno_em = '2026-09-10', retorno_relato = 'CRAS confirmou.', "
            "retorno_por = 'patricia' WHERE id = 'r-1'",
        )
        linha = _executar(conn, "SELECT retorno_em, retorno_por FROM registros_rede").one()

    assert (str(linha.retorno_em), linha.retorno_por) == ("2026-09-10", "patricia")


@pytest.mark.parametrize(
    "retorno_em, relato, por",
    [
        ("2026-09-10", None, "patricia"),
        ("2026-09-10", "Ok.", None),
        (None, "Ok.", "patricia"),
        ("2026-09-01", "Ok.", "patricia"),
    ],
    ids=["sem-relato", "sem-quem", "sem-data", "antes-do-registro"],
)
def test_retorno_incoerente_e_recusado(com_base, retorno_em, relato, por):
    sql = "UPDATE registros_rede SET retorno_em = :data, retorno_relato = :relato, retorno_por = :por WHERE id = 'r-1'"
    assert _erro(com_base, sql, data=retorno_em, relato=relato, por=por) == CHECK_VIOLATION


# --- Reversibilidade -----------------------------------------------------------


def test_downgrade_remove_so_a_tabela_nova_e_upgrade_recria(migrated_db):
    engine, config = migrated_db

    command.downgrade(config, REV_ANTERIOR)
    tabelas = set(sa.inspect(engine).get_table_names())
    assert not TABELAS & tabelas
    assert {"pessoas", "atendimentos", "atendimentos_versoes"} <= tabelas

    command.upgrade(config, "head")
    assert TABELAS <= set(sa.inspect(engine).get_table_names())
