// Face ID / huella en el celular: candado local sobre una sesion ya guardada, solo en la version sencilla.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const leer = f => fs.readFileSync(path.join(__dirname, "..", "public", f), "utf8");

test("pide siempre a la persona, queda atado a la sesion y deja salida sin huella", () => {
    const js = leer("dueno-huella.js");
    assert.match(js, /userVerification: "required"/);
    assert.match(js, /authenticatorAttachment: "platform"/);
    assert.match(js, /d\.sello === sello\(quien\)/);
    assert.match(js, /Usar mi contraseña/);
    assert.match(js, /classList\.contains\("dueno-solo-minimo"\)/);
});

test("el empleado conserva su PIN y el archivo va en la pagina y en el cache", () => {
    assert.match(leer("dueno-equipo.js"), /huella\.pedir\("equipo"\)/);
    assert.match(leer("dueno-equipo.js"), /\/unirse\/entrar/);
    assert.match(leer("dueno.html"), /dueno-huella\.js\?v=/);
    assert.match(leer("dueno-sw.js"), /\/dueno-huella\.js\?v=/);
});

test("tocar un producto abre su tarjeta; editar queda detras de los tres puntos", () => {
    const js = leer("dueno-solo.js");
    assert.match(js, /if \(producto\) abrirTarjeta\(producto\)/);
    assert.match(js, /data-editar>Editar producto/);
    assert.match(js, /Quitar de este lugar/);
});
