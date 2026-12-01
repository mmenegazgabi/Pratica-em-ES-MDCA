const API_BASE_URL = "https://pratica-em-es-mdca-be6wbkhk3q-rj.a.run.app";

async function testarEndpoint(caminho, elementoId) {
  const elemento = document.getElementById(elementoId);
  elemento.textContent = "Verificando...";
  try {
    const resposta = await fetch(`${API_BASE_URL}${caminho}`);
    const dados = await resposta.json();
    elemento.textContent = resposta.ok
      ? `OK: ${JSON.stringify(dados)}`
      : `Erro: ${JSON.stringify(dados)}`;
  } catch (erro) {
    elemento.textContent = `Erro ao acessar ${API_BASE_URL}: ${erro.message}`;
  }
}

document
  .getElementById("btn-testar-api")
  .addEventListener("click", () => testarEndpoint("/health", "api-status"));
document
  .getElementById("btn-testar-db")
  .addEventListener("click", () => testarEndpoint("/db/health", "db-status"));
document
  .getElementById("btn-testar-storage")
  .addEventListener("click", () => testarEndpoint("/storage/health", "storage-status"));

testarEndpoint("/health", "api-status");
testarEndpoint("/db/health", "db-status");
testarEndpoint("/storage/health", "storage-status");
