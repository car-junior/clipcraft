# ClipCraft

Versao simplificada e focada do conceito do [PeakCut](https://github.com/haziqahmedqasmi/peakcut): baixe videos/lives, diga o contexto do que voce quer extrair e deixe a IA encontrar os melhores momentos, aplicando um template de video com ffmpeg.

## O que faz

- **Download de lives/videos** via `yt-dlp` (YouTube, Twitch, Kick, etc.).
- **Extracao de frames** a intervalos regulares usando `ffmpeg`.
- **Analise de contexto** com modelo de visao: voce diz o que quer (ex: "carros batendo", "gol de bicycle", "reacao de susto") e a IA analisa os frames para encontrar os trechos relevantes.
- **Corte inteligente**: une janelas proximas e gera clipes com inicio/fim ajustados.
- **Templates de video**: defina formato (9:16, 1:1...), overlays, legendas, filtros extras e mais.
- **Renderizacao com ffmpeg**: saida pronta para Shorts, Reels, TikTok, etc.

## Requisitos

- Python 3.10+
- ffmpeg e ffprobe instalados e no PATH
- Chave de API de um servico compativel com OpenAI (OpenAI, OpenRouter, Groq, etc.)

Instalacao no Windows:

```powershell
winget install Gyan.FFmpeg
```

No Mac:

```bash
brew install ffmpeg
```

No Linux:

```bash
sudo apt install ffmpeg
```

## Instalacao

```bash
cd E:\autocreatedark
python -m venv .venv
.venv\Scripts\activate  # Windows
# source .venv/bin/activate  # Mac/Linux
pip install -r requirements.txt
```

Copie `.env.example` para `.env` e coloque sua chave:

```bash
cp .env.example .env
```

Edite `.env`:

```env
OPENAI_API_KEY=sua-chave-aqui
VISION_MODEL=gpt-4o-mini
```

Para usar outro provedor compativel com OpenAI (OpenRouter, Groq, etc.):

```env
OPENAI_BASE_URL=https://api.openrouter.ai/api/v1
OPENAI_API_KEY=sua-chave-aqui
VISION_MODEL=google/gemini-flash-1.5
```

## Uso

### Criar um template

```bash
python -m clipcraft.cli init-template meu_template --format 9:16
```

Edita o arquivo `templates/meu_template.json` conforme necessario.

### Gerar clipes a partir de uma URL

```bash
python -m clipcraft.cli clip "https://www.youtube.com/watch?v=..." \
  --context "carros batendo" \
  --template templates/vertical_short.json \
  --top-k 3
```

### Usar um arquivo de video local

```bash
python -m clipcraft.cli clip "caminho/para/video.mp4" \
  --context "gol de bicycle" \
  --template templates/vertical_short.json \
  --top-k 5 \
  --interval 1.0 \
  --window 8.0
```

### Parametros uteis

| Parametro | Padrao | Descricao |
|-----------|--------|-----------|
| `--context` | obrigatorio | O que voce quer extrair do video |
| `--template` | obrigatorio | Caminho do JSON de template |
| `--output-dir` | `./output` | Pasta de saida |
| `--interval` | `2.0` | Segundos entre frames extraidos |
| `--window` | `10.0` | Tamanho da janela analisada pela IA |
| `--stride` | `5.0` | Avanco entre janelas |
| `--top-k` | `5` | Maximo de clipes a gerar |
| `--score-threshold` | `6.0` | Nota minima (0-10) para gerar clipe |
| `--model` | `gpt-4o-mini` | Modelo de visao |
| `--keep-frames` | - | Mantem frames apos gerar clipes |

## Estrutura do template

Veja exemplos em `templates/`. Principais campos:

```json
{
  "name": "vertical_short",
  "output": {
    "width": 1080,
    "height": 1920,
    "fps": 30,
    "video_codec": "libx264",
    "audio_codec": "aac",
    "preset": "fast",
    "crf": 23
  },
  "captions": {
    "enabled": false,
    "font_size": 56,
    "font_color": "white",
    "outline_color": "black",
    "outline_width": 4,
    "position": "bottom"
  },
  "overlays": [
    {
      "type": "text",
      "text": "@seu_canal",
      "x": "w-text_w-40",
      "y": "40",
      "start": 0
    }
  ],
  "fit_with_padding": true,
  "min_clip_duration": 5,
  "max_clip_duration": 60
}
```

## Como funciona

1. O video e baixado (se for URL) ou carregado do disco.
2. `ffmpeg` extrai frames a cada N segundos.
3. Os frames sao agrupados em janelas de tempo.
4. Cada janela e enviada para o modelo de visao junto com o contexto do usuario.
5. A IA responde se aquela janela e relevante, com score e sugestao de inicio/fim.
6. Janelas proximas sao unidas e os melhores clipes sao renderizados com o template.

## Limitacoes da versao simples

- Nao transcreve audio automaticamente (a analise e visual).
- Legendas queimadas sao basicas (placeholder; para legendas reais, use uma etapa de transcriacao).
- Nao faz upload automatico para redes sociais.
- Nao grava lives em tempo real (apenas baixa URLs de live ja publicadas).

## Licenca

MIT
