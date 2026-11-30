"""Rede de proteção: visitas, encaminhamentos e providências (T-66 · US-08).

As seções 1 a 3 seguem os critérios do card (visita completa, aviso de prazo vencido e
sigilo reforçado com providência obrigatória). Depois vêm o retorno, o acesso por papel,
a trilha de auditoria e a trajetória da pessoa.
"""

from datetime import date, timedelta

import pytest
import sqlalchemy as sa

HOJE = date.today()
ONTEM = HOJE - timedelta(days=1)
INICIO = HOJE - timedelta(days=60)
REDE = "/gestao/rede"


@pytest.fixture
def programa(banco):
    """p-1 (Semear) e p-2 (Oficina), com Lara (família Oliveira) em p-1 e Caio em p-2.

    - patricia, marta: assistentes sociais em p-1    - bruno: assistente social em p-2
    - jessica: educadora em p-1     - rafael: psicólogo em p-1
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


def registro(**campos):
    corpo = {
        "pessoa_id": "pe-lara",
        "tipo": "encaminhamento",
        "data": (HOJE - timedelta(days=10)).isoformat(),
        "prazo_retorno": (HOJE + timedelta(days=5)).isoformat(),
        "destino": "CRAS de referência",
        "participantes": "Lara e responsável legal",
        "relato": "Articulação com a rede para acompanhamento familiar.",
        "providencias": "Solicitar retorno da equipe de referência.",
    }
    corpo.update(campos)
    return corpo


def registrar(cliente, cabecalhos, usuario="patricia", **campos):
    resposta = cliente.post(REDE, json=registro(**campos), headers=como(cabecalhos, usuario))
    assert resposta.status_code == 201, resposta.text
    return resposta.json()


def violacao(**campos):
    return registro(
        tipo="protecao_direitos",
        prazo_retorno=None,
        destino="Conselho Tutelar",
        relato="Relato fictício de possível violação de direitos.",
        providencias="Comunicação ao Conselho Tutelar no mesmo dia.",
        **campos,
    )


def eventos(banco, acao):
    with banco.connect() as c:
        return c.execute(
            sa.text("SELECT usuario_id, alvo_tipo, alvo_id, descricao, detalhes FROM log_auditoria WHERE acao = :a"),
            {"a": acao},
        ).all()


# --- 1. Visita registrada com situação, participantes, relato, providências e família ---


def test_visita_guarda_situacao_participantes_relato_providencias_e_familia(cliente, cabecalhos, programa):
    visita = registrar(
        cliente,
        cabecalhos,
        tipo="visita_domiciliar",
        prazo_retorno=None,
        destino="Residência da família",
        participantes="Lara, mãe e avô",
        relato="Visita para conhecer a rotina da família.",
        providencias="Agendar conversa com a escola.",
    )

    assert visita["tipo_nome"] == "Visita domiciliar"
    assert visita["situacao"] == "registrado"
    assert visita["participantes"] == "Lara, mãe e avô"
    assert visita["relato"] == "Visita para conhecer a rotina da família."
    assert visita["providencias"] == "Agendar conversa com a escola."
    assert (visita["nucleo_familiar_id"], visita["familia"]) == ("f-1", "Família Oliveira")
    assert (visita["programa_id"], visita["pessoa"]) == ("p-1", "Lara Oliveira")
    assert (visita["responsavel_id"], visita["responsavel"]) == ("patricia", "Patrícia Souza")
    assert visita["nivel_sigilo"] == "equipe_tecnica"
    assert visita["conteudo_restrito"] is False


def test_encaminhamento_no_prazo_aguarda_retorno(cliente, cabecalhos, programa):
    encaminhamento = registrar(cliente, cabecalhos)

    assert encaminhamento["situacao"] == "aguardando_retorno"
    assert encaminhamento["retorno_vencido"] is False


@pytest.mark.parametrize(
    "campos, faltando",
    [
        ({"prazo_retorno": None}, ["prazo de retorno"]),
        ({"relato": "   "}, ["relato"]),
        ({"relato": None}, ["relato"]),
    ],
    ids=["encaminhamento-sem-prazo", "relato-em-branco", "sem-relato"],
)
def test_campos_obrigatorios_respondem_400(cliente, cabecalhos, programa, campos, faltando):
    resposta = cliente.post(REDE, json=registro(**campos), headers=como(cabecalhos))

    assert resposta.status_code == 400
    assert resposta.json()["detail"]["campos"] == faltando


def test_prazo_antes_da_data_responde_400(cliente, cabecalhos, programa):
    corpo = registro(data=HOJE.isoformat(), prazo_retorno=ONTEM.isoformat())
    resposta = cliente.post(REDE, json=corpo, headers=como(cabecalhos))

    assert resposta.status_code == 400
    assert resposta.json()["detail"]["codigo"] == "prazo_invalido"


def test_pessoa_inexistente_responde_404(cliente, cabecalhos, programa):
    resposta = cliente.post(REDE, json=registro(pessoa_id="pe-x"), headers=como(cabecalhos))

    assert resposta.status_code == 404


# --- 2. Encaminhamento sem retorno no prazo: o responsável é avisado --------------------


def test_prazo_vencido_aparece_nos_avisos_do_responsavel(cliente, cabecalhos, programa):
    vencido = registrar(cliente, cabecalhos, prazo_retorno=ONTEM.isoformat())
    registrar(cliente, cabecalhos)  # ainda no prazo
    registrar(cliente, cabecalhos, prazo_retorno=HOJE.isoformat())  # vence hoje: ainda no prazo

    avisos = cliente.get(f"{REDE}/avisos", headers=como(cabecalhos)).json()

    assert vencido["situacao"] == "retorno_vencido"
    assert vencido["retorno_vencido"] is True
    assert [a["id"] for a in avisos] == [vencido["id"]]


def test_aviso_vai_so_para_o_profissional_responsavel(cliente, cabecalhos, programa):
    registrar(cliente, cabecalhos, prazo_retorno=ONTEM.isoformat())

    for outro in ("marta", "ana", "admin"):
        assert cliente.get(f"{REDE}/avisos", headers=como(cabecalhos, outro)).json() == [], outro


def test_responsavel_desligado_do_programa_deixa_de_ser_avisado(cliente, cabecalhos, programa):
    registrar(cliente, cabecalhos, prazo_retorno=ONTEM.isoformat())
    with programa.begin() as c:
        c.execute(sa.text("UPDATE vinculos_equipe SET data_saida = :hoje WHERE id = 'v1'"), {"hoje": HOJE})

    assert cliente.get(f"{REDE}/avisos", headers=como(cabecalhos)).json() == []


def test_filtro_por_situacao_traz_os_vencidos(cliente, cabecalhos, programa):
    vencido = registrar(cliente, cabecalhos, prazo_retorno=ONTEM.isoformat())
    registrar(cliente, cabecalhos)

    lista = cliente.get(REDE, params={"situacao": "retorno_vencido"}, headers=como(cabecalhos)).json()

    assert [r["id"] for r in lista] == [vencido["id"]]


# --- 3. Possível violação de direitos: sigilo reforçado e providência obrigatória ------


def test_violacao_recebe_sigilo_reforcado(cliente, cabecalhos, programa):
    resposta = cliente.post(REDE, json={**violacao(), "nivel_sigilo": "equipe_tecnica"}, headers=como(cabecalhos))

    assert resposta.status_code == 201, resposta.text
    assert resposta.json()["nivel_sigilo"] == "sigilo_reforcado"


@pytest.mark.parametrize("providencias", [None, "", "   "])
def test_violacao_sem_providencia_responde_400(cliente, cabecalhos, programa, providencias):
    corpo = {**violacao(), "providencias": providencias}
    resposta = cliente.post(REDE, json=corpo, headers=como(cabecalhos))

    assert resposta.status_code == 400
    assert resposta.json()["detail"]["campos"] == ["providência"]
    with programa.connect() as c:
        assert c.execute(sa.text("SELECT count(*) FROM registros_rede")).scalar() == 0


def test_tipo_desconhecido_responde_422(cliente, cabecalhos, programa):
    resposta = cliente.post(REDE, json=registro(tipo="denuncia"), headers=como(cabecalhos))

    assert resposta.status_code == 422


# --- Retorno da rede -------------------------------------------------------------------


def test_retorno_conclui_e_tira_dos_avisos(cliente, cabecalhos, programa):
    vencido = registrar(cliente, cabecalhos, prazo_retorno=ONTEM.isoformat())

    resposta = cliente.post(
        f"{REDE}/{vencido['id']}/retorno",
        json={"data": HOJE.isoformat(), "relato": "CRAS confirmou o acompanhamento."},
        headers=como(cabecalhos, "marta"),
    )

    assert resposta.status_code == 200, resposta.text
    concluido = resposta.json()
    assert concluido["situacao"] == "concluido"
    assert (concluido["retorno_em"], concluido["retorno_relato"], concluido["retorno_por"]) == (
        HOJE.isoformat(), "CRAS confirmou o acompanhamento.", "marta",
    )
    assert cliente.get(f"{REDE}/avisos", headers=como(cabecalhos)).json() == []


def test_retorno_so_uma_vez(cliente, cabecalhos, programa):
    encaminhamento = registrar(cliente, cabecalhos)
    url = f"{REDE}/{encaminhamento['id']}/retorno"
    corpo = {"data": HOJE.isoformat(), "relato": "Retorno recebido."}

    assert cliente.post(url, json=corpo, headers=como(cabecalhos)).status_code == 200
    segundo = cliente.post(url, json=corpo, headers=como(cabecalhos))

    assert segundo.status_code == 409


@pytest.mark.parametrize(
    "corpo, codigo",
    [
        ({"data": (HOJE - timedelta(days=30)).isoformat(), "relato": "Antes do registro."}, "data_de_retorno_invalida"),
        ({"data": HOJE.isoformat(), "relato": "  "}, "campos_obrigatorios"),
    ],
    ids=["antes-do-registro", "sem-relato"],
)
def test_retorno_invalido_responde_400(cliente, cabecalhos, programa, corpo, codigo):
    encaminhamento = registrar(cliente, cabecalhos)

    resposta = cliente.post(f"{REDE}/{encaminhamento['id']}/retorno", json=corpo, headers=como(cabecalhos))

    assert resposta.status_code == 400
    assert resposta.json()["detail"]["codigo"] == codigo


def test_registro_inexistente_responde_404(cliente, cabecalhos, programa):
    assert cliente.get(f"{REDE}/r-x", headers=como(cabecalhos)).status_code == 404
    resposta = cliente.post(f"{REDE}/r-x/retorno", json={"data": HOJE.isoformat(), "relato": "x"}, headers=como(cabecalhos))
    assert resposta.status_code == 404


# --- Acesso por papel -------------------------------------------------------------------


def test_coordenacao_lista_e_abre_equipe_tecnica_mas_nao_sigilo_reforcado(cliente, cabecalhos, programa):
    tecnico = registrar(cliente, cabecalhos)
    reforcado = cliente.post(REDE, json=violacao(), headers=como(cabecalhos)).json()

    lista = {r["id"]: r for r in cliente.get(REDE, headers=como(cabecalhos, "ana")).json()}
    abre_tecnico = cliente.get(f"{REDE}/{tecnico['id']}", headers=como(cabecalhos, "ana"))
    abre_reforcado = cliente.get(f"{REDE}/{reforcado['id']}", headers=como(cabecalhos, "ana"))

    assert set(lista) == {tecnico["id"], reforcado["id"]}
    assert lista[tecnico["id"]]["conteudo_restrito"] is False
    assert lista[tecnico["id"]]["relato"]
    restrito = lista[reforcado["id"]]
    assert restrito["conteudo_restrito"] is True
    assert (restrito["relato"], restrito["providencias"], restrito["destino"], restrito["participantes"]) == (None,) * 4
    assert (restrito["pessoa"], restrito["tipo"], restrito["situacao"]) == ("Lara Oliveira", "protecao_direitos", "registrado")
    assert abre_tecnico.status_code == 200
    assert abre_reforcado.status_code == 403
    negados = eventos(programa, "acesso_negado")
    assert [(n.usuario_id, n.alvo_tipo, n.alvo_id) for n in negados] == [("ana", "registro_rede", reforcado["id"])]


def test_coordenacao_consulta_sem_editar(cliente, cabecalhos, programa):
    encaminhamento = registrar(cliente, cabecalhos)

    novo = cliente.post(REDE, json=registro(), headers=como(cabecalhos, "ana"))
    retorno = cliente.post(
        f"{REDE}/{encaminhamento['id']}/retorno",
        json={"data": HOJE.isoformat(), "relato": "x"},
        headers=como(cabecalhos, "ana"),
    )

    assert (novo.status_code, retorno.status_code) == (403, 403)
    assert novo.json()["detail"] == "Seu perfil consulta a rede de proteção, mas não registra."


def test_assistente_social_e_administracao_abrem_sigilo_reforcado(cliente, cabecalhos, programa):
    reforcado = cliente.post(REDE, json=violacao(), headers=como(cabecalhos)).json()

    for usuario in ("marta", "admin"):
        resposta = cliente.get(f"{REDE}/{reforcado['id']}", headers=como(cabecalhos, usuario))
        assert resposta.status_code == 200, usuario
        assert resposta.json()["providencias"] == "Comunicação ao Conselho Tutelar no mesmo dia."


def test_administracao_registra_em_qualquer_programa(cliente, cabecalhos, programa):
    caio = registrar(cliente, cabecalhos, usuario="admin", pessoa_id="pe-caio")

    assert caio["programa_id"] == "p-2"


@pytest.mark.parametrize("usuario", ["jessica", "rafael", "dora"])
def test_educador_psicologo_e_direcao_nao_acessam_a_rede(cliente, cabecalhos, programa, usuario):
    encaminhamento = registrar(cliente, cabecalhos)

    assert cliente.get(REDE, headers=como(cabecalhos, usuario)).json() == []
    assert cliente.get(REDE, params={"programa_id": "p-1"}, headers=como(cabecalhos, usuario)).status_code == 403
    assert cliente.get(f"{REDE}/{encaminhamento['id']}", headers=como(cabecalhos, usuario)).status_code == 403
    assert cliente.post(REDE, json=registro(), headers=como(cabecalhos, usuario)).status_code == 403


def test_assistente_social_de_outro_programa_nao_acessa(cliente, cabecalhos, programa):
    encaminhamento = registrar(cliente, cabecalhos)
    caio = registrar(cliente, cabecalhos, usuario="bruno", pessoa_id="pe-caio")

    assert [r["id"] for r in cliente.get(REDE, headers=como(cabecalhos, "bruno")).json()] == [caio["id"]]
    assert cliente.get(f"{REDE}/{encaminhamento['id']}", headers=como(cabecalhos, "bruno")).status_code == 403
    assert cliente.post(REDE, json=registro(), headers=como(cabecalhos, "bruno")).status_code == 403


def test_lista_por_pessoa(cliente, cabecalhos, programa):
    lara = registrar(cliente, cabecalhos)
    registrar(cliente, cabecalhos, usuario="admin", pessoa_id="pe-caio")

    lista = cliente.get(REDE, params={"pessoa_id": "pe-lara"}, headers=como(cabecalhos, "admin")).json()

    assert [r["id"] for r in lista] == [lara["id"]]


# --- Trilha de auditoria ----------------------------------------------------------------


def test_registro_consulta_e_retorno_vao_para_a_trilha_sem_conteudo(cliente, cabecalhos, programa):
    encaminhamento = registrar(cliente, cabecalhos)
    cliente.get(REDE, headers=como(cabecalhos))  # lista: sem evento
    cliente.get(f"{REDE}/{encaminhamento['id']}", headers=como(cabecalhos, "ana"))
    cliente.post(
        f"{REDE}/{encaminhamento['id']}/retorno",
        json={"data": HOJE.isoformat(), "relato": "Retorno recebido."},
        headers=como(cabecalhos),
    )

    registrado = eventos(programa, "rede_registrada")
    consultado = eventos(programa, "consulta_rede")
    retornado = eventos(programa, "retorno_rede_registrado")
    assert [(e.usuario_id, e.alvo_id) for e in registrado] == [("patricia", encaminhamento["id"])]
    assert [(e.usuario_id, e.alvo_id) for e in consultado] == [("ana", encaminhamento["id"])]
    assert [(e.usuario_id, e.alvo_id) for e in retornado] == [("patricia", encaminhamento["id"])]
    for evento in registrado + consultado + retornado:
        assert evento.alvo_tipo == "registro_rede"
        assert evento.descricao == "Registro da rede de proteção · Semear"
        assert evento.detalhes == {"programa_id": "p-1"}


def test_acoes_da_rede_tem_rotulo_na_tela_de_auditoria():
    from Financeiro.auditoria import rotulo

    for acao in ("rede_registrada", "consulta_rede", "retorno_rede_registrado"):
        assert rotulo(acao, "gestao") != acao


# --- Trajetória da pessoa ------------------------------------------------------------


def trajetoria_da_rede(cliente, cabecalhos, usuario):
    resposta = cliente.get("/gestao/pessoas/pe-lara/trajetoria", headers=como(cabecalhos, usuario))
    assert resposta.status_code == 200, resposta.text
    return [e for e in resposta.json() if e["tipo"] == "rede"]


def test_trajetoria_mostra_o_conteudo_a_quem_acompanha_a_rede(cliente, cabecalhos, programa):
    encaminhamento = registrar(cliente, cabecalhos)

    (evento,) = trajetoria_da_rede(cliente, cabecalhos, "patricia")

    assert evento["titulo"] == "Rede de proteção: encaminhamento"
    assert "Aguardando retorno" in evento["descricao"]
    assert "Solicitar retorno da equipe de referência." in evento["descricao"]
    assert evento["registro_rede_id"] == encaminhamento["id"]


def test_trajetoria_mostra_so_que_houve_acompanhamento_ao_educador(cliente, cabecalhos, programa):
    encaminhamento = registrar(cliente, cabecalhos)
    cliente.post(
        f"{REDE}/{encaminhamento['id']}/retorno",
        json={"data": HOJE.isoformat(), "relato": "CRAS confirmou."},
        headers=como(cabecalhos),
    )

    eventos_da_rede = trajetoria_da_rede(cliente, cabecalhos, "jessica")

    assert {e["descricao"] for e in eventos_da_rede} == {
        "Acompanhamento registrado pela equipe técnica.",
        "Retorno da rede registrado pela equipe técnica.",
    }
    assert all(e["registro_rede_id"] is None for e in eventos_da_rede)


def test_trajetoria_esconde_da_coordenacao_o_sigilo_reforcado(cliente, cabecalhos, programa):
    tecnico = registrar(cliente, cabecalhos)
    cliente.post(REDE, json=violacao(), headers=como(cabecalhos))

    por_id = {e["registro_rede_id"]: e for e in trajetoria_da_rede(cliente, cabecalhos, "ana")}

    assert set(por_id) == {tecnico["id"], None}
    assert por_id[None]["titulo"] == "Rede de proteção: proteção de direitos"
    assert por_id[None]["descricao"] == "Acompanhamento registrado pela equipe técnica."
