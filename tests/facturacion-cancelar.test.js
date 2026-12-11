// Cancelacion de facturas: se prueba con un proveedor de mentira (sin Facturama).
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { pool, crearNegocioPrueba, borrarNegocioPrueba } = require("./helpers/negocio-prueba");
const cancelacion = require("../facturacion-cancelar");

let negocio;

async function crearFactura(estado = "timbrada") {
    const venta = (await pool.query(
        `INSERT INTO public.historial_ventas (negocio_id, total, subtotal, descuento, metodo_pago, productos, estado, fecha)
         VALUES ($1, 116, 116, 0, 'efectivo', '[]'::jsonb, 'completada', NOW()) RETURNING id`, [negocio.negocioId])).rows[0];
    return (await pool.query(
        `INSERT INTO public.facturas_cfdi (negocio_id, historial_venta_id, receptor_rfc, receptor_nombre, receptor_uso_cfdi,
                receptor_regimen_fiscal, receptor_codigo_postal, estado, subtotal, total, facturama_id)
         VALUES ($1, $2, 'XAXX010101000', 'PRUEBA', 'S01', '616', '34000', $3, 100, 116, 'fx1') RETURNING id`,
        [negocio.negocioId, venta.id, estado])).rows[0].id;
}

const fila = async id => (await pool.query("SELECT estado, cancelacion_motivo, cancelacion_solicitada_at, cancelada_at, acuse_cancelacion FROM public.facturas_cfdi WHERE id = $1", [id])).rows[0];
const pac = (estado, cancelada = false) => {
    const llamadas = [];
    return {
        llamadas,
        cancelarCfdi: async (id, motivo) => { llamadas.push([id, motivo]); return { ok: true, estado, acuse: estado === "canceled" ? "<acuse/>" : null }; },
        consultarCfdi: async () => ({ ok: true, cancelada })
    };
};
const pedir = (facturaId, motivo = "02") => ({ negocioId: negocio.negocioId, facturaId, motivo, quien: "Prueba" });

before(async () => {
    negocio = await crearNegocioPrueba("cancelar-cfdi");
    await cancelacion.asegurar(pool);
});

after(async () => {
    if (negocio) {
        await pool.query("DELETE FROM public.facturas_cfdi WHERE negocio_id = $1", [negocio.negocioId]);
        await borrarNegocioPrueba(negocio.negocioId);
    }
    await pool.end();
});

test("cancelada de inmediato: queda cancelada con motivo y acuse, y no se manda dos veces", async () => {
    const id = await crearFactura();
    const deps = pac("canceled");
    assert.equal((await cancelacion.cancelar(pool, pedir(id), deps)).estado, "cancelada");
    assert.equal((await cancelacion.cancelar(pool, pedir(id), deps)).estado, "cancelada");
    assert.deepEqual(deps.llamadas, [["fx1", "02"]]);
    const f = await fila(id);
    assert.equal(f.estado, "cancelada");
    assert.equal(f.cancelacion_motivo, "02");
    assert.equal(f.acuse_cancelacion, "<acuse/>");
    assert.ok(f.cancelada_at);
});

test("si el cliente debe aceptar, sigue timbrada y pendiente hasta que se confirme", async () => {
    const id = await crearFactura();
    assert.equal((await cancelacion.cancelar(pool, pedir(id), pac("pending"))).estado, "pendiente");
    let f = await fila(id);
    assert.equal(f.estado, "timbrada");
    assert.ok(f.cancelacion_solicitada_at);
    assert.equal((await cancelacion.revisar(pool, pedir(id), pac("pending", false))).estado, "pendiente");
    assert.equal((await cancelacion.revisar(pool, pedir(id), pac("pending", true))).estado, "cancelada");
    f = await fila(id);
    assert.equal(f.estado, "cancelada");
});

test("rechazos: motivo invalido, SAT no la deja, otro negocio y factura con error", async () => {
    const id = await crearFactura();
    assert.equal((await cancelacion.cancelar(pool, pedir(id, "01"), pac("canceled"))).status, 400);
    assert.equal((await cancelacion.cancelar(pool, pedir(id), pac("active"))).ok, false);
    assert.equal((await fila(id)).estado, "timbrada");
    assert.equal((await cancelacion.cancelar(pool, { ...pedir(id), negocioId: negocio.negocioId + 999999 }, pac("canceled"))).status, 404);
    const conError = await crearFactura("error");
    assert.equal((await cancelacion.cancelar(pool, pedir(conError), pac("canceled"))).status, 400);
});
