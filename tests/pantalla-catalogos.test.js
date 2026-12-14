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
