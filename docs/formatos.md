# Formatos de Short: o que os canais grandes fazem

Base dos templates de exemplo do ClipCraft. Analisamos 16 Shorts de três formatos (nov/2026); os
números de visualização são os da data da análise. Os vídeos ficam só em `analises/`, que não vai
para o Git e serve apenas para medir o estilo.

## 1. Comparação (um vídeo em cima, outro embaixo)

| Referência | Visualizações | O que faz |
|---|---|---|
| GTA 6 vs GTA 5: 12 Years of Graphics Evolution | 10 mi | Capa "GTA 6 VS GTA 5" no 1º segundo; mostra um lado e depois o outro, com a mesma cena |
| Messi VS Neymar VS Ronaldinho VS Camavinga | 8 mi | Placar fixo no topo com rostos e marcas ✗/✓ |
| GTA 6 vs GTA 5 Train vs Tank | 21 mil | Abre com a tela dividida; ano em amarelo com contorno; pergunta "Guess the realistic one" |
| GTA 6 VS GTA 5 (2013 vs 2026) | 1,5 mil | Ano no canto de cada metade, colorido (verde/amarelo), sem caixa; linha fina; "BIGGEST UPGRADE?" no fim |
| GTA 6 vs GTA 5 Side by Side 4K | 5,5 mil | "VS" grande no meio da divisória; logo de cada jogo no canto |

**Aplicado no template `comparacao`:**
- Nome de cada lado no canto direito, como texto colorido com contorno (verde em cima, amarelo embaixo).
- Selo "VS" fixo na divisória, levemente inclinado, com contorno vermelho.
- Linha fina (4 px).
- Título de abertura nos primeiros 2,5 s. A IA usa os nomes dos lados (ex.: "RONALDINHO VS NEYMAR: QUEM É MAIS GÊNIO?").
- Pergunta no final ("QUAL FOI MELHOR? COMENTA").

## 2. Ranking (top N num Short só)

| Referência | Visualizações | O que faz |
|---|---|---|
| Ranking best PEAK gaming moments | 4,6 mi | Título de 2 linhas com palavras coloridas; lista 1–5 sobre o gameplay; revela do 5 ao 1; item atual aceso, anteriores apagados |
| Ranking the best funny moments… (part 12) | 356 mil | Mesmo molde; fundo com o vídeo desfocado e o vídeo no meio |
| Ranking the craziest gaming moments | 24 mil | Mesmo molde |

**Aplicado no estilo novo `ranking`:**
- Título com `*palavra*` em destaque.
- Lista numerada (1 ouro, 2 prata, 3 bronze), revelada do último ao 1º.
- O item atual pisca na cor de destaque e os já mostrados ficam apagados.
- Vídeo grande abaixo da lista, sobre o próprio vídeo desfocado.
- A IA dá a cada momento um nome curto.
- Pergunta no final ("CONCORDA COM O TOP 1?").

## 3. Live + gameplay (câmera do streamer em cima)

| Referência | Visualizações | O que faz |
|---|---|---|
| How Long Did Streamers Last on GTA 6? | 1,7 mi | Câmera em ~40% de cima; uma palavra por vez, grande, branca com contorno, na divisória; nome do streamer numa etiqueta colorida pequena |
| Kai Cenat Reacts To The Funniest XQC Impression | 874 mil | Duas câmeras empilhadas; legenda curta na divisória |
| xQc reacts to Kai Cenat… | 190 mil | Logo da plataforma + nome no pé da câmera; título em caixa branca com texto preto no início |

**Aplicado no template `live_gameplay`:**
- Câmera em 42% da altura, sem linha divisória.
- Nome do streamer numa etiqueta roxa no pé da câmera; dá para trocar o nome em cada corte.
- Legenda de poucas palavras na divisória: a palavra falada salta e fica amarela.
- Título de abertura em caixa branca.

## Em todos os estilos
- O @ do canal fica pequeno e discreto, sem fundo e semitransparente: os canais grandes não disputam atenção com o vídeo.
- Textos importantes começam abaixo de 110 px do topo, onde o YouTube põe os ícones.
- Emojis não aparecem no vídeo, porque o renderizador de legendas não tem fonte colorida; a IA não os usa.
