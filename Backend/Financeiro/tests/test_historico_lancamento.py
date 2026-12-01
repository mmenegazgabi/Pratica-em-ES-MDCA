"""Histórico de uma despesa: GET /lancamentos/{id}/historico.

Precisa do PostgreSQL descartável (``TEST_DATABASE_URL``). Mesmo acesso de GET /lancamentos/{id}; a trilha completa (GET /auditoria) continua
fechada para o voluntário financeiro.
"""

import pytest
from fastapi.testclient import TestClient

from Financeiro.main import app
from Financeiro.tests.test_acesso_por_papel import (  # noqa: F401  (fixtures e ajudantes do login)
    lancar as lancar_com_login,
    orcamentos,
    pessoas,
    sessao_de,
)

TOKEN = "token-de-teste-banco"  # o da fixture banco_financeiro
JPEG = b"\xff\xd8\xff\xe0" + b"\x00" * 64

client = TestClient(app)


def tela(papel, usuario):
    return {"Authorization": f"Bearer {TOKEN}", "X-Papel-Usuario": papel, "X-Usuario-Id": usuario}


COORD = tela("coordenacao", "luana")
EDUCADOR = tela("educador", "marcos")
VOLUNTARIO = tela("voluntario_financeiro", "vera")


@pytest.fixture
def lancamento_conciliado(banco_financeiro):
    o = client.post("/orcamentos", headers=COORD, json={
        "projeto_id": "p-1", "valor_total": 1000, "data_inicio": "2026-01-01", "data_fim": "2026-12-31"})
    assert o.status_code == 201, o.text
    r = client.post("/lancamentos", headers=EDUCADOR, files={"comprovante": ("n.jpg", JPEG, "image/jpeg")},
                    data={"orcamento_id": o.json()["id"], "valor": "100.00", "descricao": "Tinta",
                          "categoria": "Material", "data_despesa": "2026-05-15"})
    assert r.status_code == 201, r.text
    lancamento = r.json()["id"]
    assert client.patch(f"/lancamentos/{lancamento}/aprovar", headers=COORD).status_code == 200
    assert client.patch(f"/lancamentos/{lancamento}/conciliar", headers=VOLUNTARIO,
                        json={"referencia_extrato": "EXT-1"}).status_code == 200
    return lancamento


def test_historico_na_ordem(lancamento_conciliado):
    r = client.get(f"/lancamentos/{lancamento_conciliado}/historico", headers=COORD)

    assert r.status_code == 200
    itens = r.json()
    assert [(i["acao"], i["quem"]) for i in itens] == [
        ("criar_lancamento", "marcos"), ("aprovar_lancamento", "luana"), ("conciliar_lancamento", "vera"),
    ]
    assert all(i["quando"] and i["descricao"] for i in itens)
    assert [i["quando"] for i in itens] == sorted(i["quando"] for i in itens)


def test_historico_so_traz_o_proprio_lancamento(lancamento_conciliado):
    outro = client.post("/lancamentos", headers=EDUCADOR, files={"comprovante": ("n.jpg", JPEG, "image/jpeg")},
                        data={"orcamento_id": client.get(f"/lancamentos/{lancamento_conciliado}", headers=COORD).json()["orcamento_id"],
                              "valor": "5.00", "descricao": "Cola", "categoria": "Material",
                              "data_despesa": "2026-05-16"}).json()["id"]

    itens = client.get(f"/lancamentos/{outro}/historico", headers=COORD).json()

    assert [i["acao"] for i in itens] == ["criar_lancamento"]


def test_voluntario_ve(lancamento_conciliado):
    r = client.get(f"/lancamentos/{lancamento_conciliado}/historico", headers=VOLUNTARIO)

    assert r.status_code == 200
    assert len(r.json()) == 3


def test_auditoria_completa_continua_403_para_voluntario(lancamento_conciliado):
    assert client.get("/auditoria", headers=VOLUNTARIO).status_code == 403


def test_lancamento_inexistente_e_404(lancamento_conciliado):
    assert client.get("/lancamentos/nao-existe/historico", headers=COORD).status_code == 404


def test_educador_ve_so_o_proprio(orcamentos):
    do_marcos = lancar_com_login(orcamentos["p-1"], "marcos").json()["id"]
    da_ana = lancar_com_login(orcamentos["p-2"], "ana").json()["id"]

    proprio = client.get(f"/lancamentos/{do_marcos}/historico", headers=sessao_de("marcos"))
    de_outra = client.get(f"/lancamentos/{da_ana}/historico", headers=sessao_de("marcos"))

    assert proprio.status_code == 200
    assert [(i["acao"], i["quem"]) for i in proprio.json()] == [("criar_lancamento", "Marcos")]
    assert de_outra.status_code == 404
