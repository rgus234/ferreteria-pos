// El buscador de Catalogos encuentra aunque este mal escrito.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { construirIndice, buscar } = require("../buscador-catalogo");

const filas = ["Rotomartillo 1/2' 600W", "Broca para rotomartillo 1/4", "Llave ajustable (perico) 8'", "Manguera para jardin 1/2' 15 m", "Tubo de 1/2' PVC", "Tubo de 1-1/2' PVC", "Brocha de 3'", "Pinzas de presion 8'"]
    .map((nombre, i) => ({ nombre, marca: "Truper", codigo: String(101000 + i) }));
const indice = construirIndice(filas);
const primero = q => filas[buscar(indice, q)[0]?.i]?.nombre;

test("errores de dedo y de ortografia", () => {
    for (const q of ["rotommartilo", "rotomartiyo", "roto martillo", "rotomatillo"]) assert.equal(primero(q), "Rotomartillo 1/2' 600W", q);
    assert.equal(primero("llave perica"), "Llave ajustable (perico) 8'");
    assert.equal(primero("mangera"), "Manguera para jardin 1/2' 15 m");
    assert.equal(primero("pinsas presion"), "Pinzas de presion 8'");
});

test("la medida y el codigo se respetan", () => {
    assert.deepEqual(buscar(indice, "tubo 1/2").map(x => filas[x.i].nombre), ["Tubo de 1/2' PVC"]);
    assert.equal(primero("101006"), "Brocha de 3'");
    assert.equal(primero("brocha 3 pulgadas"), "Brocha de 3'");
    assert.deepEqual(buscar(indice, "xyzqwk"), []);
});
