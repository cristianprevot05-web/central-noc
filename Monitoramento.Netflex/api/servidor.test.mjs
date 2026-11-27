// Testes das regras da API do Monitoramento. Rode: node --test (na pasta Monitoramento.Netflex)
import test from "node:test";
import assert from "node:assert/strict";
import { zabbixPermitido, corpoIxc, TABELAS_IXC, semSegredo, caminhoSeguro } from "./servidor.mjs";

test("Zabbix: só leitura e reconhecer alarme passam", () => {
  assert.equal(zabbixPermitido({ method: "host.get" }), true);
  assert.equal(zabbixPermitido({ method: "apiinfo.version" }), true);
  assert.equal(zabbixPermitido({ method: "event.acknowledge", params: { action: 2 | 4 } }), true);
  assert.equal(zabbixPermitido({ method: "event.acknowledge", params: { action: 16 | 4 } }), true);
  assert.equal(zabbixPermitido({ method: "event.acknowledge", params: { action: 1 } }), false); // fechar problema
  assert.equal(zabbixPermitido({ method: "event.acknowledge", params: { action: 8 | 4 } }), false); // mudar severidade
  assert.equal(zabbixPermitido({ method: "host.delete" }), false);
  assert.equal(zabbixPermitido({ method: "user.update" }), false);
  assert.equal(zabbixPermitido({}), false);
});

test("IXC: só as tabelas do painel e filtro seguro", () => {
  assert.ok(TABELAS_IXC.has("radusuarios"));
  assert.ok(!TABELAS_IXC.has("fn_areceber")); // financeiro fica de fora
  assert.deepEqual(corpoIxc("radusuarios", { campo: "ativo", valor: "S" }, 2, 1000),
    { qtype: "radusuarios.ativo", query: "S", oper: "=", page: "2", rp: "1000", sortname: "radusuarios.id", sortorder: "asc" });
  assert.equal(corpoIxc("cliente", {}, 1, 10).oper, ">");
  assert.equal(corpoIxc("cliente", { campo: "id; drop" }, 1, 10).qtype, "cliente.id"); // campo estranho cai no padrão
});

test("estado não devolve token", () => {
  const s = semSegredo({ zabbix: { url: "http://z", token: "segredo" }, ixc: {} });
  assert.deepEqual(s, { zabbix: { url: "http://z", temToken: true }, ixc: { url: "", temToken: false } });
  assert.ok(!JSON.stringify(s).includes("segredo"));
});

test("arquivos: nada fora do painel, nem a pasta da API", () => {
  assert.ok(caminhoSeguro("/index.html"));
  assert.ok(caminhoSeguro("/"));
  assert.equal(caminhoSeguro("/../MONITORAMENTO.md"), null);
  assert.equal(caminhoSeguro("/api/config.json"), null);
  assert.equal(caminhoSeguro("/%2e%2e/%2e%2e/segredo"), null);
  assert.equal(caminhoSeguro("/.git/config"), null);
});
