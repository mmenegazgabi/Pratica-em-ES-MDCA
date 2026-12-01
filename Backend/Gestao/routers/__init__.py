"""Todas as rotas de Gestão num router só.

``Backend/main.py`` inclui apenas este ``router``: uma rota nova de Gestão entra
aqui, sem mexer no arquivo de entrada compartilhado com o Financeiro.
"""

from fastapi import APIRouter

from Gestao.routers.alertas import router as alertas_router
from Gestao.routers.atendimentos import router as atendimentos_router
from Gestao.routers.aprendizagem import router as aprendizagem_router
from Gestao.routers.atividades import router as atividades_router
from Gestao.routers.equipe import router as equipe_router
from Gestao.routers.importacao import router as importacao_router
from Gestao.routers.indicadores import router as indicadores_router
from Gestao.routers.pessoas import router as pessoas_router
from Gestao.routers.programas import router as programas_router
from Gestao.routers.rede import router as rede_router
from Gestao.routers.relatorios import router as relatorios_router
from Gestao.routers.turmas import router as turmas_router
from Gestao.routers.usuarios import router as usuarios_router
from Gestao.routers.visao_integrada import router as visao_integrada_router

router = APIRouter()
router.include_router(programas_router)
router.include_router(equipe_router)
router.include_router(usuarios_router)
router.include_router(pessoas_router)
router.include_router(turmas_router)
router.include_router(atividades_router)
router.include_router(alertas_router)
router.include_router(rede_router)
router.include_router(atendimentos_router)
router.include_router(aprendizagem_router)
router.include_router(importacao_router)
router.include_router(visao_integrada_router)
router.include_router(indicadores_router)
router.include_router(relatorios_router)
