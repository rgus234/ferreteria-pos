// Cotizaciones de la caja: folio por negocio, vigencia, enlace publico, marcar vendida y aislamiento entre negocios.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { pool, crearNegocioPrueba, crearProductoPrueba, borrarNegocioPrueba } = require("./helpers/negocio-prueba");
const { iniciarServidorPrueba, detenerServidorPrueba, BASE_URL } = require("./helpers/servidor-prueba");

let negocio, otro, producto;

const pedir = async (quien, ruta, cuerpo) => {
    const respuesta = await fetch(`${BASE_URL}${ruta}`, {
        method: cuerpo === undefined ? "GET" : "POST",
        headers: { "Content-Type": "application/json", "x-dispositivo-token": quien.token },
        body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo)
    });
    return { status: respuesta.status, datos: await respuesta.json().catch(() => ({})) };
};

const cotizacion = (extra = {}) => ({
    eventId: `prueba-${Math.random()}`,
    clienteNombre: "Juan <b>Pérez</b>",
    dias: 15,
    items: [{ productoId: producto.id, nombre: "Cemento", precioUnitario: 98, cantidad: 10 }],
    descuento: 30,
    descuentoTipo: "monto",
    descuentoValor: 30,
    ...extra
});

before(async () => {
    await iniciarServidorPrueba();
    negocio = await crearNegocioPrueba("cotiza-a");
    otro = await crearNegocioPrueba("cotiza-b");
    producto = await crearProductoPrueba(negocio.negocioId, { precio: 98 });
});

after(async () => {
    if (negocio) await borrarNegocioPrueba(negocio.negocioId);
    if (otro) await borrarNegocioPrueba(otro.negocioId);
    await detenerServidorPrueba();
    await pool.end();
});

test("guarda con folio seguido, total con descuento y vigencia; el reintento no duplica", async () => {
    const cuerpo = cotizacion();
    const primera = await pedir(negocio, "/cotizaciones", cuerpo);
    assert.equal(primera.status, 200);
    assert.equal(primera.datos.cotizacion.folio, "C-0001");
    assert.equal(primera.datos.cotizacion.total, 950);
    assert.equal(primera.datos.cotizacion.estado, "pendiente");
    const dias = (new Date(primera.datos.cotizacion.venceAt) - Date.now()) / 86400000;
    assert.ok(dias > 14.9 && dias < 15.1);

    const repetida = await pedir(negocio, "/cotizaciones", cuerpo);
    assert.equal(repetida.datos.cotizacion.id, primera.datos.cotizacion.id);
    assert.equal((await pedir(negocio, "/cotizaciones", cotizacion())).datos.cotizacion.folio, "C-0002");
});

test("el enlace publico muestra la cotizacion sin ejecutar lo que escriba el cliente", async () => {
    const { datos } = await pedir(negocio, "/cotizaciones");
    const ruta = new URL(datos.cotizaciones[0].enlace).pathname;
    const pagina = await fetch(`${BASE_URL}${ruta}`);
    const html = await pagina.text();
    assert.equal(pagina.status, 200);
    assert.match(html, /\$950\.00/);
    assert.ok(!html.includes("<b>Pérez</b>"));
    assert.equal((await fetch(`${BASE_URL}/c/noexiste`)).status, 404);
});

test("otro negocio no la ve ni la puede tocar; sin productos no se guarda", async () => {
    const { datos } = await pedir(negocio, "/cotizaciones");
    const id = datos.cotizaciones[0].id;
    assert.equal((await pedir(otro, "/cotizaciones")).datos.cotizaciones.length, 0);
    assert.equal((await pedir(otro, `/cotizaciones/${id}/vendida`, {})).status, 404);
    assert.equal((await pedir(otro, `/cotizaciones/${id}/descartar`, {})).status, 404);
    assert.equal((await pedir(negocio, "/cotizaciones", cotizacion({ items: [] }))).status, 400);
});

test("vendida ya no se puede borrar; vencida y borrada se reflejan", async () => {
    const [a, b] = (await pedir(negocio, "/cotizaciones")).datos.cotizaciones;
    assert.equal((await pedir(negocio, `/cotizaciones/${a.id}/vendida`, {})).status, 200);
    assert.equal((await pedir(negocio, `/cotizaciones/${a.id}/descartar`, {})).status, 404);
    await pool.query("UPDATE public.cotizaciones_pendientes SET vence_at = NOW() - interval '1 day' WHERE id = $1", [b.id]);

    let lista = (await pedir(negocio, "/cotizaciones")).datos.cotizaciones;
    assert.equal(lista.find(c => c.id === a.id).estado, "vendida");
    assert.equal(lista.find(c => c.id === b.id).estado, "vencida");

    assert.equal((await pedir(negocio, `/cotizaciones/${b.id}/descartar`, {})).status, 200);
    lista = (await pedir(negocio, "/cotizaciones")).datos.cotizaciones;
    assert.ok(!lista.some(c => c.id === b.id));
});
