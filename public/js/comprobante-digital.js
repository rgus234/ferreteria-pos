/* Comprobante digital de recargas y pagos de servicios: una imagen con los logos para mandarla por WhatsApp. Igual en celular y computadora.
   window.nexoComprobante.abrir(d) con d = { negocio, tipo: "pago" | "recarga" | "tarjeta", compania, carrierId, monto, cargo, referencia, folio, fecha (ms), pin, prueba }. */
(function () {
    const ANCHO = 1080;
    const FUENTE = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";
    const dinero = v => "$" + Number(v || 0).toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const TITULOS = { pago: "Pago exitoso", recarga: "Recarga exitosa", tarjeta: "Tu tarjeta está lista" };

    const cargarImagen = src => new Promise(resolver => {
        const img = new Image();
        img.onload = () => resolver(img);
        img.onerror = () => resolver(null);
        img.src = src;
    });

    function caja(c, x, y, ancho, alto, radio, color) {
        c.beginPath();
        c.moveTo(x + radio, y);
        c.arcTo(x + ancho, y, x + ancho, y + alto, radio);
        c.arcTo(x + ancho, y + alto, x, y + alto, radio);
        c.arcTo(x, y + alto, x, y, radio);
        c.arcTo(x, y, x + ancho, y, radio);
        c.closePath();
        if (color) { c.fillStyle = color; c.fill(); }
    }

    // La imagen entera dentro del cuadro, sin deformarla.
    function ajustada(c, img, x, y, ancho, alto) {
        const escala = Math.min(ancho / img.width, alto / img.height);
        c.drawImage(img, x + (ancho - img.width * escala) / 2, y + (alto - img.height * escala) / 2, img.width * escala, img.height * escala);
    }

    // Escribe achicando la letra hasta que quepa.
    function texto(c, valor, x, y, { tam = 36, peso = 400, color = "#16202c", max = 900, alinear = "center" } = {}) {
        let t = tam;
        do { c.font = `${peso} ${t}px ${FUENTE}`; t -= 2; } while (c.measureText(valor).width > max && t > 18);
        c.fillStyle = color;
        c.textAlign = alinear;
        c.textBaseline = "alphabetic";
        c.fillText(valor, x, y);
    }

    // Hoja blanca y sobria: logo de la empresa, resultado, importe y los datos en renglones.
    async function dibujar(d) {
        const [nexo, marca] = await Promise.all([
            cargarImagen("/icons/nexo-pos-icon-192.png"),
            d.carrierId ? cargarImagen(`/img/marcas/${encodeURIComponent(d.carrierId)}.png`) : Promise.resolve(null)
        ]);
        const total = Number(d.monto || 0) + Number(d.cargo || 0);
        const fecha = new Date(d.fecha || Date.now()).toLocaleString("es-MX", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
        const medidor = document.createElement("canvas").getContext("2d");
        medidor.font = `600 32px ${FUENTE}`;
        // Lo que no cabe en un renglon (el domicilio) se parte.
        const renglones = valor => String(valor).split(" ").reduce((lineas, palabra) => {
            const junta = lineas.length ? `${lineas[lineas.length - 1]} ${palabra}` : palabra;
            if (lineas.length && medidor.measureText(junta).width <= 600) lineas[lineas.length - 1] = junta; else lineas.push(palabra);
            return lineas;
        }, []).slice(0, 4);
        // El codigo de barras de CFE trae el numero de servicio adentro: se muestra ese, que si se entiende.
        const barras = String(d.referencia || "").replace(/\s/g, "").match(/^01(\d{12})\d{16}$/);
        const filas = [
            ...(d.nombre ? [["Titular", renglones(d.nombre)]] : []),
            ...(d.domicilio ? [["Domicilio", renglones(d.domicilio)]] : []),
            barras ? ["No. de servicio", barras[1]] : [d.tipo === "pago" ? "Referencia" : d.tipo === "tarjeta" ? "Celular" : "Número", d.referencia || "—"],
            ...(Number(d.cargo) > 0 ? [["Importe", dinero(d.monto)], ["Comisión", dinero(d.cargo)]] : []),
            ["Fecha", fecha],
            ["Folio", d.folio || "—"],
            ["Atendido en", d.negocio || "—"]
        ];

        const altoFila = v => 88 + (Array.isArray(v) ? (v.length - 1) * 42 : 0);
        const altoPin = d.pin ? 180 : 0;
        const alto = 760 + filas.reduce((s, [, v]) => s + altoFila(v), 0) + altoPin;
        const lienzo = document.createElement("canvas");
        lienzo.width = ANCHO;
        lienzo.height = alto;
        const c = lienzo.getContext("2d");
        c.fillStyle = "#fff";
        c.fillRect(0, 0, ANCHO, alto);
        c.fillStyle = "#1f62c4";
        c.fillRect(0, 0, ANCHO, 10);

        if (marca) ajustada(c, marca, ANCHO / 2 - 140, 70, 280, 120);
        else texto(c, d.compania || "", ANCHO / 2, 152, { tam: 56, peso: 700 });

        // Palomita chica y el resultado, centrados juntos.
        const titulo = TITULOS[d.tipo] || TITULOS.pago;
        c.font = `600 34px ${FUENTE}`;
        const ancho = c.measureText(titulo).width;
        const izquierda = ANCHO / 2 - (ancho + 56) / 2;
        c.beginPath();
        c.arc(izquierda + 20, 268, 20, 0, Math.PI * 2);
        c.fillStyle = "#138a5e";
        c.fill();
        c.strokeStyle = "#fff";
        c.lineWidth = 5;
        c.lineCap = "round";
        c.lineJoin = "round";
        c.beginPath();
        c.moveTo(izquierda + 11, 268);
        c.lineTo(izquierda + 18, 275);
        c.lineTo(izquierda + 30, 261);
        c.stroke();
        texto(c, titulo, izquierda + 56, 280, { tam: 34, peso: 600, color: "#138a5e", alinear: "left" });
        texto(c, dinero(total), ANCHO / 2, 400, { tam: 112, peso: 700, color: "#0f1722" });
        texto(c, d.compania || "", ANCHO / 2, 456, { tam: 30, color: "#7a8496" });

        const raya = y => { c.fillStyle = "#e8ebf0"; c.fillRect(80, y, ANCHO - 160, 2); };
        let y = 510;
        if (d.pin) {
            caja(c, 80, y, ANCHO - 160, 150, 20, "#f4f6f9");
            texto(c, "Tu código", ANCHO / 2, y + 50, { tam: 28, color: "#7a8496" });
            texto(c, d.pin, ANCHO / 2, y + 112, { tam: 52, peso: 700, max: ANCHO - 240 });
            y += altoPin;
        }

        filas.forEach(([rotulo, valor]) => {
            raya(y);
            texto(c, rotulo, 80, y + 55, { tam: 30, color: "#7a8496", alinear: "left", max: 280 });
            const lineas = Array.isArray(valor) ? valor : [String(valor)];
            lineas.forEach((linea, i) => texto(c, linea, ANCHO - 80, y + 55 + i * 42, { tam: 32, peso: 600, alinear: "right", max: 600 }));
            y += altoFila(valor);
        });
        raya(y);

        // Firma discreta de Nexo.
        c.font = `600 28px ${FUENTE}`;
        const firma = "Comprobante de Nexo POS";
        const x = ANCHO / 2 - (c.measureText(firma).width + 60) / 2;
        if (nexo) { c.save(); caja(c, x, y + 84, 44, 44, 11); c.clip(); c.drawImage(nexo, x, y + 84, 44, 44); c.restore(); }
        texto(c, firma, x + 60, y + 116, { tam: 28, peso: 600, color: "#3b4657", alinear: "left" });
        texto(c, "nexoposoficial.com", ANCHO / 2, y + 172, { tam: 26, color: "#9aa3b2" });

        if (d.prueba) {
            c.save();
            c.translate(ANCHO / 2, alto / 2);
            c.rotate(-Math.PI / 6);
            texto(c, "DEMOSTRACIÓN", 0, 0, { tam: 130, peso: 800, color: "rgba(220,38,38,.16)", max: 1100 });
            c.restore();
        }

        return lienzo;
    }

    const aImagen = lienzo => new Promise(resolver => lienzo.toBlob(resolver, "image/png"));

    // La foto del celular pesa varios MB: se achica antes de mandarla.
    async function reducirFoto(foto) {
        const url = URL.createObjectURL(foto);
        const img = await cargarImagen(url);
        URL.revokeObjectURL(url);
        if (!img) throw new Error("No se pudo abrir la foto.");
        const escala = Math.min(1, 1600 / Math.max(img.width, img.height));
        const lienzo = document.createElement("canvas");
        lienzo.width = Math.round(img.width * escala);
        lienzo.height = Math.round(img.height * escala);
        lienzo.getContext("2d").drawImage(img, 0, 0, lienzo.width, lienzo.height);
        return lienzo.toDataURL("image/jpeg", 0.85);
    }

    function estilos() {
        if (document.getElementById("nxcpCss")) return;
        const e = document.createElement("style");
        e.id = "nxcpCss";
        e.textContent = `.nxcp{position:fixed;inset:0;z-index:2147482500;display:flex;flex-direction:column;align-items:center;justify-content:center;background:rgba(10,14,22,.72);font-family:inherit}
.nxcp-vista{flex:1 1 auto;min-height:0;width:100%;display:flex;align-items:center;justify-content:center;padding:calc(16px + env(safe-area-inset-top)) 20px 16px;box-sizing:border-box}
.nxcp img{max-width:min(360px,100%);max-height:100%;object-fit:contain;border-radius:10px;box-shadow:0 12px 36px rgba(0,0,0,.35)}
.nxcp-panel{flex:none;width:min(440px,100%);max-height:62vh;overflow:auto;box-sizing:border-box;padding:16px 16px calc(14px + env(safe-area-inset-bottom));display:grid;gap:10px;background:#fff;border-radius:18px 18px 0 0;color:#0f1722}
@media (min-width:700px){.nxcp-panel{border-radius:14px;margin-bottom:18px}}
.nxcp .nxcp-panel button{display:flex;align-items:center;justify-content:center;gap:8px;width:100%;min-height:46px;margin:0;padding:0 12px;border:1px solid #dde2ea;border-radius:10px;background:#fff;color:#1d2635;font:inherit;font-size:14px;font-weight:600;letter-spacing:0;text-transform:none;cursor:pointer;box-shadow:none;transform:none}
.nxcp .nxcp-panel button:hover{background:#f5f7fa}
.nxcp .nxcp-panel button.nxcp-principal{background:#1f62c4;border-color:#1f62c4;color:#fff;font-size:15px;min-height:50px}
.nxcp .nxcp-panel button.nxcp-cerrar{border:0;min-height:36px;color:#6b7486;font-weight:500}
.nxcp .nxcp-panel button span{color:inherit;font:inherit;margin:0;opacity:1}
.nxcp svg{width:18px;height:18px;flex:none;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
.nxcp-acciones{display:grid;grid-auto-flow:column;grid-auto-columns:1fr;gap:8px}
.nxcp .nxcp-panel .nxcp-acciones button{flex-direction:column;gap:6px;min-height:62px;font-size:12.5px;padding:8px 4px}
.nxcp-acciones svg{color:#1f62c4;width:20px;height:20px}
.nxcp-aviso{margin:0;color:#3b4657;font-size:13px;text-align:center}
.nxcp-aviso:empty,.nxcp [hidden]{display:none!important}
.nxcp-forma{display:grid;gap:8px}
.nxcp .nxcp-forma input{width:100%;box-sizing:border-box;min-height:46px;margin:0;padding:0 12px;border:1px solid #dde2ea;border-radius:10px;background:#fff;color:#0f1722;font:inherit;font-size:16px}`;
        document.head.appendChild(e);
    }

    async function abrir(d) {
        estilos();
        // Nombre y domicilio que ya se habian guardado para este numero de servicio.
        const conTitular = d.tipo === "pago" && d.pedir && d.servicio && d.numero;
        if (conTitular && d.nombre === undefined) {
            const guardado = await d.pedir(`/recargas/titular?servicio=${encodeURIComponent(d.servicio)}&referencia=${encodeURIComponent(d.numero)}`).catch(() => null);
            d = { ...d, nombre: guardado?.nombre || "", domicilio: guardado?.domicilio || "" };
        }
        let blob = await aImagen(await dibujar(d));
        const nombre = `comprobante-${String(d.folio || Date.now()).replace(/[^A-Za-z0-9-]/g, "")}.png`;
        let archivo = typeof File === "function" ? new File([blob], nombre, { type: "image/png" }) : null;
        const puedeCompartir = Boolean(archivo && navigator.canShare && navigator.canShare({ files: [archivo] }));
        const puedeCopiar = Boolean(!puedeCompartir && navigator.clipboard?.write && window.ClipboardItem);
        let url = URL.createObjectURL(blob);

        document.querySelector(".nxcp")?.remove();
        const capa = document.createElement("div");
        capa.className = "nxcp";
        const boton = (accion, dibujo, rotulo, clase = "") => `<button type="button" data-nxcp="${accion}" class="${clase}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${dibujo}"/></svg><span>${rotulo}</span></button>`;
        const ICONOS = {
            enviar: "M22 2 11 13M22 2l-7 20-4-9-9-4 20-7Z",
            copiar: "M9 9h11v11H9zM5 15H4V4h11v1",
            camara: "M4 7h3l2-3h6l2 3h3v12H4zM12 16.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Z",
            lapiz: "M4 20h4L19 9l-4-4L4 16v4ZM13.5 6.5l4 4",
            bajar: "M12 4v11M7 10l5 5 5-5M5 20h14"
        };
        capa.innerHTML = `<div class="nxcp-vista"><img src="${url}" alt="Comprobante"></div><div class="nxcp-panel">
            ${puedeCompartir ? boton("compartir", ICONOS.enviar, "Enviar comprobante", "nxcp-principal") : ""}
            ${puedeCopiar ? boton("copiar", ICONOS.copiar, "Copiar para pegar en WhatsApp", "nxcp-principal") : ""}
            <p class="nxcp-aviso" role="status"></p>
            <div class="nxcp-forma" hidden><input name="nombre" maxlength="80" placeholder="Nombre del titular" aria-label="Nombre del titular"><input name="domicilio" maxlength="160" placeholder="Domicilio" aria-label="Domicilio"><button type="button" data-nxcp="guardar-titular" class="nxcp-principal">Poner en el comprobante</button></div>
            <div class="nxcp-acciones">
                ${conTitular ? boton("foto", ICONOS.camara, "Foto del recibo") + boton("escribir", ICONOS.lapiz, "Escribir nombre") : ""}
                ${boton("guardar", ICONOS.bajar, "Guardar imagen")}
            </div>
            ${conTitular ? `<input type="file" accept="image/*" capture="environment" hidden>` : ""}
            <button type="button" class="nxcp-cerrar" data-nxcp="cerrar">Cerrar</button></div>`;

        const cerrar = () => { capa.remove(); URL.revokeObjectURL(url); };
        const avisar = mensaje => { const p = capa.querySelector(".nxcp-aviso"); if (p) p.textContent = mensaje; };
        const forma = () => capa.querySelector(".nxcp-forma");
        const abrirForma = () => {
            forma().hidden = false;
            forma().querySelector("[name=nombre]").value = d.nombre || "";
            forma().querySelector("[name=domicilio]").value = d.domicilio || "";
        };
        // Vuelve a dibujar la imagen con el nombre y el domicilio nuevos.
        const repintar = async datos => {
            d = { ...d, nombre: datos.nombre, domicilio: datos.domicilio };
            blob = await aImagen(await dibujar(d));
            archivo = archivo && new File([blob], nombre, { type: "image/png" });
            URL.revokeObjectURL(url);
            url = URL.createObjectURL(blob);
            capa.querySelector("img").src = url;
        };
        // El servidor responde {ok:false} (computadora) o lanza el error (celular): los dos llegan como error.
        const enviar = async (ruta, cuerpo) => {
            const r = await d.pedir(ruta, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ servicio: d.servicio, referencia: d.numero, ...cuerpo }) });
            if (!r?.ok) throw new Error(r?.error || "No se pudo. Intenta de nuevo.");
            return r;
        };
        capa.addEventListener("keydown", evento => evento.stopPropagation());
        capa.querySelector("input[type=file]")?.addEventListener("change", async evento => {
            const foto = evento.target.files?.[0];
            evento.target.value = "";
            if (!foto) return;
            avisar("Leyendo el recibo…");
            try {
                const r = await enviar("/recargas/titular/foto", { imagen: await reducirFoto(foto) });
                if (r.coincide === false) return avisar(`Ese recibo es de otro número (${r.numero}). No se puso el nombre.`);
                if (r.coincide) { await repintar(r); forma().hidden = true; return avisar("Listo. Revisa que el nombre esté bien."); }
                abrirForma();
                forma().querySelector("[name=nombre]").value = r.nombre;
                forma().querySelector("[name=domicilio]").value = r.domicilio;
                avisar("No se leyó el número: revisa que sea el recibo correcto.");
            } catch (error) { avisar(error.message); }
        });
        capa.addEventListener("click", async evento => {
            evento.stopPropagation();
            const boton = evento.target.closest("button");
            const accion = boton?.dataset.nxcp;
            const rotular = rotulo => { boton.querySelector("span").textContent = rotulo; };
            if (evento.target === capa || evento.target.classList.contains("nxcp-vista") || accion === "cerrar") return cerrar();
            if (accion === "foto") return capa.querySelector("input[type=file]").click();
            if (accion === "escribir") return abrirForma();
            if (accion === "guardar-titular") {
                try {
                    await repintar(await enviar("/recargas/titular", { nombre: forma().querySelector("[name=nombre]").value, domicilio: forma().querySelector("[name=domicilio]").value }));
                    forma().hidden = true;
                    avisar("Guardado: la próxima vez sale solo.");
                } catch (error) { avisar(error.message); }
                return;
            }
            if (accion === "compartir") {
                try { await navigator.share({ files: [archivo] }); } catch (error) { /* cerró la ventana de compartir */ }
            } else if (accion === "copiar") {
                try { await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]); rotular("Copiada: pégala en el chat"); }
                catch (error) { rotular("No se pudo copiar: usa Guardar imagen"); }
            } else if (accion === "guardar") {
                const enlace = document.createElement("a");
                enlace.href = url;
                enlace.download = nombre;
                enlace.click();
            }
        });
        document.body.appendChild(capa);
    }

    window.nexoComprobante = { abrir, dibujar };
    // El codigo de barras de CFE (30 digitos) trae el importe: 01 + servicio (12) + fecha limite (6) + importe (9) + control. 0 = no es ese codigo.
    window.nexoImporteRecibo = codigo => Number(/^01\d{18}(\d{9})\d$/.exec(String(codigo || "").replace(/\D/g, ""))?.[1] || 0);
})();
