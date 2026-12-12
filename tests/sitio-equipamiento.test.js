// "Equipamiento para tu negocio": datos separados de la pagina, precios iguales al catalogo del fabricante cargado
// en Nexo, y nada afirmado sin verificar (compatibilidad con Nexo, disponibilidad, fotos).

const { test, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const pool = require("../db");

const sitio = ruta => path.join(__dirname, "..", "public", "site", ruta);
const datos = JSON.parse(fs.readFileSync(sitio("equipamiento.json"), "utf8"));

after(async () => { await pool.end(); });

test("el catalogo trae los equipos con sus datos y sin inventar disponibilidad", () => {
    assert.equal(datos.productos.length, 26);
    assert.deepEqual(datos.categorias.map(c => c.id), ["impresoras", "lectores", "cajones", "basculas"]);
    assert.equal(datos.productos.filter(p => p.categoria === "cajones").length, 1);
    assert.equal(datos.productos.filter(p => p.categoria === "basculas").length, 18);
    assert.equal(datos.productos.filter(p => p.categoria === "impresoras").length, 3);
    assert.equal(datos.productos.filter(p => p.categoria === "lectores").length, 4);

    for (const p of datos.productos) {
        const documentado = p.categoria !== "basculas" && p.categoria !== "cajones"; // las basculas solo traen lo que dice su nombre; lo demas se marca "por confirmar"
        for (const campo of ["id", "codigo", "clave", "marca", "nombre"]) assert.ok(p[campo], `${p.id} sin ${campo}`);
        if (documentado) assert.ok(p.garantia, `${p.id} sin garantia`);
        else if (p.categoria === "basculas") assert.equal(p.especificaciones.at(-1)[1], "Por confirmar con el fabricante", "las basculas no inventan caracteristicas");
        assert.ok(p.precios.mayoreo > 0 && p.precios.medioMayoreo >= p.precios.mayoreo && p.precios.publico >= p.precios.medioMayoreo, `${p.clave}: orden de precios`);
        if (documentado) assert.ok(p.especificaciones.length >= 6 && p.incluye.length >= 2 && p.compatibilidad.sistemas.length >= 3);
        if (p.foto) assert.ok(fs.existsSync(sitio(`equipos/${p.codigo}.jpg`)), `${p.clave}: falta su foto original`);
        assert.equal(p.disponibilidad, undefined, "la disponibilidad no se inventa");
        assert.equal(p.compatibilidad.conNexo, undefined, "compatibilidad con Nexo no afirmada: la pagina dice 'por confirmar'");
    }

    // El propietario autorizo publicar las fotos.
    assert.equal(datos.fotosAutorizadas, true);
});

test("los precios coinciden con el catalogo del fabricante cargado en Nexo (donde el catalogo los trae)", async () => {
    const filas = (await pool.query(
        `SELECT codigo, clave, precio_mayoreo, precio_medio_mayoreo, precio_publico FROM public.catalogo_fabricante_productos WHERE codigo = ANY($1)`,
        [datos.productos.map(p => p.codigo)]
    )).rows;
    // (las basculas se cruzan igual: clave y precios deben coincidir con el catalogo)

    assert.equal(filas.length, datos.productos.length, "todos estan en el catalogo del fabricante");

    for (const p of datos.productos) {
        const fila = filas.find(f => f.codigo === p.codigo);
        assert.equal(fila.clave, p.clave);
        assert.equal(Number(fila.precio_mayoreo), p.precios.mayoreo, `${p.clave} mayoreo`);
        assert.equal(Number(fila.precio_publico), p.precios.publico, `${p.clave} publico`);

        // Las impresoras no traen medio mayoreo en el catalogo cargado: ese valor sale de la ficha impresa.
        if (fila.precio_medio_mayoreo !== null) assert.equal(Number(fila.precio_medio_mayoreo), p.precios.medioMayoreo, `${p.clave} medio mayoreo`);
    }
});

test("la pagina muestra la seccion, la ficha y distingue compatibilidad comprobada de pendiente", () => {
    const inicio = fs.readFileSync(sitio("index.html"), "utf8");
    const html = fs.readFileSync(sitio("equipamiento.html"), "utf8");
    const js = fs.readFileSync(sitio("equipamiento.js"), "utf8");

    // La pagina principal solo resume y manda a la pagina propia del equipamiento.
    assert.match(inicio, /<section id="equipamiento"/);
    assert.match(inicio, /Equipamiento para tu negocio/);
    assert.match(inicio, /href="\/site\/equipamiento\.html"/);
    assert.doesNotMatch(inicio, /equipamiento\.js/, "la principal no carga el catalogo completo");

    assert.match(html, /<section id="equipamiento"/);
    assert.match(html, /id="equipoKits"/);
    assert.match(html, /id="equipoOfertas"/);
    assert.match(html, /id="equipoArma"/, "la pagina trae el armador de kits");
    assert.match(inicio, /id="equipoInicioKits"/);
    assert.match(inicio, /equipamiento-inicio\.js/, "la principal muestra 2 kits");
    assert.ok(datos.kits.filter(k => k.inicio).length === 2, "dos kits salen en la principal");
    assert.match(html, /equipamiento\.js[^>]*defer/);

    assert.match(js, /Con Nexo POS: por confirmar/);
    assert.match(js, /\/site\/equipamiento\.json/);
    assert.match(js, /fotosAutorizadas/);
    // En la pagina solo se muestra el precio de mayoreo; los otros niveles quedan solo en los datos.
    assert.match(js, /<span>Precio<\/span><strong>/);
    assert.match(js, /<span>Medio mayoreo<\/span><strong>/);
    assert.doesNotMatch(js, /precios\.publico|precios\.mayoreo/);
    assert.match(js, /Referencia · confirma vigencia/);
    assert.match(js, /data-ficha/);
    assert.match(js, /equipoBuscar/);
    assert.match(js, /equipoConexion/);
});

test("pedir informacion de un equipo NO usa el formulario de pruebas de Nexo: WhatsApp precargado y solicitud propia", () => {
    const js = fs.readFileSync(sitio("equipamiento.js"), "utf8");
    const servidor = fs.readFileSync(path.join(__dirname, "..", "solicitud-equipo-server.js"), "utf8");

    assert.doesNotMatch(js, /contactoMensaje|"participa"/, "ya no manda al formulario de participar");
    assert.match(js, /function enlaceWhatsapp\(p\)/);
    assert.match(js, /" \+ p\.marca \+ " " \+ p\.clave/, "el mensaje lleva marca y clave");
    assert.match(js, /\/api\/solicitud-equipo/);
    assert.match(js, /equipoForm/);

    assert.match(servidor, /\/api\/solicitud-equipo/);
    assert.match(servidor, /solicitudes_equipo/);
    assert.match(servidor, /empresaWeb/, "campo trampa contra robots");
});

// Requiere la migracion 20261031_solicitudes_equipo.sql.
test("la solicitud de un equipo se guarda aparte, valida y no crea invitaciones", async () => {
    const { iniciarServidorPrueba, detenerServidorPrueba, BASE_URL } = require("./helpers/servidor-prueba");
    process.env.SOLICITUD_EQUIPO_MAX_POR_HORA = "50";
    await iniciarServidorPrueba();

    try {
        const enviar = cuerpo => fetch(`${BASE_URL}/api/solicitud-equipo`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(cuerpo) });
        const marca = `Prueba equipo ${Date.now()}`;
        const contactosAntes = Number((await pool.query("SELECT COUNT(*) AS n FROM public.contactos_landing")).rows[0].n);

        assert.equal((await enviar({ equipoId: "no-existe", nombre: marca, telefono: "4421234567" })).status, 400, "equipo inexistente");
        assert.equal((await enviar({ equipoId: "43946", nombre: "", telefono: "4421234567" })).status, 400, "falta el nombre");
        assert.equal((await enviar({ equipoId: "43946", nombre: marca })).status, 400, "falta telefono o correo");
        assert.equal((await enviar({ equipoId: "43946", nombre: marca, correo: "no-es-correo" })).status, 400);

        const ok = await enviar({ equipoId: "43946", nombre: marca, telefono: "4421234567", cantidad: "2", ciudad: "Rio Grande", mensaje: "Para mi tienda" });
        assert.equal(ok.status, 201);

        const fila = (await pool.query("SELECT equipo_clave, cantidad, telefono, ciudad FROM public.solicitudes_equipo WHERE nombre = $1", [marca])).rows[0];
        assert.deepEqual([fila.equipo_clave, fila.cantidad, fila.telefono, fila.ciudad], ["PDV-81I", 2, "4421234567", "Rio Grande"]);

        // Un robot que llena el campo trampa recibe "ok" pero no se guarda nada.
        await enviar({ equipoId: "43946", nombre: marca + " robot", telefono: "1", empresaWeb: "spam" });
        assert.equal((await pool.query("SELECT COUNT(*) AS n FROM public.solicitudes_equipo WHERE nombre = $1", [marca + " robot"])).rows[0].n, "0");

        // No es una solicitud de pruebas de Nexo: no toca contactos_landing (ni genera invitaciones).
        assert.equal(Number((await pool.query("SELECT COUNT(*) AS n FROM public.contactos_landing")).rows[0].n), contactosAntes);

        // Un kit se guarda con el nombre del kit en el mensaje y exige un kit real.
        assert.equal((await enviar({ kitId: "no-existe", nombre: marca + " kit", telefono: "4421234567" })).status, 400);
        assert.equal((await enviar({ kitId: "kit-tienda", nombre: marca + " kit", telefono: "4421234567", mensaje: "Para abarrotes" })).status, 201);
        const kit = (await pool.query("SELECT mensaje FROM public.solicitudes_equipo WHERE nombre = $1", [marca + " kit"])).rows[0];
        assert.match(kit.mensaje, /^KIT: Kit Tienda Completa/);
        assert.match(kit.mensaje, /Para abarrotes/);

        // Un kit armado por el cliente: minimo 2 equipos y el precio lo calcula el servidor.
        const armado = (items, programa) => enviar({ armado: { items, programa }, nombre: marca + " armado", telefono: "4421234567" });
        assert.equal((await armado(["43944"], true)).status, 400, "un solo equipo no es kit");
        assert.equal((await armado(["43944", "no-existe"], false)).status, 400, "equipo inexistente");
        const filaArmado = async (items, programa) => {
            await pool.query("DELETE FROM public.solicitudes_equipo WHERE nombre = $1", [marca + " armado"]);
            assert.equal((await armado(items, programa)).status, 201);
            return (await pool.query("SELECT mensaje, equipo_clave FROM public.solicitudes_equipo WHERE nombre = $1", [marca + " armado"])).rows[0];
        };
        const tres = ["43944", "44189", "43943"];
        assert.match((await filaArmado(tres, "unico1")).mensaje, /^KIT ARMADO \(\$5794\): PDV-58I, PDV-11L, PDV-58C \+ Nexo POS \(Pago único · 1 computadora\)\./);
        assert.match((await filaArmado(tres, "unico3")).mensaje, /^KIT ARMADO \(\$7794\): .*hasta 3 computadoras/);
        assert.match((await filaArmado(tres, "renta")).mensaje, /^KIT ARMADO \(\$2295\): .*Renta mensual.*\$249\/mes aparte/, "la renta no suma al precio del kit");
        assert.match((await filaArmado(tres, "")).mensaje, /^KIT ARMADO \(\$2295\): PDV-58I, PDV-11L, PDV-58C\.$/);
        const armadoFila = await filaArmado(tres, "unico1");
        assert.equal(armadoFila.equipo_clave, "PDV-58I");

        await pool.query("DELETE FROM public.solicitudes_equipo WHERE nombre LIKE $1", [marca + "%"]);
    } finally {
        await detenerServidorPrueba();
    }
});

test("el bloque 'Como comprar' sale de los datos: entrega personal, envio gratis en pedidos grandes y formas de pago", () => {
    const html = fs.readFileSync(sitio("equipamiento.html"), "utf8");
    const js = fs.readFileSync(sitio("equipamiento.js"), "utf8");

    assert.match(html, /data-equipo-compra/);
    assert.match(js, /d.compra/);

    const c = datos.compra;
    assert.equal(c.pasos.length, 3);
    assert.ok(c.entrega.some(t => /Entrega personal sin costo en Río Grande/.test(t)));
    assert.ok(c.entrega.some(t => /Envío gratis en pedidos de 2 o más equipos, o desde \$2,500/.test(t)));
    assert.ok(c.pago.some(t => /Transferencia/.test(t)) && c.pago.some(t => /Tarjeta/.test(t)));
});

test("ofertas y kits: precio de mayoreo, el programa a su precio, y NUNCA por debajo de lo que cuesta al distribuidor", async () => {
    const porCodigo = Object.fromEntries(datos.productos.map(p => [p.codigo, p]));
    const costos = Object.fromEntries((await pool.query(
        `SELECT codigo, precio_distribuidor FROM public.catalogo_fabricante_productos WHERE fabricante = 'TRUPER' AND codigo = ANY($1)`,
        [datos.productos.map(p => p.codigo)]
    )).rows.map(f => [f.codigo, f.precio_distribuidor === null ? null : Number(f.precio_distribuidor)]));

    // Oferta = precio de mayoreo; el "antes" es el medio mayoreo que se muestra normalmente.
    const ofertas = datos.productos.filter(p => p.oferta);
    assert.ok(ofertas.length >= 4);
    for (const p of datos.productos) assert.equal(p.precioKit, p.precios.mayoreo, `${p.clave}: el precio dentro de un kit es el de mayoreo`);
    for (const p of ofertas) {
        assert.equal(p.oferta.precio, p.precios.mayoreo, `${p.clave}: la oferta es el precio de mayoreo`);
        assert.equal(p.oferta.antes, p.precios.medioMayoreo, `${p.clave}: el antes es el medio mayoreo`);
        if (costos[p.codigo] != null) assert.ok(p.oferta.precio > costos[p.codigo], `${p.clave}: la oferta no puede ser menor al costo`);
    }

    assert.ok(datos.kits.length >= 3);
    for (const k of datos.kits) {
        const ps = k.items.map(c => porCodigo[c]);
        assert.ok(ps.every(Boolean), `${k.id}: todos los equipos existen`);
        const prog = k.programa ? datos.programa.precio : 0;
        assert.equal(k.precio, ps.reduce((s, p) => s + p.precios.mayoreo, 0) + prog, `${k.id}: precio = equipos a mayoreo + programa`);
        assert.equal(k.normal, ps.reduce((s, p) => s + p.precios.medioMayoreo, 0) + prog, `${k.id}: precio normal = medio mayoreo + programa`);
        assert.ok(k.normal > k.precio, `${k.id}: el kit si ahorra`);

        const costo = ps.reduce((s, p) => s + (costos[p.codigo] ?? 0), 0);
        assert.ok(ps.reduce((s, p) => s + p.precios.mayoreo, 0) > costo, `${k.id}: los equipos del kit dejan margen`);
    }

    // Los costos del distribuidor son privados: no salen en el archivo publico.
    assert.doesNotMatch(JSON.stringify(datos), /distribuidor/i);
});
