# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- **Operador do NOC da Netflex** (provedor de internet): acompanha a rede horas seguidas numa estação de mesa, decide o que atacar primeiro, reconhece alarmes e abre tíquetes.
- **Telão do NOC**: a mesma informação lida de longe, sem interação.
- **Técnico de plantão** (celular) e **técnico em campo** (notebook, em POP ou no cliente): precisam saber o que caiu, onde e desde quando, e reconhecer o alarme fora do NOC.
- **Outros provedores** (futuro): o produto nasce no NOC da Netflex e depois será oferecido a outros ISPs, como o Netflex ERP.

## Product Purpose

Responder primeiro **quem está sem serviço e por quê**, em vez de listar objeto por objeto o que está com problema. O sucesso é o operador chegar à causa raiz e ao impacto em clientes sem montar o raciocínio de cabeça, e agir dali mesmo: reconhecer, abrir tíquete, avisar os clientes.

## Positioning

PRTG e Zabbix são centrados no **objeto monitorado**. O Monitoramento Netflex é centrado no **impacto no cliente**:
- os alarmes viram **incidentes agrupados por causa** (PON, ou o equipamento de cima na topologia do NetBox);
- os incidentes são ordenados por **clientes afetados**;
- cada incidente se reconhece de uma vez e vira tíquete ou aviso aos clientes.

## Operating Context

- A coleta real fica no **Zabbix** (API JSON-RPC); o inventário, os cabos e os clientes (tenants) vêm do **NetBox** (API REST). O painel lê os dois direto do navegador, sem backend próprio.
- Ciclo de atualização (padrão 30 s) com teste de conexão; o estado da visão (POP, período, comparação, cadência) fica na URL, para mandar o link no grupo do NOC.
- Mesma base de uso em estação de mesa, telão, celular e notebook.
- Termos do domínio: POP, OLT, PON, ONU, CPE, RX em dBm, PPPoE/BNG, causa raiz, reconhecer, tíquete.

## Capabilities and Constraints

- **Pronto:** incidentes por impacto, topologia e causa raiz, cobertura do monitoramento, óptica e PON, alarmes, tíquetes locais, relatórios com percentil, busca, mapa vivo, colmeia, caminho até o core, controles de visão.
- **Técnico:** HTML/CSS/JS sem build e sem framework; abre por `file://`; testes com `node --test`. Tokens só de leitura nas fontes, guardados só na sessão do navegador. A única escrita no Zabbix é reconhecer o alarme.
- **Não entra:** código, telas ou marca de software fechado (NOC Flex, PRTG). Deles, só comportamento observado e ideias refeitas.
- **Em aberto:** modelo comercial e configuração por cliente para outros provedores; envio real de WhatsApp (via media type do Zabbix ou Evolution API); backend próprio se um dia for preciso guardar tíquetes e preferências fora do navegador.

## Brand Commitments

Marca **Netflex**: logo oficial e fonte Manrope (licença OFL) em `assets/`, os tokens de cor da marca e o laranja reservado para ação. Interface e textos em **português do Brasil**.

Padrão visual escolhido pelo usuário em 2026-10-25: o **console da categoria**, no nível de acabamento de **Grafana, Zabbix e NetBox**, executado sem ironia nem enfeite próprio. Isso inclui menu lateral, barra de tempo e atualização, painéis com cabeçalho e tabelas limpas. A interface tem **tema escuro e claro**, com troca.

## Evidence on Hand

- Especificação de comportamento: `../MONITORAMENTO.md` (§0 a §20).
- Dados de demonstração **fictícios** em `data.js`, incluindo um inventário NetBox fictício. Não há dados reais de clientes, depoimentos nem números de produção.
- Um laboratório Zabbix 8.0 local respondeu a `apiinfo.version`. A leitura com token de um Zabbix ou NetBox reais ainda não foi testada.

## Product Principles

1. **Impacto antes de objeto:** toda tela começa por quem está sem serviço e por quê.
2. **Uma causa, um incidente:** o que caiu por causa de outro equipamento não vira alarme separado.
3. **Agir de onde se vê:** reconhecer, abrir tíquete e avisar o cliente sem trocar de ferramenta.
4. **Honestidade do dado:** leitura velha, ausente ou sem histórico aparece como tal, nunca como 0% ou 100% inventado.
5. **Funcionalidade própria, não cópia:** dos concorrentes e projetos fechados, só o comportamento estudado.
