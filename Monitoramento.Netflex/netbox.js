// Fonte NetBox (§18): inventário e cabos, para topologia, causa raiz, clientes (tenants) e cobertura.
// Formato lido do código do NetBox 4.7 (Apache 2.0): cabo com a_terminations/b_terminations
// {object_type, object_id, object:{name, device:{id,name}}}; token v1 "Token x" ou v2 "Bearer nbt_<chave>.<x>".
(function (root) {
  "use strict";
  const ROOT_ROLES = /core|borda|edge|bgp|border/i;

  const authHeader = (token) => (String(token).startsWith("nbt_") ? `Bearer ${token}` : `Token ${token}`);

  // GET paginado: segue "next" até o fim (limite de páginas para não travar)
  async function list(cfg, path, params) {
    const base = String(cfg.url || "").replace(/\/+$/, "");
    const qs = new URLSearchParams(Object.assign({ limit: 1000 }, params || {})).toString();
    let url = `${base}/api/${path.replace(/^\/+|\/+$/g, "")}/?${qs}`;
    const out = [];
    for (let page = 0; url && page < 50; page++) {
      const res = await (cfg.fetch || fetch)(url, { headers: { Accept: "application/json", Authorization: authHeader(cfg.token) } });
      if (!res.ok) {
        let detail = ""; try { detail = (await res.json()).detail || ""; } catch (e) { /* sem corpo */ }
        throw new Error(`NetBox HTTP ${res.status}${detail ? `: ${detail}` : ""}`);
      }
      const body = await res.json();
      out.push(...(body.results || []));
      url = body.next || null;
    }
    return out;
  }

  // nós = equipamentos; ligações = cabos conectados entre interfaces de equipamentos diferentes
  function toGraph(devices, cables) {
    const nodes = devices.map((d) => ({
      id: "nb" + d.id, nbId: d.id, name: d.name || d.display || `#${d.id}`,
      site: d.site ? d.site.name || d.site.display : "", role: d.role ? d.role.slug || "" : "", roleName: d.role ? d.role.name || "" : "",
      tenant: d.tenant ? d.tenant.name || d.tenant.display : "", ip: d.primary_ip4 || d.primary_ip ? String((d.primary_ip4 || d.primary_ip).address || "").split("/")[0] : "",
    }));
    const known = new Set(nodes.map((n) => n.id));
    const devOf = (terms) => [...new Set((terms || []).filter((t) => t.object_type === "dcim.interface" && t.object && t.object.device).map((t) => "nb" + t.object.device.id))];
    const seen = new Set(), links = [];
    for (const c of cables) {
      const st = c.status && typeof c.status === "object" ? c.status.value : c.status;
      if (st && st !== "connected") continue;
      for (const a of devOf(c.a_terminations)) for (const b of devOf(c.b_terminations)) {
        if (a === b || !known.has(a) || !known.has(b)) continue;
        const k = a < b ? `${a}|${b}` : `${b}|${a}`;
        if (seen.has(k)) continue;
        seen.add(k); links.push({ a, b, cable: c.id });
      }
    }
    return { nodes, links };
  }

  // liga nó do NetBox ao dispositivo monitorado: nome igual (sem caixa) ou IP principal igual
  function match(nodes, objects) {
    const devs = objects.filter((o) => o.type === "device");
    const byName = new Map(devs.map((o) => [String(o.name).trim().toLowerCase(), o]));
    const byIp = new Map(devs.filter((o) => o.host).map((o) => [o.host, o]));
    const used = new Set();
    for (const n of nodes) {
      const o = byName.get(n.name.trim().toLowerCase()) || (n.ip && byIp.get(n.ip));
      if (o && !used.has(o.id)) { n.objectId = o.id; used.add(o.id); }
    }
    return { unmonitored: nodes.filter((n) => n.objectId == null), unlinked: devs.filter((o) => !used.has(o.id)) };
  }

  // árvore por busca em largura a partir das raízes (papel core/borda); componente sem raiz começa no nó de mais ligações
  function tree(nodes, links, isRoot) {
    isRoot = isRoot || ((n) => ROOT_ROLES.test(n.role) || ROOT_ROLES.test(n.roleName));
    const adj = new Map(nodes.map((n) => [n.id, []]));
    for (const l of links) { adj.get(l.a).push(l.b); adj.get(l.b).push(l.a); }
    const parent = {}, depth = {};
    const bfs = (starts) => {
      const q = [];
      for (const s of starts) if (depth[s] == null) { depth[s] = 0; q.push(s); }
      while (q.length) {
        const cur = q.shift();
        for (const nx of adj.get(cur).slice().sort()) if (depth[nx] == null) { depth[nx] = depth[cur] + 1; parent[nx] = cur; q.push(nx); }
      }
    };
    bfs(nodes.filter(isRoot).map((n) => n.id).sort());
    for (;;) {
      const rest = nodes.filter((n) => depth[n.id] == null);
      if (!rest.length) break;
      rest.sort((a, b) => adj.get(b.id).length - adj.get(a.id).length || a.id.localeCompare(b.id));
      bfs([rest[0].id]);
    }
    return { parent, depth };
  }

  async function fetchAll(cfg) {
    const [devices, cables] = await Promise.all([list(cfg, "dcim/devices"), list(cfg, "dcim/cables")]);
    return toGraph(devices, cables);
  }

  root.MonitNetBox = { authHeader, list, toGraph, match, tree, fetchAll };
})(typeof window !== "undefined" ? window : globalThis);
