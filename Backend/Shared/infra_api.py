import os

import boto3
import psycopg
from botocore.client import Config
from fastapi import APIRouter, HTTPException
from .storage import get_r2_config

# Sem rota de upload aqui: o antigo POST /files aceitava arquivo sem login no mesmo
# bucket dos comprovantes. Comprovantes entram só pelas rotas do Financeiro, com sessão.

APP_NAME = os.getenv("APP_NAME", "Pratica-em-ES-MDCA")

router = APIRouter()

def get_conn():
    return psycopg.connect(os.environ["DATABASE_URL"], connect_timeout=10)


def get_r2_client():
    config = get_r2_config()
    client = boto3.client(
        "s3",
        endpoint_url=f"https://{config.account_id}.r2.cloudflarestorage.com",
        aws_access_key_id=config.access_key_id,
        aws_secret_access_key=config.secret_access_key,
        config=Config(signature_version="s3v4", connect_timeout=5, read_timeout=10, retries={"max_attempts": 1}),
        region_name="auto",
    )
    return client, config


def preparar_banco():
    with get_conn() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                CREATE TABLE IF NOT EXISTS app_metadata (
                    chave TEXT PRIMARY KEY,
                    valor TEXT NOT NULL,
                    criado_em TIMESTAMP NOT NULL DEFAULT now()
                )
                """
            )
            cur.execute(
                """
                INSERT INTO app_metadata (chave, valor)
                VALUES ('app_name', %s)
                ON CONFLICT (chave) DO UPDATE SET valor = EXCLUDED.valor
                """,
                (APP_NAME,),
            )
        conn.commit()


@router.get("/")
def raiz():
    return {"status": "ok", "app": APP_NAME}


@router.get("/health")
def health():
    return {"status": "ok"}


@router.get("/db/health")
def db_health():
    try:
        with get_conn() as conn:
            with conn.cursor() as cur:
                cur.execute("SELECT 1")
                resultado = cur.fetchone()
    except Exception as erro:
        raise HTTPException(status_code=503, detail="Banco de dados indisponível") from erro

    return {"status": "ok", "database": "connected", "result": resultado[0]}


@router.get("/storage/health")
def storage_health():
    try:
        client, config = get_r2_client()
        client.head_bucket(Bucket=config.bucket_name)
    except Exception as erro:
        raise HTTPException(status_code=503, detail="R2 indisponível") from erro

    return {"status": "ok", "storage": "connected", "bucket": config.bucket_name}
