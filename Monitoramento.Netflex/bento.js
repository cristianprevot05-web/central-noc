// Visão geral no padrão da categoria (Grafana · Zabbix · NetBox): cabeçalho com controles, indicadores,
// lista de problemas agrupada por causa e painéis de apoio. Recebe o contexto do app.js; guarda só estado de interface.
(function (root) {
  "use strict";
  const ui = { sensorId: null };
  const H = 3600000;

  function svgSmooth(pts) {
    return pts.map(([x, y], i) => {
      return `${i ? "L" : "M"} ${x.toFixed(1)} ${y.toFixed(1)}`;
    }).join(" ");
  }
  // número em matriz de pontos (ideia do componente Finance Bento): dígitos 5x7 desenhados com círculos
  const F = { 0: ["01110", "10001", "10011", "10101", "11001", "10001", "01110"], 1: ["00100", "01100", "00100", "00100", "00100", "00100", "01110"], 2: ["01110", "10001", "00001", "00010", "00100", "01000", "11111"],
    3: ["11111", "00010", "00100", "00010", "00001", "10001", "01110"], 4: ["00010", "00110", "01010", "10010", "11111", "00010", "00010"], 5: ["11111", "10000", "11110", "00001", "00001", "10001", "01110"],
    6: ["00110", "01000", "10000", "11110", "10001", "10001", "01110"], 7: ["11111", "00001", "00010", "00100", "01000", "01000", "01000"], 8: ["01110", "10001", "10001", "01110", "10001", "10001", "01110"],
    9: ["01110", "10001", "10001", "01111", "00001", "00010", "01100"] };
  function matriz(texto, p) {
    let x = 0, pts = "";
    for (const ch of String(texto)) {
      const g = F[ch]; if (!g) continue;
      for (let r = 0; r < 7; r++) for (let k = 0; k < 5; k++) pts += `<circle class="${g[r][k] === "1" ? "on" : "off"}" cx="${(x + k) * p + p / 2}" cy="${r * p + p / 2}" r="${(p * 0.38).toFixed(2)}"/>`;
      x += 6;
    }
    const w = Math.max(1, x - 1) * p;
    return `<svg width="${w}" height="${7 * p}" viewBox="0 0 ${w} ${7 * p}" aria-hidden="true">${pts}</svg>`;
  }
  const pct = (v) => (v == null ? "—" : `${String(v).replace(".", ",")}%`);
  const num = (v, d) => (v == null ? "—" : v.toLocaleString("pt-BR", { maximumFractionDigits: d == null ? 2 : d }));
  const hhmm = (t) => (t == null ? "—" : new Date(t).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }));
  const pills = (name, opts, val, label) =>
    `<div class="pills" role="radiogroup" aria-label="${label}">${opts.map(([v, l]) =>
      `<button type="button" role="radio" aria-checked="${String(v) === String(val)}" data-pill="${name}" data-v="${v}">${l}</button>`).join("")}</div>`;
  const painel = (cls, titulo, extra, corpo, id) =>
    `<section class="painel ${cls}"${id ? ` aria-labelledby="${id}"` : ""}><header class="painel-h"><h2${id ? ` id="${id}"` : ""}>${titulo}</h2>${extra || ""}</header>${corpo}</section>`;

  // ---------- cabeçalho do painel: título e controles da visão (§20) ----------
  function cabecalho(c) {
    const st = c.scene, esc = c.esc;
    return `<div class="pg-h"><div><p class="trilha-z"><a href="#/">Todos os painéis</a> / Visão geral</p><h1>Visão geral</h1><p class="mut">${c.popName ? esc(c.popName) : "Toda a rede"} · últimas ${st.periodo} h</p></div>
      <div class="cena" role="toolbar" aria-label="Controles da visão">
        <label>POP <select data-scene="pop"><option value="all">Toda a rede</option>${c.groups.map((g) => `<option value="${esc(g.id)}" ${String(g.id) === st.pop ? "selected" : ""}>${esc(g.name)}</option>`).join("")}</select></label>
        ${pills("periodo", c.M.SCENE.periodo.map((v) => [v, `${v} h`]), st.periodo, "Período")}
        <label class="chk"><input type="checkbox" data-scene="comparar" ${st.comparar ? "checked" : ""}> Comparar</label>
        <label>Atualizar ${pills("atualizar", c.M.SCENE.atualizar.map((v) => [v, v === 0 ? "não" : v < 60 ? `${v}s` : `${v / 60}m`]), st.atualizar == null ? c.timer.interval : st.atualizar, "Atualizar a cada")}</label>
        <button type="button" data-scene="link">Copiar link</button>
      </div></div>`;
  }

  // ---------- indicadores ----------
  const LIVE = { live: "ok", loading: "ok", stale: "warn", lost: "bad", paused: "mut" };
  function indicadores(c, inc) {
    const { M, esc } = c;
    const clients = new Set(inc.flatMap((i) => i.clientNames || [])).size;
    const comProblema = M.alarms(c.D.sensors).length;
    const top = inc.find((i) => !i.acked);
    const P = c.scene.periodo;
    const avail = M.availability(M.hourlyProblems(c.D.sensors, P, c.now));
    const prevHours = c.scene.comparar ? M.hourlyProblems(c.D.sensors, P, c.now - P * H) : [];
    const prev = prevHours.filter((h) => h.ratio != null).length >= P / 4 ? M.availability(prevHours) : null;
    const delta = avail != null && prev != null ? Math.round((avail - prev) * 10) / 10 : null;
    const lv = c.live;
    const lvRot = { live: "Ao vivo", loading: "Carregando", stale: "Desatualizado", lost: "Sem conexão", paused: "Pausado" }[lv.key];
    const row = (k, v, sub, cls, href) => `<li><span class="k">${k}${sub ? `<small>${sub}</small>` : ""}</span>${href ? `<a class="v${cls ? " " + cls : ""}" href="${href}">${v}</a>` : `<span class="v${cls ? " " + cls : ""}">${v}</span>`}</li>`;
    return painel("c4", "Resumo da rede", "", `<a class="hero-n" href="#incidentes" style="color:inherit;text-decoration:none"><span class="matriz" style="color:${clients ? "var(--st-down)" : "var(--st-up)"}">${matriz(clients, 7)}</span>
      <span><b>${clients === 1 ? "cliente sem serviço" : "clientes sem serviço"}</b><small>${top ? `pior: ${esc(top.title)}, ${M.haTempo(top.since, c.now)}` : "nenhum incidente aberto"}</small></span></a><ul class="lista">
      ${row("Incidentes por causa", inc.length, `${inc.filter((i) => i.acked).length} em atendimento`, "", "#incidentes")}
      ${row("Sensores com problema", comProblema, "", "", "#/alarmes")}
      ${row(`Disponibilidade ${P} h`, pct(avail), c.scene.comparar ? (prev == null ? `sem dado suficiente nas ${P} h anteriores` : `${delta >= 0 ? "▲" : "▼"} ${num(Math.abs(delta), 1)} pp contra ${pct(prev)}`) : "média das horas com leitura")}
      ${row("Leitura", `<span class="vivo vivo-${LIVE[lv.key]}" role="status"><i aria-hidden="true"></i>${lvRot}</span>`,
        lv.key === "lost" ? `sem resposta desde ${hhmm(lv.since)} · dados de ${hhmm(lv.lastOk)}` : `última às ${hhmm(lv.lastOk)} · ${c.timer.mode === "none" ? "atualização desligada" : `a cada ${c.timer.interval} s`}`)}
      ${row("Fonte", `${c.isZbx() ? "Zabbix" : "Demonstração"}${c.topology && c.topology() ? " + NetBox" : ""}`)}
    </ul>`, "h-agora");
  }

  // ---------- lista de problemas por causa (o centro da tela) ----------
  function incidentes(c, inc) {
    const clientes = new Set(inc.flatMap((i) => i.clientNames || [])).size;
    const corpo = inc.length
      ? `<div class="tabela"><table class="probs"><thead><tr><th style="text-align:right">Hora</th><th>Severidade</th><th>Status</th><th>Equipamento</th><th>Problema</th><th>Impacto</th><th>Duração</th><th><span class="sr">Ações</span></th><th>Tags</th></tr></thead>
        <tbody>${inc.map((i, k) => c.incCard(i, k === 0)).join("")}</tbody></table></div>`
      : `<div class="vazio">Nenhum incidente aberto. A rede está operando normalmente.</div>`;
    return `<section class="painel c12" id="incidentes" tabindex="-1" aria-labelledby="h-inc"><header class="painel-h">
      <h2 id="h-inc">Problemas atuais</h2><span class="mut">${inc.length} por causa${clientes ? ` · ${clientes} clientes afetados` : ""} · <a href="#/alarmes">ver alarmes um a um</a></span></header>${corpo}</section>`;
  }

  const ICON = {
    down: '<path d="M12 5v14m0 0-6-6m6 6 6-6"/>', partialdown: '<path d="M12 5v14m0 0-6-6m6 6 6-6"/>',
    up: '<path d="m5 12 5 5 9-10"/>', warning: '<path d="M12 4 2.5 20h19L12 4Zm0 6v4m0 3v.5"/>',
    downack: '<circle cx="12" cy="12" r="8.5"/><path d="m8.5 12 2.5 2.5 4.5-5"/>', paused: '<path d="M9 6v12M15 6v12"/>',
  };
  function mudou(c) {
    const { M, esc } = c;
    const list = M.filterLogs(c.D.logs).slice(0, 8);
    return painel("c5", "O que mudou", `<a href="#/registros">todos</a>`, list.length ? `<ol class="linha compacta">${list.map((l) =>
      `<li style="--c:${M.STATUS[l.status] ? M.STATUS[l.status].color : "var(--texto-3)"}"><div><a href="#/objeto/${esc(l.objectId)}">${esc(l.object)}</a><p>${esc(l.message)}</p></div><time>${M.haTempo(l.t, c.now)}</time></li>`).join("")}</ol>`
      : `<div class="vazio">Nada mudou ainda nesta sessão.</div>`, "h-mudou");
  }

  // problemas por estado (widget "Problems by severity" do Zabbix): um bloco cheio por estado, inclusive os zerados
  function severidade(c) {
    const { M } = c;
    const n = {}; for (const x of c.D.sensors) n[x.status] = (n[x.status] || 0) + 1;
    const ks = ["down", "partialdown", "unusual", "warning", "downack", "unknown"];
    return painel("c7", "Problemas por estado", `<a href="#/alarmes">problemas</a>`, `<div class="blocos">${ks.map((k) =>
      `<a href="#/sensores?status=${k}" class="${n[k] ? "" : "zero"}" style="--c:${M.STATUS[k].color}" data-tip="${M.STATUS[k].label}|${n[k] || 0} sensor${(n[k] || 0) === 1 ? "" : "es"} neste estado · clique para ver"><b>${n[k] || 0}</b><span>${M.STATUS[k].label}</span></a>`).join("")}</div>`, "h-sev");
  }
  // disponibilidade dos equipamentos (widget "Host availability")
  function hosts(c) {
    const { M } = c;
    const conta = M.hostAvailability(c.D.objects, c.D.sensors);
    const b = (k, cor, rot) => `<div class="${conta[k] ? "" : "zero"}" style="--c:${cor}"><b>${conta[k]}</b><span>${rot}</span></div>`;
    return painel("c5", "Disponibilidade dos equipamentos", `<a href="#/dispositivos">equipamentos</a>`, `<div class="blocos">${b("up", "var(--st-up)", "Disponível")}${b("down", "var(--st-down)", "Indisponível")}${b("mix", "var(--st-unusual)", "Com problema")}${b("unk", "var(--st-unknown)", "Desconhecido")}<div class="total"><b>${conta.total}</b><span>Total</span></div></div>`, "h-hosts");
  }

  // mapa do impacto: a topologia compacta, com a causa raiz e o caminho afetado em vermelho
  function mapa(c) {
    const m = root.MonitTopologia && root.MonitTopologia.mini(c);
    return m ? painel("c8", "Mapa da rede", `<a href="#/topologia">abrir topologia</a>`, m, "h-mapa") : "";
  }

  // disponibilidade por equipamento (ideia da barra de status do openStatus): 24 h, vermelho na proporção do problema
  function uptime(c, cls) {
    const { M, esc } = c;
    const linhas = c.D.objects.filter((o) => o.type === "device").map((o) => {
      const hrs = M.hourlyProblems(c.D.sensors.filter((x) => x.parentId === o.id), 24, c.now);
      return { o, hrs, av: M.availability(hrs) };
    }).filter((l) => l.hrs.some((h) => h.ratio != null)).sort((a, b) => a.av - b.av || a.o.name.localeCompare(b.o.name));
    if (!linhas.length) return "";
    return painel(cls || "", "Disponibilidade por equipamento", `<span class="mut">últimas 24 h · pior primeiro</span>`, `<ul class="lista">${linhas.map((l) => `<li class="tempo-l"><a href="#/objeto/${l.o.id}">${esc(l.o.name)}</a>
      <span class="tempo" role="img" aria-label="${esc(l.o.name)}: ${pct(l.av)} nas últimas 24 h">${l.hrs.map((h) =>
        `<i class="${h.ratio == null ? "sem" : ""}" style="--r:${h.ratio || 0}" data-tip="${esc(l.o.name)} · ${hhmm(h.t)}|${h.ratio == null ? "sem leitura" : `${h.bad} de ${h.total} leituras com problema`}"></i>`).join("")}</span>
      <b class="${l.av < 99 ? "ruim" : ""}">${pct(l.av)}</b></li>`).join("")}</ul>`, "h-tempo");
  }

  function piorPon(c) {
    const { Z, esc } = c;
    const rx = c.D.sensors.filter((s) => s.metric === "optical_rx" && s.dims && s.dims.olt && s.dims.pon);
    if (!rx.length) return painel("c5", "Pior PON", "", `<div class="vazio">Nenhum item com <code>netflex.metric=optical_rx</code> e OLT/PON nas tags.</div>`, "h-pon");
    const pior = Z.ponSummary(c.D.sensors)[0]; // queda em massa primeiro, depois a maior proporção com problema
    const list = rx.filter((s) => `${s.dims.olt} / ${s.dims.pon}` === pior.key);
    const lim = { high: -8, crit: -27 }, lo = -32, hi = -3, pos = (v) => ((v - lo) / (hi - lo)) * 100;
    const read = list.filter((s) => typeof s.lastValue === "number" && s.observation !== "stale");
    const out = read.filter((s) => s.lastValue > lim.high || s.lastValue < lim.crit).length;
    const COL = { ok: "var(--texto)", warning: "var(--st-warn)", critical: "var(--st-down)", high: "var(--st-unusual)" };
    return painel("c5", `Pior PON · ${esc(pior.key)}`, `<a href="#/optica">óptica</a>`, `<div class="painel-c">
      <p class="cel-n"><b>${pior.problem}</b> de ${pior.total} ONUs com problema${pior.unknown ? ` <span class="mut">· ${pior.unknown} sem leitura recente</span>` : ""}</p>
      <div class="range" role="img" aria-label="Faixa aceitável de ${lim.crit} a ${lim.high} dBm; ${read.length} ONUs com leitura, ${out} fora da faixa">
        <div class="rail"></div><div class="band" style="left:${pos(lim.crit)}%;width:${pos(lim.high) - pos(lim.crit)}%"></div>
        ${read.map((s) => `<span class="tick" style="left:${Math.max(1, Math.min(99, pos(s.lastValue)))}%;background:${COL[Z.opticalLevel(s.lastValue)] || "var(--texto)"}"></span>`).join("")}
      </div>
      <div class="range-l"><span style="left:${pos(lim.crit)}%">${lim.crit} dBm</span><span style="left:${pos(lim.high)}%">${lim.high} dBm</span></div>
      <p class="rot" style="margin:8px 0 0">${read.length} com leitura · ${out ? `${out} fora da faixa aceitável` : "todas dentro da faixa aceitável"}</p></div>`, "h-pon");
  }

  function serie(c) {
    const { M, esc } = c;
    const numeric = c.D.sensors.filter((s) => s.unit !== "dBm" && (typeof s.lastValue === "number" || (s.history || []).some((h) => typeof h.v === "number")));
    // por padrão, um sensor com problema: o gráfico ajuda a entender o incidente
    const ordered = numeric.slice().sort((a, b) => M.isProblem(b.status) - M.isProblem(a.status) || b.favorite - a.favorite || b.priority - a.priority || a.name.localeCompare(b.name));
    const s = ordered.find((x) => String(x.id) === String(ui.sensorId)) || ordered[0];
    const P = c.scene.periodo;
    if (!s) return painel("c7", "Série do sensor", "", `<div class="vazio">Nenhum sensor numérico</div>`, "h-ser");
    ui.sensorId = s.id;
    if (s.source === "zabbix" && !s.historyLoaded) c.loadHistory([s]);
    const { pts, mean } = M.seriesWindow(s.history, P, c.now);
    const sel = `<select id="bsensor" aria-label="Sensor do gráfico">${ordered.slice(0, 40).map((x) => `<option value="${esc(x.id)}" ${x === s ? "selected" : ""}>${M.isProblem(x.status) ? "[problema] " : ""}${esc(x.name)} · ${esc(c.where(x))}</option>`).join("")}</select>`;
    if (pts.length < 2) return painel("c7", "Série do sensor", sel, `<div class="vazio">${s.source === "zabbix" && !s.historyLoaded ? "Carregando histórico do Zabbix…" : "Poucas leituras nesse período"}</div>`, "h-ser");
    const W = 640, Hh = 150, vals = pts.map((p) => p.v);
    const lo = Math.min(...vals, mean), hi = Math.max(...vals, mean);
    const y = (v) => Hh - 10 - ((v - lo) / (hi - lo || 1)) * (Hh - 24);
    const t0 = c.now - P * H;
    const xy = pts.map((p) => [((p.t - t0) / (P * H)) * W, y(p.v)]);
    const last = pts[pts.length - 1];
    const data = JSON.stringify(xy.map(([x, yy], k) => [+(x / W * 100).toFixed(2), +(yy / Hh * 100).toFixed(2), pts[k].v, pts[k].t]));
    const unit = esc(s.unit || "");
    return painel("c7", "Série do sensor", sel, `<div class="painel-c">
      <p class="cel-n"><b data-ch="v">${num(last.v)} ${unit}</b> <span class="mut" data-ch="t">agora</span> <span class="mut">· média ${num(mean)} ${unit}</span></p>
      <div class="ch" data-chart='${data}' role="img" aria-label="${esc(s.name)}: ${num(last.v)} ${unit} agora; média ${num(mean)} ${unit}; mínimo ${num(Math.min(...vals))} e máximo ${num(Math.max(...vals))} nas últimas ${P} h">
        <svg viewBox="0 0 ${W} ${Hh}" preserveAspectRatio="none" aria-hidden="true">
          ${[0.25, 0.5, 0.75].map((f) => `<line x1="0" x2="${W}" y1="${Hh * f}" y2="${Hh * f}" stroke="var(--borda)" stroke-width="1" vector-effect="non-scaling-stroke"/>`).join("")}
          <line x1="0" x2="${W}" y1="${y(mean)}" y2="${y(mean)}" stroke="var(--texto-3)" stroke-width="1" stroke-dasharray="3 4" vector-effect="non-scaling-stroke"/>
          <path d="${svgSmooth(xy)} L ${xy[xy.length - 1][0].toFixed(1)} ${Hh} L ${xy[0][0].toFixed(1)} ${Hh} Z" fill="var(--link)" fill-opacity="0.12" stroke="none"/>
          <path d="${svgSmooth(xy)}" fill="none" stroke="var(--link)" stroke-width="2" stroke-linecap="round" vector-effect="non-scaling-stroke"/>
        </svg>
        <span class="ch-y" style="top:${(y(hi) / Hh) * 100}%">${num(hi)}</span><span class="ch-y" style="top:${(y(lo) / Hh) * 100}%">${num(lo)}</span>
        <span class="ch-x" data-ch="x"></span><span class="ch-dot" data-ch="dot" style="left:${(xy[xy.length - 1][0] / W) * 100}%;top:${(xy[xy.length - 1][1] / Hh) * 100}%"></span>
      </div>
      <div class="ch-l"><span>${P} h atrás</span><span>mín ${num(Math.min(...vals))} · máx ${num(Math.max(...vals))} ${unit}</span><span>agora</span></div></div>`, "h-ser");
  }

  function render(c) {
    const inc = c.incidents();
    return `${cabecalho(c)}<div class="dash">
      ${severidade(c)}${hosts(c)}
      ${mapa(c)}${indicadores(c, inc)}
      ${incidentes(c, inc)}
      ${serie(c)}${piorPon(c)}
      ${uptime(c, "c7")}${mudou(c)}
    </div>`;
  }

  // ---------- interação (delegada; liga uma vez) ----------
  function bind(app, rerender) {
    app.addEventListener("click", (e) => {
      const link = e.target.closest('[data-scene="link"]');
      if (link) {
        if (navigator.clipboard) navigator.clipboard.writeText(location.href).then(() => {
          link.textContent = "Link copiado"; setTimeout(() => { link.textContent = "Copiar link"; }, 2000);
        }, () => {});
        return;
      }
      const p = e.target.closest("[data-pill]");
      if (!p || !["periodo", "atualizar"].includes(p.dataset.pill)) return;
      setScene({ [p.dataset.pill]: Number(p.dataset.v) });
    });
    app.addEventListener("change", (e) => {
      if (e.target.id === "bsensor") { ui.sensorId = e.target.value; rerender(); }
      if (e.target.dataset.scene === "pop") setScene({ pop: e.target.value });
      if (e.target.dataset.scene === "comparar") setScene({ comparar: e.target.checked });
    });
    // o estado da visão mora na URL: voltar/avançar do navegador e link compartilhado funcionam
    function setScene(change) {
      const qs = location.hash.split("?")[1];
      const q = root.Monit.sceneQuery(Object.assign(root.Monit.sceneState(qs), change));
      location.hash = "#/" + (q ? "?" + q : "");
    }
    app.addEventListener("pointermove", (e) => {
      const ch = e.target.closest("[data-chart]");
      if (!ch) return;
      const pts = JSON.parse(ch.dataset.chart), r = ch.getBoundingClientRect();
      const x = ((e.clientX - r.left) / r.width) * 100;
      let k = 0; for (let i = 1; i < pts.length; i++) if (Math.abs(pts[i][0] - x) < Math.abs(pts[k][0] - x)) k = i;
      const [px, py, v, t] = pts[k], cel = ch.closest(".painel");
      Object.assign(cel.querySelector('[data-ch="x"]').style, { left: px + "%", opacity: 1 });
      Object.assign(cel.querySelector('[data-ch="dot"]').style, { left: px + "%", top: py + "%" });
      const vEl = cel.querySelector('[data-ch="v"]');
      vEl.textContent = `${num(v)} ${vEl.textContent.split(" ").slice(1).join(" ")}`;
      cel.querySelector('[data-ch="t"]').textContent = new Date(t).toLocaleString("pt-BR", { day: "2-digit", hour: "2-digit", minute: "2-digit" });
    });
    app.addEventListener("pointerout", (e) => {
      const ch = e.target.closest("[data-chart]");
      if (ch && !ch.contains(e.relatedTarget)) ch.querySelector('[data-ch="x"]').style.opacity = 0;
    });
    app.addEventListener("pointerover", (e) => {
      const st = e.target.closest("[data-seg] [data-st]");
      app.querySelectorAll("[data-seg] [data-st]").forEach((x) => x.classList.toggle("dim", !!st && x.dataset.st !== st.dataset.st));
    });
  }

  root.MonitBento = { render, bind, ui, uptime };
})(typeof window !== "undefined" ? window : globalThis);
