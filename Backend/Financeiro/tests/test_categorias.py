"""Lista única de categorias de despesa, mantida pela Coordenação."""

from datetime import date

import pytest
from fastapi.testclient import TestClient

from Financeiro.categorias import CATEGORIAS_PADRAO, restaurar_memoria
from Financeiro.comprovantes import ArmazenamentoEmMemoria
from Financeiro.main import app
from Financeiro.orcamento import Orcamento
from Financeiro.persistencia import AUDITORIA_EM_MEMORIA
from Financeiro.routers.comprovantes import obter_armazenamento
from Financeiro.routers.orcamentos import _orcamentos

client = TestClient(app)
TOKEN = "token-de-teste-categorias"
JPEG = b"\xff\xd8\xff\xe0" + b"\x00" * 64


def como(papel):
    return {"Authorization": f"Bearer {TOKEN}", "X-Papel-Usuario": papel}


@pytest.fixture(autouse=True)
def ambiente(monkeypatch):
    monkeypatch.setenv("FINANCEIRO_API_TOKEN", TOKEN)
    restaurar_memoria()
    _orcamentos.clear()
    AUDITORIA_EM_MEMORIA.clear()
    armazenamento = ArmazenamentoEmMemoria()
    app.dependency_overrides[obter_armazenamento] = lambda: armazenamento
    yield
    app.dependency_overrides.clear()
    restaurar_memoria()
    _orcamentos.clear()
    AUDITORIA_EM_MEMORIA.clear()


def orcamento_sem_categorias():
    _orcamentos.append(
        Orcamento(
            id="orcamento-1",
            projeto_id="projeto-1",
            valor_total=1000,
            data_inicio=date(2026, 1, 1),
            data_fim=date(2026, 12, 31),
        )
    )


def lancar(categoria):
    return client.post(
        "/lancamentos",
        data={
            "orcamento_id": "orcamento-1",
            "valor": "50",
            "descricao": "Compra",
            "categoria": categoria,
            "data_despesa": "2026-05-10",
        },
        files={"comprovante": ("nota.jpg", JPEG, "image/jpeg")},
        headers=como("educador"),
    )


def test_lista_comeca_com_o_padrao():
    resposta = client.get("/categorias", headers=como("coordenacao"))

    assert resposta.status_code == 200
    assert resposta.json() == sorted(CATEGORIAS_PADRAO)


@pytest.mark.parametrize("papel", ["coordenacao", "direcao", "voluntario_financeiro", "educador"])
def test_todos_os_papeis_leem_a_lista(papel):
    assert client.get("/categorias", headers=como(papel)).status_code == 200


def test_coordenacao_inclui_e_retira():
    incluida = client.post("/categorias", json={"nome": "  Oficinas "}, headers=como("coordenacao"))
    assert incluida.status_code == 201
    assert "Oficinas" in client.get("/categorias", headers=como("coordenacao")).json()

    retirada = client.delete("/categorias/Oficinas", headers=como("coordenacao"))
    assert retirada.status_code == 204
    assert "Oficinas" not in client.get("/categorias", headers=como("coordenacao")).json()

    acoes = [(e["acao"], e["alvo_id"]) for e in AUDITORIA_EM_MEMORIA]
    assert acoes == [("incluir_categoria", "Oficinas"), ("retirar_categoria", "Oficinas")]


@pytest.mark.parametrize("papel", ["direcao", "voluntario_financeiro", "educador"])
def test_so_coordenacao_altera(papel):
    assert client.post("/categorias", json={"nome": "Oficinas"}, headers=como(papel)).status_code == 403
    assert client.delete("/categorias/Material", headers=como(papel)).status_code == 403
    assert "Material" in client.get("/categorias", headers=como("coordenacao")).json()


def test_categoria_repetida_400():
    resposta = client.post("/categorias", json={"nome": "Material"}, headers=como("coordenacao"))

    assert resposta.status_code == 400


@pytest.mark.parametrize("nome", ["", "   ", "x" * 61])
def test_nome_vazio_ou_longo_demais_400(nome):
    resposta = client.post("/categorias", json={"nome": nome}, headers=como("coordenacao"))

    assert resposta.status_code == 400


def test_nome_com_barra_400():
    resposta = client.post("/categorias", json={"nome": "Oficinas/Eventos"}, headers=como("coordenacao"))

    assert resposta.status_code == 400
    assert "/" in resposta.json()["detail"]


@pytest.mark.parametrize("nome", ["material", "MATERIAL", "  mAtErIaL "])
def test_categoria_repetida_com_outra_caixa_400(nome):
    resposta = client.post("/categorias", json={"nome": nome}, headers=como("coordenacao"))

    assert resposta.status_code == 400
    assert client.get("/categorias", headers=como("coordenacao")).json() == sorted(CATEGORIAS_PADRAO)


def test_retirar_categoria_que_nao_existe_404():
    assert client.delete("/categorias/Nada", headers=como("coordenacao")).status_code == 404


def test_lancamento_com_categoria_fora_da_lista_400():
    orcamento_sem_categorias()

    resposta = lancar("Inexistente")

    assert resposta.status_code == 400
    assert "Categoria inválida" in resposta.json()["detail"]


def test_lancamento_aceita_categoria_da_lista_mesmo_fora_do_orcamento():
    orcamento_sem_categorias()

    assert lancar("Material").status_code == 201


def test_categoria_retirada_nao_mexe_no_lancamento_que_ja_a_usa():
    orcamento_sem_categorias()
    assert lancar("Material").status_code == 201

    client.delete("/categorias/Material", headers=como("coordenacao"))

    assert _orcamentos[0].lancamentos[0].categoria == "Material"
    assert lancar("Material").status_code == 400


def test_paridade(banco_financeiro, monkeypatch):
    """As três operações dão o mesmo resultado na memória e no banco."""
    import os

    from Financeiro.persistencia import VARIAVEL_ARMAZENAMENTO

    def operacoes():
        cabecalho = {"Authorization": f"Bearer {os.environ['FINANCEIRO_API_TOKEN']}", "X-Papel-Usuario": "coordenacao"}
        nome = {"nome": "Oficinas"}
        return [
            client.get("/categorias", headers=cabecalho).json(),
            client.post("/categorias", json=nome, headers=cabecalho).status_code,
            client.post("/categorias", json=nome, headers=cabecalho).status_code,
            client.get("/categorias", headers=cabecalho).json(),
            client.post("/categorias", json={"nome": "oficinas"}, headers=cabecalho).status_code,
            client.post("/categorias", json={"nome": "A/B"}, headers=cabecalho).status_code,
            client.delete("/categorias/Oficinas", headers=cabecalho).status_code,
            client.delete("/categorias/Oficinas", headers=cabecalho).status_code,
            client.get("/categorias", headers=cabecalho).json(),
        ]

    monkeypatch.setenv(VARIAVEL_ARMAZENAMENTO, "memoria")
    na_memoria = operacoes()
    monkeypatch.delenv(VARIAVEL_ARMAZENAMENTO)
    no_banco = operacoes()

    assert no_banco == na_memoria
    assert no_banco[0] == sorted(CATEGORIAS_PADRAO)
    assert no_banco[1:3] == [201, 400]
    assert no_banco[4:6] == [400, 400]
    assert no_banco[6:8] == [204, 404]
