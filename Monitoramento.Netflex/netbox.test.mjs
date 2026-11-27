// Testes da fonte NetBox e da topologia (§18). Rode: node --test
import test from "node:test";
import assert from "node:assert/strict";
import "./core.js";
import "./netbox.js";
const M = globalThis.Monit, N = globalThis.MonitNetBox;

const dev = (id, name, role, extra) => Object.assign({ id, name, display: name, role: { slug: role, name: role }, site: { name: "POP" }, tenant: null, primary_ip4: null }, extra);
const iface = (devId, name) => ({ object_type: "dcim.interface", object_id: devId * 100, object: { name, device: { id: devId, name: "d" + devId } } });
const cable = (id, a, b, status = "connected") => ({ id, status: { value: status }, a_terminations: [iface(a, "eth0")], b_terminations: [iface(b, "eth1")] });

test("token: v1 vira Token, v2 (nbt_) vira Bearer", () => {
  assert.equal(N.authHeader("abc123"), "Token abc123");
  assert.equal(N.authHeader("nbt_k1.segredo"), "Bearer nbt_k1.segredo");
});

test("listagem segue a paginação e repassa o erro da API", async () => {
  const calls = [];
  const pages = { "http://nb/api/dcim/devices/?limit=1000": { results: [1, 2], next: "http://nb/api/dcim/devices/?limit=1000&offset=2" },
    "http://nb/api/dcim/devices/?limit=1000&offset=2": { results: [3], next: null } };
  const fetch = async (url, init) => { calls.push([url, init.headers.Authorization]); return { ok: true, json: async () => pages[url] }; };
  assert.deepEqual(await N.list({ url: "http://nb/", token: "t", fetch }, "/dcim/devices/"), [1, 2, 3]);
  assert.deepEqual(calls.map((c) => c[1]), ["Token t", "Token t"]);
  const bad = async () => ({ ok: false, status: 403, json: async () => ({ detail: "Invalid token" }) });
  await assert.rejects(N.list({ url: "http://nb", token: "x", fetch: bad }, "dcim/cables"), /NetBox HTTP 403: Invalid token/);
});

test("grafo: só cabos conectados entre interfaces de equipamentos diferentes, sem repetir", () => {
  const devices = [dev(1, "BGP Borda", "core"), dev(2, "OLT Centro", "olt", { tenant: { name: "Cliente A" }, primary_ip4: { address: "10.20.0.2/24" } }), dev(3, "Switch", "switch")];
  const cables = [cable(10, 1, 2), cable(11, 2, 1), cable(12, 2, 3, "planned"), cable(13, 3, 3),
    { id: 14, status: "connected", a_terminations: [{ object_type: "circuits.circuittermination", object_id: 5, object: {} }], b_terminations: [iface(3, "x")] },
    cable(15, 3, 99)];
  const g = N.toGraph(devices, cables);
  assert.deepEqual(g.links, [{ a: "nb1", b: "nb2", cable: 10 }]);
  const olt = g.nodes.find((n) => n.id === "nb2");
  assert.deepEqual([olt.tenant, olt.ip, olt.role], ["Cliente A", "10.20.0.2", "olt"]);
});

test("ligação NetBox ↔ monitorado por nome ou IP e lista de cobertura", () => {
  const nodes = N.toGraph([dev(1, "BGP Borda", "core"), dev(2, "olt-x", "olt", { primary_ip4: { address: "10.0.0.9/32" } }), dev(3, "CPE Ana", "cpe")], []).nodes;
  const objects = [{ id: "h1", type: "device", name: "bgp borda " }, { id: "h2", type: "device", name: "OLT X", host: "10.0.0.9" }, { id: "h3", type: "device", name: "Sobra" }, { id: "s1", type: "sensor", name: "CPE Ana" }];
  const r = N.match(nodes, objects);
  assert.deepEqual(nodes.map((n) => n.objectId), ["h1", "h2", undefined]);
  assert.deepEqual(r.unmonitored.map((n) => n.name), ["CPE Ana"]);
  assert.deepEqual(r.unlinked.map((o) => o.id), ["h3"]);
});

test("árvore: começa nas raízes core/borda; ilha sem raiz começa no nó mais ligado", () => {
  const g = N.toGraph([dev(1, "core", "core"), dev(2, "a", "x"), dev(3, "b", "x"), dev(4, "ilha1", "x"), dev(5, "ilha2", "x"), dev(6, "ilha3", "x")],
    [cable(1, 1, 2), cable(2, 2, 3), cable(3, 1, 3), cable(4, 4, 5), cable(5, 5, 6)]);
  const t = N.tree(g.nodes, g.links);
  assert.deepEqual(t.parent, { nb2: "nb1", nb3: "nb1", nb4: "nb5", nb6: "nb5" });
  assert.deepEqual([t.depth.nb1, t.depth.nb5, t.depth.nb6], [0, 0, 1]);
});

test("§18 equipamento fora: pelo ping, ou todos os avaliáveis caídos", () => {
  assert.equal(M.deviceDown([{ name: "Ping", status: "down" }, { name: "CPU", status: "up" }]), true);
  assert.equal(M.deviceDown([{ name: "ICMP ping", key: "icmpping", status: "up" }, { name: "CPU", status: "down" }]), false, "ping ok vence");
  assert.equal(M.deviceDown([{ name: "Ping Jitter", status: "down" }, { name: "CPU", status: "up" }]), false, "Ping Jitter não é ping");
  assert.equal(M.deviceDown([{ name: "A", status: "down" }, { name: "B", status: "downack" }, { name: "C", status: "paused" }]), true);
  assert.equal(M.deviceDown([{ name: "A", status: "paused" }]), false);
  assert.equal(M.deviceDown([]), false);
});

test("§18 causa raiz: ancestral fora absorve os de baixo, impacto conta descendentes e clientes", () => {
  const graph = { nodes: [{ id: "core" }, { id: "radio" }, { id: "sw", tenant: "" }, { id: "olt" }, { id: "cpe1", tenant: "Ana" }, { id: "cpe2", tenant: "Bia" }, { id: "cpe3", tenant: "Ana" }, { id: "olt2" }],
    parent: { radio: "core", sw: "radio", olt: "sw", cpe1: "sw", cpe2: "olt", cpe3: "olt", olt2: "core" } };
  const roots = M.topologyImpact(graph, new Set(["radio", "olt", "olt2", "fantasma"]));
  assert.deepEqual(roots.map((r) => [r.id, r.below.length, r.downBelow, r.tenants]), [["radio", 5, ["olt"], ["Ana", "Bia"]], ["olt2", 0, [], []]]);
  assert.deepEqual(M.topologyImpact(graph, new Set()), []);
  const ciclo = { nodes: [{ id: "a" }, { id: "b" }], parent: { a: "b", b: "a" } };
  assert.deepEqual(M.topologyImpact(ciclo, new Set(["a"])).map((r) => r.id), [], "pai em ciclo (dado ruim) não trava a subida");
});

test("§18 incidentes de baixo entram no da causa raiz", () => {
  const s = (id, parentId, status, client) => ({ id, name: id, parentId, status, history: [], dims: client ? { clientName: client } : undefined });
  // formato real vem de M.incidents (com gravidade, impacto e ordem)
  const incidents = M.incidents([], [s("ping-r", "o1", "down"), s("ping-o", "o2", "down"), s("bgp", "o9", "warning"),
    Object.assign(s("onu1", "o2", "down", "Carla"), { dims: { olt: "OLT Norte", pon: "1/1", clientName: "Carla" } })])
    .map((i) => Object.assign(i, { title: { "dev:o1": "Rádio", "dev:o2": "OLT Norte", "pon:OLT Norte/1/1": "PON 1/1", "dev:o9": "BGP" }[i.key] }));
  const roots = [{ id: "nbR", below: ["nbO", "nbC"], downBelow: ["nbO"], tenants: ["Ana"] }];
  const nodeOfObject = new Map([["o1", "nbR"], ["o2", "nbO"]]);
  const nodeById = new Map([["nbR", { id: "nbR", name: "Rádio PTP Norte", objectId: "o1" }]]);
  const out = M.mergeByTopology(incidents, roots, nodeOfObject, nodeById);
  assert.deepEqual(out.map((i) => i.title), ["Rádio PTP Norte", "BGP"]);
  const r = out[0];
  assert.deepEqual([r.kind, r.objectId, r.sensors.length, r.clients, r.impactLabel, r.below, r.downBelow], ["root", "o1", 3, 2, "2 clientes", 2, 1]);
  assert.deepEqual(r.merged.slice().sort(), ["OLT Norte", "PON 1/1", "Rádio"]);
  assert.deepEqual(M.mergeByTopology(incidents, [], nodeOfObject, nodeById), incidents, "sem topologia, nada muda");
});

test("aviso aos clientes: texto pronto, sem jargão interno", () => {
  const t = M.customerNotice({ title: "Rádio PTP Norte", since: new Date(2026, 9, 24, 14, 5).getTime() }, 0);
  assert.match(t, /região atendida por Rádio PTP Norte desde 14:05/);
  assert.doesNotMatch(t, /PON|ONU|OLT|severidade|Zabbix/);
});
