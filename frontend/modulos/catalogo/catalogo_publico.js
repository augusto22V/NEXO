(function () {
  "use strict";

  const API = "/api/catalogo/publico";
  const DISPONIBILIDAD = {
    DISPONIBLE: { clase: "ok", icono: "fa-circle-check", texto: "Disponible" },
    POCAS_UNIDADES: { clase: "warn", icono: "fa-hourglass-half", texto: "Últimas unidades" },
    SIN_STOCK: { clase: "off", icono: "fa-circle-question", texto: "Sin stock · consultá" }
  };

  const state = {
    slug: "",
    data: null,
    filtro: "",
    categoria: "todas",
    orden: "recomendado",
    precioMin: 0,
    precioMax: 0,
    soloDisponibles: false,
    carrito: [],
    tipo: "PEDIDO",
    enviando: false
  };

  /* ------------------------- utilidades ------------------------- */
  const $ = (id) => document.getElementById(id);

  function esc(value) {
    return String(value ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function safeUrl(url) {
    const txt = String(url || "").trim();
    if (!txt) return "";
    if (txt.startsWith("/") && !txt.startsWith("//")) return txt;
    if (/^https:\/\//i.test(txt)) return txt;
    return "";
  }

  function gs(value) {
    const n = Number(value || 0);
    return `Gs ${n.toLocaleString("es-PY", { maximumFractionDigits: 0 })}`;
  }

  function normalizar(texto) {
    return String(texto || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  }

  function toast(msg) {
    const el = $("toast");
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(toast._t);
    toast._t = setTimeout(() => { el.hidden = true; }, 2200);
  }

  function storageKey() { return `catalogo_carrito_${state.slug}`; }

  function guardarCarrito() {
    try { localStorage.setItem(storageKey(), JSON.stringify(state.carrito)); } catch (_) { /* sin almacenamiento */ }
  }

  function cargarCarrito() {
    try {
      const raw = JSON.parse(localStorage.getItem(storageKey()) || "[]");
      return Array.isArray(raw) ? raw : [];
    } catch (_) {
      return [];
    }
  }

  function precioHtml(precio, precioTexto) {
    if (!state.data.config.mostrar_precios) return `<span class="cp-price muted">Consultar precio</span>`;
    if (precio != null && Number(precio) > 0) {
      return `<span class="cp-price">${precioTexto ? `<small style="font-weight:500;font-size:12px">${esc(precioTexto)} </small>` : ""}${gs(precio)}</span>`;
    }
    return `<span class="cp-price muted">${esc(precioTexto || "Consultar precio")}</span>`;
  }

  function badgeHtml(disp) {
    const d = DISPONIBILIDAD[disp] || DISPONIBILIDAD.DISPONIBLE;
    return `<span class="cp-badge ${d.clase}"><i class="fa-solid ${d.icono}"></i>${d.texto}</span>`;
  }

  /* ------------------------- datos ------------------------- */
  function buscarItem(clase, id) {
    const data = state.data;
    if (clase === "servicio") return data.servicios.find((s) => s.clase === "servicio" && s.id === id);
    return data.productos.find((p) => p.id === id) || data.servicios.find((s) => s.clase === "producto" && s.id === id);
  }

  /** Filtros extra: precio y disponibilidad. */
  function pasaFiltrosExtra(item) {
    const precio = Number(item.precio || 0);
    if ((state.precioMin || state.precioMax) && precio <= 0) return false;
    if (state.precioMin && precio < state.precioMin) return false;
    if (state.precioMax && precio > state.precioMax) return false;
    if (state.soloDisponibles && item.disponibilidad === "SIN_STOCK") return false;
    return true;
  }

  function hayFiltrosExtra() {
    return state.orden !== "recomendado" || state.precioMin > 0 || state.precioMax > 0 || state.soloDisponibles;
  }

  function ordenar(items) {
    const precio = (x) => Number(x.precio || 0);
    const lista = [...items];
    if (state.orden === "menor") lista.sort((a, b) => (precio(a) || Infinity) - (precio(b) || Infinity));
    else if (state.orden === "mayor") lista.sort((a, b) => precio(b) - precio(a));
    else if (state.orden === "nombre") lista.sort((a, b) => String(a.nombre).localeCompare(String(b.nombre), "es"));
    return lista;
  }

  function productosFiltrados() {
    const q = normalizar(state.filtro);
    return state.data.productos.filter((p) => {
      if (state.categoria !== "todas" && state.categoria !== "servicios" && String(p.categoria_id) !== state.categoria) return false;
      if (state.categoria === "servicios") return false;
      if (!pasaFiltrosExtra(p)) return false;
      if (!q) return true;
      return normalizar(`${p.nombre} ${p.descripcion} ${p.categoria_nombre} ${p.codigo}`).includes(q);
    });
  }

  function serviciosFiltrados() {
    if (state.categoria !== "todas" && state.categoria !== "servicios") return [];
    const q = normalizar(state.filtro);
    return state.data.servicios.filter((s) => pasaFiltrosExtra(s) && (!q || normalizar(`${s.nombre} ${s.descripcion}`).includes(q)));
  }

  /* ------------------------- render ------------------------- */
  // Un producto esta en oferta cuando en el sistema su nombre o su descripcion dice "OFERTA".
  const esOferta = (item) => /\boferta\b/.test(normalizar(`${item.nombre || ""} ${item.descripcion || ""}`));
  const sinPalabraOferta = (texto) => String(texto || "").replace(/^\s*oferta\b[\s:.!¡\-]*/i, "").trim();
  const SERVICIO_TECNICO = /\b(pc|computador|computadora|notebook|laptop|bios|pasta termica|formateo|windows|office|tecnic|reparacion)/;
  const TAG_CORTO = { DISPONIBLE: "Disponible", POCAS_UNIDADES: "Últimas", SIN_STOCK: "Consultar" };

  function iconoCategoria(nombre) {
    const n = normalizar(nombre);
    const mapa = [
      [/arte|manualid/, "fa-palette"], [/boligraf|pluma|lapicer/, "fa-pen"], [/borrador|corrector/, "fa-eraser"],
      [/carpeta|archivo|sobre/, "fa-folder-open"], [/cartulina|papel|hoja/, "fa-file-lines"], [/cuaderno|libro/, "fa-book"],
      [/lapi|ecolapi/, "fa-pencil"], [/marcador|resaltador/, "fa-highlighter"], [/mochila|accesorio|cartuchera/, "fa-bag-shopping"],
      [/util|oficina|escolar/, "fa-ruler"], [/impresi|fotocop|servicio/, "fa-print"]
    ];
    const hit = mapa.find(([re]) => re.test(n));
    return hit ? hit[1] : "fa-tag";
  }

  function telefonoLindo(numero) {
    const d = String(numero || "").replace(/\D/g, "");
    if (d.startsWith("595") && d.length >= 11) {
      const local = `0${d.slice(3)}`;
      return `${local.slice(0, 4)} ${local.slice(4, 7)} ${local.slice(7)}`.trim();
    }
    return d;
  }

  function renderShell() {
    const c = state.data.config;
    document.title = `${c.nombre_publico} · Catálogo`;
    if (c.color) {
      document.documentElement.style.setProperty("--cp-primary", c.color);
      document.documentElement.style.setProperty("--cp-primary-soft", `${c.color}1F`);
      const meta = document.querySelector('meta[name="theme-color"]');
      if (meta) meta.setAttribute("content", "#0B0D12");
    }

    const waUrl = c.whatsapp
      ? `https://wa.me/${encodeURIComponent(c.whatsapp)}?text=${encodeURIComponent(`¡Hola ${c.nombre_publico || ""}! Vi su catálogo online y quería hacer una consulta.`)}`
      : "";
    const logo = safeUrl(c.logo);
    if (logo) {
      const fav = document.getElementById("favicon");
      if (fav) fav.href = logo;
      const touch = document.getElementById("touchIcon");
      if (touch) touch.href = logo;
    }
    const mapa = c.direccion ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(c.direccion)}` : "";

    const datos = [];
    if (waUrl) datos.push(`<a class="cp-info" href="${esc(waUrl)}" target="_blank" rel="noopener"><strong><i class="fa-brands fa-whatsapp"></i> ${esc(telefonoLindo(c.whatsapp))}</strong><small>Consultas y pedidos</small></a>`);
    datos.push(c.horario
      ? `<div class="cp-info"><strong><i class="fa-regular fa-clock"></i> ${esc(c.horario)}</strong><small>Horario</small></div>`
      : `<div class="cp-info cp-info-opt"><strong><i class="fa-solid fa-bolt"></i> Respuesta rápida</strong><small>Te confirmamos por WhatsApp</small></div>`);
    datos.push(mapa
      ? `<a class="cp-info" href="${esc(mapa)}" target="_blank" rel="noopener"><strong><i class="fa-solid fa-location-dot"></i> Ver en mapa</strong><small>${esc(c.direccion)}</small></a>`
      : `<button type="button" class="cp-info" id="compartirInfo"><strong><i class="fa-solid fa-share-nodes"></i> Compartir</strong><small>Enviá el catálogo</small></button>`);

    $("app").innerHTML = `
      <header class="cp-hero">
        <div class="cp-hero-inner">
          ${logo ? `<img class="cp-logo" src="${esc(logo)}" alt="" onerror="this.remove()">` : ""}
          <div class="cp-hero-text">
            <div class="cp-hero-title">
              <h1>${esc(c.nombre_publico)}</h1>
              ${waUrl ? `<a class="cp-round-btn wa" href="${esc(waUrl)}" target="_blank" rel="noopener" aria-label="WhatsApp"><i class="fa-brands fa-whatsapp"></i></a>` : ""}
              <button type="button" class="cp-round-btn" id="compartirBtn" aria-label="Compartir"><i class="fa-solid fa-share-nodes"></i></button>
            </div>
            <p>${esc(c.mensaje || "Mirá nuestros productos y servicios. Consultá disponibilidad o hacé tu pedido por WhatsApp.")}</p>
          </div>
        </div>
      </header>

      <div class="cp-infobar"><div class="cp-infobar-inner">${datos.join("")}</div></div>

      <div class="cp-layout">
      <aside class="cp-side"><div class="cp-side-inner">
      <div class="cp-catbar">
        <div class="cp-catbar-inner">
          <button type="button" class="cp-cat-toggle" id="catToggle" aria-expanded="true" aria-controls="chips">
            <span><i class="fa-solid fa-layer-group"></i> Categorías <b id="catActual"></b></span>
            <span class="cp-cat-toggle-txt"><span id="catToggleTxt">Ocultar</span> <i class="fa-solid fa-chevron-up"></i></span>
          </button>
          <div class="cp-chips-wrap" id="chipsWrap">
            <button type="button" class="cp-chips-arrow izq" id="chipsIzq" aria-label="Ver categorías anteriores" tabindex="-1"><i class="fa-solid fa-chevron-left"></i></button>
            <nav class="cp-chips" id="chips" aria-label="Categorías"></nav>
            <button type="button" class="cp-chips-arrow der" id="chipsDer" aria-label="Ver más categorías" tabindex="-1"><i class="fa-solid fa-chevron-right"></i></button>
          </div>
        </div>
      </div>

      <div class="cp-filters" id="filtrosPanel" hidden>
        <label class="cp-filter-field cp-filter-cat">
          <span>Categoría</span>
          <select id="fCategoria"></select>
        </label>
        <label class="cp-filter-field">
          <span>Ordenar por</span>
          <select id="fOrden">
            <option value="recomendado">Recomendado</option>
            ${c.mostrar_precios ? `<option value="menor">Menor precio</option><option value="mayor">Mayor precio</option>` : ""}
            <option value="nombre">Nombre (A-Z)</option>
          </select>
        </label>
        ${c.mostrar_precios ? `
        <div class="cp-filter-field">
          <span>Precio (Gs)</span>
          <div class="cp-filter-range">
            <input id="fMin" type="number" inputmode="numeric" min="0" step="500" placeholder="Desde">
            <input id="fMax" type="number" inputmode="numeric" min="0" step="500" placeholder="Hasta">
          </div>
        </div>` : ""}
        <label class="cp-filter-check">
          <input id="fDisp" type="checkbox"> <span>Solo disponibles</span>
        </label>
        <button type="button" class="cp-filter-clear" id="fLimpiar"><i class="fa-solid fa-rotate-left"></i> Limpiar</button>
      </div>
      </div></aside>

      <div class="cp-maincol">
      <div class="cp-searchrow">
        <label class="cp-search">
          <i class="fa-solid fa-magnifying-glass"></i>
          <input id="buscar" type="search" placeholder="Buscar productos o servicios…" autocomplete="off" aria-label="Buscar">
        </label>
        <button type="button" class="cp-filter-btn" id="filtrosBtn" aria-expanded="false" aria-controls="filtrosPanel">
          <i class="fa-solid fa-sliders"></i><span>Filtros</span><b class="cp-filter-count" id="filtrosCount" hidden></b>
        </button>
      </div>
      <main class="cp-main" id="contenido"></main>
      </div>
      </div>

      <footer class="cp-footer">
        <div class="cp-footer-inner">
          <div class="cp-foot-brand">
            <div class="cp-foot-brand-top">
              ${logo ? `<img src="${esc(logo)}" alt="" onerror="this.remove()">` : ""}
              <strong>${esc(c.nombre_publico)}</strong>
            </div>
            <p>${esc(c.mensaje || "Librería y papelería. Mirá nuestros productos y servicios, y hacé tu pedido por WhatsApp.")}</p>
            ${waUrl ? `<a class="cp-foot-wa" href="${esc(waUrl)}" target="_blank" rel="noopener"><i class="fa-brands fa-whatsapp"></i> Escribinos</a>` : ""}
          </div>
          <div class="cp-foot-col">
            <h3>Contacto</h3>
            <ul>
              ${c.whatsapp ? `<li><i class="fa-brands fa-whatsapp"></i><a href="${esc(waUrl)}" target="_blank" rel="noopener">${esc(telefonoLindo(c.whatsapp))}</a></li>` : ""}
              ${c.horario ? `<li><i class="fa-regular fa-clock"></i><span>${esc(c.horario)}</span></li>` : ""}
              ${c.direccion ? `<li><i class="fa-solid fa-location-dot"></i><a href="${esc(mapa)}" target="_blank" rel="noopener">${esc(c.direccion)}</a></li>` : ""}
              <li><i class="fa-solid fa-share-nodes"></i><button type="button" class="cp-foot-link" data-foot-share="1">Compartir catálogo</button></li>
            </ul>
          </div>
          <div class="cp-foot-col cp-foot-cats">
            <h3>Categorías</h3>
            <ul>
              ${state.data.categorias.map((cat) => `<li><button type="button" class="cp-foot-link" data-foot-cat="${esc(String(cat.id))}">${esc(cat.nombre)}</button></li>`).join("")}
              ${state.data.servicios.length ? `<li><button type="button" class="cp-foot-link" data-foot-cat="servicios">Impresiones y servicios</button></li>` : ""}
            </ul>
          </div>
        </div>
        <div class="cp-foot-bottom">
          <div class="cp-foot-bottom-inner">
            <span><i class="fa-solid fa-shield-halved"></i> © ${new Date().getFullYear()} ${esc(c.nombre_publico)}. Todos los derechos reservados.</span>
            <span>Precios y disponibilidad sujetos a confirmación por WhatsApp.</span>
          </div>
        </div>
      </footer>
    `;

    $("buscar").addEventListener("input", (e) => {
      state.filtro = e.target.value;
      renderContenido();
    });
    $("compartirBtn").addEventListener("click", compartir);
    montarFiltros();
    document.querySelectorAll("[data-foot-cat]").forEach((btn) => btn.addEventListener("click", () => {
      state.categoria = btn.dataset.footCat;
      renderChips();
      renderContenido();
      const cont = $("contenido");
      if (cont) window.scrollTo({ top: Math.max(0, cont.getBoundingClientRect().top + window.scrollY - 140), behavior: "smooth" });
    }));
    const footShare = document.querySelector("[data-foot-share]");
    if (footShare) footShare.addEventListener("click", compartir);
    if ($("compartirInfo")) $("compartirInfo").addEventListener("click", compartir);
    $("catToggle").addEventListener("click", () => {
      const cerrada = !document.querySelector(".cp-catbar").classList.contains("cerrada");
      ponerCategoriasOcultas(cerrada);
      try { localStorage.setItem("catalogo_cat_oculta", cerrada ? "1" : "0"); } catch (_) { /* nada */ }
    });
    let oculta = false;
    try { oculta = localStorage.getItem("catalogo_cat_oculta") === "1"; } catch (_) { /* nada */ }
    ponerCategoriasOcultas(oculta);
    montarDeslizarChips();
    renderChips();
    renderContenido();
  }

  function montarFiltros() {
    const panel = $("filtrosPanel");
    $("filtrosBtn").addEventListener("click", () => {
      panel.hidden = !panel.hidden;
      $("filtrosBtn").setAttribute("aria-expanded", String(!panel.hidden));
      $("filtrosBtn").classList.toggle("open", !panel.hidden);
    });
    const leerNumero = (id) => { const el = $(id); return el ? Math.max(0, Number(el.value) || 0) : 0; };
    const aplicar = () => {
      state.categoria = $("fCategoria").value;
      state.orden = $("fOrden").value;
      state.precioMin = leerNumero("fMin");
      state.precioMax = leerNumero("fMax");
      state.soloDisponibles = $("fDisp").checked;
      renderChips();
      renderContenido();
    };
    ["fCategoria", "fOrden", "fDisp"].forEach((id) => $(id).addEventListener("change", aplicar));
    ["fMin", "fMax"].forEach((id) => { if ($(id)) $(id).addEventListener("input", aplicar); });
    $("fLimpiar").addEventListener("click", () => {
      $("fCategoria").value = "todas";
      $("fOrden").value = "recomendado";
      if ($("fMin")) $("fMin").value = "";
      if ($("fMax")) $("fMax").value = "";
      $("fDisp").checked = false;
      aplicar();
    });
  }

  /** Mantiene el panel de filtros igual a lo elegido en los botones de categoria. */
  function sincronizarFiltros() {
    const sel = $("fCategoria");
    if (!sel) return;
    const data = state.data;
    const opciones = [`<option value="todas">Todas</option>`]
      .concat(data.categorias.map((cat) => `<option value="${esc(String(cat.id))}">${esc(cat.nombre)}</option>`));
    if (data.servicios.length) opciones.push(`<option value="servicios">Impresiones y servicios</option>`);
    if (sel.options.length !== opciones.length) sel.innerHTML = opciones.join("");
    sel.value = state.categoria;
    const activos = (state.categoria !== "todas" ? 1 : 0) + (state.orden !== "recomendado" ? 1 : 0)
      + (state.precioMin || state.precioMax ? 1 : 0) + (state.soloDisponibles ? 1 : 0);
    $("filtrosCount").hidden = !activos;
    $("filtrosCount").textContent = activos || "";
  }

  function ponerCategoriasOcultas(cerrada) {
    document.querySelector(".cp-catbar").classList.toggle("cerrada", cerrada);
    $("catToggle").setAttribute("aria-expanded", String(!cerrada));
    $("catToggleTxt").textContent = cerrada ? "Mostrar" : "Ocultar";
  }

  /** En celular las categorias se deslizan con el dedo; las flechas avisan que hay mas y tambien sirven para moverlas. */
  function actualizarFlechasChips() {
    const nav = $("chips");
    const wrap = $("chipsWrap");
    if (!nav || !wrap) return;
    const max = nav.scrollWidth - nav.clientWidth;
    wrap.classList.toggle("hay-izq", nav.scrollLeft > 4);
    wrap.classList.toggle("hay-der", max > 4 && nav.scrollLeft < max - 4);
  }

  function montarDeslizarChips() {
    const nav = $("chips");
    const mover = (dir) => nav.scrollBy({ left: dir * Math.max(120, nav.clientWidth * 0.7), behavior: "smooth" });
    $("chipsIzq").addEventListener("click", () => mover(-1));
    $("chipsDer").addEventListener("click", () => mover(1));
    nav.addEventListener("scroll", actualizarFlechasChips, { passive: true });
    window.addEventListener("resize", actualizarFlechasChips);
    montarAutoChips(nav);
  }

  /**
   * En celular la fila de categorias se mueve sola despacio. Se frena cuando la persona
   * la toca o desliza y vuelve a moverse a los pocos segundos. Al llegar al final, vuelve al inicio.
   */
  function montarAutoChips(nav) {
    const celular = window.matchMedia("(max-width: 759px)");
    const sinMovimiento = window.matchMedia("(prefers-reduced-motion: reduce)");
    const VELOCIDAD = 28; // pixeles por segundo
    let pausaHasta = performance.now() + 1500;
    let pos = nav.scrollLeft;
    let ultimo = 0;
    const pausar = (ms) => { pausaHasta = performance.now() + ms; };
    ["touchstart", "pointerdown", "wheel", "focusin"].forEach((ev) =>
      nav.addEventListener(ev, () => pausar(5000), { passive: true }));
    ["touchmove", "pointermove"].forEach((ev) =>
      nav.addEventListener(ev, () => pausar(5000), { passive: true }));
    $("chipsWrap").querySelectorAll(".cp-chips-arrow").forEach((b) => b.addEventListener("click", () => pausar(5000)));
    nav.addEventListener("click", () => pausar(6000));
    $("catToggle").addEventListener("click", () => pausar(1500));

    function paso(t) {
      const dt = ultimo ? Math.min(t - ultimo, 100) / 1000 : 0;
      ultimo = t;
      const max = nav.scrollWidth - nav.clientWidth;
      const activo = celular.matches && !sinMovimiento.matches && !document.hidden && max > 4
        && !document.querySelector(".cp-catbar.cerrada");
      nav.classList.toggle("auto", activo && t >= pausaHasta);
      if (!activo || t < pausaHasta) {
        pos = nav.scrollLeft;
      } else if (pos >= max - 1) {
        // Llego al final: espera un poco y vuelve al inicio.
        pausar(2000);
        nav.scrollTo({ left: 0, behavior: "smooth" });
        pos = 0;
        setTimeout(() => { pausaHasta = Math.max(pausaHasta, performance.now() + 1200); }, 600);
      } else {
        if (Math.abs(nav.scrollLeft - pos) > 2) pos = nav.scrollLeft;
        pos = Math.min(max, pos + VELOCIDAD * dt);
        nav.scrollLeft = pos;
      }
      requestAnimationFrame(paso);
    }
    requestAnimationFrame(paso);
  }

  function renderChips() {
    const data = state.data;
    const chip = (cat, nombre, icono, extra = "") =>
      `<button type="button" class="cp-chip ${state.categoria === cat ? "active" : ""}" data-cat="${esc(cat)}"><span class="cp-chip-ico"><i class="fa-solid ${icono}"></i></span>${esc(nombre)}${extra}</button>`;
    const chips = [chip("todas", "Todo", "fa-border-all")];
    data.categorias.forEach((cat) => chips.push(chip(String(cat.id), cat.nombre, iconoCategoria(cat.nombre))));
    if (data.servicios.length) chips.push(chip("servicios", "Impresiones y servicios", "fa-print"));
    const scrollPrevio = $("chips").scrollLeft;
    $("chips").innerHTML = chips.join("");
    $("chips").scrollLeft = scrollPrevio;
    actualizarFlechasChips();
    const activo = $("chips").querySelector(".cp-chip.active");
    $("catActual").textContent = activo ? "· " + activo.textContent.trim() : "";
    sincronizarFiltros();
    $("chips").querySelectorAll("[data-cat]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.categoria = btn.dataset.cat;
        renderChips();
        renderContenido();
        const cont = $("contenido");
        if (cont) window.scrollTo({ top: Math.max(0, cont.offsetTop - 140), behavior: "smooth" });
        const activo = $("chips").querySelector(".cp-chip.active");
        if (activo) activo.scrollIntoView({ inline: "center", block: "nearest", behavior: "smooth" });
      });
    });
  }

  /** Tarjeta unica para productos y servicios. */
  function cardItem(item, clase) {
    const img = safeUrl(item.imagen || item.imagen_url);
    const ver = `${clase}:${item.id}`;
    const ph = SERVICIO_TECNICO.test(normalizar(item.nombre)) && (clase === "servicio" || item.es_servicio)
      ? "fa-screwdriver-wrench"
      : clase === "servicio" || item.es_servicio || !item.categoria_nombre || /impresi|fotocop|servicio/i.test(item.categoria_nombre || "")
      ? "fa-print" : iconoCategoria(item.categoria_nombre);
    const media = img
      ? `<img class="cp-card-img" src="${esc(img)}" alt="" loading="lazy" onerror="this.outerHTML='<div class=&quot;cp-card-ph&quot;><i class=&quot;fa-solid ${ph}&quot;></i></div>'">`
      : `<div class="cp-card-ph"><i class="fa-solid ${ph}"></i></div>`;
    const d = item.disponibilidad ? (DISPONIBILIDAD[item.disponibilidad] || DISPONIBILIDAD.DISPONIBLE) : null;
    const oferta = esOferta(item);
    const nombre = oferta ? sinPalabraOferta(item.nombre) || item.nombre : item.nombre;
    const desc = oferta ? sinPalabraOferta(item.descripcion) : item.descripcion;
    return `
      <article class="cp-card${oferta ? " is-oferta" : ""}">
        <div class="cp-card-media">
          <button type="button" data-ver="${ver}" class="cp-card-media-btn" aria-label="Ver ${esc(item.nombre)}">${media}</button>
          <button type="button" data-ver="${ver}" class="cp-zoom" aria-label="Ver grande"><i class="fa-solid fa-magnifying-glass-plus"></i></button>
          ${d ? `<span class="cp-tag ${d.clase}"><i class="fa-solid ${d.icono}"></i>${TAG_CORTO[item.disponibilidad] || d.texto}</span>` : ""}
        </div>
        <div class="cp-card-body">
          ${oferta ? `<div class="cp-oferta"><i class="fa-solid fa-fire"></i>OFERTA</div>` : ""}
          <h3 class="cp-card-name">${esc(nombre)}</h3>
          ${desc ? `<p class="cp-card-desc">${esc(desc)}</p>` : ""}
          <button type="button" class="cp-more" data-ver="${ver}">Ver más</button>
          <div class="cp-card-foot">
            ${precioHtml(item.precio, item.precio_texto)}
            <div class="cp-card-actions">
              <button type="button" class="cp-icon-btn soft" data-consultar="${ver}" title="Preguntar disponibilidad" aria-label="Preguntar disponibilidad"><i class="fa-regular fa-comment-dots"></i></button>
              <button type="button" class="cp-icon-btn" data-agregar="${ver}" title="Agregar al pedido" aria-label="Agregar al pedido"><i class="fa-solid fa-plus"></i></button>
            </div>
          </div>
        </div>
      </article>`;
  }

  function seccion(id, titulo, icono, items) {
    return `
      <section class="cp-section" id="${id}">
        <div class="cp-section-head"><h2><i class="fa-solid ${icono}"></i>${esc(titulo)}</h2><span>${items.length} ${/^servicio/.test(id) ? (items.length === 1 ? "servicio" : "servicios") : (items.length === 1 ? "producto" : "productos")}</span></div>
        <div class="cp-grid">${items.join("")}</div>
      </section>`;
  }

  function renderContenido() {
    const cont = $("contenido");
    const productos = productosFiltrados();
    const servicios = serviciosFiltrados();
    const grupos = new Map();

    productos.forEach((p) => {
      const key = p.categoria_id || 0;
      if (!grupos.has(key)) grupos.set(key, { nombre: p.categoria_nombre, items: [] });
      grupos.get(key).items.push(p);
    });

    let html = "";
    if (state.orden !== "recomendado" && productos.length + servicios.length) {
      // Ordenado: una sola lista con todo lo que coincide.
      const todos = ordenar([...productos.map((p) => ({ item: p, clase: "producto", nombre: p.nombre, precio: p.precio })),
        ...servicios.map((s) => ({ item: s, clase: s.clase, nombre: s.nombre, precio: s.precio }))]);
      const titulo = { menor: "Menor precio primero", mayor: "Mayor precio primero", nombre: "Ordenado de la A a la Z" }[state.orden];
      html = seccion("resultados", titulo, "fa-arrow-down-wide-short", todos.map((x) => cardItem(x.item, x.clase)));
    } else {
      // Las ofertas se repiten arriba de todo para que se vean primero.
      const ofertas = productos.filter(esOferta);
      if (ofertas.length && state.categoria === "todas" && !state.filtro) {
        html += seccion("ofertas", "Ofertas", "fa-fire", ofertas.map((p) => cardItem(p, "producto")));
      }
      grupos.forEach((g, key) => {
        html += seccion(`cat-${key}`, g.nombre || "Otros", iconoCategoria(g.nombre), g.items.map((p) => cardItem(p, "producto")));
      });
      if (servicios.length) {
        // Servicio tecnico de computadoras va en su propio bloque; el resto (impresiones, fotocopias...) en otro.
        const esTecnico = (x) => SERVICIO_TECNICO.test(normalizar(x.nombre));
        const tecnicos = servicios.filter(esTecnico);
        const otros = servicios.filter((x) => !esTecnico(x));
        if (otros.length) html += seccion("servicios", "Impresiones y servicios", "fa-print", otros.map((x) => cardItem(x, x.clase)));
        if (tecnicos.length) html += seccion("servicio-tecnico", "Servicio técnico de computadoras", "fa-screwdriver-wrench", tecnicos.map((x) => cardItem(x, x.clase)));
      }
    }

    if (!html) {
      html = hayFiltrosExtra()
        ? `<div class="cp-no-results"><i class="fa-solid fa-sliders" style="font-size:28px"></i><p>No hay productos con esos filtros.<br><button type="button" class="cp-link-btn" data-limpiar-filtros="1">Limpiar filtros</button></p></div>`
        : state.filtro
        ? `<div class="cp-no-results"><i class="fa-solid fa-magnifying-glass" style="font-size:28px"></i><p>No encontramos “${esc(state.filtro)}”.<br>¿No está lo que buscás? <button type="button" class="cp-link-btn" data-consulta-libre="1">Preguntanos</button></p></div>`
        : `<div class="cp-no-results"><p>Todavía no hay productos cargados en el catálogo.</p></div>`;
    } else if (state.categoria === "todas" && !state.filtro && !hayFiltrosExtra()) {
      html = `<p class="cp-note"><i class="fa-solid fa-circle-info"></i><span>Elegí lo que necesitás y mandanos tu pedido, o tocá <i class="fa-regular fa-comment-dots"></i> para preguntar si hay disponible. Te respondemos por WhatsApp.</span></p>` + html;
    }

    cont.innerHTML = html;
    const limpiar = cont.querySelector("[data-limpiar-filtros]");
    if (limpiar) limpiar.addEventListener("click", () => $("fLimpiar").click());
  }

  /* ------------------------- detalle ------------------------- */
  function abrirDetalle(clase, id) {
    const p = buscarItem(clase, id);
    if (!p) return;
    const img = safeUrl(p.imagen || p.imagen_url);
    let cantidad = 1;
    $("detalleContenido").innerHTML = `
      <div class="cp-detail">
        ${img ? `<img class="cp-detail-img" src="${esc(img)}" alt="">` : ""}
        <div class="cp-detail-cat">${esc(p.categoria_nombre || "Servicio")}</div>
        ${esOferta(p) ? `<div class="cp-oferta grande"><i class="fa-solid fa-fire"></i>OFERTA</div>` : ""}
        <h2 id="detalleNombre">${esc(esOferta(p) ? sinPalabraOferta(p.nombre) || p.nombre : p.nombre)}</h2>
        <div class="cp-detail-row">
          ${precioHtml(p.precio, p.precio_texto)}
          ${p.disponibilidad ? badgeHtml(p.disponibilidad) : ""}
        </div>
        ${(esOferta(p) ? sinPalabraOferta(p.descripcion) : p.descripcion) ? `<p class="cp-detail-desc">${esc(esOferta(p) ? sinPalabraOferta(p.descripcion) : p.descripcion)}</p>` : ""}
        ${p.codigo ? `<div class="cp-detail-meta">Código: ${esc(p.codigo)}</div>` : ""}
        <div class="cp-actions">
          <div class="cp-detail-row">
            <span style="font-weight:600">Cantidad</span>
            <div class="cp-qty">
              <button type="button" id="detMenos" aria-label="Menos"><i class="fa-solid fa-minus"></i></button>
              <span id="detCant">1</span>
              <button type="button" id="detMas" aria-label="Más"><i class="fa-solid fa-plus"></i></button>
            </div>
          </div>
          <button type="button" class="cp-btn" id="detAgregar"><i class="fa-solid fa-basket-shopping"></i>Agregar al pedido</button>
          <button type="button" class="cp-btn secondary" id="detConsultar"><i class="fa-regular fa-comment-dots"></i>Preguntar si hay disponible</button>
        </div>
      </div>`;
    const actualizar = () => { $("detCant").textContent = cantidad; };
    $("detMenos").onclick = () => { cantidad = Math.max(1, cantidad - 1); actualizar(); };
    $("detMas").onclick = () => { cantidad = Math.min(999, cantidad + 1); actualizar(); };
    $("detAgregar").onclick = () => { agregar(clase, id, cantidad); cerrar("detalle"); };
    $("detConsultar").onclick = () => { cerrar("detalle", true); consultar(clase, id, cantidad); };
    abrir("detalle");
  }

  /* ------------------------- carrito ------------------------- */
  function agregar(clase, id, cantidad = 1, silencioso = false) {
    const item = buscarItem(clase, id);
    if (!item) return;
    const existente = state.carrito.find((c) => c.clase === clase && c.id === id);
    if (existente) existente.cantidad = Math.min(999, existente.cantidad + cantidad);
    else state.carrito.push({ clase, id, cantidad });
    guardarCarrito();
    actualizarFab();
    if (!silencioso) toast(`Agregado: ${item.nombre}`);
  }

  function consultar(clase, id, cantidad = 1) {
    if (!state.carrito.some((c) => c.clase === clase && c.id === id)) agregar(clase, id, cantidad, true);
    state.tipo = "CONSULTA";
    abrirPedido();
  }

  function itemsCarrito() {
    return state.carrito
      .map((c) => ({ ...c, item: buscarItem(c.clase, c.id) }))
      .filter((c) => c.item);
  }

  function totalCarrito() {
    return itemsCarrito().reduce((acc, c) => acc + (Number(c.item.precio) || 0) * c.cantidad, 0);
  }

  function actualizarFab() {
    const items = itemsCarrito();
    const cantidad = items.reduce((acc, c) => acc + c.cantidad, 0);
    const btn = $("carritoBtn");
    btn.hidden = cantidad === 0;
    $("carritoCantidad").textContent = cantidad;
    const total = totalCarrito();
    $("carritoTexto").textContent = state.data.config.mostrar_precios && total > 0 ? `Ver pedido · ${gs(total)}` : "Ver pedido";
  }

  function abrirPedido() {
    renderPedido();
    abrir("pedido");
  }

  function renderPedido(error = "") {
    const items = itemsCarrito();
    const total = totalCarrito();
    const esConsulta = state.tipo === "CONSULTA";
    const mostrarPrecios = state.data.config.mostrar_precios;
    const guardado = (() => { try { return JSON.parse(localStorage.getItem("catalogo_cliente") || "{}"); } catch (_) { return {}; } })();

    $("pedidoContenido").innerHTML = `
      <div>
        <h2 id="pedidoTitulo">${esConsulta ? "Consultar disponibilidad" : "Tu pedido"}</h2>
        <p class="cp-sub">${esConsulta
          ? "Te avisamos si tenemos lo que buscás y el precio."
          : "Lo recibimos y te respondemos para confirmar disponibilidad, precio y entrega."}</p>
        <div class="cp-tipo" role="tablist">
          <button type="button" class="${!esConsulta ? "active" : ""}" data-tipo="PEDIDO"><i class="fa-solid fa-basket-shopping"></i> Hacer pedido</button>
          <button type="button" class="${esConsulta ? "active" : ""}" data-tipo="CONSULTA"><i class="fa-regular fa-comment-dots"></i> Solo consultar</button>
        </div>
        ${items.length ? `
          <ul class="cp-items">
            ${items.map((c, idx) => `
              <li class="cp-item">
                <div class="cp-item-info">
                  <strong>${esc(c.item.nombre)}</strong>
                  <small>${mostrarPrecios && Number(c.item.precio) > 0 ? `${gs(c.item.precio)} c/u` : "Precio a confirmar"}</small>
                </div>
                <div class="cp-qty">
                  <button type="button" data-menos="${idx}" aria-label="Menos"><i class="fa-solid fa-minus"></i></button>
                  <span>${c.cantidad}</span>
                  <button type="button" data-mas="${idx}" aria-label="Más"><i class="fa-solid fa-plus"></i></button>
                </div>
                <button type="button" class="cp-remove" data-quitar="${idx}" aria-label="Quitar"><i class="fa-regular fa-trash-can"></i></button>
              </li>`).join("")}
          </ul>
          ${mostrarPrecios && total > 0 ? `
            <div class="cp-total"><span>Total estimado</span><span>${gs(total)}</span></div>
            <p class="cp-total-note">El precio final se confirma al responderte.</p>` : ""}
        ` : `<p class="cp-empty-cart">${esConsulta ? "Podés escribir tu consulta abajo, aunque no hayas elegido productos." : "Todavía no agregaste productos."}</p>`}

        <form class="cp-form" id="pedidoForm" novalidate>
          <div class="cp-field">
            <label for="pNombre">Tu nombre</label>
            <input id="pNombre" name="nombre" required maxlength="160" autocomplete="name" value="${esc(guardado.nombre || "")}">
          </div>
          ${state.data.config.whatsapp ? "" : `<div class="cp-field">
            <label for="pTelefono">Tu teléfono / WhatsApp</label>
            <input id="pTelefono" name="telefono" required maxlength="40" inputmode="tel" autocomplete="tel" placeholder="Ej. 0981 123 456" value="${esc(guardado.telefono || "")}">
          </div>`}
          <div class="cp-field">
            <label for="pNota">${esConsulta ? "Tu consulta" : "Nota (opcional)"}</label>
            <textarea id="pNota" name="nota" rows="3" maxlength="1000" placeholder="${esConsulta ? "Ej. ¿Tienen este cuaderno en tapa dura?" : "Ej. Paso a retirar mañana a la tarde"}"></textarea>
          </div>
          <div class="cp-hp" aria-hidden="true"><label>No completar<input name="sitio_web" tabindex="-1" autocomplete="off"></label></div>
          ${error ? `<p class="cp-error">${esc(error)}</p>` : ""}
          <button type="submit" class="cp-btn${state.data.config.whatsapp ? " wa" : ""}" id="pedidoEnviar" ${state.enviando ? "disabled" : ""}>
            ${state.data.config.whatsapp
              ? `<i class="fa-brands fa-whatsapp"></i>${esConsulta ? "Consultar por WhatsApp" : "Enviar pedido por WhatsApp"}`
              : `<i class="fa-solid fa-paper-plane"></i>${state.enviando ? "Enviando…" : (esConsulta ? "Enviar consulta" : "Enviar pedido")}`}
          </button>
          ${state.data.config.whatsapp ? `<p class="cp-total-note">Se abre WhatsApp con tu pedido ya escrito. Solo tocá enviar.</p>` : ""}
        </form>
      </div>`;

    const cont = $("pedidoContenido");
    cont.querySelectorAll("[data-tipo]").forEach((b) => b.addEventListener("click", () => { state.tipo = b.dataset.tipo; renderPedido(); }));
    cont.querySelectorAll("[data-menos]").forEach((b) => b.addEventListener("click", () => cambiarCantidad(Number(b.dataset.menos), -1)));
    cont.querySelectorAll("[data-mas]").forEach((b) => b.addEventListener("click", () => cambiarCantidad(Number(b.dataset.mas), 1)));
    cont.querySelectorAll("[data-quitar]").forEach((b) => b.addEventListener("click", () => quitar(Number(b.dataset.quitar))));
    $("pedidoForm").addEventListener("submit", enviarPedido);
  }

  function cambiarCantidad(idx, delta) {
    const items = itemsCarrito();
    const c = items[idx];
    if (!c) return;
    const real = state.carrito.find((x) => x.clase === c.clase && x.id === c.id);
    real.cantidad = Math.max(1, Math.min(999, real.cantidad + delta));
    guardarCarrito();
    actualizarFab();
    conservarFormulario(renderPedido);
  }

  function quitar(idx) {
    const c = itemsCarrito()[idx];
    if (!c) return;
    state.carrito = state.carrito.filter((x) => !(x.clase === c.clase && x.id === c.id));
    guardarCarrito();
    actualizarFab();
    conservarFormulario(renderPedido);
  }

  function conservarFormulario(fn) {
    const nota = $("pNota")?.value || "";
    const nombre = $("pNombre")?.value;
    const tel = $("pTelefono")?.value;
    fn();
    if ($("pNota")) $("pNota").value = nota;
    if (nombre !== undefined && $("pNombre")) $("pNombre").value = nombre;
    if (tel !== undefined && $("pTelefono")) $("pTelefono").value = tel;
  }

  async function enviarPedido(event) {
    event.preventDefault();
    if (state.enviando) return;
    const form = event.target;
    const nombre = form.nombre.value.trim();
    const telefono = form.telefono ? form.telefono.value.trim() : "";
    const nota = form.nota.value.trim();
    const items = itemsCarrito();

    if (!nombre) return conservarFormulario(() => renderPedido("Escribí tu nombre."));
    if (form.telefono && telefono.replace(/\D/g, "").length < 6) return conservarFormulario(() => renderPedido("Escribí un teléfono válido para poder responderte."));
    if (!items.length && !nota) return conservarFormulario(() => renderPedido("Agregá algún producto o escribí tu consulta."));

    try { localStorage.setItem("catalogo_cliente", JSON.stringify({ nombre, telefono })); } catch (_) { /* nada */ }

    const whatsapp = state.data.config.whatsapp;
    if (whatsapp) return enviarPorWhatsapp({ whatsapp, nombre, telefono, nota, items, sitioWeb: form.sitio_web.value });

    state.enviando = true;
    conservarFormulario(() => renderPedido());
    try {
      const res = await fetch(`${API}/${encodeURIComponent(state.slug)}/pedido`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tipo: state.tipo,
          nombre,
          telefono,
          nota,
          sitio_web: form.sitio_web.value,
          items: items.map((c) => ({ clase: c.clase, id: c.id, cantidad: c.cantidad }))
        })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "No se pudo enviar. Probá de nuevo.");

      const tipo = state.tipo;
      state.carrito = [];
      state.tipo = "PEDIDO";
      guardarCarrito();
      actualizarFab();
      mostrarExito(data, tipo);
    } catch (error) {
      state.enviando = false;
      conservarFormulario(() => renderPedido(error.message));
      return;
    }
    state.enviando = false;
  }

  function textoWhatsapp({ nombre, telefono, nota, items }) {
    const c = state.data.config;
    const tienda = c.nombre_publico || "";
    const lineas = [state.tipo === "CONSULTA"
      ? `Hola ${tienda}! Quiero consultar si tienen disponible:`
      : `Hola ${tienda}! Quiero hacer un pedido:`];
    if (items.length) {
      lineas.push("");
      items.forEach((it) => {
        const precio = Number(it.item.precio) || 0;
        const sub = c.mostrar_precios && precio > 0 ? ` - ${gs(precio * it.cantidad)}` : "";
        lineas.push(`• ${it.cantidad} x ${it.item.nombre}${sub}`);
      });
      const total = totalCarrito();
      if (c.mostrar_precios && total > 0) { lineas.push(""); lineas.push(`Total estimado: ${gs(total)}`); }
    }
    if (nota) { lineas.push(""); lineas.push(state.tipo === "CONSULTA" && !items.length ? nota : `Nota: ${nota}`); }
    lineas.push("");
    lineas.push(`Nombre: ${nombre}`);
    if (telefono) lineas.push(`Teléfono: ${telefono}`);
    return lineas.join("\n");
  }

  /** Abre WhatsApp con el pedido ya escrito. Tambien lo guarda en el sistema, sin esperar. */
  function enviarPorWhatsapp({ whatsapp, nombre, telefono, nota, items, sitioWeb }) {
    const url = `https://wa.me/${encodeURIComponent(whatsapp)}?text=${encodeURIComponent(textoWhatsapp({ nombre, telefono, nota, items }))}`;
    // Sin "noopener" en las opciones: con esa opcion window.open devuelve null aunque abra la pestaña.
    const ventana = window.open(url, "_blank");
    if (ventana) { try { ventana.opener = null; } catch (_) { /* nada */ } }

    fetch(`${API}/${encodeURIComponent(state.slug)}/pedido`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      keepalive: true,
      body: JSON.stringify({
        tipo: state.tipo, nombre, telefono, nota, sitio_web: sitioWeb,
        items: items.map((c) => ({ clase: c.clase, id: c.id, cantidad: c.cantidad }))
      })
    }).catch(() => { /* el mensaje ya va por WhatsApp */ });

    const tipo = state.tipo;
    state.carrito = [];
    state.tipo = "PEDIDO";
    guardarCarrito();
    actualizarFab();
    mostrarExito({ whatsapp_url: url, directo: true }, tipo);
    // Si el navegador no dejo abrir otra pestaña, se abre en esta.
    if (!ventana) window.location.href = url;
  }

  function mostrarExito(data, tipo) {
    if (data.directo) {
      $("pedidoContenido").innerHTML = `
        <div class="cp-success">
          <i class="fa-brands fa-whatsapp big"></i>
          <h2>¡Ya casi!</h2>
          <p>Se abrió WhatsApp con tu ${tipo === "CONSULTA" ? "consulta" : "pedido"} escrito. Tocá <strong>enviar</strong> allí y te respondemos.</p>
          <div class="cp-actions">
            <a class="cp-btn wa" href="${esc(safeUrl(data.whatsapp_url))}" target="_blank" rel="noopener"><i class="fa-brands fa-whatsapp"></i>Abrir WhatsApp de nuevo</a>
            <button type="button" class="cp-btn secondary" data-close="pedido">Seguir mirando</button>
          </div>
        </div>`;
      return;
    }
    const wa = safeUrl(data.whatsapp_url);
    $("pedidoContenido").innerHTML = `
      <div class="cp-success">
        <i class="fa-solid fa-circle-check big"></i>
        <h2>${tipo === "CONSULTA" ? "¡Consulta enviada!" : "¡Pedido recibido!"}</h2>
        ${data.id ? `<p>Número: <strong>#${esc(data.id)}</strong></p>` : ""}
        <p>Te vamos a responder al teléfono que dejaste para confirmar disponibilidad${tipo === "CONSULTA" ? "" : ", precio y entrega"}.</p>
        <div class="cp-actions">
          ${wa ? `<a class="cp-btn wa" href="${esc(wa)}" target="_blank" rel="noopener"><i class="fa-brands fa-whatsapp"></i>Enviar también por WhatsApp</a>` : ""}
          <button type="button" class="cp-btn secondary" data-close="pedido">Seguir mirando</button>
        </div>
      </div>`;
  }

  /* ------------------------- modales ------------------------- */
  // Cada ventana abierta deja una entrada en el historial, asi el boton "atras" del celular la cierra.
  function abrir(nombre) {
    const el = nombre === "detalle" ? $("detalleModal") : $("pedidoPanel");
    el.hidden = false;
    document.body.style.overflow = "hidden";
    const st = history.state;
    if (st && st.cpModal) history.replaceState({ cpModal: nombre }, "");
    else history.pushState({ cpModal: nombre }, "");
  }

  /** soloOcultar: no tocar el historial (cuando lo cerro el "atras" o se abre otra ventana enseguida). */
  function cerrar(nombre, soloOcultar = false) {
    const el = nombre === "detalle" ? $("detalleModal") : $("pedidoPanel");
    if (el.hidden) return;
    el.hidden = true;
    if ($("detalleModal").hidden && $("pedidoPanel").hidden) document.body.style.overflow = "";
    if (!soloOcultar && history.state && history.state.cpModal === nombre) history.back();
  }

  window.addEventListener("popstate", () => { cerrar("detalle", true); cerrar("pedido", true); });
  if (history.state && history.state.cpModal) history.replaceState(null, "");

  async function compartir() {
    const url = window.location.href;
    const titulo = state.data?.config?.nombre_publico || "Catálogo";
    if (navigator.share) {
      try { await navigator.share({ title: titulo, url }); return; } catch (_) { /* cancelado */ }
    }
    try {
      await navigator.clipboard.writeText(url);
      toast("Enlace copiado");
    } catch (_) {
      window.prompt("Copiá el enlace:", url);
    }
  }

  document.addEventListener("click", (event) => {
    const t = event.target.closest("[data-close],[data-ver],[data-agregar],[data-consultar],[data-consulta-libre]");
    if (!t) return;
    if (t.dataset.close) return cerrar(t.dataset.close);
    if (t.dataset.consultaLibre) { state.tipo = "CONSULTA"; return abrirPedido(); }
    const [clase, idTxt] = String(t.dataset.ver || t.dataset.agregar || t.dataset.consultar).split(":");
    const id = Number(idTxt);
    if (t.dataset.ver) return abrirDetalle(clase, id);
    if (t.dataset.agregar) return agregar(clase, id);
    if (t.dataset.consultar) return consultar(clase, id);
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") { cerrar("detalle"); cerrar("pedido"); }
  });

  $("carritoBtn").addEventListener("click", () => { state.tipo = "PEDIDO"; abrirPedido(); });

  /* ------------------------- inicio ------------------------- */
  async function iniciar() {
    const partes = window.location.pathname.split("/").filter(Boolean);
    state.slug = partes[0] === "catalogo" && partes[1] ? decodeURIComponent(partes[1]) : "";
    if (!state.slug) {
      $("app").innerHTML = `<div class="cp-empty"><i class="fa-solid fa-store-slash"></i><h1>Catálogo no disponible</h1><p>Todavía no hay un catálogo publicado.</p></div>`;
      return;
    }
    try {
      const res = await fetch(`${API}/${encodeURIComponent(state.slug)}`, { credentials: "include" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Este catálogo no está disponible por ahora.");
      state.data = data;
      state.carrito = cargarCarrito().filter((c) => buscarItem(c.clase, c.id));
      renderShell();
      actualizarFab();
    } catch (error) {
      $("app").innerHTML = `<div class="cp-empty"><i class="fa-solid fa-store-slash"></i><h1>Catálogo no disponible</h1><p>${esc(error.message)}</p></div>`;
    }
  }

  iniciar();
})();
