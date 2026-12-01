"""Atendimentos técnicos com sigilo por padrão e versões (T-63 · US-07).

Registro, sigilo pelo tipo, versões, lista, acesso por papel, trilha de auditoria, lista
de acessos e trajetória. Os três critérios da T-65 (perfil não autorizado no registro
psicológico, o profissional lendo o próprio registro e a edição que preserva a versão
anterior) estão também, um a um, em ``test_gestao_us07_criterios.py``.
"""

from datetime import date, timedelta

import pytest
import sqlalchemy as sa

HOJE = date.today()
INICIO = HOJE - timedelta(days=60)
ATENDIMENTOS = "/gestao/atendimentos"


@pytest.fixture
def programa(banco):
    """Semear (p-1) com Lara (família Oliveira) e Oficina (p-2) com Caio.

    - patricia, marta: assistentes sociais em p-1    - bruno: assistente social em p-2
    - rafael, paula: psicólogos em p-1    - jessica: educadora em p-1
    - ana: coordenação    - dora: direção    - admin: administração
    """
    with banco.begin() as c:
        c.execute(sa.text("INSERT INTO projetos (id, nome) VALUES ('p-1', 'Semear'), ('p-2', 'Oficina')"))
        c.execute(
            sa.text("INSERT INTO usuarios (id, nome) VALUES (:id, :nome)"),
            [
                {"id": u, "nome": n}
                for u, n in [
                    ("patricia", "Patrícia Souza"), ("marta", "Marta Reis"), ("bruno", "Bruno Lima"),
                    ("rafael", "Rafael Nunes"), ("paula", "Paula Antunes"), ("jessica", "Jéssica Almeida"),
                    ("ana", "Ana Martins"), ("dora", "Dora Prates"), ("admin", "Administração"),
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
                {"id": "v4", "u": "rafael", "p": "p-1", "papel": "psicologo", "inicio": INICIO},
                {"id": "v5", "u": "paula", "p": "p-1", "papel": "psicologo", "inicio": INICIO},
                {"id": "v6", "u": "jessica", "p": "p-1", "papel": "educador", "inicio": INICIO},
            ],
        )
        c.execute(sa.text("INSERT INTO nucleos_familiares (id, nome) VALUES ('f-1', 'Oliveira'), ('f-2', 'Prado')"))
        c.execute(
            sa.text(
                "INSERT INTO pessoas (id, nome, nome_normalizado, data_nascimento, nucleo_familiar_id, programa_id) "
                "VALUES (:id, :nome, lower(:nome), '2014-01-01', :f, :p)"
            ),
            [
                {"id": "pe-lara", "nome": "Lara Oliveira", "f": "f-1", "p": "p-1"},
                {"id": "pe-caio", "nome": "Caio Prado", "f": "f-2", "p": "p-2"},
            ],
        )
    return banco


def como(cabecalhos, usuario="patricia"):
    return {**cabecalhos, "X-Usuario-Id": usuario}


def corpo(**campos):
    dados = {
        "pessoa_id": "pe-lara",
        "tipo": "social",
        "data": (HOJE - timedelta(days=3)).isoformat(),
        "modalidade": "familiar",
        "participantes": "Lara e a mãe",
        "relato": "Conversa de acompanhamento com a família.",
        "providencias": "Acompanhar o retorno do encaminhamento.",
    }
    dados.update(campos)
    return dados


def registrar(cliente, cabecalhos, usuario="patricia", **campos):
    resposta = cliente.post(ATENDIMENTOS, json=corpo(**campos), headers=como(cabecalhos, usuario))
    assert resposta.status_code == 201, resposta.text
    return resposta.json()


def psicologico(cliente, cabecalhos, usuario="rafael", **campos):
    return registrar(
        cliente,
        cabecalhos,
        usuario,
        **{"tipo": "psicologico", "modalidade": "individual", "relato": "Registro fictício de evolução.", **campos},
    )


def editar(cliente, cabecalhos, atendimento_id, usuario="patricia", **campos):
    dados = {"data": HOJE.isoformat(), "modalidade": "familiar", "relato": "Relato revisado.", **campos}
    return cliente.post(f"{ATENDIMENTOS}/{atendimento_id}/versoes", json=dados, headers=como(cabecalhos, usuario))


def eventos(banco, acao):
    with banco.connect() as c:
        return c.execute(
            sa.text(
                "SELECT usuario_id, alvo_tipo, alvo_id, descricao, detalhes FROM log_auditoria "
                "WHERE acao = :a ORDER BY ocorrido_em, id"
            ),
            {"a": acao},
        ).all()


# --- Registro ------------------------------------------------------------------


def test_atendimento_fica_vinculado_a_pessoa_familia_profissional_programa_e_data(cliente, cabecalhos, programa):
    a = registrar(cliente, cabecalhos)

    assert (a["pessoa_id"], a["pessoa"], a["nucleo_familiar_id"], a["familia"]) == ("pe-lara", "Lara Oliveira", "f-1", "Família Oliveira")
    assert (a["profissional_id"], a["profissional"], a["programa_id"]) == ("patricia", "Patrícia Souza", "p-1")
    assert (a["data"], a["tipo_nome"], a["modalidade_nome"]) == ((HOJE - timedelta(days=3)).isoformat(), "Social", "Familiar")
    assert (a["nivel_sigilo"], a["total_de_versoes"], a["pode_editar"]) == ("equipe_tecnica", 1, True)
    assert a["atual"]["relato"] == "Conversa de acompanhamento com a família."
    assert [(v["numero"], v["autor"]) for v in a["versoes"]] == [(1, "Patrícia Souza")]


def test_psicologico_e_restrito_por_padrao(cliente, cabecalhos, programa):
    a = psicologico(cliente, cabecalhos)

    assert (a["tipo"], a["nivel_sigilo"], a["nivel_sigilo_nome"]) == ("psicologico", "restrito", "Restrito")


def test_psicologico_nao_aceita_ficar_aberto_a_equipe(cliente, cabecalhos, programa):
    resposta = cliente.post(
        ATENDIMENTOS, json=corpo(tipo="psicologico", nivel_sigilo="equipe_tecnica"), headers=como(cabecalhos, "rafael")
    )

    assert resposta.status_code == 400
    assert resposta.json()["detail"]["codigo"] == "sigilo_invalido"


def test_social_marcado_como_restrito_fica_so_com_quem_registrou(cliente, cabecalhos, programa):
    a = registrar(cliente, cabecalhos, nivel_sigilo="restrito")

    assert a["nivel_sigilo"] == "restrito"
    assert cliente.get(f"{ATENDIMENTOS}/{a['id']}", headers=como(cabecalhos, "marta")).status_code == 403
    assert cliente.get(f"{ATENDIMENTOS}/{a['id']}", headers=como(cabecalhos, "patricia")).status_code == 200


@pytest.mark.parametrize(
    "usuario, tipo",
    [("patricia", "psicologico"), ("rafael", "social"), ("ana", "social"), ("admin", "social"), ("jessica", "social"), ("dora", "social")],
)
def test_cada_um_registra_so_o_tipo_do_proprio_papel(cliente, cabecalhos, programa, usuario, tipo):
    resposta = cliente.post(ATENDIMENTOS, json=corpo(tipo=tipo), headers=como(cabecalhos, usuario))

    assert resposta.status_code == 403


@pytest.mark.parametrize(
    "campos, status, codigo",
    [
        ({"relato": "   "}, 400, "campos_obrigatorios"),
        ({"relato": None}, 400, "campos_obrigatorios"),
        ({"data": (HOJE + timedelta(days=1)).isoformat()}, 400, "data_invalida"),
    ],
    ids=["relato-vazio", "sem-relato", "data-no-futuro"],
)
def test_registro_invalido_responde_400(cliente, cabecalhos, programa, campos, status, codigo):
    resposta = cliente.post(ATENDIMENTOS, json=corpo(**campos), headers=como(cabecalhos))

    assert resposta.status_code == status
    assert resposta.json()["detail"]["codigo"] == codigo


def test_pessoa_ou_atendimento_inexistente_responde_404(cliente, cabecalhos, programa):
    assert cliente.post(ATENDIMENTOS, json=corpo(pessoa_id="pe-x"), headers=como(cabecalhos)).status_code == 404
    assert cliente.get(f"{ATENDIMENTOS}/a-x", headers=como(cabecalhos)).status_code == 404
    assert editar(cliente, cabecalhos, "a-x").status_code == 404
    assert cliente.get(f"{ATENDIMENTOS}/a-x/acessos", headers=como(cabecalhos)).status_code == 404


# --- Versões ----------------------------------------------------------------------


def test_edicao_e_uma_versao_nova_e_a_anterior_fica_no_historico(cliente, cabecalhos, programa):
    a = registrar(cliente, cabecalhos)

    resposta = editar(cliente, cabecalhos, a["id"], usuario="marta", relato="Relato revisado pela Marta.")

    assert resposta.status_code == 201, resposta.text
    editado = resposta.json()
    assert (editado["total_de_versoes"], editado["atual"]["relato"], editado["atual"]["autor"]) == (2, "Relato revisado pela Marta.", "Marta Reis")
    assert [(v["numero"], v["autor_id"], v["relato"]) for v in editado["versoes"]] == [
        (2, "marta", "Relato revisado pela Marta."),
        (1, "patricia", "Conversa de acompanhamento com a família."),
    ]
    # O profissional responsável continua quem registrou.
    assert editado["profissional_id"] == "patricia"


def test_edicao_sem_relato_responde_400_e_nao_cria_versao(cliente, cabecalhos, programa):
    a = registrar(cliente, cabecalhos)

    resposta = editar(cliente, cabecalhos, a["id"], relato="")

    assert resposta.status_code == 400
    assert cliente.get(f"{ATENDIMENTOS}/{a['id']}", headers=como(cabecalhos)).json()["total_de_versoes"] == 1


@pytest.mark.parametrize("usuario", ["ana", "admin", "jessica", "paula"])
def test_quem_nao_e_da_equipe_ou_nao_le_nao_edita(cliente, cabecalhos, programa, usuario):
    a = psicologico(cliente, cabecalhos)

    assert editar(cliente, cabecalhos, a["id"], usuario=usuario).status_code == 403


def test_administracao_le_mas_nao_edita(cliente, cabecalhos, programa):
    a = psicologico(cliente, cabecalhos)

    detalhe = cliente.get(f"{ATENDIMENTOS}/{a['id']}", headers=como(cabecalhos, "admin"))
    resposta = editar(cliente, cabecalhos, a["id"], usuario="admin")

    assert (detalhe.status_code, detalhe.json()["pode_editar"]) == (200, False)
    assert resposta.status_code == 403
    assert resposta.json()["detail"] == "Só a equipe técnica do programa edita atendimentos."


# --- Lista ---------------------------------------------------------------------


def test_lista_mostra_que_existe_sem_o_relato_e_marca_o_que_nao_abre(cliente, cabecalhos, programa):
    social = registrar(cliente, cabecalhos)
    psico = psicologico(cliente, cabecalhos, data=(HOJE - timedelta(days=1)).isoformat())

    lista = cliente.get(ATENDIMENTOS, headers=como(cabecalhos, "patricia")).json()

    assert [(a["id"], a["conteudo_restrito"]) for a in lista] == [(psico["id"], True), (social["id"], False)]
    assert all(a["atual"] is None and a["versoes"] is None for a in lista)
    assert (lista[0]["pessoa"], lista[0]["tipo_nome"], lista[0]["profissional"]) == ("Lara Oliveira", "Psicológico", "Rafael Nunes")


def test_coordenacao_ve_a_lista_de_todos_os_programas_sem_abrir_nada(cliente, cabecalhos, programa):
    social = registrar(cliente, cabecalhos)
    caio = registrar(cliente, cabecalhos, usuario="bruno", pessoa_id="pe-caio")

    lista = cliente.get(ATENDIMENTOS, headers=como(cabecalhos, "ana")).json()

    assert {a["id"] for a in lista} == {social["id"], caio["id"]}
    assert all(a["conteudo_restrito"] for a in lista)
    assert cliente.get(f"{ATENDIMENTOS}/{social['id']}", headers=como(cabecalhos, "ana")).status_code == 403


def test_administracao_abre_tudo(cliente, cabecalhos, programa):
    registrar(cliente, cabecalhos)
    psicologico(cliente, cabecalhos)

    lista = cliente.get(ATENDIMENTOS, headers=como(cabecalhos, "admin")).json()

    assert [a["conteudo_restrito"] for a in lista] == [False, False]


@pytest.mark.parametrize("usuario", ["jessica", "dora"])
def test_educador_e_direcao_nao_acessam_os_atendimentos(cliente, cabecalhos, programa, usuario):
    a = registrar(cliente, cabecalhos)

    assert cliente.get(ATENDIMENTOS, headers=como(cabecalhos, usuario)).json() == []
    assert cliente.get(ATENDIMENTOS, params={"programa_id": "p-1"}, headers=como(cabecalhos, usuario)).status_code == 403
    resposta = cliente.get(f"{ATENDIMENTOS}/{a['id']}", headers=como(cabecalhos, usuario))
    assert resposta.status_code == 403
    assert resposta.json()["detail"] == "Seu perfil não tem acesso aos atendimentos técnicos deste programa."


def test_equipe_de_outro_programa_nao_ve_os_atendimentos(cliente, cabecalhos, programa):
    a = registrar(cliente, cabecalhos)
    caio = registrar(cliente, cabecalhos, usuario="bruno", pessoa_id="pe-caio")

    assert [x["id"] for x in cliente.get(ATENDIMENTOS, headers=como(cabecalhos, "bruno")).json()] == [caio["id"]]
    assert cliente.get(f"{ATENDIMENTOS}/{a['id']}", headers=como(cabecalhos, "bruno")).status_code == 403


def test_lista_por_pessoa(cliente, cabecalhos, programa):
    a = registrar(cliente, cabecalhos)
    registrar(cliente, cabecalhos, usuario="bruno", pessoa_id="pe-caio")

    lista = cliente.get(ATENDIMENTOS, params={"pessoa_id": "pe-lara"}, headers=como(cabecalhos, "admin")).json()

    assert [x["id"] for x in lista] == [a["id"]]


# --- Trilha e lista de acessos -----------------------------------------------------------


def test_registro_consulta_e_edicao_vao_para_a_trilha_sem_conteudo(cliente, cabecalhos, programa):
    a = registrar(cliente, cabecalhos)
    cliente.get(f"{ATENDIMENTOS}/{a['id']}", headers=como(cabecalhos, "marta"))
    editar(cliente, cabecalhos, a["id"])

    for acao, usuario in (("atendimento_registrado", "patricia"), ("consulta_atendimento", "marta"), ("atendimento_editado", "patricia")):
        [evento] = eventos(programa, acao)
        assert (evento.usuario_id, evento.alvo_tipo, evento.alvo_id) == (usuario, "atendimento", a["id"]), acao
        assert evento.descricao == "Atendimento · Semear"
        assert "Lara" not in evento.descricao and "Conversa" not in str(evento.detalhes)
    assert eventos(programa, "atendimento_editado")[0].detalhes == {"programa_id": "p-1", "versao": 2}


def test_lista_nao_gera_evento(cliente, cabecalhos, programa):
    registrar(cliente, cabecalhos)

    cliente.get(ATENDIMENTOS, headers=como(cabecalhos))

    assert eventos(programa, "consulta_atendimento") == []


def test_acoes_dos_atendimentos_tem_rotulo_na_tela_de_auditoria():
    from Financeiro.auditoria import rotulo

    for acao in ("consulta_atendimento", "atendimento_registrado", "atendimento_editado"):
        assert rotulo(acao, "gestao") != acao


def test_lista_de_acessos_mostra_quem_consultou_editou_e_tentou_abrir(cliente, cabecalhos, programa):
    a = psicologico(cliente, cabecalhos)
    cliente.get(f"{ATENDIMENTOS}/{a['id']}", headers=como(cabecalhos, "paula"))
    cliente.get(f"{ATENDIMENTOS}/{a['id']}", headers=como(cabecalhos, "admin"))

    acessos = cliente.get(f"{ATENDIMENTOS}/{a['id']}/acessos", headers=como(cabecalhos, "rafael")).json()

    assert [(x["usuario"], x["acao"], x["acao_nome"]) for x in acessos] == [
        ("Administração", "consulta_atendimento", "Consultou atendimento técnico"),
        ("Paula Antunes", "acesso_negado", "Acesso negado"),
        ("Rafael Nunes", "atendimento_registrado", "Registrou atendimento técnico"),
    ]


def test_lista_de_acessos_e_so_de_quem_abre_o_registro(cliente, cabecalhos, programa):
    a = psicologico(cliente, cabecalhos)

    for usuario in ("paula", "patricia", "ana"):
        assert cliente.get(f"{ATENDIMENTOS}/{a['id']}/acessos", headers=como(cabecalhos, usuario)).status_code == 403, usuario


# --- Trajetória da pessoa ---------------------------------------------------------------


def atendimentos_na_trajetoria(cliente, cabecalhos, usuario):
    eventos_ = cliente.get("/gestao/pessoas/pe-lara/trajetoria", headers=como(cabecalhos, usuario)).json()
    return [(e["titulo"], e["descricao"], e["atendimento_id"]) for e in eventos_ if e["tipo"] == "atendimento"]


def test_trajetoria_mostra_o_atendimento_a_quem_le_e_so_que_existe_aos_demais(cliente, cabecalhos, programa):
    social = registrar(cliente, cabecalhos, data=(HOJE - timedelta(days=5)).isoformat())
    psico = psicologico(cliente, cabecalhos, data=(HOJE - timedelta(days=1)).isoformat(), providencias="Retorno em duas semanas.")
    restrito = ("Registro técnico restrito", "Conteúdo disponível apenas ao profissional autorizado.", None)

    assert atendimentos_na_trajetoria(cliente, cabecalhos, "rafael") == [
        ("Atendimento psicológico", "Retorno em duas semanas.", psico["id"]),
        ("Atendimento social", "Acompanhar o retorno do encaminhamento.", social["id"]),
    ]
    assert atendimentos_na_trajetoria(cliente, cabecalhos, "patricia") == [
        restrito,
        ("Atendimento social", "Acompanhar o retorno do encaminhamento.", social["id"]),
    ]
    assert atendimentos_na_trajetoria(cliente, cabecalhos, "jessica") == [restrito, restrito]
