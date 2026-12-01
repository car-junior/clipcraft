# Avaliação de UX/UI do ClipCraft (v0.2.0)

**Como foi feita:** app em execução, aberto no navegador embutido em 1280×800, 1264×780, 768×1024 e 375×812, mais leitura de `src/renderer/src`. Nenhum corte, download ou job de IA foi rodado, e nenhum template foi salvo.

**O que não foi visto ao vivo:** fila com job rodando, live gravando, primeira abertura com instalação pendente, tela de Boot, diálogos nativos do Electron, áudio das vozes e login do YouTube. O que o relatório diz sobre fila e live em andamento vem do código.

Outra sessão está editando a interface, então os arquivos podem ter mudado. Procure pelo nome do componente ou pelo texto citado.

## Notas

| Critério | Nota | Em uma frase |
|---|---|---|
| Intuição para leigos | **5,5** | Os passos numerados e a prévia ajudam. Atrapalham o jargão, os nomes técnicos de template e um começo no estilo mais difícil. |
| Usabilidade | **5,0** | Na janela padrão o botão principal fica no fim da página, há perda silenciosa de edição e a fila não separa "deu certo" de "não achou nada". |
| Responsividade | **6,5** | Nada quebra em 375 ou 768. O problema é a ordem e a altura do conteúdo. |
| Design visual | **7,0** | Tema escuro coerente e bons componentes base. Falta hierarquia, há texto minúsculo e bordas quase invisíveis. |
| Personalização | **5,5** | A prévia ao vivo é excelente. O editor é longo, tem um bug sério de clique e o @ do canal precisa ser repetido em cada template. |
| **Geral** | **6,0** | Boa base. P0 e P1 já mudam bastante a percepção. |

**Manter:** prévia 9:16 ao vivo, passos numerados, chips de exemplo, estados vazios com ação, botão "Entrar no YouTube e repetir" no erro e navegação inferior no celular.

---

# P0: bugs e bloqueios (fazer primeiro)

## 1. Clicar no título de um campo aciona o primeiro botão dele
- **Tela:** Templates (principalmente), e qualquer `Field` que envolva botões. **Confirmado no navegador.**
- **Erro:** `Field` (`components/ui.tsx`) é um `<label>`. O navegador repassa o clique no label ao primeiro botão interno. No template `ranking`, clicar no texto "Estilo do Short" trocou o layout para **Tela cheia**. Pelo mesmo mecanismo (não testados um a um): "Ordem", "Jeito do nome", "Lado", "Som de qual vídeo?", "Como encaixar o vídeo", "Fonte", "Jeito da legenda", "Posição", "Tom da narração". Em "Voz", o clique tocaria a primeira voz, o que pode baixar cerca de 60 MB. Passar o mouse no rótulo também acende o primeiro botão.
- **Por que atrapalha:** o template muda sozinho e o leigo não entende por quê.
- **Correção:** criar `FieldGroup` com `<div role="group" aria-labelledby={id}>` e o mesmo visual. Usar em todo campo cujo filho não seja um único `input`, `select`, `textarea` ou slider, incluindo "Onde está a câmera…" (`RegionPicker` tem botões ↖↗↙↘) e "Pasta dos clipes" em Configurar (hoje clicar no rótulo abre "Trocar pasta").

## 2. Edições de template se perdem sem aviso
- **Tela:** Templates. **Confirmado:** com o botão em "Salvar template", trocar de template e voltar descartou a mudança sem perguntar.
- **Também:** sair pelo menu desmonta a página e perde o rascunho (código). `useEffect([sel, templates])` recria o rascunho sempre que a lista é recarregada.
- **Correção:** com `dirty`, abrir um diálogo ao trocar de template ou de página: **Salvar** / **Descartar** / **Continuar editando**. Mostrar uma barra fixa no rodapé do editor, "Você tem alterações não salvas · [Desfazer] [Salvar]", e um ponto no cartão do template alterado. A navegação precisa consultar um "guard" no store antes de `go()`.

## 3. Na janela padrão, "Gerar Shorts" e a prévia ficam no fim da página
- **Tela:** Novo corte. A coluna lateral só existe a partir de `xl` (1280 px). O Electron abre com `width: 1280` **externo** (`src/main/index.ts`), então a área útil fica um pouco menor, cerca de 1264 px no Windows. Em 1264×780 a coluna caiu para baixo: a página mede 2699 px e o botão só aparece depois de rolar tudo. Em 375 px ele fica a cerca de 3300 px do topo.
- **Por que atrapalha:** some o melhor da tela, que é ver o Short mudar enquanto se escolhe. Não fica claro como terminar.
- **Correção:**
  1. Trocar `xl:grid-cols-[1fr_320px]` por `lg:grid-cols-[minmax(0,1fr)_280px]` (e `xl:` com 320px). Trocar também `xl:sticky xl:top-8 xl:self-start` por `lg:…`. Entre 1024 e 1280, reduzir a grade de estilos para 3 colunas.
  2. A coluna fixa precisa caber em 780 px de altura: prévia com `w-[min(200px,22vh)]`.
  3. Abaixo de `lg`, criar uma barra fixa no rodapé (acima do menu inferior no celular): miniatura de 36 px, texto do que falta e botão "Gerar Shorts".

## 4. "Não achei nada" aparece como sucesso
- **Tela:** Fila. Um job com zero clipes mostra o selo verde **Pronto**, cinco etapas marcadas e, em texto pequeno, "Nenhum trecho combinou com o contexto. Tente baixar a nota mínima." Há um caso assim no histórico atual.
- **Por que atrapalha:** o usuário acha que há um vídeo. A solução citada ("nota mínima") está escondida em "Opções avançadas" de outra tela, e "Repetir" nem aparece.
- **Correção:** se `status === 'done' && clips.length === 0`:
  - selo âmbar **Nada encontrado**;
  - texto: "A IA não achou esse momento no vídeo. Tente descrever o que aparece ou o que é falado, com outras palavras.";
  - botões **Editar e tentar de novo** (abre Novo corte preenchido) e **Aceitar trechos menos certeiros** (cria o job de novo com `score_threshold - 2`);
  - entrar no filtro "Com problema";
  - ajustar o toast em `store.tsx`, que hoje diz "Pronto: 0 clipe(s)" em verde.
- "Editar e tentar de novo" deve existir em **todo** job encerrado. Usar `source`, `context`, `template` e `options` num "rascunho" no store.

## 5. Erros técnicos crus
- **Tela:** Fila, toasts e Configurar. No histórico há um parágrafo em inglês do yt-dlp com `--cookies-from-browser` e links do GitHub (job antigo; o caso do login do YouTube já tem tratamento próprio). Os demais erros ainda saem como `Erro: {exc}` (`clipcraft/server/jobs.py`).
- **Correção:** função `friendlyError(raw)` que devolve `{titulo, oQueFazer, acao}`:

| Padrão no erro | Texto | Botão |
|---|---|---|
| `not a bot`, `Sign in` | O YouTube pediu para confirmar que você não é um robô. | Entrar no YouTube e repetir |
| `Unsupported URL`, `Video unavailable`, `Private` | Não consegui abrir esse link. Confira se o vídeo é público. | Trocar o link |
| `No space left`, `Errno 28` | Falta espaço no disco. | Abrir Configurar |
| falha de conexão com o Ollama, `timed out` | A IA do computador não respondeu. Feche programas pesados e tente de novo. | Repetir |
| `out of memory` | A memória do computador não foi suficiente. Use um modelo mais leve. | Escolher modelo |
| outros | Algo deu errado neste corte. | Repetir · Copiar detalhes |

O texto original fica só em **Detalhes**. Aplicar a mesma função aos erros antigos já salvos.

---

# P1: maior ganho para leigos

## 6. O passo 1 começa difícil e ocupa a tela toda
- **Tela:** Novo corte.
- **Erros:**
  - o padrão é `templates[0]`, hoje **comparacao** (ordem alfabética), o único estilo que exige dois vídeos;
  - os cartões mostram nomes de arquivo (`comparacao`, `gameplay_tela_cheia`, `live_teste`);
  - não dizem para que cada estilo serve;
  - dentro das miniaturas há textos falsos ilegíveis ("OLHA ESSE CARRO VOANDO");
  - em 1280×800 o passo 1 ocupa quase toda a tela; no celular são três linhas antes do passo 2.
- **Correção:**
  - padrão: último template usado (`localStorage`); sem histórico, o primeiro `fullscreen`;
  - cartão compacto, miniatura `w-20`, nome amigável e uma linha de uso: "Tela cheia: um vídeo ocupando tudo" · "Live: câmera em cima, jogo embaixo" · "Comparação: precisa de 2 vídeos" · "Ranking: Top 5 num vídeo só";
  - uma linha com rolagem horizontal, favoritos ou recentes primeiro;
  - criar um campo `title` no template para exibição (o slug continua como id). Até lá, um helper que troque `_` e `-` por espaço e capitalize;
  - `live_teste` parece template de teste: não distribuir para o usuário final.

## 7. Não fica claro o que falta para liberar o botão
- **Erro:** "Complete os passos 1, 2 e 3." é fixo. O passo 1 já vem completo. Com narração "Eu escrevo" vazia, o bloqueio está no passo 4 e a mensagem não o cita. Um link inválido (sem `https://`) não recebe aviso. O número roxo é o único sinal de passo concluído.
- **Correção:** mensagem calculada, nesta ordem: "Falta colar o link do vídeo (passo 2)", "Falta o segundo vídeo", "Falta dizer o que procurar (passo 3)", "Escreva o texto da narração (passo 4)". Torná-la clicável (rola e foca o campo). Trocar o número por ✓ no passo concluído. Sob o campo de link: "Esse link está incompleto. Ele começa com https://". Aceitar `youtube.com/...` e completar o `https://`. Adicionar botão **Colar** no campo.
- Avisar também quando o link for de busca (`/results?search_query=`, há um caso no histórico): "Esse é o link de uma pesquisa. Abra um vídeo e copie o link dele."

## 8. Busca e opções avançadas expõem decisões técnicas
- **Tela:** Novo corte, passos 3 e 4.
- **Correção:**
  - "Como a IA deve procurar?" vira uma linha recolhida: "Busca: **Automática (recomendado)** · Mudar";
  - chips: acrescentar ao texto quando já houver algo digitado (hoje substituem tudo) e variar conforme o layout (podcast: "uma história engraçada", "uma opinião polêmica");
  - o exemplo "Bom/Fraco" é ótimo: mostrar em duas linhas, ✓ e ✗, e também em comparação e ranking;
  - renomear em "Opções avançadas":

| Hoje | Novo texto |
|---|---|
| Quantos Shorts no máximo | Quantos vídeos gerar (no máximo) |
| Nota mínima (0–10) | Quão exigente a IA deve ser: "Aceita mais" ↔ "Só os melhores" (presets 4 / 6 / 8) |
| Olhar um frame a cada | Capricho da análise: Rápido (4 s) / Normal (2 s) / Detalhado (1 s) |
| Usar o áudio na análise ("Whisper… frames") | Ouvir o que é falado ("Ajuda a achar momentos pela conversa") |

  - no resumo lateral, trocar "até 5, nota ≥ 6" por "até 5 vídeos" e limitar "Procurar" com `line-clamp-2`;
  - narração desativada: pôr no passo 4 o interruptor "Narrar com voz neste corte", em vez de mandar editar o template. Se exigir mudança no backend, o link deve abrir **o template escolhido na aba Narração** (hoje abre o primeiro, na aba Estilo). Vale o mesmo para "Criar / editar templates".

## 9. A fila não responde "quanto falta?" nem "o que faço agora?"
- **Erros:** não há porcentagem, tempo decorrido ou estimativa, nem posição na fila. A espera é de minutos (um commit recente cita 4m41s de busca por imagem num vídeo de 21 min, e antes eram 19 min). Etapas "Áudio / Frames / IA / Render" são jargão. O título é o pedido, e o nome do arquivo vem cru (`Ronaldinho_Gaucho_-_Melhores_momentos…mp4 · ranking`). Jobs prontos repetem cinco ✓ sem utilidade. Com um filtro vazio aparece "Fazer o primeiro corte" mesmo havendo histórico. "Ver clipes" abre todos. Os botões só com ícone não têm rótulo claro ("Apagar job e arquivos").
- **Correção:**
  - etapas: **Baixando · Ouvindo · Vendo o vídeo · Escolhendo os melhores · Montando o Short**;
  - card ativo: "42% · há 3 min · faltam cerca de 5 min" (estimar pela velocidade da etapa atual e ocultar sem dado confiável); "2º na fila, começa quando o atual terminar"; "Pode usar o app normalmente. Deixe o computador ligado.";
  - card pronto: sem etapas; miniaturas de 96 px clicáveis que abrem o player daquele clipe; botão primário **Ver os 2 vídeos**, que abre Clipes filtrado pelo job;
  - nome da fonte: sem extensão, `_` vira espaço;
  - filtros com contagem; vazio filtrado: "Nenhum corte neste filtro";
  - confirmar antes de **Cancelar**;
  - "Detalhes" vira "Registro técnico", com botão Copiar.

## 10. Clipes: falta o fluxo de postar
- **Erros:** o cartão usa como título o raciocínio da IA ("Em cima: O jogador dribla com…"). O player não fecha com Esc, não tem anterior/próximo nem apagar. "Mostrar na pasta" e "Abrir no player" são parecidos. Busca sem resultado mostra "Nenhum clipe ainda" e o subtítulo "0 clipe(s)". A lixeira fica colada no botão de pasta, em ícones de 16 px.
- **Correção:**
  - título do cartão: texto de abertura do clipe, se a API tiver; senão `job.context`. O motivo vai para o player como "Por que a IA escolheu";
  - player: Esc fecha, ← → navegam, botão primário **Pegar o arquivo** (`showItem`), "Copiar título", "Apagar" separado à direita e "Fazer outro corte deste vídeo";
  - vazio de busca: "Nada encontrado para “x”" + Limpar busca;
  - plural correto ("1 vídeo pronto" / "8 vídeos prontos");
  - mover Apagar para um menu "⋯";
  - agrupar por corte, com cabeçalho (pedido e data), opcional.

## 11. Editor de templates longo e com salvamento confuso
- **Tela:** Templates, todas as abas.
- **Erros:**
  - a faixa de templates ocupa cerca de 190 px no topo, e a prévia fica cortada em 800 px de altura, com Salvar fora da tela inicial;
  - em 375 e 768 px a prévia ocupa a tela toda e some ao chegar nos controles;
  - **clicar num estilo em "Novo template" já cria e salva** o template, com nome automático, mesmo que a pessoa desista;
  - o nome troca acentos e espaços por `_` enquanto se digita ("Meu Canal Ção" vira algo como `Meu_Canal___o`), porque `\w` não inclui acentos;
  - "Salvo" é um botão primário desativado e parece uma ação indisponível;
  - Duplicar e Apagar são só ícones;
  - Ranking diz "escolha em “Quantos Shorts” no Novo corte", mas o campo real é **"Quantos momentos no ranking"**, no passo 4.
- **Correção:**
  - faixa compacta (miniatura `w-10` ao lado do nome), ou lista no cabeçalho;
  - prévia `w-[min(280px,calc((100vh-220px)*9/16))]`, com Salvar sempre visível;
  - abaixo de `lg`: prévia fixa e pequena no topo (~120 px de largura), com botão "Ampliar";
  - "Novo template": estilo → nome → **Criar**;
  - nome livre num campo `title`, gerando o slug apenas ao salvar;
  - quando não houver mudança, mostrar o texto "✓ Tudo salvo"; Duplicar e Apagar num menu com rótulos;
  - corrigir o texto do ranking.
- **Abas:** em Comparação, "Estilo" tem muitos controles numa coluna só. Dividir em blocos recolhíveis ("Layout", "Nomes", "Selo VS", "Linha e som"). Recolher o seletor dos 4 layouts em "Mudar o estilo", porque trocar o layout de um template pronto é raro e destrutivo.

## 12. Personalização: simplificar legenda, títulos e canal
- **@ do canal por template:** a pessoa precisa repetir em todos (são 6 hoje). Solução barata, só no front: botão **"Usar este @ em todos os meus templates"** na aba Canal (salva um por um, com confirmação). Ideal: preferência global "Meu canal", herdada por todos. Enquanto o texto for `@seu_canal`, avisar no Novo corte: "Seu Short vai sair com @seu_canal. [Colocar meu @]".
- **Legenda:** começar com 4 a 6 **estilos prontos** em cartões visuais ("Amarelo destaque", "Branco limpo", "Verde gamer", "Caixa preta" se o render suportar, "Discreta"). Cada um define fonte, cores, contorno, tamanho e animação. Os controles atuais ficam em "Ajustar detalhes". "Meio-baixo / Na divisória" deve mostrar só o nome que vale para o layout.
- **Cores:** as 9 bolinhas se repetem de 3 a 4 vezes por aba. Usar um botão com a cor atual que abre um popover, com `aria-label` em português (hoje o `title` é o código hex).
- **Prévia:** em `live_teste`, título de abertura, etiqueta do streamer e legenda se amontoam. Em Comparação o título cobre a divisória, perto do VS. Alternar na prévia **Começo / Meio / Final** e mostrar só o que aparece em cada momento (título no começo, legenda no meio, pergunta no final, hoje invisível). A aba aberta escolhe o momento. Conferir no renderizador se a sobreposição acontece no vídeo final; se acontecer, corrigir lá também.
- **"A IA ESCREVE O TÍTULO":** parece o texto que sairá no vídeo. Trocar por "SEU TÍTULO AQUI" com o selo "a IA escreve" fora do quadro.

## 13. Configurar fala a língua de quem programa
- **Erros:** ffmpeg, Ollama, Whisper, `qwen3-vl:8b-instruct` e "frames" aparecem como títulos, e o aviso global diz "Falta configurar: ffmpeg, Ollama, modelo de visão, Whisper". Com tudo pronto, os 4 passos continuam abertos, e **Preferências** (pasta dos clipes) fica no fim. O 8B vem como "Recomendado" para todos, embora a descrição peça placa de 8 GB, e o dono usa um computador modesto. **Clicar num cartão Whisper não baixado já começa o download** (até 1,6 GB). "Baixar e usar" também não confirma.
- **Correção:**
  - com `setup.ready`: topo com "✓ Tudo pronto" e **Fazer um corte**; depois Preferências e YouTube; os 4 passos em **"Motor de IA (avançado)"**, recolhido;
  - títulos: "Editor de vídeo", "Inteligência artificial", "IA que vê o vídeo", "IA que ouve o vídeo". Os nomes técnicos viram texto pequeno;
  - modelos: "Rápido (PC simples)", "Equilibrado", "Mais preciso (PC forte)". Recomendar conforme RAM e VRAM, se o backend informar; sem isso, retirar o selo fixo e mostrar a exigência;
  - confirmar downloads acima de 500 MB, com o tamanho; botão "Baixar" explícito no Whisper;
  - esconder "Outros modelos no seu Ollama", "Modelo para ler conversas" e "Baixar outro modelo pelo nome" dentro do bloco avançado;
  - teste da IA: "Funcionando! A IA está respondendo e enxergando imagens.";
  - aviso global: "Falta terminar a instalação (1 clique). [Terminar]";
  - o aviso do modelo leve no Novo corte deve levar em conta o PC. Mandar baixar o 8B num computador fraco é um conselho ruim.

---

# P2: acabamento

## 14. Lives
- Texto "(usa streamlink)" não ajuda: remover.
- "Template" vira "Estilo do Short", com miniaturas ou prévia como no Novo corte. A comparação some da lista sem explicação.
- "Analisar a cada" vira "Gerar cortes a cada X minutos", com "O primeiro corte começa a ser preparado após X min."
- O botão não consulta `health.ready` (o Novo corte consulta). O botão desativado não diz o que falta.
- A live usa `DEFAULT_OPTIONS`, sem escolha de quantidade ou exigência.
- **Parar** não confirma e não trata erro.
- O estado vazio diz "ao lado", mas abaixo de `lg` o formulário fica acima: "Preencha o formulário para começar".
- Avisar: "Deixe o app aberto durante a gravação." (conferir o comportamento ao fechar).

## 15. Hierarquia e consistência visual
- Há muitos cartões iguais com borda. A borda `#252a36` sobre `#12151c` tem contraste **1,27:1**, e campos e cartões não selecionados quase somem. Usar cerca de `#343b4d` nos controles.
- Texto branco no botão primário: **4,23:1** no roxo e **3,46:1** na ponta rosa. Escurecer o gradiente (`#7c3aed` → `#c026d3`) e conferir de novo. O texto `muted` está bom (5,94:1).
- Há textos de 10 e 11 px (menu móvel, selos, etapas). Mínimo de 12 px, e explicações importantes em 13 ou 14 px.
- Botão primário desativado com 50% de opacidade ainda parece clicável: usar fundo cinza.
- Três padrões de seleção: pílula branca (Fila), segmentado (Clipes) e cartão roxo. Unificar num `Segmented`.
- "Corte", "clipe", "Short", "job" e "template" se misturam. Padronizar: **Short** = vídeo pronto, **corte** = pedido na fila, **Estilo** = template (menu "Meus estilos"). Nunca "job". Menu: "Fila" → "Meus cortes", "Clipes" → "Vídeos prontos", "Configurar" → "Ajustes".
- Trocar os `confirm()` nativos por um diálogo do app, com verbos claros ("Apagar vídeo" / "Manter") e o que será perdido.
- O rodapé "Motor conectado · v0.2.0": mostrar só quando houver problema ("Reconectando…").

## 16. Responsividade e acessibilidade
- **375 px:** o cabeçalho do passo 1 quebra "Como o Short vai ficar?" em três linhas por causa do link ao lado. Pôr o `aside` abaixo (`flex-wrap`, `basis-full sm:basis-auto`).
- **375 px:** na Fila, o pedido é truncado cedo. Usar `line-clamp-2`.
- **375 px:** em Templates as 6 abas quebram em duas linhas. Usar uma linha com `overflow-x-auto`.
- **768 px:** Lives, Fila e Configurar ficam bem. Templates desperdiça a primeira tela com a prévia (ver item 11). O menu só com ícones depende de `title`: pôr rótulo pequeno sob o ícone.
- A janela do Electron aceita 380 px, então esses tamanhos valem no desktop. O celular não é prioridade; o intervalo de 1024 a 1280 é (item 3).
- `Toggle`: adicionar `role="switch"` e `aria-checked`. Botões feitos à mão: `focus-visible:outline-2` e `aria-pressed`. Botões só com ícone: `aria-label`. Modais: Esc, foco preso e `role="dialog"`.
- Toasts: botão fechar; erros ficam até serem fechados.

---

# Momentos "uau" baratos

1. **Colou o link, apareceu o vídeo.** Ao colar, um cartão com miniatura, título, canal e duração, e a miniatura entra na prévia grande. Para YouTube a miniatura sai do id (`https://i.ytimg.com/vi/ID/hqdefault.jpg`, conferir a CSP). Título e duração pedem um endpoint com `yt-dlp --skip-download`. Para arquivo local o `frameUrl` já faz isso. **Também ajustar** o cartão de estilos: usar o quadro do vídeo escolhido em todas as miniaturas.
2. **Aviso quando ficar pronto.** `new Notification('Seus Shorts estão prontos')`, que ao clicar abre os vídeos, mais `win.setProgressBar(p)` na barra de tarefas do Windows. Pede um IPC pequeno. Excelente para esperas longas.
3. **Revelação do resultado.** Quando o job terminar com o usuário na Fila, o card se expande com as miniaturas entrando uma a uma, o primeiro vídeo tocando mudo em loop e um brilho roxo curto. Só CSS. Respeitar `prefers-reduced-motion`. Em Vídeos prontos, tocar mudo no hover.
4. **Prévia animada.** Fazer a palavra destacada da legenda percorrer a frase (um `setInterval` de 350 ms em `ShortPreview`, só na prévia grande), com o "pop" e o título entrando e saindo. O usuário vê o efeito sem renderizar.
5. **"Faz meu @ aparecer".** Na primeira abertura, perguntar só "Qual o @ do seu canal?", aplicar a todos os estilos e mostrar na hora nas prévias. Dá sensação de app pessoal em 10 segundos.

---

# Ordem sugerida

| Rodada | Itens | Esforço aproximado |
|---|---|---|
| 1. Parar de atrapalhar | 1, 2, 3, 4, 7, texto do ranking (11), clique do Whisper (13) | pequeno |
| 2. Ficar fácil | 5, 6, 8, 13, glossário (15) | médio |
| 3. Fechar o ciclo | 9, 10, momentos 2 e 3 | médio |
| 4. Personalizar com prazer | 11, 12, momentos 4 e 5 | médio a grande |
| 5. Acabamento | 14, 15, 16, momento 1 | pequeno a médio |
