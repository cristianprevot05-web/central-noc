// Vista 3D da topologia (opcional). O Three.js vem do CDN só quando alguém abre o 3D (mapa de importação no index.html);
// sem internet, avisa e o mapa 2D continua. Mesmo estado e mesmas cores do 2D: causa raiz, afetados, cabos.
(function (root) {
  "use strict";
  let st = null;        // cena montada: { T, renderer, scene, camera, controls, grupo, nos, cabos, chave, raf }
  let carregando = null;
  const reduz = () => !!(root.matchMedia && root.matchMedia("(prefers-reduced-motion: reduce)").matches);

  // var(--x) do tema atual para uma cor que o Three entende
  function cor(v) {
    const el = document.createElement("i");
    el.style.color = v; document.body.appendChild(el);
    const c = getComputedStyle(el).color; el.remove();
    return c;
  }

  // equipamento de verdade, montado com geometria: switch com portas, roteador com antenas, OLT com placas,
  // servidor de rack, rádio com antena parabólica e CPE. Os LEDs acendem na cor do estado.
  function equipamento(T, papel, corLed, apagado) {
    const g = new T.Group();
    const metal = new T.MeshStandardMaterial({ color: 0x2c3442, roughness: 0.45, metalness: 0.65 });
    const frente = new T.MeshStandardMaterial({ color: 0x1b2029, roughness: 0.6, metalness: 0.3 });
    const porta = new T.MeshStandardMaterial({ color: 0x07090c, roughness: 0.9 });
    const branco = new T.MeshStandardMaterial({ color: 0xe8ecf1, roughness: 0.55, metalness: 0.05 });
    const led = new T.MeshStandardMaterial({ color: corLed, emissive: corLed, emissiveIntensity: apagado ? 0.15 : 1.6, roughness: 0.3 });
    const caixa = (w, h, d, m, x = 0, y = 0, z = 0) => { const b = new T.Mesh(new T.BoxGeometry(w, h, d), m); b.position.set(x, y, z); g.add(b); return b; };
    const leds = (n, w, y, z, x0 = -w / 2) => { for (let i = 0; i < n; i++) { const l = new T.Mesh(new T.SphereGeometry(0.028, 10, 8), led); l.position.set(x0 + (i + 0.5) * (w / n), y, z); g.add(l); } };
    // portas em instâncias: muitas peças iguais num só desenho
    const portas = (cols, rows, w, y0, z, pw = 0.07, ph = 0.05) => {
      const im = new T.InstancedMesh(new T.BoxGeometry(pw, ph, 0.02), porta, cols * rows), d = new T.Object3D();
      let k = 0;
      for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) { d.position.set(-w / 2 + (c + 0.5) * (w / cols), y0 - r * (ph + 0.03), z); d.updateMatrix(); im.setMatrixAt(k++, d.matrix); }
      g.add(im);
    };
    switch (papel) {
      case "switch": { // 1U de rack, 24 portas e uplinks
        caixa(1.7, 0.2, 0.95, metal); caixa(1.7, 0.2, 0.02, frente, 0, 0, 0.48);
        portas(12, 2, 1.1, 0.04, 0.495, 0.07, 0.05); portas(2, 1, 0.22, 0.015, 0.495, 0.08, 0.07);
        g.children[g.children.length - 1].position.x = 0.68;
        leds(4, 0.22, 0.04, 0.5, -0.82); break;
      }
      case "router": { // roteador de borda: corpo, antenas e LEDs
        caixa(1.25, 0.32, 0.85, metal); caixa(1.25, 0.32, 0.02, frente, 0, 0, 0.43);
        portas(6, 1, 0.6, 0.02, 0.445, 0.08, 0.07); leds(3, 0.3, 0.02, 0.445, 0.25);
        for (const [x, rz] of [[-0.45, 0.25], [0, 0], [0.45, -0.25]]) {
          const a = new T.Mesh(new T.CylinderGeometry(0.03, 0.04, 0.75, 10), frente);
          a.position.set(x, 0.5, -0.32); a.rotation.z = rz; g.add(a);
        }
        break;
      }
      case "olt": { // chassi com placas PON
        caixa(0.95, 1.05, 0.85, metal); caixa(0.95, 1.05, 0.02, frente, 0, 0, 0.43);
        for (let i = 0; i < 6; i++) {
          caixa(0.12, 0.86, 0.03, metal, -0.36 + i * 0.145, -0.02, 0.45);
          const l = new T.Mesh(new T.SphereGeometry(0.03, 10, 8), led); l.position.set(-0.36 + i * 0.145, 0.38, 0.475); g.add(l);
        }
        break;
      }
      case "server": { // servidor 2U (concentrador PPPoE)
        caixa(1.5, 0.42, 1, metal); caixa(1.5, 0.42, 0.02, frente, 0, 0, 0.51);
        for (let i = 0; i < 8; i++) caixa(0.1, 0.3, 0.015, porta, -0.6 + i * 0.13, 0, 0.525);
        leds(3, 0.3, 0.1, 0.53, 0.38); break;
      }
      case "radio": { // rádio PTP: mastro e antena parabólica
        const mastro = new T.Mesh(new T.CylinderGeometry(0.045, 0.06, 1.3, 12), metal); mastro.position.y = 0.05; g.add(mastro);
        const prato = new T.Mesh(new T.SphereGeometry(0.45, 32, 16, 0, Math.PI * 2, 0, Math.PI * 0.32), branco);
        prato.rotation.x = -Math.PI / 2; prato.position.set(0, 0.5, 0.18); prato.material.side = T.DoubleSide; g.add(prato);
        const corneta = new T.Mesh(new T.CylinderGeometry(0.035, 0.06, 0.32, 10), frente); corneta.rotation.x = Math.PI / 2; corneta.position.set(0, 0.5, 0.42); g.add(corneta);
        leds(1, 0.1, -0.35, 0.07, -0.05); break;
      }
      case "cpe": { // CPE do cliente: caixa branca, antena e LEDs
        caixa(0.7, 0.18, 0.5, branco); leds(4, 0.4, 0.0, 0.26, -0.2);
        const a = new T.Mesh(new T.CylinderGeometry(0.025, 0.03, 0.45, 8), branco); a.position.set(0.28, 0.3, -0.18); g.add(a); break;
      }
      default: caixa(0.7, 0.5, 0.7, metal); leds(2, 0.2, 0.1, 0.36, -0.1);
    }
    return g;
  }

  // rótulo em sprite: nome e estado desenhados num canvas (textura gerada, sem arquivo para baixar)
  function rotulo(T, nome, estado, corEstado, corTexto) {
    const c = document.createElement("canvas"); c.width = 512; c.height = 128;
    const g = c.getContext("2d");
    g.textAlign = "center"; g.textBaseline = "middle";
    g.font = "700 40px Manrope, 'Segoe UI', sans-serif"; g.fillStyle = corTexto;
    g.fillText(nome.length > 24 ? nome.slice(0, 23) + "…" : nome, 256, 44);
    g.font = "700 30px Manrope, 'Segoe UI', sans-serif"; g.fillStyle = corEstado;
    g.fillText(estado, 256, 94);
    const tex = new T.CanvasTexture(c);
    tex.colorSpace = T.SRGBColorSpace; tex.anisotropy = 4;
    const sp = new T.Sprite(new T.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
    sp.scale.set(4, 1, 1);
    return sp;
  }

  // cabo: tubo em arco com shader próprio. No caminho afetado corre um pulso; o cabo só visto pelo LLDP é pontilhado.
  const VERT = "varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }";
  const FRAG = `
    uniform float uTime; uniform vec3 uColor; uniform float uHot; uniform float uDash;
    varying vec2 vUv;
    void main() {
      float s = fract(vUv.x * 4.0 - uTime * 0.55);
      float pulso = smoothstep(0.0, 0.06, s) * (1.0 - smoothstep(0.06, 0.32, s));
      float a = mix(0.42, 0.55 + pulso * 0.45, uHot);
      a *= mix(1.0, step(0.5, fract(vUv.x * 26.0)), uDash);
      gl_FragColor = vec4(uColor * (1.0 + pulso * uHot * 0.7), a);
    }`;

  async function carregar() {
    const [T, { OrbitControls }] = await Promise.all([import("three"), import("three/addons/controls/OrbitControls.js")]);
    return { T, OrbitControls };
  }

  function montarCena(lib, host) {
    const { T, OrbitControls } = lib;
    const renderer = new T.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(2, root.devicePixelRatio || 1));
    renderer.outputColorSpace = T.SRGBColorSpace;
    const scene = new T.Scene();
    const camera = new T.PerspectiveCamera(42, 1, 0.1, 400);
    camera.position.set(0, 15, 19);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true; controls.dampingFactor = 0.08;
    controls.maxPolarAngle = Math.PI * 0.47; controls.minDistance = 6; controls.maxDistance = 60;
    controls.autoRotate = !reduz(); controls.autoRotateSpeed = 0.35;
    // quem mexe na câmera assume o controle: a rotação automática para
    controls.addEventListener("start", () => { controls.autoRotate = false; });
    scene.add(new T.HemisphereLight(0xffffff, 0x6b7a90, 1.5));
    const sol = new T.DirectionalLight(0xffffff, 1.6); sol.position.set(6, 14, 8); scene.add(sol);
    const contra = new T.DirectionalLight(0x9fc3ff, 0.6); contra.position.set(-8, 6, -10); scene.add(contra);
    st = { T, renderer, scene, camera, controls, grupo: null, nos: [], cabos: [], aneis: [], chave: "", raf: 0, t0: performance.now() };

    // clique num equipamento abre o detalhe (só clique, não arrasto)
    const ray = new T.Raycaster(), p = new T.Vector2();
    let down = null;
    renderer.domElement.addEventListener("pointerdown", (e) => { down = [e.clientX, e.clientY]; });
    renderer.domElement.addEventListener("pointerup", (e) => {
      if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5) return;
      const r = renderer.domElement.getBoundingClientRect();
      p.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(p, camera);
      const hit = ray.intersectObjects(st.nos, true)[0], dono = hit && hit.object.userData.dono;
      if (dono && dono.userData.objectId != null) location.hash = "#/objeto/" + dono.userData.objectId;
    });
    renderer.domElement.addEventListener("pointermove", (e) => {
      const r = renderer.domElement.getBoundingClientRect();
      p.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(p, camera);
      const hit = ray.intersectObjects(st.nos, true)[0], dono = hit && hit.object.userData.dono;
      renderer.domElement.style.cursor = dono && dono.userData.objectId != null ? "pointer" : "grab";
    });
    new ResizeObserver(() => tamanho()).observe(host);
  }

  function tamanho() {
    const host = st && st.renderer.domElement.parentNode;
    if (!host) return;
    const w = host.clientWidth, h = host.clientHeight;
    if (!w || !h) return;
    st.renderer.setSize(w, h, false);
    st.renderer.domElement.style.width = "100%"; st.renderer.domElement.style.height = "100%";
    st.camera.aspect = w / h; st.camera.updateProjectionMatrix();
  }

  function limpar() {
    if (!st.grupo) return;
    st.grupo.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) { if (o.material.map) o.material.map.dispose(); o.material.dispose(); }
    });
    st.scene.remove(st.grupo);
  }

  // monta (ou remonta, quando o estado ou o tema muda) os nós e cabos; a câmera fica onde o operador deixou
  function atualizar(c, t) {
    const { T } = st;
    const TP = root.MonitTopologia;
    const S = TP.state(c, t);
    const { graph, tree } = c.topo;
    const chave = document.documentElement.dataset.tema + "|" + graph.nodes.map((n) => n.id + ":" + S.of(n)).join(",") + "|" + graph.links.length;
    if (chave === st.chave) return;
    st.chave = chave;
    limpar();
    const grupo = new T.Group(); st.grupo = grupo; st.nos = []; st.cabos = []; st.aneis = [];
    const { pos, width, height } = TP.layout(graph.nodes, tree, 1200, false);
    const k = 1 / 46, P = new Map();
    for (const n of graph.nodes) { const q = pos.get(n.id); P.set(n.id, new T.Vector3((q.x - width / 2) * k, 0.9, (q.y - height / 2) * k)); }
    const corTexto = cor("var(--texto)");
    // chão: grade discreta para dar profundidade sem enfeite
    const grade = new T.GridHelper(Math.max(width, height) * k + 8, 24, new T.Color(cor("var(--borda-f)")), new T.Color(cor("var(--borda)")));
    grade.material.transparent = true; grade.material.opacity = 0.7; grupo.add(grade);

    for (const n of graph.nodes) {
      const s = S.of(n), base = new T.Color(cor(S.color(s)));
      const m = equipamento(T, TP.iconOf(n), base, s === "none");
      m.position.copy(P.get(n.id)); m.userData.objectId = n.objectId;
      m.traverse((o) => { o.userData.dono = m; });
      grupo.add(m); st.nos.push(m);
      // sombra de contato: um disco no chão marca onde o equipamento está
      const disco = new T.Mesh(new T.CircleGeometry(0.62, 32), new T.MeshBasicMaterial({ color: base, transparent: true, opacity: 0.18, depthWrite: false }));
      disco.rotation.x = -Math.PI / 2; disco.position.set(m.position.x, 0.02, m.position.z); grupo.add(disco);
      if (s === "root") { // causa raiz: anel que pulsa no chão
        const anel = new T.Mesh(new T.RingGeometry(0.85, 1.0, 48), new T.MeshBasicMaterial({ color: base, transparent: true, opacity: 0.8, side: T.DoubleSide, depthWrite: false }));
        anel.rotation.x = -Math.PI / 2; anel.position.set(m.position.x, 0.03, m.position.z); grupo.add(anel); st.aneis.push(anel);
      }
      const r = rotulo(T, n.name, S.label(s), cor(s === "up" || s === "unknown" || s === "paused" ? "var(--texto-2)" : S.color(s)), corTexto);
      r.position.set(m.position.x, m.position.y + 1.45, m.position.z); grupo.add(r);
    }

    const tree2 = new Set(Object.entries(tree.parent).map(([a, b]) => (a < b ? `${a}|${b}` : `${b}|${a}`)));
    for (const l of graph.links) {
      const a = P.get(l.a), b = P.get(l.b);
      const hot = S.impacted.has(l.a) && (S.impacted.has(l.b) || S.rootIds.has(l.b)) || S.impacted.has(l.b) && S.rootIds.has(l.a);
      const meio = a.clone().add(b).multiplyScalar(0.5); meio.y += 0.4 + a.distanceTo(b) * 0.18;
      const curva = new T.QuadraticBezierCurve3(a, meio, b);
      const redund = !tree2.has(l.a < l.b ? `${l.a}|${l.b}` : `${l.b}|${l.a}`);
      const mat = new T.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false,
        uniforms: { uTime: { value: 0 }, uColor: { value: new T.Color(cor(hot ? "var(--st-down)" : "var(--link)")) }, uHot: { value: hot ? 1 : 0 }, uDash: { value: !hot && (l.discovered || redund) ? 1 : 0 } } });
      const tubo = new T.Mesh(new T.TubeGeometry(curva, 64, hot ? 0.075 : 0.038, 8, false), mat);
      grupo.add(tubo); st.cabos.push(mat);
    }
    st.scene.add(grupo);
    // primeira montagem: enquadra a rede inteira
    if (!st.enquadrado) {
      const larg = width * k, prof = height * k, d = Math.max(larg * 0.85, prof * 1.5, 12);
      st.camera.position.set(0, d * 0.62, d * 0.78); st.controls.target.set(0, 0.6, 0); st.controls.update();
      st.enquadrado = true;
    }
  }

  function quadro() {
    if (!st.renderer.domElement.isConnected) { st.raf = 0; return; } // saiu da tela: para de desenhar
    const t = (performance.now() - st.t0) / 1000;
    const mov = !reduz();
    for (const m of st.cabos) m.uniforms.uTime.value = mov ? t : 0;
    for (const a of st.aneis) { const e = mov ? 1 + 0.35 * ((t * 0.9) % 1) : 1.15; a.scale.set(e, e, e); a.material.opacity = mov ? 0.85 * (1 - ((t * 0.9) % 1)) : 0.6; }
    st.controls.update();
    st.renderer.render(st.scene, st.camera);
    st.raf = requestAnimationFrame(quadro);
  }

  async function mount(c, host) {
    if (!host) return;
    const t = c.topology();
    if (!t) return;
    try {
      if (!st) {
        carregando = carregando || carregar();
        const lib = await carregando;
        if (!st) montarCena(lib, host);
      }
    } catch (e) {
      carregando = null;
      host.innerHTML = `<div class="vazio">A vista 3D precisa de internet para baixar a biblioteca 3D (Three.js). O mapa 2D continua disponível no botão ao lado.</div>`;
      return;
    }
    if (!host.isConnected) return;
    host.textContent = "";
    host.appendChild(st.renderer.domElement);
    atualizar(c, t);
    tamanho();
    if (!st.raf) st.raf = requestAnimationFrame(quadro);
  }

  // troca 2D/3D no cabeçalho do mapa; a escolha vale para a sessão
  document.addEventListener("click", (e) => {
    const b = e.target.closest && e.target.closest("[data-vista]");
    if (!b) return;
    try { sessionStorage.setItem("monit.vista", b.dataset.vista); } catch (err) { /* ok */ }
    root.dispatchEvent(new HashChangeEvent("hashchange"));
  });

  root.MonitTopo3D = { mount };
})(typeof window !== "undefined" ? window : globalThis);
