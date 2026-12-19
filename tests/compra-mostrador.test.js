// Nexo Mostrador en linea ($99/mes, 30 dias sin cobro), con Stripe simulado. Correr contra la copia local (--env-file=.env.copia).
//  - el precio se busca por su llave y, si no existe, se crea una sola vez en 99 MXN al mes;
//  - /api/contratar-mostrador crea una suscripcion con 30 dias sin cobro;
//  - al confirmarse, el negocio nace con "solo_mostrador" encendido, licencia de prueba con la suscripcion y 99 al mes;
//  - un correo que ya tiene cuenta no se cobra dos veces;
//  - la renta de Nexo POS sigue igual (no enciende solo_mostrador).
const test = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const { Pool } = require("pg");

const url = process.env.DATABASE_URL || "";
const local = /localhost|127\.0\.0\.1/.test(url);

test("el precio de Mostrador se crea una sola vez en 99 MXN al mes", async () => {
    const registrar = require("../compra-licencia-server");
    const llamadas = { productos: 0, precios: [] };
    const stripe = {
        prices: { list: async () => ({ data: [] }), create: async (d) => { llamadas.precios.push(d); return { id: "price_mostrador" }; } },
        products: { create: async () => { llamadas.productos++; return { id: "prod_mostrador" }; } }
    };
    assert.equal(await registrar.asegurarPrecioMostrador(stripe), "price_mostrador");
    assert.equal(await registrar.asegurarPrecioMostrador(stripe), "price_mostrador");
    assert.equal(llamadas.productos, 1);
    assert.equal(llamadas.precios.length, 1);
    assert.equal(llamadas.precios[0].unit_amount, 9900);
    assert.equal(llamadas.precios[0].currency, "mxn");
    assert.equal(llamadas.precios[0].recurring.interval, "month");
    assert.equal(llamadas.precios[0].lookup_key, "nexo_mostrador_mensual");
});

test("contratar Nexo Mostrador: 30 dias sin cobro y el negocio nace con solo_mostrador", { skip: !local && "solo contra una base local" }, async (t) => {
    const correos = require("../email");
    const enviados = [];
    for (const nombre of ["enviarCorreoCompraLicencia", "enviarCorreoAvisoPiloto", "enviarCorreoRenovacion"]) {
        correos[nombre] = async (datos) => { enviados.push({ nombre, datos }); return { ok: true }; };
    }

    const registrar = require("../compra-licencia-server");
    const pool = new Pool({ connectionString: url });
    const sesiones = [];
    const stripe = { checkout: { sessions: { create: async (d) => { sesiones.push(d); return { id: "cs_mostrador_" + sesiones.length, url: "https://pago.test/" + sesiones.length }; } } }, subscriptions: { update: async () => ({}), retrieve: async () => null } };
    const app = express();
    app.use(express.json());
    registrar(app, pool, { obtenerStripe: () => stripe, asegurarPrecio: async () => "price_renta", asegurarPrecioMostrador: async () => "price_mostrador", sinReloj: true });
    await registrar.asegurarTabla(pool);
    const server = app.listen(0);
    const enviar = (ruta, cuerpo) => fetch(`http://127.0.0.1:${server.address().port}${ruta}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(cuerpo) });

    const marca = Date.now();
    const correo = `mostrador-${marca}@prueba.test`;
    const correoRenta = `rentaposeo-${marca}@prueba.test`;
    t.after(async () => {
        server.close();
        const ids = (await pool.query("SELECT id FROM public.negocios WHERE correo = ANY($1)", [[correo, correoRenta]])).rows.map(f => f.id);
        await pool.query("DELETE FROM public.compras_licencia WHERE correo = ANY($1)", [[correo, correoRenta]]);
        for (const tabla of ["negocio_giros", "licencias"]) await pool.query(`DELETE FROM public.${tabla} WHERE negocio_id = ANY($1)`, [ids]);
        await pool.query("DELETE FROM public.negocios WHERE id = ANY($1)", [ids]);
        await pool.end();
    });

    const datos = { nombre: "Prueba", negocio: "Mostrador de Prueba " + marca, correo, telefono: "4420000000", giro: "abarrotes", password: "clave-de-prueba-1", aceptaTerminos: "on" };
    assert.equal((await enviar("/api/contratar-mostrador", { ...datos, aceptaTerminos: false })).status, 400, "sin terminos no avanza");

    const r = await enviar("/api/contratar-mostrador", datos);
    assert.equal(r.status, 200);
    const sesion = sesiones.at(-1);
    assert.equal(sesion.mode, "subscription");
    assert.equal(sesion.line_items[0].price, "price_mostrador");
    assert.equal(sesion.subscription_data.trial_period_days, 30);
    assert.match(sesion.cancel_url, /nexo-mostrador\.html$/);
    assert.match(sesion.success_url, /plan=mostrador/);

    await registrar.activarDesdeSesion(pool, stripe, { mode: "subscription", metadata: sesion.metadata, payment_status: "no_payment_required", customer: "cus_" + marca, subscription: "sub_" + marca });
    const fila = (await pool.query(`SELECT n.id, n.funciones_beta, l.piloto, l.stripe_subscription_id, l.monto_mensual, l.fecha_vencimiento FROM public.negocios n JOIN public.licencias l ON l.negocio_id = n.id WHERE n.correo = $1`, [correo])).rows[0];
    assert.equal(fila.funciones_beta.solo_mostrador, true);
    assert.ok(fila.piloto && fila.stripe_subscription_id === "sub_" + marca);
    assert.equal(Number(fila.monto_mensual), 99);
    assert.ok(fila.fecha_vencimiento - Date.now() > 28 * 24 * 3600 * 1000);
    assert.equal(enviados.filter(e => e.nombre === "enviarCorreoCompraLicencia" && e.datos.tipo === "mostrador").length, 1);

    // Repetir la activacion no duplica nada.
    assert.equal(await registrar.activarDesdeSesion(pool, stripe, { mode: "subscription", metadata: sesion.metadata, payment_status: "no_payment_required", customer: "cus_" + marca, subscription: "sub_" + marca }), false);
    // Un correo que ya tiene cuenta no se cobra otra vez.
    assert.equal((await enviar("/api/contratar-mostrador", datos)).status, 409);

    // La renta de Nexo POS sigue igual: no enciende Mostrador.
    assert.equal((await enviar("/api/contratar-renta", { ...datos, correo: correoRenta, negocio: "Renta POS " + marca })).status, 200);
    const renta = sesiones.at(-1);
    assert.equal(renta.line_items[0].price, "price_renta");
    await registrar.activarDesdeSesion(pool, stripe, { mode: "subscription", metadata: renta.metadata, payment_status: "no_payment_required", customer: "cus_r" + marca, subscription: "sub_r" + marca });
    const n2 = (await pool.query("SELECT funciones_beta FROM public.negocios WHERE correo = $1", [correoRenta])).rows[0];
    assert.notEqual(n2.funciones_beta?.solo_mostrador, true);
});
