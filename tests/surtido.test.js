const test = require("node:test");
const assert = require("node:assert");
const { clasificar, limites, armarTabla } = require("../surtido-calculo");

test("saca pieza y medida del nombre", () => {
    assert.deepStrictEqual(clasificar("Codo 90° PPR,  3/4', FOSET"), { pieza: "codo90", medida: "3/4" });
    assert.deepStrictEqual(clasificar("Codo 90° PPR, 1/2', rosca hembra con inserto metálico"), { pieza: "codo-rosca", medida: "1/2" });
    assert.deepStrictEqual(clasificar("Codo 45° de PPR, 1-1/4' (40mm), FOSET"), { pieza: "codo45", medida: "1-1/4" });
    assert.deepStrictEqual(clasificar("Tubo de 25mm (3/4') PPR hidráulico, 4m, 0.9kg"), { pieza: "tubo", medida: "3/4" });
    assert.deepStrictEqual(clasificar("Reducción de PPR 3/4' x 1/2', FOSET"), { pieza: "reduccion", medida: "3/4" });
    assert.deepStrictEqual(clasificar("VALVULA ESFERA PPR 3/4 "), { pieza: "valvula", medida: "3/4" });
    assert.deepStrictEqual(clasificar("Cople de PPR, 2' (63mm)"), { pieza: "cople", medida: "2" });
    assert.strictEqual(clasificar("Cortadora de tubo ppr"), null);
    assert.strictEqual(clasificar("Codo 90 PVC 1/2"), null);
});

test("sin ventas usa el mínimo inicial y con ventas el de lo vendido", () => {
    assert.strictEqual(limites({ grupo: "especial", medida: "1" }).minimo, 2);
    const lenta = limites({ grupo: "especial", medida: "1", vendido: 3, tickets: 3, diasHistoria: 90 });
    assert.strictEqual(lenta.fuente, "ventas");
    assert.ok(3 >= lenta.minimo, "con 3 piezas de algo que casi no se vende está bien");
    const rapida = limites({ grupo: "comun", medida: "1/2", vendido: 180, tickets: 40, diasHistoria: 90 });
    assert.strictEqual(rapida.minimo, 28);
    assert.strictEqual(rapida.ideal, 60);
});

test("la tabla suma registros repetidos y sugiere solo lo que falta", () => {
    const t = armarTabla([
        { id: 1, nombre: "Codo 90° PPR 3/4", stock: 13, stock_minimo: 3, precio_publico: 12 },
        { id: 2, nombre: "Codo 90° PPR 3/4", stock: 40, stock_minimo: 3, precio_publico: 7.7 },
        { id: 3, nombre: "Tee PPR 1/2", stock: 0, stock_minimo: 3 }
    ], new Map(), 0);
    const casilla = (pieza, medida) => t.filas.find(f => f.clave === pieza).casillas.find(c => c.medida === medida);
    assert.strictEqual(casilla("codo90", "3/4").stock, 53);
    assert.strictEqual(casilla("codo90", "3/4").sugerido, 0);
    assert.strictEqual(casilla("tee", "1/2").estado, "agotado");
    assert.strictEqual(casilla("tee", "1/2").sugerido, 20);
    assert.strictEqual(casilla("curva", "1/2").estado, "sin-alta");
});
