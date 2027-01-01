// Nombre y domicilio del recibo en el comprobante: se lee de la foto (IA simulada aqui), se guarda por numero de servicio y cada negocio ve solo lo suyo.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const express = require("express");
const sharp = require("sharp");
const { Pool } = require("pg");
const instalar = require("../recargas-titular-server");
const { claveDeReferencia, mismoRecibo } = instalar;

const barras = "019900000000012701110000002130";

test("la clave de un recibo de CFE es el numero de servicio, no el codigo de barras del mes", () => {
    assert.equal(claveDeReferencia(barras), "990000000001");
    assert.equal(claveDeReferencia("9900 0000 0001"), "990000000001");
    assert.equal(mismoRecibo("990000000001", barras), true);
    assert.equal(mismoRecibo("999999999999", barras), false);
    assert.equal(mismoRecibo("", barras), null);
});

test("foto, guardado y consulta por negocio", async t => {
    const pool = new Pool({ connectionString: process.env.DATABASE_URL });
    const negocios = (await pool.query(`SELECT id FROM public.negocios ORDER BY id LIMIT 2`)).rows.map(f => f.id);
    let numero = "990000000001";
    const ia = { messages: { create: async () => ({ content: [{ type: "text", text: JSON.stringify({ nombre: "ANA PRUEBA", domicilio: "CALLE 1", numero }) }] }) } };
    const app = express();
    app.use(express.json({ limit: "5mb" }));
    instalar(app, pool, [(req, res, next) => next()], req => Number(req.get("x-negocio")), { ia });
    const servidor = app.listen(0);
    const base = `http://127.0.0.1:${servidor.address().port}`;
    t.after(async () => {
        await pool.query(`DELETE FROM public.recargas_titulares WHERE servicio = 'prueba'`);
        servidor.close();
        await pool.end();
    });
    const pedir = async (ruta, negocio, cuerpo) => (await fetch(base + ruta, { method: cuerpo ? "POST" : "GET", headers: { "content-type": "application/json", "x-negocio": String(negocio) }, body: cuerpo && JSON.stringify(cuerpo) })).json();
    const imagen = "data:image/jpeg;base64," + (await sharp({ create: { width: 20, height: 20, channels: 3, background: "#fff" } }).jpeg().toBuffer()).toString("base64");

    const leido = await pedir("/recargas/titular/foto", negocios[0], { servicio: "prueba", referencia: barras, imagen });
    assert.equal(leido.coincide, true);
    assert.equal(leido.nombre, "ANA PRUEBA");
    assert.equal((await pedir("/recargas/titular?servicio=prueba&referencia=990000000001", negocios[0])).domicilio, "CALLE 1");
    assert.equal((await pedir("/recargas/titular?servicio=prueba&referencia=990000000001", negocios[1])).nombre, "", "otro negocio no lo ve");

    numero = "555555555555";
    const otro = await pedir("/recargas/titular/foto", negocios[1], { servicio: "prueba", referencia: barras, imagen });
    assert.equal(otro.coincide, false);
    assert.equal(otro.nombre, "", "un recibo de otro numero no pone nombre");
    assert.equal((await pedir("/recargas/titular?servicio=prueba&referencia=" + barras, negocios[1])).nombre, "");

    await pedir("/recargas/titular", negocios[0], { servicio: "prueba", referencia: barras, nombre: "Casa de Juárez", domicilio: "" });
    assert.equal((await pedir("/recargas/titular?servicio=prueba&referencia=" + barras, negocios[0])).nombre, "Casa de Juárez");
});

test("el importe sale del codigo de barras de CFE, igual en la pantalla y en el servidor", () => {
    const { importeDelRecibo } = require("../recargas-server");
    assert.equal(importeDelRecibo(barras), 213);
    assert.equal(importeDelRecibo("990000000001"), 0);
    const js = require("node:fs").readFileSync(require("node:path").join(__dirname, "..", "public/js/comprobante-digital.js"), "utf8");
    const pantalla = {};
    new Function("window", "document", js)(pantalla, {});
    assert.equal(pantalla.nexoImporteRecibo(barras), 213);
    assert.equal(pantalla.nexoImporteRecibo("990000000001"), 0);
});
