const test = require("node:test");
const assert = require("node:assert");
const { precioDeHermanos, tamano } = require("../public/js/precio-hermanos.js");

const inventario = [
    { nombre: "Jugo Jumex mango 335 ml", marca: "Jumex", precio: 14 },
    { nombre: "Jugo Jumex manzana 335 ml", marca: "Jumex", precio: 14 },
    { nombre: "Jugo Jumex mango 1 L", marca: "Jumex", precio: 32 },
    { nombre: "Yogurt Lala fresa 220 g", marca: "Lala", precio: 12 }
];

test("otro sabor del mismo tamano toma el precio de sus hermanos", () => {
    assert.deepStrictEqual(precioDeHermanos("Jugo Jumex durazno 335 ml", "Jumex", inventario), { precio: 14, iguales: 2, ejemplo: "Jugo Jumex mango 335 ml" });
    assert.strictEqual(precioDeHermanos("Yogurt Lala durazno 220g", "Lala", inventario).precio, 12);
});

test("otro tamano, otra marca o nombre sin medida no sugieren nada", () => {
    assert.strictEqual(precioDeHermanos("Jugo Jumex durazno 500 ml", "Jumex", inventario), null);
    assert.strictEqual(precioDeHermanos("Jugo Del Valle durazno 335 ml", "Del Valle", inventario), null);
    assert.strictEqual(precioDeHermanos("Jugo Jumex durazno", "Jumex", inventario), null);
    assert.strictEqual(precioDeHermanos("Jugo Jumex durazno 1000 ml", "Jumex", inventario).precio, 32);
    assert.strictEqual(tamano("Coca 1.5 L"), "1500ml");
});

test("con la misma marca capturada basta una palabra en comun; sin marca no", () => {
    const { hermanosDe } = require("../public/js/precio-hermanos.js");
    const lista = [{ nombre: "Jumex mango 335 ml", marca: "Jumex", precio: 14 }, { nombre: "Jumex mango 1 L", marca: "Jumex", precio: 30 }];
    assert.strictEqual(hermanosDe("Jumex durazno 335 ml", "Jumex", lista).length, 1);
    assert.strictEqual(hermanosDe("Jumex durazno 335 ml", "", lista).length, 0);
});
