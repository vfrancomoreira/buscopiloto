@echo off
chcp 65001 >nul
cd /d "%~dp0"
set LOG=resultado.txt
echo === Teste do Buscopiloto === > %LOG%

where node >nul 2>&1 || (echo FALTA: Node.js 22.12+ em https://nodejs.org >> %LOG% & goto erro)
node -v >> %LOG%
where ollama >nul 2>&1 || (echo FALTA: Ollama em https://ollama.com/download >> %LOG% & goto erro)
ollama --version >> %LOG% 2>&1

echo Instalando dependencias...
call npm ci >> %LOG% 2>&1 || goto erro
echo Rodando os testes...
call npm test >> %LOG% 2>&1 || goto erro

echo Baixando o modelo llama3.2 (cerca de 2 GB na primeira vez)...
ollama pull llama3.2 || (echo FALHOU: ollama pull llama3.2 >> %LOG% & goto erro)

if not exist .env (
  > .env echo PROVIDER=api
  >> .env echo API_MODEL=llama3.2
)
echo Iniciando o servidor em http://localhost:3000 >> %LOG%
echo.
echo Abra http://localhost:3000 no navegador. Deixe esta janela aberta.
call npm start >> %LOG% 2>&1

:erro
echo.
echo Algo deu errado ou o servidor parou. Veja o arquivo resultado.txt.
type %LOG%
pause
