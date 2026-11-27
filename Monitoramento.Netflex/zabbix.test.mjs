// Testes da fonte Zabbix (§14 e §15). Rode: node --test
// Ao vivo (opcional): ZBX_URL=http://127.0.0.1:8760/zabbix [ZBX_TOKEN=...] node --test
import test from "node:test";
import assert from "node:assert/strict";
import "./core.js";
import "./zabbix.js";
const M = globalThis.Monit, Z = globalThis.MonitZabbix;
const NOW = 1_800_000_000_000, NOWS = NOW / 1000;

// resposta falsa da API: registra cada chamada
function fakeFetch(results) {
  const calls = [];
  const fn = async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push({ url, headers: init.headers, method: body.method, params: body.params });
    const r = results[body.method];
    if (r && r.http) return { ok: false, status: r.http, json: async () => ({}) };
    return { ok: true, status: 200, json: async () => (r && r.error ? { jsonrpc: "2.0", error: r.error, id: 1 } : { jsonrpc: "2.0", result: r, id: 1 }) };
  };
  fn.calls = calls;
  return fn;
}

const RAW = {
  hosts: [
    { hostid: "10", host: "olt-centro", name: "OLT Centro", status: "0", maintenance_status: "0", hostgroups: [{ groupid: "5", name: "POP Centro" }],
      tags: [{ tag: "netflex.kind", value: "olt" }, { tag: "netflex.olt", value: "OLT-C" }], interfaces: [{ ip: "10.20.0.2" }] },
    { hostid: "11", host: "bng", name: "BNG", status: "0", maintenance_status: "1", hostgroups: [{ groupid: "6", name: "Core" }], tags: [], interfaces: [] },
    { hostid: "12", host: "sw", name: "Switch", status: "0", maintenance_status: "0", hostgroups: [], tags: [], interfaces: [] },
  ],
  items: [
    { itemid: "100", hostid: "10", name: "ICMP ping", key_: "icmpping", lastvalue: "1", lastclock: String(NOWS - 30), units: "", status: "0", state: "0", value_type: "3", tags: [], triggers: [{ triggerid: "900" }] },
    { itemid: "101", hostid: "10", name: "ONU 1/1:1 RX", key_: "onu.rx[1]", lastvalue: "-26.5", lastclock: String(NOWS - 60), units: "dBm", status: "0", state: "0", value_type: "0",
      tags: [{ tag: "netflex.metric", value: "optical_rx" }, { tag: "netflex.pon", value: "1/1" }, { tag: "netflex.onu_id", value: "1" }, { tag: "netflex.client_name", value: "Cliente A" }], triggers: [] },
    { itemid: "102", hostid: "10", name: "Temperatura", key_: "temp", lastvalue: "48", lastclock: String(NOWS - 2000), units: "°C", status: "0", state: "0", value_type: "0", tags: [], triggers: [] },
    { itemid: "103", hostid: "10", name: "Uptime", key_: "uptime", lastvalue: "", lastclock: "0", units: "s", status: "0", state: "1", error: "Timeout", value_type: "3", tags: [], triggers: [] },
    { itemid: "104", hostid: "11", name: "Sessões PPPoE", key_: "pppoe.count", lastvalue: "900", lastclock: String(NOWS - 10), units: "", status: "0", state: "0", value_type: "3", tags: [], triggers: [{ triggerid: "901" }] },
    { itemid: "105", hostid: "12", name: "Descrição", key_: "sysdescr", lastvalue: "RouterOS", lastclock: String(NOWS - 10), units: "", status: "1", state: "0", value_type: "4", tags: [], triggers: [] },
    { itemid: "106", hostid: "99", name: "Órfão", key_: "x", lastvalue: "1", lastclock: String(NOWS), status: "0", state: "0", value_type: "3", tags: [], triggers: [] },
  ],
  problems: [
    { eventid: "5001", objectid: "900", name: "OLT Centro sem resposta", severity: "4", acknowledged: "0", clock: String(NOWS - 120) },
    { eventid: "5002", objectid: "900", name: "Perda de pacotes", severity: "2", acknowledged: "0", clock: String(NOWS - 60) },
    { eventid: "5003", objectid: "777", name: "Trigger sem item lido", severity: "3", acknowledged: "1", clock: String(NOWS - 30) },
  ],
};

test("rpc: Bearer, sem auth no apiinfo, erros da API e HTTP", async () => {
  const f = fakeFetch({ "apiinfo.version": "8.0.0", "host.get": [], "item.get": { error: { message: "Not authorized.", data: "Session terminated" } }, "map.get": { http: 500 } });
  const cfg = { url: "http://zbx/zabbix/", token: "T", fetch: f };
  assert.equal(await Z.rpc(cfg, "apiinfo.version"), "8.0.0");
  assert.equal(f.calls[0].url, "http://zbx/zabbix/api_jsonrpc.php", "barra final normalizada");
  assert.equal(f.calls[0].headers.Authorization, undefined);
  await Z.rpc(cfg, "host.get", {});
  assert.equal(f.calls[1].headers.Authorization, "Bearer T");
  await assert.rejects(Z.rpc(cfg, "item.get"), /Not authorized\. Session terminated/);
  await assert.rejects(Z.rpc(cfg, "map.get"), /HTTP 500/);
});

test("tags: só netflex.*, ambígua descartada, valor com controle descartado", () => {
  assert.deepEqual(Z.tagMap([{ tag: "netflex.pon", value: "1/1" }, { tag: "other", value: "x" }, { tag: "netflex.olt", value: "A" }, { tag: "netflex.olt", value: "B" },
    { tag: "netflex.vlan", value: "10" }, { tag: "netflex.vlan", value: "10" }, { tag: "netflex.serial", value: "a\nb" }]), { "netflex.pon": "1/1", "netflex.vlan": "10" });
  assert.deepEqual(Z.tagMap(undefined), {});
});

test("métrica candidata pelo nome (só indicação)", () => {
  assert.equal(Z.candidateMetric("SFP RX power", "sfp.rx", "dBm"), "optical_rx");
  assert.equal(Z.candidateMetric("Laser transmit", "x", "dbm"), "optical_tx");
  assert.equal(Z.candidateMetric("SFP RX power", "sfp.rx", "mW"), null, "sem dBm não é óptica");
  assert.equal(Z.candidateMetric("PPPoE active sessions", "x", ""), "pppoe_sessions");
  assert.equal(Z.candidateMetric("ONU status", "x", ""), "onu_status");
  assert.equal(Z.candidateMetric("CPU", "cpu", "%"), null);
});

test("frescor: desabilitado, sem suporte, ausente, futuro, velho (> 900 s), recente", () => {
  const base = { status: "0", state: "0", lastvalue: "1" };
  assert.equal(Z.observation({ ...base, status: "1", lastclock: NOWS }, NOWS).state, "disabled");
  assert.deepEqual(Z.observation({ ...base, state: "1", error: "Timeout", lastclock: NOWS }, NOWS), { state: "unsupported", reason: "Timeout" });
  assert.equal(Z.observation({ ...base, lastclock: "0" }, NOWS).state, "missing");
  assert.equal(Z.observation({ ...base, lastvalue: undefined, lastclock: NOWS }, NOWS).state, "missing");
  assert.deepEqual(Z.observation({ ...base, lastclock: NOWS + 5 }, NOWS), { state: "missing", reason: "future_timestamp" });
  assert.equal(Z.observation({ ...base, lastclock: NOWS - 900 }, NOWS).state, "fresh", "900 s exatos ainda vale");
  assert.equal(Z.observation({ ...base, lastclock: NOWS - 901 }, NOWS).state, "stale");
});

test("severidade Zabbix -> estado", () => {
  assert.equal(Z.severityStatus("5", "0"), "down");
  assert.equal(Z.severityStatus(4, "1"), "downack");
  assert.equal(Z.severityStatus("3", "1"), "partialdown", "reconhecer só muda Down");
  assert.equal(Z.severityStatus("2"), "warning");
  assert.equal(Z.severityStatus("1"), "unusual");
  assert.equal(Z.severityStatus("0"), "unusual");
});

test("toModel: árvore, estados, dimensões, órfão e registros", () => {
  const m = Z.toModel(RAW, NOW);
  const s = Object.fromEntries(m.sensors.map((x) => [x.id, x]));
  assert.equal(m.sensors.length, 6, "item de host desconhecido fica de fora");
  assert.equal(s.i100.status, "down", "pior problema do trigger");
  assert.deepEqual(s.i100.eventids, ["5001", "5002"]);
  assert.match(s.i100.message, /sem resposta · Perda/);
  assert.equal(s.i101.status, "up");
  assert.deepEqual(s.i101.dims, { olt: "OLT-C", pon: "1/1", vlan: "", onu: "1", serial: "", clientId: "", clientName: "Cliente A", erp: "" }, "olt herdado da tag do host");
  assert.deepEqual([s.i101.metric, s.i101.metricSource, s.i101.lastValue, s.i101.unit], ["optical_rx", "tag", -26.5, "dBm"]);
  assert.deepEqual([s.i102.status, s.i102.observation], ["unknown", "stale"]);
  assert.match(s.i102.message, /desatualizada/);
  assert.deepEqual([s.i103.status, s.i103.message], ["unknown", "Item sem suporte: Timeout"]);
  assert.equal(s.i104.status, "paused", "host em manutenção");
  assert.equal(s.i104.metricSource, "candidate");
  assert.deepEqual([s.i105.status, s.i105.lastValue, s.i105.text], ["paused", null, "RouterOS"]);
  const tree = M.buildTree(m.objects, null);
  assert.equal(tree.length, 1); assert.equal(tree[0].id, "zbx"); assert.equal(tree[0].status, "down");
  assert.deepEqual(tree[0].children.map((g) => g.name).sort(), ["Core", "POP Centro", "Sem grupo"]);
  assert.deepEqual(M.pathOf(m.objects, "i101").map((o) => o.id), ["zbx", "g5", "h10", "i101"]);
  assert.equal(m.logs.length, 3);
  assert.deepEqual(m.logs.find((l) => l.message === "Trigger sem item lido"), { t: (NOWS - 30) * 1000, objectId: "zbx", object: "Zabbix", status: "partialdown", message: "Trigger sem item lido" });
  assert.deepEqual(M.alarms(m.sensors).map((x) => x.id), ["i100"]);
  assert.deepEqual(M.search(m.objects, "olt").map((g) => g.type), ["device", "sensor"], "sensor casa pela mensagem do problema");
});

test("fetchAll chama host/item/problem com os campos certos", async () => {
  const f = fakeFetch({ "host.get": RAW.hosts, "item.get": RAW.items, "problem.get": RAW.problems });
  const m = await Z.fetchAll({ url: "http://zbx", token: "T", fetch: f }, NOW);
  assert.equal(m.sensors.length, 6);
  const by = Object.fromEntries(f.calls.map((c) => [c.method, c.params]));
  assert.deepEqual(by["host.get"].selectHostGroups, ["groupid", "name"]);
  assert.equal(by["item.get"].templated, false);
  assert.deepEqual(by["item.get"].selectTriggers, ["triggerid"]);
  assert.equal(by["problem.get"].recent, false);
});

test("reconhecer: bits de ação, mensagem e supressão", async () => {
  assert.deepEqual(Z.ackParams(["1"], "", 0, NOW), { eventids: ["1"], action: 2 });
  assert.deepEqual(Z.ackParams(["1", "2"], "  fibra  ", 0, NOW), { eventids: ["1", "2"], message: "fibra", action: 6 });
  assert.deepEqual(Z.ackParams(["1"], "x", 30, NOW), { eventids: ["1"], message: "x", suppress_until: NOWS + 1800, action: 38 });
  assert.throws(() => Z.ackParams([], "x", 0, NOW), /sem problema/);
  const f = fakeFetch({ "event.acknowledge": { eventids: ["1"] } });
  await Z.acknowledge({ url: "u", token: "T", fetch: f }, ["1"], "ok", 0, NOW);
  assert.equal(f.calls[0].method, "event.acknowledge");
});

test("desfazer reconhecimento no Zabbix: ação 16 + mensagem", async () => {
  assert.deepEqual(Z.unackParams(["1", "2"]), { eventids: ["1", "2"], action: 20, message: "Reconhecimento desfeito no painel" });
  assert.deepEqual(Z.unackParams(["1"], " engano "), { eventids: ["1"], action: 20, message: "engano" });
  assert.throws(() => Z.unackParams([]), /sem evento/);
  const f = fakeFetch({ "event.acknowledge": { eventids: ["1"] } });
  await Z.unacknowledge({ url: "u", token: "T", fetch: f }, ["1"]);
  assert.equal(f.calls[0].params.action, 20);
});

test("histórico e mapas nativos", async () => {
  const f = fakeFetch({ "history.get": [{ clock: "100", value: "1.5" }, { clock: "160", value: "x" }] });
  const h = await Z.history({ url: "u", token: "T", fetch: f }, { itemid: "101", valueType: 0 }, 50_000);
  assert.deepEqual(h, [{ t: 100000, v: 1.5 }], "valor não numérico descartado");
  assert.deepEqual(f.calls[0].params.itemids, ["101"]); assert.equal(f.calls[0].params.time_from, 50);
  const maps = Z.mapsFrom([{ sysmapid: "3", name: "NOC", selements: [
    { elementtype: "0", elements: [{ hostid: "10" }], x: "40", y: "80" }, { elementtype: "3", elements: [{ groupid: "5" }], x: "1", y: "2" },
    { elementtype: "4", elements: [], x: "0", y: "0" }] }]);
  assert.deepEqual(maps, [{ id: "m3", type: "map", name: "NOC", readOnly: true, items: [{ objectId: "h10", top: 80, left: 40 }, { objectId: "g5", top: 2, left: 1 }] }]);
});

test("§15 nível óptico com limites configuráveis", () => {
  assert.equal(Z.opticalLevel(-19), "ok");
  assert.equal(Z.opticalLevel(-25), "ok", "-25 exato ainda ok");
  assert.equal(Z.opticalLevel(-25.1), "warning");
  assert.equal(Z.opticalLevel(-27.5), "critical");
  assert.equal(Z.opticalLevel(-7.9), "high");
  assert.equal(Z.opticalLevel(null), "unknown");
  assert.equal(Z.opticalLevel(-24, { warn: -23 }), "warning");
});

test("§15 queda em massa por PON: OLT+PON, mínimo de ONUs e leitura velha não conta", () => {
  const onu = (olt, pon, status, observation = "fresh") => ({ metric: "optical_rx", status, observation, dims: { olt, pon } });
  const list = [onu("A", "1/1", "down"), onu("A", "1/1", "down"), onu("A", "1/1", "down"), onu("A", "1/1", "up"), onu("A", "1/1", "up", "stale"),
    onu("B", "1/1", "down"), onu("B", "1/1", "down"), { metric: "cpu", status: "down", dims: { olt: "A", pon: "1/1" } }, onu("", "1/1", "down")];
  const r = Z.ponSummary(list);
  assert.deepEqual(r.map((p) => [p.key, p.total, p.problem, p.unknown, p.massOutage]), [["A / 1/1", 4, 3, 1, true], ["B / 1/1", 2, 2, 0, false]]);
  assert.equal(Z.ponSummary(list, { ratio: 0.8 })[0].massOutage, false);
  assert.deepEqual(Z.ponSummary([]), []);
});

test("relatório com histórico sem estado não inventa disponibilidade", () => {
  const r = M.sensorReport([{ t: 1, v: 2 }, { t: 2, v: 4 }], 0, 10, 95);
  assert.deepEqual([r.availability, r.avg, r.samples], [null, 3, 2]);
});

test("ao vivo: Zabbix responde (só com ZBX_URL)", { skip: !process.env.ZBX_URL }, async () => {
  const cfg = { url: process.env.ZBX_URL, token: process.env.ZBX_TOKEN };
  assert.match(await Z.rpc(cfg, "apiinfo.version"), /^\d+\.\d+/);
  if (!cfg.token) return;
  const m = await Z.fetchAll(cfg);
  assert.ok(Array.isArray(m.sensors));
  for (const s of m.sensors) assert.ok(M.STATUS[s.status], `estado válido em ${s.id}`);
});
