// Genera el Centro de ayuda de Nexo (nexoposoficial.com/ayuda) como paginas estaticas.
//
//   node scripts/ayuda-generar.js           -> escribe public/site/ayuda/** y ayuda/COBERTURA.md
//   node scripts/ayuda-generar.js --revisar -> solo revisa (enlaces, campos, cobertura) sin escribir; sale con error si algo esta mal
//
// Las guias son archivos de texto en ayuda/contenido/<modulo>/<guia>.md:
//
//   ---
//   titulo: Como hacer el corte de caja
//   resumen: Una linea que explica para que sirve.
//   funcion: caja-corte            (id de ayuda/cobertura.json que esta guia cubre; puede ir mas de uno separados por coma)
//   donde: Menu Ventas y caja > Caja
//   orden: 10
//   ---
//   ## Antes de empezar
//   Texto...
//
// Los errores viven en ayuda/errores.json (codigo, titulo, que significa, por que pasa, como se arregla).
// Formato del texto: ## y ### encabezados, - viñetas, 1. pasos, **negritas**, `codigo`, [texto](enlace), ![alt](imagen),
// "> Consejo: ..." / "> Ojo: ..." para recuadros.

const fs = require("fs");
const path = require("path");

const RAIZ = path.join(__dirname, "..");
const ORIGEN = path.join(RAIZ, "ayuda");
const DESTINO = path.join(RAIZ, "public", "site", "ayuda");
const REVISAR = process.argv.includes("--revisar");
const SITIO = "https://nexoposoficial.com";

const esc = t => String(t == null ? "" : t).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const leerJson = (ruta, respaldo) => { try { return JSON.parse(fs.readFileSync(ruta, "utf8")); } catch (e) { return respaldo; } };
const slugDe = t => String(t).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

// ---------- texto -> HTML ----------
function enLinea(t) {
    let s = esc(t);
    s = s.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (m, alt, src) => `<img src="${src}" alt="${alt}" loading="lazy">`);
    s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (m, txt, url) => `<a href="${url}">${txt}</a>`);
    s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
    s = s.replace(/`([^`]+)`/g, "<code>$1</code>");
    return s;
}

function aHtml(texto) {
    const lineas = String(texto).replace(/\r\n/g, "\n").split("\n");
    const salida = [];
    const indice = [];
    let lista = null; // "ul" | "ol"
    let parrafo = [];
    let cita = [];
    const cerrarParrafo = () => { if (parrafo.length) { salida.push(`<p>${enLinea(parrafo.join(" "))}</p>`); parrafo = []; } };
    const cerrarLista = () => { if (lista) { salida.push(`</${lista}>`); lista = null; } };
    const cerrarCita = () => {
        if (!cita.length) return;
        const t = cita.join(" ");
        const tipo = /^(ojo|cuidado|importante)\b/i.test(t) ? "ojo" : "consejo";
        salida.push(`<div class="ay-nota ay-${tipo}">${enLinea(t)}</div>`);
        cita = [];
    };
    const cerrarTodo = () => { cerrarParrafo(); cerrarLista(); cerrarCita(); };

    for (const crudo of lineas) {
        const l = crudo.trimEnd();
        let m;
        if (!l.trim()) { cerrarTodo(); continue; }
        if ((m = l.match(/^(#{2,3})\s+(.+)$/))) {
            cerrarTodo();
            const nivel = m[1].length;
            const id = slugDe(m[2]);
            if (nivel === 2) indice.push({ id, texto: m[2] });
            salida.push(`<h${nivel} id="${id}">${enLinea(m[2])}</h${nivel}>`);
        } else if ((m = l.match(/^>\s?(.*)$/))) {
            cerrarParrafo(); cerrarLista();
            cita.push(m[1]);
        } else if ((m = l.match(/^[-*]\s+(.+)$/))) {
            cerrarParrafo(); cerrarCita();
            if (lista !== "ul") { cerrarLista(); salida.push("<ul>"); lista = "ul"; }
            salida.push(`<li>${enLinea(m[1])}</li>`);
        } else if ((m = l.match(/^\d+[.)]\s+(.+)$/))) {
            cerrarParrafo(); cerrarCita();
            if (lista !== "ol") { cerrarLista(); salida.push('<ol class="ay-pasos">'); lista = "ol"; }
            salida.push(`<li>${enLinea(m[1])}</li>`);
        } else {
            cerrarLista(); cerrarCita();
            parrafo.push(l.trim());
        }
    }
    cerrarTodo();
    return { html: salida.join("\n"), indice };
}

function separarEncabezado(texto) {
    const crudo = String(texto).replace(/\r\n/g, "\n");
    const m = crudo.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
    if (!m) return { meta: {}, cuerpo: crudo };
    const meta = {};
    m[1].split("\n").forEach(l => { const i = l.indexOf(":"); if (i > 0) meta[l.slice(0, i).trim()] = l.slice(i + 1).trim(); });
    return { meta, cuerpo: m[2] };
}

// ---------- plantilla ----------
function pagina({ titulo, descripcion, ruta, contenido, noindex = false }) {
    return `<!doctype html>
<html lang="es">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${esc(titulo)} - Ayuda de Nexo</title>
  <meta name="description" content="${esc(descripcion)}">
  ${noindex ? '<meta name="robots" content="noindex">' : `<link rel="canonical" href="${SITIO}${ruta}">`}
  <link rel="icon" href="/nexo-pos-icon.jpg">
  <link rel="stylesheet" href="/site/styles.css">
  <link rel="stylesheet" href="/site/ayuda/ayuda.css">
  <script src="/site/site-nav.js" defer></script>
  <script src="/site/ayuda/ayuda.js" defer></script>
</head>
<body>
  <header class="site-header">
    <a class="brand" href="/" aria-label="Nexo"><img src="/nexo-pos-icon.jpg" alt="Nexo"><span>Nexo</span></a>
    <button type="button" class="nav-toggle" id="navToggle" aria-label="Abrir menu" aria-expanded="false" aria-controls="mobileMenu"><span></span></button>
    <div class="mobile-menu" id="mobileMenu">
      <nav aria-label="Navegacion principal">
        <a href="/ayuda">Ayuda</a>
        <a href="/#funciones">Funciones</a>
        <a href="/#contacto">Contacto</a>
      </nav>
      <div class="header-actions">
        <a class="header-login" href="https://app.nexoposoficial.com/?accion=iniciar-sesion">Iniciar sesion</a>
        <a class="header-cta" href="/#probar">Pruébalo gratis</a>
      </div>
    </div>
  </header>
  <main class="ay-main">
${contenido}
  </main>
  <footer>
    <div class="brand"><img src="/nexo-pos-icon.jpg" alt="Nexo"><span>Nexo</span></div>
    <nav aria-label="Legal"><a href="/ayuda">Ayuda</a><a href="/terminos">Terminos</a><a href="/privacidad">Privacidad</a><a href="/reembolsos">Reembolsos</a></nav>
  </footer>
</body>
</html>
`;
}

const buscador = `<form class="ay-buscar" role="search" onsubmit="return false"><input type="search" id="ayBuscar" placeholder="¿Qué quieres hacer? Ej. corte de caja, recibir mercancía, error NX-101" autocomplete="off" aria-label="Buscar en la ayuda"><div id="ayResultados" class="ay-resultados" hidden></div></form>`;

function migas(...partes) {
    return `<nav class="ay-migas" aria-label="Ruta">${partes.map(p => p.href ? `<a href="${p.href}">${esc(p.texto)}</a>` : `<span>${esc(p.texto)}</span>`).join(" › ")}</nav>`;
}

// ---------- construir ----------
function main() {
    const modulos = leerJson(path.join(ORIGEN, "modulos.json"), []);
    const cobertura = leerJson(path.join(ORIGEN, "cobertura.json"), []);
    const errores = leerJson(path.join(ORIGEN, "errores.json"), []);
    const roles = leerJson(path.join(ORIGEN, "inicio.json"), []);
    const gruposProblemas = leerJson(path.join(ORIGEN, "problemas.json"), []);
    const problemas = [];
    const guias = [];

    for (const mod of modulos) {
        const dir = path.join(ORIGEN, "contenido", mod.id);
        if (!fs.existsSync(dir)) continue;
        for (const archivo of fs.readdirSync(dir).filter(f => f.endsWith(".md")).sort()) {
            const slug = archivo.replace(/\.md$/, "");
            const { meta, cuerpo } = separarEncabezado(fs.readFileSync(path.join(dir, archivo), "utf8"));
            for (const campo of ["titulo", "resumen", "funcion"]) if (!meta[campo]) problemas.push(`${mod.id}/${slug}: falta "${campo}"`);
            const { html, indice } = aHtml(cuerpo);
            guias.push({ modulo: mod.id, slug, titulo: meta.titulo || slug, resumen: meta.resumen || "", donde: meta.donde || "", orden: Number(meta.orden) || 100, funciones: String(meta.funcion || "").split(",").map(s => s.trim()).filter(Boolean), html, indice, texto: cuerpo });
        }
    }

    // cobertura: toda funcion del programa debe tener guia
    const idsCubiertos = new Set(guias.flatMap(g => g.funciones));
    const idsConocidos = new Set(cobertura.map(c => c.id));
    guias.forEach(g => g.funciones.forEach(f => { if (!idsConocidos.has(f)) problemas.push(`${g.modulo}/${g.slug}: la funcion "${f}" no existe en cobertura.json`); }));
    const sinGuia = cobertura.filter(c => !idsCubiertos.has(c.id) && c.estado !== "no-aplica");

    // enlaces internos entre guias
    const rutasValidas = new Set(guias.map(g => `/ayuda/${g.modulo}/${g.slug}`).concat(errores.map(e => `/ayuda/errores/${e.codigo.toLowerCase()}`), ["/ayuda", "/ayuda/errores", "/ayuda/problemas"], roles.map(r => `/ayuda/empezar/${r.id}`), modulos.map(m => `/ayuda/${m.id}`)));
    roles.forEach(r => r.pasos.forEach(p => { if (!rutasValidas.has(p.href)) problemas.push(`inicio.json ${r.id}: enlace roto ${p.href}`); }));
    gruposProblemas.forEach(g => g.items.forEach(i => { if (i.guia && !rutasValidas.has(i.guia)) problemas.push(`problemas.json "${i.q}": enlace roto ${i.guia}`); if (i.codigo && !errores.some(e => e.codigo === i.codigo)) problemas.push(`problemas.json "${i.q}": codigo ${i.codigo} no existe`); }));
    guias.forEach(g => (g.texto.match(/\]\((\/ayuda[^)\s#]*)/g) || []).forEach(x => { const r = x.slice(2); if (!rutasValidas.has(r)) problemas.push(`${g.modulo}/${g.slug}: enlace roto ${r}`); }));
    errores.forEach(e => ["codigo", "titulo", "significa", "arreglo"].forEach(c => { if (!e[c]) problemas.push(`errores.json ${e.codigo || "?"}: falta "${c}"`); }));

    // ---------- reporte de cobertura ----------
    const porModulo = modulos.map(m => {
        const funciones = cobertura.filter(c => c.modulo === m.id);
        const hechas = funciones.filter(c => idsCubiertos.has(c.id));
        return { m, funciones, hechas };
    });
    const lineasCobertura = ["# Cobertura de la ayuda de Nexo", "", `Funciones del programa: **${cobertura.length}** · con guia: **${cobertura.filter(c => idsCubiertos.has(c.id)).length}** · errores documentados: **${errores.length}**`, ""];
    porModulo.forEach(({ m, funciones, hechas }) => {
        lineasCobertura.push(`## ${m.nombre} (${hechas.length}/${funciones.length})`, "");
        funciones.forEach(c => lineasCobertura.push(`- [${idsCubiertos.has(c.id) ? "x" : " "}] ${c.nombre} \`${c.id}\`${c.plataforma ? ` · ${c.plataforma}` : ""}`));
        lineasCobertura.push("");
    });
    const sinModulo = cobertura.filter(c => !modulos.some(m => m.id === c.modulo));
    sinModulo.forEach(c => problemas.push(`cobertura.json: "${c.id}" tiene un modulo que no existe (${c.modulo})`));

    if (REVISAR) {
        console.log(`Guias: ${guias.length} · Funciones: ${cobertura.length} · Sin guia: ${sinGuia.length} · Errores: ${errores.length}`);
        problemas.forEach(p => console.log("PROBLEMA:", p));
        process.exit(problemas.length ? 1 : 0);
    }

    // ---------- escribir ----------
    fs.rmSync(DESTINO, { recursive: true, force: true });
    const escribir = (ruta, texto) => { const f = path.join(DESTINO, ruta); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, texto); };
    fs.mkdirSync(DESTINO, { recursive: true });
    fs.copyFileSync(path.join(ORIGEN, "ayuda.css"), path.join(DESTINO, "ayuda.css"));
    fs.copyFileSync(path.join(ORIGEN, "ayuda.js"), path.join(DESTINO, "ayuda.js"));
    const imgOrigen = path.join(ORIGEN, "img");
    if (fs.existsSync(imgOrigen)) {
        fs.mkdirSync(path.join(DESTINO, "img"), { recursive: true });
        for (const f of fs.readdirSync(imgOrigen)) fs.copyFileSync(path.join(imgOrigen, f), path.join(DESTINO, "img", f));
    }

    const tarjetasModulos = porModulo.filter(x => x.hechas.length || guias.some(g => g.modulo === x.m.id)).map(({ m }) => {
        const n = guias.filter(g => g.modulo === m.id).length;
        return `<a class="ay-tarjeta" href="/ayuda/${m.id}"><span class="ay-icono" aria-hidden="true">${m.icono || "•"}</span><strong>${esc(m.nombre)}</strong><span>${esc(m.descripcion || "")}</span><small>${n} guía${n === 1 ? "" : "s"}</small></a>`;
    }).join("\n");

    escribir("index.html", pagina({
        titulo: "Centro de ayuda", descripcion: "Guías paso a paso de Nexo: ventas, inventario, caja, créditos, recargas, celular y más. Con el significado de cada error.", ruta: "/ayuda",
        contenido: `<section class="ay-portada"><span class="eyebrow">Centro de ayuda</span><h1>¿En qué te ayudamos?</h1><p>Guías paso a paso de todo Nexo, escritas para usarse en el mostrador.</p>${buscador}</section>
${roles.length ? `<section class="ay-roles"><h2>¿Por dónde empiezo?</h2><div class="ay-tarjetas">${roles.map(r => `<a class="ay-tarjeta ay-rol" href="/ayuda/empezar/${r.id}"><strong>${esc(r.titulo)}</strong><span>${esc(r.frase)}</span></a>`).join("")}</div></section>` : ""}
${gruposProblemas.length ? `<section class="ay-roles"><a class="ay-tarjeta ay-problema" href="/ayuda/problemas"><strong>Resolver un problema</strong><span>Busca lo que te pasa con tus propias palabras: &laquo;pedí doce y llegaron diez&raquo;, &laquo;me falta dinero en el corte&raquo;...</span><small>${gruposProblemas.reduce((n, g) => n + g.items.length, 0)} situaciones</small></a></section>` : ""}
<section class="ay-tarjetas">${tarjetasModulos}${errores.length ? `<a class="ay-tarjeta" href="/ayuda/errores"><span class="ay-icono" aria-hidden="true">⚠</span><strong>Errores y avisos</strong><span>Qué significa cada código y cómo se arregla.</span><small>${errores.length} código${errores.length === 1 ? "" : "s"}</small></a>` : ""}</section>`
    }));

    porModulo.forEach(({ m }) => {
        const delModulo = guias.filter(g => g.modulo === m.id).sort((a, b) => a.orden - b.orden || a.titulo.localeCompare(b.titulo, "es"));
        if (!delModulo.length) return;
        escribir(`${m.id}/index.html`, pagina({
            titulo: m.nombre, descripcion: m.descripcion || m.nombre, ruta: `/ayuda/${m.id}`,
            contenido: `${migas({ texto: "Ayuda", href: "/ayuda" }, { texto: m.nombre })}<h1>${esc(m.nombre)}</h1><p class="ay-sub">${esc(m.descripcion || "")}</p>${buscador}<ul class="ay-lista">${delModulo.map(g => `<li><a href="/ayuda/${m.id}/${g.slug}"><strong>${esc(g.titulo)}</strong><span>${esc(g.resumen)}</span></a></li>`).join("")}</ul>`
        }));
        delModulo.forEach((g, i) => {
            const otras = delModulo.filter(x => x !== g).slice(0, 6);
            escribir(`${m.id}/${g.slug}.html`, pagina({
                titulo: g.titulo, descripcion: g.resumen, ruta: `/ayuda/${m.id}/${g.slug}`,
                contenido: `${migas({ texto: "Ayuda", href: "/ayuda" }, { texto: m.nombre, href: `/ayuda/${m.id}` }, { texto: g.titulo })}
<article class="ay-guia"><h1>${esc(g.titulo)}</h1><p class="ay-sub">${esc(g.resumen)}</p><button type="button" class="ay-copiar" data-url="${SITIO}/ayuda/${g.modulo}/${g.slug}">Copiar enlace</button>${g.donde ? `<p class="ay-donde"><strong>Dónde está:</strong> ${esc(g.donde)}</p>` : ""}
${g.indice.length > 2 ? `<nav class="ay-indice" aria-label="En esta guía"><p>En esta guía</p><ol>${g.indice.map(x => `<li><a href="#${x.id}">${esc(x.texto)}</a></li>`).join("")}</ol></nav>` : ""}
${g.html}</article>
${otras.length ? `<aside class="ay-mas"><h2>Más de ${esc(m.nombre)}</h2><ul>${otras.map(x => `<li><a href="/ayuda/${m.id}/${x.slug}">${esc(x.titulo)}</a></li>`).join("")}</ul></aside>` : ""}`
            }));
        });
    });

    // Rutas "¿Por dónde empiezo?" por rol
    const porRuta = new Map(guias.map(g => [`/ayuda/${g.modulo}/${g.slug}`, g]));
    roles.forEach(r => escribir(`empezar/${r.id}.html`, pagina({
        titulo: r.titulo, descripcion: r.frase, ruta: `/ayuda/empezar/${r.id}`,
        contenido: `${migas({ texto: "Ayuda", href: "/ayuda" }, { texto: "¿Por dónde empiezo?", href: "/ayuda" }, { texto: r.titulo })}<h1>${esc(r.titulo)}</h1><p class="ay-sub">${esc(r.intro || r.frase)}</p><ol class="ay-ruta">${r.pasos.map((p, i) => { const g = porRuta.get(p.href); return g ? `<li><a href="${p.href}"><strong>${esc(g.titulo)}</strong><span>${esc(g.resumen)}</span></a></li>` : ""; }).join("")}</ol><p><a href="/ayuda/problemas">¿Algo no sale como esperabas? Resolver un problema</a></p>`
    })));
    // "Resolver un problema": situaciones con las palabras del cliente
    if (gruposProblemas.length) {
        const total = gruposProblemas.reduce((n, g) => n + g.items.length, 0);
        escribir("problemas/index.html", pagina({
            titulo: "Resolver un problema", descripcion: "Qué hacer cuando algo no sale como esperabas en Nexo, contado con tus palabras.", ruta: "/ayuda/problemas",
            contenido: `${migas({ texto: "Ayuda", href: "/ayuda" }, { texto: "Resolver un problema" })}<h1>Resolver un problema</h1><p class="ay-sub">Busca lo que te pasa. Si ves un código como NX-201, búscalo en <a href="/ayuda/errores">Errores y avisos</a>.</p>${buscador}${gruposProblemas.map(g => `<section class="ay-grupo" id="${g.id}"><h2>${esc(g.titulo)}</h2>${g.items.map((i, n) => `<details class="ay-problema-item" id="${g.id}-${n + 1}"><summary>${esc(i.q)}</summary><ol>${i.pasos.map(x => `<li>${enLinea(x)}</li>`).join("")}</ol><p class="ay-problema-links">${i.guia ? `<a href="${i.guia}">Ver la guía completa</a>` : ""}${i.codigo ? ` · <a href="/ayuda/errores/${i.codigo.toLowerCase()}">Código ${i.codigo}</a>` : ""}</p></details>`).join("")}</section>`).join("")}`
        }));
    }

    // Lista que usa la app para ponerle codigo a los avisos de error (public/js/codigos-error.js).
    fs.writeFileSync(path.join(__dirname, "..", "public", "js", "codigos-error.js"), "// GENERADO por scripts/ayuda-generar.js desde ayuda/errores.json. No editar a mano.\n(function () {\n var L = " + JSON.stringify(errores.filter(e => e.patron).map(e => [e.codigo, e.patron])) + ";\n function n(t) { return String(t || \"\").normalize(\"NFD\").replace(/[\\u0300-\\u036f]/g, \"\").toLowerCase(); }\n window.codigoDeError = function (m) { var t = n(m); for (var i = 0; i < L.length; i++) { if (new RegExp(L[i][1]).test(t)) return L[i][0]; } return null; };\n})();\n");
    if (errores.length) {
        escribir("errores/index.html", pagina({
            titulo: "Errores y avisos", descripcion: "Qué significa cada código de error de Nexo y cómo se arregla.", ruta: "/ayuda/errores",
            contenido: `${migas({ texto: "Ayuda", href: "/ayuda" }, { texto: "Errores y avisos" })}<h1>Errores y avisos</h1><p class="ay-sub">Si Nexo te muestra un código como NX-101, búscalo aquí.</p>${buscador}<ul class="ay-lista">${errores.map(e => `<li><a href="/ayuda/errores/${e.codigo.toLowerCase()}"><strong>${esc(e.codigo)} · ${esc(e.titulo)}</strong><span>${esc(e.significa)}</span></a></li>`).join("")}</ul>`
        }));
        errores.forEach(e => escribir(`errores/${e.codigo.toLowerCase()}.html`, pagina({
            titulo: `${e.codigo}: ${e.titulo}`, descripcion: e.significa, ruta: `/ayuda/errores/${e.codigo.toLowerCase()}`,
            contenido: `${migas({ texto: "Ayuda", href: "/ayuda" }, { texto: "Errores y avisos", href: "/ayuda/errores" }, { texto: e.codigo })}<article class="ay-guia"><h1>${esc(e.codigo)} · ${esc(e.titulo)}</h1><p class="ay-sub">${esc(e.significa)}</p>
${e.porque ? `<h2>Por qué pasa</h2><p>${enLinea(e.porque)}</p>` : ""}<h2>Cómo se arregla</h2>${aHtml(e.arreglo).html}${e.guia ? `<p>Guía relacionada: <a href="${e.guia}">ver la guía</a>.</p>` : ""}</article>`
        })));
    }

    const indiceBusqueda = guias.map(g => ({ t: g.titulo, r: g.resumen, u: `/ayuda/${g.modulo}/${g.slug}`, m: (modulos.find(x => x.id === g.modulo) || {}).nombre, x: g.texto.replace(/[#>*`\[\]()!-]/g, " ").replace(/\s+/g, " ").slice(0, 600) }))
        .concat(gruposProblemas.flatMap(g => g.items.map((i, n) => ({ t: i.q, r: i.pasos[0].replace(/\*/g, ""), u: `/ayuda/problemas#${g.id}-${n + 1}`, m: "Resolver un problema", x: i.pasos.join(" ").replace(/\*/g, "").slice(0, 400) }))))
        .concat(errores.map(e => ({ t: `${e.codigo} ${e.titulo}`, r: e.significa, u: `/ayuda/errores/${e.codigo.toLowerCase()}`, m: "Errores", x: `${e.porque || ""} ${e.arreglo}`.slice(0, 400) })));
    escribir("buscar.json", JSON.stringify(indiceBusqueda));
    escribir("mapa.json", JSON.stringify(["/ayuda"].concat(gruposProblemas.length ? ["/ayuda/problemas"] : [], roles.map(r => `/ayuda/empezar/${r.id}`), modulos.filter(m => guias.some(g => g.modulo === m.id)).map(m => `/ayuda/${m.id}`), guias.map(g => `/ayuda/${g.modulo}/${g.slug}`), errores.length ? ["/ayuda/errores"].concat(errores.map(e => `/ayuda/errores/${e.codigo.toLowerCase()}`)) : [])));

    fs.writeFileSync(path.join(ORIGEN, "COBERTURA.md"), lineasCobertura.join("\n"));
    console.log(`Ayuda generada: ${guias.length} guias, ${errores.length} errores, ${cobertura.length - sinGuia.length}/${cobertura.length} funciones cubiertas.`);
    problemas.forEach(p => console.log("PROBLEMA:", p));
}

main();
