// Cancelacion de facturas CFDI ante el SAT, a traves del PAC.
// deps = { cancelarCfdi, consultarCfdi } (se inyectan para probarlo sin Facturama y para el negocio de demostracion).
const fs = require("fs");
const path = require("path");
const { cancelarCfdi, consultarCfdi } = require("./facturama-client");
const { pacPara } = require("./facturacion-demo");

// Solo los motivos que no exigen emitir antes otra factura (01 la pide) ni una factura global (04).
const MOTIVOS = [
    { clave: "02", nombre: "Tiene un error (RFC, nombre, importes...)" },
    { clave: "03", nombre: "La venta no se realizó" }
];

let listo = null;
function asegurar(pool) {
    if (!listo) {
        listo = pool.query(fs.readFileSync(path.join(__dirname, "migrations", "20261211_cancelacion_cfdi.sql"), "utf8")).catch(error => {
            listo = null;
            throw error;
        });
    }
    return listo;
}

const falla = (status, error) => ({ ok: false, status, error });

// Un candado por factura: dos clics (o dos equipos) al mismo tiempo no mandan dos cancelaciones.
async function conFactura(pool, negocioId, facturaId, trabajo) {
    await asegurar(pool);
    const cliente = await pool.connect();
    try {
        await cliente.query("BEGIN");
        const factura = (await cliente.query(
            `SELECT id, estado, facturama_id, cancelacion_motivo, cancelacion_solicitada_at
             FROM public.facturas_cfdi WHERE id = $1 AND negocio_id = $2 FOR UPDATE`, [facturaId, negocioId])).rows[0];
        if (!factura) return falla(404, "Factura no encontrada.");
        if (factura.estado === "cancelada") return { ok: true, estado: "cancelada" };
        if (factura.estado !== "timbrada") return falla(400, "Solo se pueden cancelar facturas timbradas.");
        const resultado = await trabajo(cliente, factura);
        await cliente.query("COMMIT");
        return resultado;
    } finally {
        await cliente.query("ROLLBACK").catch(() => {});
        cliente.release();
    }
}

async function marcarCancelada(cliente, facturaId, quien, acuse) {
    await cliente.query(
        `UPDATE public.facturas_cfdi SET estado = 'cancelada', cancelada_at = NOW(),
                cancelada_por = COALESCE($2, cancelada_por), acuse_cancelacion = COALESCE($3, acuse_cancelacion)
         WHERE id = $1`, [facturaId, quien || null, acuse || null]);
    return { ok: true, estado: "cancelada" };
}

async function cancelar(pool, { negocioId, facturaId, motivo, quien }, deps) {
    if (!MOTIVOS.some(m => m.clave === motivo)) return falla(400, "Elige el motivo de la cancelación.");

    return conFactura(pool, negocioId, facturaId, async (cliente, factura) => {
        if (!factura.facturama_id && !deps.simulado) return falla(400, "Esta factura no tiene el identificador del proveedor; cancélala directo en el portal del SAT.");

        const respuesta = await deps.cancelarCfdi(factura.facturama_id, motivo);
        if (!respuesta.ok) return falla(400, respuesta.error || "No se pudo cancelar la factura.");

        if (respuesta.estado === "canceled") {
            await cliente.query(`UPDATE public.facturas_cfdi SET cancelacion_motivo = $2, cancelacion_solicitada_at = COALESCE(cancelacion_solicitada_at, NOW()) WHERE id = $1`, [factura.id, motivo]);
            return marcarCancelada(cliente, factura.id, quien, respuesta.acuse);
        }
        if (respuesta.estado === "pending") {
            await cliente.query(`UPDATE public.facturas_cfdi SET cancelacion_motivo = $2, cancelacion_solicitada_at = COALESCE(cancelacion_solicitada_at, NOW()), cancelada_por = $3 WHERE id = $1`, [factura.id, motivo, quien || null]);
            return { ok: true, estado: "pendiente" };
        }
        // "active" u otra respuesta: la factura sigue vigente.
        return falla(400, respuesta.mensaje || "El SAT no permite cancelar esta factura (puede tener otros documentos relacionados).");
    });
}

// Para una cancelacion que esperaba la respuesta del cliente.
async function revisar(pool, { negocioId, facturaId }, deps) {
    return conFactura(pool, negocioId, facturaId, async (cliente, factura) => {
        if (!factura.cancelacion_solicitada_at) return { ok: true, estado: "timbrada" };
        const respuesta = await deps.consultarCfdi(factura.facturama_id);
        if (!respuesta.ok) return falla(400, respuesta.error || "No se pudo revisar la cancelación.");
        return respuesta.cancelada ? marcarCancelada(cliente, factura.id, null, null) : { ok: true, estado: "pendiente" };
    });
}

// Cancelar pide el PIN de administrador; seis intentos malos seguidos bloquean al negocio cinco minutos.
function registrarRutas(app, { pool, requerirAccesoNegocio, negocioIdDeRequest, validarPinAdministrador, responderError }) {
    const fallos = new Map();
    const atender = trabajo => async (req, res) => {
        try {
            const negocioId = negocioIdDeRequest(req);
            const facturaId = Number(req.params.id);
            if (!negocioId) { res.status(401).json({ ok: false, error: "Este equipo no esta vinculado a ningun negocio" }); return; }
            if (!Number.isInteger(facturaId)) { res.status(400).json({ ok: false, error: "Factura invalida" }); return; }
            await trabajo(req, res, { negocioId, facturaId }, await pacPara(pool, negocioId, { cancelarCfdi, consultarCfdi }));
        } catch (error) {
            responderError(res, error);
        }
    };
    const responder = (res, resultado) => res.status(resultado.ok ? 200 : resultado.status).json(resultado);

    app.post("/facturacion/:id/cancelar", requerirAccesoNegocio, atender(async (req, res, ids, pac) => {
        const previo = fallos.get(ids.negocioId);
        const vigente = previo && Date.now() - previo.desde < 5 * 60 * 1000 ? previo : null;
        if (vigente && vigente.veces >= 6) { res.status(429).json({ ok: false, error: "Demasiados intentos. Espera unos minutos." }); return; }
        if (!await validarPinAdministrador(pool, ids.negocioId, req.body?.pin)) {
            fallos.set(ids.negocioId, { desde: vigente?.desde || Date.now(), veces: (vigente?.veces || 0) + 1 });
            res.status(403).json({ ok: false, error: "PIN de administrador incorrecto." });
            return;
        }
        fallos.delete(ids.negocioId);
        responder(res, await cancelar(pool, {
            ...ids,
            motivo: String(req.body?.motivo || ""),
            quien: req.negocioAutenticado?.persona_nombre || req.negocioDispositivo?.nombre || null
        }, pac));
    }));

    app.post("/facturacion/:id/revisar-cancelacion", requerirAccesoNegocio, atender(async (req, res, ids, pac) => {
        responder(res, await revisar(pool, ids, pac));
    }));
}

module.exports = { MOTIVOS, asegurar, cancelar, revisar, registrarRutas };
