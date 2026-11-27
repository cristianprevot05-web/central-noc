// Testes da fonte IXC. Rode: node --test
import test from "node:test";
import assert from "node:assert/strict";
import "./ixc.js";
const X = globalThis.MonitIXC;

const login = (id, extra) => Object.assign({ id, login: "l" + id, id_cliente: id, id_contrato: id, ativo: "S", online: "S", id_transmissor: 1, id_caixa_ftth: 7 }, extra);
const contrato = (id, extra) => Object.assign({ id, status: "A", status_internet: "A" }, extra);

test("data do IXC vira hora local; vazio e zerado viram null", () => {
  assert.equal(X.quando("2026-10-26 08:15:00"), new Date(2026, 9, 26, 8, 15, 0).getTime());
  assert.equal(X.quando("0000-00-00 00:00:00"), null);
  assert.equal(X.quando(""), null);
});

test("sinal em palavras simples", () => {
  assert.equal(X.sinal("-21.5").nivel, "bom");
  assert.equal(X.sinal("-26,1").nivel, "fraco");
  assert.equal(X.sinal(-29).nivel, "ruim");
  assert.equal(X.sinal("-5").nivel, "alto");
  assert.equal(X.sinal("0").nivel, "sem");
});

test("bloqueio por atraso não é queda; contrato desativado sai da conta", () => {
  assert.equal(X.situacao(login(1, { online: "N" }), contrato(1, { status_internet: "FA" })), "bloqueado");
  assert.equal(X.situacao(login(1, { online: "N" }), contrato(1, { status_internet: "D" })), "inativo");
  assert.equal(X.situacao(login(1, { online: "N" }), contrato(1)), "offline");
  assert.equal(X.situacao(login(1, { online: "SS" }), contrato(1)), "sem_status");
});

test("queda em massa por caixa: 3+ fora e metade ou mais do lugar", () => {
  const logins = [1, 2, 3, 4].map((i) => login(i, { online: i <= 3 ? "N" : "S", ultima_conexao_final: `2026-10-26 0${i}:00:00` }))
    .concat([login(5, { online: "N", id_caixa_ftth: 9 }), login(6, { online: "N", id_caixa_ftth: 9 }), login(7, { online: "S", id_caixa_ftth: 9 }), login(8, { online: "N", id_caixa_ftth: 9 })])
    .concat([login(9, { online: "N", id_caixa_ftth: 9 })]);
  const contratos = logins.map((l) => contrato(l.id, l.id === 9 ? { status_internet: "CA" } : {}));
  const m = X.toModel({ logins, contratos, clientes: [{ id: 1, razao: "Ana" }], transmissores: [{ id: 1, descricao: "OLT Centro", ip: "10.20.0.2" }],
    caixas: [{ id: 7, descricao: "CTO-07" }, { id: 9, descricao: "CTO-09" }], fibra: [{ id_login: 1, sinal_rx: "-27.5" }] });
  assert.deepEqual(m.resumo, { total: 9, online: 2, offline: 6, bloqueados: 1, semStatus: 0 });
  assert.deepEqual(m.lugares.map((g) => [g.nome, g.offline, g.total, g.massa]), [["CTO-07", 3, 4, true], ["CTO-09", 3, 4, true]]);
  assert.equal(m.lugares[0].desde, new Date(2026, 9, 26, 1, 0, 0).getTime()); // a primeira queda do lugar
  assert.equal(m.clientes[0].nome, "Ana");
  assert.equal(m.clientes[0].sinal.nivel, "ruim");
});

test("cliente isolado fora não é queda em massa", () => {
  const logins = [login(1, { online: "N" }), login(2), login(3), login(4)];
  const m = X.toModel({ logins, contratos: logins.map((l) => contrato(l.id)), caixas: [{ id: 7, descricao: "CTO-07" }] });
  assert.equal(m.lugares.length, 1);
  assert.equal(m.lugares[0].massa, false);
});

test("transmissor do IXC liga ao equipamento do Zabbix por IP ou nome", () => {
  const objs = [{ id: 110, type: "device", name: "OLT Centro", host: "10.20.0.2" }, { id: 121, type: "device", name: "OLT Norte", host: "10.30.0.3" }];
  assert.equal(X.ligarZabbix({ transmissor: { ip: "10.30.0.3", nome: "x" } }, objs).id, 121);
  assert.equal(X.ligarZabbix({ transmissor: { ip: "", nome: "olt centro " } }, objs).id, 110);
  assert.equal(X.ligarZabbix({ transmissor: null }, objs), null);
});

test("listar pela API e repassar o erro", async () => {
  const ok = async (url) => ({ ok: true, json: async () => ({ total: 1, registros: [{ id: 1, u: url }] }) });
  const r = await X.listar("/api/ixc/", "radusuarios", { campo: "ativo", valor: "S" }, ok);
  assert.equal(r[0].u, "/api/ixc/radusuarios?campo=ativo&valor=S");
  const bad = async () => ({ ok: false, status: 502, json: async () => ({ erro: "IXC recusou o token" }) });
  await assert.rejects(X.listar("/api/ixc", "cliente", {}, bad), /IXC: IXC recusou o token/);
});
