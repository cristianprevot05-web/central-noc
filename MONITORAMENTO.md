# Monitoramento — especificação de comportamento (estudo do PRTG via REA)

Fonte: uma instância PRTG em produção (pt-BR), observada **só para
leitura** pelo REA na sessão do próprio usuário (CDP loopback 9222): `list_browser_targets` →
`inspect_web_page` (DOM, acessibilidade, scripts) → leitura do cliente `prtg.js`.

Este documento descreve **o que o sistema faz**: comportamento, entradas, saídas e casos
extremos. Não traz código do produto. A implementação própria fica em
`Monitoramento.Netflex/`, escrita do zero a partir deste texto.

Legenda: **[O]** observado na captura · **[I]** inferido do comportamento.

---

## 0. Modelo de dados comum

- Tudo é **objeto**, com `id` numérico, `tipo` e `nome`. **[O]**
- Hierarquia da árvore: **sonda › grupo › dispositivo › sensor**. Um grupo pode conter
  grupos. **[O]**
- Raízes fixas com id negativo para coleções que não estão na árvore (mapas, relatórios). **[O]**
- Sensor tem `estado`, `último valor`, `prioridade` (1 a 5), `favorito` e um histórico de
  leituras. **[O]**

### 0.1 Estados de sensor

| Estado | Problema (vira alarme)? | Cor |
|---|---|---|
| Ativo (OK) | não | verde |
| Aviso | sim | amarelo |
| Inativo (Down) | sim | vermelho |
| Inativo parcial | sim | vermelho claro |
| Inativo reconhecido | sim | laranja |
| Incomum | sim | laranja claro |
| Pausado | não | azul |
| Desconhecido | não | cinza |

- A tela de **Alarmes** mostra exatamente os estados marcados como problema. **[O]** (a URL
  filtra por cinco códigos de estado).
- Um objeto-pai (grupo/dispositivo) mostra o **pior estado** entre os filhos, nesta ordem de
  gravidade: Down > Down parcial > Down reconhecido > Aviso > Incomum > Desconhecido >
  Ativo > Pausado. **[I]**
- Pai sem filhos: estado desconhecido. **[I]**

---

## 1. Barra de status global (topo de todas as telas)

**Comportamento [O]:** um conjunto de contadores aparece no cabeçalho de toda página:
novos alarmes, novas entradas de registro, novos tíquetes e uma contagem por estado
(Down, Down parcial, Down reconhecido, Aviso, Ativo, Pausado, Incomum, Desconhecido).

**Entrada:** um resumo de estatísticas do servidor com os campos acima. Cada um chega como
**texto**, que pode ser vazio. Também traz: total de sensores, limite da licença, dias de
manutenção, versão e relógio do servidor.

**Saída:**
- Cada contador mostra o número. **Contador com valor 0 (ou vazio) fica oculto**; com valor
  > 0, aparece.
- O ícone/aba do navegador mostra um selo com o número de sensores Down; ele fica vermelho
  quando há pelo menos um Down. **[O]**
- "Novos alarmes" pisca para chamar atenção; clicar nele zera o marcador de "novos" e ele
  some. O mesmo vale para "Novas entradas de registro". **[O]**

**Casos extremos:**
- Valor vazio (`""`) conta como 0, nunca como erro. **[O]**
- Se o **tipo de cluster** ou o **perfil somente-leitura** do usuário mudar entre duas
  atualizações, a página inteira recarrega (as permissões mudaram). **[O]**
- Tarefas em segundo plano (cálculo de cache, correlação, autodescoberta, relatórios) > 0
  geram um aviso flutuante com a quantidade de cada uma. **[O]**
- Memória baixa ou proteção de sobrecarga ativa → aviso flutuante de alerta. **[O]**

### 1.1 Avisos de licença e manutenção [O]

| Situação | Dias restantes | Aviso |
|---|---|---|
| Manutenção vencendo | 1 a 15 | alerta "vence em N dias" |
| Manutenção vencida há pouco | 0 a −9 | alerta "venceu há N dias" |
| Manutenção vencida há mais tempo | ≤ −10 | nenhum (já não incomoda) |
| Licença comercial | 0 a 31 | alerta "expira em N dias" |
| Sem prazo (valor sentinela −999999 ou 0) | — | nenhum |

- Um aviso fechado pelo usuário **não volta** na mesma sessão do navegador (guardado por id
  do aviso no armazenamento da sessão). **[O]**
- Na instância observada a manutenção está vencida há 1919 dias: por essa regra, nenhum
  aviso aparece, só o selo "Renovar". **[O]**

### 1.2 Notificação de área de trabalho e alarme sonoro [O]

- A notificação do sistema operacional dispara **só quando o número de novos alarmes
  aumenta** em relação ao último valor visto (guardado no navegador) e a permissão já foi
  concedida.
- O texto junta, separados por " / ", só os estados com valor: "Inativo: N / Aviso: N /
  Ativo: N…". Estado com valor vazio não entra.
- **Caso extremo (defeito observado):** no produto, se o primeiro campo (Down) estiver
  vazio, a montagem do texto falha. Na nossa implementação, campos vazios são só ignorados.
- O som de alarme tem três modos: **desligado** (padrão da instância), **só em dashboards**
  e **sempre**. Toca quando há novos alarmes no fim de cada ciclo de atualização.

---

## 2. Ciclo de atualização (polling) [O]

**Comportamento:** o rodapé mostra "Atualizar em N s", com contagem regressiva de 1 em 1
segundo. Ao chegar a 0:
1. toca o alarme sonoro, se houver novos alarmes;
2. testa a conexão com o servidor;
3. recarrega cada bloco "atualizável" da página cujo intervalo próprio venceu;
4. quando todos terminam (com sucesso ou não), a contagem reinicia.

**Entradas:** intervalo global (instância: **30 s**; vazio ou inválido → 30), intervalo de
cada bloco (0 = a cada ciclo) e modo de atualização (`elementos`, `página inteira` ou
`nenhum`).

**Saídas e regras:**
- Um bloco só atualiza se o tempo acumulado desde a última atualização ≥ o intervalo dele.
- Um bloco que responde **404 sai da lista** de atualizáveis (o objeto foi apagado).
- Um bloco que já está atualizando não é pedido de novo no mesmo ciclo.
- Modo `nenhum`: não há contagem; o botão de atualizar recarrega a página.
- Modo `página inteira`: em vez de atualizar blocos, recarrega a página.
- **Depois de 120 ciclos**, a página inteira recarrega (limpa a memória), **exceto** se houver
  um formulário aberto ou o editor de mapas estiver em uso.

### 2.1 Teste de conexão [O]

- Antes de atualizar, o cliente consulta um endpoint público de "teste de login".
- Resposta vazia, "NOTOK", erro ou timeout (25 s) contam como falha.
- **Uma falha isolada tenta de novo**; na **segunda falha seguida**, aparece o diálogo
  "Conexão perdida". Ele é exibido **uma vez só**, e não se repete enquanto a conexão
  estiver marcada como perdida.
- Sucesso zera o contador de tentativas.

---

## 3. Página inicial / Bem-vindo [O]

`welcome.htm` é um **painel de boas-vindas**, não a árvore de dados:
- Saudação com o nome do usuário.
- **Meu PRTG:** atalhos (ver resultados, aplicativos, ajuda).
- **Status da instalação:** versão instalada × última disponível (com "Instalar
  atualização" quando há versão nova), dias de manutenção e sensores disponíveis (limite da
  licença − total).
- **Atividade:** verificações de sensor feitas, mudanças de estado, notificações enviadas,
  relatórios gerados e páginas servidas.
- **Meus tíquetes abertos:** contagem e link para a lista filtrada pelo usuário.
- Conteúdo editorial do fabricante (blog, vídeos): fora do escopo.

Valores observados na instância (agregados, sem dados de cliente): 1032 sensores, 950
ativos, 44 pausados, 17–18 Down, 20 Down reconhecidos, 1 aviso e limite de 1000 sensores (a
conta de disponíveis dá negativo; **caso extremo**: mostrar 0 e sinalizar o excesso).

---

## 4. Busca

**Entradas:** texto livre e, opcionalmente, as categorias "Pesquisar em" (sondas, grupos,
dispositivos, sensores, bibliotecas, relatórios, mapas, tíquetes…).

**Comportamento [O]:**
- Autocomplete no cabeçalho com espera de ~1 s após a última tecla. Ele só dispara com o
  texto aparado não vazio, e o campo fica travado enquanto a consulta roda (sem consultas
  sobrepostas).
- O casamento é por **substring**, sem diferenciar maiúsculas de minúsculas.
- Os resultados vêm **agrupados por tipo**, na ordem da hierarquia, com a contagem total por
  grupo ("25 Dispositivos", "277 Sensores") e um "Mais…" quando passa do limite exibido.

**Saídas:** grupos `{tipo, contagem, itens}`; cada item tem id, nome, tipo, grupo e sonda.

**Casos extremos:** texto vazio ou só com espaços → nenhum resultado e nenhuma consulta;
categoria não marcada → grupo ausente; nenhuma categoria marcada → todas.

---

## 5. Dispositivos (árvore)

- Mostra a árvore a partir da raiz (id 0). Cada nó mostra o nome, o estado agregado (regra
  0.1) e a contagem de sensores por estado. **[O]/[I]**
- Clicar num nó abre o detalhe sem recarregar a página. **[O]**
- Atualiza pelo ciclo da seção 2. **[O]**

## 6. Sensores (lista)

**Entradas:** filtro por estado (um ou vários), filtro por prioridade, ordenação por coluna
(asc/desc; o padrão é a posição) e texto de filtro da tabela. **[O]**

**Cada linha [O]:** ícone/cor do estado, nome (link para o detalhe), caminho sonda » grupo »
dispositivo, texto do estado, último valor com unidade, mini-gráfico das últimas leituras,
estrelas de prioridade, bandeira de favorito e caixa de seleção.

**Ações na própria linha [O]:**
- **Prioridade:** clicar na n-ésima estrela grava a prioridade n. Válido só de 1 a 5; fora
  disso, rejeita.
- **Favorito:** alterna liga/desliga.
- Seleção múltipla para editar em lote.

**Casos extremos:** sensor sem leitura → último valor "—" e mini-gráfico vazio; empate na
ordenação → desempata pelo nome; filtro sem resultado → tabela vazia com mensagem.

## 7. Detalhe do dispositivo / sensor [O]

- Abas: Visão geral, gráficos de **2 dias / 30 dias / 365 dias**, Alarmes, Log,
  Configurações, Comentários e Histórico.
- Medidor (gauge) por canal: valor atual × escala.
- Painel lateral: estado, "Sensores N de M" (ativos de total), IP/DNS, intervalo de
  varredura (padrão 60 s), última descoberta e id.
- A série histórica de cada gráfico vem do histórico do objeto no período da aba.

## 8. Alarmes

- É a **mesma lista de sensores filtrada pelos estados de problema** (0.1), mais grave
  primeiro. **[O]**
- **Reconhecer** (acknowledge) **[O]**: entradas = id, mensagem opcional e duração opcional
  (minutos). Efeito: o sensor Down passa a "Down reconhecido", guardando a mensagem e quem
  reconheceu.
  - Só se reconhece sensor **Down** (ou Down parcial). Reconhecer sensor OK/Aviso → rejeita.
    **[I]**
  - Com duração, o reconhecimento expira e o sensor volta a Down se o problema continuar.
    **[I]**
  - Usuário somente-leitura não reconhece, salvo se tiver a permissão "pode reconhecer".
    **[O]** (opções `userIsReadOnly` / `allowAcknowledge` no cliente)
- **Pausar / retomar** **[O]**: pausado sai de Alarmes; retomar devolve o estado anterior.

## 9. Mapas [O]

- Lista de mapas e, dentro de um mapa, uma tela livre onde cada ícone aponta para um objeto
  e mostra o estado ao vivo dele.
- **Adicionar objeto ao mapa:** entradas = id do objeto, topo e esquerda (posição). A posição
  fica gravada. **[O]** Coordenada negativa vira 0. **[I]**
- Modo edição × visualização. Um mapa pode ser publicado como **página pública somente
  leitura** (telão do NOC).
- A visualização recarrega sozinha após 120 ciclos, **mas não durante a edição** (seção 2).

## 10. Relatórios [O]

- Um relatório é uma **definição**: objetos, período (mês/ano), **percentil** (padrão 95) e
  agendamento opcional.
- Saída: tabela por sensor com disponibilidade (% do tempo em estado bom), média, mínimo,
  máximo e percentil das leituras do período.
- Percentil P: o valor abaixo do qual estão P% das leituras (método nearest-rank). **[I]**
- **Casos extremos:** período sem leituras → "sem dados"; percentil fora de 1 a 100 →
  rejeita.

## 11. Registros (Logs) [O]

- Histórico **somente leitura** de eventos: data/hora, objeto, estado e mensagem (ex.:
  "Detecção automática concluída…").
- Filtros: estado, intervalo de datas (início/fim, com as pontas incluídas) e texto.
- Mais recente primeiro. Não há ação de escrita.

## 12. Tíquetes [O]

**Fluxo:** aberto → (atribuído / comentado) → resolvido → fechado.
- **Criar:** título, objeto relacionado (opcional), responsável e prioridade. Nasce aberto.
- **Atribuir:** muda o responsável e registra a mudança no histórico.
- **Comentar:** acrescenta ao histórico; texto vazio é rejeitado.
- **Resolver / fechar / reabrir:** mudam o estado. Resolver só a partir de aberto; fechar a
  partir de aberto ou resolvido; tíquete fechado só aceita reabrir (não aceita comentário nem
  atribuição). Ação desconhecida é rejeitada.
- Lista filtrável por responsável e estado. O padrão é "abertos do usuário atual".
- Um alarme pode gerar um tíquete. **[I]**

## 13. Configuração [O]

- Telas de formulário com abas. Ler usa a leitura genérica de propriedades; gravar usa um
  endpoint genérico de configurações mais "definir propriedade" (id, nome, valor).
- Inclui o intervalo de atualização (seção 2), o modo do alarme sonoro (1.2) e o fuso do
  usuário. Se o fuso do navegador for diferente do configurado, aparece um aviso dispensável
  (a dispensa fica guardada no navegador).

---

## 14. Fonte Zabbix (coleta real)

A coleta de verdade fica no **Zabbix** (server, proxies, agentes e banco SQL; pacote
`netflex-zabbix-completo-8.0.0rc2`). O Monitoramento Netflex só **lê** a API JSON-RPC
(`api_jsonrpc.php`, que libera CORS) e acrescenta por cima o comportamento estudado no PRTG.
Fonte confirmada no laboratório local: API **8.0.0**.

**Entradas:** URL do Zabbix e token de API (cabeçalho `Authorization: Bearer`). O token fica
só na sessão do navegador e nunca no código. A consulta de versão vai sem autenticação.

**Mapeamento:**

| Zabbix | Monitoramento Netflex |
|---|---|
| servidor | raiz (sonda) |
| grupo de hosts (o primeiro do host) | grupo |
| host | dispositivo (IP da primeira interface) |
| item | sensor (valor, unidade, horário da leitura) |
| problema (severidade 0–5) | estado do sensor ligado ao trigger do problema |
| problema sem item lido | só entra em Registros, ligado ao servidor |
| mapa (elementos host/grupo) | mapa **somente leitura** (edição no Zabbix) |
| histórico | gráfico e relatório, carregados ao abrir |

**Severidade → estado:** 4–5 → Inativo (Inativo reconhecido se o problema foi reconhecido);
3 → Inativo parcial; 2 → Aviso; 0–1 → Incomum.

**Frescor da leitura** (mesma regra do módulo `netflex_isp`): item desabilitado → Pausado;
sem suporte → Desconhecido com o erro; sem horário, sem valor ou com horário **no futuro** →
"sem leitura"; leitura com mais de **900 s** → "desatualizada" (Desconhecido); senão, recente.
Um problema aberto vence o frescor: um item velho com trigger de "sem dados" aparece com o
problema. Host desabilitado ou em manutenção → todos os seus sensores Pausados.

**Escrita:** a única escrita é **reconhecer**, com mensagem opcional e duração opcional. A
duração vira supressão até o fim do prazo. Pausar sensor e editar mapa ficam desativados nessa
fonte, porque mexeriam na configuração de produção. Prioridade e favorito são preferências
locais do navegador. Tíquetes são locais (o Zabbix não tem tíquetes).

**Mudanças entre leituras:** cada ciclo (seção 2) relê o Zabbix. Sensor que muda de estado gera
um registro, e quem entra em problema conta como "novo alarme". Falha da API conta para o teste
de conexão (seção 2.1): uma falha tenta de novo; duas mostram "conexão perdida".

**Casos extremos:** item de host invisível ao usuário é ignorado; texto não numérico vira
valor textual (sem gráfico); histórico do Zabbix não traz estado por ponto, então o relatório
mostra média/mín/máx/percentil e deixa a disponibilidade em branco, sem inventar 100%.

## 15. Óptica e PON (ISP)

**Entradas:** tags `netflex.*` dos templates (contrato do módulo `netflex_isp`):
`netflex.metric` (`optical_rx`, `optical_tx`, `onu_status`…), `netflex.olt`, `netflex.pon`,
`netflex.onu_id`, `netflex.client_name` e outras. A tag do item vale sobre a do host.

- Tag repetida com valores diferentes é **ambígua e descartada**. Tag fora de `netflex.*`,
  longa demais ou com caractere de controle é ignorada.
- Sem tag, um item em dBm com "rx/tx" no nome é só um **candidato**, exibido como "não é ONU
  confirmada". Um SFP de backbone não vira ONU nem cliente.
- **Nível RX** (limites configuráveis, padrão GPON classe B+): acima de −8 dBm → alto
  (saturação); abaixo de −27 → crítico; abaixo de −25 → baixo; senão, OK. Leitura velha ou
  ausente → sem leitura.
- **PON = OLT + porta**, nunca só "1/1". Por PON: leituras recentes, quantas em problema e
  quantas sem leitura recente. Leitura velha **não** conta como ONU caída.
- **Queda em massa** é só **hipótese**: ≥ 4 ONUs com leitura recente e ≥ 50% em problema. Vem
  com o aviso de conferir uplink, energia e fibra. Essas PONs aparecem primeiro.
- Sem nome de cliente nas tags → "sem vínculo" (não se cruza cliente por IP ou nome).

## 16. Incidentes por impacto (diferencial próprio, não vem do PRTG nem do Zabbix)

PRTG e Zabbix listam **objetos** com problema. O Monitoramento Netflex responde primeiro
**quem está sem serviço e por quê**: a tela inicial mostra **incidentes**, não alarmes soltos.

**Entrada:** os sensores em estado de problema (0.1), com dimensões `olt`/`pon`/`clientName`
quando existirem (seção 15).

**Agrupamento (causa provável):**
- sensor com OLT + PON → incidente da **PON** ("PON 1/1 · OLT Centro");
- os demais → incidente do **dispositivo pai**; sensor sem pai conhecido → "Sem dispositivo".

**Saída por incidente:** pior estado, sensores afetados (mais grave primeiro), **impacto**
(clientes distintos pelo nome; sem cliente, número de sensores), "N de M ONUs" na PON, desde
quando (o início mais antigo entre os sensores) e se já foi tratado.

**Tratado (reconhecido):** tem ao menos um reconhecimento e nenhum sensor ainda Inativo ou
Inativo parcial. Aviso sozinho não conta como tratado, porque aviso não se reconhece.

**Ordem:** não tratados primeiro; depois gravidade; depois **maior impacto**; depois o mais
antigo; depois o nome.

**Ações:**
- **Reconhecer o incidente**: reconhece de uma vez todos os sensores reconhecíveis, com uma
  mensagem (padrão: "Incidente <título>"). No Zabbix vira um único `event.acknowledge` com
  todos os eventos.
- **Abrir tíquete**: cria o tíquete já com título "<causa>: <impacto> afetados", prioridade 5
  se houver Inativo, objeto ligado e um comentário com a lista de sensores e estados.
- PON com queda em massa (seção 15) traz o aviso "confira uplink, energia e fibra antes de
  atender cliente por cliente".

**Casos extremos:** nenhum problema → "Nenhum incidente. Tudo funcionando."; os alarmes um a
um continuam na aba Alarmes.

---

## 17. Visão geral em blocos (bento)

A tela inicial é um painel de blocos. Cada bloco mostra dado de monitoramento, nunca enfeite:

| Bloco | Mostra | Regra |
|---|---|---|
| Impacto | clientes sem serviço agora (sem cliente: incidentes abertos), o pior incidente e a disponibilidade de 48 h | disponibilidade = média, nas horas **com leitura**, de (1 − proporção de leituras em problema); hora sem leitura não conta como 0% nem como 100% |
| Faixa de 48 h | uma barra por hora; passar o mouse ou focar mostra "N de M leituras com problema" | só leituras com estado gravado entram (histórico do Zabbix não traz estado e deixa a faixa vazia) |
| Saúde da rede | % de sensores Ativos entre os avaliáveis (sem Pausado e Desconhecido), por grupo | verde ≥ 95%, amarelo ≥ 80%, vermelho abaixo; sem avaliável → "—" |
| Incidente principal | o primeiro incidente não tratado da §16, com impacto, contagem até a próxima leitura, reconhecer e abrir tíquete | sem incidente → bloco neutro "Nenhum incidente aberto" |
| Série do sensor | valor do sensor escolhido nas últimas 6/24/48 h, contra a média do mesmo período, com mira no hover | menos de 2 leituras → "Poucas leituras"; Zabbix carrega o histórico ao escolher |
| Sensores por estado | barra segmentada e legenda com quantidade e % | passar o mouse destaca o estado |
| Faixa óptica | PON com mais ONUs: RX médio e marcas de cada ONU sobre a faixa −27 a −8 dBm | leitura velha ou ausente fica fora da conta e é informada |
| Fluxo de verificações | um traço por ciclo de atualização (altura = sensores com problema) | ciclos que ainda não aconteceram aparecem vazios |
| Registros recentes | os 5 últimos eventos com ícone e cor do estado | — |

A animação de entrada roda só na primeira pintura e é desligada com "reduzir movimento".

---

## 18. NetBox: topologia, causa raiz, clientes e cobertura

O **NetBox 4.7** (Apache 2.0, `netbox-main.zip`) entra como **fonte da verdade do inventário**: equipamentos,
papéis, sites (POPs), clientes (tenants) e cabos. O Zabbix continua medindo. O painel cruza os dois.

**Entradas:** URL do NetBox e token só leitura (v1 `Token x` ou v2 `Bearer nbt_<chave>.<x>`, os dois aceitos
pelo `TokenAuthentication` do NetBox). Leitura paginada de `dcim/devices` e `dcim/cables`, seguindo `next`.
O NetBox vem com CORS desligado: a origem do painel precisa entrar em `CORS_ORIGIN_WHITELIST`.

**Regras:**
- **Ligações:** só cabos `connected` entre interfaces (`dcim.interface`) de equipamentos diferentes; cabo
  repetido entre o mesmo par conta uma vez; ponta em circuito ou equipamento desconhecido é ignorada.
- **Ligação com o monitorado:** nome igual (sem caixa e sem espaços nas pontas) ou IP principal igual ao IP
  do host; cada host monitorado liga a um só equipamento.
- **Árvore:** busca em largura a partir das raízes (papel com core/borda/edge/bgp/border); ilha sem raiz começa
  no equipamento com mais ligações. Cabos fora da árvore são redundância (tracejados no mapa).
- **Equipamento fora:** o ping dele caiu (chave `icmpping` ou nome terminado em "ping"; "Ping Jitter" não conta);
  sem ping, todos os sensores avaliáveis caídos. Equipamento sem monitoramento nunca é dado como fora.
- **Causa raiz:** equipamento fora sem nenhum ancestral fora. Abaixo dele, tudo é **afetado** (mesmo o que
  não é monitorado), e os clientes (tenants) desses equipamentos entram no impacto.
- **Incidentes (§16):** os incidentes de equipamentos e PONs abaixo de uma causa raiz entram no incidente dela
  ("reúne OLT Norte, PON 1/1…"); sem topologia, a lista da §16 fica intacta.
- **Cobertura:** % dos equipamentos do NetBox com monitoramento; lista dos sem monitoramento e dos hosts
  monitorados que não estão no NetBox.

**Telas:** mapa vivo (`#/topologia`), colmeia em Dispositivos (ideia do widget *honeycomb* do Zabbix 7) e
"Caminho até o core" no detalhe do equipamento (ideia do *cable trace* do NetBox), com o salto onde quebrou.
São ideias de interface refeitas em código próprio; nada do front do Zabbix (AGPLv3) foi copiado.

**Aviso aos clientes (ideia do changelog do NOC Flex, texto próprio):** incidente com clientes ganha
"Copiar aviso", um texto curto sem jargão técnico (sem PON/ONU/OLT) para mandar no WhatsApp.

**LibreNMS (opcional, 2026-10-25):** lê `/api/v0/devices` e `/api/v0/resources/links` com `X-Auth-Token` (só leitura;
o LibreNMS é GPLv3, então só a API é usada). Vizinho inativo ou não cadastrado (`remote_device_id` 0) fica fora. O
mesmo equipamento no NetBox e no LibreNMS (nome sem caixa ou IP) vira um nó só; ligação que o NetBox não documenta entra
no mapa **pontilhada** e conta no subtítulo ("N ligações vistas só pelo LLDP"). A árvore de causa raiz usa essas
ligações também, então um caminho redundante descoberto tira equipamentos do "afetado". Sem NetBox, o LibreNMS sozinho
dá a topologia (sem clientes/tenants).

---

## 19. O que não entrou: NOC Flex

`sistema-nocflex.zip` não é open source: só traz instaladores (`docker-compose`, scripts), o sistema roda em
imagens fechadas `2flex/nocflex-*`, com "Copyright © 2025 - 2Flex Telecom" e validação de licença por servidor
(`FLEX_LICENSE_URL`, *phone-home* de hora em hora, carência de 2 dias). Não há código a juntar, e extrair as
imagens seria copiar software proprietário. O envio por WhatsApp segue pelo media type do Zabbix Netflex
(ou pela Evolution API, Apache 2.0, que o próprio NOC Flex usa por baixo).

---

## 20. Controles da visão (conceitos do Grafana Scenes, Apache 2.0, refeitos sem React)

Uma barra no topo da visão geral governa **todos** os blocos de uma vez, e o estado mora na URL
(`#/?pop=12&periodo=6&comparar=1&atualizar=0`): o link abre a mesma visão, e voltar/avançar funcionam.

| Controle | Valores | Regra |
|---|---|---|
| POP (variável) | toda a rede ou um grupo | recorta sensores, saúde, estados e incidentes pelo grupo; grupo inexistente volta para "toda a rede" |
| Período | 6 h, 24 h, 48 h | faixa por hora, disponibilidade e gráfico usam a mesma janela; valor fora da lista volta para 24 h |
| Comparar | liga/desliga | disponibilidade da janela anterior do mesmo tamanho, em pontos percentuais; com menos de 1/4 das horas com leitura, mostra "sem dado suficiente" em vez de inventar |
| Atualizar | desligado, 10 s, 30 s, 1 min, 5 min | troca a cadência da seção 2 nesta sessão; desligado = sem ciclo e rodapé com "—" |

O link só leva o que difere do padrão (24 h, toda a rede, sem comparação), para ficar curto. "Copiar link"
copia a visão para mandar no grupo do NOC.

---

## 21. Confiança no dado e reconhecer seguro (crítica Impeccable de 2026-10-25, nota 18/40)

**Estado da leitura** (sempre visível no topo da visão geral, ao lado do impacto):

| Estado | Quando | Texto |
|---|---|---|
| Ao vivo | última leitura boa há até 2,5 ciclos | "Ao vivo · leitura de HH:MM" |
| Desatualizado | passou de 2,5 ciclos sem leitura nova, mesmo sem erro | "Desatualizado · leitura de HH:MM" + faixa âmbar "Atualizar agora" |
| Sem conexão | 2 falhas seguidas (§2.1) | "Sem conexão desde HH:MM · leitura de HH:MM" + faixa vermelha **persistente** com a causa e "Tentar agora" |
| Desligado | cadência "desligado" (§20) | "Atualização desligada"; não vira "desatualizado" |

Erro técnico nunca aparece cru: vira problema e saída na língua do operador (token recusado → "confira o token em
Configuração"; sem resposta/CORS; erro interno; sem rede no computador; alarme já resolvido). Mensagem de erro fica
até ser dispensada; mensagem de informação some em 5 s. Avisos do sistema (licença, manutenção) ficam no fluxo da
página e nunca por cima do conteúdo.

**Reconhecer** (o único gesto que escreve fora do painel):
- abre uma confirmação na própria linha: "Reconhecer N alarmes de <causa>?";
- mensagem **obrigatória** (mínimo 3 caracteres: o que está sendo feito) e duração (até resolver, 30 min, 1 h, 4 h);
- botão vira "Enviando…" enquanto o Zabbix responde; erro volta legível e mantém a linha aberta;
- depois de gravar, o cartão mostra "Reconhecido por <nome> às HH:MM: “mensagem” · até HH:MM" com **Desfazer**
  por 15 min (no Zabbix, `event.acknowledge` com ação 16 + mensagem de registro);
- reconhecer e abrir tíquete têm pesos diferentes; copiar aviso é um link.

**Teclado e leitor de tela:** o foco volta ao mesmo elemento depois do redesenho de cada ciclo; a faixa de horas é um
único elemento lido pelas setas; "Pular para os incidentes" no topo; atalhos `j`/`k` (incidente seguinte/anterior),
`a` (reconhecer), `t` (tíquete), `/` (busca), `Esc` (cancela a confirmação); a região de anúncio só muda quando o
texto muda.

**Hierarquia da visão geral:** impacto (título da página) → incidentes, com "O que mudou" ao lado → apoio compacto
(sensores agora com um só denominador, pior PON, série de um sensor com problema, atualização). Sem "Saúde %", que
contradizia a disponibilidade.

**Casca (2026-10-25, padrão Grafana · Zabbix · NetBox):** menu lateral marinho com grupos Operação/Rede/Análise,
contagem de alarmes no item Alarmes e "Sensores por estado" no pé do menu; barra superior com trilha, busca, contadores
e troca de tema escuro/claro (`localStorage` `monit.tema`). A visão geral fica: 4 indicadores (clientes sem serviço,
incidentes, disponibilidade 24 h, leitura) → incidentes como **lista de problemas** (gravidade preenchida com o tempo
embaixo, impacto, causa, ações; a confirmação de reconhecer abre na linha de baixo) com "O que mudou" ao lado →
problemas por hora, sensores agora, pior PON e série do sensor. No celular o menu vira gaveta e as linhas viram blocos.
Esta tabela da §17 descreve a primeira versão em blocos; a ordem acima vale no lugar dela.

---

## Síntese da arquitetura observada

1. **Uma leitura genérica de tabela** atende quase todas as listas (árvore, sensores,
   alarmes, logs, tíquetes, bibliotecas), mudando só tipo de conteúdo, colunas, ordenação e
   filtros.
2. **Escrita** por endpoints de ação pequenos: prioridade, favorito, reconhecer, pausar,
   tíquete, posição no mapa e propriedade.
3. **Estado ao vivo** por polling (seção 2), não por WebSocket.
4. **Navegação parcial**: as telas trocam sem recarregar a página.
5. **Mapas** são o único módulo de tela livre (SVG); o resto é tabela.

## Limitações do estudo

- Análise estática do cliente mais a captura da tela de boas-vindas. Não foram executadas
  ações de escrita na instância.
- Regras marcadas **[I]** são inferência de comportamento. Os testes de
  `Monitoramento.Netflex` cobrem a nossa implementação, não o servidor original.
