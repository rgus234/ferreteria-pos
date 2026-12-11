// Pagina publica de Nexo (public/site): presentacion de un producto en
// desarrollo, SIN precios ni planes, con el estado real de cada funcion.
//
// Lo que se protege:
//  - no vuelven a aparecer precios, promociones ni botones de contratacion;
//  - la gente que ya usa Nexo sigue pudiendo iniciar sesion;
//  - los formularios siguen apuntando a los endpoints que existen y el mensaje
//    armado nunca pasa del limite de 500 caracteres del backend;
//  - todos los enlaces internos (#...) llevan a una seccion que existe;
//  - cada etiqueta de estado trae TEXTO (no depende solo del color);
//  - el servidor entrega la pagina en el dominio comercial.

const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const http = require("node:http");
const { iniciarServidorPrueba, detenerServidorPrueba, BASE_URL } = require("./helpers/servidor-prueba");

const RAIZ = path.join(__dirname, "..", "public", "site");
const leer = nombre => fs.readFileSync(path.join(RAIZ, nombre), "utf8");

const inicio = leer("index.html");
const nexoIa = leer("nexo-ia.html");

// Quita <script>, <style> y comentarios: el texto que ve la persona.
function textoVisible(html) {
    return html
        .replace(/<script[\s\S]*?<\/script>/gi, " ")
        .replace(/<style[\s\S]*?<\/style>/gi, " ")
        .replace(/<!--[\s\S]*?-->/g, " ");
}

before(async () => { await iniciarServidorPrueba(); });
after(async () => { await detenerServidorPrueba(); });

test("un solo precio publicado, el mismo que cobra el sistema, sin planes ni promociones", () => {
    const { DIAS_PRUEBA_PILOTO, CUOTA_MENSUAL_PILOTO } = require("../piloto-condiciones");
    const visible = textoVisible(inicio);

    assert.ok(visible.includes(`$${CUOTA_MENSUAL_PILOTO}`), "cuota mensual");
    assert.ok(visible.includes(`${DIAS_PRUEBA_PILOTO} días sin costo`), "dias de prueba");
    assert.match(visible, /Sin tarjeta/);
    for (const html of [inicio, nexoIa]) {
        assert.doesNotMatch(textoVisible(html), /precio fundador|40% de descuento|ahorras \$/i);
        assert.doesNotMatch(textoVisible(html), /\b(plan|planes)\s+(basico|plus|pro)\b/i);
        assert.doesNotMatch(html, /\/api\/planes-publico|\/api\/fundador-publico/);
    }
});

test("ya no hay testimonios atribuidos a clientes", () => {
    assert.doesNotMatch(inicio, /<blockquote|class="quotes"|class="testimonials"/);
});

test("el mensaje principal y el boton de prueba", () => {
    assert.match(inicio, /<h1[^>]*>El punto de venta para tu tienda, en tu computadora y en tu celular<\/h1>/);
    assert.match(inicio, /<a class="nv-btn" href="#probar">Pruébalo 30 días gratis<\/a>/);
});

test("los usuarios existentes conservan el acceso para iniciar sesion", () => {
    for (const html of [inicio, nexoIa, leer("terminos.html"), leer("privacidad.html"), leer("reembolsos.html")]) {
        assert.match(html, /href="https:\/\/app\.nexoposoficial\.com\/\?accion=iniciar-sesion"[^>]*>Iniciar sesion<\/a>/);
    }
});

test("todos los enlaces internos (#...) llevan a una seccion que existe", () => {
    const ids = new Set([...inicio.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]));
    const anclas = [...new Set([...inicio.matchAll(/href="#([^"]+)"/g)].map(m => m[1]))];

    assert.ok(anclas.length > 5);
    for (const ancla of anclas) {
        assert.ok(ids.has(ancla), `el enlace #${ancla} no tiene destino`);
    }
});

test("los enlaces de las otras paginas hacia la principal siguen funcionando", () => {
    const ids = new Set([...inicio.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]));

    for (const html of [nexoIa, leer("terminos.html"), leer("privacidad.html"), leer("reembolsos.html")]) {
        for (const m of html.matchAll(/href="\/#([^"]+)"/g)) {
            assert.ok(ids.has(m[1]), `/#${m[1]} no existe en la pagina principal`);
        }
    }

    // Enlaces de otros modulos del sistema (Market, correos) que apuntan al sitio.
    for (const viejo of ["contacto", "planes"]) {
        assert.ok(ids.has(viejo), `se conserva el ancla #${viejo} para enlaces ya publicados`);
    }
});

test("no se promete lo que no existe: factura en desarrollo y sin comisiones ni Market", () => {
    const visible = textoVisible(inicio);

    assert.match(visible, /facturación electrónica está en desarrollo/i);
    assert.doesNotMatch(visible, /comisi[oó]n|Nexo Market/i);
    assert.match(inicio, /class="nv-mp-pronto">Muy pronto</);
    assert.match(visible, /cobro con terminal todavía no está disponible/i);
    // Lo que aun no funciona se anuncia, pero siempre marcado.
    assert.match(visible, /venta de recargas todavía no está disponible/i);
    for (const titulo of ["Factura electrónica"]) {
        assert.match(inicio, new RegExp(`class="nv-pronto">(Próximamente|En desarrollo)</span><h3>${titulo}<`), `${titulo} sin marcar`);
    }
});

test("el alta crea la cuenta con el registro del servidor y solo confirma si respondio que si", () => {
    assert.match(inicio, /fetch\("\/api\/clientes\/registro"/);
    assert.equal((inicio.match(/<form /g) || []).length, 1, "un solo formulario");
    assert.match(inicio, /id="altaAcepto" required/, "se aceptan terminos y privacidad");

    const bloque = inicio.slice(inicio.indexOf('fetch("/api/clientes/registro"'));
    const iValidacion = bloque.indexOf("if (!respuesta.ok || datos.ok === false)");
    assert.ok(iValidacion > 0 && bloque.indexOf('getElementById("altaListo").hidden = false') > iValidacion);

    const servidor = fs.readFileSync(path.join(__dirname, "..", "server.js"), "utf8");
    assert.match(servidor, /const plan = "prueba";/, "el cliente no elige su plan");
});

test("metadatos para buscadores y vista previa al compartir", () => {
    assert.match(inicio, /<title>Nexo POS — Tu negocio\. Todo conectado\.<\/title>/);
    assert.match(inicio, /name="description" content="[^"]*30 días sin costo/);
    assert.match(inicio, /property="og:title"/);
    assert.match(inicio, /property="og:description"/);
    assert.match(inicio, /property="og:image" content="https:\/\/nexoposoficial\.com\/nexo-pos-logo\.jpg"/);
    assert.match(inicio, /rel="canonical" href="https:\/\/nexoposoficial\.com\/"/);
    assert.doesNotMatch(inicio, /l[ií]der del mercado|cientos de clientes|resultados garantizados/i);
});

test("las imagenes y hojas que usa la pagina existen", () => {
    const publico = path.join(__dirname, "..", "public");
    const recursos = new Set([...inicio.matchAll(/(?:src|href)="(\/[^"#?]+\.(?:jpg|png|css|js|svg))"/g)].map(m => m[1]));

    for (const recurso of recursos) {
        assert.ok(fs.existsSync(path.join(publico, recurso)), `no existe ${recurso}`);
    }
});

function pedirConHost(ruta, host) {
    const destino = new URL(BASE_URL);

    return new Promise((resolver, rechazar) => {
        const peticion = http.request({ host: destino.hostname, port: destino.port, path: ruta, method: "GET", headers: { Host: host } }, respuesta => {
            let cuerpo = "";
            respuesta.on("data", trozo => { cuerpo += trozo; });
            respuesta.on("end", () => resolver({ status: respuesta.statusCode, cuerpo }));
        });
        peticion.on("error", rechazar);
        peticion.end();
    });
}

test("el servidor entrega la pagina nueva en el dominio comercial y en /site", async () => {
    const raiz = await pedirConHost("/", "nexoposoficial.com");
    assert.equal(raiz.status, 200);
    assert.match(raiz.cuerpo, /Tu negocio\. Todo conectado\./);
    assert.doesNotMatch(raiz.cuerpo, /Precio fundador/);

    const sitio = await pedirConHost("/site/", "nexoposoficial.com");
    assert.equal(sitio.status, 200);
    assert.match(sitio.cuerpo, /id="participa"/);

    const estilos = await pedirConHost("/site/styles.css", "nexoposoficial.com");
    assert.equal(estilos.status, 200);
    assert.match(estilos.cuerpo, /\.estado-disponible/);
});

test("la pagina de Nexo IA se sirve y muestra su estado", async () => {
    const respuesta = await pedirConHost("/nexo-ia", "nexoposoficial.com");
    assert.equal(respuesta.status, 200);
    assert.match(respuesta.cuerpo, /estado-beta/);
    assert.match(respuesta.cuerpo, /Pruébalo gratis/);
});

test("la pagina explica que pasa al terminar la prueba", () => {
    const faq = inicio.match(/<section id="preguntas"[\s\S]*?<\/section>/)[0];
    const { DIAS_PRUEBA_PILOTO, CUOTA_MENSUAL_PILOTO } = require("../piloto-condiciones");

    assert.ok(faq.includes(`${DIAS_PRUEBA_PILOTO} días`) && faq.includes(`${CUOTA_MENSUAL_PILOTO} al mes`));
    assert.match(faq, /no pagas nada/);
    assert.match(faq, /Te avisamos antes/);
});

test("el correo de invitacion y el de confirmacion traen las mismas condiciones y ya no hablan de planes ni PDF", () => {
    const correo = fs.readFileSync(path.join(__dirname, "..", "email.js"), "utf8");
    const bloque = correo.match(/function condicionesPilotoHtml\([^)]*\)[\s\S]*?\n}\r?\n/);
    assert.ok(bloque, "falta condicionesPilotoHtml");
    assert.match(bloque[0], /DIAS_PRUEBA_PILOTO/);
    assert.ok(bloque[0].includes("$${CUOTA_MENSUAL_PILOTO} al mes"), "cuota mensual");
    assert.match(bloque[0], /Ejemplo:/);

    const invitacion = correo.match(/function enviarCorreoInvitacionPiloto\([\s\S]*?\n}\r?\n/)[0];
    assert.match(invitacion, /condicionesPilotoHtml\(correo\)/);

    const confirmacion = correo.match(/async function enviarCorreoConfirmacionLead\([\s\S]*?\n}\r?\n/)[0];
    assert.match(confirmacion, /condicionesPilotoHtml\(correo\)/);
    assert.doesNotMatch(confirmacion, /cajaPreciosFundadorHtml|generarFichaInformativaPdf|planes y precios/);
});

test("Pagina publica: seccion de computadora, tablet y celular con capturas reales de la app", () => {
    const fs = require("node:fs");
    const path = require("node:path");
    const html = fs.readFileSync(path.join(__dirname, "..", "public", "site", "index.html"), "utf8");
    const seccion = html.slice(html.indexOf('<section id="movil"'), html.indexOf('<section id="nexo-ia"'));

    assert.match(seccion, /computadora, tablet y celular/i);
    assert.match(seccion, /escáner/i, "anuncia el celular como escaner");
    assert.match(seccion, /datos de ejemplo/i, "las capturas se declaran con datos de ejemplo");
    assert.match(html, /href="#movil"/, "acceso desde el menu");

    const imagenes = [...seccion.matchAll(/src="(\/site\/img\/[^"]+)"/g)].map(m => m[1].split("?")[0]);
    assert.ok(imagenes.length >= 10, "capturas de celular y tablet, de abarrotes y de ferreteria");
    assert.ok(imagenes.some(r => /ferr-movil/.test(r)) && imagenes.some(r => r === "/site/img/movil-vender.webp"), "un juego por giro");
    assert.match(seccion, /data-solo="abarrotes ambos" hidden/, "las de abarrotes solo para ese giro");
    assert.match(seccion, /data-solo="general ferreteria ambos"/, "las de ferreteria para el resto");

    for (const ruta of imagenes) {
        assert.ok(fs.existsSync(path.join(__dirname, "..", "public", ruta)), `existe ${ruta}`);
    }

    for (const img of seccion.match(/<img [^>]+>/g)) {
        assert.match(img, /alt="[^"]{10,}"/, "cada imagen con texto alternativo");
        assert.match(img, /width="\d+" height="\d+"/, "con tamaño para que no salte la pagina");
    }
});
