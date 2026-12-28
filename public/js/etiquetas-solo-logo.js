// Etiquetas "Solo logo": una modalidad aparte del diseñador (no usa la lista de productos ni cambia las etiquetas normales).
// La misma funcion arma la etiqueta de la vista previa y la que se imprime, para que salga igual que en pantalla.
(function () {
    const CLAVE = "nexo_etiqueta_solo_logo";
    const HOJAS = { carta: { texto: "Hoja carta", ancho: 216, alto: 279 }, a4: { texto: "Hoja A4", ancho: 210, alto: 297 } };
    const PAPELES = [["una", "Impresora de etiquetas"], ["cinta", "Etiquetadora 62 mm"], ["carta", "Hoja carta"], ["a4", "Hoja A4"]];
    const MEDIDAS = [[40, 20], [50, 25], [60, 40], [70, 50], [100, 50]];
    const MARGEN_HOJA = 5, ESPACIO_HOJA = 2;

    let cfg = null;
    let imagen = null; // { src, w, h } ya sin orillas en blanco (si asi se pide)
    let opciones = {}; // desde el celular: { logo, mandar: true }

    const limitar = (v, min, max) => Math.min(max, Math.max(min, Number(v) || 0));
    const redondear = v => Math.round(v * 10) / 10;
    const logoNegocio = () => { try { return opciones.logo || (typeof configuracionNegocio === "function" && configuracionNegocio()?.logo) || ""; } catch (error) { return ""; } };
    const avisar = (texto, titulo) => typeof alertaPOS === "function" ? alertaPOS(texto, titulo, "alerta") : window.alert(texto);

    function leerGuardado() {
        let g = {};
        try { g = JSON.parse(localStorage.getItem(CLAVE) || "{}") || {}; } catch (error) { g = {}; }
        return { ancho: 50, alto: 25, papel: "una", copias: 1, escala: 100, dx: 0, dy: 0, recortar: true, propia: "", ...g };
    }

    function guardar() {
        try { localStorage.setItem(CLAVE, JSON.stringify(cfg)); }
        catch (error) { try { localStorage.setItem(CLAVE, JSON.stringify({ ...cfg, propia: "" })); } catch (otro) { /* sin almacenamiento */ } }
    }

    // ---- Imagen ----
    function cargarImagen(src) {
        return new Promise((resolve, reject) => {
            const img = new Image();
            img.crossOrigin = "anonymous";
            img.onload = () => resolve(img);
            img.onerror = () => reject(new Error("No se pudo abrir la imagen."));
            img.src = src;
        });
    }

    // Achica imagenes enormes y, si se pide, quita las orillas blancas o transparentes (la causa de que un logo salga diminuto).
    async function prepararImagen(src, recortar) {
        const img = await cargarImagen(src);
        const escala = Math.min(1, 1200 / Math.max(img.naturalWidth || img.width || 1, img.naturalHeight || img.height || 1));
        const w = Math.max(1, Math.round((img.naturalWidth || img.width || 300) * escala));
        const h = Math.max(1, Math.round((img.naturalHeight || img.height || 300) * escala));
        const lienzo = document.createElement("canvas");
        lienzo.width = w; lienzo.height = h;
        const ctx = lienzo.getContext("2d");
        ctx.drawImage(img, 0, 0, w, h);

        let caja = { x: 0, y: 0, w, h };

        if (recortar) {
            const px = ctx.getImageData(0, 0, w, h).data;
            let x0 = w, y0 = h, x1 = -1, y1 = -1;
            for (let y = 0; y < h; y++) {
                for (let x = 0; x < w; x++) {
                    const i = (y * w + x) * 4;
                    if (px[i + 3] > 16 && (px[i] < 244 || px[i + 1] < 244 || px[i + 2] < 244)) {
                        if (x < x0) x0 = x;
                        if (x > x1) x1 = x;
                        if (y < y0) y0 = y;
                        if (y > y1) y1 = y;
                    }
                }
            }
            if (x1 >= x0 && y1 >= y0) caja = { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
        }

        const salida = document.createElement("canvas");
        salida.width = caja.w; salida.height = caja.h;
        const c2 = salida.getContext("2d");
        c2.fillStyle = "#fff";
        c2.fillRect(0, 0, caja.w, caja.h);
        c2.drawImage(lienzo, caja.x, caja.y, caja.w, caja.h, 0, 0, caja.w, caja.h);
        return { src: salida.toDataURL("image/png"), w: caja.w, h: caja.h };
    }

    async function refrescarImagen() {
        const origen = cfg.propia || logoNegocio();
        imagen = null;
        if (origen) {
            try { imagen = await prepararImagen(origen, cfg.recortar); }
            catch (error) {
                // Logo de otro sitio que no deja leer sus pixeles: se usa tal cual.
                try { const img = await new Promise((ok, mal) => { const i = new Image(); i.onload = () => ok(i); i.onerror = mal; i.src = origen; }); imagen = { src: origen, w: img.naturalWidth || 1, h: img.naturalHeight || 1 }; }
                catch (otro) { imagen = null; }
            }
        }
        pintar();
    }

    // ---- La etiqueta (vista previa e impresion) ----
    // Al 100 % el logo ocupa todo lo posible dentro de la etiqueta (con 1 mm de aire), sin deformarse.
    function medidasLogo() {
        const factor = Math.min((cfg.ancho - 2) / imagen.w, (cfg.alto - 2) / imagen.h) * (cfg.escala / 100);
        const w = imagen.w * factor, h = imagen.h * factor;
        return { w, h, x: (cfg.ancho - w) / 2 + cfg.dx, y: (cfg.alto - h) / 2 + cfg.dy };
    }

    function etiquetaHtml() {
        const m = medidasLogo();
        return `<div class="etl-etiqueta" style="position:relative;width:${cfg.ancho}mm;height:${cfg.alto}mm;overflow:hidden;background:#fff;"><img src="${imagen.src}" alt="" draggable="false" style="position:absolute;left:${m.x.toFixed(2)}mm;top:${m.y.toFixed(2)}mm;width:${m.w.toFixed(2)}mm;height:${m.h.toFixed(2)}mm;max-width:none;max-height:none;"></div>`;
    }

    function porHoja() {
        const hoja = HOJAS[cfg.papel];
        if (!hoja) return null;
        const columnas = Math.max(1, Math.floor((hoja.ancho - MARGEN_HOJA * 2 + ESPACIO_HOJA) / (cfg.ancho + ESPACIO_HOJA)));
        const filas = Math.max(1, Math.floor((hoja.alto - MARGEN_HOJA * 2 + ESPACIO_HOJA) / (cfg.alto + ESPACIO_HOJA)));
        return { columnas, filas, total: columnas * filas };
    }

    function problema() {
        if (cfg.papel === "cinta" && cfg.ancho > 62 && cfg.alto > 62) return "En la cinta de 62 mm, el ancho o el alto debe ser de 62 mm o menos.";
        const hoja = HOJAS[cfg.papel];
        if (hoja && (cfg.ancho > hoja.ancho - MARGEN_HOJA * 2 || cfg.alto > hoja.alto - MARGEN_HOJA * 2)) return "La etiqueta es más grande que la hoja.";
        return "";
    }

    function documentoImpresion() {
        const una = etiquetaHtml();
        const copias = Math.round(limitar(cfg.copias, 1, 500));
        let pagina, paginas = [];

        if (cfg.papel === "una") {
            pagina = `${cfg.ancho}mm ${cfg.alto}mm`;
            paginas = Array(copias).fill(`<div class="p" style="width:${cfg.ancho}mm;height:${cfg.alto}mm;">${una}</div>`);
        } else if (cfg.papel === "cinta") {
            const girar = cfg.ancho > 62; // mas larga que la cinta: sale girada, a lo largo
            const largo = girar ? cfg.ancho : cfg.alto;
            const hueco = girar ? (62 - cfg.alto) / 2 : (62 - cfg.ancho) / 2;
            const dentro = girar
                ? `<div style="position:absolute;left:0;top:0;transform-origin:0 0;transform:translateX(${hueco + cfg.alto}mm) rotate(90deg);">${una}</div>`
                : `<div style="position:absolute;left:${hueco}mm;top:0;">${una}</div>`;
            pagina = `62mm ${largo}mm`;
            paginas = Array(copias).fill(`<div class="p" style="width:62mm;height:${largo}mm;">${dentro}</div>`);
        } else {
            const hoja = HOJAS[cfg.papel], cuadricula = porHoja();
            pagina = `${hoja.ancho}mm ${hoja.alto}mm`;
            for (let i = 0; i < copias; i += cuadricula.total) {
                paginas.push(`<div class="p" style="width:${hoja.ancho}mm;height:${hoja.alto - 1}mm;padding:${MARGEN_HOJA}mm;display:grid;grid-template-columns:repeat(${cuadricula.columnas},${cfg.ancho}mm);grid-auto-rows:${cfg.alto}mm;gap:${ESPACIO_HOJA}mm;justify-content:center;align-content:start;">${Array(Math.min(cuadricula.total, copias - i)).fill(una).join("")}</div>`);
            }
        }

        return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Etiquetas solo logo</title><style>@page{size:${pagina};margin:0;}*{box-sizing:border-box;}body{margin:0;padding:0;-webkit-print-color-adjust:exact;print-color-adjust:exact;}.p{position:relative;overflow:hidden;page-break-after:always;break-after:page;}.p:last-child{page-break-after:auto;break-after:auto;}</style></head><body>${paginas.join("")}</body></html>`;
    }

    function imprimir() {
        if (!imagen) return avisar("Primero elige una imagen.", "Falta el logo");
        if (problema()) return avisar(problema(), "No cabe");
        const ventana = window.open("", "_blank", "width=900,height=720");
        if (!ventana) return avisar("Tu navegador bloqueó la ventana de impresión. Permite ventanas emergentes para Nexo POS e intenta de nuevo.", "Ventana bloqueada");
        ventana.document.write(documentoImpresion());
        ventana.document.close();
        const lista = [...ventana.document.images].map(img => img.complete ? null : new Promise(ok => { img.onload = img.onerror = ok; }));
        Promise.all(lista).then(() => setTimeout(() => { ventana.focus(); ventana.print(); }, 150));
        return true;
    }

    // La computadora del negocio imprime lo que se mando del celular (ver imprimirTrabajoColaEtiquetas).
    window.imprimirEtiquetaSoloLogo = function (trabajo) {
        const antes = { cfg, imagen };
        try {
            cfg = { ...leerGuardado(), ...trabajo };
            imagen = trabajo.imagen;
            return imprimir() === true;
        } finally { cfg = antes.cfg; imagen = antes.imagen; }
    };

    // Del celular a la cola de impresion. La imagen va achicada para que el envio sea ligero.
    async function mandar(boton, soloUnas) {
        if (!imagen) return avisar("Primero elige una imagen.", "Falta el logo");
        if (problema()) return avisar(problema(), "No cabe");
        boton.disabled = true;
        const aviso = caja().querySelector(".etl-aviso");
        aviso.textContent = "Mandando…";
        try {
            const img = await cargarImagen(imagen.src);
            let lado = 700, src = "";
            do {
                const k = Math.min(1, lado / Math.max(img.width, img.height));
                const lienzo = document.createElement("canvas");
                lienzo.width = Math.max(1, Math.round(img.width * k)); lienzo.height = Math.max(1, Math.round(img.height * k));
                lienzo.getContext("2d").drawImage(img, 0, 0, lienzo.width, lienzo.height);
                src = lienzo.toDataURL("image/png");
                lado = Math.round(lado * 0.7);
            } while (src.length > 300000 && lado > 100);
            const { ancho, alto, papel, escala, dx, dy } = cfg;
            const copias = soloUnas || cfg.copias;
            // El celular manda con su propia sesion (opciones.llamar ya regresa los datos y falla si el servidor dice que no).
            const datos = await opciones.llamar("/etiquetas-cola", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ soloLogo: { ancho, alto, papel, copias, escala, dx, dy, imagen: { src, w: imagen.w, h: imagen.h } }, enviadoPor: "El celular" })
            });
            if (!datos?.ok) throw new Error(datos?.error || "No se pudo mandar.");
            aviso.textContent = `Mandado: ${datos.total} etiqueta(s). En la computadora del negocio sale el aviso para imprimir.`;
        } catch (error) {
            aviso.textContent = error.message || "No se pudo mandar. Revisa tu internet.";
        } finally { boton.disabled = false; }
    }

    // ---- Pantalla ----
    const caja = () => document.getElementById("etlFondo");

    function deslizador(campo, titulo, min, max, valor, unidad) {
        return `<label class="etl-desliza"><span>${titulo}<b data-etl-val="${campo}">${valor} ${unidad}</b></span><input type="range" data-etl="${campo}" min="${min}" max="${max}" step="${campo === "escala" ? 1 : 0.5}" value="${valor}"></label>`;
    }

    function pintarControles() {
        const origen = cfg.propia ? "Imagen elegida" : logoNegocio() ? "Logo de mi negocio" : "Todavía no hay imagen";
        caja().querySelector(".etl-controles").innerHTML = `
            <h4>1 · Tu logo</h4>
            <p class="etl-nota">${origen}</p>
            <div class="etl-botones">
                <label class="etl-boton">Elegir imagen<input type="file" accept="image/*" data-etl="archivo" hidden></label>
                ${cfg.propia && logoNegocio() ? `<button type="button" class="etl-boton" data-etl-accion="mio">Usar el de mi negocio</button>` : ""}
            </div>
            <label class="etl-check"><input type="checkbox" data-etl="recortar" ${cfg.recortar ? "checked" : ""}> Quitar las orillas en blanco (para que salga más grande)</label>

            <h4>2 · Tamaño de la etiqueta</h4>
            <div class="etl-chips">${MEDIDAS.map(([a, b]) => `<button type="button" class="etl-chip ${cfg.ancho === a && cfg.alto === b ? "activo" : ""}" data-etl-accion="medida" data-a="${a}" data-b="${b}">${a} × ${b}</button>`).join("")}</div>
            <div class="etl-par">
                <label>Ancho (mm)<input type="number" data-etl="ancho" min="10" max="200" value="${cfg.ancho}"></label>
                <label>Alto (mm)<input type="number" data-etl="alto" min="10" max="200" value="${cfg.alto}"></label>
            </div>

            <h4>3 · Acomoda el logo</h4>
            ${deslizador("escala", "Tamaño del logo", 20, 200, cfg.escala, "%")}
            ${deslizador("dx", "Izquierda / derecha", -cfg.ancho / 2, cfg.ancho / 2, cfg.dx, "mm")}
            ${deslizador("dy", "Arriba / abajo", -cfg.alto / 2, cfg.alto / 2, cfg.dy, "mm")}
            <div class="etl-botones">
                <button type="button" class="etl-boton" data-etl-accion="ajustar">Llenar la etiqueta</button>
                <button type="button" class="etl-boton" data-etl-accion="centrar">Centrar</button>
            </div>

            <h4>4 · Imprimir en</h4>
            <div class="etl-chips">${PAPELES.map(([id, texto]) => `<button type="button" class="etl-chip ${cfg.papel === id ? "activo" : ""}" data-etl-accion="papel" data-id="${id}">${texto}</button>`).join("")}</div>
            <div class="etl-par"><label>Cuántas etiquetas<input type="number" data-etl="copias" min="1" max="500" value="${cfg.copias}"></label>
            ${porHoja() ? `<button type="button" class="etl-boton" data-etl-accion="llenar">Llenar una hoja (${porHoja().total})</button>` : ""}</div>`;
    }

    // Solo la vista previa: los controles no se vuelven a dibujar mientras se arrastra un deslizador.
    function pintarVista() {
        const lienzo = caja()?.querySelector(".etl-lienzo");
        if (!lienzo) return;
        const aviso = caja().querySelector(".etl-aviso");
        const pie = caja().querySelector(".etl-pie-medida");

        if (!imagen) {
            lienzo.innerHTML = `<p class="etl-vacio">Elige una imagen para verla aquí.<br>También puedes subir tu logo en Configuración → Mi negocio.</p>`;
            lienzo.style.cssText = "";
            aviso.textContent = ""; pie.textContent = "";
            return;
        }

        const escenario = caja().querySelector(".etl-escenario");
        const PX = 96 / 25.4;
        const zoom = Math.min(6, (escenario.clientWidth - 48) / (cfg.ancho * PX), (escenario.clientHeight - 48) / (cfg.alto * PX));
        lienzo.style.cssText = `width:${cfg.ancho * PX * zoom}px;height:${cfg.alto * PX * zoom}px;`;
        lienzo.innerHTML = `<div style="transform:scale(${zoom});transform-origin:0 0;">${etiquetaHtml()}</div>`;
        lienzo.dataset.pxMm = String(PX * zoom);

        const m = medidasLogo();
        const sale = m.x < -0.05 || m.y < -0.05 || m.x + m.w > cfg.ancho + 0.05 || m.y + m.h > cfg.alto + 0.05;
        aviso.textContent = problema() || (sale ? "Una parte del logo queda fuera de la etiqueta y no se va a imprimir." : "");
        const cuadricula = porHoja();
        pie.textContent = `Etiqueta ${cfg.ancho} × ${cfg.alto} mm · logo ${redondear(m.w)} × ${redondear(m.h)} mm${cuadricula ? ` · caben ${cuadricula.total} por hoja` : ""}`;
    }

    function pintar() {
        if (!caja()) return;
        pintarControles();
        pintarVista();
    }

    function ponerValor(campo, valor) {
        cfg[campo] = valor;
        const control = caja().querySelector(`input[type=range][data-etl="${campo}"]`);
        if (control) control.value = valor;
        const texto = caja().querySelector(`[data-etl-val="${campo}"]`);
        if (texto) texto.textContent = `${valor} ${campo === "escala" ? "%" : "mm"}`;
    }

    function alEscribir(evento) {
        const campo = evento.target.dataset.etl;
        if (!["escala", "dx", "dy"].includes(campo)) return;
        ponerValor(campo, Number(evento.target.value));
        guardar();
        pintarVista();
    }

    async function alCambiar(evento) {
        const control = evento.target, campo = control.dataset.etl;
        if (!campo) return;

        if (campo === "archivo") {
            const archivo = control.files?.[0];
            if (!archivo) return;
            try {
                const url = await new Promise((ok, mal) => { const lector = new FileReader(); lector.onload = () => ok(lector.result); lector.onerror = mal; lector.readAsDataURL(archivo); });
                cfg.propia = (await prepararImagen(url, false)).src;
            } catch (error) { return alertaPOS("No se pudo abrir esa imagen. Usa una foto PNG o JPG.", "Imagen no válida", "alerta"); }
            Object.assign(cfg, { escala: 100, dx: 0, dy: 0 });
            guardar();
            return refrescarImagen();
        }

        if (campo === "recortar") { cfg.recortar = control.checked; guardar(); return refrescarImagen(); }

        if (campo === "ancho" || campo === "alto") {
            cfg[campo] = Math.round(limitar(control.value, 10, 200));
            cfg.dx = limitar(cfg.dx, -cfg.ancho / 2, cfg.ancho / 2);
            cfg.dy = limitar(cfg.dy, -cfg.alto / 2, cfg.alto / 2);
        } else if (campo === "copias") {
            cfg.copias = Math.round(limitar(control.value, 1, 500));
        } else return;

        guardar();
        pintar();
    }

    function alTocar(evento) {
        const el = evento.target.closest("[data-etl-accion]");
        if (!el) return;
        const accion = el.dataset.etlAccion;

        if (accion === "cerrar") return cerrar();
        if (accion === "imprimir") return imprimir();
        if (accion === "mandar") return mandar(el);
        if (accion === "prueba") return mandar(el, 1);
        if (accion === "prueba-aqui") {
            const copias = cfg.copias;
            cfg.copias = 1;
            try { return imprimir(); } finally { cfg.copias = copias; }
        }
        if (accion === "mio") { cfg.propia = ""; guardar(); return refrescarImagen(); }
        if (accion === "medida") Object.assign(cfg, { ancho: Number(el.dataset.a), alto: Number(el.dataset.b), dx: 0, dy: 0 });
        else if (accion === "ajustar") Object.assign(cfg, { escala: 100, dx: 0, dy: 0 });
        else if (accion === "centrar") Object.assign(cfg, { dx: 0, dy: 0 });
        else if (accion === "papel") cfg.papel = el.dataset.id;
        else if (accion === "llenar") cfg.copias = porHoja().total;
        else return;

        guardar();
        pintar();
    }

    // Arrastrar el logo en la vista previa (con imán al centro).
    function alArrastrar(evento) {
        const lienzo = evento.target.closest(".etl-lienzo");
        if (!lienzo || !imagen) return;
        evento.preventDefault();
        const inicio = { x: evento.clientX, y: evento.clientY, dx: cfg.dx, dy: cfg.dy };
        const pxMm = Number(lienzo.dataset.pxMm) || 4;
        const iman = v => Math.abs(v) < 1 ? 0 : Math.round(v * 2) / 2;
        const mover = e => {
            ponerValor("dx", iman(limitar(inicio.dx + (e.clientX - inicio.x) / pxMm, -cfg.ancho / 2, cfg.ancho / 2)));
            ponerValor("dy", iman(limitar(inicio.dy + (e.clientY - inicio.y) / pxMm, -cfg.alto / 2, cfg.alto / 2)));
            pintarVista();
        };
        const soltar = () => { window.removeEventListener("pointermove", mover); window.removeEventListener("pointerup", soltar); guardar(); };
        window.addEventListener("pointermove", mover);
        window.addEventListener("pointerup", soltar);
    }

    function alTeclear(evento) { if (evento.key === "Escape") cerrar(); }

    function cerrar() {
        caja()?.remove();
        window.removeEventListener("resize", pintarVista);
        document.removeEventListener("keydown", alTeclear);
    }

    window.abrirEtiquetaSoloLogo = function (conOpciones = {}) {
        cerrar();
        opciones = conOpciones;
        cfg = leerGuardado();
        const fondo = document.createElement("div");
        fondo.id = "etlFondo";
        fondo.className = "etl-fondo";
        fondo.innerHTML = `<section class="etl-ventana" role="dialog" aria-modal="true" aria-label="Etiquetas solo logo">
            <header class="etl-cabecera"><div><h3>Solo logo</h3><p>Imprime etiquetas únicamente con tu logo.</p></div><button type="button" class="etl-boton" data-etl-accion="cerrar">Cerrar</button></header>
            <div class="etl-cuerpo">
                <div class="etl-controles"></div>
                <div class="etl-vista">
                    <div class="etl-escenario"><div class="etl-lienzo"></div></div>
                    <p class="etl-pie-medida"></p>
                    <p class="etl-nota">Arrastra el logo para acomodarlo. Así sale impreso.</p>
                    <p class="etl-aviso" aria-live="polite"></p>
                    ${opciones.mandar
                        ? `<button type="button" class="etl-boton" data-etl-accion="prueba">Imprimir prueba (1 etiqueta)</button>
                    <button type="button" class="etl-imprimir" data-etl-accion="mandar">Mandar a la computadora del negocio</button>
                    <button type="button" class="etl-boton" data-etl-accion="imprimir">Imprimir desde este celular</button>`
                        : `<button type="button" class="etl-boton" data-etl-accion="prueba-aqui">Imprimir prueba (1 etiqueta)</button>
                    <button type="button" class="etl-imprimir" data-etl-accion="imprimir">Imprimir etiquetas</button>`}
                    <p class="etl-nota">En el cuadro de impresión usa escala 100 % (sin «ajustar a página»).</p>
                </div>
            </div>
        </section>`;
        document.body.appendChild(fondo);
        fondo.addEventListener("click", alTocar);
        fondo.addEventListener("input", alEscribir);
        fondo.addEventListener("change", alCambiar);
        fondo.addEventListener("pointerdown", alArrastrar);
        window.addEventListener("resize", pintarVista);
        document.addEventListener("keydown", alTeclear);
        pintar();
        refrescarImagen();
    };
})();
