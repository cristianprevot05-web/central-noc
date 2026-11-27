// Fonte LibreNMS (§18): vizinhos LLDP/CDP descobertos, para completar a topologia do NetBox.
// Só leitura pela API v0 (header X-Auth-Token): /api/v0/devices e /api/v0/resources/links.
// Projeto GPLv3: aqui só se fala com a API, nenhum código dele é copiado.
(function (root) {
  "use strict";

  async function get(cfg, path, key) {
    const base = String(cfg.url || "").replace(/\/+$/, "");
    const res = await (cfg.fetch || fetch)(`${base}/api/v0/${path}`, { headers: { Accept: "application/json", "X-Auth-Token": cfg.token } });
    let body = null; try { body = await res.json(); } catch (e) { /* sem corpo */ }
    if (!res.ok || (body && body.status === "error")) throw new Error(`LibreNMS HTTP ${res.status}${body && body.message ? `: ${body.message}` : ""}`);
    return (body && body[key]) || [];
  }

  // nós = equipamentos; ligações = vizinhos ativos cujo outro lado também é um equipamento conhecido
  function toGraph(devices, links) {
    const nodes = devices.map((d) => ({
      id: "lnms" + d.device_id, name: d.sysName || d.display || d.hostname || `#${d.device_id}`,
      site: d.location || "", role: d.type || "", roleName: d.hardware || d.os || "", tenant: "",
      ip: d.ip || (/^\d+\.\d+\.\d+\.\d+$/.test(d.hostname || "") ? d.hostname : ""),
    }));
    const known = new Set(nodes.map((n) => n.id));
    const seen = new Set(), out = [];
    for (const l of links) {
      if (String(l.active) === "0" || !l.remote_device_id) continue; // vizinho não cadastrado no LibreNMS
      const a = "lnms" + l.local_device_id, b = "lnms" + l.remote_device_id;
      if (a === b || !known.has(a) || !known.has(b)) continue;
      const k = a < b ? `${a}|${b}` : `${b}|${a}`;
      if (seen.has(k)) continue;
      seen.add(k); out.push({ a, b, protocol: l.protocol || "lldp" });
    }
    return { nodes, links: out };
  }

  // junta ao grafo do NetBox: o mesmo equipamento (nome sem caixa ou IP) vira um nó só;
  // ligação que o NetBox não documenta entra marcada como só descoberta
  function merge(nb, ln) {
    if (!nb) return { nodes: ln.nodes, links: ln.links.map((l) => Object.assign({ discovered: true }, l)) };
    const byName = new Map(nb.nodes.map((n) => [n.name.trim().toLowerCase(), n.id]));
    const byIp = new Map(nb.nodes.filter((n) => n.ip).map((n) => [n.ip, n.id]));
    const idOf = new Map(), nodes = nb.nodes.slice();
    for (const n of ln.nodes) {
      const id = byName.get(n.name.trim().toLowerCase()) || (n.ip && byIp.get(n.ip));
      if (id) idOf.set(n.id, id); else { idOf.set(n.id, n.id); nodes.push(n); }
    }
    const has = new Set(nb.links.map((l) => (l.a < l.b ? `${l.a}|${l.b}` : `${l.b}|${l.a}`)));
    const links = nb.links.slice();
    for (const l of ln.links) {
      const a = idOf.get(l.a), b = idOf.get(l.b), k = a < b ? `${a}|${b}` : `${b}|${a}`;
      if (a !== b && !has.has(k)) { has.add(k); links.push({ a, b, protocol: l.protocol, discovered: true }); }
    }
    return { nodes, links };
  }

  async function fetchAll(cfg) {
    const [devices, links] = await Promise.all([get(cfg, "devices", "devices"), get(cfg, "resources/links", "links")]);
    return toGraph(devices, links);
  }

  root.MonitLibreNMS = { get, toGraph, merge, fetchAll };
})(typeof window !== "undefined" ? window : globalThis);
