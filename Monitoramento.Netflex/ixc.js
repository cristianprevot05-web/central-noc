// Fonte IXC Provedor: quem é cliente, se o login está on-line e onde ele fica (caixa/CTO ou transmissor/OLT).
// Lido pela API do Monitoramento (api/servidor.mjs), que guarda o token e só faz leitura no IXC.
// Campos conforme o dicionário do IXC (../analise-ixc/ixc-dicionario.md): radusuarios, cliente_contrato, cliente,
// radpop_radio (transmissor/OLT), rad_caixa_ftth (CTO) e radpop_radio_cliente_fibra (sinal da ONU).
(function (root) {
  "use strict";

  // "2026-10-26 08:15:00" (hora local do IXC) → ms; vazio ou "0000-…" → null
  function quando(txt) {
    const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/.exec(String(txt || ""));
    if (!m || m[1] === "0000") return null;
    return new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0)).getTime();
  }

  // sinal da ONU em palavras simples (faixa usual de GPON: -8 a -27 dBm)
  function sinal(rx) {
    const v = parseFloat(String(rx ?? "").replace(",", "."));
    if (!Number.isFinite(v) || v === 0) return { valor: null, nivel: "sem", texto: "sem leitura" };
    if (v > -8) return { valor: v, nivel: "alto", texto: "forte demais (pode queimar a ONU)" };
    if (v >= -25) return { valor: v, nivel: "bom", texto: "bom" };
    if (v >= -27) return { valor: v, nivel: "fraco", texto: "fraco" };
    return { valor: v, nivel: "ruim", texto: "ruim" };
  }

  // situação do acesso: bloqueio por atraso não é falha de rede e não entra na conta de quedas
  const BLOQUEIO = { CA: "bloqueio automático", CM: "bloqueio manual", FA: "financeiro em atraso" };
  function situacao(login, contrato) {
    if (login.ativo && login.ativo !== "S") return "inativo";
    if (contrato) {
      if (BLOQUEIO[contrato.status_internet]) return "bloqueado";
      if (contrato.status_internet === "D" || contrato.status_internet === "AA" || contrato.status === "I" || contrato.status === "D" || contrato.status === "P") return "inativo";
    }
    return login.online === "S" ? "online" : login.online === "N" ? "offline" : "sem_status";
  }

  // queda em massa: 3 ou mais clientes fora no mesmo lugar e pelo menos metade dos que estão ali
  const MASSA_MIN = 3, MASSA_FRACAO = 0.5;

  function toModel(src) {
    const byId = (arr) => new Map((arr || []).map((x) => [String(x.id), x]));
    const contratos = byId(src.contratos), clientes = byId(src.clientes), transm = byId(src.transmissores), caixas = byId(src.caixas);
    const fibra = new Map((src.fibra || []).map((f) => [String(f.id_login), f]));
    const lista = [];
    for (const l of src.logins || []) {
      const ct = contratos.get(String(l.id_contrato)), cl = clientes.get(String(l.id_cliente));
      const sit = situacao(l, ct);
      if (sit === "inativo") continue;
      const tx = transm.get(String(l.id_transmissor)), cx = caixas.get(String(l.id_caixa_ftth));
      const local = cx ? { tipo: "cto", id: "cto:" + cx.id, nome: cx.descricao || `Caixa ${cx.id}` }
        : tx ? { tipo: "olt", id: "tx:" + tx.id, nome: tx.descricao || `Transmissor ${tx.id}` }
        : { tipo: "sem", id: "sem", nome: "Sem caixa nem transmissor no IXC" };
      const f = fibra.get(String(l.id));
      lista.push({
        idLogin: String(l.id), login: l.login, nome: cl ? (cl.fantasia || cl.razao) : `Cliente ${l.id_cliente}`,
        telefone: cl ? (cl.whatsapp || cl.telefone_celular || cl.fone || "") : "", situacao: sit,
        bloqueio: ct && BLOQUEIO[ct.status_internet] || "", desde: quando(sit === "online" ? l.ultima_conexao_inicial : l.ultima_conexao_final),
        motivo: l.motivo_desconexao || "", endereco: [l.endereco, l.bairro].filter(Boolean).join(", "),
        local, transmissor: tx ? { id: String(tx.id), nome: tx.descricao || "", ip: tx.ip || "" } : null,
        sinal: sinal(f ? f.sinal_rx : l.sinal_ultimo_atendimento),
      });
    }
    const lugares = new Map();
    for (const c of lista) {
      if (c.situacao === "bloqueado") continue;
      const g = lugares.get(c.local.id) || { ...c.local, total: 0, offline: 0, clientes: [], desde: null, transmissor: c.transmissor };
      g.total++;
      if (c.situacao === "offline") { g.offline++; g.clientes.push(c); if (c.desde && (!g.desde || c.desde < g.desde)) g.desde = c.desde; }
      lugares.set(c.local.id, g);
    }
    const afetados = [...lugares.values()].filter((g) => g.offline > 0)
      .map((g) => Object.assign(g, { massa: g.offline >= MASSA_MIN && g.offline / g.total >= MASSA_FRACAO }))
      .sort((a, b) => b.massa - a.massa || b.offline - a.offline || a.nome.localeCompare(b.nome));
    const conta = (s) => lista.filter((c) => c.situacao === s).length;
    return { clientes: lista, lugares: afetados, resumo: { total: lista.length, online: conta("online"), offline: conta("offline"), bloqueados: conta("bloqueado"), semStatus: conta("sem_status") } };
  }

  // leitura pela API do Monitoramento; ela pagina e devolve { total, registros }
  async function listar(base, tabela, filtro, fetchFn) {
    const qs = new URLSearchParams(filtro || {}).toString();
    const res = await (fetchFn || fetch)(`${String(base).replace(/\/+$/, "")}/${tabela}${qs ? "?" + qs : ""}`, { headers: { Accept: "application/json" } });
    let body = null; try { body = await res.json(); } catch (e) { /* sem corpo */ }
    if (!res.ok) throw new Error(`IXC: ${(body && body.erro) || "HTTP " + res.status}`);
    return body.registros || [];
  }

  async function fetchAll(base, fetchFn) {
    const [logins, contratos, clientes, transmissores, caixas, fibra] = await Promise.all([
      listar(base, "radusuarios", { campo: "ativo", valor: "S" }, fetchFn),
      listar(base, "cliente_contrato", { campo: "status", valor: "A" }, fetchFn),
      listar(base, "cliente", { campo: "ativo", valor: "S" }, fetchFn),
      listar(base, "radpop_radio", {}, fetchFn),
      listar(base, "rad_caixa_ftth", {}, fetchFn),
      listar(base, "radpop_radio_cliente_fibra", {}, fetchFn),
    ]);
    return toModel({ logins, contratos, clientes, transmissores, caixas, fibra });
  }

  // liga o transmissor do IXC ao equipamento do Zabbix: mesmo IP, senão mesmo nome (sem caixa)
  function ligarZabbix(lugar, objetos) {
    if (!lugar.transmissor) return null;
    const devs = objetos.filter((o) => o.type === "device");
    const ip = lugar.transmissor.ip, nome = lugar.transmissor.nome.trim().toLowerCase();
    return devs.find((o) => ip && o.host === ip) || devs.find((o) => nome && String(o.name).trim().toLowerCase() === nome) || null;
  }

  root.MonitIXC = { quando, sinal, situacao, toModel, listar, fetchAll, ligarZabbix, MASSA_MIN, MASSA_FRACAO };
})(typeof window !== "undefined" ? window : globalThis);
