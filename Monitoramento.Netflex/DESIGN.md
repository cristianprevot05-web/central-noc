---
name: Monitoramento Netflex
description: Console de operação do NOC centrado no impacto no cliente, no padrão Grafana · Zabbix · NetBox, com a marca Netflex.
colors:
  laranja-acao: "#f46414"
  sobre-acao: "#111318"
  marinho-marca: "#0f2351"
  azul-marca: "#2b3dbc"
  lateral-fundo-escuro: "#0a1530"
  lateral-ativo-escuro: "#17295e"
  lateral-texto: "#c6d0e6"
  lateral-texto-2: "#8796b8"
  fundo-escuro: "#0c1016"
  painel-escuro: "#121821"
  painel-2-escuro: "#171f2a"
  painel-3-escuro: "#1d2734"
  borda-escuro: "#232d3b"
  borda-forte-escuro: "#2f3b4c"
  texto-escuro: "#e6ebf2"
  texto-2-escuro: "#a3afc0"
  texto-3-escuro: "#7c899c"
  link-escuro: "#93a7ff"
  fundo-claro: "#f2f4f7"
  painel-claro: "#ffffff"
  painel-2-claro: "#f7f8fa"
  painel-3-claro: "#eef1f5"
  borda-claro: "#e1e5eb"
  borda-forte-claro: "#cdd4de"
  texto-claro: "#1b2430"
  texto-2-claro: "#536174"
  texto-3-claro: "#627083"
  st-up-escuro: "#3fb950"
  st-warn-escuro: "#e3b341"
  st-down-escuro: "#f05454"
  st-partial-escuro: "#f0886e"
  st-ack-escuro: "#a99cf0"
  st-unusual-escuro: "#d9a066"
  st-paused-escuro: "#6ea8fe"
  st-unknown-escuro: "#8b97a8"
  st-up-claro: "#1f9d48"
  st-warn-claro: "#c99112"
  st-down-claro: "#d93a3a"
  st-partial-claro: "#e0684e"
  st-ack-claro: "#6f5bd0"
  st-unusual-claro: "#b8822f"
  st-paused-claro: "#3b7ddd"
  st-unknown-claro: "#7d8898"
  texto-sobre-gravidade: "#10131a"
typography:
  headline:
    fontFamily: "Manrope, Segoe UI, system-ui, sans-serif"
    fontSize: "20px"
    fontWeight: 700
    lineHeight: 1.25
    letterSpacing: "-0.01em"
  stat:
    fontFamily: "Manrope, Segoe UI, system-ui, sans-serif"
    fontSize: "30px"
    fontWeight: 700
    lineHeight: 1.1
    letterSpacing: "-0.02em"
    fontFeature: "tnum"
  title:
    fontFamily: "Manrope, Segoe UI, system-ui, sans-serif"
    fontSize: "13.5px"
    fontWeight: 700
    lineHeight: 1.3
  body:
    fontFamily: "Manrope, Segoe UI, system-ui, sans-serif"
    fontSize: "14px"
    fontWeight: 400
    lineHeight: 1.5
    fontFeature: "tnum"
  control:
    fontFamily: "Manrope, Segoe UI, system-ui, sans-serif"
    fontSize: "13px"
    fontWeight: 600
  label:
    fontFamily: "Manrope, Segoe UI, system-ui, sans-serif"
    fontSize: "12px"
    fontWeight: 700
  nav-group:
    fontFamily: "Manrope, Segoe UI, system-ui, sans-serif"
    fontSize: "11px"
    fontWeight: 700
    letterSpacing: "0.06em"
  mono:
    fontFamily: "Cascadia Mono, Consolas, ui-monospace, monospace"
    fontSize: "12px"
rounded:
  celula: "3px"
  raio: "4px"
  raio-g: "6px"
  pilula: "999px"
spacing:
  xs: "6px"
  sm: "8px"
  md: "12px"
  lg: "14px"
  xl: "24px"
  lateral: "232px"
  barra: "52px"
components:
  button-primary:
    backgroundColor: "{colors.laranja-acao}"
    textColor: "{colors.sobre-acao}"
    rounded: "{rounded.raio}"
    padding: "6px 11px"
    height: "32px"
  button-secondary:
    backgroundColor: "{colors.painel-2-escuro}"
    textColor: "{colors.texto-escuro}"
    rounded: "{rounded.raio}"
    padding: "6px 11px"
    height: "32px"
  button-secondary-hover:
    backgroundColor: "{colors.painel-3-escuro}"
  button-link:
    textColor: "{colors.link-escuro}"
    padding: "6px 4px"
  input:
    backgroundColor: "{colors.painel-escuro}"
    textColor: "{colors.texto-escuro}"
    rounded: "{rounded.raio}"
    padding: "6px 11px"
    height: "32px"
  painel:
    backgroundColor: "{colors.painel-escuro}"
    rounded: "{rounded.raio-g}"
  painel-cabecalho:
    typography: "{typography.title}"
    padding: "10px 14px"
    height: "42px"
  celula-gravidade:
    textColor: "{colors.texto-sobre-gravidade}"
    typography: "{typography.label}"
    rounded: "{rounded.celula}"
    padding: "4px 10px"
    width: "92px"
  badge-alarme-novo:
    backgroundColor: "{colors.laranja-acao}"
    textColor: "{colors.sobre-acao}"
    rounded: "{rounded.pilula}"
    padding: "4px 10px"
  chip:
    backgroundColor: "{colors.painel-escuro}"
    rounded: "{rounded.pilula}"
    padding: "4px 10px"
  nav-item:
    textColor: "{colors.lateral-texto}"
    rounded: "{rounded.raio}"
    padding: "7px 10px"
  nav-item-ativo:
    backgroundColor: "{colors.lateral-ativo-escuro}"
    textColor: "{colors.painel-claro}"
  no-topologia:
    backgroundColor: "{colors.painel-2-escuro}"
    rounded: "{rounded.raio}"
    height: "46px"
    width: "150px"
---

> **Atualização 2026-10-25 (linguagem do NetBox):** a casca passou a seguir o NetBox 4 (Tabler, Apache 2.0):
> tema **claro por padrão** (escuro na troca), menu lateral **claro** (`--lat-fundo` #f3f5f9) com grupos em maiúsculas no
> azul Netflex e logo marinho (`assets/netflex-navy.svg`), busca à esquerda na barra (sem trilha), cabeçalhos de cartão em
> `--painel-2`, cabeçalho de tabela em maiúsculas 11px, gravidade como selo pequeno (`.gr`, texto `--gr-t`), ações na
> linha, e os 4 indicadores grandes viraram o cartão **Agora** de chave e valor (`.lista`) empilhado com Sensores agora
> ao lado dos incidentes. Onde o texto abaixo disser "menu marinho" ou "indicadores", vale esta nota.

# Design System: Monitoramento Netflex

## Overview

**Creative North Star: "O console da categoria, executado com capricho"**

O Monitoramento Netflex é um console de operação no padrão que o operador de NOC já conhece (Grafana, Zabbix, NetBox), com a marca Netflex e nenhum enfeite próprio. A tela é densa e plana: menu lateral marinho com ícones e rótulos, barra superior fina com trilha, busca e tema, painéis de cabeçalho fino sobre um fundo azul-acinzentado, tabelas de cabeçalho discreto. Tudo serve à pergunta "quem está sem serviço e por quê", lida de perto na estação, de longe no telão e de pé no celular.

A cor é linguagem de estado, não decoração. Oito estados de sensor têm cor própria e aparecem como célula preenchida, ponto ou barra; o laranja da marca fica fora desse vocabulário e só diz "aja aqui". Os temas escuro e claro saem dos mesmos tokens com valores próprios; o menu lateral fica sempre no marinho da marca, nos dois temas.

O sistema recusa o bento de cartões soltos e o NOC escuro com brilho: nada de gradiente, vidro, sombra decorativa ou neon. Profundidade é tonal (fundo, painel, painel-2, painel-3) e bordas de 1px.

**Key Characteristics:**
- Menu lateral marinho fixo (232px) e barra superior de 52px, nos dois temas.
- Painéis planos com cabeçalho fino e corpo; grade de 12 colunas com 12px de vão.
- Laranja reservado para ação; estado só pela paleta `--st-*`.
- Números tabulares em todo o corpo; Manrope única, do rótulo ao indicador.
- Densidade de ferramenta: corpo 14px, controles 13px, rótulos 12px.

## Colors

Neutros azul-acinzentados em quatro degraus tonais, um marinho de marca para a navegação, um laranja de ação e uma paleta de oito estados afinada por tema.

### Primary
- **Laranja de Ação** (`laranja-acao`): botão primário (Reconhecer, Confirmar, Abrir, Salvar, Comentar), selo de novos alarmes na barra, link "pular para os incidentes" e anel de foco no tema escuro. Texto sobre ele é sempre o **Quase-Preto de Ação** (`sobre-acao`).

### Secondary
- **Marinho Netflex** (`marinho-marca`; no tema escuro desce para `lateral-fundo-escuro`): fundo do menu lateral, com item ativo em `lateral-ativo-escuro` e texto em `lateral-texto` / `lateral-texto-2`.
- **Azul Netflex** (`azul-marca`): link e anel de foco no tema claro, seleção de texto (com alfa) e barras de mini-histograma. No tema escuro o link sobe para `link-escuro` (#93a7ff) para manter contraste.

### Tertiary: estados de sensor
Cada estado tem um par escuro/claro (`st-*-escuro` / `st-*-claro`, servidos como `--st-up`, `--st-warn`, `--st-down`, `--st-partial`, `--st-ack`, `--st-unusual`, `--st-paused`, `--st-unknown`):
- **Verde Ativo** (`st-up`), **Âmbar Aviso** (`st-warn`), **Vermelho Inativo** (`st-down`), **Salmão Inativo Parcial** (`st-partial`), **Violeta Reconhecido** (`st-ack`), **Ocre Incomum** (`st-unusual`), **Azul Pausado** (`st-paused`), **Cinza Desconhecido** (`st-unknown`).
- Faixas de alerta e notas usam `color-mix` do estado com o painel (9% a 16% de fundo, 35% a 50% de borda), nunca o estado puro como fundo de bloco de texto.

### Neutral
- **Fundo** (`fundo-escuro` / `fundo-claro`): a tela atrás dos painéis.
- **Painel, Painel-2, Painel-3** (`painel-*`): superfície do painel; cabeçalho de tabela e botão secundário; chip marcado, `kbd`, hover de botão.
- **Borda e Borda Forte** (`borda-*`, `borda-forte-*`): divisórias internas; contorno de controles e painéis flutuantes.
- **Texto, Texto-2, Texto-3** (`texto-*`): conteúdo; rótulos e metadados; placeholder e marca de tempo.

### Named Rules
**A Regra do Laranja Que Age.** O laranja (#F46414) marca só ação: botão primário, foco no tema escuro, selo de novos alarmes. Nunca é dado, série, estado ou gravidade. Se um elemento laranja não pode ser clicado nem é o foco, está errado.

**A Regra do Reconhecido Violeta.** "Reconhecido" (em atendimento) é violeta (`--st-ack`), em toda tela: lista de problemas, faixa de estados, legenda. Não pinte reconhecido de verde, azul ou cinza.

**A Regra de Um Par por Estado.** Todo estado novo ganha um valor no tema escuro e um no claro; nada de hex de estado escrito direto no componente.

## Typography

**Display Font:** nenhuma; o sistema não tem tipo de exibição.
**Body Font:** Manrope (variável 200 a 800, servida de `assets/manrope.ttf`), com Segoe UI e system-ui de reserva
**Label/Mono Font:** Cascadia Mono, com Consolas e ui-monospace (código, atalhos de teclado)

**Character:** uma única sans geométrica e firme, da marca, em pesos 600 e 700 para dar hierarquia sem trocar de família. Números sempre tabulares (`font-variant-numeric: tabular-nums` no `body`), para colunas e contadores não dançarem a cada leitura.

### Hierarchy
- **Headline** (700, 20px, 1.25, -0.01em): o h1 de cada tela, um só.
- **Stat** (700, 30px, 1.1, -0.02em; 24px no celular): o número dos indicadores do topo; o complemento vai em `small` 14px/600 em texto-2.
- **Title** (700, 13.5px a 14px, 1.3): título de painel e h2.
- **Body** (400, 14px, 1.5): texto corrido e células de tabela (13px).
- **Control** (600, 13px): botões, entradas, selects; primário em 700.
- **Label** (700, 12px): cabeçalho de tabela, célula de gravidade, contadores, legendas e metadados (estes em 400/600, texto-2).
- **Nav group** (700, 11px, 0.06em, maiúsculas): apenas os grupos do menu lateral (Operação, Rede, Análise) e o título do resumo de estados, como no padrão da categoria.

### Named Rules
**A Regra do Número Tabular.** Todo número que se atualiza (contagem, percentual, dBm, tempo) é tabular. Não desligue `tnum` em painel nenhum.

## Layout

Casca em grade: menu lateral fixo de 232px e coluna principal `minmax(0, 1fr)`. A barra superior (52px) e o menu são `sticky`. O conteúdo (`main`) tem respiro de 18px 24px 28px e ocupa toda a largura; não há contêiner centrado.

A visão geral é uma grade de 12 colunas com 12px de vão (spans de 3, 4, 5, 7, 8 e 12). Listas e grades auxiliares usam `auto-fit, minmax(240px, 1fr)`. O ritmo interno é de 6, 8, 10, 12 e 14px: cabeçalho de painel 10px 14px, corpo 12px 14px, célula de tabela 8px 12px (10px vertical na lista de problemas).

Pontos de quebra:
- **≤1280px:** indicadores em duas colunas (span 6); painéis largos em 12; busca encolhe para 220px.
- **≤960px:** o menu lateral vira gaveta de 260px que desliza (0.2s ease-out) sobre véu `#00000066`; botão de menu aparece na barra.
- **≤640px:** trilha e atalhos somem, busca ocupa o resto da barra, só o selo de novos alarmes fica; alvos de toque sobem para 40px; a lista de problemas vira blocos empilhados (gravidade e impacto lado a lado, causa e ações em largura total).
- **≥1900px:** `zoom: 1.15` no corpo, para o telão.

Avisos do sistema e faixa de conexão entram no fluxo, abaixo da barra, nunca por cima do conteúdo.

### Named Rules
**A Regra da Topologia Que Cabe.** Largura do nó e vão entre colunas da topologia se ajustam à área útil (tela menos menu e respiro): nó de 150px a 196px, vão de 40px a 160px. Abaixo do mínimo de 150px o nó não encolhe mais; no celular o mapa rola na horizontal.

## Elevation & Depth

Plano por padrão, com profundidade tonal: fundo, painel, painel-2 e painel-3 sobem um degrau de luminosidade cada, separados por bordas de 1px. Sombra existe em um só valor (`--sombra`) e só para o que flutua sobre o conteúdo.

### Shadow Vocabulary
- **Flutuante** (`box-shadow: 0 6px 16px #00000066` no escuro; `0 6px 16px #1b243022` no claro): lista de sugestões da busca e gaveta do menu no celular.
- **Anel de halo** (`box-shadow: 0 0 0 3px` do estado a 22%, ou do painel): ponto "Ao vivo" e marcos do caminho até o core. É contorno, não elevação.

### Named Rules
**A Regra do Plano.** Painéis, cartões e tabelas não têm sombra. Se algo não flutua por cima de outra coisa, a separação é tonal e por borda.

## Shapes

Cantos pequenos e retos de ferramenta: 3px em células de gravidade, `kbd` e barras de estado; 4px (`--raio`) em controles, itens de menu e nós da topologia; 6px (`--raio-g`) em painéis, tabelas soltas, avisos e mapas. Pílula (999px) só em contadores da barra e chips de filtro. Círculos apenas como ponto de estado (8px a 11px) e ícone de registro (26px). Bordas são sempre de 1px sólidas; tracejado indica ausência (vazio, nó sem monitoramento, cabo redundante). A colmeia usa hexágono por `clip-path`, a única forma fora da regra retangular, porque é a visualização.

## Components

### Buttons
Diretos e de ferramenta, sem ornamento.
- **Shape:** cantos de 4px, altura mínima de 32px (40px no celular).
- **Primary:** laranja de ação, texto quase-preto, peso 700; hover só clareia (`brightness(1.06)`). Um primário por linha de ações.
- **Secondary:** painel-2 com borda forte, texto em 600; hover vai a painel-3.
- **Link:** sem borda nem fundo, cor de link, sublinha no hover (Copiar aviso, atualizar agora).
- **Ícone:** 34px quadrado, sem fundo, texto-2 que vira texto no hover (tema, menu).
- **Focus:** anel de 2px em `--foco` com 2px de afastamento (laranja no escuro, azul no claro).
- **Disabled:** opacidade 0.55 e cursor de progresso, com rótulo de andamento ("Enviando…").

### Chips
- **Style:** pílula, borda forte, fundo painel, 12px/600.
- **State:** marcado passa para painel-3 com borda texto-3. Sem cor de acento.
- **Seletor segmentado (pills):** grupo de 4px de raio com divisórias; o selecionado ganha painel-3 e um traço inferior de 2px na cor de link (período, cadência de atualização).

### Cards / Containers
- **Corner Style:** 6px.
- **Background:** painel, sobre o fundo.
- **Shadow Strategy:** nenhuma (ver A Regra do Plano).
- **Border:** 1px `--borda`.
- **Internal Padding:** cabeçalho 10px 14px (mín. 42px de altura, borda inferior); corpo 12px 14px; cartão simples 14px 16px.
- **Vazio:** borda tracejada em borda forte, texto-2 centralizado.

### Inputs / Fields
- **Style:** painel (painel-2 na busca), borda forte de 1px, 4px de raio, 13px, placeholder em texto-3, cursor de texto laranja.
- **Focus:** o anel global de 2px em `--foco`.
- **Busca:** ícone à esquerda, `kbd` "/" à direita, sugestões em painel flutuante de 6px de raio.

### Navigation
- **Menu lateral:** fundo marinho, logo branca com o rótulo "Monitoramento", grupos em rótulo de 11px maiúsculo, itens com ícone de traço (18px, 1.8) e rótulo 13.5px/600. Hover em branco a 6%; ativo em `lateral-ativo` com texto branco; contagem alinhada à direita.
- **Resumo de estados (rodapé do menu):** linhas quietas, uma por estado: ponto de 8px na cor do estado, rótulo, contagem em branco à direita. Sem barras nem blocos coloridos.
- **Barra superior:** trilha à esquerda, busca de 300px, contadores em pílula, botão de tema. Rodapé com relógio, atalhos em `kbd` e contagem da próxima leitura.

### Lista de problemas (componente-assinatura)
A tabela de incidentes, no modelo do Zabbix, com impacto primeiro.
- **Gravidade:** célula preenchida (mín. 92px, 3px de raio, 12px/700, texto `texto-sobre-gravidade`) na cor do estado, com o tempo decorrido logo abaixo ("há 3 h", 12px texto-2).
- **Impacto:** número de 20px/700 com a unidade (clientes, sensor) em 11px abaixo.
- **Causa:** nome em 14px/700, sensores como links, e nota de causa raiz (vermelho a 9% com borda a 35%) ou hipótese (âmbar a 9%).
- **Ações:** coluna vertical à direita: Reconhecer (primário), Abrir tíquete (secundário), Copiar aviso (link). Reconhecer abre confirmação inline na própria linha.
- **Reconhecido:** linha a 62% de opacidade, ações intactas.

### Gráficos
- **Série do sensor:** linha de 2px na cor de link com segmentos retos ponto a ponto (sem suavização), grade a 25/50/75% em borda e média tracejada em texto-3; cursor por linha vertical e ponto de 10px.
- **Problemas por hora:** barras verticais de 2px de vão e topo arredondado em 2px; vermelho com opacidade por intensidade, `--boa` para hora sem problema, borda forte para hora sem leitura. Lê-se por teclado.
- **Sensores agora:** barra segmentada de 10px proporcional por estado, com legenda de ponto e contagem.

### Topologia
Nós retangulares de 46px de altura em painel-2 com borda de 1px na cor do estado; nome e papel à esquerda, estado à direita. Causa raiz ganha contorno vermelho de 2px; afetados, hachura diagonal em salmão; sem monitoramento, borda tracejada. Ligações em curva, vermelhas e grossas (3px) no caminho afetado, tracejadas só para cabo redundante. Fundo de pontos de 22px.

## Do's and Don'ts

### Do:
- **Do** reservar o laranja (#F46414) para botão primário, foco no tema escuro e selo de novos alarmes.
- **Do** mostrar gravidade como célula preenchida na cor do estado, com o tempo decorrido embaixo.
- **Do** pintar o estado reconhecido de violeta (`--st-ack`) em toda tela.
- **Do** resumir estados no menu lateral em linhas quietas: ponto, rótulo, contagem.
- **Do** desenhar séries com segmentos retos entre leituras reais.
- **Do** ajustar nó e vão da topologia à área útil, com mínimo de 150px e rolagem horizontal no celular.
- **Do** dar a cada token de estado um valor para o tema escuro e outro para o claro.
- **Do** manter números tabulares e a Manrope em todo o console.

### Don't:
- **Don't** usar laranja em dado, série, estado, gravidade ou destaque decorativo.
- **Don't** suavizar curvas de série; a curva inventa valores entre leituras.
- **Don't** pôr sombra em painel, cartão ou tabela; sombra é só para o que flutua.
- **Don't** usar gradiente, brilho, vidro ou neon de "NOC escuro".
- **Don't** soltar indicadores como cartões de bento; tudo é painel com cabeçalho na grade de 12 colunas.
- **Don't** cobrir o conteúdo com aviso flutuante; avisos entram no fluxo.
- **Don't** escrever hex de estado direto no componente; use `--st-*`.
