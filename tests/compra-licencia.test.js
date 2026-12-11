// Compra en línea del pago único, con Stripe simulado. Correr contra la copia local (--env-file=.env.copia).
const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const { Pool } = require("pg");

const url = process.env.DATABASE_URL || "";
const local = /localhost|127\.0\.0\.1/.test(url);

test("compra de pago único: se activa solo con el pago confirmado, una sola vez, y se renueva", { skip: !local && "solo contra una base local" }, async (t) => {
    const correos = require("../email");
    const enviados = [];
    for (const nombre of ["enviarCorreoCompraLicencia", "enviarCorreoAvisoPiloto", "enviarCorreoRenovacion"]) {
        correos[nombre] = async (datos) => { enviados.push({ nombre, datos }); return { ok: true }; };
    }

    const registrar = require("../compra-licencia-server");
    const pool = new Pool({ connectionString: url });
    const correo = `compra-${Date.now()}@prueba.test`;
    const sesiones = [];
    const stripe = { checkout: { sessions: { create: async (d) => { sesiones.push(d); return { id: "cs_prueba_" + sesiones.length, url: "https://pago.test/" + sesiones.length }; } } }, subscriptions: { update: async () => ({}), retrieve: async () => ({}) } };
    const app = express();
    app.use(express.json());
    registrar(app, pool, { obtenerStripe: () => stripe, asegurarPrecio: async () => "price_prueba", sinReloj: true });
    await registrar.asegurarTabla(pool);
    const server = app.listen(0);
    const enviar = (ruta, cuerpo) => fetch(`http://127.0.0.1:${server.address().port}${ruta}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(cuerpo) });

    t.after(async () => {
        server.close();
        const ids = (await pool.query("SELECT id FROM public.negocios WHERE correo = $1", [correo])).rows.map(f => f.id);
        await pool.query("DELETE FROM public.compras_licencia WHERE correo = $1", [correo]);
        for (const tabla of ["negocio_giros", "licencias"]) await pool.query(`DELETE FROM public.${tabla} WHERE negocio_id = ANY($1)`, [ids]);
        await pool.query("DELETE FROM public.negocios WHERE id = ANY($1)", [ids]);
        await pool.end();
    });

    const datos = { tipo: "varias", nombre: "Prueba", negocio: "Ferretería de Prueba " + Date.now(), correo, telefono: "4420000000", giro: "ferreteria", password: "clave-de-prueba-1", aceptaTerminos: "on" };
    assert.equal((await enviar("/api/comprar-licencia", { ...datos, aceptaTerminos: false })).status, 400);
    assert.equal((await enviar("/api/comprar-licencia", { ...datos, tipo: "gratis" })).status, 400);
    assert.equal((await enviar("/api/comprar-licencia", datos)).status, 200);
    assert.equal(sesiones[0].line_items[0].price_data.unit_amount, 549900, "el precio lo pone el servidor");

    const sesion = { metadata: sesiones[0].metadata, payment_status: "unpaid", payment_intent: "pi_prueba_" + Date.now() };
    assert.equal(await registrar.activarDesdeSesion(pool, stripe, sesion), false, "OXXO sin pagar no activa");
    assert.equal((await pool.query("SELECT 1 FROM public.negocios WHERE correo = $1", [correo])).rows.length, 0);

    sesion.payment_status = "paid";
    assert.equal(await registrar.activarDesdeSesion(pool, stripe, sesion), true);
    assert.equal(await registrar.activarDesdeSesion(pool, stripe, sesion), false, "un aviso repetido no hace nada");

    const licencia = (await pool.query("SELECT l.* FROM public.licencias l JOIN public.negocios n ON n.id = l.negocio_id WHERE n.correo = $1", [correo])).rows;
    assert.equal(licencia.length, 1);
    assert.equal(licencia[0].fecha_vencimiento, null);
    assert.equal(licencia[0].pago_unico, "varias");
    const compra = () => pool.query("SELECT * FROM public.compras_licencia WHERE correo = $1 AND tipo = 'varias'", [correo]).then(r => r.rows[0]);
    assert.equal((await compra()).password_hash, null);
    const antes = (await compra()).respaldo_hasta;

    assert.equal((await enviar("/api/renovar-licencia", { correo: "nadie@prueba.test" })).status, 404);
    assert.equal((await enviar("/api/renovar-licencia", { correo })).status, 200);
    await registrar.activarDesdeSesion(pool, stripe, { metadata: sesiones.at(-1).metadata, payment_status: "paid" });
    assert.ok((await compra()).respaldo_hasta - antes > 360 * 24 * 3600 * 1000, "suma un año");

    await pool.query("UPDATE public.compras_licencia SET respaldo_hasta = NOW() + INTERVAL '10 days' WHERE correo = $1 AND tipo = 'varias'", [correo]);
    await registrar.revisarRenovaciones(pool);
    await registrar.revisarRenovaciones(pool);
    // Renta mensual: la cuenta se crea con la tarjeta guardada y sin cobro.
    const otro = "renta-" + correo;
    t.after(async () => {});
    assert.equal((await enviar("/api/contratar-renta", { ...datos, correo })).status, 409, "un correo con cuenta no se cobra dos veces");
    assert.equal((await enviar("/api/contratar-renta", { ...datos, correo: otro, negocio: "Renta " + Date.now() })).status, 200);
    assert.equal(sesiones.at(-1).subscription_data.trial_period_days, 30);
    await registrar.activarDesdeSesion(pool, stripe, { mode: "subscription", metadata: sesiones.at(-1).metadata, payment_status: "no_payment_required", customer: "cus_" + Date.now(), subscription: "sub_" + Date.now() });
    const renta = (await pool.query("SELECT l.*, n.id AS nid FROM public.licencias l JOIN public.negocios n ON n.id = l.negocio_id WHERE n.correo = $1", [otro])).rows[0];
    assert.ok(renta.stripe_subscription_id && renta.piloto && !renta.pago_unico);
    assert.ok(renta.fecha_vencimiento - Date.now() > 28 * 24 * 3600 * 1000);
    await pool.query("DELETE FROM public.compras_licencia WHERE correo = $1", [otro]);
    for (const tabla of ["negocio_giros", "licencias"]) await pool.query(`DELETE FROM public.${tabla} WHERE negocio_id = $1`, [renta.nid]);
    await pool.query("DELETE FROM public.negocios WHERE id = $1", [renta.nid]);

    assert.equal(enviados.filter(e => e.nombre === "enviarCorreoRenovacion" && e.datos.correo === correo).length, 1, "un solo aviso");
});
