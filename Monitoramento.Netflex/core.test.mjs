// Testes do comportamento descrito em ../MONITORAMENTO.md. Rode: node --test
import test from "node:test";
import assert from "node:assert/strict";
import "./core.js";
import "./data.js";
const M = globalThis.Monit;
const fresh = () => structuredClone(globalThis.MonitData);

test("§0.1 pior estado e alarmes = estados de problema", () => {
  assert.equal(M.worstStatus(["up", "warning", "paused"]), "warning");
  assert.equal(M.worstStatus(["downack", "down"]), "down");
  assert.equal(M.worstStatus(["up", "paused"]), "up");
  assert.equal(M.worstStatus([]), "unknown");
  for (const s of ["down", "partialdown", "downack", "warning", "unusual"]) assert.ok(M.isProblem(s), s);
  for (const s of ["up", "paused", "unknown"]) assert.ok(!M.isProblem(s), s);
});

test("§1 contadores: vazio = 0, zero fica oculto, selo vermelho com Down", () => {
  assert.equal(M.toCount(""), 0); assert.equal(M.toCount(null), 0); assert.equal(M.toCount("abc"), 0); assert.equal(M.toCount("18"), 18);
  const bar = M.statusBar({ Alarms: "3", UpSens: "", PausedSens: "0", NewAlarms: "2" });
  const by = Object.fromEntries(bar.counters.map((c) => [c.key, c]));
  assert.deepEqual([by.Alarms.visible, by.UpSens.visible, by.PausedSens.visible, by.NewAlarms.count], [true, false, false, 2]);
  assert.deepEqual(bar.badge, { count: 3, red: true });
  assert.equal(M.statusBar({}).badge.red, false);
});

test("§1 estatísticas a partir dos sensores", () => {
  const s = M.statsFromSensors([{ status: "up" }, { status: "up" }, { status: "down" }], { MaxSensorCount: "10" });
  assert.equal(s.UpSens, "2"); assert.equal(s.Alarms, "1"); assert.equal(s.WarnSens, ""); assert.equal(s.TotalSens, 3); assert.equal(s.MaxSensorCount, "10");
});

test("§1 recarrega se cluster ou somente-leitura mudar", () => {
  assert.equal(M.needsReload(null, { ClusterType: "x" }), false);
  assert.equal(M.needsReload({ ClusterType: "", ReadOnlyUser: "" }, { ClusterType: "", ReadOnlyUser: "" }), false);
  assert.equal(M.needsReload({ ClusterType: "", ReadOnlyUser: "" }, { ClusterType: "failovernode", ReadOnlyUser: "" }), true);
  assert.equal(M.needsReload({ ClusterType: "", ReadOnlyUser: "" }, { ClusterType: "", ReadOnlyUser: "1" }), true);
});

test("§1 avisos de tarefas, memória e sobrecarga", () => {
  assert.deepEqual(M.systemWarnings({ BackgroundTasks: "0", ReportTasks: "" }), []);
  const w = M.systemWarnings({ AutoDiscoTasks: "2", LowMem: true, Overloadprotection: true });
  assert.deepEqual(w.map((x) => x.text), ["2x autodescoberta", "Memória baixa no servidor", "Proteção de sobrecarga ativa"]);
});

test("§1.1 faixas de manutenção e licença", () => {
  assert.match(M.maintenanceAlert(15).text, /vence em 15/);
  assert.equal(M.maintenanceAlert(16), null);
  assert.match(M.maintenanceAlert(0).text, /venceu há 0/);
  assert.match(M.maintenanceAlert(-9).text, /venceu há 9/);
  assert.equal(M.maintenanceAlert(-10), null);
  assert.equal(M.maintenanceAlert(-1919), null, "instância observada: sem aviso");
  assert.equal(M.maintenanceAlert("x"), null);
  assert.match(M.licenseAlert(31).text, /31/);
  assert.equal(M.licenseAlert(32), null);
  assert.equal(M.licenseAlert(-999999), null);
  assert.equal(M.licenseAlert(0), null);
});

test("§1.2 notificação só quando novos alarmes aumentam; texto ignora vazios", () => {
  assert.equal(M.shouldNotify(0, "2"), true);
  assert.equal(M.shouldNotify(2, "2"), false);
  assert.equal(M.shouldNotify(3, "1"), false);
  assert.equal(M.shouldNotify(0, ""), false);
  assert.equal(M.notificationText({ Alarms: "", WarnSens: "1", UpSens: "950", PausedSens: "44" }), "Aviso: 1 / Ativo: 950 / Pausado: 44");
  assert.equal(M.notificationText({}), "");
});

test("§1.2 modos do alarme sonoro", () => {
  assert.equal(M.shouldPlaySound("off", 3, true), false);
  assert.equal(M.shouldPlaySound("always", 0, true), false);
  assert.equal(M.shouldPlaySound("always", 1, false), true);
  assert.equal(M.shouldPlaySound("dashboard", 1, false), false);
  assert.equal(M.shouldPlaySound("dashboard", 1, true), true);
});

test("§2 contagem regressiva, ciclos e recarga após 120", () => {
  assert.equal(M.normalizeInterval(""), 30); assert.equal(M.normalizeInterval("abc"), 30); assert.equal(M.normalizeInterval("0"), 30); assert.equal(M.normalizeInterval("20"), 20);
  const t = M.createTimer({ interval: 3 }).start();
  assert.equal(t.tick(), null); assert.equal(t.tick(), null); assert.equal(t.tick(), "refresh");
  assert.equal(t.running, false); assert.equal(t.tick(), null, "parado até done()");
  t.done(); assert.equal(t.remaining, 3); assert.equal(t.cycles, 1);
  t.cycles = 120;
  assert.equal(t.shouldReloadPage(false), true);
  assert.equal(t.shouldReloadPage(true), false, "não recarrega com formulário/editor aberto");
  const none = M.createTimer({ mode: "none" }).start();
  assert.equal(none.running, false); assert.equal(none.tick(), null);
  const whole = M.createTimer({ interval: 1, mode: "wholepage" }).start();
  assert.equal(whole.tick(), "reload");
});

test("§2 blocos atualizáveis: intervalo próprio, ocupado e 404", () => {
  const a = { id: "a", interval: 0 }, b = { id: "b", interval: 60 }, c = { id: "c", interval: 0, refreshing: true };
  let blocks = [a, b, c];
  assert.deepEqual(M.dueBlocks(blocks, 30).map((x) => x.id), ["a"]);
  assert.deepEqual(M.dueBlocks(blocks, 30).map((x) => x.id), ["a", "b"], "b vence no segundo ciclo");
  blocks = M.applyRefreshResult(blocks, b, 200);
  assert.equal(b.lastRefresh, 0);
  blocks = M.applyRefreshResult(blocks, a, 404);
  assert.deepEqual(blocks.map((x) => x.id), ["b", "c"]);
  blocks = M.applyRefreshResult(blocks, c, 500);
  assert.equal(blocks.length, 2); assert.equal(c.refreshing, false);
});

test("§2.1 conexão: uma falha tenta de novo, duas mostram diálogo uma vez", () => {
  const c = M.createConnectionCheck();
  assert.equal(c.record("OK").action, "ok");
  assert.equal(c.record("NOTOK").action, "retry");
  assert.equal(c.record("").action, "dialog");
  assert.equal(c.lost, true);
  assert.equal(c.record(null, true).action, "retry");
  assert.equal(c.record(null, true).action, "none", "diálogo não repete");
  const d = M.createConnectionCheck();
  d.record("  "); assert.equal(d.record("OK").action, "ok"); assert.equal(d.tries, 0, "sucesso zera tentativas");
  assert.equal(d.record("NOTOK").action, "retry");
});

test("§3 sensores disponíveis nunca negativos", () => {
  assert.deepEqual(M.availableSensors("1000", 1032), { available: 0, excess: 32 });
  assert.deepEqual(M.availableSensors("1000", 900), { available: 100, excess: 0 });
  assert.deepEqual(M.availableSensors("", 0), { available: 0, excess: 0 });
});

test("§4 busca por substring, agrupada na ordem da hierarquia", () => {
  const D = fresh();
  assert.deepEqual(M.search(D.objects, "   "), []);
  const r = M.search(D.objects, "olt");
  assert.deepEqual(r.map((g) => g.type), ["device"]);
  assert.equal(r[0].count, 2);
  const ping = M.search(D.objects, "PING", { limit: 2 });
  assert.equal(ping[0].type, "sensor"); assert.equal(ping[0].count, 6); assert.equal(ping[0].items.length, 2); assert.equal(ping[0].more, true);
  const ip = M.search(D.objects, "10.20.0");
  assert.deepEqual(ip.map((g) => g.label), ["Dispositivos"]);
  assert.deepEqual(M.search(D.objects, "centro", { include: ["group"] }).map((g) => g.type), ["group"]);
  assert.deepEqual(M.search(D.objects, "centro", { include: [] }).map((g) => g.type), ["group", "device"], "nenhuma marcada = todas");
  assert.deepEqual(M.search(D.objects, "zzz"), []);
});

test("§4 debounce só dispara depois da última chamada", async () => {
  let n = 0, last;
  const f = M.debounce((x) => { n++; last = x; }, 20);
  f(1); f(2); f(3);
  await new Promise((r) => setTimeout(r, 50));
  assert.deepEqual([n, last], [1, 3]);
});

test("§5 árvore com estado agregado e contagem por estado", () => {
  const D = fresh();
  const [probe] = M.buildTree(D.objects, null);
  assert.equal(probe.name, "Sonda local");
  assert.equal(probe.status, "down");
  const total = Object.values(probe.counts).reduce((a, b) => a + b, 0);
  assert.equal(total, D.sensors.length);
  const centro = probe.children.find((g) => g.name === "POP Centro");
  const sw = centro.children.find((d) => d.name === "Switch Centro");
  assert.equal(sw.status, "up", "pausado não piora o pai");
  const empty = M.buildTree([{ id: 1, type: "group", name: "Vazio", parentId: null }], null);
  assert.equal(empty[0].status, "unknown");
  assert.deepEqual(M.pathOf(D.objects, 1102).map((o) => o.id), [1, 11, 110, 1102]);
});

test("§6 lista de sensores: filtros, ordenação e desempate", () => {
  const D = fresh();
  assert.equal(M.listSensors(D.sensors, {}).length, D.sensors.length);
  assert.ok(M.listSensors(D.sensors, { status: ["down"] }).every((s) => s.status === "down"));
  assert.ok(M.listSensors(D.sensors, { priority: [5] }).every((s) => s.priority === 5));
  assert.ok(M.listSensors(D.sensors, { text: "ping" }).every((s) => /ping/i.test(s.name)));
  assert.deepEqual(M.listSensors(D.sensors, { status: ["warning"], text: "nada" }), []);
  const byStatus = M.listSensors(D.sensors, { sort: "status" });
  assert.equal(byStatus[0].status, "down");
  const pos = M.listSensors(D.sensors, { sort: "position", desc: true });
  assert.equal(pos[0].position, D.sensors.length);
  const lv = M.listSensors(D.sensors, { sort: "lastvalue" });
  assert.equal(lv[0].lastValue, null, "sem leitura vem primeiro na ordem ascendente");
  const tie = M.listSensors([{ name: "b", priority: 1 }, { name: "a", priority: 1 }], { sort: "priority" });
  assert.deepEqual(tie.map((s) => s.name), ["a", "b"]);
});

test("§6 prioridade 1–5, favorito e valor sem leitura", () => {
  const s = { priority: 3, favorite: false, lastValue: null, unit: "ms" };
  M.setPriority(s, 5); assert.equal(s.priority, 5);
  for (const bad of [0, 6, 2.5, "3"]) assert.throws(() => M.setPriority(s, bad), RangeError);
  assert.equal(s.priority, 5);
  M.toggleFavorite(s); assert.equal(s.favorite, true); M.toggleFavorite(s); assert.equal(s.favorite, false);
  assert.equal(M.formatValue(s), "—");
  assert.equal(M.formatValue({ lastValue: 4.567, unit: "ms" }), "4.57 ms");
});

test("§8 alarmes: só problemas, mais grave primeiro", () => {
  const D = fresh();
  const al = M.alarms(D.sensors);
  assert.ok(al.length > 0);
  assert.ok(al.every((s) => M.isProblem(s.status)));
  assert.equal(al[0].status, "down");
  for (let i = 1; i < al.length; i++) assert.ok(M.SEVERITY.indexOf(al[i - 1].status) <= M.SEVERITY.indexOf(al[i].status));
});

test("§8 reconhecer: só Down, permissão e prazo", () => {
  const user = { name: "Cristian" };
  const s = { status: "down" };
  M.acknowledge(s, { message: " fibra rompida ", minutes: 10, user, now: 1000 });
  assert.equal(s.status, "downack");
  assert.deepEqual(s.ack, { message: "fibra rompida", by: "Cristian", at: 1000, until: 1000 + 600000, previous: "down" });
  assert.throws(() => M.acknowledge({ status: "up" }, { user }), /inativos/);
  assert.throws(() => M.acknowledge({ status: "warning" }, { user }), /inativos/);
  assert.throws(() => M.acknowledge({ status: "down" }, { user: { readOnly: true } }), /permissão/);
  const ro = { status: "partialdown" };
  M.acknowledge(ro, { user: { readOnly: true, allowAcknowledge: true }, now: 1 });
  assert.equal(ro.status, "downack"); assert.equal(ro.ack.until, null);
  assert.deepEqual(M.expireAcks([s, ro], 1000 + 599999), []);
  assert.deepEqual(M.expireAcks([s, ro], 1000 + 600000), [s]);
  assert.equal(s.status, "down"); assert.equal(ro.status, "downack", "sem prazo não expira");
});

test("§8 desde quando e tempo relativo", () => {
  const h = [{ t: 1, status: "up" }, { t: 2, status: "down" }, { t: 3, status: "down" }];
  assert.equal(M.since({ status: "down", history: h }), 2);
  assert.equal(M.since({ status: "up", history: h }), null, "estado atual difere do último ponto");
  assert.equal(M.since({ status: "down", since: 99, history: h }), 99, "campo since vence");
  assert.equal(M.since({ status: "down" }), null);
  const now = 1_000_000_000;
  assert.equal(M.ago(null, now), "—");
  assert.equal(M.ago(now + 5000, now), "agora", "relógio adiantado não fica negativo");
  assert.equal(M.ago(now - 59_000, now), "agora");
  assert.equal(M.ago(now - 14 * 60_000, now), "14 min");
  assert.equal(M.ago(now - 47 * 3_600_000, now), "47 h");
  assert.equal(M.ago(now - 72 * 3_600_000, now), "3 d");
  assert.deepEqual([M.haTempo(now, now), M.haTempo(null, now), M.haTempo(now - 14 * 60_000, now)], ["agora", "—", "há 14 min"]);
});

test("§16 incidentes: agrupa por PON ou dispositivo, mede impacto e ordena", () => {
  const objects = [{ id: "d1", name: "OLT Centro" }, { id: "d2", name: "BGP Borda" }, { id: "d3", name: "Rádio" }];
  const onu = (n, status, client, t) => ({ id: "o" + n, name: "ONU " + n, parentId: "d1", status, history: [{ t, status }], dims: { olt: "OLT Centro", pon: "1/1", clientName: client } });
  const sensors = [
    onu(1, "down", "Ana", 300), onu(2, "down", "Bia", 100), onu(3, "down", "Bia", 200), onu(4, "up", "Caio", 50),
    { id: "s1", name: "Sessões BGP", parentId: "d2", status: "warning", history: [] },
    { id: "s2", name: "Ping", parentId: "d3", status: "down", since: 400, history: [] },
    { id: "s3", name: "RSSI", parentId: "d3", status: "partialdown", history: [] },
    { id: "s4", name: "CPU", parentId: "d2", status: "up", history: [] },
    { id: "s5", name: "Link", parentId: "d9", status: "downack", history: [] },
  ];
  const inc = M.incidents(objects, sensors);
  assert.deepEqual(inc.map((i) => i.title), ["PON 1/1 · OLT Centro", "Rádio", "BGP Borda", "Sem dispositivo"]);
  const [pon, radio, bgp, ack] = inc;
  assert.deepEqual([pon.kind, pon.status, pon.sensors.length, pon.clients, pon.impactLabel, pon.of, pon.since], ["pon", "down", 3, 2, "2 clientes", 4, 100]);
  assert.deepEqual([radio.kind, radio.objectId, radio.impactLabel, radio.since, radio.sensors.map((s) => s.id)], ["device", "d3", "2 sensores", 400, ["s2", "s3"]]);
  assert.deepEqual([bgp.status, bgp.impactLabel, bgp.of], ["warning", "1 sensor", null]);
  assert.equal(ack.acked, true, "reconhecido vai para o fim");
  assert.equal(bgp.acked, false, "só aviso não conta como reconhecido");
  const misto = M.incidents(objects, [onu(8, "downack", "K", 1), onu(9, "warning", "L", 1)]);
  assert.equal(misto[0].acked, true, "reconhecido + aviso = incidente tratado");
  assert.deepEqual(M.incidents(objects, [sensors[3], sensors[7]]), [], "sem problema, sem incidente");
  // empate de gravidade: maior impacto primeiro
  const two = M.incidents(objects, [{ id: "a", name: "A", parentId: "d2", status: "down", history: [] },
    onu(5, "down", "X", 1), onu(6, "down", "Y", 1), onu(7, "down", "Z", 1)]);
  assert.deepEqual(two.map((i) => i.impact), [3, 1]);
});

test("§17 painel: problemas por hora, saúde e janela da série", () => {
  const H = 3_600_000, now = 10 * H;
  const s1 = { status: "up", history: [{ t: 8 * H, status: "up", v: 10 }, { t: 9 * H + 5, status: "down", v: 30 }, { t: 9.5 * H, status: "up", v: 20 }] };
  const s2 = { status: "down", history: [{ t: 9 * H, status: "warning" }, { t: 2 * H, status: "down" }, { t: 10 * H, status: "down" }, { t: 9.9 * H }] };
  const b = M.hourlyProblems([s1, s2], 2, now);
  assert.deepEqual(b.map((x) => [x.t / H, x.total, x.bad, x.ratio]), [[8, 1, 0, 0], [9, 3, 2, 2 / 3]], "fora da janela, no instante now e sem estado não contam");
  assert.equal(M.hourlyProblems([], 3, now).every((x) => x.ratio === null), true, "hora sem leitura = sem dado, não 0%");
  assert.equal(M.health([{ status: "up" }, { status: "up" }, { status: "down" }, { status: "paused" }, { status: "unknown" }]), 66.7);
  assert.equal(M.health([{ status: "paused" }]), null);
  const w = M.seriesWindow(s1.history, 1.5, now);
  assert.deepEqual([w.pts.length, w.mean], [2, 25]);
  assert.deepEqual(M.seriesWindow([], 6, now), { pts: [], mean: null });
});

test("§20 controles da visão: URL validada, ida e volta, padrão fora do link", () => {
  assert.deepEqual(M.sceneState(""), { periodo: 24, pop: "all", comparar: false, atualizar: null });
  assert.deepEqual(M.sceneState("periodo=6&pop=g11&comparar=1&atualizar=0"), { periodo: 6, pop: "g11", comparar: true, atualizar: 0 });
  assert.deepEqual(M.sceneState("periodo=7&atualizar=15&comparar=sim"), { periodo: 24, pop: "all", comparar: false, atualizar: null }, "valor fora da lista volta ao padrão");
  assert.equal(M.sceneState("pop=" + "x".repeat(65)).pop, "all", "pop longo demais é ignorado");
  assert.equal(M.sceneQuery({ periodo: 24, pop: "all", comparar: false, atualizar: null }), "");
  const st = { periodo: 48, pop: "12", comparar: true, atualizar: 60 };
  assert.deepEqual(M.sceneState(M.sceneQuery(st)), st);
  assert.equal(M.availability([{ ratio: 0 }, { ratio: 0.5 }, { ratio: null }]), 75);
  assert.equal(M.availability([{ ratio: null }]), null);
});

test("§21 estado da leitura: ao vivo, desatualizado, sem conexão, desligado", () => {
  const now = 1_000_000;
  assert.equal(M.liveState({ lastOk: null }, now, 30).key, "loading");
  assert.equal(M.liveState({ lastOk: now - 30_000 }, now, 30).key, "live");
  assert.equal(M.liveState({ lastOk: now - 75_000 }, now, 30).key, "live", "2,5 ciclos ainda vale");
  assert.equal(M.liveState({ lastOk: now - 75_001 }, now, 30).key, "stale", "perdeu dois ciclos");
  assert.deepEqual(M.liveState({ lastOk: now - 5000, lostSince: now - 1000 }, now, 30), { key: "lost", label: "Sem conexão", since: now - 1000, lastOk: now - 5000 });
  assert.equal(M.liveState({ lastOk: now - 999_999, mode: "none" }, now, 30).key, "paused", "desligado não é desatualizado");
});

test("§21 erro na língua do operador, com saída", () => {
  assert.match(M.humanError("Zabbix: Not authorized. Session terminated", "O Zabbix").text, /recusou o token/);
  assert.match(M.humanError("Failed to fetch", "O NetBox").fix, /CORS/);
  assert.match(M.humanError("Zabbix HTTP 502").text, /erro interno/);
  assert.match(M.humanError("offline").text, /sem conexão de rede/, "sem rede não é culpa do servidor");
  assert.match(M.humanError("sensor sem problema aberto no Zabbix").text, /já foi resolvido/);
  const x = M.humanError("algo estranho", "O Zabbix");
  assert.deepEqual([x.text, x.fix, x.raw], ["Algo falhou ao falar com O Zabbix.", "Tente de novo.", "algo estranho"]);
});

test("§21 desfazer reconhecimento devolve o estado anterior", () => {
  const s = { status: "down" };
  M.acknowledge(s, { message: "x", user: { name: "C" }, now: 1 });
  M.unacknowledge(s);
  assert.deepEqual([s.status, s.ack], ["down", null]);
  const p = { status: "partialdown" };
  M.acknowledge(p, { user: {}, now: 1 }); M.unacknowledge(p);
  assert.equal(p.status, "partialdown");
  const u = { status: "up" }; M.unacknowledge(u); assert.equal(u.status, "up", "sem reconhecimento, nada muda");
});

test("§8 pausar e retomar devolvem o estado anterior", () => {
  const s = { status: "warning" };
  M.pause(s); assert.equal(s.status, "paused");
  M.pause(s); assert.equal(s.pausedFrom, "warning", "pausar duas vezes não perde o anterior");
  M.resume(s); assert.equal(s.status, "warning");
  M.resume(s); assert.equal(s.status, "warning");
  assert.ok(!M.alarms([{ status: "paused", name: "x" }]).length, "pausado sai de alarmes");
});

test("§9 mapa: posição gravada, negativa vira 0, reposicionar substitui", () => {
  const map = { items: [] };
  assert.deepEqual(M.addToMap(map, 100, 40.6, -5), { objectId: 100, top: 41, left: 0 });
  M.addToMap(map, 100, 10, 20);
  assert.deepEqual(map.items, [{ objectId: 100, top: 10, left: 20 }]);
  for (const bad of ["", "  ", null, 1.5]) assert.throws(() => M.addToMap(map, bad, 0, 0), TypeError);
  M.addToMap(map, "h10", 5, 5);
  assert.equal(map.items.length, 2, "id em texto (Zabbix) aceito");
});

test("§10 percentil (nearest-rank) e relatório", () => {
  const v = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
  assert.equal(M.percentile(v, 95), 10);
  assert.equal(M.percentile(v, 50), 5);
  assert.equal(M.percentile(v, 100), 10);
  assert.equal(M.percentile(v, 1), 1);
  assert.equal(M.percentile([], 95), null);
  assert.throws(() => M.percentile(v, 0), RangeError);
  assert.throws(() => M.percentile(v, 101), RangeError);
  const h = [
    { t: 1, v: 10, status: "up" }, { t: 2, v: 20, status: "down" }, { t: 3, v: 30, status: "up" },
    { t: 4, v: 99, status: "paused" }, { t: 5, v: 40, status: "warning" },
  ];
  const r = M.sensorReport(h, 1, 5);
  assert.deepEqual(r, { noData: false, samples: 4, availability: 75, avg: 25, min: 10, max: 40, percentile: 40 });
  assert.deepEqual(M.sensorReport(h, 100, 200), { noData: true });
  assert.throws(() => M.sensorReport(h, 1, 5, 0), RangeError);
});

test("§11 registros: filtros com pontas incluídas, mais recente primeiro", () => {
  const logs = [{ t: 10, status: "down", object: "Ping", message: "a" }, { t: 20, status: "up", object: "CPU", message: "Detecção automática" }, { t: 30, status: "down", object: "Ping", message: "b" }];
  assert.deepEqual(M.filterLogs(logs).map((l) => l.t), [30, 20, 10]);
  assert.deepEqual(M.filterLogs(logs, { status: ["down"] }).map((l) => l.t), [30, 10]);
  assert.deepEqual(M.filterLogs(logs, { from: 10, to: 20 }).map((l) => l.t), [20, 10]);
  assert.deepEqual(M.filterLogs(logs, { text: "DETEC" }).map((l) => l.t), [20]);
  assert.deepEqual(M.filterLogs(logs, { from: 31 }), []);
  assert.equal(logs[0].t, 10, "não altera a entrada");
});

test("§12 tíquetes: fluxo completo e regras", () => {
  const list = [];
  assert.throws(() => M.createTicket(list, { title: "  " }), /título/);
  const t = M.createTicket(list, { title: "Link caiu", assignee: "NOC" }, 1);
  assert.deepEqual([t.id, t.status, t.priority], [1, "open", 3]);
  assert.equal(M.createTicket(list, { title: "outro" }).id, 2);
  M.assignTicket(t, "Cristian", 2); assert.equal(t.assignee, "Cristian");
  assert.throws(() => M.commentTicket(t, "   "), /vazio/);
  M.commentTicket(t, "verificando", 3);
  assert.throws(() => M.moveTicket(t, "reopen"), /não dá/);
  M.moveTicket(t, "resolve"); assert.equal(t.status, "resolved");
  assert.throws(() => M.moveTicket(t, "resolve"), /não dá/);
  M.moveTicket(t, "close"); assert.equal(t.status, "closed");
  assert.throws(() => M.commentTicket(t, "x"), /fechado/);
  assert.throws(() => M.assignTicket(t, "x"), /fechado/);
  M.moveTicket(t, "reopen"); assert.equal(t.status, "open");
  M.moveTicket(t, "close"); assert.equal(t.status, "closed", "fechar direto de aberto");
  assert.throws(() => M.moveTicket(t, "apagar"), /desconhecida/);
  assert.deepEqual(t.history.map((h) => h.text).slice(0, 3), ["Tíquete aberto", "Atribuído a Cristian", "verificando"]);
  assert.deepEqual(M.filterTickets(list, { assignee: "Cristian" }).map((x) => x.id), [1]);
  assert.deepEqual(M.filterTickets(list, { status: "open" }).map((x) => x.id), [2]);
});

test("disponibilidade dos equipamentos: uma faixa por equipamento", () => {
  const M = globalThis.Monit;
  const objs = [{ id: 1, type: "device" }, { id: 2, type: "device" }, { id: 3, type: "device" }, { id: 4, type: "device" }, { id: 9, type: "group" }];
  const s = (id, parentId, status, name = "CPU") => ({ id, parentId, status, name, type: "sensor" });
  const sens = [s(10, 1, "up"), s(11, 2, "down", "Ping"), s(12, 3, "up"), s(13, 3, "warning"), s(14, 4, "paused")];
  const r = M.hostAvailability(objs, sens);
  assert.deepEqual([r.up, r.down, r.mix, r.unk, r.total], [1, 1, 1, 1, 4]);
  assert.equal(r.of[2], "down"); assert.equal(r.of[4], "unk");
});

