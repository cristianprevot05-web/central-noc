// API do Monitoramento Netflex: serve o painel e conversa com o Zabbix e o IXC no lugar do navegador.
// - os tokens ficam só aqui (api/config.json ou variáveis de ambiente), nunca no navegador;
// - Zabbix: só leitura (*.get) e reconhecer alarme; IXC: só listar, e só as tabelas que o painel usa;
// - a configuração só pode ser gravada de dentro da própria máquina (127.0.0.1).
// Rodar: node api/servidor.mjs   (porta 8080; troque com PORTA=9000)
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const RAIZ = path.resolve(AQUI, "..");
const ARQ_CONFIG = path.join(AQUI, "config.json");

// ---------- regras (exportadas para os testes) ----------
// reconhecer = 2, mensagem = 4, desfazer reconhecimento = 16; fechar, mudar severidade e suprimir ficam de fora
const ACK_PERMITIDO = 2 | 4 | 16;
export function zabbixPermitido(corpo) {
  const m = corpo && corpo.method;
  if (typeof m !== "string") return false;
  if (m === "apiinfo.version" || /^[a-z]+\.get$/.test(m)) return true;
  if (m === "event.acknowledge") { const a = Number(corpo.params && corpo.params.action); return a > 0 && (a & ~ACK_PERMITIDO) === 0; }
  return false;
}
export const TABELAS_IXC = new Set(["radusuarios", "cliente_contrato", "cliente", "radpop_radio", "radpop", "rad_caixa_ftth", "radpop_radio_cliente_fibra"]);
const CAMPO_OK = /^[a-z_]{1,40}$/;
export function corpoIxc(tabela, q, pagina, porPagina) {
  const campo = CAMPO_OK.test(q.campo || "") ? q.campo : "id";
  const comFiltro = campo !== "id" || q.valor != null;
  return { qtype: `${tabela}.${campo}`, query: comFiltro ? String(q.valor ?? "") : "0", oper: comFiltro ? "=" : ">",
    page: String(pagina), rp: String(porPagina), sortname: `${tabela}.id`, sortorder: "asc" };
}
export function semSegredo(cfg) {
  const f = (x) => ({ url: (x && x.url) || "", temToken: !!(x && x.token) });
  return { zabbix: f(cfg.zabbix), ixc: f(cfg.ixc) };
}
export function caminhoSeguro(url) {
  const rel = decodeURIComponent(url.split("?")[0]).replace(/^\/+/, "") || "index.html";
  const abs = path.resolve(RAIZ, rel);
  if (!abs.startsWith(RAIZ + path.sep) && abs !== RAIZ) return null;
  const partes = path.relative(RAIZ, abs).split(path.sep);
  if (partes[0] === "api" || partes.some((p) => p.startsWith("."))) return null; // a pasta da API e arquivos ocultos não são servidos
  return abs;
}

// ---------- configuração ----------
function lerConfig() {
  let cfg = {};
  try { cfg = JSON.parse(fs.readFileSync(ARQ_CONFIG, "utf8")); } catch (e) { /* ainda não configurado */ }
  cfg.zabbix = Object.assign({}, cfg.zabbix, process.env.ZBX_URL ? { url: process.env.ZBX_URL } : {}, process.env.ZBX_TOKEN ? { token: process.env.ZBX_TOKEN } : {});
  cfg.ixc = Object.assign({}, cfg.ixc, process.env.IXC_URL ? { url: process.env.IXC_URL } : {}, process.env.IXC_TOKEN ? { token: process.env.IXC_TOKEN } : {});
  return cfg;
}
function gravarConfig(novo) {
  const cfg = lerConfig();
  for (const k of ["zabbix", "ixc"]) {
    if (!novo[k]) continue;
    cfg[k] = Object.assign({}, cfg[k]);
    if (typeof novo[k].url === "string") cfg[k].url = novo[k].url.trim().replace(/\/+$/, "");
    if (typeof novo[k].token === "string" && novo[k].token.trim()) cfg[k].token = novo[k].token.trim();
    if (typeof novo[k].ignorarCertificado === "boolean") cfg[k].ignorarCertificado = novo[k].ignorarCertificado;
  }
  fs.writeFileSync(ARQ_CONFIG, JSON.stringify(cfg, null, 2), { mode: 0o600 });
  return cfg;
}

// ---------- fontes ----------
async function zabbix(cfg, corpo) {
  const headers = { "Content-Type": "application/json-rpc" };
  if (cfg.zabbix.token && corpo.method !== "apiinfo.version") headers.Authorization = "Bearer " + cfg.zabbix.token;
  const r = await fetch(cfg.zabbix.url + "/api_jsonrpc.php", { method: "POST", headers, body: JSON.stringify(corpo), signal: AbortSignal.timeout(20000) });
  return { status: r.status, texto: await r.text() };
}
async function ixcListar(cfg, tabela, q) {
  const auth = "Basic " + Buffer.from(cfg.ixc.token).toString("base64"); // o token do IXC já vem como "id:token"
  const porPagina = Math.min(1000, Math.max(1, Number(q.rp) || 1000));
  const todos = [];
  let total = 0;
  for (let pagina = 1; pagina <= 200; pagina++) { // até 200 mil registros
    const r = await fetch(`${cfg.ixc.url}/webservice/v1/${tabela}`, {
      method: "POST", signal: AbortSignal.timeout(30000),
      headers: { "Content-Type": "application/json", Authorization: auth, ixcsoft: "listar" },
      body: JSON.stringify(corpoIxc(tabela, q, pagina, porPagina)),
    });
    const texto = await r.text();
    let corpo; try { corpo = JSON.parse(texto); } catch (e) { throw new Error(r.status === 401 || r.status === 403 ? "o IXC recusou o token" : `o IXC respondeu algo que não é JSON (HTTP ${r.status})`); }
    if (corpo.type === "error") throw new Error("IXC: " + (corpo.message || "erro"));
    total = Number(corpo.total) || 0;
    todos.push(...(corpo.registros || []));
    if (todos.length >= total || !(corpo.registros || []).length || q.rp) break;
  }
  return { total, registros: todos };
}

// ---------- servidor ----------
const TIPOS = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".ttf": "font/ttf", ".png": "image/png", ".json": "application/json", ".txt": "text/plain; charset=utf-8" };
const local = (req) => ["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(req.socket.remoteAddress);
function json(res, status, obj) { res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }); res.end(JSON.stringify(obj)); }
function lerCorpo(req) {
  return new Promise((ok, falha) => {
    let t = ""; req.on("data", (c) => { t += c; if (t.length > 1e6) { req.destroy(); falha(new Error("corpo grande demais")); } });
    req.on("end", () => { try { ok(t ? JSON.parse(t) : {}); } catch (e) { falha(new Error("JSON inválido")); } });
  });
}

async function atender(req, res) {
  const url = new URL(req.url, "http://x");
  const cfg = lerConfig();
  for (const k of ["zabbix", "ixc"]) if (cfg[k].ignorarCertificado) process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0"; // IXC/Zabbix com certificado próprio
  try {
    if (url.pathname === "/api/estado") return json(res, 200, Object.assign(semSegredo(cfg), { api: true, podeConfigurar: local(req) }));
    if (url.pathname === "/api/config" && req.method === "POST") {
      if (!local(req)) return json(res, 403, { erro: "A configuração só pode ser feita no computador onde a API roda." });
      return json(res, 200, semSegredo(gravarConfig(await lerCorpo(req))));
    }
    if (url.pathname === "/api/testar" && req.method === "POST") {
      const { fonte } = await lerCorpo(req);
      if (fonte === "zabbix") {
        if (!cfg.zabbix.url) return json(res, 200, { ok: false, texto: "Falta o endereço do Zabbix." });
        const v = JSON.parse((await zabbix(cfg, { jsonrpc: "2.0", method: "apiinfo.version", params: {}, id: 1 })).texto).result;
        const h = JSON.parse((await zabbix(cfg, { jsonrpc: "2.0", method: "host.get", params: { countOutput: true }, id: 2 })).texto);
        if (h.error) return json(res, 200, { ok: false, texto: `O Zabbix ${v} respondeu, mas recusou o token: ${h.error.data || h.error.message}` });
        return json(res, 200, { ok: true, texto: `Conectado ao Zabbix ${v}: ${h.result} equipamentos.` });
      }
      if (fonte === "ixc") {
        if (!cfg.ixc.url || !cfg.ixc.token) return json(res, 200, { ok: false, texto: "Falta o endereço ou o token do IXC." });
        const r = await ixcListar(cfg, "radusuarios", { rp: 1 });
        return json(res, 200, { ok: true, texto: `Conectado ao IXC: ${r.total} logins de clientes.` });
      }
      return json(res, 400, { erro: "fonte desconhecida" });
    }
    if (url.pathname === "/api/zabbix/api_jsonrpc.php" && req.method === "POST") {
      if (!cfg.zabbix.url) return json(res, 503, { erro: "Zabbix não configurado" });
      const corpo = await lerCorpo(req);
      if (!zabbixPermitido(corpo)) return json(res, 200, { jsonrpc: "2.0", id: corpo.id, error: { code: -32600, message: "Bloqueado pela API do Monitoramento", data: "só leitura e reconhecer alarme" } });
      const r = await zabbix(cfg, corpo);
      res.writeHead(r.status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
      return res.end(r.texto);
    }
    const mIxc = /^\/api\/ixc\/([a-z_]+)$/.exec(url.pathname);
    if (mIxc && req.method === "GET") {
      if (!TABELAS_IXC.has(mIxc[1])) return json(res, 403, { erro: "tabela não liberada" });
      if (!cfg.ixc.url || !cfg.ixc.token) return json(res, 503, { erro: "IXC não configurado" });
      return json(res, 200, await ixcListar(cfg, mIxc[1], Object.fromEntries(url.searchParams)));
    }
    if (url.pathname.startsWith("/api/")) return json(res, 404, { erro: "rota desconhecida" });
    // arquivos do painel
    const arq = caminhoSeguro(url.pathname);
    if (!arq || !TIPOS[path.extname(arq)] || !fs.existsSync(arq) || !fs.statSync(arq).isFile()) { res.writeHead(404); return res.end("não encontrado"); }
    res.writeHead(200, { "Content-Type": TIPOS[path.extname(arq)], "X-Content-Type-Options": "nosniff", "Cache-Control": "no-cache" });
    if (path.basename(arq) === "index.html") { // o painel já nasce sabendo o que está conectado (sem tokens)
      const estado = JSON.stringify(Object.assign(semSegredo(cfg), { podeConfigurar: local(req) })).replace(/</g, "\\u003c");
      return res.end(fs.readFileSync(arq, "utf8").replace("<!--API-->", `<script>window.MONIT_API = ${estado};</script>`));
    }
    fs.createReadStream(arq).pipe(res);
  } catch (e) {
    json(res, 502, { erro: e.name === "TimeoutError" ? "a fonte demorou demais para responder" : e.message });
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const porta = Number(process.env.PORTA) || 8080;
  http.createServer(atender).listen(porta, () => console.log(`Monitoramento Netflex em http://localhost:${porta}  (Ctrl+C para parar)`));
}
