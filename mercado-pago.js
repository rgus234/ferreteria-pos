// Lo que Nexo le pide a Mercado Pago (cobro con terminal Point, API de Orders, y el permiso de cada negocio).
// Aqui no se guarda nada ni se imprimen llaves.

const crypto = require("crypto");

const API = () => process.env.MP_API || "https://api.mercadopago.com";
const TERMINAL_VIRTUAL = "NEWLAND_N950__SBX0000001";

async function llamar(ruta, { token, metodo = "GET", cuerpo, encabezados = {} } = {}) {
    const respuesta = await fetch(API() + ruta, {
        method: metodo,
        headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}), ...encabezados },
        body: cuerpo ? JSON.stringify(cuerpo) : undefined,
        signal: AbortSignal.timeout(15000)
    });
    const texto = await respuesta.text();
    let datos = {};
    try { datos = texto ? JSON.parse(texto) : {}; } catch { /* respuesta sin JSON */ }
    if (!respuesta.ok) {
        const primero = datos.errors?.[0] || datos;
        const error = new Error(primero.message || `Mercado Pago respondio ${respuesta.status}`);
        error.estatus = respuesta.status;
        error.codigo = primero.code || datos.error || "";
        throw error;
    }
    return datos;
}

const estadoNexo = estado => ({ processed: "aprobado", failed: "rechazado", canceled: "cancelado", refunded: "cancelado", expired: "vencido" })[estado] || "esperando";

const crearOrden = (token, { monto, referencia, terminalId }) => llamar("/v1/orders", {
    token,
    metodo: "POST",
    encabezados: { "X-Idempotency-Key": crypto.randomUUID() },
    cuerpo: {
        type: "point",
        external_reference: referencia,
        expiration_time: "PT3M",
        transactions: { payments: [{ amount: Number(monto).toFixed(2) }] },
        config: { point: { terminal_id: terminalId, print_on_terminal: "no_ticket" } },
        description: "Venta en Nexo POS"
    }
});

const verOrden = (token, id) => llamar(`/v1/orders/${encodeURIComponent(id)}`, { token });

// Si la terminal ya la tiene, Mercado Pago solo la marca "por cancelar": la confirmacion llega despues.
const cancelarOrden = (token, id) => llamar(`/v1/orders/${encodeURIComponent(id)}/cancel`, {
    token,
    metodo: "POST",
    encabezados: { "X-Idempotency-Key": crypto.randomUUID(), "x-allow-cancelable-status": "at_terminal" }
});

// Solo en pruebas: hace como que el cliente pago o le rechazaron la tarjeta.
const simularOrden = (token, id, resultado) => llamar(`/v1/orders/${encodeURIComponent(id)}/events`, {
    token,
    metodo: "POST",
    cuerpo: resultado === "aprobado"
        ? { status: "processed", payment_method_type: "debit_card", payment_method_id: "debvisa" }
        : { status: "failed", payment_method_type: "debit_card", payment_method_id: "debvisa", status_detail: "insufficient_amount" }
});

const listarTerminales = async token => (await llamar("/terminals/v1/list?limit=50&offset=0", { token })).data?.terminals || [];

const modoTerminal = (token, id, modo) => llamar("/terminals/v1/setup", { token, metodo: "PATCH", cuerpo: { terminals: [{ id, operating_mode: modo }] } });

function urlAutorizacion({ estado, redireccion }) {
    const parametros = new URLSearchParams({ client_id: process.env.MP_CLIENT_ID, response_type: "code", platform_id: "mp", state: estado, redirect_uri: redireccion });
    return `https://auth.mercadopago.com/authorization?${parametros}`;
}

const pedirToken = cuerpo => llamar("/oauth/token", { metodo: "POST", cuerpo: { client_id: process.env.MP_CLIENT_ID, client_secret: process.env.MP_CLIENT_SECRET, ...cuerpo } });

module.exports = { TERMINAL_VIRTUAL, estadoNexo, crearOrden, verOrden, cancelarOrden, simularOrden, listarTerminales, modoTerminal, urlAutorizacion, pedirToken };
