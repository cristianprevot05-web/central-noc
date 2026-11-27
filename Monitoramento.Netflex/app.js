// Interface do Monitoramento Netflex. Regras ficam em core.js; aqui só tela e simulação.
(function () {
  "use strict";
  const M = window.Monit, D = window.MonitData, Z = window.MonitZabbix;
  const $ = (s, el) => (el || document).querySelector(s);
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const byId = (id) => D.objects.find((o) => String(o.id) === String(id));
  const stLabel = (s) => `<span class="st" style="--c:${M.STATUS[s].color}">${M.STATUS[s].label}</span>`;
  const fmtDate = (t) => new Date(t).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
  const store = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* sem storage */ } };
  const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) || d; } catch (e) { return d; } };

  // fonte: "demo" (dados fictícios) ou "zabbix" (API do seu Zabbix). O token fica só na sessão do navegador.
  const cfg = Object.assign({ interval: 30, sound: "off", source: "demo", url: "" }, load("monit.cfg", {}), { editing: false });
  // aberto pela API do Monitoramento (api/servidor.mjs): ela guarda os tokens e conversa com o Zabbix e o IXC
  const API = window.MONIT_API || null;
  if (API && API.zabbix.temToken) cfg.source = "zabbix";
  const zcfg = () => (API ? { url: location.origin + "/api/zabbix", token: "" } : { url: cfg.url, token: sessionStorage.getItem("monit.token") || "" });
  const isZbx = () => cfg.source === "zabbix";
  // IXC: quem é cliente, se está on-line e onde fica; na demonstração, um IXC fictício
  const IX = window.MonitIXC;
  let ixc = null, ixcErro = "";
  async function loadIxc() {
    try {
      ixc = API && API.ixc.temToken ? await IX.fetchAll(location.origin + "/api/ixc") : !isZbx() ? IX.toModel(D.ixc) : null;
      ixcErro = "";
    } catch (e) { ixcErro = e.message; }
  }
  // modo simples (padrão, para quem não é técnico) ou completo (NOC)
  let modo = load("monit.modo", "simples");
  const saveCfg = () => store("monit.cfg", { interval: cfg.interval, sound: cfg.sound, source: cfg.source, url: cfg.url, nbUrl: cfg.nbUrl || "", lnUrl: cfg.lnUrl || "" });

  // §18 inventário NetBox: na demonstração vem de data.js; com Zabbix, do NetBox configurado (opcional)
  const NB = window.MonitNetBox;
  const nbcfg = () => ({ url: cfg.nbUrl, token: sessionStorage.getItem("monit.nbtoken") || "" });
  // LibreNMS (opcional): vizinhos LLDP/CDP completam os cabos do NetBox
  const LN = window.MonitLibreNMS;
  const lncfg = () => ({ url: cfg.lnUrl, token: sessionStorage.getItem("monit.lntoken") || "" });
  const topo = { graph: null, tree: null, error: "", at: 0 };
  async function loadInventory() {
    try {
      const [nb, ln] = isZbx()
        ? await Promise.all([cfg.nbUrl ? NB.fetchAll(nbcfg()) : null, cfg.lnUrl ? LN.fetchAll(lncfg()) : null])
        : [NB.toGraph(D.netbox.devices, D.netbox.cables), LN.toGraph(D.librenms.devices, D.librenms.links)];
      const g = ln ? LN.merge(nb, ln) : nb;
      Object.assign(topo, { graph: g, tree: g ? NB.tree(g.nodes, g.links) : null, error: "", at: Date.now() });
    } catch (e) { topo.error = e.message; const h = M.humanError(e.message, /LibreNMS/.test(e.message) ? "O LibreNMS" : "O NetBox"); alertMsg(`${h.text} ${h.fix}`, "erro"); }
  }
  // estado atual da topologia: ligação com o monitorado, quem está fora e as causas raiz
  function topology() {
    if (!topo.graph) return null;
    for (const n of topo.graph.nodes) delete n.objectId;
    const cov = NB.match(topo.graph.nodes, D.objects);
    const sensorsOf = new Map();
    for (const s of D.sensors) (sensorsOf.get(s.parentId) || sensorsOf.set(s.parentId, []).get(s.parentId)).push(s);
    const down = new Set(topo.graph.nodes.filter((n) => n.objectId != null && M.deviceDown(sensorsOf.get(n.objectId) || [])).map((n) => n.id));
    const roots = M.topologyImpact({ nodes: topo.graph.nodes, parent: topo.tree.parent }, down);
    return Object.assign(cov, { down, roots, sensorsOf,
      nodeOfObject: new Map(topo.graph.nodes.filter((n) => n.objectId != null).map((n) => [n.objectId, n.id])),
      nodeById: new Map(topo.graph.nodes.map((n) => [n.id, n])) });
  }
  function allIncidents() {
    const inc = M.incidents(D.objects, D.sensors), t = topology();
    return t ? M.mergeByTopology(inc, t.roots, t.nodeOfObject, t.nodeById) : inc;
  }

  // prioridade e favorito são preferências locais (o Zabbix não tem esses campos)
  const prefs = load("monit.prefs", {});
  const savePref = (s) => { prefs[s.id] = { priority: s.priority, favorite: s.favorite }; store("monit.prefs", prefs); };
  const applyPrefs = (list) => { for (const s of list) if (prefs[s.id]) Object.assign(s, prefs[s.id]); };
  applyPrefs(D.sensors);

  const activity = { checks: 0, changes: 0 };
  const dismissed = new Set(JSON.parse(sessionStorage.getItem("monit.avisos") || "[]"));
  const conn = M.createConnectionCheck();
  let timer = M.createTimer({ interval: cfg.interval }).start();
  let prevStats = null;
  let lastNewAlarms = 0;
  // §21 confiança no dado: quando foi a última leitura boa e desde quando a fonte não responde
  const live = { lastOk: null, lostSince: null, error: null };
  const sourceName = () => (isZbx() ? "O Zabbix" : "O navegador");
  const liveNow = () => M.liveState({ lastOk: live.lastOk, lostSince: live.lostSince, mode: timer.mode }, Date.now(), timer.interval);
  const hm = (t) => (t == null ? "—" : new Date(t).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }));
  function renderConn() {
    const st = liveNow(), el = $("#conexao");
    let html = "";
    if (st.key === "lost") html = `<p><b>Sem conexão com ${isZbx() ? "o Zabbix" : "a rede"} desde ${hm(st.since)}.</b> A tela mostra a leitura de ${hm(st.lastOk)}. ${live.error ? esc(live.error.text + " " + live.error.fix) : ""}</p><button type="button" data-retry>Tentar agora</button>`;
    else if (st.key === "stale") html = `<p><b>Dados desatualizados.</b> A última leitura foi às ${hm(st.lastOk)} e as seguintes não chegaram.</p><button type="button" data-retry>Atualizar agora</button>`;
    if (el.dataset.html !== html) { el.dataset.html = html; el.innerHTML = html; el.hidden = !html; el.className = "conexao " + st.key; }
  }
  $("#conexao").addEventListener("click", (e) => { if (e.target.closest("[data-retry]")) { timer.running = false; refreshNow(); } });

  // ---------- barra de status ----------
  function stats() { return M.statsFromSensors(D.sensors, D.stats); }

  function renderBar() {
    const s = stats();
    if (M.needsReload(prevStats, s)) return location.reload();
    prevStats = s;
    const bar = M.statusBar(s);
    const colorOf = { Alarms: "down", PartialAlarms: "partialdown", AckAlarms: "downack", WarnSens: "warning",
      UpSens: "up", PausedSens: "paused", UnusualSens: "unusual", UnknownSens: "unknown" };
    const visible = bar.counters.filter((c) => c.visible);
    // novidades: chips; o de novos alarmes em laranja e piscando
    const NEWS = { NewAlarms: ["novos alarmes", "#/alarmes", "cont novo pisca"], NewMessages: ["registros", "#/registros", "cont"], NewTickets: ["tíquetes", "#/tiquetes", "cont"] };
    setIfChanged($("#contadores"), visible.filter((c) => NEWS[c.key]).map((c) => {
      const [txt, href, cls] = NEWS[c.key];
      return `<a class="${cls}" href="${href}" data-key="${c.key}">${c.count} ${txt}</a>`;
    }).join(""));
    // faixa de estados: largura proporcional e rótulo em texto (§1)
    setIfChanged($("#faixa"), visible.filter((c) => colorOf[c.key]).map((c) => {
      const st = colorOf[c.key];
      return `<a href="#/sensores?status=${st}" style="--c:${M.STATUS[st].color}"><span>${c.label}</span><b>${c.count}</b></a>`;
    }).join(""));
    // arco de tracinhos (do componente Finance Bento): a volta toda é o total, cada trecho um estado
    const est = visible.filter((c) => colorOf[c.key]).map((c) => ({ st: colorOf[c.key], n: Number(c.count) || 0 }));
    const tot = est.reduce((a, x) => a + x.n, 0), prob = est.filter((x) => M.isProblem(x.st)).reduce((a, x) => a + x.n, 0);
    let acc = 0; const cortes = est.map((x) => { acc += x.n; return [acc / (tot || 1), x.st]; });
    const N = 52, P2 = (r, a) => [r * Math.cos(a * Math.PI / 180), r * Math.sin(a * Math.PI / 180)];
    let arco = "";
    for (let i = 0; i <= N; i++) {
      const f = i / N, a = 180 + f * 180, st = (cortes.find(([e]) => f <= e + 1e-9) || cortes[cortes.length - 1] || [0, "unknown"])[1];
      const [x1, y1] = P2(118, a), [x2, y2] = P2(i % 13 === 0 ? 96 : 102, a);
      arco += `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${M.STATUS[st].color}" stroke-width="3.4" stroke-linecap="round"/>`;
    }
    setIfChanged($("#gaveta-arco"), `<svg viewBox="-128 -126 256 136" role="img" aria-label="${prob} de ${tot} sensores com problema">${arco}<text class="arco-n" y="-26" text-anchor="middle">${prob}</text><text class="arco-r" y="-6" text-anchor="middle">com problema de ${tot}</text></svg>`);
    setIfChanged($("#gaveta-n"), prob ? String(prob) : "");
    document.title = (bar.badge.red ? `(${bar.badge.count}) ` : "") + "Monitoramento Netflex";
    const nAlarmes = M.alarms(D.sensors).length;
    setIfChanged($("#cnt-alarmes"), nAlarmes ? String(nAlarmes) : "");
    // §1.2
    if (M.shouldNotify(lastNewAlarms, s.NewAlarms) && "Notification" in window && Notification.permission === "granted") {
      new Notification("Monitoramento Netflex", { body: M.notificationText(s) });
    }
    lastNewAlarms = M.toCount(s.NewAlarms);
    renderWarnings(s);
  }

  $("#contadores").addEventListener("click", (e) => {
    const a = e.target.closest("[data-key]");
    if (a && (a.dataset.key === "NewAlarms" || a.dataset.key === "NewMessages")) D.stats[a.dataset.key] = "";
  });

  function setIfChanged(el, html) { if (el.dataset.html !== html) { el.dataset.html = html; el.innerHTML = html; } }

  function renderWarnings(s) {
    const list = M.systemWarnings(s).map((w, i) => ({ ...w, id: "sys" + i, transient: true }));
    for (const a of [M.maintenanceAlert(s.MaintExpiryDays), M.licenseAlert(s.CommercialExpiryDays)]) if (a) list.push({ ...a, type: "warning" });
    setIfChanged($("#avisos-sis"), list.filter((w) => !dismissed.has(w.id)).map((w) =>
      `<div class="aviso ${w.type}"><span>${esc(w.text)}</span><button type="button" data-dismiss="${w.id}">Dispensar</button></div>`).join(""));
  }
  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-dismiss], [data-fechar]");
    if (!b) return;
    if (b.dataset.dismiss) {
      dismissed.add(b.dataset.dismiss);
      try { sessionStorage.setItem("monit.avisos", JSON.stringify([...dismissed])); } catch (err) { /* ok */ }
    }
    b.closest(".aviso").remove();
  });

  // ---------- busca (§4) ----------
  const busca = $("#busca"), sug = $("#sugestoes");
  function searchHtml(groups) {
    if (!groups.length) return `<div class="vazio">Nada encontrado</div>`;
    return groups.map((g) => `<h4>${g.count} ${g.label}</h4>` + g.items.map((o) =>
      `<div><a href="#/objeto/${o.id}">${esc(o.name)}</a> <span class="rot">${esc(M.pathOf(D.objects, o.id).slice(0, -1).map((p) => p.name).join(" › "))}</span></div>`).join("")
      + (g.more ? `<div><a href="#/busca/${encodeURIComponent(busca.value.trim())}">Mais…</a></div>` : "")).join("");
  }
  const runSearch = M.debounce(() => {
    const q = busca.value.trim();
    if (!q) { sug.classList.remove("on"); return; }
    busca.readOnly = true;
    sug.innerHTML = searchHtml(M.search(D.objects, q));
    sug.classList.add("on");
    busca.readOnly = false;
  }, 1000);
  busca.addEventListener("input", runSearch);
  busca.addEventListener("keydown", (e) => { if (e.key === "Enter" && busca.value.trim()) location.hash = "#/busca/" + encodeURIComponent(busca.value.trim()); if (e.key === "Escape") sug.classList.remove("on"); });
  document.addEventListener("click", (e) => { if (!e.target.closest(".busca")) sug.classList.remove("on"); });

  // ---------- telas ----------
  const views = {};

  const canAck = (s) => (s.source === "zabbix" ? s.eventids.length && s.status !== "downack" : s.status === "down" || s.status === "partialdown");
  const where = (s) => M.pathOf(D.objects, s.id).slice(1, -1).map((p) => p.name).join(" › ");

  // tabela de alarmes: tarja de gravidade, onde, desde quando; inline=true traz o formulário de reconhecer
  function alarmTable(list, inline) {
    if (!list.length) return `<div class="vazio">Sem alarmes ativos</div>`;
    const now = Date.now();
    return `<div class="tabela"><table><thead><tr><th aria-label="Gravidade"></th><th>Sensor</th><th class="m-hide">Onde</th><th>Desde</th><th>Mensagem</th><th aria-label="Ação"></th></tr></thead><tbody>
      ${list.map((s) => `<tr><td class="sev" style="--c:${M.STATUS[s.status].color}" title="${M.STATUS[s.status].label}"></td>
        <td><a href="#/objeto/${s.id}">${esc(s.name)}</a><div class="rot">${M.STATUS[s.status].label}<span class="m-only"> · ${esc(where(s))}</span></div></td>
        <td class="rot m-hide">${esc(where(s))}</td><td>${M.ago(M.since(s), now)}</td>
        <td>${s.ack ? `Reconhecido por ${esc(s.ack.by)}: ${esc(s.ack.message)}${s.ack.until ? ` (até ${fmtDate(s.ack.until)})` : ""}` : esc(s.message)}</td>
        <td>${!canAck(s) ? `<a href="#/objeto/${s.id}">Detalhes</a>` : inline ? `<form data-ack="${s.id}" class="filtros" style="margin:0;flex-wrap:nowrap">
          <input name="msg" required minlength="3" placeholder="o que está sendo feito" aria-label="O que está sendo feito"><input name="min" type="number" min="0" placeholder="min" style="width:64px" aria-label="Duração em minutos">
          <button class="prim">Reconhecer</button></form>` : `<button class="prim" data-goack="${s.id}">Reconhecer</button>`}</td></tr>`).join("")}</tbody></table></div>`;
  }

  // reconhecer seguro (crítica P1): confirmação na própria linha, "Enviando…" e desfazer
  let ackOpen = null, ackBusy = null, lastAck = null;
  const UNDO_MS = 15 * 60000;
  // incidente (§16) como linha da lista de problemas; a confirmação de reconhecer abre na linha de baixo
  function incCard(i) {
    const now = Date.now();
    const pons = new Map(Z.ponSummary(D.sensors).map((p) => [`pon:${p.olt}/${p.pon}`, p]));
    // nome repetido (ex.: dois "Ping") ganha o equipamento, para dizer de onde é
    const rep = (s) => i.sensors.filter((x) => x.name === s.name).length > 1;
    const nome = (s) => esc(s.name) + (rep(s) && byId(s.parentId) ? ` (${esc(byId(s.parentId).name)})` : "");
    const nomes = i.sensors.slice(0, 3).map((s) => `<a href="#/objeto/${s.id}">${nome(s)}</a>`).join(", ") + (i.sensors.length > 3 ? ` e mais ${i.sensors.length - 3}` : "");
    const massa = i.kind === "pon" && pons.get(i.key) && pons.get(i.key).massOutage;
    const ackable = i.sensors.some(canAck);
    const nAck = i.sensors.filter(canAck).length;
    const feito = lastAck && lastAck.key === i.key && Date.now() - lastAck.at < UNDO_MS ? lastAck : null;
    const cor = M.STATUS[i.status].color;
    const unidade = i.clients ? (i.clients > 1 ? "clientes" : "cliente") : i.kind === "root" ? (i.impact > 1 ? "equipamentos" : "equipamento") : i.sensors.length > 1 ? "sensores" : "sensor";
    const acoes = `${ackable && ackOpen !== i.key ? `<button type="button" class="prim" data-ackopen="${esc(i.key)}" aria-keyshortcuts="a">Reconhecer…</button>` : ""}<button type="button" data-tinc="${esc(i.key)}" aria-keyshortcuts="t">Abrir tíquete</button>${i.clients ? `<button type="button" class="link" data-aviso="${esc(i.key)}">Copiar aviso</button>` : ""}`;
    const conf = ackOpen === i.key && ackable ? `<tr class="conf"><td colspan="9"><form class="ack-conf" data-ackinc="${esc(i.key)}">
        <p><b>Reconhecer ${nAck} alarme${nAck > 1 ? "s" : ""} de ${esc(i.title)}?</b> ${isZbx() ? "Fica registrado no Zabbix com o seu usuário." : "Fica registrado com o seu nome."}</p>
        <label>O que está sendo feito <input name="msg" required minlength="3" autocomplete="off" placeholder="ex.: equipe a caminho do POP"></label>
        <label>Por quanto tempo <select name="min"><option value="0">até resolver</option><option value="30">30 min</option><option value="60">1 h</option><option value="240">4 h</option></select></label>
        <div class="ack-bt"><button class="prim" ${ackBusy === i.key ? "disabled" : ""}>${ackBusy === i.key ? "Enviando…" : "Confirmar"}</button><button type="button" data-ackcancel>Cancelar</button></div>
      </form></td></tr>` : "";
    // etiquetas como as tags do Zabbix: de onde é e quem sofre
    const tags = [];
    if (i.kind === "pon") { const [olt, pon] = i.key.slice(4).split("/"); tags.push(`olt: ${olt}`, `pon: ${i.key.slice(4 + olt.length + 1)}`); }
    if (i.kind === "root") tags.push("causa raiz");
    for (const n of (i.clientNames || []).slice(0, 2)) tags.push(`cliente: ${n}`);
    if ((i.clientNames || []).length > 2) tags.push(`+${i.clientNames.length - 2}`);
    const hora = i.since ? new Date(i.since).toLocaleTimeString("pt-BR") : "—";
    return `<tr class="inc${i.acked ? " ok" : ""}" tabindex="-1" data-inc="${esc(i.key)}" aria-label="${esc(i.title)}: ${esc(i.impactLabel)}">
      <td class="hora" title="${i.since ? fmtDate(i.since) : ""}">${hora}</td>
      <td class="sevz" style="--c:${cor}">${M.STATUS[i.status].label}</td>
      <td>${i.acked ? '<span class="stz ok">RECONHECIDO</span>' : '<span class="stz pb">PROBLEMA</span>'}</td>
      <td><a class="zh" href="${i.objectId ? `#/objeto/${i.objectId}` : "#/optica"}">${esc(i.title)}</a></td>
      <td class="causa"><div>${nomes}${i.of ? ` · ${i.sensors.length} de ${i.of} ONUs` : ""}</div>
        ${i.kind === "root" ? `<span class="nota raiz"><svg class="i"><use href="#i-alvo"/></svg>Causa raiz pela topologia: ${i.below} equipamento${i.below === 1 ? "" : "s"} abaixo${i.downBelow ? `, ${i.downBelow} sem resposta` : ""}${i.merged.length > 1 ? ` · reúne ${i.merged.map(esc).join(", ")}` : ""}. <a href="#/topologia">ver no mapa</a></span>` : ""}
        ${massa ? `<span class="nota hip"><svg class="i"><use href="#i-fibra"/></svg>Possível queda em massa na PON: confira uplink, energia e fibra antes de atender cliente por cliente.</span>` : ""}
        ${feito ? `<p class="feito" role="status">Reconhecido por ${esc(feito.by)} às ${hm(feito.at)}: “${esc(feito.msg)}”${feito.until ? ` · até ${hm(feito.until)}` : ""}. <button type="button" class="link" data-undo="${esc(i.key)}">Desfazer</button></p>` : ""}</td>
      <td class="imp-td"><b class="${i.clients ? "ruim" : ""}">${i.impact}</b> ${unidade}</td>
      <td class="dur">${M.haTempo(i.since, now).replace(/^há /, "")}</td>
      <td class="acoes-td"><div class="acoes">${acoes}</div></td>
      <td class="tags">${tags.map((t) => `<span class="tagz">${esc(t)}</span>`).join("")}</td></tr>${conf}`;
  }

  // §17 visão geral em bento: cada bloco com dado de monitoramento (bento.js)
  const flux = []; // um ponto por ciclo de atualização: verificações e problemas
  function pushFlux() {
    flux.push({ n: timer.cycles, t: Date.now(), checks: D.sensors.filter((s) => s.status !== "paused").length,
      problems: M.alarms(D.sensors).length, changes: activity.changes - flux.reduce((a, x) => a + x.changes, 0) });
    if (flux.length > 60) flux.shift();
  }
  // §20 controles da visão: período, POP, comparação e cadência vêm da URL (conceitos do Grafana Scenes)
  let appliedRefresh = null;
  views.inicio = () => window.MonitSimples.inicio({ API });
  const ctxSimples = () => ({ M, D, IX, ixc, ixcErro, API, incidents: allIncidents, live: liveNow(), rerender: () => route(),
    fontes: API ? ["Zabbix", "IXC"].filter((x, k) => (k ? API.ixc.temToken : isZbx())).join(" + ") || "nenhuma fonte ligada" : "demonstração com dados fictícios",
    abrirChamado: (title, texto) => { const t = M.createTicket(D.tickets, { title, assignee: D.user.name }); M.commentTicket(t, texto); if (isZbx()) store("monit.tickets", D.tickets); location.hash = "#/tiquetes/" + t.id; } });
  views.simples = () => window.MonitSimples.render(ctxSimples());
  views[""] = (q) => {
    if (modo === "simples") return views.simples();
    const scene = M.sceneState(new URLSearchParams(q).toString());
    if (scene.atualizar != null && scene.atualizar !== appliedRefresh) { // cadência escolhida na visão vale para a sessão
      appliedRefresh = scene.atualizar;
      timer = M.createTimer({ interval: scene.atualizar || cfg.interval, mode: scene.atualizar === 0 ? "none" : "elements" }).start();
    }
    const groups = M.buildTree(D.objects, null).flatMap((r) => (r.type === "group" ? [r] : r.children.filter((x) => x.type === "group")));
    const pop = groups.find((g) => String(g.id) === scene.pop);
    if (!pop) scene.pop = "all";
    const sensors = pop ? D.sensors.filter((s) => M.pathOf(D.objects, s.id).some((x) => x.id === pop.id)) : D.sensors;
    const inScope = new Set(sensors.map((s) => s.id));
    const incidents = () => allIncidents().filter((i) => !pop || i.sensors.some((s) => inScope.has(s.id)));
    return window.MonitBento.render({ M, Z, D: Object.assign({}, D, { sensors }), esc, timer, flux, isZbx, canAck, where, incCard, loadHistory, live: liveNow(),
      incidents, topology, topo, scene, groups: groups.map((g) => ({ id: g.id, name: g.name })), popName: pop ? pop.name : "", now: Date.now() });
  };

  // lista no padrão do NetBox: título, aba "Resultados N" e busca rápida que filtra a tabela sem recarregar
  const quick = {};
  const listHead = (titulo, n, extra) => `<div class="pg-h"><div><h1>${titulo}</h1></div>${extra ? `<div class="pg-acoes">${extra}</div>` : ""}</div>
    <div class="abas" role="presentation"><span class="aba on">Resultados <b>${n}</b></span></div>
    <div class="nb-bar"><input id="filtro-rapido" type="search" placeholder="Busca rápida" aria-label="Busca rápida nesta lista" autocomplete="off"></div>`;
  function applyQuick(input) {
    const q = input.value.trim().toLowerCase();
    quick[location.hash.split("?")[0]] = input.value;
    for (const el of $("#app").querySelectorAll("tbody tr, .tn")) el.classList.toggle(el.matches(".tn") ? "fora" : "oculto", !!q && !(el.textContent + " " + (el.title || "")).toLowerCase().includes(q));
  }

  views.dispositivos = () => {
    const li = (n) => `<li><span class="st" style="--c:${M.STATUS[n.status].color}"></span> <a href="#/objeto/${n.id}">${esc(n.name)}</a>
      ${n.type !== "sensor" ? `<span class="rot">${Object.entries(n.counts).map(([k, v]) => `${v} ${M.STATUS[k].label.toLowerCase()}`).join(" · ")}</span>` : `<span class="rot">${esc(M.formatValue(n))}</span>`}
      ${n.children.length ? `<ul>${n.children.map(li).join("")}</ul>` : ""}</li>`;
    const tempo = window.MonitBento.uptime({ M, D, esc, now: Date.now() });
    return `<h1>Equipamentos</h1>${tempo ? `<div style="margin-bottom:14px">${tempo}</div>` : ""}${window.MonitTopologia.honeycomb({ M, D, esc, topology, topo })}<h2 style="margin-top:16px">Árvore</h2><div class="card arvore"><ul>${M.buildTree(D.objects, null).map(li).join("")}</ul></div>`;
  };

  function sensorTable(list, opts) {
    if (!list.length) return `<div class="vazio">Nenhum sensor com esses filtros</div>`;
    const head = [[null, ""], ["status", "Estado"], ["name", "Sensor"], [null, "Caminho"], ["lastvalue", "Último valor"], [null, "Últimas leituras"], ["priority", "Prioridade"], [null, ""]];
    return `<div class="tabela"><table><thead><tr>${head.map(([k, l]) => `<th ${k ? `data-sort="${k}"` : ""}>${l}${opts && opts.sort === k ? (opts.desc ? " ▼" : " ▲") : ""}</th>`).join("")}</tr></thead><tbody>
      ${list.map((s) => {
        const vals = s.history.slice(-20).map((h) => h.v).filter((v) => typeof v === "number");
        const mx = Math.max(...vals.map(Math.abs), 1);
        return `<tr><td class="sev" style="--c:${M.STATUS[s.status].color}"></td><td>${stLabel(s.status)}</td><td><a href="#/objeto/${s.id}">${esc(s.name)}</a></td>
        <td class="rot">${esc(M.pathOf(D.objects, s.id).slice(0, -1).map((p) => p.name).join(" » "))}</td>
        <td>${esc(M.formatValue(s))}</td>
        <td><span class="barras" aria-hidden="true" style="--c:${M.STATUS[s.status].color}">${vals.map((v) => `<i style="height:${Math.max(2, (Math.abs(v) / mx) * 14)}px"></i>`).join("")}</span></td>
        <td class="estrelas">${[1, 2, 3, 4, 5].map((p) => `<button data-prio="${s.id}:${p}" class="${p <= s.priority ? "on" : ""}" aria-label="Prioridade ${p}"><svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2l3 6.6 7 .8-5.2 4.8 1.4 7L12 17.7 5.8 21.2l1.4-7L2 9.4l7-.8z"/></svg></button>`).join("")}</td>
        <td><button data-fav="${s.id}" aria-pressed="${s.favorite}" title="Favorito">${s.favorite ? "⚑" : "⚐"}</button>
            ${s.source === "zabbix" ? "" : `<button data-pause="${s.id}">${s.status === "paused" ? "Retomar" : "Pausar"}</button>`}</td></tr>`;
      }).join("")}</tbody></table></div>`;
  }

  const sensorOpts = { status: [], text: "", sort: "position", desc: false };
  views.sensores = (q) => {
    if (q.status) sensorOpts.status = q.status.split(",");
    const list = M.listSensors(D.sensors, sensorOpts);
    return `${listHead("Sensores", list.length)}<div class="filtros">
      ${M.SEVERITY.map((s) => `<label class="chip"><input type="checkbox" data-fstatus="${s}" ${sensorOpts.status.includes(s) ? "checked" : ""}> ${stLabel(s)}</label>`).join("")}
      <input id="ftexto" placeholder="Filtrar nome…" value="${esc(sensorOpts.text)}"></div>${sensorTable(list, sensorOpts)}`;
  };

  views.alarmes = () => {
    const list = M.alarms(D.sensors);
    return `${listHead("Problemas", list.length)}${alarmTable(list, true)}`;
  };

  views.objeto = (q, id) => {
    const o = byId(id);
    if (!o) return `<h1>Objeto não encontrado</h1>`;
    const crumbs = M.pathOf(D.objects, o.id).map((p) => `<a href="#/objeto/${p.id}">${esc(p.name)}</a>`).join(" › ");
    if (o.type === "sensor") {
      if (o.source === "zabbix" && !o.historyLoaded) loadHistory([o]);
      const zinfo = o.source === "zabbix" ? `<div class="rot">Chave ${esc(o.key)} · leitura ${o.clock ? fmtDate(o.clock) : "—"} · ${esc(o.observation)}${o.metric ? ` · ${esc(o.metric)} (${o.metricSource === "tag" ? "tag" : "candidato pelo nome"})` : ""}${o.text != null ? ` · valor: ${esc(String(o.text).slice(0, 200))}` : ""}</div>` : "";
      const r = M.sensorReport(o.history, 0, Infinity, 95);
      const vals = o.history.map((h) => h.v).filter((v) => typeof v === "number");
      const mn = Math.min(...vals), mx = Math.max(...vals);
      const pts = o.history.map((h, i) => typeof h.v === "number" ? `${(i / (o.history.length - 1)) * 600},${100 - ((h.v - mn) / (mx - mn || 1)) * 90}` : null).filter(Boolean).join(" ");
      return `<div class="rot">${crumbs}</div><h1>${esc(o.name)} ${stLabel(o.status)}</h1><div class="grade">
        <div class="card"><h2>Últimas 48 h</h2>${pts ? `<svg viewBox="0 0 600 110" width="100%" role="img" aria-label="Gráfico"><polyline fill="none" stroke="var(--link)" stroke-width="2" points="${pts}"/></svg>` : `<div class="vazio">Sem leituras</div>`}</div>
        <div class="card"><h2>Resumo</h2>${r.noData ? "Sem dados" : `${r.availability != null ? `<div>Disponibilidade: <b>${r.availability}%</b></div>` : ""}
          <div>Último valor: ${esc(M.formatValue(o))}</div>${r.avg != null ? `<div>Média ${r.avg.toFixed(2)} · mín ${r.min} · máx ${r.max} · p95 ${r.percentile}</div>` : ""}`}
          <div>${esc(o.message)}</div>${zinfo}
          <div class="rot">ID #${esc(o.id)} · prioridade ${o.priority}</div></div></div>${timeline([o.id])}`;
    }
    const children = D.sensors.filter((s) => M.pathOf(D.objects, s.id).some((p) => p.id === o.id));
    const ativos = children.filter((s) => s.status === "up").length;
    return `<div class="rot">${crumbs}</div><h1>${esc(o.name)}</h1>
      <p class="rot">${o.host ? `IP ${esc(o.host)} · ` : ""}Sensores ${ativos} de ${children.length} · ID #${esc(o.id)}</p>${o.type === "device" ? window.MonitTopologia.trace({ M, D, esc, topology, topo }, o.id) : ""}${timeline([o.id, ...children.map((s) => s.id)])}${sensorTable(M.listSensors(children, {}))}`;
  };

  // linha do tempo de um objeto: mudanças de estado e reconhecimentos dele e dos sensores abaixo, mais recentes primeiro
  function timeline(ids) {
    const set = new Set(ids.map(String));
    const evs = D.logs.filter((l) => set.has(String(l.objectId))).sort((a, b) => b.t - a.t).slice(0, 12);
    if (!evs.length) return "";
    return `<section class="painel" style="margin:14px 0" aria-labelledby="h-linha"><header class="painel-h"><h2 id="h-linha">Linha do tempo</h2><a href="#/registros">todos os registros</a></header>
      <ol class="linha">${evs.map((l) => `<li style="--c:${M.STATUS[l.status] ? M.STATUS[l.status].color : "var(--texto-3)"}"><time>${fmtDate(l.t)}</time>
        <div><a href="#/objeto/${esc(l.objectId)}">${esc(l.object)}</a> <span class="rot">${M.haTempo(l.t, Date.now())}</span><p>${esc(l.message)}</p></div></li>`).join("")}</ol></section>`;
  }

  // histórico do Zabbix (48 h) sob demanda; demo já vem com histórico
  const loading = new Set();
  function loadHistory(list) {
    const todo = list.filter((s) => s.source === "zabbix" && !s.historyLoaded && !loading.has(s.id));
    if (!todo.length) return;
    todo.forEach((s) => loading.add(s.id));
    let err = null;
    Promise.all(todo.map((s) => Z.history(zcfg(), s, Date.now() - 48 * 3600000)
      .then((h) => { s.history = h; }, (e) => { err = e; })
      .finally(() => { s.historyLoaded = true; loading.delete(s.id); }))) // tentado uma vez por carga; sem laço em erro
      .then(() => { if (err) alertMsg(errText(err), "erro"); rerender(); });
  }

  // §15 óptica e PON
  const LEVEL = { ok: ["OK", "var(--st-up)"], warning: ["Sinal baixo", "var(--st-warn)"], critical: ["Sinal crítico", "var(--st-down)"],
    high: ["Sinal alto (saturação)", "var(--st-unusual)"], unknown: ["Sem leitura", "var(--st-unknown)"] };
  views.optica = () => {
    const opt = D.sensors.filter((s) => s.metric === "optical_rx" || s.metric === "optical_tx");
    const pons = Z.ponSummary(D.sensors);
    return `${listHead("Óptica e ONUs", opt.length)}
      ${pons.length ? `<h2>PONs</h2><div class="tabela"><table><thead><tr><th>OLT / PON</th><th>Leituras recentes</th><th>Com problema</th><th>Sem leitura recente</th><th>Avaliação</th></tr></thead><tbody>
      ${pons.map((p) => `<tr><td>${esc(p.key)}</td><td>${p.total}</td><td>${p.problem} (${Math.round(p.ratio * 100)}%)</td><td>${p.unknown}</td>
        <td>${p.massOutage ? `<b style="color:var(--st-down)">Possível queda em massa</b> <span class="rot">hipótese: confira uplink, energia e fibra</span>` : "Normal"}</td></tr>`).join("")}</tbody></table></div>` : ""}
      <h2 style="margin-top:16px">Potência óptica</h2>
      ${opt.length ? `<div class="tabela"><table><thead><tr><th>Cliente</th><th>OLT / PON / ONU</th><th>Valor</th><th>Nível</th><th>Sensor</th><th>Origem</th></tr></thead><tbody>
      ${opt.map((s) => { const lv = s.metric === "optical_rx" && s.observation !== "stale" ? Z.opticalLevel(s.lastValue) : "unknown";
        return `<tr><td>${s.dims.clientName ? `<b>${esc(s.dims.clientName)}</b>` : `<span class="rot">sem vínculo</span>`}</td><td>${esc([s.dims.olt, s.dims.pon, s.dims.onu].filter(Boolean).join(" / ") || "—")}</td>
        <td>${esc(M.formatValue(s))}</td>
        <td><span class="st" style="--c:${LEVEL[lv][1]}">${LEVEL[lv][0]}</span></td><td><a href="#/objeto/${s.id}">${esc(s.name)}</a></td>
        <td class="rot">${s.metricSource === "tag" ? "tag netflex.metric" : "candidato pelo nome (não é ONU confirmada)"}</td></tr>`; }).join("")}</tbody></table></div>`
      : `<div class="vazio">Nenhum item com <code>netflex.metric=optical_rx/tx</code> nem candidato em dBm.</div>`}`;
  };

  let selMapObj = null;
  views.mapas = () => (D.maps.length ? "" : `<h1>Mapas</h1><div class="vazio">Nenhum mapa</div>`) + D.maps.map((m) => `<h1>${esc(m.name)} ${m.public ? `<span class="rot">(público, somente leitura)</span>` : ""}${m.readOnly ? `<span class="rot"> (mapa do Zabbix, edite no Zabbix)</span>` : ""}</h1>
    ${m.readOnly ? "" : `<div class="filtros"><label><input type="checkbox" id="editarMapa" ${cfg.editing ? "checked" : ""}> Modo edição</label>
    ${cfg.editing ? `<select id="mapObj"><option value="">Objeto para posicionar…</option>${D.objects.filter((o) => o.type === "device" || o.type === "group").map((o) => `<option value="${o.id}" ${String(selMapObj) === String(o.id) ? "selected" : ""}>${esc(o.name)}</option>`).join("")}</select><span class="rot">clique no mapa para posicionar</span>` : ""}</div>`}
    <div class="mapa" data-map="${m.id}">${m.items.map((i) => {
      const n = M.buildTree(D.objects, null); // estado ao vivo
      const find = (arr) => { for (const x of arr) { if (x.id === i.objectId) return x; const f = find(x.children); if (f) return f; } return null; };
      const node = find(n) || { name: "?", status: "unknown" };
      return `<a class="item" href="#/objeto/${i.objectId}" style="top:${i.top}px;left:${i.left}px;--c:${M.STATUS[node.status].color}">${stLabel(node.status)} ${esc(node.name)}</a>`;
    }).join("")}</div>`).join("");

  // no Zabbix o relatório cobre os sensores favoritos (⚑); na demo, a definição salva
  views.relatorios = () => D.reports.map((r) => {
    const list = isZbx() ? D.sensors.filter((s) => s.favorite) : r.objectIds.map(byId).filter(Boolean);
    loadHistory(list);
    const num = (x) => (x == null ? "—" : Math.round(x * 100) / 100);
    return `<h1>${esc(isZbx() ? "Sensores favoritos" : r.name)}</h1>
    <div class="filtros"><label>Percentil <input id="pct" type="number" min="1" max="100" value="${r.percentile}" style="width:80px"></label><span class="rot">${isZbx() ? "marque ⚐ na lista de sensores para incluir" : `Agendamento: ${esc(r.schedule)}`} · período: últimas 48 h</span></div>
    ${list.length ? `<div class="tabela"><table><thead><tr><th>Sensor</th><th>Disponibilidade</th><th>Média</th><th>Mín</th><th>Máx</th><th>p${r.percentile}</th></tr></thead><tbody>
    ${list.map((s) => { const x = M.sensorReport(s.history, Date.now() - 48 * 3600000, Infinity, r.percentile);
      return `<tr><td>${esc(M.pathOf(D.objects, s.id).slice(-2).map((p) => p.name).join(" › "))}</td>${x.noData ? `<td colspan="5">${loading.has(s.id) ? "Carregando…" : "Sem dados"}</td>` :
      `<td>${x.availability == null ? "—" : x.availability + "%"}</td><td>${num(x.avg)}</td><td>${num(x.min)}</td><td>${num(x.max)}</td><td>${num(x.percentile)}</td>`}</tr>`; }).join("")}</tbody></table></div>` : `<div class="vazio">Nenhum sensor no relatório</div>`}`;
  }).join("");

  const logOpts = { status: [], text: "", from: null, to: null };
  views.registros = () => {
    const list = M.filterLogs(D.logs, logOpts);
    const d = (t) => (t == null ? "" : new Date(t).toISOString().slice(0, 10));
    return `${listHead("Registros", list.length)}<div class="filtros">
      <select id="lstatus"><option value="">Todos os estados</option>${M.SEVERITY.map((s) => `<option value="${s}" ${logOpts.status[0] === s ? "selected" : ""}>${M.STATUS[s].label}</option>`).join("")}</select>
      <label>De <input type="date" id="lfrom" value="${d(logOpts.from)}"></label><label>Até <input type="date" id="lto" value="${d(logOpts.to)}"></label>
      <input id="ltexto" placeholder="Texto…" value="${esc(logOpts.text)}"></div>
      ${list.length ? `<div class="tabela"><table><thead><tr><th>Data</th><th>Objeto</th><th>Estado</th><th>Mensagem</th></tr></thead><tbody>
      ${list.map((l) => `<tr><td>${fmtDate(l.t)}</td><td><a href="#/objeto/${l.objectId}">${esc(l.object)}</a></td><td>${stLabel(l.status)}</td><td>${esc(l.message)}</td></tr>`).join("")}</tbody></table></div>` : `<div class="vazio">Nenhum registro</div>`}`;
  };

  const ticketOpts = { assignee: "", status: "open" };
  const TSTATUS = { open: "Aberto", resolved: "Resolvido", closed: "Fechado" };
  views.tiquetes = (q, id) => {
    if (id) {
      const t = D.tickets.find((x) => x.id === Number(id));
      if (!t) return `<h1>Tíquete não encontrado</h1>`;
      const acts = { open: ["resolve", "close"], resolved: ["close", "reopen"], closed: ["reopen"] }[t.status].filter((a) => a !== "reopen" || t.status === "closed");
      const lbl = { resolve: "Resolver", close: "Fechar", reopen: "Reabrir" };
      return `<div class="rot"><a href="#/tiquetes">Tíquetes</a></div><h1>#${t.id} ${esc(t.title)}</h1>
        <p>${TSTATUS[t.status]} · responsável: ${esc(t.assignee || "—")} · prioridade ${t.priority}${t.objectId && byId(t.objectId) ? ` · objeto <a href="#/objeto/${t.objectId}">${esc(byId(t.objectId).name)}</a>` : ""}</p>
        <div class="filtros">${acts.map((a) => `<button data-tact="${t.id}:${a}">${lbl[a]}</button>`).join("")}</div>
        ${t.status !== "closed" ? `<form data-tassign="${t.id}" class="filtros"><input name="who" placeholder="Atribuir a…" required><button>Atribuir</button></form>
        <form data-tcomment="${t.id}" class="filtros"><input name="txt" placeholder="Comentário" style="flex:1"><button class="prim">Comentar</button></form>` : ""}
        <div class="card">${t.history.map((h) => `<div><span class="rot">${fmtDate(h.at)}</span> ${esc(h.text)}</div>`).join("")}</div>`;
    }
    const list = M.filterTickets(D.tickets, ticketOpts);
    return `${listHead("Tíquetes", list.length)}<form id="novoTicket" class="filtros"><input name="title" placeholder="Novo tíquete: título" style="flex:1" required>
      <input name="assignee" placeholder="Responsável" value="${esc(D.user.name)}"><button class="prim">Abrir</button></form>
      <div class="filtros"><select id="tstatus"><option value="">Todos</option>${Object.entries(TSTATUS).map(([k, v]) => `<option value="${k}" ${ticketOpts.status === k ? "selected" : ""}>${v}</option>`).join("")}</select>
      <label><input type="checkbox" id="tmine" ${ticketOpts.assignee ? "checked" : ""}> Só meus</label></div>
      ${list.length ? `<div class="tabela"><table><thead><tr><th>#</th><th>Título</th><th>Estado</th><th>Responsável</th><th>Prioridade</th></tr></thead><tbody>
      ${list.map((t) => `<tr><td>${t.id}</td><td><a href="#/tiquetes/${t.id}">${esc(t.title)}</a></td><td>${TSTATUS[t.status]}</td><td>${esc(t.assignee || "—")}</td><td>${"★".repeat(t.priority)}</td></tr>`).join("")}</tbody></table></div>` : `<div class="vazio">Nenhum tíquete</div>`}`;
  };

  views.configuracao = () => `<h1>Configuração</h1><form id="cfg" class="card" style="display:grid;gap:12px;max-width:520px">
    <label>Fonte de dados <select name="source"><option value="demo" ${!isZbx() ? "selected" : ""}>Demonstração (dados fictícios)</option><option value="zabbix" ${isZbx() ? "selected" : ""}>Zabbix (API)</option></select></label>
    <label>URL do Zabbix <input name="url" type="url" placeholder="http://127.0.0.1:8760/zabbix" value="${esc(cfg.url)}" style="width:100%"></label>
    <label>Token de API <input name="token" type="password" autocomplete="off" placeholder="${sessionStorage.getItem("monit.token") ? "(guardado nesta sessão)" : "Usuário › API tokens no Zabbix"}" style="width:100%"></label>
    <span class="rot">O token fica só nesta aba do navegador (sessionStorage) e some ao fechá-la. Use um usuário de leitura; reconhecer alarmes exige permissão de reconhecimento.</span>
    <label>URL do NetBox (opcional) <input name="nbUrl" type="url" placeholder="http://netbox.local" value="${esc(cfg.nbUrl || "")}" style="width:100%"></label>
    <label>Token do NetBox <input name="nbToken" type="password" autocomplete="off" placeholder="${sessionStorage.getItem("monit.nbtoken") ? "(guardado nesta sessão)" : "nbt_… ou token v1, só leitura"}" style="width:100%"></label>
    <span class="rot">O NetBox dá a topologia (cabos), os clientes (tenants) e a cobertura. Libere a origem deste painel em <code>CORS_ORIGIN_WHITELIST</code> do NetBox.</span>
    <label>URL do LibreNMS (opcional) <input name="lnUrl" type="url" placeholder="http://librenms.local" value="${esc(cfg.lnUrl || "")}" style="width:100%"></label>
    <label>Token do LibreNMS <input name="lnToken" type="password" autocomplete="off" placeholder="${sessionStorage.getItem("monit.lntoken") ? "(guardado nesta sessão)" : "API Settings › Create API access token"}" style="width:100%"></label>
    <span class="rot">O LibreNMS completa o mapa com os vizinhos LLDP/CDP que ele descobriu. Ligação que o NetBox não documenta aparece pontilhada. Só leitura.</span>
    <label>Intervalo de atualização (s) <input name="interval" type="number" min="5" value="${cfg.interval}"></label>
    <label>Alarme sonoro <select name="sound">${[["off", "Desligado"], ["dashboard", "Só em dashboards"], ["always", "Sempre"]].map(([v, l]) => `<option value="${v}" ${cfg.sound === v ? "selected" : ""}>${l}</option>`).join("")}</select></label>
    <button class="prim">Salvar</button>
    <button type="button" id="notif">Permitir notificações na área de trabalho</button></form>`;

  views.topologia = () => window.MonitTopologia.render({ M, esc, topology, topo, error: topo.error });

  views.busca = (q, term) => {
    const t = decodeURIComponent(term || "");
    return `<h1>Pesquisando "${esc(t)}"</h1><div class="card">${searchHtml(M.search(D.objects, t, { limit: 1000 }))}</div>`;
  };

  // ---------- roteamento ----------
  function route() {
    const [path, qs] = location.hash.replace(/^#\/?/, "").split("?");
    const [name, arg] = path.split("/");
    const q = Object.fromEntries(new URLSearchParams(qs || ""));
    let atual = null;
    document.querySelectorAll("#nav a").forEach((a) => {
      const on = a.getAttribute("href") === "#/" + (name || "");
      a.classList.toggle("ativo", on); a.toggleAttribute("aria-current", on);
      if (on) atual = [...a.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join("").trim(); // sem o contador
    });
    document.body.classList.remove("menu-on"); $("#menu-bt").setAttribute("aria-expanded", "false");
    const keep = focusKey(document.activeElement);
    $("#app").innerHTML = (views[name] || views[""])(q, arg);
    if (keep) { const el = $("#app").querySelector(keep); if (el) el.focus({ preventScroll: true }); }
    if ($("#topo3d") && window.MonitTopo3D) window.MonitTopo3D.mount({ M, esc, topology, topo }, $("#topo3d"));
    const fr = $("#filtro-rapido"); if (fr) { fr.value = quick[location.hash.split("?")[0]] || ""; if (fr.value) applyQuick(fr); }
    if (q.foco) { const i = $(`form[data-ack="${CSS.escape(q.foco)}"] input`); if (i) i.focus(); } // veio do "Reconhecer" da visão geral
  }
  // identifica o elemento focado por id ou pelos data-* dele, para devolver o foco após redesenhar
  function focusKey(el) {
    if (!el || !$("#app").contains(el) || el === $("#app")) return null;
    if (el.id) return "#" + CSS.escape(el.id);
    const attrs = el.getAttributeNames().filter((n) => n.startsWith("data-") && n !== "data-html");
    return attrs.length ? el.tagName.toLowerCase() + attrs.map((n) => `[${n}="${CSS.escape(el.getAttribute(n))}"]`).join("") : null;
  }
  function rerender() {
    if (location.hash.startsWith("#/inicio")) return; // não apaga o que a pessoa está digitando no assistente
    const a = document.activeElement;
    if (a && $("#app").contains(a) && /INPUT|SELECT|TEXTAREA/.test(a.tagName)) return; // não atrapalha quem digita
    route();
  }
  window.addEventListener("hashchange", route);

  // ---------- ações ----------
  const app = $("#app");
  app.addEventListener("click", (e) => {
    const t = e.target.closest("button,th,.mapa");
    if (!t) return;
    const d = t.dataset;
    if (d.prio) { const i = d.prio.lastIndexOf(":"), s = byId(d.prio.slice(0, i)); M.setPriority(s, Number(d.prio.slice(i + 1))); savePref(s); }
    else if (d.fav) { const s = byId(d.fav); M.toggleFavorite(s); savePref(s); }
    else if (d.aviso) { // ideia do NOC Flex: aviso pronto para os clientes afetados
      const i = allIncidents().find((x) => x.key === d.aviso);
      if (!i) return;
      const txt = M.customerNotice(i, Date.now());
      (navigator.clipboard ? navigator.clipboard.writeText(txt) : Promise.reject(new Error("sem área de transferência")))
        .then(() => alertMsg(`Aviso copiado para ${i.impactLabel}`), () => window.prompt("Copie o aviso:", txt));
      return;
    }
    else if (d.ackopen) { ackOpen = d.ackopen; route(); const inp = $(`form[data-ackinc="${CSS.escape(ackOpen)}"] input`); if (inp) inp.focus(); return; }
    else if ("ackcancel" in d) { const k = ackOpen; ackOpen = null; route(); const b = $(`[data-ackopen="${CSS.escape(k)}"]`); if (b) b.focus(); return; }
    else if (d.undo) { undoAck(); return; }
    else if (d.goack) { location.hash = "#/alarmes?foco=" + encodeURIComponent(d.goack); return; }
    else if (d.tinc) { // incidente vira tíquete já descrito
      const i = allIncidents().find((x) => x.key === d.tinc);
      if (!i) return;
      const t = M.createTicket(D.tickets, { title: `${i.title}: ${i.impactLabel} afetado${i.impact > 1 ? "s" : ""}`, objectId: i.objectId || i.sensors[0].id,
        assignee: D.user.name, priority: i.status === "down" ? 5 : 3 });
      M.commentTicket(t, `Sensores: ${i.sensors.map((s) => `${s.name} (${M.STATUS[s.status].label})`).join(", ")}`);
      if (isZbx()) store("monit.tickets", D.tickets);
      location.hash = "#/tiquetes/" + t.id;
      return;
    }
    else if (d.pause) { const s = byId(d.pause); s.status === "paused" ? M.resume(s) : M.pause(s); log(s, s.status === "paused" ? "Pausado pelo usuário" : "Retomado"); }
    else if (d.sort) { sensorOpts.desc = sensorOpts.sort === d.sort ? !sensorOpts.desc : false; sensorOpts.sort = d.sort; }
    else if (d.tact) { const [id, a] = d.tact.split(":"); M.moveTicket(D.tickets.find((x) => x.id === Number(id)), a); if (isZbx()) store("monit.tickets", D.tickets); }
    else if (d.map && cfg.editing && selMapObj) {
      const r = t.getBoundingClientRect(), m = D.maps.find((x) => String(x.id) === d.map);
      if (m.readOnly) return;
      M.addToMap(m, selMapObj, e.clientY - r.top, e.clientX - r.left);
    } else if (t.id === "notif" && "Notification" in window) { Notification.requestPermission(); return; }
    else return;
    route(); renderBar();
  });

  app.addEventListener("change", (e) => {
    const t = e.target;
    if (t.dataset.fstatus) sensorOpts.status = [...app.querySelectorAll("[data-fstatus]:checked")].map((x) => x.dataset.fstatus);
    else if (t.id === "editarMapa") cfg.editing = t.checked;
    else if (t.id === "mapObj") selMapObj = t.value ? (byId(t.value) || {}).id : null;
    else if (t.id === "lstatus") logOpts.status = t.value ? [t.value] : [];
    else if (t.id === "lfrom") logOpts.from = t.value ? new Date(t.value + "T00:00:00").getTime() : null;
    else if (t.id === "lto") logOpts.to = t.value ? new Date(t.value + "T23:59:59.999").getTime() : null;
    else if (t.id === "tstatus") ticketOpts.status = t.value;
    else if (t.id === "tmine") ticketOpts.assignee = t.checked ? D.user.name : "";
    else if (t.id === "pct") { const p = Number(t.value); if (p >= 1 && p <= 100) D.reports[0].percentile = p; else { t.setCustomValidity("1 a 100"); t.reportValidity(); return; } }
    else return;
    route();
  });

  app.addEventListener("input", (e) => { if (e.target.id === "filtro-rapido") applyQuick(e.target); });
  app.addEventListener("input", M.debounce((e) => {
    if (e.target.id === "ftexto") sensorOpts.text = e.target.value;
    else if (e.target.id === "ltexto") logOpts.text = e.target.value;
    else return;
    const pos = e.target.selectionStart, id = e.target.id;
    route();
    const el = document.getElementById(id); el.focus(); el.setSelectionRange(pos, pos);
  }, 250));

  app.addEventListener("submit", (e) => {
    e.preventDefault();
    const f = e.target, fd = new FormData(f), d = f.dataset;
    try {
      if (d.ackinc) { // reconhece o incidente inteiro de uma vez
        const i = allIncidents().find((x) => x.key === d.ackinc);
        const alvo = i ? i.sensors.filter(canAck) : [];
        if (!alvo.length) return;
        const msg = String(fd.get("msg") || "").trim(), minutes = Number(fd.get("min")) || 0;
        if (msg.length < 3) { f.querySelector("input").setCustomValidity("Diga em poucas palavras o que está sendo feito"); f.reportValidity(); return; }
        const at = Date.now();
        const reg = { key: i.key, title: i.title, at, by: D.user.name, msg, until: minutes ? at + minutes * 60000 : null,
          sensorIds: alvo.map((s) => s.id), eventids: [...new Set(alvo.flatMap((s) => s.eventids || []))] };
        if (isZbx()) {
          ackBusy = i.key; route();
          Z.acknowledge(zcfg(), reg.eventids, msg, minutes).then(() => { ackBusy = null; ackOpen = null; lastAck = reg; return refreshNow(); },
            (err) => { ackBusy = null; alertMsg(errText(err), "erro"); route(); });
          return;
        }
        for (const s of alvo) { M.acknowledge(s, { message: msg, minutes, user: D.user }); log(s, "Reconhecido: " + msg); }
        ackOpen = null; lastAck = reg;
      } else if (d.ack) {
        const s = byId(d.ack), minutes = Number(fd.get("min")) || 0;
        if (s.source === "zabbix") { // grava no Zabbix (reconhecer + mensagem + suprimir) e relê
          f.querySelector("button").disabled = true;
          Z.acknowledge(zcfg(), s.eventids, fd.get("msg"), minutes).then(() => refreshNow(), (err) => { alertMsg(errText(err), "erro"); route(); });
          return;
        }
        M.acknowledge(s, { message: fd.get("msg"), minutes, user: D.user }); log(s, "Reconhecido: " + (fd.get("msg") || ""));
      }
      else if (d.tassign) M.assignTicket(D.tickets.find((x) => x.id === Number(d.tassign)), String(fd.get("who")).trim());
      else if (d.tcomment) M.commentTicket(D.tickets.find((x) => x.id === Number(d.tcomment)), fd.get("txt"));
      else if (f.id === "novoTicket") { const t = M.createTicket(D.tickets, { title: fd.get("title"), assignee: fd.get("assignee") || null }); location.hash = "#/tiquetes/" + t.id; }
      else if (f.id === "cfg") {
        cfg.interval = M.normalizeInterval(fd.get("interval")); cfg.sound = fd.get("sound");
        cfg.source = fd.get("source"); cfg.url = String(fd.get("url") || "").trim();
        if (fd.get("token")) sessionStorage.setItem("monit.token", String(fd.get("token")).trim());
        cfg.nbUrl = String(fd.get("nbUrl") || "").trim();
        if (fd.get("nbToken")) sessionStorage.setItem("monit.nbtoken", String(fd.get("nbToken")).trim());
        cfg.lnUrl = String(fd.get("lnUrl") || "").trim();
        if (fd.get("lnToken")) sessionStorage.setItem("monit.lntoken", String(fd.get("lnToken")).trim());
        saveCfg();
        timer = M.createTimer({ interval: cfg.interval }).start();
        location.reload(); // troca de fonte recomeça do zero
        return;
      }
    } catch (err) { alertMsg(err.message, "erro"); return; }
    if (isZbx()) store("monit.tickets", D.tickets);
    route(); renderBar();
  });

  function alertMsg(text, kind) {
    const el = document.createElement("div");
    el.className = "aviso " + (kind === "erro" ? "erro" : "info");
    el.setAttribute("role", kind === "erro" ? "alert" : "status");
    el.innerHTML = `<span></span>${kind === "erro" ? '<button type="button" data-fechar>Fechar</button>' : ""}`;
    el.firstChild.textContent = text;
    $("#avisos").append(el);
    if (kind !== "erro") setTimeout(() => el.remove(), 5000);
  }
  const errText = (e) => { const h = M.humanError(e && e.message, sourceName()); return `${h.text} ${h.fix}`; };

  async function undoAck() {
    const r = lastAck;
    if (!r) return;
    lastAck = null;
    if (isZbx()) {
      try { await Z.unacknowledge(zcfg(), r.eventids, `Desfeito por ${D.user.name}`); alertMsg(`Reconhecimento de ${r.title} desfeito.`); return refreshNow(); }
      catch (e) { lastAck = r; alertMsg(errText(e), "erro"); return route(); }
    }
    for (const id of r.sensorIds) { const s = byId(id); if (s) { M.unacknowledge(s); log(s, "Reconhecimento desfeito"); } }
    alertMsg(`Reconhecimento de ${r.title} desfeito.`);
    route(); renderBar();
  }

  function log(s, message) { D.logs.push({ t: Date.now(), objectId: s.id, object: s.name, status: s.status, message, local: true }); }

  // ---------- simulação de coleta ----------
  function simulate() {
    const now = Date.now();
    for (const s of D.sensors) {
      if (s.status === "paused") continue;
      activity.checks++;
      if (typeof s.lastValue === "number") s.lastValue = Math.round(s.lastValue * (1 + (Math.random() - 0.5) * 0.1) * 100) / 100;
      s.history.push({ t: now, v: s.lastValue, status: s.status });
      if (s.history.length > 200) s.history.shift();
    }
    // às vezes um sensor muda de estado
    const s = D.sensors[Math.floor(Math.random() * D.sensors.length)];
    if (Math.random() < 0.3 && (s.status === "up" || s.status === "down")) {
      if (s.status === "up") { s.status = "down"; s.message = "Sem resposta"; D.stats.NewAlarms = String(M.toCount(D.stats.NewAlarms) + 1); }
      else { s.status = "up"; s.message = "OK"; }
      activity.changes++;
      log(s, `Estado: ${M.STATUS[s.status].label}`);
      D.stats.NewMessages = String(M.toCount(D.stats.NewMessages) + 1);
    }
    for (const s of M.expireAcks(D.sensors, now)) log(s, "Reconhecimento expirou");
  }

  // ---------- ciclo de atualização (§2) ----------
  // lê o Zabbix; mudanças de estado entre duas leituras viram registros e "novos alarmes"
  let zbxLoaded = false;
  async function loadZabbix() {
    const prev = new Map(D.sensors.map((s) => [s.id, s.status]));
    const m = await Z.fetchAll(zcfg());
    applyPrefs(m.sensors);
    const oldById = new Map(D.sensors.map((s) => [s.id, s]));
    for (const s of m.sensors) { const old = oldById.get(s.id); if (old && old.historyLoaded) { s.history = old.history; s.historyLoaded = true; } }
    if (zbxLoaded) {
      for (const s of m.sensors) {
        const before = prev.get(s.id);
        if (before === undefined || before === s.status) continue;
        activity.changes++;
        log(s, `Estado: ${M.STATUS[before].label} → ${M.STATUS[s.status].label}`);
        D.stats.NewMessages = String(M.toCount(D.stats.NewMessages) + 1);
        if (M.isProblem(s.status) && !M.isProblem(before)) D.stats.NewAlarms = String(M.toCount(D.stats.NewAlarms) + 1);
      }
      D.logs = D.logs.filter((l) => l.local).concat(m.logs);
    } else {
      D.logs = m.logs; D.tickets = load("monit.tickets", []); D.reports[0].objectIds = [];
      D.maps = await Z.maps(zcfg()).catch(() => []);
      D.stats.NewAlarms = ""; D.stats.MaxSensorCount = ""; D.stats.MaintExpiryDays = "";
    }
    D.objects = m.objects; D.sensors = m.sensors;
    activity.checks += m.sensors.filter((s) => s.observation === "fresh").length;
    zbxLoaded = true;
  }

  async function refreshNow() {
    let r, falha = null;
    if (isZbx()) {
      try { await loadZabbix(); r = conn.record("OK"); }
      catch (e) { falha = e; r = conn.record(null, true); if (r.action === "retry") { try { await loadZabbix(); r = conn.record("OK"); falha = null; } catch (e2) { falha = e2; r = conn.record(null, true); } } }
    } else {
      r = conn.record(navigator.onLine ? "OK" : "", false);
      if (r.action === "ok") simulate();
      else falha = new Error("offline");
    }
    if (r.action === "ok") { conn.lost = false; live.lastOk = Date.now(); live.lostSince = null; live.error = null; pushFlux(); renderBar(); rerender(); }
    else if (falha && r.action !== "retry") { // 2 falhas seguidas: a queda fica visível até voltar (§2.1 + §21)
      if (live.lostSince == null) live.lostSince = Date.now();
      live.error = M.humanError(falha.message, sourceName());
      rerender();
    }
    renderConn();
    if (isZbx() && (cfg.nbUrl || cfg.lnUrl) && timer.cycles % 20 === 0) loadInventory(); // inventário muda devagar
    if (API && API.ixc.temToken && timer.cycles % 2 === 0) loadIxc().then(rerender); // logins do IXC a cada 2 ciclos
    if (timer.shouldReloadPage(cfg.editing || !!app.querySelector("form#cfg"))) return location.reload();
    timer.done();
  }
  setInterval(() => {
    const ev = timer.tick();
    $("#contagem").textContent = timer.mode === "none" ? "—" : timer.remaining; // atualização desligada na visão
    renderConn();
    $("#relogio").textContent = new Date().toLocaleString("pt-BR");
    if (ev === "refresh") {
      if (M.shouldPlaySound(cfg.sound, D.stats.NewAlarms, location.hash.startsWith("#/mapas"))) beep();
      refreshNow();
    } else if (ev === "reload") location.reload();
  }, 1000);
  $("#agora").addEventListener("click", (e) => { e.preventDefault(); timer.running = false; refreshNow(); });

  function beep() {
    try {
      const ctx = new AudioContext(), o = ctx.createOscillator();
      o.connect(ctx.destination); o.frequency.value = 880; o.start(); o.stop(ctx.currentTime + 0.25);
    } catch (e) { /* sem áudio */ }
  }

  if (API && !isZbx()) { // pela API, sem Zabbix ligado: nada de equipamento nem aviso fictício
    D.objects = []; D.sensors = []; D.logs = []; D.maps = [];
    D.stats.NewAlarms = ""; D.stats.MaxSensorCount = ""; D.stats.MaintExpiryDays = "";
  }
  if (isZbx()) { // não mostra dado fictício como se fosse do Zabbix
    D.objects = []; D.sensors = []; D.logs = []; D.maps = []; D.tickets = [];
    timer.running = false;
    refreshNow();
  }
  window.MonitBento.bind(app, () => route());
  window.MonitSimples.bind(app, ctxSimples);
  // troca simples/completo na barra; a escolha fica neste navegador
  const pintaModo = () => document.querySelectorAll("[data-modo]").forEach((b) => b.setAttribute("aria-checked", String(b.dataset.modo === modo)));
  document.querySelectorAll("[data-modo]").forEach((b) => b.addEventListener("click", () => { modo = b.dataset.modo; store("monit.modo", modo); pintaModo(); location.hash = "#/"; route(); }));
  pintaModo();
  $("#tema-bt").addEventListener("click", () => {
    const t = document.documentElement.dataset.tema === "escuro" ? "claro" : "escuro";
    document.documentElement.dataset.tema = t;
    try { localStorage.setItem("monit.tema", t); } catch (e) { /* ok */ }
    $("#tema-bt").setAttribute("aria-label", t === "escuro" ? "Usar tema claro" : "Usar tema escuro");
  });
  $("#tema-bt").setAttribute("aria-label", document.documentElement.dataset.tema === "escuro" ? "Usar tema claro" : "Usar tema escuro");
  // seções do menu recolhem como no Zabbix; a escolha fica neste navegador
  document.querySelectorAll(".sec-bt").forEach((b) => {
    const k = "monit.sec." + b.parentNode.dataset.sec;
    try { if (localStorage.getItem(k) === "0") b.setAttribute("aria-expanded", "false"); } catch (e) { /* ok */ }
    b.addEventListener("click", () => {
      const on = b.getAttribute("aria-expanded") !== "true";
      b.setAttribute("aria-expanded", String(on));
      try { localStorage.setItem(k, on ? "1" : "0"); } catch (e) { /* ok */ }
    });
  });
  // modo quiosque: tela cheia só com o conteúdo, para o telão; Esc ou o botão discreto saem
  const quiosque = (on) => {
    document.body.classList.toggle("quiosque", on);
    if (on && document.documentElement.requestFullscreen && !document.fullscreenElement) document.documentElement.requestFullscreen().catch(() => {});
    if (!on && document.fullscreenElement) document.exitFullscreen().catch(() => {});
  };
  $("#quiosque-bt").addEventListener("click", () => quiosque(true));
  // gaveta de vidro com o resumo por estado: a aba abre e fecha; Esc e clique fora fecham
  const gaveta = (on) => { $("#gaveta").classList.toggle("on", on); $("#gaveta-aba").setAttribute("aria-expanded", String(on)); };
  $("#gaveta-aba").addEventListener("click", (e) => { e.stopPropagation(); gaveta(!$("#gaveta").classList.contains("on")); });
  $("#gaveta-fecha").addEventListener("click", () => { gaveta(false); $("#gaveta-aba").focus(); });
  document.addEventListener("click", (e) => { if ($("#gaveta").classList.contains("on") && !e.target.closest("#gaveta")) gaveta(false); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && $("#gaveta").classList.contains("on")) { gaveta(false); $("#gaveta-aba").focus(); } });
  // dica de vidro para quem tem data-tip ("título|linha|linha")
  const tipEl = document.createElement("div");
  tipEl.className = "tip-vidro"; tipEl.setAttribute("role", "tooltip"); document.body.appendChild(tipEl);
  const tipPos = (e) => {
    const r = tipEl.getBoundingClientRect();
    let x = e.clientX + 14, y = e.clientY - r.height - 12;
    if (x + r.width > innerWidth - 8) x = e.clientX - r.width - 14;
    if (y < 8) y = e.clientY + 18;
    tipEl.style.left = x + "px"; tipEl.style.top = y + "px";
  };
  document.addEventListener("pointerover", (e) => {
    const t = e.target.closest && e.target.closest("[data-tip]");
    if (!t) { tipEl.classList.remove("on"); return; }
    const [h, ...linhas] = t.dataset.tip.split("|");
    tipEl.innerHTML = `<b>${esc(h)}</b>${linhas.map((l) => `<span>${esc(l)}</span>`).join("")}`;
    tipPos(e); tipEl.classList.add("on");
  });
  document.addEventListener("pointermove", (e) => { if (tipEl.classList.contains("on")) tipPos(e); });
  setTimeout(() => document.body.classList.add("pronto"), 1600); // a entrada dos widgets só acontece na primeira pintura
  $("#quiosque-sair").addEventListener("click", () => quiosque(false));
  document.addEventListener("fullscreenchange", () => { if (!document.fullscreenElement) document.body.classList.remove("quiosque"); });
  $("#menu-bt").addEventListener("click", (e) => {
    e.stopPropagation();
    const on = document.body.classList.toggle("menu-on");
    $("#menu-bt").setAttribute("aria-expanded", String(on));
  });
  document.addEventListener("click", (e) => { if (document.body.classList.contains("menu-on") && !e.target.closest(".lateral")) { document.body.classList.remove("menu-on"); $("#menu-bt").setAttribute("aria-expanded", "false"); } });
  $("#pular").addEventListener("click", () => { if (location.hash && !/^#\/?(\?|$)/.test(location.hash)) location.hash = "#/"; setTimeout(() => { const s = $("#incidentes"); if (s) s.focus(); }, 0); });
  // atalhos: / busca · j/k incidente seguinte/anterior · a reconhecer · t tíquete · Esc cancela
  // paleta de comandos: telas, ações e qualquer equipamento ou sensor, só pelo teclado
  const pal = $("#paleta"), palIn = $("#paleta-in"), palList = $("#paleta-lista");
  let palItems = [], palSel = 0;
  const ACOES = [
    { label: "Trocar tema claro/escuro", run: () => $("#tema-bt").click() },
    { label: "Atualizar agora", run: () => $("#agora").click() },
    { label: "Ir para os incidentes", run: () => { location.hash = "#/"; setTimeout(() => { const i = $("#incidentes"); if (i) i.focus(); }, 50); } },
  ];
  function palRender() {
    const q = palIn.value.trim().toLowerCase();
    const telas = [...document.querySelectorAll("#nav a")].map((a) => ({ grupo: "Telas", label: [...a.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join("").trim(), href: a.getAttribute("href") }));
    const acoes = ACOES.map((x) => Object.assign({ grupo: "Ações" }, x));
    const objs = q ? M.search(D.objects, q, { limit: 6 }).flatMap((g) => g.items.map((o) => ({ grupo: g.label, label: o.name, sub: M.pathOf(D.objects, o.id).slice(0, -1).map((p) => p.name).join(" › "), href: `#/objeto/${o.id}` }))) : [];
    palItems = [...telas, ...acoes].filter((x) => !q || x.label.toLowerCase().includes(q)).concat(objs).slice(0, 14);
    palSel = Math.min(palSel, Math.max(0, palItems.length - 1));
    let g = null;
    palList.innerHTML = palItems.length ? palItems.map((x, i) => (x.grupo !== g ? `<li class="pal-g" role="presentation">${esc((g = x.grupo))}</li>` : "")
      + `<li role="option" id="pal-${i}" data-i="${i}" aria-selected="${i === palSel}">${esc(x.label)}${x.sub ? ` <span class="rot">${esc(x.sub)}</span>` : ""}</li>`).join("")
      : `<li class="pal-g" role="presentation">Nada encontrado</li>`;
    palIn.setAttribute("aria-activedescendant", palItems.length ? `pal-${palSel}` : "");
    const on = $(`#pal-${palSel}`); if (on) on.scrollIntoView({ block: "nearest" });
  }
  function palGo(i) {
    const x = palItems[i]; if (!x) return;
    pal.close();
    if (x.run) x.run(); else location.hash = x.href;
  }
  function palOpen() { palIn.value = ""; palSel = 0; palRender(); pal.showModal(); palIn.focus(); }
  palIn.addEventListener("input", () => { palSel = 0; palRender(); });
  palIn.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); palSel = (palSel + (e.key === "ArrowDown" ? 1 : -1) + palItems.length) % Math.max(1, palItems.length); palRender(); }
    if (e.key === "Enter") { e.preventDefault(); palGo(palSel); }
  });
  palList.addEventListener("click", (e) => { const li = e.target.closest("[data-i]"); if (li) palGo(Number(li.dataset.i)); });
  pal.addEventListener("click", (e) => { if (e.target === pal) pal.close(); }); // clique fora fecha
  $("#paleta-bt").addEventListener("click", palOpen);

  document.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); if (pal.open) pal.close(); else palOpen(); return; }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const tgt = e.target, typing = /INPUT|SELECT|TEXTAREA/.test(tgt.tagName) || tgt.isContentEditable;
    if (e.key === "Escape" && ackOpen) { ackOpen = null; route(); return; }
    if (typing) return;
    if (e.key === "/") { e.preventDefault(); busca.focus(); return; }
    const cards = [...app.querySelectorAll(".inc")];
    if (!cards.length) return;
    const cur = tgt.closest && tgt.closest(".inc");
    if (e.key === "j" || e.key === "k") {
      e.preventDefault();
      const k = cur ? cards.indexOf(cur) + (e.key === "j" ? 1 : -1) : 0;
      const nx = cards[Math.max(0, Math.min(cards.length - 1, k))];
      nx.focus(); nx.scrollIntoView({ block: "nearest" });
    }
    if (cur && e.key === "a") { const b = cur.querySelector("[data-ackopen]"); if (b) { e.preventDefault(); b.click(); } }
    if (cur && e.key === "t") { const b = cur.querySelector("[data-tinc]"); if (b) { e.preventDefault(); b.click(); } }
  });
  loadInventory().then(() => { if (topo.graph) route(); });
  loadIxc().then(() => route());
  if (API && !API.zabbix.temToken && !API.ixc.temToken && !location.hash.replace("#/", "")) location.hash = "#/inicio"; // primeira vez: assistente
  if (!isZbx()) { pushFlux(); live.lastOk = Date.now(); } // demonstração: os dados já estão carregados
  renderBar();
  route();
})();
