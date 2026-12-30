// Funciones nuevas (beta) por negocio: nacen apagadas, el dueño las enciende y apaga, y un negocio no afecta a otro.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { pool, crearNegocioPrueba, borrarNegocioPrueba } = require("./helpers/negocio-prueba");
const { iniciarServidorPrueba, detenerServidorPrueba, BASE_URL } = require("./helpers/servidor-prueba");

let a;
let b;
const headers = n => ({ "Content-Type": "application/json", "x-dispositivo-token": n.token });

before(async () => {
    await iniciarServidorPrueba();
    a = await crearNegocioPrueba("beta-a");
    b = await crearNegocioPrueba("beta-b");
    // Las ferreterias reciben todo solas; aqui se prueba un negocio que si tiene que encenderlo
    await pool.query("UPDATE public.negocios SET giro = 'abarrotes' WHERE id = ANY($1)", [[a.negocioId, b.negocioId]]);
});

after(async () => {
    if (a) await borrarNegocioPrueba(a.negocioId);
    if (b) await borrarNegocioPrueba(b.negocioId);
    await detenerServidorPrueba();
    await pool.end();
});

test("una ferreteria recibe todo lo nuevo sin interruptores; Recargas se queda apagada", async () => {
    const c = await crearNegocioPrueba("beta-ferre");

    try {
        const r = await (await fetch(`${BASE_URL}/funciones-beta`, { headers: headers(c) })).json();
        assert.equal(r.sinInterruptores, true);
        assert.equal(r.funciones.recibir_facil, true);
        assert.equal(r.funciones.mapa_tienda, true);
        ["recargas", "solo_mostrador", "vendedor_market", "autofactura"].forEach(k => assert.equal(r.funciones[k], false, k));
    } finally {
        await borrarNegocioPrueba(c.negocioId);
    }
});

test("todo nace apagado", async () => {
    const r = await (await fetch(`${BASE_URL}/funciones-beta`, { headers: headers(a) })).json();

    assert.equal(r.ok, true);
    assert.deepEqual(Object.keys(r.funciones).sort(), ["agenda_pagos", "alcohol", "armado", "autofactura", "bascula", "catalogo_por_proveedor", "catalogo_productos", "cobro_sin_venta", "conteo_existencias", "diseno_nuevo", "envases", "escaneo_continuo", "gafi_captura", "inicio_pendientes", "llegada_sin_factura", "mapa_tienda", "menu_simplificado", "minimos_ventas", "mostrador", "paquetes_granel", "pedidos_unico", "precios_lote", "proveedores_nuevo", "recargas", "recepcion_unica", "recibir_facil", "recibir_por_marca", "solo_mostrador", "unir_proveedores", "vendedor_market"]);
    assert.ok(Object.values(r.funciones).every(v => v === false), "ninguna esta encendida por defecto");
});

test("el dueño enciende y apaga una funcion, y no afecta a otro negocio", async () => {
    const enciende = await (await fetch(`${BASE_URL}/funciones-beta`, { method: "PUT", headers: headers(a), body: JSON.stringify({ clave: "mapa_tienda", activo: true }) })).json();
    assert.equal(enciende.ok, true, JSON.stringify(enciende));
    assert.equal(enciende.funciones.mapa_tienda, true);
    assert.equal(enciende.funciones.recibir_por_marca, false, "las demas siguen apagadas");

    const otro = await (await fetch(`${BASE_URL}/funciones-beta`, { headers: headers(b) })).json();
    assert.equal(otro.funciones.mapa_tienda, false, "el otro negocio no ve ningun cambio");

    const mismo = await (await fetch(`${BASE_URL}/funciones-beta`, { headers: headers(a) })).json();
    assert.equal(mismo.funciones.mapa_tienda, true, "se queda guardada");

    const apaga = await (await fetch(`${BASE_URL}/funciones-beta`, { method: "PUT", headers: headers(a), body: JSON.stringify({ clave: "mapa_tienda", activo: false }) })).json();
    assert.equal(apaga.funciones.mapa_tienda, false);
});

test("una clave que no existe se rechaza", async () => {
    const r = await fetch(`${BASE_URL}/funciones-beta`, { method: "PUT", headers: headers(a), body: JSON.stringify({ clave: "inventada", activo: true }) });
    assert.equal(r.status, 400);
});

test("un negocio marcado con _todas recibe todas las funciones sin encenderlas, y lo que apaga a proposito se respeta", async () => {
    await pool.query(`UPDATE public.negocios SET funciones_beta = '{"_todas": true}'::jsonb WHERE id = $1`, [b.negocioId]);

    const todas = await (await fetch(`${BASE_URL}/funciones-beta`, { headers: headers(b) })).json();
    // autofactura y solo_mostrador (que recorta el menu) se prenden SIEMPRE a proposito
    const SOLO_A_PROPOSITO = ["autofactura", "solo_mostrador", "vendedor_market", "conteo_existencias", "recibir_facil", "cobro_sin_venta"];
    assert.ok(Object.entries(todas.funciones).every(([k, v]) => v === !SOLO_A_PROPOSITO.includes(k)), "todas encendidas menos las que se prenden a proposito: " + JSON.stringify(todas.funciones));
    assert.equal(Object.keys(todas.funciones).includes("_todas"), false, "la marca no se muestra como una funcion");

    const apaga = await (await fetch(`${BASE_URL}/funciones-beta`, { method: "PUT", headers: headers(b), body: JSON.stringify({ clave: "diseno_nuevo", activo: false }) })).json();
    assert.equal(apaga.funciones.diseno_nuevo, false, "lo que el dueño apaga se queda apagado");
    assert.equal(apaga.funciones.mapa_tienda, true, "las demas siguen encendidas");

    const otro = await (await fetch(`${BASE_URL}/funciones-beta`, { headers: headers(a) })).json();
    assert.equal(otro.funciones.recibir_por_marca, false, "otro negocio sin la marca no cambia");
});

test("un empleado (cajero) tambien puede encender y apagar una funcion", async () => {
    const { hashPassword } = require("../password-utils");
    const id = (await pool.query(`INSERT INTO public.empleados (negocio_id, nombre, rol, pin_hash, activo, permisos) VALUES ($1, 'Cajero beta', 'cajero', $2, true, '{}'::jsonb) RETURNING id`, [a.negocioId, hashPassword("1234")])).rows[0].id;

    try {
        const h = { ...headers(a), "x-empleado-id": String(id) };
        const enciende = await (await fetch(`${BASE_URL}/funciones-beta`, { method: "PUT", headers: h, body: JSON.stringify({ clave: "recibir_por_marca", activo: true }) })).json();
        assert.equal(enciende.ok, true, JSON.stringify(enciende));
        assert.equal(enciende.funciones.recibir_por_marca, true);

        const apaga = await (await fetch(`${BASE_URL}/funciones-beta`, { method: "PUT", headers: h, body: JSON.stringify({ clave: "recibir_por_marca", activo: false }) })).json();
        assert.equal(apaga.funciones.recibir_por_marca, false);
    } finally {
        await pool.query(`DELETE FROM public.empleados WHERE id = $1`, [id]);
    }
});
