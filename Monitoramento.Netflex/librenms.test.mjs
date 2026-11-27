// Testes da fonte LibreNMS (§18). Rode: node --test
import test from "node:test";
import assert from "node:assert/strict";
import "./netbox.js";
import "./librenms.js";
const N = globalThis.MonitNetBox, L = globalThis.MonitLibreNMS;

const dev = (id, sysName, ip) => ({ device_id: id, hostname: ip || `h${id}`, sysName, ip: ip || "", type: "network", os: "routeros", location: "POP" });
const link = (a, b, extra) => Object.assign({ local_device_id: a, remote_device_id: b, active: 1, protocol: "lldp" }, extra);

test("API: manda X-Auth-Token e repassa o erro", async () => {
  let seen;
  const ok = async (url, init) => { seen = [url, init.headers["X-Auth-Token"]]; return { ok: true, json: async () => ({ status: "ok", links: [1] }) }; };
  assert.deepEqual(await L.get({ url: "http://lnms/", token: "t", fetch: ok }, "resources/links", "links"), [1]);
  assert.deepEqual(seen, ["http://lnms/api/v0/resources/links", "t"]);
  const bad = async () => ({ ok: false, status: 401, json: async () => ({ status: "error", message: "Unauthenticated." }) });
  await assert.rejects(L.get({ url: "http://lnms", token: "x", fetch: bad }, "devices", "devices"), /LibreNMS HTTP 401: Unauthenticated/);
});

test("grafo: só vizinho ativo e cadastrado, sem repetir os dois lados", () => {
  const g = L.toGraph([dev(1, "BGP Borda"), dev(2, "Switch"), dev(3, "OLT")],
    [link(1, 2), link(2, 1), link(2, 3, { active: 0 }), link(3, 0), link(3, 9), link(3, 3)]);
  assert.deepEqual(g.links.map((l) => [l.a, l.b]), [["lnms1", "lnms2"]]);
  assert.equal(g.nodes[0].name, "BGP Borda");
});

test("junção com o NetBox: mesmo equipamento por nome ou IP, só a ligação nova entra marcada", () => {
  const nb = { nodes: [{ id: "nb1", name: "BGP Borda", ip: "" }, { id: "nb2", name: "Switch Centro", ip: "10.0.0.2" }, { id: "nb3", name: "OLT", ip: "" }],
    links: [{ a: "nb1", b: "nb2" }] };
  const ln = L.toGraph([dev(1, "bgp borda"), dev(2, "sw-centro", "10.0.0.2"), dev(3, "OLT"), dev(4, "Rádio novo")],
    [link(1, 2), link(2, 3), link(3, 4)]);
  const g = L.merge(nb, ln);
  assert.deepEqual(g.nodes.map((n) => n.id), ["nb1", "nb2", "nb3", "lnms4"]);
  assert.deepEqual(g.links.filter((l) => l.discovered).map((l) => [l.a, l.b]), [["nb2", "nb3"], ["nb3", "lnms4"]]);
  assert.equal(g.links.length, 3);
  assert.equal(N.tree(g.nodes, g.links).parent.lnms4, "nb3"); // a árvore usa as ligações descobertas
});

test("sem NetBox: o LibreNMS sozinho dá a topologia", () => {
  const g = L.merge(null, L.toGraph([dev(1, "A"), dev(2, "B")], [link(1, 2)]));
  assert.equal(g.links[0].discovered, true);
});
