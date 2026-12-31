// "Hacer mi inventario": al aplicar, los kilos sueltos conservan los gramos (antes se redondeaban: 22.7 kg quedaba en 23).
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { pool, crearNegocioPrueba, crearProductoPrueba, borrarNegocioPrueba } = require("./helpers/negocio-prueba");
const { iniciarServidorPrueba, detenerServidorPrueba, BASE_URL } = require("./helpers/servidor-prueba");

let negocio;

async function llamar(metodo, ruta, cuerpo) {
    const r = await fetch(`${BASE_URL}${ruta}`, {
        method: metodo,
        headers: { "Content-Type": "application/json", "x-dispositivo-token": negocio.token },
        body: cuerpo ? JSON.stringify(cuerpo) : undefined
    });
    const datos = await r.json();
    assert.equal(r.status, 200, `${metodo} ${ruta}: ${datos.error}`);
    return datos;
}

before(async () => {
    await iniciarServidorPrueba();
    negocio = await crearNegocioPrueba("inventario-guiado");
});

after(async () => {
    if (negocio) await borrarNegocioPrueba(negocio.negocioId);
    await detenerServidorPrueba();
    await pool.end();
});

test("aplicar guarda los kilos sueltos con sus gramos", async () => {
    const p = await crearProductoPrueba(negocio.negocioId, { nombre: "Tornillo por kilo", precio: 900, stock: 2 });
    await pool.query(`UPDATE public.productos SET permite_venta_pieza = true, unidad_suelta = 'kg', piezas_por_bolsa = 25, proveedor = 'Prueba' WHERE id = $1`, [p.id]);

    await llamar("POST", "/inventario-guiado");
    const { espacio } = await llamar("POST", "/inventario-guiado/espacios", { nombre: "Estante 1", tipo: "estante" });
    await llamar("PUT", `/inventario-guiado/espacios/${espacio.id}/productos/${p.id}`, { cantidad: 1, sueltas: 22.755 });
    await llamar("POST", "/inventario-guiado/aplicar");

    const fila = (await pool.query(`SELECT stock, piezas_sueltas_stock FROM public.productos WHERE id = $1`, [p.id])).rows[0];
    assert.equal(Number(fila.stock), 1);
    assert.equal(Number(fila.piezas_sueltas_stock), 22.755);
});
