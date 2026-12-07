# ClipCraft

App de desktop para tirar **cortes de vídeos e lives a partir de um contexto que você escreve**, como "carros batendo", "gols" ou "reações exageradas". **Tudo roda no seu computador**, sem conta e sem chave de API: a IA de visão (via Ollama) olha os frames (e o áudio transcrito), escolhe os trechos que combinam e o **ffmpeg** renderiza cada clipe seguindo o **template** que você definiu: formato, enquadramento, legendas e textos fixos.

Inspirado no [PeakCut](https://github.com/haziqahmedqasmi/peakcut), mas mais simples e com dois focos: **você define o que procurar** e **você define como o vídeo sai**.

## O que ele faz

- **Tudo vira Short (1080×1920), em 4 estilos** inspirados nos Shorts mais vistos de cada formato (veja [docs/formatos.md](docs/formatos.md)):
  - **Tela cheia:** a gameplay ocupa a tela toda (preenchendo ou inteira com fundo desfocado).
  - **Live + gameplay:** do mesmo vídeo da live, a câmera do streamer vai para cima e o jogo para baixo, com o nome do streamer numa etiqueta e a fala em legenda na divisória. A câmera é achada sozinha em cada corte, em qualquer canto (a IA aponta e as bordas são ajustadas pelos pixels); trecho sem câmera sai em tela cheia. Também dá para marcar à mão.
  - **Comparação:** dois vídeos empilhados (ex.: GTA 5 × GTA 6) com selo **VS** e o nome de cada lado. A IA procura o mesmo tipo de momento ("andando de carro") nos dois e junta os mais parecidos.
  - **Ranking:** os melhores momentos num Short só, com a lista numerada no topo revelada do último ao 1º lugar. A IA dá nome a cada momento.
- **Textos que prendem:** título de abertura (a IA escreve, ou você), pergunta no final e @ do canal discreto.
- **Legendas bonitas em um clique:** 7 estilos prontos (Viral, Impacto, Faixa, Quadrinhos, Elegante, Amigável, Clássico) com fontes do Google (Poppins, Anton, Bebas Neue, Bangers, Archivo Black, Lilita One), baixadas sozinhas. A prévia usa a mesma fonte do vídeo.
- **Fácil para quem nunca usou:** tour guiado na primeira abertura, página de **Dúvidas** com um assistente que responde com base no guia do app (usa a IA que já está instalada) e explicação de qual modelo usar, com recomendação pela sua placa de vídeo.
- **Instrução de edição (um pedido só para aquele corte):** escreva, por exemplo, "primeiro o vídeo de cima toca e o de baixo fica parado; depois o contrário". A IA traduz o pedido em ações que o editor sabe fazer e mostra **Entendi: …** antes de gerar. Hoje ela sabe: um vídeo de cada vez na comparação (o lado parado fica escurecido), câmera lenta ou acelerado, congelar o final e escolher o som (sem som, de cima, de baixo ou dos dois). O que ela não sabe fazer aparece como aviso em vez de sair errado.
- **Novo corte em 4 passos:** estilo do Short, vídeo(s) (link ou arquivo, dá para arrastar), o que procurar e extras: **música de fundo** (repete até o fim, com volume) e **narração** (a IA escreve olhando o clipe, ou você escreve).
- **Narração com voz local (Piper):** vozes em português e inglês, com botão para ouvir, tom (empolgado, informativo, engraçado, dramático) e velocidade. A legenda mostra exatamente o texto narrado.
- **Fila ao vivo:** cada job mostra as etapas (vídeo → áudio → frames → IA → render), o progresso e os registros.
- **Galeria de clipes:** miniatura, nota de 0 a 10, o motivo que a IA deu, player e "mostrar na pasta".
- **Lives:** grava uma live em blocos de N minutos; cada bloco fechado vira um corte automático enquanto a live continua.
- **Editor de templates com prévia no celular:** escolha o estilo e personalize em abas: Estilo, Legenda (fonte, cores, tamanho, posição — inclusive na divisória —, palavra destacada que salta), Títulos (abertura e pergunta final), Narração, Canal (@ com cor e fundo) e Duração. Dá para ver a prévia com a imagem de um vídeo seu.
- **Configurar (instalação guiada):** um botão "Instalar tudo" ou passo a passo: ffmpeg portátil, Ollama (instala e liga sozinho), modelo de visão (Qwen3-VL 2B/4B/8B ou Gemma 3, com tamanho e recomendação; clicou, baixou e já está em uso) e modelo do Whisper. Tem botão para testar se a IA enxerga uma imagem.
- **Interface responsiva:** barra lateral completa em tela grande, só ícones em tela média e navegação inferior em janela estreita.

## Para quem só quer usar (instalador)

Rode `ClipCraft Setup 0.2.0.exe` (gerado com `npm run dist`). Não precisa instalar Python nem nada antes:
- se o Windows não tiver o **Microsoft Visual C++ Redistributable**, o instalador instala (oficial, da Microsoft);
- na **primeira abertura** o app baixa um Python próprio (~22 MB) e instala as bibliotecas (cerca de 1,2 GB, de 3 a 15 minutos conforme a internet), mostrando o progresso. Isso acontece uma vez só; depois abre direto;
- na tela **Ajustes** o app baixa o resto com um clique: editor de vídeo (ffmpeg), motor de IA (Ollama), modelos e fontes.

Precisa de Windows 10 ou 11 (64 bits) e internet na primeira vez. Os dados ficam em `%APPDATA%\ClipCraft\data`.

## Requisitos (para desenvolver)

| O quê | Como instalar (Windows) |
| --- | --- |
| Node.js 20+ | `winget install OpenJS.NodeJS.LTS` |
| Python 3.10+ | `winget install Python.Python.3.12` |
| ffmpeg, Ollama e modelos | **Nada a fazer:** o app baixa e instala pela tela Configurar |
| Espaço em disco | ~2 a 7 GB, conforme o modelo de visão escolhido |
| Placa de vídeo (opcional) | Recomendada para o Qwen3-VL 8B (8 GB de VRAM); sem ela, use o 2B |

## Primeira instalação

```powershell
git clone <este repositório> C:\clipcraft
cd C:\clipcraft

# Motor Python (o Electron usa este .venv automaticamente)
python -m venv .venv
.venv\Scripts\pip install -r requirements.txt

# Interface
npm install
```

## Rodar

```powershell
npm run dev
```

Isso abre a janela do app, que **inicia o backend Python sozinho**. Na primeira vez ele abre na tela **Configurar**: clique em **Instalar tudo** (ou escolha cada item) e espere os downloads.

Outros comandos:

| Comando | Para quê |
| --- | --- |
| `npm run build` | Gera a versão de produção em `out/` |
| `npm start` | Abre a versão de produção já gerada |
| `npm run typecheck` | Checa os tipos TypeScript |
| `npm run dist` | Gera o instalador Windows em `dist/` (com o VC++ Redistributable e o Python que se instala na 1ª abertura) |
| `scripts\dev-runtime.ps1` | Abre em desenvolvimento usando o Python próprio do app (testa a instalação da 1ª abertura) |
| `.venv\Scripts\python tests\test_instructions.py` | Instrução de edição: pedidos livres viram o plano certo |
| `.venv\Scripts\python tests\test_e2e.py` | Teste de ponta a ponta com uma IA falsa (sem chave, sem internet) |
| `.venv\Scripts\python tests\test_pipeline.py` | Teste rápido de frames e render |

Para usar outro Python, defina `CLIPCRAFT_PYTHON` com o caminho do executável antes de abrir o app.

## Como funciona

```
┌──────────────── Electron ────────────────┐        ┌────────── Python (clipcraft) ──────────┐
│ main: inicia o backend em porta livre    │ spawn  │ server/app.py   FastAPI em 127.0.0.1   │
│       com token aleatório, diálogos,     │        │ setup_manager   instala ffmpeg/Ollama, │
│       abrir pasta                        │        │                 baixa modelos          │
│                                          ├───────▶│ server/jobs.py  fila (1 job por vez)   │
│                                          │        │                 + gravação de lives    │
│ renderer: React + Tailwind               │ HTTP + │ pipeline.py     download → Whisper →   │
│       telas, fila ao vivo, galeria       │◀──────▶│                 frames → IA → ffmpeg   │
└──────────────────────────────────────────┘   WS   └────────────────────────────────────────┘
```

1. **Vídeo:** `yt-dlp` baixa o link, ou o arquivo local é usado direto.
2. **Áudio:** o Whisper roda no seu PC (o modelo é baixado no primeiro uso) e gera o texto com o tempo de cada palavra.
3. **Frames:** o ffmpeg tira um frame a cada N segundos e agrupa em janelas (ex.: 10 s, avançando 5 s).
4. **IA:** cada janela (3 frames + o que foi falado) vai para o modelo de visão no Ollama local, junto com o seu contexto. Ela responde se é relevante, uma nota e o início e fim sugeridos.
5. **Cortes:** trechos vizinhos são unidos, filtrados pela nota mínima e ordenados; ficam os N melhores.
6. **Narração (opcional):** o modelo de visão escreve a fala olhando o clipe, o Piper gera a voz e o Whisper marca o tempo de cada palavra para a legenda.
7. **Render:** o ffmpeg monta o Short no estilo do template (recortes, empilhamento, divisória, etiquetas, @ do canal, legendas) e mistura o áudio (som original, narração e música em loop).

Lives: `streamlink` → `ffmpeg -f segment` grava blocos `.ts`; cada bloco fechado entra na fila como um job normal.

## Estrutura

```
src/
  main/index.ts            processo principal do Electron (inicia/encerra o Python)
  preload/index.ts         ponte segura entre a janela e o sistema
  renderer/src/
    App.tsx                layout responsivo e navegação
    Boot.tsx               tela de "ligando o motor" e erros de inicialização
    lib/api.ts             tipos e cliente da API
    lib/store.tsx          estado global + WebSocket de eventos
    components/            UI básica e pré-visualização de template
    pages/                 Novo corte, Fila, Clipes, Lives, Templates, Ajustes
clipcraft/
  server/                  API local (FastAPI), fila de jobs, eventos
  pipeline.py              orquestra o corte
  setup_manager.py         instalação guiada (ffmpeg, Ollama, modelos, Whisper)
  analyzer.py              conversa com o modelo de visão (Ollama, API compatível com OpenAI)
  transcriber.py           Whisper
  captions.py              gera legendas ASS (palavra por palavra ou linha)
  clip_generator.py        monta o Short no ffmpeg: 4 estilos, narração e música
  overlays.py              tudo o que vai por cima do vídeo (ASS): nomes, VS, títulos, ranking, @ e legenda
  fonts.py                 fontes do Google baixadas para data/fonts (legenda e textos)
  helpdesk.py              guia de ajuda (help/ajuda.md) e respostas do assistente de dúvidas
  narrator.py              narração com voz local (Piper TTS)
  template.py              formato dos templates (estilo, legenda, canal, narração)
  live_recorder.py         gravação de lives em blocos
  settings.py              ajustes salvos em data/settings.json
  cli.py                   uso por linha de comando (opcional)
templates/                 templates de exemplo (copiados para data/templates)
tests/                     testes locais
```

## YouTube pedindo "confirme que você não é um robô"

O YouTube às vezes bloqueia downloads automáticos e só libera com uma conta logada. Para resolver sem sair do app:

1. Em **Configurar > Conta do YouTube**, clique em **Entrar no YouTube** (ou no botão que aparece no próprio corte que falhou).
2. Abre uma janela do **Chrome ou Edge** com um perfil só do ClipCraft (separado do seu navegador normal; o Google não aceita login dentro de janelas de apps). Faça login nela: ela fecha sozinha e o app guarda a sessão em `data/cookies/youtube.txt`.
3. O corte é repetido automaticamente. Lives do YouTube também passam a usar essa sessão.

Alternativa: na mesma tela, escolher um navegador (Firefox, Chrome, Edge…) para o app ler o login dele. Use de preferência uma conta secundária. O app também ativa sozinho um "motor JavaScript" (Deno, Node ou o próprio Electron), que o YouTube passou a exigir.

## Onde ficam os dados

Em desenvolvimento, tudo fica em `data/` na raiz do projeto (ignorado pelo Git): `settings.json`, `bin/` (ffmpeg portátil, se instalado pelo app), `templates/`, `jobs.json` e `output/<job>/clips/`. No app instalado, fica na pasta de dados do usuário do Electron. A pasta dos clipes pode ser trocada em **Ajustes**.

## Segurança

- O backend escuta só em `127.0.0.1`, numa porta aleatória, e exige um token gerado a cada abertura do app.
- Nenhum frame, áudio ou vídeo sai do computador: a IA e a transcrição rodam localmente.
- Para usar outro servidor compatível com a API da OpenAI (avançado), preencha `base_url`, `api_key` e `vision_model` em `data/settings.json`.

## Uso responsável

Corte vídeos seus ou que você tem permissão para usar, e respeite os termos dos sites de onde baixa e onde posta.

## Licença

MIT
