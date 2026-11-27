/*
 * Bitácora de labores de campo.
 * - Bienvenida del día: la primera vez que se abre la aplicación cada día muestra una frase motivadora
 *   y pregunta «¿Qué harás hoy?» (texto libre).
 * - Inicio y término de labor: desde la ficha de un punto (o desde «Más») se registra la labor que se va a
 *   realizar y se toma el tiempo hasta el término. Solo hay una labor en curso a la vez.
 * - Todo se guarda primero en el celular (IndexedDB, almacén «labores») y se sube a la base de datos
 *   (tabla labores_campo) al sincronizar. Sin conexión no se pierde nada.
 */
(function (global) {
  "use strict";
  const C = global.CONFIG_APP || {};
  const LABORES_PUNTO = C.LABORES_PUNTO || ["Acceso a pie al punto", "Georreferenciación del punto", "Muestreo de suelo (barreno)",
    "Densidad aparente", "Rotulado y empaque de muestras", "Registro fotográfico", "Espera o permiso de ingreso", "Otra"];
  const FRASES = [
    "Cada muestra bien tomada es un dato en el que otros podrán confiar.",
    "La constancia de hoy es el resultado de mañana.",
    "Un buen día de campo empieza con un plan claro y termina con el trabajo bien hecho.",
    "La calidad no es un acto, es un hábito: se construye punto por punto.",
    "El suelo guarda la historia del cultivo; hoy nos toca leerla con cuidado.",
    "Paso a paso también se recorre todo el valle.",
    "Hacer las cosas bien a la primera ahorra el doble de tiempo.",
    "La ciencia se hace en el laboratorio, pero empieza en el campo.",
    "Trabajar en equipo hace más corto cualquier camino.",
    "Un dato confiable vale más que muchos datos dudosos.",
    "La seguridad primero: hidratarse, protegerse del sol y avisar dónde se está.",
    "Lo que se mide se puede mejorar.",
    "El esfuerzo de hoy se convierte en conocimiento para todo el sector.",
    "Orden en el campo, claridad en los resultados.",
    "Cada punto muestreado nos acerca a la meta de la campaña.",
    "La precisión es una forma de respeto por el trabajo de todos.",
    "Empezar temprano y con buen ánimo ya es la mitad del trabajo.",
    "Los grandes resultados se construyen con tareas pequeñas bien hechas.",
    "Observar con atención es la mejor herramienta del investigador.",
    "Hoy es un buen día para hacer un trabajo del que estemos orgullosos.",
    "La disciplina convierte el plan en resultados.",
    "Cuidar los detalles en campo evita repetir el trabajo.",
    "Un equipo que se comunica bien avanza más rápido.",
    "El conocimiento del suelo es la base de una mejor caña.",
    "La paciencia y el método también son parte del muestreo.",
    "Cada jornada suma: lo importante es avanzar.",
    "Nuestro trabajo de hoy ayuda a tomar mejores decisiones mañana.",
    "Hacerlo bien, hacerlo seguro y hacerlo a tiempo.",
    "La buena actitud también se nota en la calidad de los datos.",
    "El campo enseña a quien llega preparado.",
  ];

  let cfg = { ing: "", nombreIngenio: "", usuario: () => "", toast: () => {}, alCambiar: () => {} };
  let tic = null;
  const $ = (s) => document.querySelector(s);
  const esc = (t) => String(t ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const hoyClave = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
  const esDeHoy = (iso) => { const d = new Date(iso), h = new Date(); return d.toDateString() === h.toDateString(); };
  const uuid = () => (global.crypto && crypto.randomUUID) ? crypto.randomUUID()
    : "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => { const r = Math.random() * 16 | 0; return (c === "x" ? r : (r & 0x3 | 0x8)).toString(16); });
  const hora = (iso) => iso ? new Date(iso).toLocaleTimeString("es-CO", { hour: "2-digit", minute: "2-digit", hour12: false }) : "—";
  const duracion = (s) => {
    s = Math.max(0, Math.round(s || 0));
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
    return h ? `${h} h ${String(m).padStart(2, "0")} min` : m ? `${m} min ${String(x).padStart(2, "0")} s` : `${x} s`;
  };
  const reloj = (s) => {
    s = Math.max(0, Math.floor(s));
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
    return (h ? `${h}:` : "") + `${String(m).padStart(2, "0")}:${String(x).padStart(2, "0")}`;
  };
  const fraseDelDia = () => {
    const d = new Date(), inicio = new Date(d.getFullYear(), 0, 0);
    return FRASES[Math.floor((d - inicio) / 86400000) % FRASES.length];
  };
  const saludo = () => { const h = new Date().getHours(); return h < 12 ? "Buenos días" : h < 18 ? "Buenas tardes" : "Buenas noches"; };
  const nombreCorto = () => {
    const n = localStorage.getItem("rutas_responsable") || "";
    if (n && !n.includes("@")) return n.split(" ")[0];
    return "";
  };
  const fechaLarga = () => { const s = new Date().toLocaleDateString("es-CO", { weekday: "long", day: "numeric", month: "long" }); return s[0].toUpperCase() + s.slice(1); };

  function ubicacion() {
    return new Promise((ok) => {
      if (!navigator.geolocation) return ok(null);
      navigator.geolocation.getCurrentPosition((p) => ok({ lat: p.coords.latitude, lon: p.coords.longitude }), () => ok(null),
        { enableHighAccuracy: true, timeout: 6000, maximumAge: 60000 });
    });
  }

  async function guardar(l) {
    l.pendiente_sync = true;
    await Almacen.guardarLabor(l);
    cfg.alCambiar();
    if (global.Sync && Sync.sincronizar) Sync.sincronizar();
  }
  const todas = () => Almacen.labores();
  async function deHoy() { return (await todas()).filter((l) => esDeHoy(l.inicio)).sort((a, b) => a.inicio.localeCompare(b.inicio)); }
  async function activa() { return (await todas()).find((l) => l.tipo === "labor" && !l.fin) || null; }
  async function jornadaDeHoy() { return (await deHoy()).find((l) => l.tipo === "jornada") || null; }

  // ---------------- Hoja inferior (diálogo) ----------------
  function hoja(html, alAbrir) {
    cerrarHoja();
    const velo = document.createElement("div"); velo.id = "bitVelo";
    const h = document.createElement("div"); h.id = "bitHoja"; h.setAttribute("role", "dialog");
    h.innerHTML = html;
    document.body.append(velo, h);
    requestAnimationFrame(() => { velo.classList.add("on"); h.classList.add("on"); });
    if (alAbrir) alAbrir(h);
    return h;
  }
  function cerrarHoja() { ["bitVelo", "bitHoja"].forEach((id) => { const e = document.getElementById(id); if (e) e.remove(); }); }
  // ---------------- Bienvenida del día ----------------
  function bienvenida(forzar) {
    if (!forzar && (localStorage.getItem("rutas_bienvenida_" + hoyClave()) || document.getElementById("bitHoja"))) return;
    const nom = nombreCorto();
    hoja(`
      <div class="bit-cab"><div><h2>${saludo()}${nom ? ", " + esc(nom) : ""}</h2><small>${fechaLarga()} · Ingenio ${esc(cfg.nombreIngenio)}</small></div></div>
      <div class="bit-frase">${esc(fraseDelDia())}</div>
      <div class="campo"><label for="bitPlan">¿Qué harás hoy?</label><textarea id="bitPlan" placeholder="Escriba la labor o el plan del día"></textarea></div>
      <button class="btn morado" id="bitComenzar" disabled>Iniciar jornada</button>
      <button class="bit-enlace" id="bitAhoraNo">Ahora no</button>`, (h) => {
      const plan = h.querySelector("#bitPlan"), b = h.querySelector("#bitComenzar");
      plan.oninput = () => { b.disabled = !plan.value.trim(); };
      h.querySelector("#bitAhoraNo").onclick = () => { localStorage.setItem("rutas_bienvenida_" + hoyClave(), "omitida"); cerrarHoja(); };
      b.onclick = async () => {
        b.disabled = true;
        const pos = await ubicacion();
        await guardar({ id: uuid(), tipo: "jornada", ingenio: cfg.ing, punto_id: null, labor: plan.value.trim(), nota: "",
          inicio: new Date().toISOString(), fin: null, duracion_s: null, lat: pos && pos.lat, lon: pos && pos.lon, responsable: cfg.usuario() });
        localStorage.setItem("rutas_bienvenida_" + hoyClave(), "registrada");
        cerrarHoja(); cfg.toast("Jornada iniciada"); pintarResumen();
      };
    });
  }

  // ---------------- Inicio y término de labor ----------------
  async function preguntarLabor(puntoId) {
    const enCurso = await activa();
    hoja(`
      <div class="bit-titulo"><h2>Inicio de labor</h2><button class="cerrar" id="bitCerrar" aria-label="Cerrar">×</button></div>
      ${puntoId ? `<p class="bit-sub">Punto ${esc(puntoId)}</p>` : ""}
      ${enCurso ? `<p class="bit-sub">La labor en curso (${esc(enCurso.labor)}) terminará al iniciar esta.</p>` : ""}
      <div class="campo"><label for="bitLabor">¿Qué labor vas a realizar?</label>
        <input id="bitLabor" list="bitSugeridas" placeholder="Ej.: muestreo de suelo" autocomplete="off">
        <datalist id="bitSugeridas">${LABORES_PUNTO.filter((x) => x !== "Otra").map((x) => `<option value="${esc(x)}">`).join("")}</datalist></div>
      <button class="btn morado" id="bitIniciar" disabled>Iniciar</button>`, (h) => {
      const lab = h.querySelector("#bitLabor"), b = h.querySelector("#bitIniciar");
      h.querySelector("#bitCerrar").onclick = cerrarHoja;
      lab.oninput = () => { b.disabled = !lab.value.trim(); };
      b.onclick = async () => {
        b.disabled = true;
        if (enCurso) await cerrarLabor(enCurso, "");
        const pos = await ubicacion();
        await guardar({ id: uuid(), tipo: "labor", ingenio: cfg.ing, punto_id: puntoId || null, labor: lab.value.trim(), nota: "",
          inicio: new Date().toISOString(), fin: null, duracion_s: null, lat: pos && pos.lat, lon: pos && pos.lon, responsable: cfg.usuario() });
        cerrarHoja(); cfg.toast("Inicio de labor registrado"); pintarCronometro(); pintarResumen();
      };
    });
  }

  async function cerrarLabor(l, observacion) {
    const fin = new Date();
    await guardar(Object.assign({}, l, { fin: fin.toISOString(), duracion_s: Math.round((fin - new Date(l.inicio)) / 1000),
      observacion_cierre: observacion || l.observacion_cierre || "" }));
  }

  async function finalizarLabor() {
    const l = await activa(); if (!l) return;
    const seg = (Date.now() - new Date(l.inicio)) / 1000;
    hoja(`
      <div class="bit-titulo"><h2>Término de labor</h2><button class="cerrar" id="bitCerrar" aria-label="Cerrar">×</button></div>
      <div class="bit-resumen"><span>${esc(l.labor)}${l.punto_id ? " · " + esc(l.punto_id) : ""}</span>
        <div class="bit-horas"><div><small>Inicio</small><b>${hora(l.inicio)}</b></div><div><small>Término</small><b>${hora(new Date().toISOString())}</b></div><div><small>Duración</small><b>${duracion(seg)}</b></div></div></div>
      <div class="campo"><label for="bitObs">Observación (opcional)</label><input id="bitObs" placeholder="Resultado o novedad"></div>
      <button class="btn morado" id="bitFin">Registrar término</button>
      <button class="bit-enlace" id="bitSeguir">Continuar con la labor</button>`, (h) => {
      h.querySelector("#bitCerrar").onclick = cerrarHoja; h.querySelector("#bitSeguir").onclick = cerrarHoja;
      h.querySelector("#bitFin").onclick = async () => {
        await cerrarLabor(l, h.querySelector("#bitObs").value.trim());
        cerrarHoja(); cfg.toast("Término de labor registrado"); pintarCronometro(); pintarResumen();
      };
    });
  }

  async function pintarCronometro() {
    let el = $("#bitCrono");
    const l = await activa();
    clearInterval(tic); tic = null;
    if (!l) { if (el) el.remove(); return; }
    if (!el) { el = document.createElement("div"); el.id = "bitCrono"; el.setAttribute("role", "status"); document.body.appendChild(el); }
    el.innerHTML = `<span class="bit-punto" aria-hidden="true"></span><span class="bit-txt"><b>${esc(l.labor)}</b><small>Inicio ${hora(l.inicio)}${l.punto_id ? " · " + esc(l.punto_id) : ""}</small></span>
      <span class="bit-reloj" id="bitReloj"></span><button id="bitParar">Término</button>`;
    el.querySelector("#bitParar").onclick = finalizarLabor;
    const r = el.querySelector("#bitReloj");
    const pintar = () => { r.textContent = reloj((Date.now() - new Date(l.inicio)) / 1000); };
    pintar(); tic = setInterval(pintar, 1000);
  }

  // ---------------- Bitácora del día (vista «Más») ----------------
  let contenedor = null;
  async function pintarResumen(el) {
    if (el) contenedor = el;
    if (!contenedor || !document.body.contains(contenedor)) return;
    const ls = await deHoy();
    const jornada = ls.find((l) => l.tipo === "jornada");
    const labores = ls.filter((l) => l.tipo === "labor" && l.ingenio === cfg.ing);
    const total = labores.reduce((s, l) => s + (l.fin ? l.duracion_s : (Date.now() - new Date(l.inicio)) / 1000), 0);
    contenedor.innerHTML = `
      <section class="ley-tarj bit-dia">
        <h4>Bitácora de hoy</h4>
        <p class="bit-plan">${jornada ? `<b>Plan:</b> ${esc(jornada.labor)} <span>· inicio ${hora(jornada.inicio)}</span>` : "Sin plan registrado para hoy."}</p>
        ${labores.length ? `<table class="bit-tabla"><thead><tr><th>Labor</th><th>Inicio</th><th>Término</th><th>Duración</th></tr></thead><tbody>
          ${labores.map((l) => `<tr><td>${esc(l.labor)}${l.punto_id ? `<small>${esc(l.punto_id)}</small>` : ""}</td><td>${hora(l.inicio)}</td><td>${l.fin ? hora(l.fin) : "—"}</td><td>${l.fin ? duracion(l.duracion_s) : "en curso"}</td></tr>`).join("")}
          </tbody></table><p class="nota">Tiempo total: <b>${duracion(total)}</b></p>`
          : `<p class="nota">Aún no hay labores registradas hoy.</p>`}
        <button class="btn borde" id="${jornada ? "bitCsv" : "bitAbrirDia"}">${jornada ? "Exportar bitácora (CSV)" : "Registrar plan del día"}</button>
      </section>`;
    const on = (s, f) => { const b = contenedor.querySelector(s); if (b) b.onclick = f; };
    on("#bitAbrirDia", () => bienvenida(true));
    on("#bitCsv", exportarCsv);
  }

  /** Botón de labor en la ficha del punto: «Inicio de labor» o, si hay una en curso, «Término de labor». */
  async function botonPunto(el, puntoId) {
    if (!el) return;
    const l = await activa();
    el.innerHTML = l
      ? `<button type="button" class="labor-btn activa" id="bitPuntoBtn"><span class="bit-punto" aria-hidden="true"></span>
          <span class="labor-txt"><b>Término de labor</b><small>${esc(l.labor)}${l.punto_id ? " · " + esc(l.punto_id) : ""} · inicio ${hora(l.inicio)}</small></span></button>`
      : `<button type="button" class="labor-btn" id="bitPuntoBtn"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm0 18a8 8 0 1 1 0-16 8 8 0 0 1 0 16zm.5-13H11v6l5.2 3.2.8-1.3-4.5-2.7z"/></svg>
          <span class="labor-txt"><b>Inicio de labor</b><small>Registra la labor y el tiempo en este punto</small></span></button>`;
    el.querySelector("#bitPuntoBtn").onclick = () => (l ? finalizarLabor() : preguntarLabor(puntoId));
  }

  async function exportarCsv() {
    const ls = (await todas()).sort((a, b) => a.inicio.localeCompare(b.inicio));
    if (!ls.length) { cfg.toast("Aún no hay labores registradas"); return; }
    const cols = ["id", "tipo", "ingenio", "punto_id", "labor", "nota", "meta_puntos", "inicio", "fin", "duracion_min", "observacion_cierre", "lat", "lon", "responsable"];
    const filas = ls.map((l) => [l.id, l.tipo, l.ingenio, l.punto_id, l.labor, l.nota, l.meta_puntos, l.inicio, l.fin,
      l.duracion_s === null || l.duracion_s === undefined ? "" : (l.duracion_s / 60).toFixed(1), l.observacion_cierre, l.lat, l.lon, l.responsable]);
    const csv = [cols].concat(filas).map((f) => f.map((v) => `"${String(v ?? "").replace(/"/g, '""')}"`).join(",")).join("\r\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" }));
    a.download = `bitacora_labores_${cfg.ing.toLowerCase()}_${hoyClave()}.csv`; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  global.Bitacora = {
    async iniciar(opciones) {
      cfg = Object.assign(cfg, opciones || {});
      try { await pintarCronometro(); } catch (e) { console.warn("Bitácora:", e.message || e); }
      setTimeout(() => { try { bienvenida(false); } catch (e) { console.warn("Bitácora:", e); } }, 700);
      document.addEventListener("visibilitychange", () => { if (!document.hidden) { pintarCronometro(); bienvenida(false); } });
    },
    preguntarLabor, finalizarLabor, pintarResumen, bienvenida, botonPunto,
    activa,
  };
})(window);
