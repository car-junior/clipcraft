# Ajuda do ClipCraft

## O que o ClipCraft faz
O ClipCraft transforma vídeos e lives em Shorts (vídeos verticais de 1080×1920) sozinho. Você manda o vídeo (link ou arquivo), escreve o que procura (por exemplo "carros batendo" ou "a hora que ele conta do acidente"), e a IA, que roda no seu computador, assiste ao vídeo, acha os melhores momentos e monta os Shorts no estilo que você escolheu, com legenda, título e música. Tudo é local: não precisa de conta, chave nem internet depois de instalado (só para baixar vídeos do YouTube, Twitch etc.).

## Primeiro uso: o que instalar
Abra **Ajustes** e clique em **Instalar tudo**. O app baixa sozinho:
1. **ffmpeg**: a ferramenta que corta e monta os vídeos.
2. **Ollama**: o motor que roda a IA no seu computador.
3. **Modelo de visão**: a IA que olha as imagens do vídeo (recomendado: Qwen3-VL 8B).
4. **Whisper**: a IA que ouve o vídeo e escreve a legenda.
A primeira instalação pode levar alguns minutos, porque os modelos têm alguns GB. Depois disso, tudo funciona sem internet.

## Qual modelo de visão escolher e por quê
O modelo de visão é quem "assiste" ao vídeo e decide quais trechos combinam com o seu pedido. Quanto maior, mais ele acerta, mas também mais memória e tempo ele usa.
- **Qwen3-VL 8B (recomendado):** o que mais acerta. Ideal com placa de vídeo de 8 GB ou mais. Use para cortes certeiros.
- **Qwen3-VL 4B:** equilíbrio entre velocidade e acerto. Placa de vídeo de 6 GB ou mais.
- **Qwen3-VL 2B:** o mais leve e rápido. Bom para PCs sem placa de vídeo dedicada, mas erra mais.
- **Gemma 3 4B:** segunda opção, do Google, caso o Qwen não vá bem no seu tipo de vídeo.
Se o computador ficar lento ou travar, troque para um modelo menor em **Ajustes**. Os modelos de texto (como o qwen3:4b) servem para ler a transcrição e escrever títulos e respostas; o app escolhe sozinho.

## Qual modelo de áudio (Whisper) escolher
O Whisper ouve o vídeo e transforma a fala em texto. Esse texto vira legenda e também ajuda a achar momentos pelo que é falado.
- **Base (recomendado):** rápido e bom para legendas.
- **Tiny:** muito rápido, erra mais.
- **Small / Medium / Turbo:** mais precisos e mais lentos. Use com placa de vídeo.
Se a legenda sair com muitas palavras erradas, escolha um modelo maior ou defina o idioma da fala em **Ajustes**.

## Como fazer um corte (passo a passo)
1. Vá em **Novo corte**.
2. **Escolha o estilo** do Short (tela cheia, live + gameplay, comparação ou ranking).
3. **Mande o vídeo**: cole um link (YouTube, Twitch, Kick, X…) ou arraste um arquivo do computador.
4. **Diga o que a IA deve procurar.** Descreva o MOMENTO, não o pedido. Bom: "carro capotando depois de bater". Fraco: "faz um corte legal".
5. Se quiser, adicione **música de fundo**, um **título** e a **narração**.
6. Clique em **Gerar Shorts** e acompanhe em **Meus cortes**. Os vídeos aparecem em **Vídeos prontos**.

## Como baixar um vídeo do YouTube
Basta colar o link no Novo corte: o app baixa sozinho. Se aparecer "Sign in to confirm you're not a bot", o YouTube pediu login. Clique em **Entrar no YouTube** (em **Meus cortes** ou em **Ajustes**): abre o seu Chrome ou Edge, você faz login normalmente e o app passa a baixar usando essa sessão. O app nunca vê nem guarda sua senha.

## Como cortar uma live ao vivo
Abra **Lives**, cole o link da live (Twitch, YouTube, Kick), escreva o que procurar, escolha o estilo e de quanto em quanto tempo gerar cortes. O app grava a live em partes e, a cada parte, procura os momentos e gera os cortes enquanto a live ainda está rolando. Clique em **Parar** para encerrar. Para uma live que já terminou (VOD), use o Novo corte com o link do vídeo.

## Como escrever o que a IA deve procurar
- Descreva o que **aparece** ("jogador driblando um adversário", "carro batendo num poste") ou o que é **falado** ("ele conta como perdeu o dedo").
- Seja específico. "Gol de bicicleta" acha melhor que "momento legal".
- A IA não reconhece rostos pelo nome: escreva a ação, não quem faz.
- Em **Como a IA deve procurar**, o modo **Automático** decide sozinho entre fala e imagem. Escolha "Pelo que é falado" para podcasts e conversas, e "Pelo que aparece" para gameplay e esportes.
- Achou poucos cortes? Em **Opções avançadas**, escolha "Aceita mais" em "Quão exigente a IA deve ser", ou use o botão **Aceitar trechos menos certeiros** em **Meus cortes**.

## Instrução de edição (um pedido só para este corte)
No passo 4 do **Novo corte**, o campo **Instrução de edição** aceita um pedido em texto livre que vale só para aquele corte, além do estilo escolhido. A IA traduz o pedido nas ações que o editor sabe fazer e mostra **Entendi: …** antes de você gerar. Hoje ela sabe:
- **Comparação, um de cada vez:** "primeiro o vídeo de cima toca e o de baixo fica parado; depois o contrário". O lado parado fica escurecido.
- **Velocidade:** câmera lenta ou acelerado.
- **Congelar o final:** a última imagem fica parada por alguns segundos.
- **Som:** sem o som original, ou o som de cima, de baixo ou dos dois vídeos.
O que ela ainda não sabe fazer aparece como aviso ("Ainda não sei fazer: …"), e o resto do corte segue normal.

## Os quatro estilos de Short
- **Tela cheia:** o vídeo ocupa a tela toda. Ótimo para gameplay com narração e legenda.
- **Live + gameplay:** do mesmo vídeo da live, a câmera do streamer vai para cima e o jogo para baixo. O app **acha a câmera sozinho em cada corte**, em qualquer canto da tela, porque cada streamer põe num lugar. Trecho sem câmera (live IRL, só o jogo) sai em tela cheia. Se preferir marcar à mão, desligue "Achar a câmera do streamer sozinho" em **Meus estilos** e arraste o quadrado (ou clique em **Achar a câmera para mim**).
- **Comparação:** dois vídeos, um em cima e outro embaixo, com selo VS. A IA acha o mesmo tipo de momento nos dois e junta os mais parecidos. Dê um nome para cada lado.
- **Ranking:** os melhores momentos num Short só, com a lista numerada no topo, revelada do último ao 1º lugar. Escolha quantos momentos (3 a 5 é o mais comum).

## Meus estilos: como deixar o Short do seu jeito
Em **Meus estilos**, cada estilo é a "forma" do Short. As abas são:
- **Estilo:** tipo de Short, câmera, nomes, selo VS, divisória.
- **Legenda:** escolha um **estilo pronto** (Viral, Impacto, Faixa, Quadrinhos, Elegante, Amigável, Clássico) com um clique. Depois ajuste fonte, cores, tamanho e posição, se quiser.
- **Títulos:** título de abertura (a IA escreve ou você) e pergunta no final para gerar comentários.
- **Narração:** uma voz gerada no seu PC fala por cima do clipe.
- **Canal:** o @ do seu canal, discreto, no topo ou embaixo.
- **Duração:** tempo mínimo e máximo de cada Short.
A prévia ao lado mostra como vai ficar. Use **Usar um vídeo meu** para ver com uma imagem real.

## Legendas e fontes
As fontes do Google (Poppins, Anton, Bebas Neue, Bangers, Archivo Black, Lilita One) são baixadas sozinhas e são livres para uso comercial. A mesma fonte é usada na legenda, nos títulos, nos nomes e no ranking. "Palavra destacada" pinta a palavra que está sendo falada. "Poucas palavras" mostra uma linha curta por vez, como nos clipes de live. Use "Faixa atrás do texto" quando o vídeo for muito claro.

## Idioma da legenda
Por padrão a legenda sai **no idioma que é falado no vídeo** (o Whisper detecta sozinho). Em **Meus estilos** → aba Legenda → **Idioma da legenda** dá para escolher Português, Inglês ou Espanhol: a IA traduz cada frase e mantém o tempo da fala. Se o idioma detectado vier errado (por exemplo, numa live com muito barulho), fixe o idioma em **Ajustes** → Idioma da fala. Com a narração por voz ligada, a legenda mostra o que a voz fala, no idioma da voz.

## Música e narração
- **Música:** no Novo corte, em Extras, escolha um mp3 ou wav. Ela se repete até o fim do Short e some suavemente no final. Ajuste o volume.
- **Narração:** ligue no estilo (**Meus estilos** → aba Narração), escolha a voz e o tom. A IA escreve o texto olhando o clipe, ou você escreve o seu no Novo corte. A legenda passa a mostrar a narração.

## Onde ficam os vídeos prontos
Em **Vídeos prontos** você assiste, pega o arquivo (**Pegar o arquivo**) ou apaga cada Short. Use as setas ← → para passar de um para outro. A pasta dos arquivos pode ser trocada em **Ajustes** → Pasta dos clipes.

## O computador ficou lento ou travou
A IA local usa bastante memória. Dicas:
- Um vídeo é feito por vez (o app já faz isso).
- Use um modelo de visão menor (Qwen3-VL 4B ou 2B) em **Ajustes**.
- Em **Opções avançadas**, escolha **Rápido** em "Capricho da análise": fica mais rápido e mais leve.
- Feche jogos e programas pesados enquanto o corte roda.

## Deu erro: o que fazer
- **"Nada encontrado":** descreva o momento de outro jeito (**Editar e tentar de novo**) ou clique em **Aceitar trechos menos certeiros**.
- **Erro de login do YouTube:** clique em "Entrar no YouTube e repetir".
- **"A IA não está respondendo":** confira em **Ajustes** → Motor de IA se o motor está ligado. Clique em **Ligar**, se precisar.
- **O corte começou no lugar errado:** escreva o pedido descrevendo o momento exato, ou use "Pelo que é falado" se o momento depende da fala.
- Qualquer corte com erro pode ser repetido em **Meus cortes**.
