"""Critérios da US-08: prazo de retorno vencido e sigilo reforçado (T-68).

Cada seção é um critério do card:

1. encaminhamento dentro do prazo não gera alerta; vencido, gera (o aviso ao profissional
   responsável e o destaque na lista);
2. o registro de possível violação de direitos sem providência falha, na API e no banco;
3. o registro com sigilo reforçado não abre para perfil não autorizado.

Os testes da T-66 (``test_gestao_rede.py``) cobrem as rotas uma a uma; aqui ficam os
limites de cada critério: o prazo no dia, na véspera e no dia seguinte, a violação com
providência só de espaços e cada perfil que não pode abrir o sigilo reforçado. Tudo passa
pela API, como no uso real, contra o banco de teste (TEST_DATABASE_URL).
"""

import uuid
from datetime import date, timedelta

import pytest
import sqlalchemy as sa
from sqlalchemy.exc import IntegrityError

HOJE = date.today()
INICIO = HOJE - timedelta(days=60)
REDE = "/gestao/rede"


@pytest.fixture
def programa(banco):
    """Semear (p-1) com Lara e Oficina (p-2), sem pessoas.

    - patricia: assistente social em p-1 (registra)    - marta: assistente social em p-1
    - bruno: assistente social em p-2    - jessica: educadora em p-1
    - rafael: psicólogo em p-1    - ana: coordenação    - dora: direção    - admin: administração
    """
    with banco.begin() as c:
        c.execute(sa.text("INSERT INTO projetos (id, nome) VALUES ('p-1', 'Semear'), ('p-2', 'Oficina')"))
        c.execute(
            sa.text("INSERT INTO usuarios (id, nome) VALUES (:id, :nome)"),
            [
                {"id": u, "nome": n}
                for u, n in [
                    ("patricia", "Patrícia Souza"), ("marta", "Marta Reis"), ("bruno", "Bruno Lima"),
                    ("jessica", "Jéssica Almeida"), ("rafael", "Rafael Nunes"), ("ana", "Ana Martins"),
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
                {"id": "v1", "u": "patricia", "p": "p-1", "papel": "assistente_social", "inicio": INICIO},
                {"id": "v2", "u": "marta", "p": "p-1", "papel": "assistente_social", "inicio": INICIO},
                {"id": "v3", "u": "bruno", "p": "p-2", "papel": "assistente_social", "inicio": INICIO},
                {"id": "v4", "u": "jessica", "p": "p-1", "papel": "educador", "inicio": INICIO},
                {"id": "v5", "u": "rafael", "p": "p-1", "papel": "psicologo", "inicio": INICIO},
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


def como(cabecalhos, usuario="patricia"):
    return {**cabecalhos, "X-Usuario-Id": usuario}


def encaminhamento(prazo: date, **campos):
    corpo = {
        "pessoa_id": "pe-lara",
        "tipo": "encaminhamento",
        "data": (HOJE - timedelta(days=30)).isoformat(),
        "prazo_retorno": prazo.isoformat(),
        "destino": "CRAS de referência",
        "relato": "Articulação com a rede para acompanhamento familiar.",
    }
    corpo.update(campos)
    return corpo


def violacao(**campos):
    corpo = {
        "pessoa_id": "pe-lara",
        "tipo": "protecao_direitos",
        "data": HOJE.isoformat(),
        "destino": "Conselho Tutelar",
        "relato": "Relato fictício de possível violação de direitos.",
        "providencias": "Comunicação ao Conselho Tutelar no mesmo dia.",
    }
    corpo.update(campos)
    return corpo


def registrar(cliente, cabecalhos, corpo, usuario="patricia"):
    resposta = cliente.post(REDE, json=corpo, headers=como(cabecalhos, usuario))
    assert resposta.status_code == 201, resposta.text
    return resposta.json()


def avisos(cliente, cabecalhos, usuario="patricia"):
    return [r["id"] for r in cliente.get(f"{REDE}/avisos", headers=como(cabecalhos, usuario)).json()]


def vencidos(cliente, cabecalhos, usuario="patricia"):
    resposta = cliente.get(REDE, params={"situacao": "retorno_vencido"}, headers=como(cabecalhos, usuario))
    return [r["id"] for r in resposta.json()]


def contar(banco, sql, **params):
    with banco.connect() as c:
        return c.execute(sa.text(sql), params).scalar_one()


# --- 1. Encaminhamento dentro do prazo (sem alerta) e vencido (com alerta) ---------------


@pytest.mark.parametrize(
    "dias, situacao",
    [(30, "aguardando_retorno"), (1, "aguardando_retorno"), (0, "aguardando_retorno")],
    ids=["daqui-a-30-dias", "amanha", "hoje"],
)
def test_encaminhamento_dentro_do_prazo_nao_gera_alerta(cliente, cabecalhos, programa, dias, situacao):
    """Até o último dia do prazo, inclusive, o encaminhamento só aguarda o retorno."""
    registro = registrar(cliente, cabecalhos, encaminhamento(HOJE + timedelta(days=dias)))

    assert (registro["situacao"], registro["retorno_vencido"]) == (situacao, False)
    assert avisos(cliente, cabecalhos) == []
    assert vencidos(cliente, cabecalhos) == []


@pytest.mark.parametrize("dias", [1, 29], ids=["ontem", "ha-29-dias"])
def test_encaminhamento_vencido_gera_alerta(cliente, cabecalhos, programa, dias):
    """No dia seguinte ao prazo sem retorno, o registro vence: aviso e filtro de vencidos."""
    registro = registrar(cliente, cabecalhos, encaminhamento(HOJE - timedelta(days=dias)))

    assert (registro["situacao"], registro["situacao_nome"], registro["retorno_vencido"]) == (
        "retorno_vencido",
        "Retorno vencido",
        True,
    )
    assert avisos(cliente, cabecalhos) == [registro["id"]]
    assert vencidos(cliente, cabecalhos) == [registro["id"]]


def test_lista_traz_o_vencido_antes_do_que_ainda_esta_no_prazo(cliente, cabecalhos, programa):
    """O destaque da tela começa na ordem: o retorno vencido vem primeiro."""
    no_prazo = registrar(cliente, cabecalhos, encaminhamento(HOJE + timedelta(days=10)))
    vencido = registrar(cliente, cabecalhos, encaminhamento(HOJE - timedelta(days=1)))

    lista = cliente.get(REDE, headers=como(cabecalhos)).json()

    assert [(r["id"], r["retorno_vencido"]) for r in lista] == [(vencido["id"], True), (no_prazo["id"], False)]


def test_retorno_registrado_apos_o_prazo_tira_o_alerta(cliente, cabecalhos, programa):
    vencido = registrar(cliente, cabecalhos, encaminhamento(HOJE - timedelta(days=3)))

    resposta = cliente.post(
        f"{REDE}/{vencido['id']}/retorno",
        json={"data": HOJE.isoformat(), "relato": "CRAS confirmou o acompanhamento."},
        headers=como(cabecalhos),
    )

    assert resposta.status_code == 200, resposta.text
    assert (resposta.json()["situacao"], resposta.json()["retorno_vencido"]) == ("concluido", False)
    assert avisos(cliente, cabecalhos) == []
    assert vencidos(cliente, cabecalhos) == []


def test_alerta_do_vencido_vai_so_para_quem_registrou(cliente, cabecalhos, programa):
    vencido = registrar(cliente, cabecalhos, encaminhamento(HOJE - timedelta(days=1)))

    assert avisos(cliente, cabecalhos, "patricia") == [vencido["id"]]
    for usuario in ("marta", "ana", "admin"):
        assert avisos(cliente, cabecalhos, usuario) == [], usuario


# --- 2. Registro de violação sem providência (deve falhar) --------------------------------


@pytest.mark.parametrize("providencias", [None, "", "   \n "], ids=["sem-campo", "vazia", "so-espacos"])
def test_violacao_sem_providencia_falha_e_nada_fica_gravado(cliente, cabecalhos, programa, providencias):
    corpo = violacao(providencias=providencias)

    resposta = cliente.post(REDE, json=corpo, headers=como(cabecalhos))

    assert resposta.status_code == 400
    assert resposta.json()["detail"]["codigo"] == "campos_obrigatorios"
    assert resposta.json()["detail"]["campos"] == ["providência"]
    assert contar(programa, "SELECT count(*) FROM registros_rede") == 0
    assert contar(programa, "SELECT count(*) FROM log_auditoria WHERE acao = 'rede_registrada'") == 0


def test_violacao_com_providencia_e_registrada_com_sigilo_reforcado(cliente, cabecalhos, programa):
    registro = registrar(cliente, cabecalhos, violacao())

    assert (registro["nivel_sigilo"], registro["nivel_sigilo_nome"]) == ("sigilo_reforcado", "Sigilo reforçado")
    assert registro["providencias"] == "Comunicação ao Conselho Tutelar no mesmo dia."


@pytest.mark.parametrize("providencias", [None, "  "], ids=["nula", "so-espacos"])
def test_banco_recusa_violacao_sem_providencia_mesmo_fora_da_api(programa, providencias):
    """O CHECK do banco segura quem gravar sem passar pela API."""
    with pytest.raises(IntegrityError, match="ck_registros_rede_violacao_com_providencia"):
        with programa.begin() as c:
            c.execute(
                sa.text(
                    """
                    INSERT INTO registros_rede (
                        id, programa_id, pessoa_id, nucleo_familiar_id, tipo, data, relato,
                        providencias, nivel_sigilo, responsavel_id
                    ) VALUES (
                        :id, 'p-1', 'pe-lara', 'f-1', 'protecao_direitos', :hoje, 'Relato fictício.',
                        :providencias, 'sigilo_reforcado', 'patricia'
                    )
                    """
                ),
                {"id": str(uuid.uuid4()), "hoje": HOJE, "providencias": providencias},
            )


# --- 3. Sigilo reforçado aberto por perfil não autorizado (bloqueado) ----------------------


@pytest.mark.parametrize(
    "usuario",
    ["ana", "jessica", "rafael", "dora", "bruno"],
    ids=["coordenacao", "educador", "psicologo", "direcao", "assistente-social-de-outro-programa"],
)
def test_sigilo_reforcado_bloqueado_para_perfil_nao_autorizado(cliente, cabecalhos, programa, usuario):
    registro = registrar(cliente, cabecalhos, violacao())

    abrir = cliente.get(f"{REDE}/{registro['id']}", headers=como(cabecalhos, usuario))
    retorno = cliente.post(
        f"{REDE}/{registro['id']}/retorno",
        json={"data": HOJE.isoformat(), "relato": "Tentativa sem permissão."},
        headers=como(cabecalhos, usuario),
    )

    assert (abrir.status_code, retorno.status_code) == (403, 403)
    assert "Comunicação ao Conselho Tutelar" not in abrir.text + retorno.text
    # Cada tentativa negada fica na trilha, com o registro como alvo e sem conteúdo.
    with programa.connect() as c:
        negados = c.execute(
            sa.text("SELECT usuario_id, alvo_tipo, alvo_id, descricao FROM log_auditoria WHERE acao = 'acesso_negado'")
        ).all()
    assert [(n.usuario_id, n.alvo_tipo, n.alvo_id) for n in negados] == [(usuario, "registro_rede", registro["id"])] * 2
    assert all("Conselho Tutelar" not in (n.descricao or "") for n in negados)
    # Nenhuma consulta permitida foi registrada.
    assert contar(programa, "SELECT count(*) FROM log_auditoria WHERE acao = 'consulta_rede'") == 0


def test_coordenacao_ve_na_lista_so_que_o_registro_existe(cliente, cabecalhos, programa):
    registro = registrar(cliente, cabecalhos, violacao())

    [linha] = cliente.get(REDE, headers=como(cabecalhos, "ana")).json()

    assert (linha["id"], linha["conteudo_restrito"], linha["nivel_sigilo"]) == (registro["id"], True, "sigilo_reforcado")
    assert [linha[c] for c in ("destino", "participantes", "relato", "providencias", "retorno_relato")] == [None] * 5


@pytest.mark.parametrize("usuario", ["jessica", "rafael", "dora", "bruno"])
def test_sem_acesso_a_rede_o_registro_nem_aparece_na_lista(cliente, cabecalhos, programa, usuario):
    registrar(cliente, cabecalhos, violacao())

    assert cliente.get(REDE, headers=como(cabecalhos, usuario)).json() == []


@pytest.mark.parametrize("usuario", ["patricia", "marta", "admin"])
def test_assistencia_social_do_programa_e_administracao_abrem_o_sigilo_reforcado(cliente, cabecalhos, programa, usuario):
    registro = registrar(cliente, cabecalhos, violacao())

    resposta = cliente.get(f"{REDE}/{registro['id']}", headers=como(cabecalhos, usuario))

    assert resposta.status_code == 200
    assert (resposta.json()["conteudo_restrito"], resposta.json()["providencias"]) == (
        False,
        "Comunicação ao Conselho Tutelar no mesmo dia.",
    )
