"""Critérios da US-14: carga com registros incompletos e divergências (T-86).

Cada seção é um critério do card:

1. carga com registro incompleto: marcado como pendência, os demais importados;
2. divergência entre o total importado e o total da origem: registrada com a carga;
3. reimportação do mesmo arquivo: sem duplicar.

Tudo passa pela API, como no uso real: a coordenação confere o arquivo e importa (T-84).
Contra o banco de teste (TEST_DATABASE_URL).
"""

from datetime import date

import pytest
import sqlalchemy as sa
from sqlalchemy.exc import IntegrityError

IMPORTACOES = "/gestao/importacoes"
CABECALHO = "nome,nascimento,responsavel,familia,programa\n"


@pytest.fixture
def programa(banco):
    with banco.begin() as c:
        c.execute(sa.text("INSERT INTO projetos (id, nome, identificador) VALUES ('p-1', 'Semear', 'SEMEAR')"))
        c.execute(sa.text("INSERT INTO usuarios (id, nome) VALUES ('ana', 'Ana Martins')"))
        c.execute(sa.text("INSERT INTO usuarios_papeis (usuario_id, papel_id) VALUES ('ana', 'coordenacao')"))
    return banco


def importar(cliente, cabecalhos, conteudo):
    resposta = cliente.post(
        IMPORTACOES, json={"nome_arquivo": "cadastros.csv", "conteudo": conteudo}, headers={**cabecalhos, "X-Usuario-Id": "ana"}
    )
    assert resposta.status_code == 201, resposta.text
    return resposta.json()


def pessoas(banco):
    with banco.connect() as c:
        return c.execute(sa.text("SELECT nome, situacao, observacao FROM pessoas ORDER BY nome")).all()


# --- 1. Carga com registro incompleto (pendência, demais importados) --------------------------


def test_registro_incompleto_entra_com_pendencia_e_os_demais_sao_importados(cliente, cabecalhos, programa):
    conteudo = CABECALHO + (
        "Helena Completa,2014-04-10,Marina Completa,Completa,Semear\n"
        "Caio Sem Responsavel,2013-02-01,,Prado,Semear\n"
        "Bia Sem Familia,2012-05-05,Sandra Lima,,Semear\n"
        "Davi Completo,2011-07-07,Rita Souza,Souza,Semear\n"
    )

    carga = importar(cliente, cabecalhos, conteudo)

    assert carga["totais"] == {"total_linhas": 4, "importados": 2, "com_pendencia": 2, "nao_importados": 0, "ja_cadastrados": 0}
    assert [(l["linha"], l["resultado"], l["motivo"]) for l in carga["linhas"]] == [
        (2, "importado", None),
        (3, "importado_com_pendencia", "Responsável legal ausente"),
        (4, "importado_com_pendencia", "Família não informada"),
        (5, "importado", None),
    ]
    assert [(p.nome, p.situacao) for p in pessoas(programa)] == [
        ("Bia Sem Familia", "pendente"),
        ("Caio Sem Responsavel", "pendente"),
        ("Davi Completo", "ativo"),
        ("Helena Completa", "ativo"),
    ]
    caio = next(p for p in pessoas(programa) if p.nome == "Caio Sem Responsavel")
    assert caio.observacao == "Cadastro importado. Pendência: Responsável legal ausente."


def test_adulto_sem_responsavel_nao_fica_pendente(cliente, cabecalhos, programa):
    carga = importar(cliente, cabecalhos, CABECALHO + "Joana Adulta,1990-03-15,,Adulta,Semear\n")

    assert carga["linhas"][0]["resultado"] == "importado"


def test_linha_que_nao_pode_ser_importada_nao_bloqueia_as_outras(cliente, cabecalhos, programa):
    conteudo = CABECALHO + "Helena Completa,2014-04-10,Marina,Completa,Semear\nSem Data,,Rita,Souza,Semear\n"

    carga = importar(cliente, cabecalhos, conteudo)

    assert (carga["totais"]["importados"], carga["totais"]["nao_importados"]) == (1, 1)
    assert [p.nome for p in pessoas(programa)] == ["Helena Completa"]


# --- 2. Divergência entre o total importado e o total da origem ------------------------------


def test_total_importado_menor_que_a_origem_fica_explicado_nas_divergencias(cliente, cabecalhos, programa):
    conteudo = CABECALHO + (
        "Helena Completa,2014-04-10,Marina,Completa,Semear\n"
        "Sem Data,,Rita,Souza,Semear\n"
        "Programa Errado,2013-01-01,Rita,Souza,Inexistente\n"
        "Caio Pendente,2013-02-01,,Prado,Semear\n"
        "Helena Completa,10/04/2014,Marina,Completa,Semear\n"
    )

    carga = importar(cliente, cabecalhos, conteudo)

    t = carga["totais"]
    assert (t["total_linhas"], t["importados"] + t["com_pendencia"]) == (5, 2)
    # Cada linha da origem tem um resultado só: os totais fecham com a origem.
    assert t["importados"] + t["com_pendencia"] + t["nao_importados"] + t["ja_cadastrados"] == t["total_linhas"]
    assert [(d["linha"], d["resultado"], d["motivo"]) for d in carga["divergencias"]] == [
        (3, "nao_importado", "Nascimento ausente ou inválido"),
        (4, "nao_importado", "Programa não encontrado"),
        (5, "importado_com_pendencia", "Responsável legal ausente"),
        (6, "nao_importado", "Repetido no arquivo (linha 2)"),
    ]
    # A diferença continua registrada: o detalhe da carga traz as mesmas divergências.
    detalhe = cliente.get(f"{IMPORTACOES}/{carga['id']}", headers={**cabecalhos, "X-Usuario-Id": "ana"}).json()
    assert [d["linha"] for d in detalhe["divergencias"]] == [3, 4, 5, 6]


def test_banco_recusa_totais_que_nao_fecham_com_a_origem(programa):
    with pytest.raises(IntegrityError, match="ck_importacoes_totais_batem_com_a_origem"):
        with programa.begin() as c:
            c.execute(
                sa.text(
                    "INSERT INTO importacoes (id, nome_arquivo, usuario_id, total_linhas, importados) "
                    "VALUES ('i-1', 'x.csv', 'ana', 5, 4)"
                )
            )


def test_cadastro_que_nao_confere_com_a_origem_vira_divergencia_da_amostra(cliente, cabecalhos, programa):
    from Gestao import importacao

    carga = importar(cliente, cabecalhos, CABECALHO + "Helena Completa,2014-04-10,Marina,Completa,Semear\n")
    linha = importacao.LinhaAvaliada(
        linha=2,
        nome="Helena Completa",
        nascimento="2014-04-10",
        responsavel="Marina",
        familia="Completa",
        programa="Semear",
        resultado="importado",
        programa_id="p-1",
        data_nascimento=date(2014, 4, 10),
        pessoa_id=carga["linhas"][0]["pessoa_id"],
    )

    with programa.connect() as c:
        assert importacao._conferir(c, linha) == "confere"
        # Se o cadastro gravado não bater com a origem (nascimento diferente), a amostra acusa.
        assert importacao._conferir(c, linha.__class__(**{**linha.__dict__, "data_nascimento": date(2014, 4, 11)})) == "divergente"


# --- 3. Reimportação sem duplicar -------------------------------------------------------------


def test_reimportar_o_mesmo_arquivo_nao_duplica(cliente, cabecalhos, programa):
    conteudo = CABECALHO + (
        "Helena Completa,2014-04-10,Marina,Completa,Semear\n"
        "Caio Pendente,2013-02-01,,Prado,Semear\n"
        "Sem Data,,Rita,Souza,Semear\n"
    )
    importar(cliente, cabecalhos, conteudo)

    segunda = importar(cliente, cabecalhos, conteudo)

    assert segunda["totais"] == {"total_linhas": 3, "importados": 0, "com_pendencia": 0, "nao_importados": 1, "ja_cadastrados": 2}
    assert [(l["linha"], l["resultado"]) for l in segunda["linhas"]] == [(2, "ja_cadastrado"), (3, "ja_cadastrado"), (4, "nao_importado")]
    assert len(pessoas(programa)) == 2
    with programa.connect() as c:
        assert c.execute(sa.text("SELECT count(*) FROM importacoes")).scalar_one() == 2


def test_mesma_pessoa_com_outro_formato_de_data_e_espacos_tambem_nao_duplica(cliente, cabecalhos, programa):
    importar(cliente, cabecalhos, CABECALHO + "Helena Completa,2014-04-10,Marina,Completa,Semear\n")

    segunda = importar(cliente, cabecalhos, CABECALHO + "  helena   COMPLETA ,10/04/2014,Marina,Completa,SEMEAR\n")

    assert segunda["linhas"][0]["resultado"] == "ja_cadastrado"
    assert len(pessoas(programa)) == 1
