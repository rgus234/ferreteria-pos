// Funciones nuevas (beta) por negocio en la computadora. Todo nace apagado; el dueño las enciende en Nexo -> Funciones nuevas.
// Otros modulos preguntan con funcionBeta("mapa_tienda") y los botones marcados con data-beta="clave" se muestran solo si esta encendida.
(function () {
    let funciones = {};
    let nombres = {};
    let cargada = false;
    let intentos = 0;

    const DESCRIPCIONES = {
        mapa_tienda: "Pasillos, estantes y bodega: dónde está cada producto, resurtir de bodega y revisar los conteos que se hacen en el celular.",
        recibir_por_marca: "Recibir mercancía por marca, con la factura del correo a la vista y sin contarla dos veces.",
        inicio_pendientes: "En el Inicio: stock crítico, créditos y facturas por recibir como tarjetas que llevan directo a resolverlos. En una tienda de abarrotes, “Crédito” se llama “Fiado”.",
        diseno_nuevo: "Un diseño más limpio, con menos cajas y más aire. Se puede apagar en cualquier momento.",
        envases: "Cerveza y refresco de vidrio: en cada producto anotas cuánto vale el envase y, en la venta, un botón “Trae envase” descuenta ese importe cuando el cliente devuelve el vacío.",
        alcohol: "Abarrotes: aviso de “solo mayores de 18 años” al cobrar bebidas alcohólicas y, si lo configuras, un horario en que no se venden (un administrador puede autorizar con su PIN).",
        bascula: "Al pesar (jamón, tornillos, lo que se vende por kilo): vender por importe (“quiero $50”) y, si conectas una báscula digital, el peso en vivo con una barra que va de rojo a verde hasta llegar a la meta.",
        recargas: "Venta de tiempo aire: elige la compañía, escribe el número, elige el monto y recarga. Muestra tu saldo, tu ganancia y tus últimas recargas. Por ahora funciona en modo demostración (no recarga ni cobra nada de verdad) hasta conectar al proveedor.",
        vendedor_market: "Para vender en Nexo Market sin punto de venta: el menú se queda con Inicio (con los pasos para publicar tu tienda), Mi mercancía, Pedidos de Market, Mi tienda en línea y Configuración.",
        solo_mostrador: "Nexo Mostrador, para negocios chicos: el menú se queda con lo necesario (Inicio sencillo, Mostrador de precios, Mi mercancía —escaneas y solo pones el precio—, Recargas y Proveedores). No borra nada: se puede apagar y vuelve el menú completo.",
        conteo_existencias: "Para negocios con Nexo Mostrador: llevar la cuenta de cuántas piezas hay de cada producto. Prendida, aparece “Cuántas tienes” al meter mercancía, el aviso “Se está acabando” y las sugerencias de pedido. Apagada, solo se trabaja con foto y precio.",
        mostrador: "Pantalla completa para un monitor junto a la caja: escaneas un producto y ves su foto y su precio en grande; con “+” vas sumando una cuenta con su total. No cobra ni mueve el inventario. Aparece un botón “Mostrador de precios” abajo a la izquierda (o Ctrl+Alt+M).",
        pedidos_unico: "Una sola puerta “Pedidos” con tres tarjetas: Crear pedido (eliges la marca y anotas cuánto quieres de cada producto), Sugerir pedido (lo que Nexo calcula con tus ventas) y Pedidos hechos (los que ya guardaste). Solo abarrotes.",
        minimos_ventas: "Con lo que de verdad vendes, Nexo propone cuánto conviene tener como mínimo y como máximo de cada producto (para que Qué pedir y Sugerir pedido pidan bien). Tú eliges cuáles aplicar y se puede deshacer.",
        unir_proveedores: "Une los proveedores que están repetidos o mal escritos (Diprofer y DIPROFER MX, Gafi y Gagi): sus productos y facturas pasan al que eliges, no se borra nada y se puede deshacer.",
        precios_lote: "Actualizar precios de varios productos a la vez (por marca, categoría, proveedor o los que elijas), con vista previa, historial de cada cambio y Deshacer.",
        agenda_pagos: "Lo que recibes “a deber” queda como cuenta por pagar con su fecha límite (Nexo la sugiere con los días de crédito de cada proveedor) y una agenda te muestra qué pagar y cuándo: vencido, esta semana, este mes. Desde ahí liquidas con efectivo o transferencia. Requiere Finanzas avanzadas.",
        llegada_sin_factura: "Para proveedores que nunca dan factura (Gafi, la camioneta de escobas y mallas): en cada proveedor eliges “No da factura” y lo que recibes de él se cierra al momento, sin quedarse esperando una factura que no va a llegar.",
        catalogo_productos: "Catálogo de tus productos en PDF: eliges categorías de Nexo y se arma un catálogo con foto, nombre, descripción, precio (público, medio mayoreo o distribuidor) y código de barras, para mandarlo a tus clientes o imprimirlo.",
        proveedores_nuevo: "Proveedores en tarjetas: contacto, última compra, lo que le debes, días de crédito y pedidos por recibir, con botones de Pedir, WhatsApp y Llamar, y una ficha con pestañas (Resumen, Productos, Precios, Compras, Pagos).",
        autofactura: "Tus clientes piden su factura solos: en el ticket sale un link y un QR; el cliente pone el código del ticket y el total, llena sus datos fiscales y recibe el PDF y el XML en su correo, sin que tú hagas nada. Requiere tener activa la Facturación electrónica (con tu certificado). No se enciende sola: la prendes tú cuando todo esté listo.",
        gafi_captura: "Pantalla para el administrador: busca un producto de la lista de Gafi, escanea el código de barras de su empaque y tómale su foto, para ir completando el catálogo.",
        catalogo_por_proveedor: "En Agregar producto, el proveedor que eliges (Diprofer, Gafi, Truper) manda: solo busca en su catálogo y con sus códigos, para que no se crucen productos de distintos proveedores.",
        recibir_facil: "Al recibir, primero preguntas cómo llegó (con factura, con un pedido tuyo o solo escanear) y la lista se pinta al escanear: verde completo, rojo falta, amarillo sobra. Necesita “Recibir mercancía en un solo lugar”.",
        recepcion_unica: "Recibir mercancía en un solo lugar (ferretería): escaneas lo que llega y, si hay factura, la subes ahí mismo o llega sola de tu correo; sin elegir antes si tienes factura o no. Las facturas de hace más de 3 semanas se apartan.",
        paquetes_granel: "Productos sueltos: una lista de lo que se vende sin código (tornillería por kilo, cable o manguera por metro, thinner por litro, copias…) para darlo de alta de un jalón, con su precio y su unidad. La lista cambia según el tipo de negocio y puedes agregar los tuyos.",
        escaneo_continuo: "Escaneo continuo al recibir: al escanear lo que llegó suena un pitido por cada pieza (distinto si sobra, si el código no está en la factura o si ya llegó todo), el producto escaneado se ilumina, siempre se ve cuántas piezas faltan y el cursor nunca se pierde. Se puede silenciar.",
        armado: "Convierte producto a granel en bolsitas o porciones (churros, azúcar, jamón en paquetes): al armar 20 bolsitas baja el granel y suben las bolsitas, con merma y un botón para deshacer. Además, extras rápidos en la venta (“+ salsa $2”) con un toque."
    };

    const esc = valor => String(valor ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

    // Cosas que solo tienen sentido en abarrotes: aunque esten encendidas (p. ej. con "_todas"), no se muestran en una ferreteria o papeleria.
    const SOLO_ABARROTES = ["envases", "alcohol"];
    function esAbarrotes() {
        let cfg = null;
        try { cfg = typeof configuracionNegocio === "function" ? configuracionNegocio() : null; } catch (error) { cfg = null; }
        const giros = [String(cfg?.perfilNegocio || ""), ...(Array.isArray(cfg?.girosActivos) ? cfg.girosActivos : [])].map(g => String(g).toLowerCase());
        if (!giros.some(Boolean)) return true; // sin dato del giro: no se esconde nada
        return giros.some(g => /abarrot|tienda|super/.test(g));
    }
    window.funcionBeta = clave => funciones[clave] === true && (!SOLO_ABARROTES.includes(clave) || esAbarrotes());
    window.recargarFuncionesBeta = () => cargar();
    let sinInterruptores = false; // ferreterias: todo aparece solo, sin la pantalla de Funciones nuevas
    window.funcionesSinInterruptor = () => sinInterruptores;

    function aplicar() {
        document.querySelectorAll("[data-beta]").forEach(el => { el.hidden = !String(el.dataset.beta).split(",").some(k => window.funcionBeta(k.trim())); });
        document.querySelectorAll("[data-beta-no]").forEach(el => { el.hidden = window.funcionBeta(el.dataset.betaNo); });
        document.querySelectorAll("[data-beta-texto]").forEach(el => { const [clave, texto] = String(el.dataset.betaTexto).split("|"); if (!el.dataset.textoOriginal) el.dataset.textoOriginal = el.textContent.trim(); el.textContent = window.funcionBeta(clave) ? texto : el.dataset.textoOriginal; });
        document.querySelectorAll('[data-shell-module="funciones-beta"]').forEach(el => { el.hidden = sinInterruptores; });
        document.documentElement.classList.toggle("diseno-nuevo", window.funcionBeta("diseno_nuevo"));

        document.dispatchEvent(new CustomEvent("nexo-funciones-beta", { detail: { ...funciones } }));
    }

    async function cargar() {
        try {
            const respuesta = await fetch("/funciones-beta");
            if (!respuesta.ok) return false;
            const datos = await respuesta.json();
            if (!datos.ok) return false;
            funciones = datos.funciones || {};
            nombres = datos.nombres || {};
            sinInterruptores = datos.sinInterruptores === true;
            cargada = true;
            aplicar();
            return true;
        } catch (error) {
            return false;
        }
    }

    // El equipo puede abrirse antes de iniciar sesion: se reintenta con calma hasta que haya sesion (y se detiene solo).
    async function intentar() {
        if (cargada || intentos++ > 60) return;
        if (!(await cargar())) setTimeout(intentar, 5000);
    }

    window.mostrarFuncionesBeta = async function () {
        if (typeof ocultarPantallasPrincipales === "function") ocultarPantallasPrincipales();
        const pantalla = document.getElementById("pantallaFuncionesBeta");
        if (!pantalla) return;
        pantalla.style.display = "block";
        if (typeof actualizarTopbarContexto === "function") actualizarTopbarContexto("Funciones nuevas", "Pruébalas aquí antes que nadie", "funciones-beta");

        await cargar();
        pintarPantalla(pantalla);
    };

    function pintarPantalla(pantalla) {
        pantalla.innerHTML = `<div class="fb-shell">
            <header class="fb-cab"><h2>Funciones nuevas</h2><p>Estas funciones están en prueba y empiezan <b>apagadas</b>. Enciende las que quieras probar en este negocio; puedes apagarlas cuando quieras y todo lo demás sigue igual.</p></header>
            <div class="fb-lista">${Object.keys(DESCRIPCIONES).filter(clave => clave !== "diseno_nuevo").map(clave => `<label class="fb-fila">
                <span class="fb-texto"><b>${esc(nombres[clave] || clave)}</b><small>${esc(DESCRIPCIONES[clave])}</small></span>
                <span class="fb-interruptor"><input type="checkbox" data-clave="${esc(clave)}" ${funciones[clave] ? "checked" : ""}><i></i></span>
            </label>`).join("")}</div>
            <p class="fb-nota" id="fbNota"></p>
        </div>`;

        document.dispatchEvent(new CustomEvent("nexo-funciones-beta-pantalla", { detail: { pantalla } }));

        pantalla.querySelectorAll("input[data-clave]").forEach(caja => caja.addEventListener("change", async () => {
            const nota = document.getElementById("fbNota");
            caja.disabled = true;

            try {
                const respuesta = await fetch("/funciones-beta", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ clave: caja.dataset.clave, activo: caja.checked }) });
                const datos = await respuesta.json().catch(() => ({}));
                if (!respuesta.ok || !datos.ok) throw new Error(datos.error || "No se pudo guardar.");
                funciones = datos.funciones || funciones;
                aplicar();
                if (nota) nota.textContent = caja.checked ? "Encendida. Ya aparece en el menú." : "Apagada.";
            } catch (error) {
                caja.checked = !caja.checked;
                if (nota) nota.textContent = error.message || "No se pudo guardar.";
            }

            caja.disabled = false;
        }));
    }

    document.addEventListener("DOMContentLoaded", intentar);
    if (document.readyState !== "loading") intentar();
})();
