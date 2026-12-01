# Abre o app em modo de desenvolvimento usando o motor Python próprio (o mesmo do app instalado),
# para testar a instalação da primeira abertura sem gerar o instalador.
$env:CLIPCRAFT_USE_RUNTIME = '1'
npm run dev
