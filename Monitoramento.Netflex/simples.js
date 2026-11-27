// Painel simples (para quem não é técnico) e assistente de primeiros passos.
// A pergunta da tela: "tem cliente sem internet? onde? o que eu faço?" — em português do dia a dia, como o PRTG
// faz com verde/amarelo/vermelho. Junta o IXC (quem é cliente e se está on-line) com o Zabbix (se o equipamento responde).
(function (root) {
  "use strict";
  let busca = "";
  const aberto = new Set(); // lugares com a lista de clientes aberta

  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]);
  const hm = (t) => new Date(t).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  const SIT = { online: ["On-line", "ok"], offline: ["Sem internet", "ruim"], bloqueado: ["Bloqueado por atraso", "neutro"], sem_status: ["Sem informação", "neutro"] };
  const EQ = { up: ["Funcionando", "ok"], mix: ["Com alerta", "atencao"], down: ["Fora do ar", "ruim"], unk: ["Sem informação", "neutro"] };

  // causa provável e o que fazer, em palavras simples
  function explicar(g, eq, eqEstado) {
    if (eq && eqEstado === "down") return { causa: `O equipamento ${eq.name} não responde.`, fazer: `Provável falta de energia ou de link até ${eq.name}. Avise o técnico de plantão.` };
    if (g.massa) return { causa: `Todos ou quase todos os clientes desta ${g.tipo === "cto" ? "caixa" : "região"} caíram juntos.`, fazer: g.tipo === "cto" ? "Provável fibra rompida ou falta de energia na caixa. Envie um técnico ao local." : "Provável problema na porta da OLT ou no cabo principal. Avise o técnico de plantão." };
    return { causa: "Clientes isolados, sem ligação entre si.", fazer: "Costuma ser na casa do cliente: roteador desligado ou cabo solto. Ligue para o cliente antes de mandar técnico." };
  }

  function lugarHtml(c, g, now) {
    const eq = c.IX.ligarZabbix(g, c.D.objects);
    const eqEstado = eq ? c.disp.of[eq.id] : null;
    const ex = explicar(g, eq, eqEstado);
    const k = g.id, on = aberto.has(k);
    const grave = g.massa || eqEstado === "down";
    return `<article class="lugar ${grave ? "grave" : "leve"}">
      <header><span class="farol" aria-hidden="true"></span><div><h3>${esc(g.nome)}</h3>
        <p><b>${g.offline} de ${g.total}</b> cliente${g.total === 1 ? "" : "s"} sem internet${g.desde ? ` · desde ${hm(g.desde)} (${c.M.haTempo(g.desde, now)})` : ""}${eq ? ` · ligado a ${esc(eq.name)}: <span class="tag-eq ${EQ[eqEstado || "unk"][1]}">${EQ[eqEstado || "unk"][0]}</span>` : ""}</p></div></header>
      <p class="causa-s"><b>${esc(ex.causa)}</b> ${esc(ex.fazer)}</p>
      <div class="acoes-s">
        <button type="button" data-s-lista="${esc(k)}" aria-expanded="${on}">${on ? "Esconder clientes" : `Ver os ${g.offline} clientes`}</button>
        <button type="button" data-s-chamado="${esc(k)}">Abrir chamado</button>
        <button type="button" class="link" data-s-aviso="${esc(k)}">Copiar aviso para os clientes</button>
      </div>
      ${on ? `<ul class="clientes-s">${g.clientes.map((x) => clienteHtml(c, x, now)).join("")}</ul>` : ""}
    </article>`;
  }

  function clienteHtml(c, x, now) {
    const [rot, cls] = SIT[x.situacao];
    return `<li><span class="pilula ${cls}">${rot}</span><div><b>${esc(x.nome)}</b> <span class="rot">${esc(x.login)}</span>
      <small>${esc(x.endereco || x.local.nome)}${x.telefone ? ` · ${esc(x.telefone)}` : ""}</small></div>
      <div class="dir-s"><small>Sinal: <b class="sinal-${x.sinal.nivel}">${esc(x.sinal.texto)}</b>${x.sinal.valor != null ? ` (${String(x.sinal.valor).replace(".", ",")} dBm)` : ""}</small>
      <small>${x.situacao === "offline" && x.desde ? `caiu às ${hm(x.desde)} · ${c.M.haTempo(x.desde, now)}` : x.situacao === "bloqueado" ? esc(x.bloqueio) : ""}</small></div></li>`;
  }

  function render(c) {
    const now = Date.now(), m = c.ixc, M = c.M;
    const inc = c.incidents();
    const disp = c.disp = M.hostAvailability(c.D.objects, c.D.sensors);
    const fora = m ? m.resumo.offline : new Set(inc.flatMap((i) => i.clientNames || [])).size;
    const lugares = m ? m.lugares : [];
    const eqFora = Object.entries(disp.of).filter(([, v]) => v === "down").length;
    const primeiro = lugares.reduce((a, g) => (g.desde && (!a || g.desde < a) ? g.desde : a), null);
    const tudoBem = fora === 0 && eqFora === 0;
    const frase = tudoBem ? "Tudo funcionando" : fora ? `${fora} cliente${fora === 1 ? "" : "s"} sem internet` : `${eqFora} equipamento${eqFora === 1 ? "" : "s"} fora do ar`;
    const sub = tudoBem ? (m ? `${m.resumo.online} clientes on-line agora` : "Nenhum alarme ativo")
      : [lugares.length ? `em ${lugares.length} lugar${lugares.length === 1 ? "" : "es"}` : "", primeiro ? `a primeira queda foi às ${hm(primeiro)} (${M.haTempo(primeiro, now)})` : "", eqFora && fora ? `${eqFora} equipamento${eqFora === 1 ? "" : "s"} fora do ar` : ""].filter(Boolean).join(" · ");
    // equipamentos com alerta que nenhum lugar do IXC já explica
    const explicados = new Set(lugares.map((g) => { const e = c.IX.ligarZabbix(g, c.D.objects); return e && e.id; }));
    const alertas = c.D.objects.filter((o) => o.type === "device" && (disp.of[o.id] === "down" || disp.of[o.id] === "mix") && !explicados.has(o.id));
    const grupos = c.D.objects.filter((o) => o.type === "group");
    const devsDe = (g) => c.D.objects.filter((o) => o.type === "device" && o.parentId === g.id);
    return `<section class="farol-geral ${tudoBem ? "ok" : "ruim"}" role="status">
        <span class="farol-g" aria-hidden="true"></span>
        <div><h1>${frase}</h1><p>${esc(sub)}</p>${m && m.resumo.bloqueados ? `<p class="obs">${m.resumo.bloqueados} cliente${m.resumo.bloqueados === 1 ? " está bloqueado" : "s estão bloqueados"} por atraso no pagamento. Isso não é problema de rede.</p>` : ""}</div>
        <div class="leitura-s">${c.live.key === "lost" ? "Sem conexão com as fontes" : `Atualizado às ${hm(c.live.lastOk || now)}`}<small>${c.fontes}</small></div>
      </section>
      ${c.ixcErro ? `<div class="aviso erro">Não deu para ler o IXC: ${esc(c.ixcErro)}. Confira em <a href="#/inicio">Primeiros passos</a>.</div>` : ""}
      ${!m && !c.ixcErro ? `<div class="aviso info">Conecte o IXC em <a href="#/inicio">Primeiros passos</a> para ver quais clientes estão sem internet e onde.</div>` : ""}
      ${lugares.length ? `<h2 class="sec-s">Onde está o problema</h2><div class="lugares">${lugares.map((g) => lugarHtml(c, g, now)).join("")}</div>` : ""}
      ${alertas.length ? `<h2 class="sec-s">Equipamentos com alerta</h2><ul class="alertas-s">${alertas.map((o) => `<li><span class="pilula ${EQ[disp.of[o.id]][1]}">${EQ[disp.of[o.id]][0]}</span><a href="#/objeto/${o.id}">${esc(o.name)}</a>
          <small>${esc(c.D.sensors.filter((s) => s.parentId === o.id && M.isProblem(s.status)).map((s) => `${s.name}: ${s.message || M.STATUS[s.status].label}`).slice(0, 2).join(" · "))}</small></li>`).join("")}</ul>` : ""}
      <h2 class="sec-s">Seus equipamentos</h2>
      <div class="pops">${grupos.filter((g) => devsDe(g).length).map((g) => `<section class="pop"><h3>${esc(g.name)}</h3><div class="eqs">${devsDe(g).map((o) => { const [rot, cls] = EQ[disp.of[o.id] || "unk"];
          return `<a class="eq ${cls}" href="#/objeto/${o.id}"><span class="farol" aria-hidden="true"></span><b>${esc(o.name)}</b><small>${rot}</small></a>`; }).join("")}</div></section>`).join("")}</div>
      ${m ? `<h2 class="sec-s">Procurar cliente</h2>
        <div class="busca-cli"><input id="busca-cliente" type="search" placeholder="Nome, login ou endereço do cliente" value="${esc(busca)}" autocomplete="off" aria-label="Procurar cliente">
        <ul class="clientes-s" id="res-cliente">${resultados(c, now)}</ul></div>` : ""}`;
  }

  function resultados(c, now) {
    const q = busca.trim().toLowerCase();
    if (!q) return `<li class="dica-s">Digite pelo menos 2 letras para ver se o cliente está com internet e como está o sinal.</li>`;
    if (q.length < 2) return "";
    const achados = c.ixc.clientes.filter((x) => `${x.nome} ${x.login} ${x.endereco}`.toLowerCase().includes(q)).slice(0, 30);
    return achados.length ? achados.map((x) => clienteHtml(c, x, now)).join("") : `<li class="dica-s">Nenhum cliente encontrado com “${esc(busca)}”.</li>`;
  }

  // ---------- primeiros passos ----------
  function inicio(c) {
    const A = c.API;
    const passo = (n, titulo, feito, corpo) => `<section class="passo ${feito ? "concluido" : ""}"><header><span class="num">${feito ? '<svg class="i" aria-label="feito"><use href="#i-ok"/></svg>' : n}</span><h2>${titulo}</h2></header>${corpo}</section>`;
    if (!A) return `<h1>Primeiros passos</h1>
      <div class="passo"><p>Para ligar o painel ao <b>Zabbix</b> e ao <b>IXC</b>, ele precisa abrir pela <b>API do Monitoramento</b>, que guarda as senhas com segurança e só lê os dados.</p>
      <ol class="como"><li>Instale o Node.js (nodejs.org), se ainda não tiver.</li><li>Na pasta do painel, dê dois cliques em <code>Iniciar Monitoramento.cmd</code>.</li><li>O navegador abre em <code>http://localhost:8080</code>: volte a esta tela por lá.</li></ol>
      <p class="rot">Enquanto isso, o painel mostra uma demonstração com dados fictícios.</p></div>`;
    if (!A.podeConfigurar) return `<h1>Primeiros passos</h1><div class="passo"><p>As conexões só podem ser configuradas no computador onde a API do Monitoramento está rodando. Peça ao responsável pelo sistema.</p>
      <p>Zabbix: <b>${A.zabbix.temToken ? "conectado" : "não configurado"}</b> · IXC: <b>${A.ixc.temToken ? "conectado" : "não configurado"}</b></p></div>`;
    return `<h1>Primeiros passos</h1><p class="mut" style="margin-top:-8px">Dois passos e o painel passa a mostrar a sua rede e os seus clientes. Os dados são só lidos: nada é alterado no Zabbix nem no IXC.</p>
      ${passo(1, "Ligar ao Zabbix", A.zabbix.temToken, `<form data-inicio="zabbix" class="form-s">
        <label>Endereço do Zabbix <input name="url" type="url" required placeholder="http://zabbix.suaempresa.com.br/zabbix" value="${esc(A.zabbix.url)}"></label>
        <label>Token de acesso <input name="token" type="password" autocomplete="off" placeholder="${A.zabbix.temToken ? "(já guardado; preencha só para trocar)" : "cole aqui o token"}"></label>
        <details><summary>Onde acho o token?</summary><ol class="como"><li>Entre no Zabbix e abra <b>Usuários › Tokens de API</b> (ou <b>Configurações do usuário › Tokens de API</b>).</li><li>Clique em <b>Criar token</b>, dê um nome (ex.: “Monitoramento Netflex”) e salve.</li><li>Copie o token mostrado e cole aqui. Use um usuário que só pode ver (e reconhecer alarmes).</li></ol></details>
        <div class="acoes-s"><button class="prim">Salvar e testar</button><span class="resultado" data-res="zabbix" role="status"></span></div></form>`)}
      ${passo(2, "Ligar ao IXC", A.ixc.temToken, `<form data-inicio="ixc" class="form-s">
        <label>Endereço do IXC <input name="url" type="url" required placeholder="https://suaempresa.ixcsoft.com.br" value="${esc(A.ixc.url)}"></label>
        <label>Token do IXC <input name="token" type="password" autocomplete="off" placeholder="${A.ixc.temToken ? "(já guardado; preencha só para trocar)" : "no formato número:token, ex.: 12:abc123…"}"></label>
        <label class="chk-s"><input type="checkbox" name="cert"> O endereço do IXC usa certificado próprio (o navegador avisa que não é seguro)</label>
        <details><summary>Onde acho o token?</summary><ol class="como"><li>No IXC, crie um usuário só para o monitoramento, com permissão <b>apenas de consulta</b> em Logins, Contratos, Clientes, Transmissores, Caixas FTTH e Cliente fibra.</li><li>Em <b>Configurações › Usuários</b>, abra esse usuário e gere o <b>token</b>.</li><li>Cole aqui no formato <code>número-do-usuário:token</code>.</li></ol></details>
        <div class="acoes-s"><button class="prim">Salvar e testar</button><span class="resultado" data-res="ixc" role="status"></span></div></form>`)}
      ${passo(3, "Pronto", A.zabbix.temToken && A.ixc.temToken, `<p>Quando os dois passos ficarem verdes, <a href="#/" data-s-recarregar>abra o painel</a>. Ele atualiza sozinho a cada 30 segundos.</p>`)}`;
  }

  function bind(app, ctx) {
    app.addEventListener("click", (e) => {
      const b = e.target.closest("button, a"); if (!b) return;
      const c = ctx();
      if (b.dataset.sLista) { aberto.has(b.dataset.sLista) ? aberto.delete(b.dataset.sLista) : aberto.add(b.dataset.sLista); c.rerender(); }
      const g = c.ixc && c.ixc.lugares.find((x) => x.id === (b.dataset.sChamado || b.dataset.sAviso));
      if (g && b.dataset.sChamado) c.abrirChamado(`${g.nome}: ${g.offline} clientes sem internet`, `Clientes: ${g.clientes.map((x) => `${x.nome} (${x.login})`).join(", ")}`);
      if (g && b.dataset.sAviso && navigator.clipboard) {
        navigator.clipboard.writeText(`Olá! Identificamos uma falha que deixou a internet fora do ar na região de ${g.nome.split("·").pop().trim()}. Nossa equipe já está trabalhando para resolver e avisaremos assim que normalizar. Pedimos desculpas pelo transtorno.`)
          .then(() => { b.textContent = "Aviso copiado"; setTimeout(() => { b.textContent = "Copiar aviso para os clientes"; }, 2000); }, () => {});
      }
      if (b.hasAttribute("data-s-recarregar")) { e.preventDefault(); location.hash = "#/"; location.reload(); }
    });
    app.addEventListener("input", (e) => {
      if (e.target.id !== "busca-cliente") return;
      busca = e.target.value;
      const ul = app.querySelector("#res-cliente"); if (ul) ul.innerHTML = resultados(ctx(), Date.now());
    });
    app.addEventListener("submit", async (e) => {
      const f = e.target.closest("form[data-inicio]"); if (!f) return;
      e.preventDefault(); e.stopImmediatePropagation();
      const fonte = f.dataset.inicio, fd = new FormData(f), res = f.querySelector(".resultado"), bt = f.querySelector("button.prim");
      bt.disabled = true; bt.textContent = "Testando…"; res.className = "resultado"; res.textContent = "";
      try {
        const corpo = { [fonte]: { url: String(fd.get("url") || ""), token: String(fd.get("token") || ""), ...(fonte === "ixc" ? { ignorarCertificado: fd.get("cert") === "on" } : {}) } };
        let r = await fetch("api/config", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corpo) });
        if (!r.ok) throw new Error((await r.json()).erro || "não foi possível salvar");
        r = await (await fetch("api/testar", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ fonte }) })).json();
        res.className = "resultado " + (r.ok ? "ok" : "ruim"); res.textContent = r.texto || r.erro;
        if (r.ok) { const A = ctx().API; A[fonte].temToken = true; A[fonte].url = corpo[fonte].url; f.closest(".passo").classList.add("concluido"); }
      } catch (err) { res.className = "resultado ruim"; res.textContent = "Não conectou: " + err.message; }
      bt.disabled = false; bt.textContent = "Salvar e testar";
    }, true);
  }

  root.MonitSimples = { render, inicio, bind, explicar };
})(typeof window !== "undefined" ? window : globalThis);
