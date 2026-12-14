// Lo que Catalogos manda a la pantalla del cliente: ni costo, ni proveedor, ni existencias.
const { test } = require("node:test");
const assert = require("node:assert/strict");

const rutas = {};
const app = { get: (r, ...f) => rutas["GET " + r] = f.at(-1), post: (r, ...f) => rutas["POST " + r] = f.at(-1) };
require("../pantalla-cliente-server")(app, null, () => {});
const llamar = (ruta, body) => { let salida; rutas[ruta]({ negocioDispositivo: { negocio_id: 7 }, body }, { status() { return this; }, json: j => salida = j }); return salida; };

test("solo pasan los campos que el cliente puede ver", () => {
    llamar("POST /pantalla-cliente/mostrar", { catalogo: { tipo: "uno", articulos: [{ nombre: "Rotomartillo", precio: 899, costo: 500, proveedor: "Diprofer", stock: 3, disponible: true }] } });
    const visto = llamar("GET /pantalla-cliente/actual").producto.catalogo.articulos[0];
    assert.equal(visto.precio, 899);
    for (const campo of ["costo", "proveedor", "stock"]) assert.equal(campo in visto, false, campo);
});

test("cerrar Catalogos no borra lo que puso la venta", () => {
    llamar("POST /pantalla-cliente/mostrar", { nombre: "Cemento", precio: 250 });
    llamar("POST /pantalla-cliente/limpiar", { origen: "catalogos" });
    assert.equal(llamar("GET /pantalla-cliente/actual").producto.nombre, "Cemento");
    llamar("POST /pantalla-cliente/limpiar", {});
    assert.equal(llamar("GET /pantalla-cliente/actual").producto, null);
});

test("la caja ve lo que el cliente mira y lo que le interesa", () => {
    llamar("POST /pantalla-cliente/viendo", { articulo: { codigo: "101273", nombre: "Rotomartillo", precio: 899, costo: 1 }, interes: true });
    llamar("POST /pantalla-cliente/viendo", { articulo: { codigo: "101273", nombre: "Rotomartillo", precio: 899 }, interes: true });
    let caja = llamar("GET /pantalla-cliente/cliente");
    assert.equal(caja.viendo.codigo, "101273");
    assert.equal("costo" in caja.viendo, false);
    assert.equal(caja.intereses.length, 1, "no se repite");
    llamar("POST /pantalla-cliente/atendido", { id: caja.intereses[0].id });
    assert.equal(llamar("GET /pantalla-cliente/cliente").intereses.length, 0);
});

test("mostrar al cliente y controlar su pantalla", () => {
    const articulos = [{ nombre: "Taladro", precio: 700 }];
    llamar("POST /pantalla-cliente/mostrar", { catalogo: { tipo: "uno", articulos }, forzar: true, control: true });
    const visto = llamar("GET /pantalla-cliente/actual").producto;
    assert.equal(visto.control, true);
    assert.ok(visto.forzado > 0);
    llamar("POST /pantalla-cliente/limpiar", { origen: "catalogos" });
    assert.equal(llamar("GET /pantalla-cliente/actual").producto, null);
});
