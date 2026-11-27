// Monitoramento Netflex — regras puras (sem DOM, sem rede).
// Implementação própria a partir de ../MONITORAMENTO.md (as seções citadas são de lá).
// Script clássico: no navegador vira window.Monit; no Node, `import "./core.js"` + globalThis.Monit.
(function (root) {
  "use strict";

  // §0.1 estados — ordem = gravidade (o primeiro é o pior)
  const STATUS = {
    down:        { label: "Inativo",             problem: true,  color: "var(--st-down)" },
    partialdown: { label: "Inativo parcial",     problem: true,  color: "var(--st-partial)" },
    downack:     { label: "Inativo reconhecido", problem: true,  color: "var(--st-ack)" },
    warning:     { label: "Aviso",               problem: true,  color: "var(--st-warn)" },
    unusual:     { label: "Incomum",             problem: true,  color: "var(--st-unusual)" },
    unknown:     { label: "Desconhecido",        problem: false, color: "var(--st-unknown)" },
    up:          { label: "Ativo",               problem: false, color: "var(--st-up)" },
    paused:      { label: "Pausado",             problem: false, color: "var(--st-paused)" },
  };
  const SEVERITY = Object.keys(STATUS);
  const isProblem = (s) => !!(STATUS[s] && STATUS[s].problem);

  function worstStatus(list) {
    if (!list.length) return "unknown";
    return list.reduce((a, b) => (SEVERITY.indexOf(b) < SEVERITY.indexOf(a) ? b : a));
  }

  // §1 — contadores chegam como texto, vazio = 0
  function toCount(v) {
    const n = parseInt(v, 10);
    return Number.isFinite(n) && n > 0 ? n : 0;
  }

  const COUNTERS = [
    ["NewAlarms", "Novos alarmes"], ["NewMessages", "Novas entradas de registro"],
    ["NewTickets", "Novos tíquetes"], ["Alarms", "Inativo"], ["PartialAlarms", "Inativo parcial"],
    ["AckAlarms", "Inativo reconhecido"], ["WarnSens", "Aviso"], ["UpSens", "Ativo"],
    ["PausedSens", "Pausado"], ["UnusualSens", "Incomum"], ["UnknownSens", "Desconhecido"],
  ];

  function statusBar(stats) {
    const counters = COUNTERS.map(([key, label]) => {
      const count = toCount(stats[key]);
      return { key, label, count, visible: count > 0 };
    });
    const down = toCount(stats.Alarms);
    return { counters, badge: { count: down, red: down > 0 } };
  }

  // resumo no formato do servidor (texto; vazio quando 0) a partir dos sensores
  const STAT_KEY = { down: "Alarms", partialdown: "PartialAlarms", downack: "AckAlarms", warning: "WarnSens",
    up: "UpSens", paused: "PausedSens", unusual: "UnusualSens", unknown: "UnknownSens" };
  function statsFromSensors(sensors, base) {
    const out = Object.assign({}, base);
    for (const k of Object.values(STAT_KEY)) out[k] = "";
    for (const s of sensors) { const k = STAT_KEY[s.status]; out[k] = String(toCount(out[k]) + 1); }
    out.TotalSens = sensors.length;
    return out;
  }

  // §1 — mudança de cluster ou de somente-leitura recarrega a página
  function needsReload(prev, next) {
    if (!prev) return false;
    return prev.ClusterType !== next.ClusterType || prev.ReadOnlyUser !== next.ReadOnlyUser;
  }

  function systemWarnings(stats) {
    const out = [];
    const tasks = [["BackgroundTasks", "cálculo de cache"], ["CorrelationTasks", "correlação"],
      ["AutoDiscoTasks", "autodescoberta"], ["ReportTasks", "relatório"]];
    for (const [k, label] of tasks) if (toCount(stats[k]) > 0) out.push({ type: "info", text: `${toCount(stats[k])}x ${label}` });
    if (stats.LowMem) out.push({ type: "warning", text: "Memória baixa no servidor" });
    if (stats.Overloadprotection) out.push({ type: "warning", text: "Proteção de sobrecarga ativa" });
    return out;
  }

  // §1.1
  const NO_EXPIRY = -999999;
  function maintenanceAlert(days) {
    days = Number(days);
    if (!Number.isFinite(days) || days === NO_EXPIRY) return null;
    if (days > 0 && days < 16) return { id: "maint", text: `A manutenção vence em ${days} dias` };
    if (days <= 0 && days > -10) return { id: "maint", text: `A manutenção venceu há ${-days} dias` };
    return null;
  }
  function licenseAlert(days) {
    days = Number(days);
    if (!days || !Number.isFinite(days) || days === NO_EXPIRY) return null;
    if (days > -1 && days < 32) return { id: "license", text: `A licença expira em ${days} dias` };
    return null;
  }

  // §1.2 — notificação só quando o número de novos alarmes aumenta
  function shouldNotify(lastSeen, count) {
    return toCount(count) > 0 && toCount(lastSeen) < toCount(count);
  }
  function notificationText(stats) {
    return [["Alarms", "Inativo"], ["PartialAlarms", "Inativo parcial"], ["WarnSens", "Aviso"],
      ["AckAlarms", "Inativo reconhecido"], ["UpSens", "Ativo"], ["PausedSens", "Pausado"]]
      .filter(([k]) => stats[k] !== "" && stats[k] != null)
      .map(([k, label]) => `${label}: ${stats[k]}`)
      .join(" / ");
  }
  function shouldPlaySound(mode, newAlarms, isDashboard) {
    if (toCount(newAlarms) === 0 || mode === "off") return false;
    return mode === "always" || (mode === "dashboard" && !!isDashboard);
  }

  // §2 — ciclo de atualização
  const RELOAD_AFTER_CYCLES = 120;
  function normalizeInterval(v) {
    const n = parseInt(v, 10);
    return n > 0 ? n : 30;
  }

  function createTimer(opts) {
    const t = {
      interval: normalizeInterval(opts && opts.interval),
      mode: (opts && opts.mode) || "elements", // elements | wholepage | none
      remaining: 0, cycles: 0, running: false,
      start() { if (this.mode !== "none") { this.remaining = this.interval; this.running = true; } return this; },
      // um segundo; devolve "refresh" | "reload" | null
      tick() {
        if (!this.running) return null;
        this.remaining -= 1;
        if (this.remaining > 0) return null;
        this.running = false;
        this.cycles += 1;
        return this.mode === "wholepage" ? "reload" : "refresh";
      },
      // chamado quando a atualização terminou (sucesso ou falha)
      done() { this.remaining = this.interval; this.running = true; return this; },
      shouldReloadPage(editing) { return this.cycles >= RELOAD_AFTER_CYCLES && !editing; },
    };
    return t;
  }

  // blocos: {id, interval, lastRefresh, refreshing}
  function dueBlocks(blocks, globalInterval) {
    const due = [];
    for (const b of blocks) {
      if (b.refreshing) continue;
      b.lastRefresh = (b.lastRefresh || 0) + globalInterval;
      if (b.lastRefresh >= (b.interval || 0)) due.push(b);
    }
    return due;
  }
  function applyRefreshResult(blocks, block, httpStatus) {
    block.refreshing = false;
    if (httpStatus === 404) return blocks.filter((b) => b !== block);
    if (httpStatus >= 200 && httpStatus < 300) block.lastRefresh = 0;
    return blocks;
  }

  // §2.1 — 2 falhas seguidas = conexão perdida, diálogo uma vez só
  function createConnectionCheck(maxTries) {
    maxTries = maxTries || 2;
    return {
      tries: 0, lost: false,
      // ok: resposta válida (não vazia e diferente de "NOTOK")
      record(response, failed) {
        const ok = !failed && typeof response === "string" && response.trim() !== "" && response.trim() !== "NOTOK";
        if (ok) { this.tries = 0; return { action: "ok" }; }
        this.tries += 1;
        if (this.tries < maxTries) return { action: "retry" };
        this.tries = 0;
        if (this.lost) return { action: "none" };
        this.lost = true;
        return { action: "dialog" };
      },
    };
  }

  // §3
  function availableSensors(limit, total) {
    const diff = toCount(limit) - toCount(total);
    return { available: Math.max(0, diff), excess: Math.max(0, -diff) };
  }

  // árvore: objetos {id, type, name, parentId}
  const TYPE_ORDER = ["probe", "group", "device", "sensor", "library", "report", "map", "ticket"];
  const TYPE_LABEL = { probe: "Sondas", group: "Grupos", device: "Dispositivos", sensor: "Sensores",
    library: "Bibliotecas", report: "Relatórios", map: "Mapas", ticket: "Tíquetes" };

  function buildTree(objects, rootId) {
    const kids = new Map();
    for (const o of objects) {
      if (!kids.has(o.parentId)) kids.set(o.parentId, []);
      kids.get(o.parentId).push(o);
    }
    function node(o) {
      const children = (kids.get(o.id) || []).map(node);
      const counts = {};
      let status;
      if (o.type === "sensor") { status = o.status; counts[status] = 1; }
      else {
        for (const c of children) for (const k in c.counts) counts[k] = (counts[k] || 0) + c.counts[k];
        status = worstStatus(children.map((c) => c.status));
      }
      return { ...o, children, status, counts };
    }
    return (kids.get(rootId == null ? null : rootId) || []).map(node);
  }

  function pathOf(objects, id) {
    const byId = new Map(objects.map((o) => [o.id, o]));
    const out = [];
    for (let o = byId.get(id); o; o = byId.get(o.parentId)) out.unshift(o);
    return out;
  }

  // §4 — substring, agrupado por tipo na ordem da hierarquia
  function search(objects, query, opts) {
    const q = String(query || "").trim().toLowerCase();
    if (!q) return [];
    const include = opts && opts.include && opts.include.length ? new Set(opts.include) : null;
    const limit = (opts && opts.limit) || 5;
    const groups = new Map();
    for (const o of objects) {
      if (include && !include.has(o.type)) continue;
      const hay = [o.name, o.host, o.message].filter(Boolean).join(" ").toLowerCase();
      if (!hay.includes(q)) continue;
      if (!groups.has(o.type)) groups.set(o.type, []);
      groups.get(o.type).push(o);
    }
    return TYPE_ORDER.filter((t) => groups.has(t)).map((t) => {
      const all = groups.get(t).sort((a, b) => a.name.localeCompare(b.name));
      return { type: t, label: TYPE_LABEL[t], count: all.length, items: all.slice(0, limit), more: all.length > limit };
    });
  }

  function debounce(fn, ms) {
    let id;
    return function (...args) { clearTimeout(id); id = setTimeout(() => fn.apply(this, args), ms); };
  }

  // §6 — lista de sensores
  function listSensors(sensors, opts) {
    opts = opts || {};
    const st = opts.status && opts.status.length ? new Set(opts.status) : null;
    const pr = opts.priority && opts.priority.length ? new Set(opts.priority) : null;
    const text = String(opts.text || "").trim().toLowerCase();
    const key = opts.sort || "position";
    const dir = opts.desc ? -1 : 1;
    const val = (s) => key === "status" ? SEVERITY.indexOf(s.status) : key === "lastvalue" ? (s.lastValue == null ? -Infinity : s.lastValue) : s[key];
    return sensors
      .filter((s) => (!st || st.has(s.status)) && (!pr || pr.has(s.priority)) && (!text || s.name.toLowerCase().includes(text)))
      .sort((a, b) => {
        const x = val(a), y = val(b);
        const c = typeof x === "string" ? x.localeCompare(y) : x - y;
        return c * dir || a.name.localeCompare(b.name);
      });
  }

  function setPriority(sensor, p) {
    if (!Number.isInteger(p) || p < 1 || p > 5) throw new RangeError("prioridade deve ser 1 a 5");
    sensor.priority = p;
    return sensor;
  }
  function toggleFavorite(sensor) { sensor.favorite = !sensor.favorite; return sensor; }

  function formatValue(s) {
    return s.lastValue == null ? "—" : `${Math.round(s.lastValue * 100) / 100} ${s.unit || ""}`.trim();
  }

  // §8 — alarmes
  function alarms(sensors) {
    return sensors.filter((s) => isProblem(s.status))
      .sort((a, b) => SEVERITY.indexOf(a.status) - SEVERITY.indexOf(b.status) || b.priority - a.priority || a.name.localeCompare(b.name));
  }

  function acknowledge(sensor, opts) {
    opts = opts || {};
    const user = opts.user || {};
    if (user.readOnly && !user.allowAcknowledge) throw new Error("usuário sem permissão para reconhecer");
    if (sensor.status !== "down" && sensor.status !== "partialdown") throw new Error("só sensores inativos podem ser reconhecidos");
    const now = opts.now || Date.now();
    sensor.ack = {
      message: String(opts.message || "").trim(),
      by: user.name || "",
      at: now,
      until: opts.minutes > 0 ? now + opts.minutes * 60000 : null,
      previous: sensor.status,
    };
    sensor.status = "downack";
    return sensor;
  }
  // reconhecimento com prazo vencido volta ao estado anterior
  function expireAcks(sensors, now) {
    const expired = [];
    for (const s of sensors) {
      if (s.status === "downack" && s.ack && s.ack.until != null && now >= s.ack.until) {
        s.status = s.ack.previous || "down";
        s.ack = null;
        expired.push(s);
      }
    }
    return expired;
  }

  // desde quando o sensor está no estado atual: campo since (Zabbix) ou o início da sequência no histórico
  function since(sensor) {
    if (sensor.since) return sensor.since;
    const h = sensor.history || [];
    let t = null;
    for (let i = h.length - 1; i >= 0 && h[i].status === sensor.status; i--) t = h[i].t;
    return t;
  }
  function ago(t, now) {
    if (t == null) return "—";
    const s = Math.max(0, Math.floor((now - t) / 1000));
    if (s < 60) return "agora";
    if (s < 3600) return `${Math.floor(s / 60)} min`;
    if (s < 172800) return `${Math.floor(s / 3600)} h`;
    return `${Math.floor(s / 86400)} d`;
  }

  // texto de "desde": "agora", "há 14 min" (nunca "há agora")
  const haTempo = (t, now) => { const a = ago(t, now); return a === "agora" || a === "—" ? a : `há ${a}`; };

  // §16 incidentes: alarmes da mesma causa provável viram um item, com impacto em clientes.
  // Causa = PON (OLT + porta, quando o sensor traz essas dimensões) ou o dispositivo pai.
  function incidents(objects, sensors) {
    const byId = new Map(objects.map((o) => [o.id, o]));
    const ponTotal = new Map();
    const ponKey = (s) => (s.dims && s.dims.olt && s.dims.pon ? `pon:${s.dims.olt}/${s.dims.pon}` : null);
    for (const s of sensors) { const k = ponKey(s); if (k) ponTotal.set(k, (ponTotal.get(k) || 0) + 1); }
    const groups = new Map();
    for (const s of sensors) {
      if (!isProblem(s.status)) continue;
      const pk = ponKey(s);
      const key = pk || `dev:${s.parentId}`;
      if (!groups.has(key)) {
        const dev = byId.get(s.parentId);
        groups.set(key, { key, kind: pk ? "pon" : "device", objectId: pk ? null : s.parentId,
          title: pk ? `PON ${s.dims.pon} · ${s.dims.olt}` : dev ? dev.name : "Sem dispositivo", sensors: [] });
      }
      groups.get(key).sensors.push(s);
    }
    const out = [...groups.values()].map((g) => {
      g.sensors.sort((a, b) => SEVERITY.indexOf(a.status) - SEVERITY.indexOf(b.status) || a.name.localeCompare(b.name));
      const clients = new Set(g.sensors.map((s) => s.dims && s.dims.clientName).filter(Boolean));
      const starts = g.sensors.map(since).filter((t) => t != null);
      return Object.assign(g, {
        status: worstStatus(g.sensors.map((s) => s.status)),
        clients: clients.size, clientNames: [...clients].sort(),
        impact: clients.size || g.sensors.length,
        impactLabel: clients.size ? `${clients.size} cliente${clients.size > 1 ? "s" : ""}` : `${g.sensors.length} sensor${g.sensors.length > 1 ? "es" : ""}`,
        of: g.kind === "pon" ? ponTotal.get(g.key) : null,
        since: starts.length ? Math.min(...starts) : null,
        // reconhecido = já tem reconhecimento e nada mais caído (aviso não se reconhece)
        acked: g.sensors.some((s) => s.status === "downack") && !g.sensors.some((s) => s.status === "down" || s.status === "partialdown"),
      });
    });
    // não reconhecidos primeiro; depois gravidade, impacto e o mais antigo
    return out.sort((a, b) => a.acked - b.acked || SEVERITY.indexOf(a.status) - SEVERITY.indexOf(b.status)
      || b.impact - a.impact || (a.since == null) - (b.since == null) || a.since - b.since || a.title.localeCompare(b.title));
  }

  // §17 painel: problemas por hora, a partir do estado gravado em cada leitura do histórico
  function hourlyProblems(sensors, hours, now) {
    const H = 3600000, start = now - hours * H;
    const out = Array.from({ length: hours }, (_, i) => ({ t: start + i * H, total: 0, bad: 0 }));
    for (const s of sensors) for (const h of s.history || []) {
      if (!h.status || h.t < start || h.t >= now) continue;
      const b = out[Math.floor((h.t - start) / H)];
      b.total++; if (isProblem(h.status)) b.bad++;
    }
    return out.map((b) => Object.assign(b, { ratio: b.total ? b.bad / b.total : null }));
  }
  // saúde: % dos sensores avaliáveis (sem pausados/desconhecidos) que estão Ativos
  function health(sensors) {
    const ev = sensors.filter((s) => s.status !== "paused" && s.status !== "unknown");
    return ev.length ? Math.round((ev.filter((s) => s.status === "up").length / ev.length) * 1000) / 10 : null;
  }
  // janela da série numérica e a média dela (linha de referência do gráfico)
  function seriesWindow(history, hours, now) {
    const pts = (history || []).filter((h) => typeof h.v === "number" && h.t > now - hours * 3600000 && h.t <= now);
    return { pts, mean: pts.length ? pts.reduce((a, h) => a + h.v, 0) / pts.length : null };
  }

  // §18 topologia. Um equipamento está "fora" quando o ping dele caiu ou todos os sensores avaliáveis caíram.
  const isPing = (s) => /^icmpping(\[|$)/.test(s.key || "") || /(^|\s)ping$/i.test(s.name || "");
  // disponibilidade dos equipamentos (widget "Host availability" do Zabbix): cada equipamento cai em uma faixa
  // sem sensor avaliável = desconhecido; sem resposta = indisponível; algum problema = com problema; senão disponível
  function hostAvailability(objects, sensors) {
    const out = { up: 0, down: 0, mix: 0, unk: 0, total: 0, of: {} };
    for (const o of objects) {
      if (o.type !== "device") continue;
      const ss = sensors.filter((x) => x.parentId === o.id && x.status !== "paused" && x.status !== "unknown");
      const k = !ss.length ? "unk" : deviceDown(ss) ? "down" : ss.some((x) => isProblem(x.status)) ? "mix" : "up";
      out[k]++; out.total++; out.of[o.id] = k;
    }
    return out;
  }
  function deviceDown(sensors) {
    const ev = sensors.filter((s) => s.status !== "paused" && s.status !== "unknown");
    const down = (s) => s.status === "down" || s.status === "downack";
    const ping = ev.filter(isPing);
    if (ping.length) return ping.some(down);
    return ev.length > 0 && ev.every(down);
  }

  // graph = { nodes: [{id, objectId?, tenant?}], parent: {nodeId: parentNodeId} }, down = Set de nodeIds fora.
  // Causa raiz = nó fora sem nenhum ancestral fora. Impacto = todos os descendentes e os clientes (tenants) deles.
  function topologyImpact(graph, down) {
    const kids = new Map();
    for (const [c, p] of Object.entries(graph.parent)) { if (!kids.has(p)) kids.set(p, []); kids.get(p).push(c); }
    const byId = new Map(graph.nodes.map((n) => [n.id, n]));
    const ancestorDown = (id) => { for (let p = graph.parent[id], guard = 0; p != null && guard < 1000; p = graph.parent[p], guard++) if (down.has(p)) return p; return null; };
    const roots = [];
    for (const id of down) {
      if (!byId.has(id) || ancestorDown(id)) continue;
      const below = [], stack = [...(kids.get(id) || [])], seen = new Set([id]);
      while (stack.length) { const c = stack.pop(); if (seen.has(c)) continue; seen.add(c); below.push(c); stack.push(...(kids.get(c) || [])); }
      const tenants = new Set([id, ...below].map((x) => byId.get(x) && byId.get(x).tenant).filter(Boolean));
      roots.push({ id, below, downBelow: below.filter((x) => down.has(x)), tenants: [...tenants].sort() });
    }
    return roots.sort((a, b) => b.tenants.length - a.tenants.length || b.below.length - a.below.length || a.id.localeCompare(b.id));
  }

  // junta os incidentes dos equipamentos abaixo de uma causa raiz no incidente dela (§16 + §18)
  function mergeByTopology(incidents, roots, nodeOfObject, nodeById) {
    if (!roots.length) return incidents;
    const rootOfNode = new Map();
    for (const r of roots) { rootOfNode.set(r.id, r); for (const b of r.below) rootOfNode.set(b, r); }
    const out = [], byRoot = new Map();
    for (const inc of incidents) {
      const objId = inc.objectId || (inc.sensors[0] && inc.sensors[0].parentId);
      const r = rootOfNode.get(nodeOfObject.get(objId));
      if (!r) { out.push(inc); continue; }
      let host = byRoot.get(r.id);
      if (!host) {
        const n = nodeById.get(r.id);
        host = { key: `root:${r.id}`, kind: "root", objectId: n && n.objectId, title: n ? n.name : r.id, sensors: [], merged: [] };
        byRoot.set(r.id, host); out.push(host);
      }
      host.sensors.push(...inc.sensors); host.merged.push(inc.title);
    }
    for (const [rid, h] of byRoot) {
      const r = roots.find((x) => x.id === rid);
      const clients = new Set([...r.tenants, ...h.sensors.map((s) => s.dims && s.dims.clientName).filter(Boolean)]);
      const starts = h.sensors.map(since).filter((t) => t != null);
      h.sensors.sort((a, b) => SEVERITY.indexOf(a.status) - SEVERITY.indexOf(b.status) || a.name.localeCompare(b.name));
      Object.assign(h, { status: worstStatus(h.sensors.map((s) => s.status)), clients: clients.size, clientNames: [...clients].sort(), below: r.below.length, downBelow: r.downBelow.length,
        impact: clients.size || r.below.length + 1,
        impactLabel: clients.size ? `${clients.size} cliente${clients.size > 1 ? "s" : ""}` : `${r.below.length + 1} equipamento${r.below.length ? "s" : ""}`,
        of: null, since: starts.length ? Math.min(...starts) : null,
        acked: h.sensors.some((s) => s.status === "downack") && !h.sensors.some((s) => s.status === "down" || s.status === "partialdown") });
    }
    return out.sort((a, b) => a.acked - b.acked || SEVERITY.indexOf(a.status) - SEVERITY.indexOf(b.status)
      || b.impact - a.impact || (a.since == null) - (b.since == null) || a.since - b.since || a.title.localeCompare(b.title));
  }

  // ideia do NOC Flex refeita: aviso pronto para os clientes afetados (texto nosso, sem dado técnico interno)
  function customerNotice(inc, now) {
    const quando = new Date(inc.since || now).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
    return `Olá! Identificamos uma instabilidade na região atendida por ${inc.title} desde ${quando}. `
      + `Nossa equipe técnica já está trabalhando na solução e avisaremos assim que tudo voltar ao normal. `
      + `Não é preciso reiniciar o seu equipamento. Pedimos desculpas pelo transtorno.`;
  }

  // §20 controles da visão (conceitos do Grafana Scenes refeitos): estado validado, lido e escrito na URL
  const SCENE = { periodo: [6, 24, 48], atualizar: [0, 10, 30, 60, 300] };
  function sceneState(qs) {
    const p = new URLSearchParams(qs || "");
    const pick = (k, list, d) => { const v = Number(p.get(k)); return p.has(k) && list.includes(v) ? v : d; };
    const pop = (p.get("pop") || "").trim();
    return { periodo: pick("periodo", SCENE.periodo, 24), pop: pop && pop.length <= 64 ? pop : "all",
      comparar: p.get("comparar") === "1", atualizar: pick("atualizar", SCENE.atualizar, null) };
  }
  // só grava o que difere do padrão, para o link ficar curto
  function sceneQuery(st) {
    const p = new URLSearchParams();
    if (st.periodo !== 24) p.set("periodo", st.periodo);
    if (st.pop && st.pop !== "all") p.set("pop", st.pop);
    if (st.comparar) p.set("comparar", "1");
    if (st.atualizar != null) p.set("atualizar", st.atualizar);
    return p.toString();
  }
  // disponibilidade de uma janela de horas (§17): média nas horas com leitura
  function availability(hours) {
    const k = hours.filter((h) => h.ratio != null);
    return k.length ? Math.round((1 - k.reduce((a, h) => a + h.ratio, 0) / k.length) * 1000) / 10 : null;
  }

  // §21 confiança no dado: a tela diz se o que mostra é atual (crítica P0)
  // conn = { lastOk, lostSince, mode }  ·  lastOk = horário da última leitura boa
  function liveState(conn, now, interval) {
    if (conn.lostSince != null) return { key: "lost", label: "Sem conexão", since: conn.lostSince, lastOk: conn.lastOk };
    if (conn.mode === "none") return { key: "paused", label: "Atualização desligada", lastOk: conn.lastOk };
    if (conn.lastOk == null) return { key: "loading", label: "Carregando", lastOk: null };
    // perdeu dois ciclos (com folga de meio ciclo) = desatualizado, mesmo sem erro explícito
    if (now - conn.lastOk > interval * 2500) return { key: "stale", label: "Desatualizado", lastOk: conn.lastOk };
    return { key: "live", label: "Ao vivo", lastOk: conn.lastOk };
  }

  // erro técnico -> problema e saída na língua do operador (nunca a mensagem crua sozinha)
  function humanError(raw, source) {
    const m = String(raw || "");
    const src = source || "servidor";
    if (/not authori[sz]ed|session terminated|invalid token|401|403/i.test(m))
      return { text: `${src} recusou o token de acesso.`, fix: "Confira o token em Configuração.", raw: m };
    if (/^offline$|sem rede/i.test(m))
      return { text: "Este computador está sem conexão de rede.", fix: "Confira o cabo ou o Wi-Fi; a tela volta sozinha quando a rede voltar.", raw: m };
    if (/failed to fetch|networkerror|load failed|cors/i.test(m))
      return { text: `${src} não respondeu ou bloqueou o navegador.`, fix: "Veja se o endereço está certo e se a origem do painel está liberada (CORS).", raw: m };
    if (/HTTP 5\d\d/.test(m)) return { text: `${src} teve um erro interno.`, fix: "Tente de novo em instantes; se continuar, veja o log do servidor.", raw: m };
    if (/sem problema aberto/.test(m)) return { text: "Esse alarme já foi resolvido.", fix: "Atualize a tela para ver o estado atual.", raw: m };
    return { text: `Algo falhou ao falar com ${src}.`, fix: "Tente de novo.", raw: m };
  }

  // desfaz um reconhecimento local (demonstração), devolvendo o estado anterior
  function unacknowledge(sensor) {
    if (sensor.status !== "downack" || !sensor.ack) return sensor;
    sensor.status = sensor.ack.previous || "down";
    sensor.ack = null;
    return sensor;
  }

  function pause(sensor) {
    if (sensor.status === "paused") return sensor;
    sensor.pausedFrom = sensor.status;
    sensor.status = "paused";
    return sensor;
  }
  function resume(sensor) {
    if (sensor.status !== "paused") return sensor;
    sensor.status = sensor.pausedFrom || "unknown";
    delete sensor.pausedFrom;
    return sensor;
  }

  // §9 — mapas
  function addToMap(map, objectId, top, left) {
    if (!Number.isInteger(objectId) && !(typeof objectId === "string" && objectId.trim())) throw new TypeError("objectId inválido");
    const item = { objectId, top: Math.max(0, Math.round(Number(top) || 0)), left: Math.max(0, Math.round(Number(left) || 0)) };
    map.items = (map.items || []).filter((i) => i.objectId !== objectId).concat(item);
    return item;
  }

  // §10 — relatórios
  function percentile(values, p) {
    if (!(p >= 1 && p <= 100)) throw new RangeError("percentil deve ser 1 a 100");
    const v = values.filter((x) => typeof x === "number" && Number.isFinite(x)).sort((a, b) => a - b);
    if (!v.length) return null;
    return v[Math.max(0, Math.ceil((p / 100) * v.length) - 1)]; // nearest-rank
  }

  function sensorReport(history, from, to, p) {
    p = p == null ? 95 : p;
    if (!(p >= 1 && p <= 100)) throw new RangeError("percentil deve ser 1 a 100");
    const rows = history.filter((h) => h.t >= from && h.t <= to);
    const counted = rows.filter((h) => h.status !== "paused" && h.status !== "unknown");
    if (!counted.length) return { noData: true };
    const vals = counted.map((h) => h.v).filter((x) => typeof x === "number");
    // leitura sem estado (ex.: histórico do Zabbix) entra nos valores, não na disponibilidade
    const withStatus = counted.filter((h) => h.status);
    const good = withStatus.filter((h) => !["down", "partialdown", "downack"].includes(h.status)).length;
    return {
      noData: false,
      samples: counted.length,
      availability: withStatus.length ? Math.round((good / withStatus.length) * 10000) / 100 : null,
      avg: vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null,
      min: vals.length ? Math.min(...vals) : null,
      max: vals.length ? Math.max(...vals) : null,
      percentile: percentile(vals, p),
    };
  }

  // §11 — registros
  function filterLogs(logs, opts) {
    opts = opts || {};
    const st = opts.status && opts.status.length ? new Set(opts.status) : null;
    const text = String(opts.text || "").trim().toLowerCase();
    return logs
      .filter((l) => (!st || st.has(l.status))
        && (opts.from == null || l.t >= opts.from)
        && (opts.to == null || l.t <= opts.to)
        && (!text || `${l.object} ${l.message}`.toLowerCase().includes(text)))
      .sort((a, b) => b.t - a.t);
  }

  // §12 — tíquetes
  function createTicket(list, data, now) {
    const title = String((data && data.title) || "").trim();
    if (!title) throw new Error("título obrigatório");
    const id = list.reduce((m, t) => Math.max(m, t.id), 0) + 1;
    const t = { id, title, objectId: data.objectId || null, assignee: data.assignee || null,
      priority: data.priority || 3, status: "open", history: [{ at: now || Date.now(), text: "Tíquete aberto" }] };
    list.push(t);
    return t;
  }
  function assignTicket(t, assignee, now) {
    if (t.status === "closed") throw new Error("tíquete fechado: reabra antes");
    t.assignee = assignee;
    t.history.push({ at: now || Date.now(), text: `Atribuído a ${assignee}` });
    return t;
  }
  function commentTicket(t, text, now) {
    text = String(text || "").trim();
    if (!text) throw new Error("comentário vazio");
    if (t.status === "closed") throw new Error("tíquete fechado: reabra antes");
    t.history.push({ at: now || Date.now(), text });
    return t;
  }
  const TICKET_FLOW = { resolve: ["open", "resolved"], close: ["resolved", "closed"], reopen: ["closed", "open"] };
  function moveTicket(t, action, now) {
    const step = TICKET_FLOW[action];
    if (!step) throw new Error("ação desconhecida");
    // fechar também vale direto de aberto
    const okFrom = action === "close" ? ["open", "resolved"] : [step[0]];
    if (!okFrom.includes(t.status)) throw new Error(`não dá para ${action} um tíquete ${t.status}`);
    t.status = step[1];
    t.history.push({ at: now || Date.now(), text: `Estado: ${step[1]}` });
    return t;
  }
  function filterTickets(list, opts) {
    opts = opts || {};
    return list.filter((t) => (!opts.assignee || t.assignee === opts.assignee) && (!opts.status || t.status === opts.status))
      .sort((a, b) => b.priority - a.priority || b.id - a.id);
  }

  root.Monit = {
    STATUS, SEVERITY, TYPE_ORDER, TYPE_LABEL, RELOAD_AFTER_CYCLES, isProblem, worstStatus, toCount,
    statusBar, statsFromSensors, needsReload, systemWarnings, maintenanceAlert, licenseAlert, shouldNotify, notificationText,
    shouldPlaySound, normalizeInterval, createTimer, dueBlocks, applyRefreshResult, createConnectionCheck,
    availableSensors, buildTree, pathOf, search, debounce, listSensors, setPriority, toggleFavorite, formatValue,
    alarms, acknowledge, expireAcks, since, ago, haTempo, incidents, hourlyProblems, health, seriesWindow, isPing, deviceDown, hostAvailability, topologyImpact, mergeByTopology, customerNotice, SCENE, sceneState, sceneQuery, availability, liveState, humanError, unacknowledge, pause, resume, addToMap, percentile, sensorReport, filterLogs,
    createTicket, assignTicket, commentTicket, moveTicket, filterTickets,
  };
})(typeof window !== "undefined" ? window : globalThis);
