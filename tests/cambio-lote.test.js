// "Cambios y devoluciones": varios productos en un solo paso, con la diferencia en la CAJA DE HOY.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { pool, crearNegocioPrueba, crearProductoPrueba, crearClienteCreditoActivo, borrarNegocioPrueba } = require("./helpers/negocio-prueba");
const { iniciarServidorPrueba, detenerServidorPrueba, BASE_URL } = require("./helpers/servidor-prueba");
const { hashPassword } = require("../password-utils");

let negocio, A, B, C, D;
const PIN_ADMIN = "473921";

const headers = () => ({ "Content-Type": "application/json", "x-dispositivo-token": negocio.token });
const post = (url, cuerpo) => fetch(`${BASE_URL}${url}`, { method: "POST", headers: headers(), body: JSON.stringify(cuerpo) });
const stock = async id => Number((await pool.query(`SELECT stock FROM public.productos WHERE id = $1`, [id])).rows[0].stock);
const linea = (p, cantidad) => ({ id: p.id, nombre: p.nombre, precio: Number(p.precio), cantidad, unidadVenta: "pieza", modoVenta: "bolsa", importe: Number(p.precio) * cantidad });

async function venderContado(productos, total) {
    const r = await post("/ventas", { total, subtotal: total, metodoPago: "efectivo", pagos: { efectivo: total }, recibido: total, cambio: 0, productos });
    const d = await r.json();
    assert.equal(r.status, 200, JSON.stringify(d));
    return d.historialId || d.venta?.id || d.id;
}

before(async () => {
    await iniciarServidorPrueba();
    negocio = await crearNegocioPrueba("cambio-lote");
    await pool.query(`INSERT INTO public.empleados (negocio_id, nombre, rol, pin_hash) VALUES ($1, 'Admin de prueba', 'Administrador', $2)`, [negocio.negocioId, hashPassword(PIN_ADMIN)]);
    A = await crearProductoPrueba(negocio.negocioId, { nombre: "Adaptador A", precio: 100, stock: 10 });
    B = await crearProductoPrueba(negocio.negocioId, { nombre: "Codo B", precio: 40, stock: 10 });
    C = await crearProductoPrueba(negocio.negocioId, { nombre: "Tubo C", precio: 150, stock: 10 });
    D = await crearProductoPrueba(negocio.negocioId, { nombre: "Tapon D", precio: 15, stock: 1 });
    Object.assign(A, { precio: 100, nombre: "Adaptador A" }); Object.assign(B, { precio: 40, nombre: "Codo B" });
    Object.assign(C, { precio: 150, nombre: "Tubo C" }); Object.assign(D, { precio: 15, nombre: "Tapon D" });
    await post("/caja/abrir", { usuario: "prueba", fondoInicial: 500, notas: "" });
});

after(async () => {
    if (negocio) {
        await pool.query(`DELETE FROM public.movimientos_caja WHERE negocio_id = $1`, [negocio.negocioId]);
        await borrarNegocioPrueba(negocio.negocioId);
    }
    await detenerServidorPrueba();
    await pool.end();
});

test("cambia 2 productos por 1 y la diferencia entra a la caja de hoy", async () => {
    const id = await venderContado([linea(A, 2), linea(B, 1)], 240);
    const r = await post(`/ventas/${id}/cambio-lote`, {
        devueltos: [{ productoId: A.id, cantidad: 1 }, { productoId: B.id, cantidad: 1 }],
        nuevos: [{ productoId: C.id, cantidad: 1 }],
        metodoPago: "efectivo"
    });
    assert.equal(r.status, 200);
    const d = await r.json();
    assert.equal(d.diferencia, 10, "150 - (100 + 40)");
    assert.equal(d.aCaja, true);

    assert.equal(await stock(A.id), 9, "A: vendio 2 (8) y regresa 1 -> 9");
    assert.equal(await stock(B.id), 10);
    assert.equal(await stock(C.id), 9);

    const venta = (await pool.query(`SELECT total, productos FROM public.historial_ventas WHERE id = $1`, [id])).rows[0];
    assert.equal(Number(venta.total), 250);
    assert.deepEqual(venta.productos.map(p => [Number(p.id), Number(p.cantidad)]).sort(), [[A.id, 1], [C.id, 1]].sort());

    const mov = (await pool.query(`SELECT tipo, monto, metodo FROM public.movimientos_caja WHERE negocio_id = $1 AND referencia = $2`, [negocio.negocioId, d.folio])).rows;
    assert.equal(mov.length, 1);
    assert.equal(mov[0].tipo, "entrada");
    assert.equal(Number(mov[0].monto), 10);

    const detalle = await (await fetch(`${BASE_URL}/ventas/${id}`, { headers: headers() })).json();
    assert.equal(detalle.venta.cambiosLote.length, 1);
});

test("devolver sin reemplazo saca dinero de la caja (por transferencia no toca el efectivo)", async () => {
    const id = await venderContado([linea(A, 1), linea(B, 2)], 180);
    const r = await post(`/ventas/${id}/cambio-lote`, { devueltos: [{ productoId: B.id, cantidad: 2 }], nuevos: [], metodoPago: "transferencia" });
    assert.equal(r.status, 200);
    const d = await r.json();
    assert.equal(d.diferencia, -80);
    const mov = (await pool.query(`SELECT tipo, monto, metodo FROM public.movimientos_caja WHERE referencia = $1 AND negocio_id = $2`, [d.folio, negocio.negocioId])).rows;
    assert.equal(mov[0].tipo, "salida");
    assert.equal(mov[0].metodo, "transferencia");
});

test("no deja devolver mas de lo vendido ni cambiar por el mismo ni sin stock", async () => {
    const id = await venderContado([linea(A, 1)], 100);
    const exceso = await post(`/ventas/${id}/cambio-lote`, { devueltos: [{ productoId: A.id, cantidad: 5 }], nuevos: [] });
    assert.equal(exceso.status, 400);
    const mismo = await post(`/ventas/${id}/cambio-lote`, { devueltos: [{ productoId: A.id, cantidad: 1 }], nuevos: [{ productoId: A.id, cantidad: 1 }] });
    assert.equal(mismo.status, 400);
    const sinStock = await post(`/ventas/${id}/cambio-lote`, { devueltos: [{ productoId: A.id, cantidad: 1 }], nuevos: [{ productoId: D.id, cantidad: 3 }] });
    assert.equal(sinStock.status, 400);
    assert.equal(await stock(D.id), 1, "el stock no se toco");
});

test("compra a credito: pide PIN y ajusta la deuda sin mover la caja", async () => {
    const cliente = (await crearClienteCreditoActivo(negocio.negocioId, { nombre: "Cliente cambio lote", telefono: "5550001111", limiteCredito: 5000 })).id;
    const cargo = await (await post(`/creditos/clientes/${cliente}/cargos`, { monto: 100, subtotal: 100, productos: [linea(A, 1)] })).json();

    const sinPin = await post(`/ventas/${cargo.historialId}/cambio-lote`, { devueltos: [{ productoId: A.id, cantidad: 1 }], nuevos: [{ productoId: C.id, cantidad: 1 }] });
    assert.equal(sinPin.status, 400);

    const ok = await post(`/ventas/${cargo.historialId}/cambio-lote`, { devueltos: [{ productoId: A.id, cantidad: 1 }], nuevos: [{ productoId: C.id, cantidad: 1 }], adminPin: PIN_ADMIN });
    assert.equal(ok.status, 200);
    const d = await ok.json();
    assert.equal(d.aCredito, true);
    assert.equal(d.aCaja, false);
    const m = (await pool.query(`SELECT monto FROM public.movimientos_credito WHERE historial_id = $1`, [cargo.historialId])).rows[0];
    assert.equal(Number(m.monto), 150);
});

test("la pantalla nueva tiene sus pasos y el menu se llama Cambios y devoluciones", () => {
    const raiz = path.join(__dirname, "..", "public");
    const js = fs.readFileSync(path.join(raiz, "js", "ticket-lookup-view.js"), "utf8");
    assert.match(js, /\/ventas\/\$\{cd\.venta\.id\}\/cambio-lote/);
    assert.match(js, /Qué regresa/);
    assert.match(fs.readFileSync(path.join(raiz, "index.html"), "utf8"), /Cambios y devoluciones/);
});

test("pijas por kilo: se devuelven medio kilo y se cambia por piezas; el stock con fraccion cuadra", async () => {
    const pijas = await crearProductoPrueba(negocio.negocioId, { nombre: "Pijas granel", precio: 100, stock: 10 });
    await pool.query(`UPDATE public.productos SET unidad_venta = 'kg', stock_resto = 0.5 WHERE id = $1`, [pijas.id]);
    const id = await venderContado([{ id: pijas.id, nombre: "Pijas granel", precio: 100, cantidad: 2.5, unidadVenta: "kg", modoVenta: "bolsa", importe: 250 }], 250);
    // vendio 2.5 kg de 10.5 -> quedan 8
    assert.equal(Number((await pool.query(`SELECT stock + stock_resto AS e FROM public.productos WHERE id = $1`, [pijas.id])).rows[0].e), 8);

    const r = await post(`/ventas/${id}/cambio-lote`, { devueltos: [{ productoId: pijas.id, cantidad: 1.5 }], nuevos: [{ productoId: B.id, cantidad: 2 }], metodoPago: "efectivo" });
    assert.equal(r.status, 200);
    const d = await r.json();
    assert.equal(d.diferencia, -70, "80 de codos menos 150 de pijas");
    assert.equal(Number((await pool.query(`SELECT stock + stock_resto AS e FROM public.productos WHERE id = $1`, [pijas.id])).rows[0].e), 9.5);

    const venta = (await pool.query(`SELECT productos FROM public.historial_ventas WHERE id = $1`, [id])).rows[0].productos;
    const lPijas = venta.find(p => Number(p.id) === pijas.id);
    const lCodo = venta.find(p => Number(p.id) === B.id);
    assert.equal(Number(lPijas.cantidad), 1);
    assert.equal(lPijas.unidadVenta, "kg");
    assert.equal(lCodo.unidadVenta, "pieza", "el producto nuevo trae su propia unidad, no la del primero");

    const mas = await post(`/ventas/${id}/cambio-lote`, { devueltos: [{ productoId: B.id, cantidad: 1 }], nuevos: [{ productoId: pijas.id, cantidad: 20 }] });
    assert.equal(mas.status, 400, "no hay 20 kg de pijas");
});
