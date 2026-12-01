"""Importação de cadastros com conferência e pendências (T-84 · US-14).

Leitura do arquivo, prévia sem gravar, carga, famílias, amostra conferida, histórico,
acesso e trilha. Os três critérios da T-86 (registro incompleto, divergência com a origem
e reimportação sem duplicar) estão também em ``test_gestao_us14_criterios.py``.
"""

from datetime import date, timedelta

import pytest
import sqlalchemy as sa

HOJE = date.today()
IMPORTACOES = "/gestao/importacoes"

CSV = """nome,nascimento,responsavel,familia,programa
Helena Exemplo,2014-04-10,Marina Exemplo,Exemplo,Semear
Arthur Exemplo,2012-06-20,Marina Exemplo,Exemplo,SEMEAR
Joana Adulta,15/03/1990,,Adulta,p-1
"""


@pytest.fixture
def programa(banco):
    """Semear (p-1, identificador SEMEAR); ana na coordenação, admin, dora na direção e
    patricia assistente social em p-1."""
    with banco.begin() as c:
        c.execute(sa.text("INSERT INTO projetos (id, nome, identificador) VALUES ('p-1', 'Semear', 'SEMEAR')"))
        c.execute(
            sa.text("INSERT INTO usuarios (id, nome) VALUES (:id, :nome)"),
            [{"id": u, "nome": n} for u, n in [("ana", "Ana Martins"), ("admin", "Administração"), ("dora", "Dora Prates"), ("patricia", "Patrícia Souza")]],
        )
        c.execute(
            sa.text(
                "INSERT INTO usuarios_papeis (usuario_id, papel_id) VALUES "
                "('ana', 'coordenacao'), ('admin', 'administracao'), ('dora', 'direcao')"
            )
        )
        c.execute(
            sa.text(
                "INSERT INTO vinculos_equipe (id, usuario_id, programa_id, papel_id, data_entrada) "
                "VALUES ('v1', 'patricia', 'p-1', 'assistente_social', :inicio)"
            ),
            {"inicio": HOJE - timedelta(days=30)},
        )
    return banco


def como(cabecalhos, usuario="ana"):
    return {**cabecalhos, "X-Usuario-Id": usuario}


def enviar(cliente, cabecalhos, conteudo=CSV, caminho="", usuario="ana", arquivo="cadastros.csv"):
    return cliente.post(f"{IMPORTACOES}{caminho}", json={"nome_arquivo": arquivo, "conteudo": conteudo}, headers=como(cabecalhos, usuario))


def importar(cliente, cabecalhos, conteudo=CSV, **kw):
    resposta = enviar(cliente, cabecalhos, conteudo, **kw)
    assert resposta.status_code == 201, resposta.text
    return resposta.json()


def contar(banco, tabela):
    with banco.connect() as c:
        return c.execute(sa.text(f"SELECT count(*) FROM {tabela}")).scalar_one()


# --- Leitura do arquivo ----------------------------------------------------------------


@pytest.mark.parametrize(
    "conteudo, codigo",
    [
        ("", "arquivo_vazio"),
        ("nome,nascimento,programa\nHelena,2014-04-10,p-1\n", "colunas_ausentes"),
        ("nome,nascimento,responsavel,familia,programa\n\n,,,,\n", "sem_linhas"),
    ],
    ids=["vazio", "sem-colunas", "sem-linhas"],
)
def test_arquivo_invalido_responde_400(cliente, cabecalhos, programa, conteudo, codigo):
    resposta = enviar(cliente, cabecalhos, conteudo, caminho="/previa")

    assert resposta.status_code == 400
    assert resposta.json()["detail"]["codigo"] == codigo


def test_aceita_ponto_e_virgula_cabecalho_com_acento_e_bom(cliente, cabecalhos, programa):
    conteudo = "﻿Nome;Nascimento;Responsável;Família;Programa\nHelena Exemplo;10/04/2014;Marina Exemplo;Exemplo;Semear\n"

    previa = enviar(cliente, cabecalhos, conteudo, caminho="/previa").json()

    assert [(l["linha"], l["resultado"]) for l in previa["linhas"]] == [(2, "importado")]


def test_programa_pelo_nome_pelo_identificador_ou_pelo_id(cliente, cabecalhos, programa):
    previa = enviar(cliente, cabecalhos, caminho="/previa").json()

    assert [l["resultado"] for l in previa["linhas"]] == ["importado"] * 3


# --- Prévia ------------------------------------------------------------------------


def test_previa_mostra_o_resultado_de_cada_linha_sem_gravar(cliente, cabecalhos, programa):
    conteudo = CSV + "Sem Data,,Fulano,Data,p-1\nOutro Programa,2013-01-01,Beltrano,Outro,Inexistente\n,2013-01-01,X,Y,p-1\n"

    resposta = enviar(cliente, cabecalhos, conteudo, caminho="/previa")

    assert resposta.status_code == 200, resposta.text
    previa = resposta.json()
    assert previa["totais"] == {"total_linhas": 6, "importados": 3, "com_pendencia": 0, "nao_importados": 3, "ja_cadastrados": 0}
    assert [(l["linha"], l["resultado_nome"], l["motivo"]) for l in previa["linhas"][3:]] == [
        (5, "Não importado", "Nascimento ausente ou inválido"),
        (6, "Não importado", "Programa não encontrado"),
        (7, "Não importado", "Nome ausente"),
    ]
    assert contar(programa, "pessoas") == 0
    assert contar(programa, "importacoes") == 0


def test_nascimento_no_futuro_nao_e_importado(cliente, cabecalhos, programa):
    amanha = (HOJE + timedelta(days=1)).isoformat()
    previa = enviar(cliente, cabecalhos, f"nome,nascimento,responsavel,familia,programa\nFuturo,{amanha},X,Y,p-1\n", caminho="/previa").json()

    assert previa["linhas"][0]["motivo"] == "Nascimento no futuro"


# --- Carga -------------------------------------------------------------------------


def test_importa_os_cadastros_com_familia_responsavel_e_programa(cliente, cabecalhos, programa):
    carga = importar(cliente, cabecalhos)

    assert carga["totais"] == {"total_linhas": 3, "importados": 3, "com_pendencia": 0, "nao_importados": 0, "ja_cadastrados": 0}
    assert (carga["usuario"], carga["nome_arquivo"]) == ("Ana Martins", "cadastros.csv")
    with programa.connect() as c:
        pessoas = c.execute(
            sa.text(
                "SELECT p.nome, p.data_nascimento, p.programa_id, p.situacao, n.nome AS familia, p.nucleo_familiar_id "
                "FROM pessoas p JOIN nucleos_familiares n ON n.id = p.nucleo_familiar_id ORDER BY p.nome"
            )
        ).all()
        responsaveis = c.execute(
            sa.text("SELECT r.nome, pr.responsavel_legal FROM pessoas_responsaveis pr JOIN responsaveis r ON r.id = pr.responsavel_id")
        ).all()
    assert [(p.nome, p.data_nascimento, p.programa_id, p.situacao, p.familia) for p in pessoas] == [
        ("Arthur Exemplo", date(2012, 6, 20), "p-1", "ativo", "Exemplo"),
        ("Helena Exemplo", date(2014, 4, 10), "p-1", "ativo", "Exemplo"),
        ("Joana Adulta", date(1990, 3, 15), "p-1", "ativo", "Adulta"),
    ]
    # Os irmãos do mesmo arquivo ficam na mesma família.
    assert pessoas[0].nucleo_familiar_id == pessoas[1].nucleo_familiar_id != pessoas[2].nucleo_familiar_id
    assert sorted(tuple(r) for r in responsaveis) == [("Marina Exemplo", True), ("Marina Exemplo", True)]


def test_carga_guarda_cada_linha_e_confere_a_amostra(cliente, cabecalhos, programa):
    carga = importar(cliente, cabecalhos)

    assert [(l["linha"], l["resultado"], l["conferencia"]) for l in carga["linhas"]] == [
        (2, "importado", "confere"),
        (3, "importado", "confere"),
        (4, "importado", "confere"),
    ]
    assert (carga["amostra_conferida"], carga["amostra_divergente"]) == (3, 0)
    assert carga["divergencias"] == []
    assert all(l["pessoa_id"] for l in carga["linhas"])


def test_amostra_tem_no_maximo_dez_linhas_espalhadas_pela_carga(cliente, cabecalhos, programa):
    linhas = "".join(f"Pessoa {i:02d},2010-01-{i:02d},Resp {i},Familia {i},p-1\n" for i in range(1, 26))
    carga = importar(cliente, cabecalhos, "nome,nascimento,responsavel,familia,programa\n" + linhas)

    conferidas = [l["linha"] for l in carga["linhas"] if l["conferencia"]]
    assert carga["amostra_conferida"] == len(conferidas) == 10
    assert conferidas[0] == 2 and conferidas[-1] == 26


def test_historico_e_detalhe_da_carga(cliente, cabecalhos, programa):
    primeira = importar(cliente, cabecalhos, arquivo="lote-1.csv")
    segunda = importar(cliente, cabecalhos, arquivo="lote-2.csv")

    historico = cliente.get(IMPORTACOES, headers=como(cabecalhos)).json()
    detalhe = cliente.get(f"{IMPORTACOES}/{primeira['id']}", headers=como(cabecalhos)).json()

    assert [i["nome_arquivo"] for i in historico] == ["lote-2.csv", "lote-1.csv"]
    assert historico[0]["linhas"] is None
    assert historico[0]["totais"]["ja_cadastrados"] == 3 == segunda["totais"]["ja_cadastrados"]
    assert len(detalhe["linhas"]) == 3
    assert cliente.get(f"{IMPORTACOES}/i-x", headers=como(cabecalhos)).status_code == 404


# --- Acesso e trilha ------------------------------------------------------------------


def test_administracao_tambem_importa(cliente, cabecalhos, programa):
    assert enviar(cliente, cabecalhos, usuario="admin").status_code == 201


@pytest.mark.parametrize("usuario", ["dora", "patricia"])
def test_so_coordenacao_e_administracao_importam(cliente, cabecalhos, programa, usuario):
    for resposta in (
        enviar(cliente, cabecalhos, caminho="/previa", usuario=usuario),
        enviar(cliente, cabecalhos, usuario=usuario),
        cliente.get(IMPORTACOES, headers=como(cabecalhos, usuario)),
    ):
        assert resposta.status_code == 403
        assert resposta.json()["detail"] == "Só a coordenação importa cadastros."
    assert contar(programa, "pessoas") == 0
    with programa.connect() as c:
        negados = c.execute(sa.text("SELECT usuario_id, alvo_tipo FROM log_auditoria WHERE acao = 'acesso_negado'")).all()
    assert [tuple(n) for n in negados] == [(usuario, "importacao")] * 3


def test_importacao_vai_para_a_trilha_sem_nomes(cliente, cabecalhos, programa):
    carga = importar(cliente, cabecalhos, arquivo="cadastros-ativos.csv")

    with programa.connect() as c:
        [evento] = c.execute(
            sa.text("SELECT usuario_id, alvo_tipo, alvo_id, descricao, detalhes FROM log_auditoria WHERE acao = 'importacao_realizada'")
        ).all()
    assert (evento.usuario_id, evento.alvo_tipo, evento.alvo_id) == ("ana", "importacao", carga["id"])
    assert evento.descricao == "Importação de cadastros · cadastros-ativos.csv · 3 linhas"
    assert "Helena" not in evento.descricao + str(evento.detalhes)
    assert evento.detalhes["importados"] == 3


def test_importacao_tem_rotulo_na_tela_de_auditoria():
    from Financeiro.auditoria import rotulo

    assert rotulo("importacao_realizada", "gestao") == "Importou cadastros"
