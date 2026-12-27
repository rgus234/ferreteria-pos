// La configuracion del negocio (ticket, datos, pantalla de entrada) vive en negocios.ajustes_compartidos para que
// todas las computadoras vean lo mismo. Ver public/js/ajustes-negocio.js. Lo de cada aparato (impresora, ancho) no llega aqui.
const TEXTOS = ["nombre", "slogan", "telefono", "direccion", "transferTitular", "transferBanco", "transferCuenta", "moneda", "sucursal",
    "ticketAlineacion", "ticketNombre", "ticketSubtitulo", "mensajeTicket", "notaTicket", "sitioWebNegocio", "facebookNegocio", "instagramNegocio", "whatsappNegocio"];
const CASILLAS = ["mostrarLogoTicket", "mostrarNombreTicket", "mostrarDireccionTicket", "mostrarTelefonoTicket", "mostrarCajeroTicket",
    "mostrarBarcodeTicket", "mostrarQrTicket", "mostrarSitioWebTicket", "mostrarRedesTicket", "mostrarIvaTicket"];

function limpiarAjustes(entrada) {
    const salida = {};
    if (!entrada || typeof entrada !== "object") return salida;
    TEXTOS.forEach(k => { if (typeof entrada[k] === "string") salida[k] = entrada[k].slice(0, 500); });
    CASILLAS.forEach(k => { if (typeof entrada[k] === "boolean") salida[k] = entrada[k]; });
    if (Number.isFinite(entrada.duracionSesionHoras)) salida.duracionSesionHoras = entrada.duracionSesionHoras;
    if (entrada.entrada && typeof entrada.entrada === "object") {
        const e = {};
        ["reloj", "color", "fondo"].forEach(k => { if (typeof entrada.entrada[k] === "string") e[k] = entrada.entrada[k].slice(0, 20); });
        salida.entrada = e;
    }
    // Como se calculan y cobran los precios: la regla de los proveedores que dan un solo precio.
    if (entrada.precios && typeof entrada.precios === "object") {
        const p = entrada.precios, limpio = {};
        const pct = v => (Number.isFinite(v) && v >= 0 && v <= 500 ? v : null);
        // margen: % sobre lo que da el proveedor (medio mayoreo). Publico: pesos arriba del medio mayoreo, segun si es barato o caro.
        const pesos = v => Number.isFinite(v) && v >= 0 && v <= 100000;
        const g = p.gafi;
        if (g && typeof g === "object" && pct(g.margen) !== null) {
            limpio.gafi = { margen: g.margen };
            ["sumaBarato", "sumaCaro", "corte"].forEach(k => { if (pesos(g[k])) limpio.gafi[k] = g[k]; });
        }
        salida.precios = limpio;
    }
    return salida;
}

module.exports = function registrarAjustesNegocio({ app, pool, requerirAccesoNegocio, negocioActual, responderError }) {
    let columna = null;
    const asegurarColumna = () => (columna = columna || pool.query("ALTER TABLE public.negocios ADD COLUMN IF NOT EXISTS ajustes_compartidos JSONB NOT NULL DEFAULT '{}'::jsonb")
        .catch(error => { columna = null; throw error; }));

    app.get("/negocio-actual/ajustes", requerirAccesoNegocio, async (req, res) => {
        try {
            const negocio = await negocioActual(req);
            await asegurarColumna();
            const fila = await pool.query("SELECT ajustes_compartidos FROM public.negocios WHERE id = $1", [negocio.id]);
            res.json({ ok: true, slug: negocio.slug, color: negocio.color || null, logo: negocio.logo || null, ajustes: fila.rows[0]?.ajustes_compartidos || {} });
        } catch (error) {
            responderError(res, error);
        }
    });

    app.put("/negocio-actual/ajustes", requerirAccesoNegocio, async (req, res) => {
        try {
            const negocio = await negocioActual(req);
            await asegurarColumna();
            const nuevos = JSON.stringify(limpiarAjustes(req.body?.ajustes));
            // soloFaltantes: una computadora comparte lo que ya tenia sin pisar lo que otra ya habia guardado.
            const union = req.body?.soloFaltantes === true ? "$1::jsonb || ajustes_compartidos" : "ajustes_compartidos || $1::jsonb";
            const fila = await pool.query(`UPDATE public.negocios SET ajustes_compartidos = ${union}, updated_at = NOW() WHERE id = $2 RETURNING ajustes_compartidos`, [nuevos, negocio.id]);
            res.json({ ok: true, ajustes: fila.rows[0]?.ajustes_compartidos || {} });
        } catch (error) {
            responderError(res, error);
        }
    });
};
