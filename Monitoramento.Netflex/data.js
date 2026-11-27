// Dados de exemplo fictícios (nenhum dado real da instância observada).
// Troque por uma fonte real (SNMP/ping/API) quando houver backend.
(function (root) {
  "use strict";
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;

  const objects = [
    { id: 1, type: "probe", name: "Sonda local", parentId: null, host: "10.10.0.1" },
    { id: 10, type: "group", name: "Core", parentId: 1 },
    { id: 11, type: "group", name: "POP Centro", parentId: 1 },
    { id: 12, type: "group", name: "POP Bairro Norte", parentId: 1 },
    { id: 100, type: "device", name: "BGP Borda", parentId: 10, host: "10.10.0.2" },
    { id: 101, type: "device", name: "Concentrador PPPoE", parentId: 10, host: "10.10.0.3" },
    { id: 110, type: "device", name: "OLT Centro", parentId: 11, host: "10.20.0.2" },
    { id: 111, type: "device", name: "Switch Centro", parentId: 11, host: "10.20.0.3" },
    { id: 120, type: "device", name: "Rádio PTP Norte", parentId: 12, host: "10.30.0.2" },
    { id: 121, type: "device", name: "OLT Norte", parentId: 12, host: "10.30.0.3" },
  ];

  const defs = [
    // [id, parent, nome, unidade, base, estado, prioridade]
    [1000, 100, "Ping", "ms", 4, "up", 5], [1001, 100, "Tráfego Uplink", "Mbit/s", 820, "up", 5],
    [1002, 100, "Sessões BGP", "#", 3, "warning", 4],
    [1010, 101, "Ping", "ms", 2, "up", 5], [1011, 101, "Sessões PPPoE", "#", 1840, "up", 4],
    [1012, 101, "CPU", "%", 63, "unusual", 3],
    [1100, 110, "Ping", "ms", 6, "up", 4], [1101, 110, "Temperatura", "°C", 48, "up", 3],
    [1102, 110, "PON 1/1 sinal", "dBm", -24, "down", 4],
    [1110, 111, "Ping", "ms", 3, "up", 3], [1111, 111, "Porta 24", "Mbit/s", 310, "paused", 2],
    [1200, 120, "Ping", "ms", 11, "down", 5], [1201, 120, "Sinal RSSI", "dBm", -61, "partialdown", 4],
    [1210, 121, "Ping", "ms", 7, "down", 4], [1211, 121, "Clientes online", "#", 512, "down", 3], // sem resposta: depende do Rádio PTP Norte
    [1212, 121, "Fonte redundante", "", null, "unknown", 2],
  ];

  const now = Date.now();
  const HOUR = 3600000;
  const sensors = defs.map(([id, parentId, name, unit, base, status, priority], i) => {
    const history = [];
    const run = 1 + Math.floor(rnd() * 6); // o estado atual vem das últimas 1–6 h
    for (let h = 48; h >= 0; h--) {
      const v = base == null ? null : Math.round((base + base * (rnd() - 0.5) * 0.3) * 100) / 100;
      const st = h < run ? status : rnd() < 0.012 ? "down" : status === "paused" ? "paused" : "up"; // quedas antigas raras
      history.push({ t: now - h * HOUR, v, status: st });
    }
    return { id, type: "sensor", parentId, name, unit, status, priority, favorite: i % 5 === 0,
      position: i + 1, lastValue: history[history.length - 1].v, history,
      message: { down: "Sem resposta", warning: "Limite de aviso atingido", partialdown: "Sinal degradado", unusual: "Valor fora do padrão das últimas semanas",
        unknown: "Sem leitura", paused: "Pausado pelo usuário" }[status] || "OK" };
  });

  // ONUs fictícias com as dimensões das tags netflex.* (PON 1/1 com queda para demonstrar a hipótese)
  const onus = [["1/1", 1, -19.2, "up"], ["1/1", 2, null, "down"], ["1/1", 3, null, "down"], ["1/1", 4, null, "down"],
    ["1/1", 5, -26.1, "warning"], ["1/2", 1, -21.4, "up"], ["1/2", 2, -28.3, "warning"], ["1/2", 3, -7.1, "warning"]];
  onus.forEach(([pon, n, rx, status], i) => {
    sensors.push({ id: 1300 + i, type: "sensor", parentId: 110, name: `ONU ${pon}:${n} RX`, unit: "dBm", status, priority: 3,
      favorite: false, position: sensors.length + 1, lastValue: rx, history: [{ t: now - (i + 1) * 1800000, v: rx, status }, { t: now, v: rx, status }],
      message: status === "down" ? "ONU sem sinal" : status === "warning" ? (rx > -8 ? "Sinal alto (saturação)" : "Sinal fraco") : "OK", metric: "optical_rx", metricSource: "tag", observation: "fresh",
      dims: { olt: "OLT Centro", pon, onu: String(n), clientName: `Cliente exemplo ${i + 1}` } });
  });

  const logs = [];
  for (const s of sensors) for (const h of s.history.slice(-6)) {
    if (h.status !== "up") logs.push({ t: h.t, objectId: s.id, object: s.name, status: h.status, message: `Estado: ${{ down: "Inativo", partialdown: "Inativo parcial", warning: "Aviso", unusual: "Incomum", unknown: "Desconhecido", paused: "Pausado" }[h.status] || h.status}` });
  }
  logs.push({ t: now - 30 * HOUR, objectId: 1, object: "Sonda local", status: "up", message: "Detecção automática concluída" });

  // inventário NetBox fictício, no formato da API (dcim/devices e dcim/cables): topologia, clientes e cobertura
  const nbDev = (id, name, role, tenant) => ({ id, name, display: name, role: { slug: role, name: role }, site: { name: id >= 5 ? "POP Bairro Norte" : "POP Centro" },
    tenant: tenant ? { name: tenant } : null, primary_ip4: null });
  const nbIf = (d) => [{ object_type: "dcim.interface", object_id: d * 10, object: { name: "eth0", device: { id: d, name: "" } } }];
  const netbox = {
    devices: [nbDev(1, "BGP Borda", "core"), nbDev(2, "Concentrador PPPoE", "bng"), nbDev(3, "Switch Centro", "switch"), nbDev(4, "OLT Centro", "olt"),
      nbDev(5, "Rádio PTP Norte", "radio"), nbDev(6, "Switch Acesso Norte", "switch"), nbDev(7, "OLT Norte", "olt"),
      nbDev(8, "CPE Mercado Bom Preço", "cpe", "Mercado Bom Preço"), nbDev(9, "CPE Escola Municipal", "cpe", "Escola Municipal"),
      nbDev(10, "CPE Clínica Vida", "cpe", "Clínica Vida"), nbDev(11, "CPE Padaria Central", "cpe", "Padaria Central")],
    cables: [[1, 2], [2, 3], [3, 4], [2, 5], [5, 6], [6, 7], [6, 8], [6, 9], [7, 10], [7, 11]]
      .map(([a, b], i) => ({ id: 100 + i, status: { value: "connected" }, a_terminations: nbIf(a), b_terminations: nbIf(b) })),
  };

  // LibreNMS fictício: o LLDP vê um uplink BGP Borda ↔ Switch Centro que o NetBox não documenta
  const lnDev = (id, sysName) => ({ device_id: id, hostname: `10.0.0.${id}`, sysName, ip: `10.0.0.${id}`, type: "network", os: "routeros", location: "POP" });
  const librenms = {
    devices: [lnDev(1, "BGP Borda"), lnDev(3, "Switch Centro"), lnDev(6, "Switch Acesso Norte")],
    links: [{ local_device_id: 1, remote_device_id: 3, active: 1, protocol: "lldp" },
      { local_device_id: 6, remote_device_id: 0, active: 1, protocol: "lldp", remote_hostname: "ap-desconhecido" }],
  };

  // IXC fictício: logins, contratos e caixas. A CTO-07 (OLT Norte) caiu inteira; a CTO-12 tem 2 fora; há bloqueios por atraso.
  const nomes = ["Ana Souza", "Bruno Lima", "Carla Dias", "Diego Rocha", "Elisa Prado", "Fábio Nunes", "Gabi Torres", "Hugo Melo", "Íris Castro", "João Pires",
    "Kátia Reis", "Luan Costa", "Marta Gomes", "Nina Alves", "Otávio Brito", "Paula Ramos", "Quésia Lopes", "Rafael Moura", "Sara Vieira", "Tiago Farias",
    "Úrsula Neves", "Vítor Sales", "Wanda Cruz", "Xavier Luz", "Yara Dantas", "Zeca Moreira", "Mercado Bom Preço", "Escola Municipal", "Clínica Vida", "Padaria Central"];
  const pad = (n) => String(n).padStart(2, "0");
  const ixcData = (t) => { const d = new Date(t); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:00`; };
  const ixc = { logins: [], contratos: [], clientes: [], fibra: [],
    transmissores: [{ id: 1, descricao: "OLT Centro", ip: "10.20.0.2" }, { id: 2, descricao: "OLT Norte", ip: "10.30.0.3" }],
    caixas: [{ id: 7, descricao: "CTO-07 · Rua das Flores" }, { id: 12, descricao: "CTO-12 · Av. Brasil" }, { id: 15, descricao: "CTO-15 · Praça da Matriz" }] };
  nomes.forEach((nome, i) => {
    const id = 1000 + i, caixa = i < 8 ? 7 : i < 18 ? 12 : 15, tx = caixa === 7 ? 2 : 1;
    const fora = caixa === 7 || i === 9 || i === 13, bloq = i === 20 || i === 24;
    ixc.clientes.push({ id, razao: nome, whatsapp: `(84) 9${8000 + i}-${1000 + i * 7}` });
    ixc.contratos.push({ id, status: "A", status_internet: bloq ? "FA" : "A" });
    ixc.logins.push({ id, login: nome.split(" ")[0].toLowerCase().normalize("NFD").replace(/[^a-z]/g, "") + id, id_cliente: id, id_contrato: id, ativo: "S",
      online: fora || bloq ? "N" : "S", id_transmissor: tx, id_caixa_ftth: caixa, endereco: caixa === 7 ? "Rua das Flores, " + (10 + i * 12) : caixa === 12 ? "Av. Brasil, " + (100 + i * 9) : "Praça da Matriz, " + (5 + i),
      bairro: caixa === 7 ? "Bairro Norte" : "Centro", ultima_conexao_inicial: ixcData(now - 30 * HOUR), ultima_conexao_final: fora || bloq ? ixcData(now - (caixa === 7 ? 3 * HOUR - i * 60000 : 40 * 60000)) : "",
      motivo_desconexao: fora ? (caixa === 7 ? "Lost-Carrier" : "User-Request") : "" });
    ixc.fibra.push({ id_login: id, sinal_rx: fora && caixa === 7 ? "0" : (i === 13 ? "-27.8" : i === 5 ? "-26.4" : String(-18 - (i % 7))) });
  });

  root.MonitData = {
    netbox,
    ixc,
    librenms,
    objects: objects.concat(sensors),
    sensors,
    logs,
    maps: [{ id: -501, type: "map", name: "Telão NOC", public: true, items: [
      { objectId: 100, top: 40, left: 60 }, { objectId: 110, top: 160, left: 260 }, { objectId: 120, top: 160, left: 500 }] }],
    reports: [{ id: -401, type: "report", name: "Disponibilidade dos POPs", objectIds: [1000, 1100, 1200], percentile: 95, schedule: "mensal" }],
    tickets: [
      { id: 1, title: "PON 1/1 sem sinal na OLT Centro", objectId: 1102, assignee: "Cristian", priority: 5, status: "open", history: [{ at: now - 5 * HOUR, text: "Tíquete aberto" }] },
      { id: 2, title: "Revisar limite de CPU do concentrador", objectId: 1012, assignee: "NOC", priority: 3, status: "resolved", history: [{ at: now - 50 * HOUR, text: "Tíquete aberto" }] },
    ],
    stats: { NewAlarms: "2", NewMessages: "", NewTickets: "0", ClusterType: "", ReadOnlyUser: "",
      MaxSensorCount: "20", MaintExpiryDays: "12", CommercialExpiryDays: "-999999", BackgroundTasks: "0", LowMem: false },
    user: { name: "Cristian", readOnly: false, allowAcknowledge: true },
  };
})(typeof window !== "undefined" ? window : globalThis);
