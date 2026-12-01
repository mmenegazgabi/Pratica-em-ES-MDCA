"""Critérios da US-07: sigilo e preservação de versões dos atendimentos (T-65).

Cada seção é um critério do card:

1. perfil não autorizado tentando ler registro psicológico: bloqueado;
2. profissional autorizado lendo o próprio registro: permitido;
3. edição preservando a versão anterior.

Tudo passa pela API, como no uso real: o psicólogo e a assistente social registram pela
T-63. Contra o banco de teste (TEST_DATABASE_URL).
"""

from datetime import date, timedelta

import pytest
import sqlalchemy as sa
from sqlalchemy.exc import DBAPIError

HOJE = date.today()
INICIO = HOJE - timedelta(days=60)
ATENDIMENTOS = "/gestao/atendimentos"
RELATO = "Registro fictício de evolução psicológica, sem dados clínicos reais."


@pytest.fixture
def programa(banco):
    """Semear (p-1) com Lara; Oficina (p-2).

    - rafael: psicólogo em p-1 (registra)    - paula: psicóloga em p-1
    - patricia: assistente social em p-1    - jessica: educadora em p-1
    - bruno: psicólogo em p-2    - ana: coordenação    - dora: direção    - admin: administração
    """
    with banco.begin() as c:
        c.execute(sa.text("INSERT INTO projetos (id, nome) VALUES ('p-1', 'Semear'), ('p-2', 'Oficina')"))
        c.execute(
            sa.text("INSERT INTO usuarios (id, nome) VALUES (:id, :nome)"),
            [
                {"id": u, "nome": n}
                for u, n in [
                    ("rafael", "Rafael Nunes"), ("paula", "Paula Antunes"), ("patricia", "Patrícia Souza"),
                    ("jessica", "Jéssica Almeida"), ("bruno", "Bruno Lima"), ("ana", "Ana Martins"),
                    ("dora", "Dora Prates"), ("admin", "Administração"),
                ]
            ],
        )
        c.execute(
            sa.text(
                "INSERT INTO usuarios_papeis (usuario_id, papel_id) VALUES "
                "('ana', 'coordenacao'), ('dora', 'direcao'), ('admin', 'administracao')"
            )
        )
        c.execute(
            sa.text(
                "INSERT INTO vinculos_equipe (id, usuario_id, programa_id, papel_id, data_entrada) "
                "VALUES (:id, :u, :p, :papel, :inicio)"
            ),
            [
                {"id": "v1", "u": "rafael", "p": "p-1", "papel": "psicologo", "inicio": INICIO},
                {"id": "v2", "u": "paula", "p": "p-1", "papel": "psicologo", "inicio": INICIO},
                {"id": "v3", "u": "patricia", "p": "p-1", "papel": "assistente_social", "inicio": INICIO},
                {"id": "v4", "u": "jessica", "p": "p-1", "papel": "educador", "inicio": INICIO},
                {"id": "v5", "u": "bruno", "p": "p-2", "papel": "psicologo", "inicio": INICIO},
            ],
        )
        c.execute(sa.text("INSERT INTO nucleos_familiares (id, nome) VALUES ('f-1', 'Oliveira')"))
        c.execute(
            sa.text(
                "INSERT INTO pessoas (id, nome, nome_normalizado, data_nascimento, nucleo_familiar_id, programa_id) "
                "VALUES ('pe-lara', 'Lara Oliveira', 'lara oliveira', '2014-01-01', 'f-1', 'p-1')"
            )
        )
    return banco


def como(cabecalhos, usuario):
    return {**cabecalhos, "X-Usuario-Id": usuario}


def registrar(cliente, cabecalhos, usuario="rafael", tipo="psicologico", relato=RELATO):
    corpo = {"pessoa_id": "pe-lara", "tipo": tipo, "data": (HOJE - timedelta(days=2)).isoformat(), "relato": relato, "providencias": "Novo encontro em duas semanas."}
    resposta = cliente.post(ATENDIMENTOS, json=corpo, headers=como(cabecalhos, usuario))
    assert resposta.status_code == 201, resposta.text
    return resposta.json()


# --- 1. Perfil não autorizado tentando ler registro psicológico (bloqueado) ------------------


@pytest.mark.parametrize(
    "usuario",
    ["paula", "patricia", "ana", "jessica", "dora", "bruno"],
    ids=["outro-psicologo-do-programa", "assistente-social", "coordenacao", "educador", "direcao", "psicologo-de-outro-programa"],
)
def test_perfil_nao_autorizado_nao_le_o_registro_psicologico(cliente, cabecalhos, programa, usuario):
    registro = registrar(cliente, cabecalhos)

    resposta = cliente.get(f"{ATENDIMENTOS}/{registro['id']}", headers=como(cabecalhos, usuario))

    assert resposta.status_code == 403
    assert RELATO not in resposta.text
    # A tentativa fica na trilha, com o atendimento como alvo.
    with programa.connect() as c:
        negados = c.execute(
            sa.text("SELECT usuario_id, alvo_tipo, alvo_id FROM log_auditoria WHERE acao = 'acesso_negado'")
        ).all()
    assert [tuple(n) for n in negados] == [(usuario, "atendimento", registro["id"])]


@pytest.mark.parametrize("usuario", ["paula", "patricia", "ana"])
def test_quem_ve_a_lista_ve_so_que_o_registro_psicologico_existe(cliente, cabecalhos, programa, usuario):
    registro = registrar(cliente, cabecalhos)

    [item] = cliente.get(ATENDIMENTOS, headers=como(cabecalhos, usuario)).json()

    assert (item["id"], item["conteudo_restrito"], item["atual"], item["versoes"]) == (registro["id"], True, None, None)
    assert RELATO not in str(item)


def test_nem_a_lista_de_acessos_nem_a_edicao_abrem_o_registro_a_outro_psicologo(cliente, cabecalhos, programa):
    registro = registrar(cliente, cabecalhos)

    acessos = cliente.get(f"{ATENDIMENTOS}/{registro['id']}/acessos", headers=como(cabecalhos, "paula"))
    edicao = cliente.post(
        f"{ATENDIMENTOS}/{registro['id']}/versoes",
        json={"data": HOJE.isoformat(), "relato": "Tentativa de sobrescrever."},
        headers=como(cabecalhos, "paula"),
    )

    assert (acessos.status_code, edicao.status_code) == (403, 403)


# --- 2. Profissional autorizado lendo o próprio registro (permitido) --------------------------


def test_psicologo_le_o_proprio_registro(cliente, cabecalhos, programa):
    registro = registrar(cliente, cabecalhos)

    resposta = cliente.get(f"{ATENDIMENTOS}/{registro['id']}", headers=como(cabecalhos, "rafael"))

    assert resposta.status_code == 200
    detalhe = resposta.json()
    assert (detalhe["atual"]["relato"], detalhe["pode_editar"], detalhe["conteudo_restrito"]) == (RELATO, True, False)
    [item] = cliente.get(ATENDIMENTOS, headers=como(cabecalhos, "rafael")).json()
    assert item["conteudo_restrito"] is False


def test_assistente_social_le_o_proprio_registro_social(cliente, cabecalhos, programa):
    registro = registrar(cliente, cabecalhos, usuario="patricia", tipo="social", relato="Conversa com a família.")

    resposta = cliente.get(f"{ATENDIMENTOS}/{registro['id']}", headers=como(cabecalhos, "patricia"))

    assert (resposta.status_code, resposta.json()["atual"]["relato"]) == (200, "Conversa com a família.")


def test_psicologo_perde_o_acesso_ao_sair_do_programa(cliente, cabecalhos, programa):
    registro = registrar(cliente, cabecalhos)
    with programa.begin() as c:
        c.execute(sa.text("UPDATE vinculos_equipe SET data_saida = :hoje WHERE id = 'v1'"), {"hoje": HOJE})

    assert cliente.get(f"{ATENDIMENTOS}/{registro['id']}", headers=como(cabecalhos, "rafael")).status_code == 403


# --- 3. Edição preservando a versão anterior ---------------------------------------------------


def test_cada_edicao_preserva_as_versoes_anteriores_com_autor_e_horario(cliente, cabecalhos, programa):
    registro = registrar(cliente, cabecalhos)
    url = f"{ATENDIMENTOS}/{registro['id']}/versoes"

    for relato in ("Primeira revisão do registro.", "Segunda revisão do registro."):
        resposta = cliente.post(url, json={"data": HOJE.isoformat(), "relato": relato}, headers=como(cabecalhos, "rafael"))
        assert resposta.status_code == 201, resposta.text

    detalhe = cliente.get(f"{ATENDIMENTOS}/{registro['id']}", headers=como(cabecalhos, "rafael")).json()
    assert detalhe["atual"]["relato"] == "Segunda revisão do registro."
    assert [(v["numero"], v["relato"], v["autor"]) for v in detalhe["versoes"]] == [
        (3, "Segunda revisão do registro.", "Rafael Nunes"),
        (2, "Primeira revisão do registro.", "Rafael Nunes"),
        (1, RELATO, "Rafael Nunes"),
    ]
    horarios = [v["criado_em"] for v in detalhe["versoes"]]
    assert horarios == sorted(horarios, reverse=True)
    # A versão original continua no banco exatamente como foi registrada.
    with programa.connect() as c:
        original = c.execute(
            sa.text("SELECT relato, autor_id FROM atendimentos_versoes WHERE atendimento_id = :id AND numero = 1"),
            {"id": registro["id"]},
        ).one()
    assert tuple(original) == (RELATO, "rafael")


@pytest.mark.parametrize("comando", ["UPDATE atendimentos_versoes SET relato = 'alterado'", "DELETE FROM atendimentos_versoes"])
def test_banco_nao_deixa_alterar_nem_apagar_uma_versao(cliente, cabecalhos, programa, comando):
    registrar(cliente, cabecalhos)

    with pytest.raises(DBAPIError, match="apenas inclusões"):
        with programa.begin() as c:
            c.execute(sa.text(comando))
