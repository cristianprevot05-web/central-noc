# Monitoramento Netflex

Painel de monitoramento próprio. O comportamento foi estudado no PRTG (ver
[`../MONITORAMENTO.md`](../MONITORAMENTO.md)) e o projeto não usa código do PRTG. A coleta real
vem do **Zabbix Netflex**.

## Abrir

Dê dois cliques em `index.html`. Não precisa de build nem de servidor.

- **Demonstração:** abre com dados fictícios.
- **Zabbix:** em *Configuração*, escolha "Zabbix (API)" e preencha a URL (laboratório:
  `http://127.0.0.1:8760/zabbix`) e um token de API (no Zabbix: *Configurações do usuário ›
  API tokens*). Use um usuário só de leitura; para reconhecer alarmes, ele precisa da
  permissão de reconhecimento. O token fica só na aba do navegador.

## Ligar ao Zabbix e ao IXC (para usar de verdade)

1. Instale o Node.js (nodejs.org).
2. Dê dois cliques em **`Iniciar Monitoramento.cmd`**. O navegador abre em `http://localhost:8080`.
3. Na primeira vez abre o assistente **Primeiros passos**: cole o endereço e o token do Zabbix e do IXC e clique em **Salvar e testar**.

A **API do Monitoramento** (`api/servidor.mjs`, sem dependências) é quem fala com o Zabbix e com o IXC:
- os tokens ficam só em `api/config.json` (fora do Git), nunca no navegador;
- no Zabbix só passa leitura (`*.get`) e reconhecer alarme; no IXC só `listar`, e só nas tabelas do painel
  (logins, contratos, clientes, transmissores, caixas FTTH e cliente fibra);
- a configuração só pode ser gravada no próprio computador da API.

No IXC, crie um usuário só para o monitoramento, com permissão apenas de consulta nessas telas, e use o token dele.

## Testar

```bash
node --test                                                  # 58 testes (núcleo, Zabbix, NetBox e LibreNMS; 1 ao vivo pulado sem ZBX_URL)
ZBX_URL=http://127.0.0.1:8760/zabbix node --test             # inclui a checagem ao vivo da API
ZBX_URL=... ZBX_TOKEN=... node --test                        # ao vivo lendo hosts/itens/problemas
```

## Arquivos

| Arquivo | Papel |
|---|---|
| `core.js` | regras: estados, barra de status, ciclo de atualização, busca, alarmes, relatórios, tíquetes |
| `ixc.js` | logins do IXC → clientes on-line/sem internet, bloqueados por atraso, quedas por caixa (CTO) ou OLT, sinal da ONU |
| `simples.js` | painel simples (padrão) e assistente de primeiros passos |
| `api/servidor.mjs` | API local: serve o painel e lê Zabbix e IXC com os tokens guardados nela |
| `zabbix.js` | cliente JSON-RPC e conversão Zabbix → modelo (frescor 900 s, severidade, tags `netflex.*`, óptica, PON) |
| `data.js` | dados **fictícios** da demonstração |
| `app.js` | telas e rotas `#/…` |
| `netbox.js` | leitura do NetBox (token v1/v2, paginação), cabos → topologia, ligação com o monitorado (§18) |
| `librenms.js` | vizinhos LLDP/CDP do LibreNMS (API v0, só leitura) que completam os cabos do NetBox; ligação não documentada aparece pontilhada |
| `topologia.js` | mapa vivo da rede, colmeia de equipamentos e caminho até o core (§18) |
| `bento.js` | visão geral (§17, §20, §21): impacto e estado da leitura, incidentes, "o que mudou" e apoio compacto |
| `assets/` | logo Netflex e fonte Manrope (licença OFL em `OFL-Manrope.txt`) |
| `*.test.mjs` | testes por seção da especificação |

## O que o torna diferente

A tela inicial não é uma lista de alarmes: são **incidentes agrupados por causa** (PON ou
dispositivo), ordenados por **quantos clientes estão afetados**. Cada incidente se reconhece
de uma vez e vira tíquete em um clique (ver §16 da especificação). Visual: linguagem do NetBox
(menu lateral claro por grupos Operação/Rede/Análise, barra com busca à esquerda e contadores,
cartões de chave e valor, painéis com cabeçalho, incidentes como lista de problemas do
Zabbix, tabelas no estilo NetBox), tema **escuro e claro** (botão na barra, guardado em
`localStorage` `monit.tema`) e marca Netflex. Sistema visual em `DESIGN.md`; alternativas
antigas em `prototipos/direcoes.html`.

## Fontes que se juntam

- **Zabbix** (AGPLv3): coleta, triggers, problemas e histórico, via API JSON-RPC.
- **NetBox** (Apache 2.0): inventário, cabos e clientes (tenants), via API REST; em *Configuração*, URL e token
  só leitura. Libere a origem do painel em `CORS_ORIGIN_WHITELIST` do NetBox.
- **NOC Flex**: não entra (software fechado, ver §19); dele só a ideia do aviso aos clientes.

## O que cada lado faz

- **Zabbix:** coleta, triggers, problemas, histórico, mapas, ações e WhatsApp (media type).
- **Este painel:** barra de status com contadores, ciclo de 30 s com teste de conexão, busca
  agrupada, alarmes com reconhecimento, aba Óptica/PON com hipótese de queda em massa,
  relatório com percentil, tíquetes locais.
- **Não escreve** na configuração do Zabbix: pausar e editar mapa só funcionam na demonstração.

## Ideias de outros projetos (só a ideia; código próprio)

| De onde | O que virou aqui |
|---|---|
| NetBox (Apache 2.0) | listas com aba "Resultados N" e busca rápida; menu claro por grupos; cartões de chave e valor |
| netbox-topology-views | filtro no mapa por nome, papel, POP ou cliente |
| KusumaVision NMS (MIT) | cliente como identidade da ONU na óptica; paleta de comandos <kbd>Ctrl K</kbd> |
| openStatus / 21st.dev | linha do tempo de 24 h por equipamento em Dispositivos |
| Keep / 21st.dev | linha do tempo de eventos no detalhe do equipamento e do sensor |
| Finance Bento (componente enviado pelo usuário) | arco de tracinhos e número em matriz de pontos, dica flutuante de vidro, entrada dos widgets |
| Zabbix 7 (só o visual, sem código) | menu em seções, blocos por severidade, disponibilidade dos equipamentos, tabela de problemas, modo quiosque |

**Vista 3D da topologia:** em *Topologia › Mapa da rede › 3D*. O Three.js 0.160 vem do CDN jsDelivr só quando o 3D é aberto (mapa de importação no `index.html`); sem internet, o mapa 2D continua.

