/* Recargas de tiempo aire en el celular (/dueno): mismas reglas que la pantalla de la computadora (js/recargas-view.js) y el mismo servidor (/recargas/*).
   - Tarjeta delgada en el Inicio con el saldo y la ganancia de hoy.
   - Pantalla completa por apartados, uno a la vez: compañia → numero → monto → confirmar; servicios y tarjetas igual.
   Hoy corre en MODO DEMOSTRACION (no se recarga ni se cobra nada de verdad) hasta que el servidor tenga las claves de Taecel; entonces usa el servidor solo.
   Aparece solo si la funcion "recargas" esta encendida para el negocio. El historial de demostracion se comparte con la pantalla de la computadora. */

(function () {
    const LLAVE = "nexoRecargasDemo";
    const TOPE_MONTO = 500;

    // Colores de marca aproximados (respaldo si falta el logo de /img/marcas). Montos y comision = catalogo real de Taecel (ejemplo de getProducts).
    const OPERADORAS = [
        { id: "telcel", nombre: "Telcel", sigla: "T", color: "#0a6dd8", tinta: "#fff", comision: 4, montos: [10, 20, 30, 50, 80, 100, 150, 200, 300, 500] },
        { id: "att", nombre: "AT&T", sigla: "A", color: "#00a3e0", tinta: "#fff", comision: 4, montos: [10, 20, 30, 50, 70, 100, 120, 150, 200, 300] },
        { id: "movistar", nombre: "Movistar", sigla: "M", color: "#0b9b3a", tinta: "#fff", comision: 4, montos: [10, 20, 30, 50, 60, 80, 100, 120, 150, 200, 300, 500] },
        { id: "unefon", nombre: "Unefon", sigla: "U", color: "#f2c200", tinta: "#1f1700", comision: 4, montos: [10, 20, 30, 50, 70, 100, 120, 150, 200, 300] },
        { id: "bait", nombre: "Bait", sigla: "B", color: "#ffb800", tinta: "#1f1700", comision: 4, montos: [30, 50, 60, 100, 120, 125, 135, 200, 230, 250, 300, 349, 500] },
        { id: "virgin", nombre: "Virgin", sigla: "V", color: "#d4112a", tinta: "#fff", comision: 4, montos: [10, 20, 30, 40, 50, 100, 150, 200, 300, 500] },
        { id: "weex", nombre: "Weex", sigla: "W", color: "#7c3aed", tinta: "#fff", comision: 4, montos: [10, 20, 30, 40, 50, 60, 70, 80, 100, 120, 150, 200, 250, 300, 500] },
        { id: "otra", nombre: "Otra", sigla: "+", color: "#475569", tinta: "#fff", comision: 4, montos: [10, 20, 30, 50, 100, 150, 200, 300, 500] }
    ];
    const CARRIER_IDS = { telcel: "1", movistar: "2", att: "5", unefon: "4", bait: "239", virgin: "11", weex: "93" };

    // Pago de servicios y tarjetas de regalo: mismo catalogo y mismas reglas que la computadora (js/recargas-view.js).
    const SERVICIOS_DEMO = [
        { id: "7", nombre: "CFE", logo: "", categoria: "Servicios", libre: true, cargo: 5, campo: { nombre: "Número de servicio (12 dígitos)", min: 12, max: 12, alfanumerico: false }, productos: [{ codigo: "CFEON", monto: 0, nombre: "" }] },
        { id: "6", nombre: "Telmex", logo: "", categoria: "Servicios", libre: true, cargo: 5, campo: { nombre: "Número de teléfono Telmex", min: 10, max: 10, alfanumerico: false }, productos: [{ codigo: "TMX001", monto: 0, nombre: "" }] },
        { id: "10", nombre: "SKY", logo: "", categoria: "Servicios", libre: true, cargo: 5, campo: { nombre: "Número de cuenta", min: 12, max: 12, alfanumerico: false }, productos: [{ codigo: "SKY000", monto: 0, nombre: "" }] },
        { id: "43", nombre: "Izzi", logo: "", categoria: "Servicios", libre: true, cargo: 5, campo: { nombre: "Número de cuenta (8 dígitos)", min: 8, max: 8, alfanumerico: false }, productos: [{ codigo: "IZZ000", monto: 0, nombre: "" }] },
        { id: "18", nombre: "Megacable", logo: "", categoria: "Servicios", libre: true, cargo: 5, campo: { nombre: "Número de suscriptor", min: 10, max: 10, alfanumerico: false }, productos: [{ codigo: "MEG000", monto: 0, nombre: "" }] },
        { id: "64", nombre: "Gas Natural", logo: "", categoria: "Servicios", libre: true, cargo: 5, campo: { nombre: "Referencia", min: 14, max: 28, alfanumerico: false }, productos: [{ codigo: "GAS000", monto: 0, nombre: "" }] },
        { id: "211", nombre: "Google Play", logo: "", categoria: "GiftCards", libre: false, cargo: 0, campo: { nombre: "Celular de quien recibe", min: 10, max: 10, alfanumerico: false }, productos: [{ codigo: "GPLAY50", monto: 50, nombre: "" }, { codigo: "GOO01", monto: 100, nombre: "" }, { codigo: "GOO03", monto: 200, nombre: "" }, { codigo: "GOO500", monto: 500, nombre: "" }] },
        { id: "87", nombre: "Netflix", logo: "", categoria: "GiftCards", libre: false, cargo: 0, campo: { nombre: "Celular de quien recibe", min: 10, max: 10, alfanumerico: false }, productos: [{ codigo: "NET300", monto: 300, nombre: "" }, { codigo: "NET500", monto: 500, nombre: "" }] },
        { id: "166", nombre: "Amazon Gift Card", logo: "", categoria: "GiftCards", libre: false, cargo: 0, campo: { nombre: "Celular de quien recibe", min: 10, max: 10, alfanumerico: false }, productos: [{ codigo: "AGC100", monto: 100, nombre: "" }, { codigo: "AGC200", monto: 200, nombre: "" }, { codigo: "AGC500", monto: 500, nombre: "" }] },
        { id: "294", nombre: "Roblox", logo: "", categoria: "GiftCards", libre: false, cargo: 0, campo: { nombre: "Celular de quien recibe", min: 10, max: 10, alfanumerico: false }, productos: [{ codigo: "Roblox200", monto: 200, nombre: "" }, { codigo: "Roblox300", monto: 300, nombre: "" }] }
    ];

    // Lo que mas se paga va primero.
    const POPULARES = {
        Servicios: ["CFE", "Telmex", "TELCEL POSPAGO", "SKY", "IZZI", "TotalPlay", "Megacable", "Dish", "Gas Natural", "Infonavit", "Agua de"],
        GiftCards: ["Google Play", "Netflix", "Amazon Gift Card", "Xbox Gift Card", "Roblox", "Nintendo", "Uber", "Free Fire", "Minecraft", "Cinepolis"]
    };
    const MONTO_MAXIMO_SERVICIO = 50000;

    // Taecel (2026-11-20): Amazon, Netflix, Google Play y Uber no dejan que un mismo celular reciba mas de $2,000 al dia; al llegar al tope la venta se bloquea.
    const TARJETAS_CON_LIMITE = ["166", "87", "211", "147"];
    const LIMITE_DIARIO_TARJETA = 2000;

    function recibidoHoy(carrierId, numero) {
        const hoyTexto = new Date().toDateString();

        return datos.historial
            .filter(r => r.tipo === "giftcard" && r.numero === numero && r.operadora === `c${carrierId}` && ["exitosa", "pendiente"].includes(r.estado) && new Date(r.t).toDateString() === hoyTexto)
            .reduce((suma, r) => suma + Number(r.monto), 0);
    }

    const esc = valor => String(valor ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
    const dinero = valor => "$" + Number(valor || 0).toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const entero = valor => "$" + Number(valor || 0).toLocaleString("es-MX", { maximumFractionDigits: 0 });
    const redondear = valor => Math.round((Number(valor) + Number.EPSILON) * 100) / 100;
    const pausa = ms => new Promise(resolver => setTimeout(resolver, ms));
    const soloDigitos = texto => String(texto || "").replace(/\D/g, "").slice(0, 10);
    const formatoNumero = d => (d.length <= 3 ? d : d.length <= 6 ? `(${d.slice(0, 3)}) ${d.slice(3)}` : `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6, 10)}`);

    function hace(t) {
        const minutos = Math.floor((Date.now() - t) / 60000);
        if (minutos < 1) return "ahora";
        if (minutos < 60) return `hace ${minutos} min`;
        const horas = Math.floor(minutos / 60);
        return horas < 24 ? `hace ${horas} h` : new Date(t).toLocaleDateString("es-MX", { day: "numeric", month: "short" });
    }

    // ------------------------------------------------------------------
    // Adaptadores: demostracion (solo en este equipo) o real (el servidor habla con Taecel)
    // ------------------------------------------------------------------
    const ADAPTADOR_DEMO = {
        leer() {
            try {
                const datos = JSON.parse(localStorage.getItem(LLAVE) || "null");
                if (datos && typeof datos.saldo === "number" && Array.isArray(datos.historial)) return datos;
            } catch (error) { /* sin datos: se crean de ejemplo */ }

            const ahora = Date.now();
            const base = { saldo: 2480, historial: [
                { id: "d3", operadora: "telcel", numero: "4421234567", monto: 50, comision: 2, estado: "exitosa", t: ahora - 14 * 60000, folio: "DM-100423" },
                { id: "d2", operadora: "att", numero: "4429876543", monto: 100, comision: 4, estado: "exitosa", t: ahora - 52 * 60000, folio: "DM-100422" },
                { id: "d1", operadora: "bait", numero: "4425550199", monto: 30, comision: 1.2, estado: "exitosa", t: ahora - 3 * 3600000, folio: "DM-100421" }
            ] };
            this.guardar(base);
            return base;
        },

        guardar(datos) { try { localStorage.setItem(LLAVE, JSON.stringify(datos)); } catch (error) { /* sin almacenamiento */ } },
        async estado() {
            await pausa(150);
            const datos = this.leer();
            if (typeof datos.saldoServicios !== "number") { datos.saldoServicios = 1500; this.guardar(datos); }
            return datos;
        },

        async recargar({ operadora: id, numero, monto }) {
            await pausa(1700);

            const datos = this.leer();
            const o = OPERADORAS.find(x => x.id === id) || OPERADORAS[0];

            if (monto > datos.saldo) return { ok: false, error: "Saldo insuficiente. Agrega saldo para seguir recargando." };

            const registro = { id: `d${Date.now()}`, operadora: id, numero, monto, comision: redondear(monto * (o.comision / 100)), estado: "exitosa", t: Date.now(), folio: `DM-${100000 + Math.floor(Math.random() * 899999)}` };
            datos.saldo = redondear(datos.saldo - monto + registro.comision);
            datos.historial.unshift(registro);
            datos.historial = datos.historial.slice(0, 60);
            this.guardar(datos);

            return { ok: true, registro };
        },

        async agregarSaldo(monto) { const datos = this.leer(); datos.saldo = redondear(datos.saldo + monto); this.guardar(datos); return { ok: true }; },

        // Pago de un servicio o compra de una tarjeta de regalo (saldo de servicios, aparte del de recargas).
        async pagar({ carrierId, referencia, monto }) {
            await pausa(1700);

            const datos = this.leer();
            const sv = servicioPorId(carrierId);
            const cargo = sv ? sv.cargo : 0;
            const tarjeta = Boolean(sv) && sv.categoria === "GiftCards";

            if (typeof datos.saldoServicios !== "number") datos.saldoServicios = 1500;
            if (monto + cargo > datos.saldoServicios) return { ok: false, error: "Saldo de servicios insuficiente." };

            const trozo = () => Math.random().toString(36).slice(2, 7).toUpperCase();
            const registro = { id: `d${Date.now()}`, operadora: `c${carrierId}`, numero: referencia, monto, cargo, comision: 0, estado: "exitosa", t: Date.now(), folio: `DM-${100000 + Math.floor(Math.random() * 899999)}`, tipo: tarjeta ? "giftcard" : "servicio", pin: tarjeta ? `DEMO-${trozo()}-${trozo()}-${trozo()}` : "" };

            datos.saldoServicios = redondear(datos.saldoServicios - monto - cargo);
            datos.historial.unshift(registro);
            datos.historial = datos.historial.slice(0, 60);
            this.guardar(datos);

            return { ok: true, registro };
        }
    };

    const ADAPTADOR_REAL = {
        cache: { saldo: 0, historial: [] },

        leer() { return this.cache; },

        async llamar(ruta, opciones) {
            try { return { ok: true, cuerpo: (await fetchAutenticado(ruta, opciones)) || {} }; } catch (error) { return { ok: false, cuerpo: error.datos || { error: error.message } }; }
        },

        async estado() {
            const [saldo, historial] = await Promise.all([this.llamar("/recargas/saldo"), this.llamar("/recargas/historial")]);
            this.cache = { saldo: saldo.ok ? Number(saldo.cuerpo.saldoRecargas || 0) : this.cache.saldo, saldoServicios: saldo.ok ? Number(saldo.cuerpo.saldoServicios || 0) : this.cache.saldoServicios || 0, universal: saldo.ok ? Boolean(saldo.cuerpo.universal) : Boolean(this.cache.universal), historial: historial.ok ? historial.cuerpo.recargas || [] : this.cache.historial };
            return this.cache;
        },

        async recargar({ operadora: id, numero, monto, pase }) {
            const token = (window.crypto && crypto.randomUUID ? crypto.randomUUID() : `t${Date.now()}${Math.random().toString(36).slice(2)}`).replace(/[^A-Za-z0-9_-]/g, "");
            const r = await this.llamar("/recargas/recargar", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token, operadora: id, numero, monto, pase }) });

            if (r.cuerpo.ok && r.cuerpo.recarga) return { ok: true, registro: r.cuerpo.recarga };
            if (r.cuerpo.pendiente && r.cuerpo.recarga) return { ok: false, pendiente: true, registro: r.cuerpo.recarga, error: r.cuerpo.error };

            return { ok: false, error: r.cuerpo.error || "No se pudo completar la recarga." };
        },

        async pagar({ carrierId, producto, referencia, monto, pase }) {
            const token = (window.crypto && crypto.randomUUID ? crypto.randomUUID() : `t${Date.now()}${Math.random().toString(36).slice(2)}`).replace(/[^A-Za-z0-9_-]/g, "");
            const r = await this.llamar("/recargas/pagar", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token, carrierId, producto, referencia, monto, pase }) });

            if (r.cuerpo.ok && r.cuerpo.recarga) return { ok: true, registro: r.cuerpo.recarga };
            if (r.cuerpo.pendiente && r.cuerpo.recarga) return { ok: false, pendiente: true, registro: r.cuerpo.recarga, error: r.cuerpo.error };

            return { ok: false, error: r.cuerpo.error || "No se pudo completar el pago." };
        },

        async consultar(idRecarga) {
            const r = await this.llamar(`/recargas/${idRecarga}`);
            return r.ok ? r.cuerpo.recarga : null;
        }
    };

    // ------------------------------------------------------------------
    // Estado
    // ------------------------------------------------------------------
    let adaptador = ADAPTADOR_DEMO;
    let modo = "demostracion"; // demostracion | pruebas | produccion
    let catalogo = null; // { productos, carriers } de Taecel (solo con conexion real)
    let datos = { saldo: 0, historial: [] };
    let pestana = "recargar";
    let eleg = { operadora: null, numero: "", monto: null };
    let fase = "captura"; // captura | enviando | listo
    let resultado = null;
    let error = "";
    let capa = null;

    const carrierIdDe = id => CARRIER_IDS[id] || (/^c\d+$/.test(id || "") ? String(id).slice(1) : null);
    const productosDe = carrierId => (catalogo ? catalogo.productos.filter(p => p.carrierId === carrierId).sort((a, b) => a.monto - b.monto) : []);
    const esElegida = id => { const marcaSel = window.NexoPaquetes.marcaDe(eleg.operadora || ""); return marcaSel === id || (id === "otra" && /^c\d+$/.test(marcaSel)); };

    function operadora(id) {
        const base = OPERADORAS.find(o => o.id === id) || null;

        if (!catalogo) return base;

        // Un paquete ("c33") se ve con su marca: mismo color y logo, y su nombre dice que es.
        const marcaPadre = window.NexoPaquetes.marcaDe(id);
        if (marcaPadre !== id) {
            const padre = operadora(marcaPadre);
            const hijo = catalogo.carriers.find(c => c.id === carrierIdDe(id));
            const opcion = window.NexoPaquetes.opciones(id, catalogo).find(([, op]) => op === id);
            if (padre && hijo) return { ...padre, nombre: `${padre.nombre} · ${opcion ? opcion[0] : hijo.nombre}`, comision: hijo.comision, montos: [...new Set(productosDe(hijo.id).map(p => p.monto))].filter(m => m <= TOPE_MONTO) };
        }

        const carrierId = carrierIdDe(id);
        const carrier = carrierId ? catalogo.carriers.find(c => c.id === carrierId) : null;
        const montos = carrierId ? [...new Set(productosDe(carrierId).map(p => p.monto))] : [];

        if (base && base.id === "otra") return { ...base, montos: [] };
        if (base) return { ...base, comision: carrier ? carrier.comision : base.comision, montos: montos.length ? montos : base.montos };
        if (!carrier) return null;

        return { id, nombre: carrier.nombre, sigla: carrier.nombre.charAt(0).toUpperCase(), color: "#475569", tinta: "#fff", comision: carrier.comision, montos };
    }

    const hoyLista = () => datos.historial.filter(r => new Date(r.t).toDateString() === new Date().toDateString() && r.estado === "exitosa");

    function validar() {
        const o = operadora(eleg.operadora);
        const monto = eleg.monto || 0;

        if (!o || (catalogo && o.id === "otra")) return "Elige la compañía";
        if (eleg.numero.length !== 10) return "Escribe el número (10 dígitos)";
        if (!monto) return "Elige el monto";
        if (monto > TOPE_MONTO) return `Máximo ${entero(TOPE_MONTO)}`;
        if (catalogo && !o.montos.includes(monto)) return "Monto no disponible";
        if (monto > datos.saldo) return "Saldo insuficiente";
        return "";
    }

    // ------------------------------------------------------------------
    // Tarjeta del Inicio
    // ------------------------------------------------------------------
    async function funcionEncendida() {
        try { return (await fetchAutenticado("/funciones-beta"))?.funciones?.recargas === true; } catch (error) { return false; }
    }

    async function cargarModo() {
        try {
            const r = await fetchAutenticado("/recargas/modo");
            modo = r && r.ok && ["pruebas", "produccion"].includes(r.modo) ? r.modo : "demostracion";
        } catch (error) { modo = "demostracion"; }

        adaptador = modo === "demostracion" ? ADAPTADOR_DEMO : ADAPTADOR_REAL;
        await window.nexoRecargasControl?.cargar(fetchAutenticado);
        catalogo = null;

        if (modo !== "demostracion") {
            try {
                const c = await fetchAutenticado("/recargas/productos");
                catalogo = c && c.ok && c.productos?.length ? { productos: c.productos, carriers: c.carriers || [], servicios: c.servicios || [] } : null;
            } catch (error) { catalogo = null; }
        }
    }

    async function refrescarTarjeta() {
        const tarjeta = document.getElementById("drcTarjeta");
        if (!tarjeta) return;

        try { datos = await adaptador.estado(); } catch (error) { /* se queda con lo ultimo */ }

        const hoy = hoyLista();
        const ganancia = redondear(hoy.reduce((s, r) => s + (r.comision || 0), 0));

        tarjeta.innerHTML = `
            <span class="drc-t-icono" aria-hidden="true"><svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="7" y="2" width="10" height="20" rx="2.4"/><path d="M11 18h2"/></svg></span>
            <span class="drc-t-texto"><b>Recargas</b><small>Saldo ${entero(datos.saldo)}${hoy.length ? ` · hoy ${hoy.length}${window.nexoRecargasControl?.activo() ? "" : ` · gana ${dinero(ganancia)}`}` : " · tiempo aire en segundos"}</small></span>
            <span class="drc-t-boton">Recargar</span>`;
        tarjeta.classList.toggle("drc-bajo", datos.saldo < 500);
    }

    async function instalarTarjeta() {
        if (document.getElementById("drcTarjeta")) return;

        const kpis = document.querySelector("#duenoApp .dueno-kpis");
        if (!kpis || !(await funcionEncendida())) return;

        await cargarModo();

        if (document.getElementById("drcTarjeta")) return;

        const tarjeta = document.createElement("button");
        tarjeta.type = "button";
        tarjeta.id = "drcTarjeta";
        tarjeta.className = "drc-tarjeta";
        tarjeta.setAttribute("aria-label", "Abrir Recargas");
        tarjeta.addEventListener("click", () => window.abrirRecargasDueno());
        kpis.insertAdjacentElement("beforebegin", tarjeta);
        refrescarTarjeta();
    }

    function iniciarTarjeta() {
        let intentos = 0;
        const esperar = setInterval(() => {
            intentos++;

            if (typeof haySesionActivaDueno === "function" && haySesionActivaDueno()) { clearInterval(esperar); instalarTarjeta(); }
            else if (intentos > 40) clearInterval(esperar);
        }, 1000);

        document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") refrescarTarjeta(); });

        const cambiarOriginal = window.cambiarTabDueno;
        if (typeof cambiarOriginal === "function") {
            window.cambiarTabDueno = function (tab, ...resto) {
                const r = cambiarOriginal.call(this, tab, ...resto);
                if (tab === "inicio") { instalarTarjeta(); refrescarTarjeta(); }
                return r;
            };
        }
    }

    // ------------------------------------------------------------------
    // Pantalla
    // ------------------------------------------------------------------
    function obtenerCapa() {
        if (!capa) {
            capa = document.createElement("div");
            capa.id = "drcCapa";
            capa.className = "drc-capa";
            document.body.appendChild(capa);
        }

        capa.classList.add("abierta");
        return capa;
    }

    window.cerrarRecargasDueno = function () { if (window.nexoSoloRecargas) return; cerrarLector(); capa?.classList.remove("abierta"); refrescarTarjeta(); };

    window.abrirRecargasDueno = async function () {
        obtenerCapa();
        capa.innerHTML = `<div class="drc-marco"><header class="drc-cabecera"><button type="button" class="drc-atras" onclick="cerrarRecargasDueno()" aria-label="Atrás">&larr;</button><div class="drc-titulo"><h2>Recargas</h2><small>Tiempo aire en segundos</small></div><span class="drc-atras drc-vacio"></span></header><main class="drc-cuerpo"><p class="drc-nota">Cargando…</p></main></div>`;

        await cargarModo();
        datos = await adaptador.estado();
        pestana = "recargar";
        confirma = false;
        avisoLector = "";
        reiniciarRecarga();
        reiniciarSvc();
        pintar();
    };

    function etiquetaModo() {
        if (modo === "produccion") return `<span class="drc-modo drc-vivo">● Conectado a Taecel</span>`;
        if (modo === "pruebas") return `<span class="drc-modo">● Taecel · pruebas</span>`;
        return `<span class="drc-modo">● Modo demostración</span>`;
    }

    function notaModo() {
        if (modo === "produccion") return "";
        if (modo === "pruebas") return "Ambiente de pruebas de Taecel: no se cobra dinero real.";
        return "Modo demostración: no se recarga ni se cobra nada de verdad.";
    }

    const plano = texto => String(texto || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
    const listaSvc = () => (catalogo && catalogo.servicios && catalogo.servicios.length ? catalogo.servicios : modo === "demostracion" ? SERVICIOS_DEMO : []);
    const servicioPorId = id => listaSvc().find(x => x.id === String(id)) || SERVICIOS_DEMO.find(x => x.id === String(id)) || null;
    const grupos = texto => String(texto || "").replace(/(.{4})/g, "$1 ").trim();
    const esPago = r => r && r.tipo && r.tipo !== "recarga";
    const enServicios = () => pestana === "servicios";

    // ---- Logos: /img/marcas/<id de Taecel>.png; si falta, queda la inicial con el color de la marca ----
    function marca(carrierId, inicial, color = "#475569", tinta = "#fff") {
        return `<span class="drc-marca${carrierId ? "" : " drc-sin-logo"}" style="--mc:${color};--mt:${tinta}">${carrierId ? `<img src="/img/marcas/${encodeURIComponent(carrierId)}.png" alt="" onerror="this.parentNode.classList.add('drc-sin-logo');this.remove()">` : ""}<b>${esc(inicial)}</b></span>`;
    }
    const marcaOp = o => marca(carrierIdDe(o.id), o.sigla, o.color, o.tinta);
    const marcaSvc = x => marca(x.id, x.nombre.charAt(0).toUpperCase());

    // ---- Estado de los apartados ----
    let svc = null;
    let paso = 1;
    let confirma = false; // pantalla "¿Es este el número?"
    let lector = null; // camara para leer el codigo de barras del recibo
    let avisoLector = "";

    function reiniciarRecarga() {
        eleg = { operadora: null, numero: "", monto: null };
        paso = 1;
        fase = "captura";
        resultado = null;
        error = "";
    }

    function reiniciarSvc() {
        svc = { categoria: svc?.categoria || "Servicios", busca: "", todos: false, id: null, referencia: "", monto: "", codigo: null, paso: 1 };
        fase = "captura";
        resultado = null;
        error = "";
    }

    const svcServicio = () => servicioPorId(svc.id);
    const svcProducto = () => { const x = svcServicio(); return x ? (x.libre ? x.productos[0] : x.productos.find(p => p.codigo === svc.codigo) || null) : null; };
    const svcMonto = () => { const x = svcServicio(); if (!x) return 0; return x.libre ? redondear(Number(svc.monto) || 0) : svcProducto()?.monto || 0; };
    const svcCargo = () => svcServicio()?.cargo || 0;
    const svcTotal = () => redondear(svcMonto() + svcCargo());
    const svcRefValida = () => { const x = svcServicio(); return Boolean(x) && svc.referencia.length >= x.campo.min && svc.referencia.length <= x.campo.max; };
    const svcMontoValido = () => svcMonto() >= 1 && svcMonto() <= MONTO_MAXIMO_SERVICIO;
    const refBonita = (x, ref) => (x && x.categoria === "GiftCards" ? formatoNumero(ref) : grupos(ref));

    function validarSvc() {
        const x = svcServicio();
        const monto = svcMonto();

        if (!x) return "Elige el servicio";
        if (!svcRefValida()) return "Falta el número completo";
        if (!svcProducto() || monto < 1) return "Falta el monto";
        if (monto > MONTO_MAXIMO_SERVICIO) return `Máximo ${entero(MONTO_MAXIMO_SERVICIO)}`;
        if (svcTotal() > paraServicios()) return "Saldo de servicios insuficiente";

        if (x.categoria === "GiftCards" && TARJETAS_CON_LIMITE.includes(x.id)) {
            const ya = recibidoHoy(x.id, svc.referencia);
            if (ya + monto > LIMITE_DIARIO_TARJETA) return `Ese celular ya recibió ${entero(ya)} hoy (tope ${entero(LIMITE_DIARIO_TARJETA)})`;
        }
        return "";
    }

    // ---- Piezas ----
    // Los servicios se pagan con la bolsa de servicios o con la universal; no se suman, un pago no se parte.
    const paraServicios = () => (datos.universal ? Math.max(datos.saldoServicios || 0, datos.saldo || 0) : datos.saldoServicios || 0);

    function tarjetaSaldo() {
        const deServicios = enServicios();
        const saldo = deServicios ? paraServicios() : datos.saldo;
        const hoy = hoyLista().filter(r => (deServicios ? esPago(r) : !esPago(r)));
        const ganancia = redondear(hoy.reduce((t, r) => t + (r.comision || 0), 0));
        const bajo = saldo < (deServicios ? 300 : 500);

        return `<section class="drc-saldo ${bajo ? "drc-bajo" : ""}">
            <div class="drc-brillo" aria-hidden="true"></div>
            <div class="drc-saldo-fila"><span class="drc-etiqueta">${deServicios ? (datos.universal ? "Saldo para servicios" : "Saldo de servicios") : datos.universal ? "Bolsa universal" : "Saldo de recargas"}</span>${etiquetaModo()}</div>
            <strong class="drc-saldo-monto">${dinero(saldo)}</strong>
            <button type="button" class="drc-agregar" data-drc="saldo" style="position:relative;justify-self:start;margin:6px 0 2px;min-height:44px;padding:0 18px;border:0;border-radius:12px;background:#fff;color:#12355f;font:inherit;font-weight:800;font-size:15px">+ Agregar saldo</button>
            ${datos.universal ? `<button type="button" class="rq-boton" data-drc="bolsas">Mis bolsas</button>` : ""}
            <small class="drc-saldo-hoy">Hoy: ${hoy.length} ${deServicios ? "pago" : "recarga"}${hoy.length === 1 ? "" : "s"}${deServicios || window.nexoRecargasControl?.activo() ? "" : ` · ganancia ${dinero(ganancia)}`}</small><button type="button" class="rq-boton" data-rq-panel>${window.nexoRecargasControl?.texto() || "Seguridad de recargas"}</button><button type="button" class="rq-boton rq-turno" data-rq-turno>Cerrar mi turno</button>
            ${bajo ? `<small class="drc-aviso">⚠ Saldo bajo: agrega para no quedarte sin ${deServicios ? "pagar" : "recargar"}.</small>` : ""}
        </section>`;
    }

    function barraPasos(nombres, actual) {
        return `<ol class="drc-pasos">${nombres.map((n, i) => `<li class="${i + 1 < actual ? "drc-hecho" : i + 1 === actual ? "drc-actual" : ""}"><button type="button" data-drc="ir" data-paso="${i + 1}" ${i + 1 < actual ? "" : "disabled"}><i>${i + 1 < actual ? "✓" : i + 1}</i><span>${n}</span></button></li>`).join("")}</ol>`;
    }

    function botonRegresar(actual) {
        return actual > 1 ? `<button type="button" class="drc-regresar" data-drc="atras">‹ Regresar al paso anterior</button>` : "";
    }

    function errorHtml() { return error ? `<p class="drc-error" role="alert">${esc(error)}</p>` : ""; }

    // ---- Recargas: un apartado a la vez ----
    function pasoOperadora() {
        const marcaSel = window.NexoPaquetes.marcaDe(eleg.operadora || "");
        const otras = catalogo && (marcaSel === "otra" || /^c\d+$/.test(marcaSel))
            ? catalogo.carriers.filter(c => !Object.values(CARRIER_IDS).includes(c.id) && !window.NexoPaquetes.esPaquete(c.id)).sort((a, b) => a.nombre.localeCompare(b.nombre))
            : null;

        return `<section class="drc-paso">
            <h3>¿De qué compañía?</h3>
            <div class="drc-operadoras">${OPERADORAS.map(o => `<button type="button" class="drc-op ${esElegida(o.id) ? "drc-sel" : ""}" data-drc="operadora" data-id="${o.id}" style="--drc-color:${o.color};--drc-tinta:${o.tinta}" aria-pressed="${esElegida(o.id)}">${marcaOp(o)}<span>${esc(o.nombre)}</span></button>`).join("")}</div>
            ${otras ? `<select id="drcOtra" class="drc-select" aria-label="Elige la compañía"><option value="">Elige la compañía…</option>${otras.map(c => `<option value="c${esc(c.id)}" ${marcaSel === "c" + c.id ? "selected" : ""}>${esc(c.nombre)}</option>`).join("")}</select>` : ""}
        </section>`;
    }

    function pasoNumero() {
        const frecuentes = [];
        datos.historial.filter(r => !esPago(r)).forEach(r => { if (!frecuentes.find(f => f.numero === r.numero) && frecuentes.length < 4) frecuentes.push(r); });

        return `<section class="drc-paso">
            <h3>Número de celular</h3>
            <div class="drc-numero ${eleg.numero.length === 10 ? "drc-ok" : ""}" id="drcNumeroCaja">
                <span class="drc-lada">+52</span>
                <input id="drcNumero" type="tel" inputmode="numeric" autocomplete="off" placeholder="(442) 123-4567" maxlength="14" value="${esc(formatoNumero(eleg.numero))}" aria-label="Número de celular a 10 dígitos">
                <i class="drc-check" aria-hidden="true">✓</i>
            </div>
            ${frecuentes.length ? `<div class="drc-frecuentes">${frecuentes.map(f => `<button type="button" data-drc="frecuente" data-numero="${esc(f.numero)}">${esc(formatoNumero(f.numero))}</button>`).join("")}</div>` : ""}
            <button type="button" class="drc-sigue" data-drc="seguir-numero" ${eleg.numero.length === 10 ? "" : "disabled"}>Continuar</button>
        </section>`;
    }

    function pasoMonto() {
        const o = operadora(eleg.operadora);
        const montos = o ? o.montos : [];
        const carrierId = carrierIdDe(eleg.operadora);
        const producto = m => (catalogo && carrierId ? productosDe(carrierId).find(p => p.monto === m) : null);

        const tipos = window.NexoPaquetes.opciones(eleg.operadora, catalogo);

        return `<section class="drc-paso" style="--drc-color:${o?.color || "#1f62c4"};--drc-tinta:${o?.tinta || "#fff"}">
            <h3>¿De cuánto?</h3>
            ${tipos.length ? `<div class="drc-tipos" role="group" aria-label="Saldo, paquete o internet">${tipos.map(([nombre, op]) => `<button type="button" data-drc="tipo" data-id="${op}" class="${eleg.operadora === op ? "drc-sel" : ""}" aria-pressed="${eleg.operadora === op}">${esc(nombre)}</button>`).join("")}</div>` : ""}
            <div class="drc-montos">${montos.map(m => { const p = producto(m); return `<button type="button" class="drc-monto ${eleg.monto === m ? "drc-sel" : ""}" data-drc="monto" data-monto="${m}">${entero(m)}${p && p.vigencia ? `<small>${esc(p.vigencia.toLowerCase())}</small>` : ""}${window.NexoPaquetes.resumen(p) ? `<em>${esc(window.NexoPaquetes.resumen(p))}</em>` : ""}</button>`; }).join("")}</div>
        </section>`;
    }

    function pasoConfirmar() {
        const o = operadora(eleg.operadora);
        const problema = validar();
        const ganancia = o && eleg.monto ? redondear(eleg.monto * (o.comision / 100)) : 0;

        return `<section class="drc-paso">
            <h3>Revisa y confirma</h3>
            <div class="drc-ficha">
                <span class="drc-ficha-marca">${o ? marcaOp(o) : ""}<b>${esc(o?.nombre || "")}</b></span>
                <strong class="drc-grande">${entero(eleg.monto)}</strong>
                <span class="drc-numerote">${esc(formatoNumero(eleg.numero))}</span>
                ${(() => { const p = catalogo && productosDe(carrierIdDe(eleg.operadora)).find(x => x.monto === eleg.monto); return p && p.descripcion ? `<p class="drc-detalle">${esc(p.descripcion.length > 170 ? p.descripcion.slice(0, 167) + "…" : p.descripcion)}</p>` : ""; })()}
                ${ganancia ? `<small class="drc-ganas">Ganas +${dinero(ganancia)}</small>` : ""}
            </div>
            ${errorHtml()}
            <button type="button" class="drc-recargar${problema ? " drc-incompleto" : ""}" data-drc="recargar" ${problema ? "disabled" : ""}>${problema ? esc(problema) : `Recargar ${entero(eleg.monto)}`}</button>
        </section>`;
    }

    function vistaRecargar() {
        const o = operadora(eleg.operadora);
        const cuerpo = paso === 1 ? pasoOperadora() : paso === 2 ? pasoNumero() : paso === 3 ? pasoMonto() : pasoConfirmar();
        const color = o ? ` style="--drc-color:${o.color};--drc-tinta:${o.tinta}"` : ` style="--drc-color:#1d5fd1;--drc-tinta:#fff"`;
        const nota = paso === 1 && notaModo() ? `<p class="drc-nota">${esc(notaModo())}</p>` : "";

        return `${paso === 1 ? tarjetaSaldo() : ""}<div class="drc-flujo"${color}>${barraPasos(["Compañía", "Número", "Monto", "Confirmar"], paso)}${cuerpo}${botonRegresar(paso)}</div>${nota}`;
    }

    // ---- Servicios y tarjetas ----
    function listaMostrada() {
        const todos = listaSvc().filter(x => x.categoria === svc.categoria);
        const q = plano(svc.busca);

        if (q) return { lista: todos.filter(x => plano(x.nombre).includes(q)), total: todos.length, recortado: false };

        const pop = POPULARES[svc.categoria] || [];
        const orden = x => { const i = pop.findIndex(n => plano(x.nombre).startsWith(plano(n))); return i < 0 ? 999 : i; };
        const ordenados = [...todos].sort((a, b) => orden(a) - orden(b) || a.nombre.localeCompare(b.nombre));

        return svc.todos || todos.length <= 12 ? { lista: ordenados, total: todos.length, recortado: false } : { lista: ordenados.slice(0, 12), total: todos.length, recortado: true };
    }

    function htmlGridSvc() {
        const { lista, total, recortado } = listaMostrada();

        if (!lista.length) return `<p class="drc-nota">${listaSvc().length ? `No encontramos “${esc(svc.busca)}”.` : "No se pudo cargar el catálogo. Revisa tu conexión."}</p>`;

        return `<div class="drc-operadoras drc-svcs">${lista.map(x => `<button type="button" class="drc-op" data-drc="svc-pick" data-id="${esc(x.id)}">${marcaSvc(x)}<span>${esc(x.nombre)}</span></button>`).join("")}</div>
            ${recortado ? `<button type="button" class="drc-ver-todos" data-drc="svc-todos">Ver los ${total}</button>` : ""}`;
    }

    function svcPaso1() {
        return `<section class="drc-paso">
            <h3>¿Qué vas a pagar?</h3>
            <div class="drc-seg">${[["Servicios", "Servicios"], ["GiftCards", "Tarjetas de regalo"]].map(([id, n]) => `<button type="button" class="${svc.categoria === id ? "drc-seg-activo" : ""}" data-drc="svc-cat" data-id="${id}">${n}</button>`).join("")}</div>
            <input id="drcBusca" class="drc-select" type="search" autocomplete="off" placeholder="Buscar: CFE, agua, Netflix…" value="${esc(svc.busca)}" aria-label="Buscar servicio o tarjeta">
            <div id="drcGridSvc">${htmlGridSvc()}</div>
        </section>`;
    }

    function svcPaso2() {
        const x = svcServicio();
        const tarjeta = x.categoria === "GiftCards";
        const largo = x.campo.min === x.campo.max ? `${x.campo.min}` : `${x.campo.min} a ${x.campo.max}`;
        const recientes = [...new Set(datos.historial
            .filter(r => (tarjeta ? r.tipo === "giftcard" : r.tipo === "servicio" && r.operadora === `c${x.id}`))
            .map(r => String(r.numero || ""))
            .filter(n => n.length >= x.campo.min && n.length <= x.campo.max))].slice(0, 3);

        return `<section class="drc-paso">
            <h3>${esc(x.campo.nombre)}</h3>
            <p class="drc-sub">${tarjeta ? "El celular del cliente: ahí le llega el código." : "Cópialo tal como viene en el recibo."} Lleva ${largo} ${x.campo.alfanumerico ? "caracteres" : "dígitos"}.</p>
            <div class="drc-numero ${svcRefValida() ? "drc-ok" : ""}" id="drcNumeroCaja">
                <input id="drcRef" type="text" inputmode="${x.campo.alfanumerico ? "text" : "numeric"}" autocomplete="off" maxlength="${x.campo.max}" value="${esc(svc.referencia)}" aria-label="${esc(x.campo.nombre)}">
                <i class="drc-check" aria-hidden="true">✓</i>
            </div>
            ${tarjeta ? "" : `<button type="button" class="drc-escanear" data-drc="escanear">Escanear el código del recibo</button>`}
            ${avisoLector ? `<p class="drc-error" role="alert">${esc(avisoLector)}</p>` : ""}
            ${recientes.length ? `<div class="drc-frecuentes">${recientes.map(n => `<button type="button" data-drc="svc-reciente" data-ref="${esc(n)}">${esc(refBonita(x, n))}</button>`).join("")}</div>` : ""}
            <button type="button" class="drc-sigue" data-drc="svc-seguir-ref" ${svcRefValida() ? "" : "disabled"}>Continuar</button>
        </section>`;
    }

    function svcPaso3() {
        const x = svcServicio();

        if (!x.libre) {
            return `<section class="drc-paso"><h3>¿De cuánto es la tarjeta?</h3><div class="drc-montos">${x.productos.map(p => `<button type="button" class="drc-monto ${svc.codigo === p.codigo ? "drc-sel" : ""}" data-drc="svc-monto" data-codigo="${esc(p.codigo)}">${entero(p.monto)}</button>`).join("")}</div></section>`;
        }

        const delCodigo = window.nexoImporteRecibo?.(svc.referencia) || 0;
        if (delCodigo) svc.monto = String(delCodigo);

        return `<section class="drc-paso">
            <h3>¿Cuánto vas a pagar?</h3>
            <p class="drc-sub">${delCodigo ? "Tomado del código del recibo, no hay que teclearlo." : "El total que dice el recibo."} Nexo no consulta cuánto se debe: revísalo antes, un pago no se puede deshacer.${x.cargo ? ` Comisión por pago: ${dinero(x.cargo)}.` : ""}</p>
            <div class="drc-numero ${svcMontoValido() ? "drc-ok" : ""}" id="drcNumeroCaja">
                <span class="drc-lada">$</span>
                <input id="drcMontoSvc" ${delCodigo ? "readonly" : ""} type="text" inputmode="decimal" autocomplete="off" placeholder="0.00" value="${esc(svc.monto)}" aria-label="Monto a pagar">
                <i class="drc-check" aria-hidden="true">✓</i>
            </div>
            <button type="button" class="drc-sigue" data-drc="svc-seguir-monto" ${svcMontoValido() ? "" : "disabled"}>Continuar</button>
        </section>`;
    }

    function svcPaso4() {
        const x = svcServicio();
        const problema = validarSvc();

        return `<section class="drc-paso">
            <h3>Revisa y confirma</h3>
            <div class="drc-ficha">
                <span class="drc-ficha-marca">${marcaSvc(x)}<b>${esc(x.nombre)}</b></span>
                <strong class="drc-grande">${dinero(svcMonto())}</strong>
                <span class="drc-numerote">${esc(refBonita(x, svc.referencia))}</span>
                ${svcCargo() ? `<small>Comisión ${dinero(svcCargo())} · <b>cobra ${dinero(svcTotal())}</b></small>` : ""}
            </div>
            ${errorHtml()}
            <button type="button" class="drc-recargar${problema ? " drc-incompleto" : ""}" data-drc="pagar" ${problema ? "disabled" : ""}>${problema ? esc(problema) : `${x.categoria === "GiftCards" ? "Comprar" : "Pagar"} ${dinero(svcMonto())}`}</button>
        </section>`;
    }

    function vistaServicios() {
        const cuerpo = svc.paso === 1 ? svcPaso1() : svc.paso === 2 ? svcPaso2() : svc.paso === 3 ? svcPaso3() : svcPaso4();
        const nota = svc.paso === 1 && notaModo() ? `<p class="drc-nota">${esc(notaModo())}</p>` : "";

        return `${svc.paso === 1 ? tarjetaSaldo() : ""}<div class="drc-flujo" style="--drc-color:#0f766e;--drc-tinta:#fff">${barraPasos(["Servicio", "Número", "Monto", "Confirmar"], svc.paso)}${cuerpo}${botonRegresar(svc.paso)}</div>${nota}`;
    }

    // ---- Historial ----
    function filaHistorial(r) {
        const pago = esPago(r);
        const sv = pago ? servicioPorId(String(r.operadora || "").replace(/^c/, "")) : null;
        const o = pago ? null : operadora(r.operadora) || OPERADORAS[0];
        const nombre = pago ? sv?.nombre || "Servicio" : o.nombre;
        const est = { exitosa: ["drc-ok-est", "Exitosa"], pendiente: ["drc-pend", "Pendiente"], fallida: ["drc-mal", "Fallida"], verificar: ["drc-pend", "Verificar"] }[r.estado] || ["drc-ok-est", "Exitosa"];

        return `<article class="drc-fila">
            ${pago ? (sv ? marcaSvc(sv) : marca("", "S")) : marcaOp(o)}
            <div class="drc-fila-info"><b>${esc(pago ? refBonita(sv, r.numero) : formatoNumero(r.numero))}</b><small>${esc(nombre)} · ${hace(r.t)}</small></div>
            <div class="drc-fila-der"><strong>${entero(r.monto)}</strong><span class="drc-est ${est[0]}">${est[1]}</span></div>
            ${(r.estado || "exitosa") === "exitosa" ? `<button type="button" class="drc-repetir" data-drc="comprobante" data-id="${esc(r.id)}" aria-label="Mandar comprobante"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="flex:none"><path d="M12 15V3M7 8l5-5 5 5M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/></svg></button>` : ""}
            ${pago ? "" : `<button type="button" class="drc-repetir" data-drc="repetir" data-id="${esc(r.id)}" aria-label="Repetir recarga">↻</button>`}
        </article>`;
    }

    // "¿Es este el número?": los dígitos van apareciendo uno por uno, como en la computadora.
    function hojaConfirma() {
        const x = enServicios() ? svcServicio() : null;
        const o = x ? null : operadora(eleg.operadora);
        const texto = x ? refBonita(x, svc.referencia) : formatoNumero(eleg.numero);

        return `<div class="drc-hoja-fondo"><section class="drc-hoja" role="dialog" aria-modal="true" style="--drc-color:${o?.color || "#0f766e"};--drc-tinta:${o?.tinta || "#fff"}">
            <span class="drc-ficha-marca">${x ? marcaSvc(x) : marcaOp(o)}<b>${esc(x ? x.nombre : o.nombre)}</b></span>
            <h3>¿Es este el número?</h3>
            <div class="drc-digitos${texto.length > 15 ? " drc-largo" : ""}" aria-label="${esc(texto)}">${texto.split("").map((c, i) => `<span style="--i:${i}">${c === " " ? "&nbsp;" : esc(c)}</span>`).join("")}</div>
            <p>Revísalo bien con el cliente: si va a un número equivocado no se puede regresar.</p>
            <div class="drc-acciones"><button type="button" class="drc-principal" data-drc="si-numero">Sí, es correcto</button><button type="button" data-drc="corregir">Corregir</button></div>
        </section></div>`;
    }

    function confeti() {
        const colores = ["#fde047", "#ffffff", "#a7f3d0", "#34d399", "#fb7185", "#60a5fa"];
        return Array.from({ length: 36 }, (_, i) => `<i style="left:${(Math.random() * 100).toFixed(1)}%;--d:${(Math.random() * 0.9).toFixed(2)}s;--t:${(2.4 + Math.random() * 1.8).toFixed(2)}s;--r:${Math.floor(Math.random() * 720 - 360)}deg;--c:${colores[i % colores.length]};--w:${6 + Math.floor(Math.random() * 7)}px"></i>`).join("");
    }

    // Pantalla completa del resultado, igual que en la computadora: enviando, verde, ambar o roja.
    function hojaResultado() {
        const sv = enServicios() ? svcServicio() : null;
        const o = enServicios() ? null : operadora(eleg.operadora);
        const pago = enServicios();

        if (confirma && fase === "captura") return hojaConfirma();

        if (fase === "enviando") {
            const quien = pago ? sv?.nombre || "el servicio" : o?.nombre || "la compañía";
            const detalle = pago ? `<strong>${dinero(svcMonto())}</strong> · ${esc(sv?.nombre || "")}` : `<strong>${entero(eleg.monto)}</strong> · ${esc(o?.nombre || "")} · ${esc(formatoNumero(eleg.numero))}`;
            return `<div class="rc-capa rc-capa-envia" style="--rc-color:${pago ? "#0f766e" : o?.color || "#1d5fd1"};--rc-tinta:${pago ? "#fff" : o?.tinta || "#fff"}"><div class="rc-cap-cont">
                <div class="rc-ondas" aria-hidden="true"><i></i><i></i><i></i><b>📲</b></div>
                <h2>${pago ? "Enviando pago…" : "Enviando recarga…"}</h2>
                <p class="rc-cap-detalle">${detalle}</p>
                <div class="rc-carga" aria-hidden="true"><i></i></div>
                <small>Hablando con ${esc(quien)}…</small>
                <small>No cierres esta pantalla</small>
            </div></div>`;
        }

        if (fase !== "listo" || !resultado) return "";

        if (resultado.pendiente) {
            return `<div class="rc-capa rc-capa-pend"><div class="rc-cap-cont">
                <div class="rc-gran-reloj" aria-hidden="true">⏳</div>
                <h2>Por confirmar</h2>
                <p class="rc-cap-detalle">Taecel todavía no confirma esta operación de ${entero(resultado.registro.monto)}. Puede que ya se haya hecho: <b>no la repitas</b> hasta confirmar.</p>
                <div class="rc-acciones"><button type="button" class="rc-principal" data-drc="consultar" data-id="${esc(resultado.registro.id)}">Consultar de nuevo</button><button type="button" data-drc="nueva">Hacer otra</button></div>
            </div></div>`;
        }

        if (!resultado.ok) {
            return `<div class="rc-capa rc-capa-fallo"><div class="rc-cap-cont">
                <div class="rc-gran-x" aria-hidden="true"><svg viewBox="0 0 52 52"><circle cx="26" cy="26" r="24"/><path d="M17 17l18 18M35 17L17 35"/></svg></div>
                <h2>${pago ? "No se pudo pagar" : "No se pudo recargar"}</h2>
                <p class="rc-cap-detalle">${esc(resultado.error || "No se pudo completar.")}</p>
                <div class="rc-acciones"><button type="button" class="rc-principal" data-drc="entendido">Entendido</button></div>
            </div></div>`;
        }

        const r = resultado.registro;
        const nombre = pago ? sv?.nombre || "Servicio" : (operadora(r.operadora) || OPERADORAS[0]).nombre;
        const dato = (titulo, valor, clase = "") => `<div class="${clase}"><span>${titulo}</span><b>${valor}</b></div>`;

        return `<div class="rc-capa rc-capa-exito"><div class="rc-confeti" aria-hidden="true">${confeti()}</div>
            <div class="rc-cap-cont" role="alertdialog" aria-live="assertive">
                <div class="rc-gran-check" aria-hidden="true"><svg viewBox="0 0 52 52"><circle cx="26" cy="26" r="24"/><path d="M15 27l8 8 15-17"/></svg></div>
                <h2>${pago ? (r.tipo === "giftcard" ? "¡Tarjeta lista!" : "¡Pago exitoso!") : "¡Recarga exitosa!"}</h2>
                <p class="rc-exito-monto"><span id="drcCuenta" data-hasta="${Number(r.monto)}">${Number.isInteger(Number(r.monto)) ? entero(r.monto) : dinero(r.monto)}</span> ${pago ? `a ${esc(nombre)}` : `para ${esc(formatoNumero(r.numero))}`}</p>
                <div class="rc-ticket">
                    ${dato(pago ? "Número" : "Compañía", esc(pago ? refBonita(sv, r.numero) : nombre))}
                    ${r.cargo ? dato("Cobrado al cliente", dinero(redondear(Number(r.monto) + Number(r.cargo)))) : ""}
                    ${r.pin ? dato("Código", esc(r.pin)) : ""}
                    ${dato("Folio", esc(r.folio || "—"))}
                    ${pago || window.nexoRecargasControl?.activo() ? "" : dato("Tu ganancia", `+${dinero(r.comision)}`, "rc-gana")}
                </div>
                <div class="rc-acciones"><button type="button" class="rc-principal" data-drc="nueva">${pago ? "Nuevo pago" : "Nueva recarga"}</button><button type="button" data-drc="comprobante" style="grid-column:1/-1">Mandar comprobante</button></div>
            </div></div>`;
    }

    // El monto "sube" como en la computadora.
    function contarMonto() {
        const cuenta = capa.querySelector("#drcCuenta");
        const hasta = Number(cuenta?.dataset.hasta) || 0;
        if (!cuenta || !hasta || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
        const t0 = performance.now(), formato = Number.isInteger(hasta) ? entero : dinero;
        const cuadro = ahora => { const k = Math.max(0, Math.min(1, (ahora - t0) / 900)); cuenta.textContent = formato(k < 1 ? Math.round(hasta * (1 - Math.pow(1 - k, 3))) : hasta); if (k < 1 && cuenta.isConnected) requestAnimationFrame(cuadro); };
        requestAnimationFrame(cuadro);
    }

    function pintar() {
        obtenerCapa();

        const contenido = pestana === "recargar" ? vistaRecargar()
            : pestana === "servicios" ? vistaServicios()
            : `<section class="drc-historial"><div class="drc-historial-cab"><h3>Historial</h3><small>${datos.historial.length} movimiento${datos.historial.length === 1 ? "" : "s"}</small></div>${datos.historial.length ? datos.historial.map(filaHistorial).join("") : `<p class="drc-nota">Todavía no hay movimientos.</p>`}</section>`;

        capa.innerHTML = `<div class="drc-marco">
            <header class="drc-cabecera">${window.nexoSoloRecargas ? `<span class="drc-atras drc-vacio"></span>` : `<button type="button" class="drc-atras" data-drc="atras" aria-label="Atrás">&larr;</button>`}<div class="drc-titulo"><h2>Recargas y servicios</h2><small>Tiempo aire, recibos y tarjetas</small></div>${window.nexoSoloRecargas ? `<button type="button" class="drc-atras" onclick="nexoEquipoSalir()" aria-label="Bloquear"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg></button>` : `<span class="drc-atras drc-vacio"></span>`}</header>
            <nav class="drc-tabs" role="tablist">${[["recargar", "Recargar"], ["servicios", "Servicios"], ["historial", "Historial"]].map(([id, n]) => `<button type="button" role="tab" aria-selected="${pestana === id}" class="${pestana === id ? "drc-tab-activa" : ""}" data-drc="tab" data-id="${id}">${n}</button>`).join("")}</nav>
            <main class="drc-cuerpo">${contenido}</main>
            ${hojaResultado()}
        </div>`;

        enlazar();
        contarMonto();
    }

    // ------------------------------------------------------------------
    // Acciones
    // ------------------------------------------------------------------
    // Cambia de apartado y, si es de escribir, abre el teclado (dentro del mismo toque, para que el iPhone lo permita).
    function irPaso(n) {
        cerrarLector();
        confirma = false;
        avisoLector = "";
        error = "";
        if (enServicios()) svc.paso = n; else paso = n;
        pintar();
        capa.querySelector("#drcNumero, #drcRef, #drcMontoSvc")?.focus();
    }

    function atras() {
        if (fase === "enviando") return;
        if (confirma) { confirma = false; return pintar(); }
        if (pestana === "recargar" && paso > 1) return irPaso(paso - 1);
        if (pestana === "servicios" && svc.paso > 1) return irPaso(svc.paso - 1);
        window.cerrarRecargasDueno();
    }

    function pedirConfirmacion() {
        confirma = true;
        avisoLector = "";
        document.activeElement?.blur?.();
        pintar();
    }

    // ---- Escanear el recibo ----
    function cerrarLector() {
        try { lector?.stop(); } catch (error) { /* ya estaba detenida */ }
        lector = null;
        capa?.querySelector(".drc-lector")?.remove();
    }

    // El recibo de CFE trae un codigo de 30 digitos: 01 + numero de servicio (12) + fecha limite (6) + importe (9) + control.
    // De ahi solo se toma el numero de servicio (se revisa en la pantalla siguiente).
    function referenciaDeCodigo(servicio, codigo) {
        const limpio = String(codigo || "").replace(servicio.campo.alfanumerico ? /[^A-Za-z0-9]/g : /\D/g, "");
        if (servicio.nombre.toUpperCase().startsWith("CFE") && servicio.campo.max === 12 && limpio.length === 30 && limpio.startsWith("01")) return limpio.slice(2, 14);
        return limpio.length >= servicio.campo.min && limpio.length <= servicio.campo.max ? limpio : "";
    }

    async function escanear() {
        document.activeElement?.blur?.();
        cerrarLector();

        const caja = document.createElement("div");
        caja.className = "drc-lector";
        caja.innerHTML = `<div class="drc-lector-video"><video playsinline muted></video></div><p>Apunta al código de barras del recibo</p><button type="button">Cancelar</button>`;
        capa.querySelector(".drc-marco").appendChild(caja);
        caja.querySelector("button:last-of-type").addEventListener("click", cerrarLector);

        try {
            const abierto = await window.iniciarLectorCodigosDueno(caja.querySelector("video"), codigo => {
                if (!caja.isConnected) return;
                const referencia = referenciaDeCodigo(svcServicio(), codigo);
                cerrarLector();
                if (!referencia) { avisoLector = "Ese código no es el de este servicio. Escribe el número."; pintar(); return; }
                svc.referencia = referencia;
                // El codigo trae el importe: se pone solo.
                svc.monto = String(window.nexoImporteRecibo?.(codigo) || "");
                pedirConfirmacion();
            });
            if (caja.isConnected) lector = abierto; else abierto.stop();
        } catch (error) {
            cerrarLector();
            avisoLector = "No se pudo abrir la cámara. Escribe el número.";
            pintar();
        }
    }

    async function enviar(llamada) {
        error = "";
        fase = "enviando";
        pintar();

        const respuesta = await llamada();
        resultado = respuesta;
        fase = "listo";

        if (respuesta.ok || respuesta.pendiente) datos = await adaptador.estado();
        if (respuesta.ok && navigator.vibrate) navigator.vibrate([60, 40, 60]);
        if (!respuesta.ok && !respuesta.pendiente && navigator.vibrate) navigator.vibrate(300);

        pintar();
    }

    // Tiendas con equipo: quien lo hace y su NIP (ver js/recargas-quien.js).
    let firmando = false;

    async function firmar(datosOperacion) {
        if (!window.nexoRecargasControl) return { pase: null };
        if (firmando) return null;
        firmando = true;
        try { return await window.nexoRecargasControl.firmar(datosOperacion); } finally { firmando = false; }
    }

    async function recargar() {
        if (fase !== "captura" || validar()) return;
        const firma = await firmar({ tipo: "recarga", compania: (operadora(eleg.operadora) || {}).nombre, numero: eleg.numero, monto: eleg.monto });
        if (firma) enviar(() => adaptador.recargar({ operadora: eleg.operadora, numero: eleg.numero, monto: eleg.monto, pase: firma.pase }));
    }

    async function pagar() {
        if (fase !== "captura" || validarSvc()) return;
        const x = svcServicio();
        const monto = svcMonto();
        const firma = await firmar({ tipo: x.categoria === "GiftCards" ? "giftcard" : "servicio", compania: x.nombre, numero: svc.referencia, monto });
        if (firma) enviar(() => adaptador.pagar({ carrierId: x.id, producto: svcProducto().codigo, referencia: svc.referencia, monto, pase: firma.pase }));
    }

    // Con cuenta propia de Taecel: los datos para depositar. Con saldo comprado al distribuidor: se le paga a él.
    async function agregarSaldo() {
        if (modo === "demostracion") return window.alert("Las recargas reales todavía no están activas en este negocio.");
        try {
            const cuenta = await fetchAutenticado("/recargas/mi-cuenta");
            if (cuenta?.ok) return window.nexoDeposito(cuenta, enServicios() ? "servicios" : "aire");
        } catch (fallo) {
            if (fallo.status === 403 || fallo.datos?.status === 403) return window.alert("Solo el dueño del negocio puede agregar saldo.");
        }
        window.alert("Tu saldo se compra con tu distribuidor: págale y él te lo abona. Se actualiza solo.");
    }

    function nueva() {
        if (enServicios()) reiniciarSvc(); else reiniciarRecarga();
        pintar();
    }

    // Imagen con los logos para mandarle al cliente (del resultado o de cualquier operacion exitosa del historial).
    function comprobante(r) {
        if (!r) return;
        const pago = esPago(r);
        const sv = pago ? servicioPorId(String(r.operadora || "").replace(/^c/, "")) : null;
        const o = pago ? null : operadora(r.operadora) || OPERADORAS[0];
        const tarjeta = r.tipo === "giftcard";
        window.nexoComprobante.abrir({
            negocio: (document.getElementById("duenoNegocio")?.textContent || "").trim(),
            tipo: tarjeta ? "tarjeta" : pago ? "pago" : "recarga",
            compania: pago ? sv?.nombre || "Servicio" : o.nombre,
            carrierId: pago ? sv?.id || "" : /^c\d+$/.test(r.operadora || "") ? r.operadora.slice(1) : CARRIER_IDS[window.NexoPaquetes.marcaDe(r.operadora || "")] || CARRIER_IDS[o.id] || "",
            monto: r.monto, cargo: r.cargo, folio: r.folio, fecha: r.t, pin: r.pin,
            referencia: pago && !tarjeta ? refBonita(sv, r.numero) : formatoNumero(r.numero),
            prueba: modo !== "produccion",
            servicio: pago ? String(r.operadora || "").replace(/^c/, "") : "", numero: r.numero,
            pedir: fetchAutenticado
        });
    }

    function whatsapp() {
        const r = resultado?.registro;
        if (!r) return;

        if (esPago(r)) {
            const x = servicioPorId(String(r.operadora || "").replace(/^c/, ""));
            const texto = r.tipo === "giftcard"
                ? `Tu tarjeta ${x?.nombre || ""} de ${dinero(r.monto)}. Código: ${r.pin || ""}. ¡Gracias!`
                : `Tu pago de ${dinero(r.monto)} a ${x?.nombre || "tu servicio"} quedó hecho. Folio ${r.folio || ""}. ¡Gracias!`;
            nexoWA.enviar({ telefono: r.tipo === "giftcard" ? r.numero : "", texto });
            return;
        }

        const nombre = (operadora(r.operadora) || OPERADORAS[0]).nombre;
        nexoWA.enviar({ telefono: r.numero, texto: `Tu recarga de ${dinero(r.monto)} ${nombre} fue exitosa. Folio ${r.folio || ""}. ¡Gracias!` });
    }

    async function consultar(id) {
        const registro = await adaptador.consultar?.(id);

        if (registro && registro.estado === "exitosa") { resultado = { ok: true, registro }; datos = await adaptador.estado(); }
        else if (registro && registro.estado === "fallida") { resultado = null; fase = "captura"; error = registro.mensaje || "No se completó."; datos = await adaptador.estado(); }

        pintar();
    }

    function alTocar(el) {
        const accion = el.dataset.drc;

        if (accion === "atras") return atras();
        if (accion === "entendido") { error = resultado?.error || "No se pudo completar."; resultado = null; fase = "captura"; return pintar(); }
        if (accion === "escanear") return escanear();
        if (accion === "saldo") return agregarSaldo();
        if (accion === "bolsas") return window.nexoBolsas({ universal: datos.saldo, servicios: datos.saldoServicios });
        if (accion === "si-numero") return irPaso(3);
        if (accion === "corregir") { confirma = false; pintar(); capa.querySelector("#drcNumero, #drcRef")?.focus(); return; }
        if (accion === "tab") { cerrarLector(); confirma = false; avisoLector = ""; pestana = el.dataset.id; fase = "captura"; resultado = null; error = ""; return pintar(); }
        if (accion === "tipo") { eleg.operadora = el.dataset.id; eleg.monto = null; return pintar(); }
        if (accion === "ir") return irPaso(Number(el.dataset.paso));
        if (accion === "operadora") {
            eleg.operadora = el.dataset.id;
            const o = operadora(eleg.operadora);
            if (o && !o.montos.includes(eleg.monto)) eleg.monto = null;
            if (catalogo && eleg.operadora === "otra") return pintar(); // falta elegir cual en la lista
            return irPaso(2);
        }
        if (accion === "frecuente") { eleg.numero = el.dataset.numero; return pedirConfirmacion(); }
        if (accion === "seguir-numero") { if (eleg.numero.length === 10) pedirConfirmacion(); return; }
        if (accion === "monto") { eleg.monto = Number(el.dataset.monto); return irPaso(4); }
        if (accion === "recargar") return recargar();
        if (accion === "svc-cat") { svc.categoria = el.dataset.id; svc.busca = ""; svc.todos = false; return pintar(); }
        if (accion === "svc-todos") { svc.todos = true; return pintar(); }
        if (accion === "svc-pick") {
            if (svc.id !== el.dataset.id) Object.assign(svc, { id: el.dataset.id, referencia: "", monto: "", codigo: null });
            return irPaso(2);
        }
        if (accion === "svc-reciente") { svc.referencia = el.dataset.ref; return pedirConfirmacion(); }
        if (accion === "svc-seguir-ref") { if (svcRefValida()) pedirConfirmacion(); return; }
        if (accion === "svc-monto") { svc.codigo = el.dataset.codigo; return irPaso(4); }
        if (accion === "svc-seguir-monto") { if (svcMontoValido()) irPaso(4); return; }
        if (accion === "pagar") return pagar();
        if (accion === "nueva") return nueva();
        if (accion === "whatsapp") return whatsapp();
        if (accion === "comprobante") {
            const id = el.dataset.id;
            return comprobante(id ? (datos.historial || []).find(r => String(r.id) === id) : resultado?.registro);
        }
        if (accion === "consultar") return consultar(el.dataset.id);
        if (accion === "repetir") {
            const r = datos.historial.find(x => x.id === el.dataset.id);
            if (!r) return;
            eleg = { operadora: r.operadora, numero: r.numero, monto: r.monto };
            pestana = "recargar";
            fase = "captura";
            resultado = null;
            return irPaso(4);
        }
    }

    // Al escribir solo se actualizan la caja y el boton Continuar (no se redibuja todo: el teclado no se cierra).
    function alEscribir(valido, boton) {
        capa.querySelector("#drcNumeroCaja")?.classList.toggle("drc-ok", valido);
        const b = capa.querySelector(`[data-drc="${boton}"]`);
        if (b) b.disabled = !valido;
    }

    function enlazar() {
        capa.querySelectorAll("[data-drc]").forEach(el => el.addEventListener("click", () => alTocar(el)));

        const numero = capa.querySelector("#drcNumero");
        numero?.addEventListener("input", () => {
            eleg.numero = soloDigitos(numero.value);
            numero.value = formatoNumero(eleg.numero);
            alEscribir(eleg.numero.length === 10, "seguir-numero");
        });
        numero?.addEventListener("keydown", e => { if (e.key === "Enter" && eleg.numero.length === 10) pedirConfirmacion(); });

        const ref = capa.querySelector("#drcRef");
        ref?.addEventListener("input", () => {
            const campo = svcServicio().campo;
            svc.referencia = ref.value.replace(campo.alfanumerico ? /[^A-Za-z0-9]/g : /\D/g, "").slice(0, campo.max);
            ref.value = svc.referencia;
            svc.monto = "";
            alEscribir(svcRefValida(), "svc-seguir-ref");
        });
        ref?.addEventListener("keydown", e => { if (e.key === "Enter" && svcRefValida()) pedirConfirmacion(); });

        const monto = capa.querySelector("#drcMontoSvc");
        monto?.addEventListener("input", () => {
            monto.value = monto.value.replace(",", ".").replace(/[^\d.]/g, "").replace(/(\..*)\./g, "$1");
            svc.monto = monto.value;
            alEscribir(svcMontoValido(), "svc-seguir-monto");
        });
        monto?.addEventListener("keydown", e => { if (e.key === "Enter" && svcMontoValido()) irPaso(4); });

        const busca = capa.querySelector("#drcBusca");
        busca?.addEventListener("input", () => {
            svc.busca = busca.value;
            const grid = capa.querySelector("#drcGridSvc");
            grid.innerHTML = htmlGridSvc();
            grid.querySelectorAll("[data-drc]").forEach(el => el.addEventListener("click", () => alTocar(el)));
        });

        const otra = capa.querySelector("#drcOtra");
        otra?.addEventListener("change", () => {
            eleg.operadora = otra.value || "otra";
            eleg.monto = null;
            if (otra.value) irPaso(2); else pintar();
        });
    }

    window.drcEstado = () => ({ modo, saldo: datos.saldo });

    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", iniciarTarjeta); else iniciarTarjeta();
})();
