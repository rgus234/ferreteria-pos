// Marcas de terminal: Mercado Pago es la de siempre y cada marca ofrece las mismas cuatro operaciones.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { proveedor, proveedores, DEFECTO } = require("../terminal-proveedores");

test("sin marca elegida se usa Mercado Pago y una marca desconocida no existe", () => {
    assert.equal(DEFECTO, "mercadopago");
    assert.equal(proveedor(), proveedores.mercadopago);
    assert.equal(proveedor("mercadopago"), proveedores.mercadopago);
    assert.equal(proveedor("no-existe"), null);
});

test("toda marca trae crear, ver, cancelar y simular", () => {
    for (const [clave, marca] of Object.entries(proveedores)) {
        for (const operacion of ["crear", "ver", "cancelar", "simular"]) assert.equal(typeof marca[operacion], "function", `${clave} sin ${operacion}`);
        assert.ok(marca.nombre);
    }
});
