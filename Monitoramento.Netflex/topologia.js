// Mapa vivo da rede (§18): topologia do NetBox colorida pelo estado do monitoramento.
// Visual inspirado no plugin netbox-topology-views (Apache 2.0): nó redondo com ícone do papel e nome embaixo.
(function (root) {
  "use strict";
  const PAD = 24;

  // desenho do equipamento de verdade, de frente (viewBox 64x40): o LED (classe "led") acende na cor do estado
  const portas = (x0, y, n, w = 4.6, gap = 1.6) => Array.from({ length: n }, (_, k) => `<rect class="pt" x="${x0 + k * (w + gap)}" y="${y}" width="${w}" height="3.6" rx=".6"/>`).join("");
  const ICON = {
    switch: `<rect class="cx" x="2" y="13" width="60" height="15" rx="2"/>${portas(8, 16, 8)}${portas(8, 21.4, 8)}
      <circle class="led" cx="5.2" cy="17.6" r="1.4"/><circle class="led" cx="5.2" cy="23" r="1.4"/><rect class="cx2" x="57" y="16" width="3" height="9" rx=".8"/>`,
    router: `<path class="ant" d="M14 19 10 4M32 19V3M50 19l4-15"/><rect class="cx" x="5" y="18" width="54" height="15" rx="3"/>${portas(12, 23.6, 5, 4.4, 1.8)}
      <circle class="led" cx="47" cy="25.4" r="1.4"/><circle class="led" cx="51.5" cy="25.4" r="1.4"/><circle class="led" cx="56" cy="25.4" r="1.4"/>`,
    olt: `<rect class="cx" x="13" y="2" width="38" height="36" rx="2.5"/>${[0, 1, 2, 3, 4].map((k) => `<rect class="cx2" x="${16 + k * 6.6}" y="6" width="5" height="28" rx="1"/><circle class="led" cx="${18.5 + k * 6.6}" cy="9" r="1.2"/>`).join("")}`,
    server: `<rect class="cx" x="3" y="10" width="58" height="20" rx="2"/><rect class="cx2" x="3" y="19.6" width="58" height=".8"/>${[0, 1, 2, 3, 4, 5].map((k) => `<rect class="pt" x="${8 + k * 4.2}" y="13" width="2.4" height="14" rx=".6"/>`).join("")}
      <circle class="led" cx="46" cy="15" r="1.4"/><circle class="led" cx="51" cy="15" r="1.4"/><circle class="led" cx="56" cy="15" r="1.4"/>`,
    radio: `<path class="ant" d="M32 21v17M26 38h12"/><path class="cx" d="M20 4c-6 4-6 16 0 20l4-3c-3.4-3-3.4-11 0-14z"/><path class="ant" d="M23 14h13"/><circle class="led" cx="38" cy="14" r="2"/>`,
    cpe: `<path class="ant" d="M44 20V6"/><rect class="cx" x="14" y="19" width="36" height="13" rx="4"/><circle class="led" cx="21" cy="25.5" r="1.4"/><circle class="led" cx="26.5" cy="25.5" r="1.4"/><circle class="led" cx="32" cy="25.5" r="1.4"/><circle class="led" cx="37.5" cy="25.5" r="1.4"/>`,
    box: `<rect class="cx" x="14" y="8" width="36" height="24" rx="3"/><circle class="led" cx="20" cy="14" r="1.6"/>`,
  };
  const iconOf = (n) => {
    const r = `${n.role || ""} ${n.roleName || ""}`.toLowerCase();
    return /core|bgp|border|borda|edge|router/.test(r) ? "router" : /bng|pppoe|server|servidor/.test(r) ? "server" : /switch/.test(r) ? "switch"
      : /olt/.test(r) ? "olt" : /radio|rádio|ptp|wireless|ap\b/.test(r) ? "radio" : /cpe|onu|ont|cliente/.test(r) ? "cpe" : "box";
  };

  // posições (centro de cada nó): coluna = profundidade na árvore; dentro da coluna segue a ordem dos pais.
  // A coluna estica para caber na largura útil; no celular fica no mínimo e rola para o lado.
  function layout(nodes, tree, util, compact) {
    const cols = new Map();
    for (const n of nodes) { const d = tree.depth[n.id] || 0; (cols.get(d) || cols.set(d, []).get(d)).push(n); }
    const k = Math.max(1, cols.size), colW = Math.max(compact ? 112 : 136, Math.floor((util - PAD * 2) / k)), rowH = compact ? 118 : 136;
    const order = new Map(), pos = new Map();
    for (const d of [...cols.keys()].sort((a, b) => a - b)) {
      const col = cols.get(d).sort((a, b) => (order.get(tree.parent[a.id]) ?? -1) - (order.get(tree.parent[b.id]) ?? -1) || a.name.localeCompare(b.name));
      col.forEach((n, i) => { order.set(n.id, i); pos.set(n.id, { x: PAD + colW * (d + 0.5), y: PAD + 30 + rowH * i }); });
    }
    const maxRows = Math.max(1, ...[...cols.values()].map((c) => c.length));
    return { pos, width: PAD * 2 + k * colW, height: PAD * 2 + rowH * maxRows - (compact ? 10 : 0) };
  }

  function state(c, t) {
    const { M } = c;
    const rootIds = new Set(t.roots.map((r) => r.id));
    const impacted = new Set(t.roots.flatMap((r) => r.below));
    const of = (n) => {
      if (rootIds.has(n.id)) return "root";
      if (t.down.has(n.id)) return "off"; // equipamento sem resposta, não um sensor caído
      if (impacted.has(n.id)) return "impact";
      if (n.objectId == null) return "none";
      const ss = t.sensorsOf.get(n.objectId) || [];
      return ss.length ? M.worstStatus(ss.map((s) => s.status)) : "unknown";
    };
    const color = (st) => (st === "root" || st === "off" ? M.STATUS.down.color : st === "impact" ? M.STATUS.partialdown.color : st === "none" ? "var(--borda-f)" : M.STATUS[st].color);
    const label = (st) => ({ root: "Causa raiz", off: "Sem resposta", impact: "Afetado", none: "Sem monitoramento" })[st] || M.STATUS[st].label;
    return { rootIds, impacted, of, color, label };
  }

  // o mapa em si (página de topologia e, compacto, na visão geral)
  function map(c, t, util, compact) {
    const { esc } = c;
    const { graph, tree } = c.topo;
    const { pos, width, height } = layout(graph.nodes, tree, util, compact);
    const S = state(c, t);
    const tree2 = new Set(Object.entries(tree.parent).map(([a, b]) => (a < b ? `${a}|${b}` : `${b}|${a}`)));
    const edges = graph.links.map((l) => {
      const pa = pos.get(l.a), pb = pos.get(l.b);
      const [p, q] = pa.x <= pb.x ? [pa, pb] : [pb, pa];
      const hot = S.impacted.has(l.a) && (S.impacted.has(l.b) || S.rootIds.has(l.b)) || S.impacted.has(l.b) && S.rootIds.has(l.a);
      const inTree = tree2.has(l.a < l.b ? `${l.a}|${l.b}` : `${l.b}|${l.a}`);
      const m = (p.x + q.x) / 2;
      const d = p.x === q.x ? `M${p.x} ${p.y} C${p.x + 40} ${p.y} ${q.x + 40} ${q.y} ${q.x} ${q.y}` : `M${p.x} ${p.y} C${m} ${p.y} ${m} ${q.y} ${q.x} ${q.y}`;
      // afetado: contínuo e grosso; tracejado = cabo redundante; pontilhado = só o LLDP viu
      return `<path d="${d}" fill="none" stroke="${hot ? "var(--st-down)" : "var(--link)"}" stroke-opacity="${hot ? 1 : 0.55}" stroke-width="${hot ? 3 : 1.6}" stroke-linecap="round" ${hot ? "" : l.discovered ? 'stroke-dasharray="1 5"' : !inTree ? 'stroke-dasharray="5 5"' : ""}/>`;
    }).join("");
    const nodes = graph.nodes.map((n) => {
      const { x, y } = pos.get(n.id), st = S.of(n);
      const tag = n.objectId != null ? "a" : "div";
      const href = n.objectId != null ? ` href="#/objeto/${esc(n.objectId)}"` : "";
      const sub = [n.tenant ? `cliente ${n.tenant}` : n.roleName || n.role, n.site].filter(Boolean).join(" · ");
      return `<${tag} class="tn tn-${st}"${href} style="left:${x}px;top:${y}px;--c:${S.color(st)}" data-tip="${esc(n.name)}|${esc(S.label(st))}${sub ? `|${esc(sub)}` : ""}">
        <span class="tn-ic"><svg viewBox="0 0 64 40" aria-hidden="true">${ICON[iconOf(n)]}</svg>${st === "root" ? '<em class="tn-alvo" aria-hidden="true"></em>' : ""}</span>
        <b>${esc(n.name)}</b><small>${esc(S.label(st))}</small></${tag}>`;
    }).join("");
    const legend = ["root", "off", "impact", "down", "warning", "up", "none"].map((s) => `<span><i style="--c:${S.color(s)}" class="lg-${s}"></i>${S.label(s)}</span>`).join("");
    return { html: `<div class="topo${compact ? " topo-c" : ""}" style="width:${width}px;height:${height}px"><svg width="${width}" height="${height}" aria-hidden="true">${edges}</svg>${nodes}</div>`, legend };
  }

  // largura útil: tela menos o menu lateral e as margens (e a fração da grade, no compacto)
  const util = (frac) => ((root.innerWidth || 1440) - (root.innerWidth > 960 ? 248 : 0) - 48) * (root.innerWidth > 1280 ? frac : 1) - 28;

  function render(c) {
    const { esc } = c;
    const t = c.topology();
    if (!t) return `<h1>Topologia</h1><div class="vazio">${c.error ? `Erro ao ler o NetBox: ${esc(c.error)}` : "Sem inventário. Configure o NetBox em <a href=\"#/configuracao\">Configuração</a> para ver a topologia, os clientes e a cobertura."}</div>`;
    const { graph } = c.topo;
    const total = graph.nodes.length, mon = total - t.unmonitored.length, nDisc = graph.links.filter((l) => l.discovered).length;
    const cobertura = total ? Math.round((mon / total) * 1000) / 10 : 0;
    const m = map(c, t, util(1), false);
    let vista = "2d"; try { vista = sessionStorage.getItem("monit.vista") === "3d" ? "3d" : "2d"; } catch (e) { /* ok */ }
    const stat = (titulo, valor, sub, cls) => `<section class="painel stat c3"><header class="painel-h"><h2>${titulo}</h2></header><div class="painel-c"><div class="v${cls || ""}">${valor}</div><p>${sub}</p></div></section>`;
    return `<div class="pg-h"><div><h1>Topologia</h1><p class="mut">NetBox + monitoramento${nDisc ? " + LibreNMS" : ""} · ${total} equipamentos · ${graph.links.length - nDisc} cabos${nDisc ? ` · ${nDisc} ligaç${nDisc === 1 ? "ão" : "ões"} vista${nDisc === 1 ? "" : "s"} só pelo LLDP` : ""}</p></div></div>
      <div class="dash topo-res">
        ${stat("Causas raiz agora", t.roots.length, t.roots.length ? t.roots.map((r) => `${esc(t.nodeById.get(r.id).name)}: ${r.below.length} abaixo, ${r.tenants.length} cliente${r.tenants.length === 1 ? "" : "s"}`).join(" · ") : "nenhum equipamento fora", t.roots.length ? " impacto" : "")}
        ${stat("Cobertura do monitoramento", `${String(cobertura).replace(".", ",")}%`, `${mon} de ${total} equipamentos do NetBox têm monitoramento`)}
        ${stat("Sem monitoramento", t.unmonitored.length, `${t.unmonitored.slice(0, 4).map((n) => esc(n.name)).join(", ")}${t.unmonitored.length > 4 ? ` e mais ${t.unmonitored.length - 4}` : ""}`)}
        ${stat("Monitorados fora do NetBox", t.unlinked.length, t.unlinked.length ? t.unlinked.slice(0, 4).map((o) => esc(o.name)).join(", ") : "todos cadastrados")}
      </div>
      <section class="painel" aria-labelledby="h-mapa"><header class="painel-h"><h2 id="h-mapa">Mapa da rede</h2>
        <div class="painel-ctl">${vista === "3d" ? "" : `<input id="filtro-rapido" type="search" placeholder="Filtrar por nome, papel, POP ou cliente" aria-label="Filtrar o mapa" autocomplete="off">`}
          <div class="pills" role="radiogroup" aria-label="Vista do mapa"><button type="button" role="radio" data-vista="2d" aria-checked="${vista === "2d"}">2D</button><button type="button" role="radio" data-vista="3d" aria-checked="${vista === "3d"}">3D</button></div></div></header>
        <div class="topo-leg">${m.legend}<span class="rot">traço vermelho = caminho afetado${vista === "3d" ? " (com pulso)" : ""} · tracejado = cabo redundante${nDisc ? " · pontilhado = vizinho LLDP fora do NetBox" : ""}${vista === "3d" ? " · arraste para girar, role para aproximar, clique no equipamento para abrir" : ""}</span></div>
        ${vista === "3d" ? `<div id="topo3d" class="topo3d" role="img" aria-label="Topologia em 3D: ${t.roots.length} causa${t.roots.length === 1 ? "" : "s"} raiz, ${total} equipamentos. O mapa 2D tem a mesma informação em texto.">Carregando a vista 3D…</div>`
          : `<div class="topo-wrap" tabindex="0" aria-label="Mapa da topologia; role para os lados se não couber">${m.html}</div>`}</section>`;
  }

  // versão compacta para a visão geral: só o mapa, com o mesmo estado e as mesmas cores
  function mini(c) {
    const t = c.topology();
    if (!t) return "";
    return `<div class="topo-wrap topo-mini" tabindex="0" aria-label="Mapa do impacto">${map(c, t, util(8 / 12), true).html}</div>`;
  }

  // estado de um nó para colmeia e rastreio (mesma regra do mapa)
  function nodeState(c, t, n) {
    if (t.roots.some((r) => r.id === n.id)) return { key: "root", label: "Causa raiz", color: c.M.STATUS.down.color };
    if (t.down.has(n.id)) return { key: "off", label: "Sem resposta", color: c.M.STATUS.down.color };
    if (t.roots.some((r) => r.below.includes(n.id))) return { key: "impact", label: "Afetado", color: c.M.STATUS.partialdown.color };
    if (n.objectId == null) return { key: "none", label: "Sem monitoramento", color: "var(--borda-f)" };
    const ss = t.sensorsOf.get(n.objectId) || [];
    const st = ss.length ? c.M.worstStatus(ss.map((s) => s.status)) : "unknown";
    return { key: st, label: c.M.STATUS[st].label, color: c.M.STATUS[st].color };
  }

  // ideia do widget "honeycomb" do Zabbix 7, refeita: um hexágono por equipamento, pior estado primeiro
  function honeycomb(c) {
    const { M, esc } = c;
    const t = c.topology();
    const ord = (k) => ["root", "off", "impact", ...M.SEVERITY, "none"].indexOf(k);
    let cells;
    if (t) cells = c.topo.graph.nodes.map((n) => ({ n, s: nodeState(c, t, n), href: n.objectId != null ? `#/objeto/${n.objectId}` : null, name: n.name, sub: n.tenant || n.roleName || n.role }));
    else cells = c.D.objects.filter((o) => o.type === "device").map((o) => {
      const ss = c.D.sensors.filter((s) => s.parentId === o.id), st = ss.length ? M.worstStatus(ss.map((s) => s.status)) : "unknown";
      return { s: { key: st, label: M.STATUS[st].label, color: M.STATUS[st].color }, href: `#/objeto/${o.id}`, name: o.name, sub: o.host || "" };
    });
    if (!cells.length) return "";
    cells.sort((a, b) => ord(a.s.key) - ord(b.s.key) || a.name.localeCompare(b.name));
    return `<section class="painel colmeia-t"><header class="painel-h"><h2>Colmeia de equipamentos <span class="mut">${cells.length}</span></h2><span class="mut">pior estado primeiro${t ? " · inclui o inventário do NetBox" : ""}</span></header>
      <div class="colmeia">${cells.map((x) => `<${x.href ? "a" : "div"} class="hex hex-${x.s.key}"${x.href ? ` href="${x.href}"` : ""} style="--c:${x.s.color}" title="${esc(x.name)} · ${esc(x.s.label)}${x.sub ? ` · ${esc(x.sub)}` : ""}">
        <b>${esc(x.name)}</b><span>${esc(x.s.label)}</span></${x.href ? "a" : "div"}>`).join("")}</div></section>`;
  }

  // ideia do "cable trace" do NetBox, refeita: caminho do equipamento até o core, com o estado de cada salto
  function trace(c, objectId) {
    const { esc } = c;
    const t = c.topology();
    if (!t) return "";
    const start = t.nodeOfObject.get(objectId);
    if (start == null) return `<p class="rot">Este equipamento não está no NetBox: sem caminho de rede conhecido.</p>`;
    const path = [];
    for (let id = start, guard = 0; id != null && guard < 64; id = c.topo.tree.parent[id], guard++) path.push(t.nodeById.get(id));
    const states = path.map((n) => nodeState(c, t, n));
    const quebra = path.reduce((k, n, i) => (states[i].key === "root" || states[i].key === "off" ? i : k), -1);
    return `<section class="painel trace-t"><header class="painel-h"><h2>Caminho até o core <span class="mut">${path.length - 1} salto${path.length === 2 ? "" : "s"}</span></h2>
      <span class="mut">pelos cabos do NetBox${quebra >= 0 ? ` · <b style="color:var(--st-down)">quebra em ${esc(path[quebra].name)}</b>` : " · caminho íntegro"}</span></header>
      <ol class="trace">${path.map((n, i) => `<li class="${i === quebra ? "quebra" : ""}" style="--c:${states[i].color}">
        ${n.objectId != null ? `<a href="#/objeto/${n.objectId}">${esc(n.name)}</a>` : `<b>${esc(n.name)}</b>`}
        <span class="rot">${esc([n.roleName || n.role, n.site].filter(Boolean).join(" · "))}</span><i>${esc(states[i].label)}${i === quebra ? " · aqui quebrou" : ""}</i></li>`).join("")}</ol></section>`;
  }

  root.MonitTopologia = { render, layout, mini, honeycomb, trace, state, iconOf };
})(typeof window !== "undefined" ? window : globalThis);
