const { test } = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const path = require("path");
const { crearTokenFotosProducto, VENTANA_MS } = require("../fotos-token");

const HORA = 60 * 60 * 1000;
const ahora = VENTANA_MS * 3000 + 5 * HORA;

test("el enlace de una foto de producto sigue sirviendo horas y dias despues, y tras un reinicio", () => {
    const antes = crearTokenFotosProducto("valor-fijo");
    const token = antes.firmar(1, "45126", ahora);
    const reiniciado = crearTokenFotosProducto("valor-fijo");
    assert.ok(reiniciado.verificar(token, 1, "45126", ahora + 12 * HORA));
    assert.ok(reiniciado.verificar(token, 1, "45126", ahora + 6 * 24 * HORA));
    assert.ok(!reiniciado.verificar(token, 1, "45126", ahora + 15 * 24 * HORA), "no es eterno");
    assert.strictEqual(antes.firmar(1, "45126", ahora + HORA), token, "mismo enlace en la semana: el navegador lo guarda");
});

test("el enlace solo sirve para ese negocio y ese producto", () => {
    const { firmar, verificar } = crearTokenFotosProducto("valor-fijo");
    const token = firmar(1, "45126", ahora);
    assert.ok(!verificar(token, 2, "45126", ahora));
    assert.ok(!verificar(token, 1, "49891", ahora));
    assert.ok(!crearTokenFotosProducto("otro").verificar(token, 1, "45126", ahora));
    assert.ok(!verificar("basura", 1, "45126", ahora));
});

test("las fotos de empleados siguen con su enlace corto y aparte", () => {
    const server = fs.readFileSync(path.join(__dirname, "..", "server.js"), "utf8");
    assert.match(server, /\/empleados\/\$\{fila\.id\}\/foto\?[^`]*firmarTokenImagenEmpleado\(/);
    assert.match(server, /startsWith\("\/empleados\/"\)/);
    assert.match(server, /DURACION_TOKEN_IMAGEN_MS = 15 \* 60 \* 1000/);
});
