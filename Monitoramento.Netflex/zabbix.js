// Fonte Zabbix: a coleta real fica no Zabbix (server/proxies/agentes); aqui só lemos a API JSON-RPC.
// Regras de frescor e tags seguem o módulo netflex_isp (ver ../MONITORAMENTO.md §14 e §15).
(function (root) {
  "use strict";
  const MAX_AGE = 900; // s, igual ao NativeDataProvider do módulo netflex_isp
  const METRICS = ["optical_rx", "optical_tx", "onu_status", "onu_unauthorized", "pppoe_sessions", "vlan_sessions",
    "pon_online", "pon_offline", "lag_status", "neighbor_lldp", "neighbor_cdp", "neighbor_arp", "neighbor_bridge", "customer_status"];
  const DIMENSIONS = { olt: ["olt"], pon: ["pon"], vlan: ["vlan"], onu: ["onu_id", "onu"], serial: ["serial"],
    clientId: ["client_id", "customer_id"], clientName: ["client_name", "customer_name"], erp: ["erp"] };

  async function rpc(cfg, method, params) {
    const url = String(cfg.url || "").replace(/\/+$/, "") + "/api_jsonrpc.php";
    const headers = { "Content-Type": "application/json-rpc" };
    if (cfg.token && method !== "apiinfo.version") headers.Authorization = "Bearer " + cfg.token; // apiinfo recusa auth
    const res = await (cfg.fetch || fetch)(url, { method: "POST", headers, body: JSON.stringify({ jsonrpc: "2.0", method, params: params || {}, id: 1 }) });
    if (!res.ok) throw new Error(`Zabbix HTTP ${res.status}`);
    const body = await res.json();
    if (body.error) throw new Error(`Zabbix: ${body.error.message} ${body.error.data || ""}`.trim());
    return body.result;
  }

  // só tags netflex.*; tag repetida com valores diferentes é ambígua e é descartada
  function tagMap(tags) {
    const sets = {};
    for (const t of tags || []) {
      const k = String(t.tag || ""), v = String(t.value || "");
      if (!k.startsWith("netflex.") || k.length > 80 || v.length > 255 || /[\x00-\x1f]/.test(v)) continue;
      (sets[k] = sets[k] || new Set()).add(v);
    }
    const out = {};
    for (const k in sets) if (sets[k].size === 1) out[k] = [...sets[k]][0];
    return out;
  }

  function candidateMetric(name, key, units) {
    const text = `${name} ${key}`;
    if (String(units).toLowerCase() === "dbm") {
      if (/\brx\b|rx[._-]?power|receive|recep/i.test(text)) return "optical_rx";
      if (/\btx\b|tx[._-]?power|transmi/i.test(text)) return "optical_tx";
    }
    if (/lldp/i.test(text)) return "neighbor_lldp";
    if (/\bcdp\b/i.test(text)) return "neighbor_cdp";
    if (/pppoe|ppp[._-].*(session|active|count)/i.test(text)) return "pppoe_sessions";
    if (/\b(onu|ont)\b.*(status|state)|\b(onu|ont)[._-]status/i.test(text)) return "onu_status";
    return null;
  }

  // disabled | unsupported | missing | stale | fresh (+ motivo)
  function observation(item, nowSec) {
    const clock = parseInt(item.lastclock, 10) || 0;
    const future = clock > nowSec;
    if (String(item.status || "0") !== "0") return { state: "disabled" };
    if (String(item.state || "0") !== "0") return { state: "unsupported", reason: item.error || "" };
    if (clock <= 0 || item.lastvalue == null || future) return { state: "missing", reason: future ? "future_timestamp" : "" };
    return { state: nowSec - clock > MAX_AGE ? "stale" : "fresh" };
  }

  // severidade Zabbix 0..5 -> nosso estado (§14)
  function severityStatus(severity, acknowledged) {
    const s = parseInt(severity, 10) || 0;
    if (s >= 4) return String(acknowledged) === "1" || acknowledged === true ? "downack" : "down";
    if (s === 3) return "partialdown";
    if (s === 2) return "warning";
    return "unusual";
  }

  const OBS_LABEL = { disabled: "Item desabilitado", unsupported: "Item sem suporte", missing: "Sem leitura", stale: "Leitura desatualizada (> 15 min)" };

  function toModel(raw, nowMs) {
    const M = root.Monit;
    const nowSec = Math.floor(nowMs / 1000);
    const objects = [{ id: "zbx", type: "probe", name: raw.serverName || "Zabbix", parentId: null }];
    const groups = new Map(), hostById = new Map();
    for (const h of raw.hosts || []) {
      const g = (h.hostgroups || h.groups || [])[0]; // ponytail: árvore usa só o primeiro grupo do host
      const gid = g ? "g" + g.groupid : "g0";
      if (!groups.has(gid)) groups.set(gid, { id: gid, type: "group", name: g ? g.name : "Sem grupo", parentId: "zbx" });
      const host = { id: "h" + h.hostid, type: "device", name: h.name || h.host, parentId: gid,
        host: ((h.interfaces || [])[0] || {}).ip || "", tags: tagMap(h.tags),
        paused: String(h.status) === "1" || String(h.maintenance_status) === "1" };
      hostById.set(String(h.hostid), host);
    }
    objects.push(...groups.values(), ...hostById.values());

    const byTrigger = new Map();
    for (const p of raw.problems || []) {
      if (!byTrigger.has(String(p.objectid))) byTrigger.set(String(p.objectid), []);
      byTrigger.get(String(p.objectid)).push(p);
    }

    const sensors = [], sensorByTrigger = new Map();
    for (const it of raw.items || []) {
      const host = hostById.get(String(it.hostid));
      if (!host) continue;
      const obs = observation(it, nowSec);
      const own = tagMap(it.tags);
      const ctx = Object.assign({}, host.tags, own);
      let metric = own["netflex.metric"], metricSource = METRICS.includes(metric) ? "tag" : null;
      if (!metricSource) { metric = candidateMetric(it.name, it.key_, it.units); metricSource = metric ? "candidate" : null; }
      const dims = {};
      for (const [f, aliases] of Object.entries(DIMENSIONS)) dims[f] = aliases.map((a) => ctx["netflex." + a]).find((v) => v != null) || "";
      const problems = (it.triggers || []).flatMap((t) => byTrigger.get(String(t.triggerid)) || []);
      let status, message;
      if (host.paused || obs.state === "disabled") { status = "paused"; message = host.paused ? "Host desabilitado ou em manutenção" : OBS_LABEL.disabled; }
      else if (problems.length) {
        status = M.worstStatus(problems.map((p) => severityStatus(p.severity, p.acknowledged)));
        message = problems.map((p) => p.name).join(" · ");
      } else if (obs.state !== "fresh") { status = "unknown"; message = OBS_LABEL[obs.state] + (obs.reason ? `: ${obs.reason}` : ""); }
      else { status = "up"; message = "OK"; }
      const numeric = it.value_type === "0" || it.value_type === "3" || it.value_type === 0 || it.value_type === 3;
      const v = numeric && it.lastvalue != null && it.lastvalue !== "" ? Number(it.lastvalue) : null;
      sensors.push({
        id: "i" + it.itemid, itemid: String(it.itemid), type: "sensor", parentId: host.id, name: it.name, key: it.key_,
        unit: it.units || "", valueType: Number(it.value_type), lastValue: Number.isFinite(v) ? v : null,
        text: numeric ? null : it.lastvalue, clock: (parseInt(it.lastclock, 10) || 0) * 1000,
        observation: obs.state, status, message, metric: metric || null, metricSource, dims,
        eventids: problems.map((p) => String(p.eventid)),
        since: problems.length ? Math.min(...problems.map((p) => (parseInt(p.clock, 10) || 0) * 1000)) : null, priority: 3, favorite: false, position: sensors.length + 1,
        history: [], source: "zabbix",
      });
      for (const t of it.triggers || []) if (!sensorByTrigger.has(String(t.triggerid))) sensorByTrigger.set(String(t.triggerid), sensors[sensors.length - 1]);
    }
    const logs = (raw.problems || []).map((p) => {
      const s = sensorByTrigger.get(String(p.objectid));
      return { t: (parseInt(p.clock, 10) || 0) * 1000, objectId: s ? s.id : "zbx", object: s ? s.name : "Zabbix",
        status: severityStatus(p.severity, p.acknowledged), message: p.name };
    });
    return { objects: objects.concat(sensors), sensors, logs };
  }

  async function fetchAll(cfg, nowMs) {
    const [hosts, items, problems] = await Promise.all([
      rpc(cfg, "host.get", { output: ["hostid", "host", "name", "status", "maintenance_status"], selectHostGroups: ["groupid", "name"],
        selectTags: ["tag", "value"], selectInterfaces: ["ip"] }),
      rpc(cfg, "item.get", { output: ["itemid", "hostid", "name", "key_", "lastvalue", "lastclock", "units", "status", "state", "error", "value_type"],
        templated: false, selectTags: ["tag", "value"], selectTriggers: ["triggerid"], limit: cfg.itemLimit || 5000 }),
      rpc(cfg, "problem.get", { output: ["eventid", "objectid", "name", "severity", "acknowledged", "clock"], recent: false, sortfield: ["eventid"], sortorder: "DESC" }),
    ]);
    return toModel({ hosts, items, problems }, nowMs == null ? Date.now() : nowMs);
  }

  // §8 no Zabbix: reconhecer (2) + mensagem (4) + suprimir até (32) quando há duração
  function ackParams(eventids, message, minutes, nowMs) {
    if (!eventids || !eventids.length) throw new Error("sensor sem problema aberto no Zabbix");
    const msg = String(message || "").trim();
    let action = 2;
    const p = { eventids };
    if (msg) { action |= 4; p.message = msg; }
    if (minutes > 0) { action |= 32; p.suppress_until = Math.floor(nowMs / 1000) + Math.round(minutes * 60); }
    p.action = action;
    return p;
  }
  // desfazer: ação 16 (desreconhecer) do event.acknowledge, com mensagem de registro
  function unackParams(eventids, message) {
    if (!eventids || !eventids.length) throw new Error("sem evento para desfazer");
    return { eventids, action: 16 | 4, message: String(message || "Reconhecimento desfeito no painel").trim() };
  }
  const unacknowledge = (cfg, eventids, message) => rpc(cfg, "event.acknowledge", unackParams(eventids, message));
  const acknowledge = (cfg, eventids, message, minutes, nowMs) =>
    rpc(cfg, "event.acknowledge", ackParams(eventids, message, minutes, nowMs == null ? Date.now() : nowMs));

  async function history(cfg, sensor, fromMs) {
    const rows = await rpc(cfg, "history.get", { itemids: [sensor.itemid], history: sensor.valueType, time_from: Math.floor(fromMs / 1000),
      sortfield: "clock", sortorder: "ASC", limit: 5000 });
    return rows.map((r) => ({ t: Number(r.clock) * 1000, v: Number(r.value) })).filter((r) => Number.isFinite(r.v));
  }

  // mapas nativos -> itens {objectId, top, left}; só host (0) e grupo (3) viram objetos nossos
  function mapsFrom(raw) {
    return (raw || []).map((m) => ({ id: "m" + m.sysmapid, type: "map", name: m.name, readOnly: true,
      items: (m.selements || []).flatMap((e) => {
        const el = (e.elements || [])[0] || {};
        const objectId = String(e.elementtype) === "0" && el.hostid ? "h" + el.hostid : String(e.elementtype) === "3" && el.groupid ? "g" + el.groupid : null;
        return objectId ? [{ objectId, top: Number(e.y) || 0, left: Number(e.x) || 0 }] : [];
      }) }));
  }
  const maps = (cfg) => rpc(cfg, "map.get", { output: ["sysmapid", "name"], selectSelements: ["elementtype", "elements", "x", "y"] }).then(mapsFrom);

  // §15 óptica: faixa de potência RX em dBm (limites configuráveis; padrão GPON classe B+)
  function opticalLevel(dbm, lim) {
    lim = Object.assign({ high: -8, warn: -25, crit: -27 }, lim);
    if (typeof dbm !== "number" || !Number.isFinite(dbm)) return "unknown";
    if (dbm > lim.high) return "high";
    if (dbm < lim.crit) return "critical";
    if (dbm < lim.warn) return "warning";
    return "ok";
  }

  // §15 queda em massa por PON: hipótese, só com leituras recentes e PON = OLT + porta
  function ponSummary(sensors, opts) {
    opts = Object.assign({ ratio: 0.5, min: 4 }, opts);
    const M = root.Monit;
    const pons = new Map();
    for (const s of sensors) {
      if (s.metric !== "onu_status" && s.metric !== "optical_rx") continue;
      if (!s.dims || !s.dims.olt || !s.dims.pon) continue;
      const key = s.dims.olt + " / " + s.dims.pon;
      const p = pons.get(key) || { key, olt: s.dims.olt, pon: s.dims.pon, total: 0, problem: 0, unknown: 0 };
      if (s.observation && s.observation !== "fresh" && !M.isProblem(s.status)) p.unknown++;
      else { p.total++; if (M.isProblem(s.status)) p.problem++; }
      pons.set(key, p);
    }
    return [...pons.values()].map((p) => Object.assign(p, {
      ratio: p.total ? p.problem / p.total : 0,
      massOutage: p.total >= opts.min && p.problem / p.total >= opts.ratio,
    })).sort((a, b) => b.massOutage - a.massOutage || b.ratio - a.ratio || a.key.localeCompare(b.key));
  }

  root.MonitZabbix = { MAX_AGE, METRICS, rpc, tagMap, candidateMetric, observation, severityStatus, toModel, fetchAll,
    ackParams, acknowledge, unackParams, unacknowledge, history, mapsFrom, maps, opticalLevel, ponSummary };
})(typeof window !== "undefined" ? window : globalThis);
