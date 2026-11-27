# ClipCraft

App de desktop para tirar **cortes de vídeos e lives a partir de um contexto que você escreve**, como "carros batendo", "gols" ou "reações exageradas". **Tudo roda no seu computador**, sem conta e sem chave de API: a IA de visão (via Ollama) olha os frames (e o áudio transcrito), escolhe os trechos que combinam e o **ffmpeg** renderiza cada clipe seguindo o **template** que você definiu: formato, enquadramento, legendas e textos fixos.

Inspirado no [PeakCut](https://github.com/haziqahmedqasmi/peakcut), mas mais simples e com dois focos: **você define o que procurar** e **você define como o vídeo sai**.

## O que ele faz

- **Novo corte em 3 passos:** link (YouTube, Twitch VOD, Kick…) ou arquivo do PC (dá para arrastar), o que procurar e o template.
- **Fila ao vivo:** cada job mostra as etapas (vídeo → áudio → frames → IA → render), o progresso e os registros.
- **Galeria de clipes:** miniatura, nota de 0 a 10, o motivo que a IA deu, player e "mostrar na pasta".
- **Lives:** grava uma live em blocos de N minutos; cada bloco fechado vira um corte automático enquanto a live continua.
- **Editor de templates com pré-visualização:** 9:16, 4:5, 1:1 e 16:9; preencher a tela ou mostrar tudo; legendas palavra por palavra com destaque; @ do canal; filtros ffmpeg extras.
- **Configurar (instalação guiada):** um botão "Instalar tudo" ou passo a passo: ffmpeg portátil, Ollama (instala e liga sozinho), modelo de visão (Qwen3-VL 2B/4B/8B ou Gemma 3, com tamanho e recomendação; clicou, baixou e já está em uso) e modelo do Whisper. Tem botão para testar se a IA enxerga uma imagem.
- **Interface responsiva:** barra lateral completa em tela grande, só ícones em tela média e navegação inferior em janela estreita.

## Requisitos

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
| `npm run dist` | Gera o instalador Windows em `dist/` (ainda precisa de Python instalado na máquina) |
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
6. **Render:** o ffmpeg aplica o template (escala, crop ou barras, legendas ASS e textos) e gera MP4 e miniatura.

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
  clip_generator.py        render com ffmpeg + miniatura
  live_recorder.py         gravação de lives em blocos
  settings.py              ajustes salvos em data/settings.json
  cli.py                   uso por linha de comando (opcional)
templates/                 templates de exemplo (copiados para data/templates)
tests/                     testes locais
```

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
