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

    async function dibujar(d) {
        const [nexo, marca] = await Promise.all([
            cargarImagen("/icons/nexo-pos-icon-192.png"),
            d.carrierId ? cargarImagen(`/img/marcas/${encodeURIComponent(d.carrierId)}.png`) : Promise.resolve(null)
        ]);
        const total = Number(d.monto || 0) + Number(d.cargo || 0);
        const fecha = new Date(d.fecha || Date.now()).toLocaleString("es-MX", { day: "2-digit", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" });
        const medidor = document.createElement("canvas").getContext("2d");
        medidor.font = `700 32px ${FUENTE}`;
        // El domicilio no cabe en una linea: se parte en renglones.
        const renglones = valor => String(valor).split(" ").reduce((lineas, palabra) => {
            const junta = lineas.length ? `${lineas[lineas.length - 1]} ${palabra}` : palabra;
            if (lineas.length && medidor.measureText(junta).width <= 580) lineas[lineas.length - 1] = junta; else lineas.push(palabra);
            return lineas;
        }, []).slice(0, 4);
        const filas = [
            ["Negocio", d.negocio || "—"],
            ...(d.nombre ? [["Titular", d.nombre]] : []),
            ...(d.domicilio ? [["Domicilio", renglones(d.domicilio)]] : []),
            [d.tipo === "pago" ? "Referencia" : d.tipo === "tarjeta" ? "Celular" : "Número", d.referencia || "—"],
            ["Fecha", fecha],
            ["Folio", d.folio || "—"]
        ];
        if (Number(d.cargo) > 0) filas.push([d.tipo === "pago" ? "Importe del recibo" : "Importe", dinero(d.monto)], ["Comisión por servicio", dinero(d.cargo)]);

        const altoPin = d.pin ? 190 : 0;
        const alto = 960 + filas.reduce((s, [, v]) => s + 96 + (Array.isArray(v) ? (v.length - 1) * 42 : 0), 0) + altoPin;
        const lienzo = document.createElement("canvas");
        lienzo.width = ANCHO;
        lienzo.height = alto;
        const c = lienzo.getContext("2d");

        const fondo = c.createLinearGradient(0, 0, ANCHO, 620);
        fondo.addColorStop(0, "#0f2a4a");
        fondo.addColorStop(1, "#1f62c4");
        c.fillStyle = "#eef1f6";
        c.fillRect(0, 0, ANCHO, alto);
        c.fillStyle = fondo;
        c.fillRect(0, 0, ANCHO, 430);

        // Encabezado: Nexo y el negocio.
        if (nexo) { c.save(); caja(c, 60, 56, 104, 104, 26); c.clip(); c.drawImage(nexo, 60, 56, 104, 104); c.restore(); }
        texto(c, "Nexo POS", 190, 106, { tam: 44, peso: 800, color: "#fff", alinear: "left" });
        texto(c, "Comprobante digital", 190, 148, { tam: 30, color: "#c9d8f0", alinear: "left" });

        // Tarjeta blanca.
        c.save();
        c.shadowColor = "rgba(15,30,60,.18)";
        c.shadowBlur = 40;
        c.shadowOffsetY = 16;
        caja(c, 50, 240, ANCHO - 100, alto - 390, 44, "#fff");
        c.restore();

        // Logo de la empresa, montado en el borde de arriba.
        c.save();
        c.shadowColor = "rgba(15,30,60,.2)";
        c.shadowBlur = 24;
        caja(c, ANCHO / 2 - 150, 188, 300, 170, 32, "#fff");
        c.restore();
        if (marca) ajustada(c, marca, ANCHO / 2 - 124, 206, 248, 134);
        else texto(c, d.compania || "", ANCHO / 2, 290, { tam: 52, peso: 800, max: 250 });

        texto(c, d.compania || "", ANCHO / 2, 428, { tam: 40, peso: 700, color: "#5a6577" });

        // Palomita y resultado.
        c.beginPath();
        c.arc(ANCHO / 2, 508, 44, 0, Math.PI * 2);
        c.fillStyle = "#13a06f";
        c.fill();
        c.strokeStyle = "#fff";
        c.lineWidth = 10;
        c.lineCap = "round";
        c.lineJoin = "round";
        c.beginPath();
        c.moveTo(ANCHO / 2 - 20, 509);
        c.lineTo(ANCHO / 2 - 5, 524);
        c.lineTo(ANCHO / 2 + 22, 494);
        c.stroke();
        texto(c, TITULOS[d.tipo] || TITULOS.pago, ANCHO / 2, 610, { tam: 46, peso: 800, color: "#0d7a55" });
        texto(c, dinero(total), ANCHO / 2, 722, { tam: 104, peso: 800 });

        let y = 770;
        if (d.pin) {
            c.setLineDash([16, 12]);
            c.strokeStyle = "#7c3aed";
            c.lineWidth = 4;
            caja(c, 110, y, ANCHO - 220, 160, 26);
            c.stroke();
            c.setLineDash([]);
            texto(c, "Tu código", ANCHO / 2, y + 52, { tam: 30, color: "#5a6577" });
            texto(c, d.pin, ANCHO / 2, y + 122, { tam: 56, peso: 800, color: "#7c3aed", max: ANCHO - 280 });
            y += altoPin;
        }

        filas.forEach(([titulo, valor]) => {
            c.fillStyle = "#e6eaf1";
            c.fillRect(110, y, ANCHO - 220, 3);
            texto(c, titulo, 110, y + 62, { tam: 34, color: "#5a6577", alinear: "left", max: 340 });
            const lineas = Array.isArray(valor) ? valor : [String(valor)];
            lineas.forEach((linea, i) => texto(c, linea, ANCHO - 110, y + 62 + i * 42, { tam: Array.isArray(valor) ? 32 : 36, peso: 700, alinear: "right", max: 580 }));
            y += 96 + (lineas.length - 1) * 42;
        });

        texto(c, "Gracias por tu preferencia", ANCHO / 2, alto - 92, { tam: 34, peso: 700 });
        texto(c, "Hecho con Nexo POS · nexoposoficial.com", ANCHO / 2, alto - 46, { tam: 28, color: "#5a6577" });

        if (d.prueba) {
            c.save();
            c.translate(ANCHO / 2, alto / 2);
            c.rotate(-Math.PI / 6);
            texto(c, "DEMOSTRACIÓN", 0, 0, { tam: 130, peso: 800, color: "rgba(220,38,38,.22)", max: 1100 });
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
        e.textContent = `.nxcp{position:fixed;inset:0;z-index:2147482500;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;padding:16px 16px calc(16px + env(safe-area-inset-bottom));box-sizing:border-box;background:rgba(8,12,20,.82);font-family:inherit}
.nxcp img{min-height:0;flex:0 1 auto;max-width:min(380px,100%);object-fit:contain;border-radius:16px;box-shadow:0 20px 50px rgba(0,0,0,.4)}
.nxcp-botones{flex:none;max-height:70vh;overflow:auto;display:grid;gap:8px;width:min(380px,100%)}
.nxcp .nxcp-botones button{width:100%;min-height:50px;margin:0;border:0;border-radius:14px;background:#fff;color:#16202c;font:inherit;font-weight:800;font-size:16px;cursor:pointer;box-shadow:none}
.nxcp .nxcp-botones button.nxcp-principal{background:#16a34a;color:#fff}
.nxcp .nxcp-botones button.nxcp-cerrar{background:transparent;color:#fff;min-height:42px}
.nxcp-titular{display:grid;grid-template-columns:1fr 1fr;gap:8px}
.nxcp .nxcp-botones .nxcp-titular button{background:#1f62c4;color:#fff;font-size:14px;min-height:46px;padding:4px 8px}
.nxcp-titular .nxcp-aviso,.nxcp-titular .nxcp-forma{grid-column:1/-1}
.nxcp-aviso{margin:0;color:#fff;font-size:14px;font-weight:700;text-align:center}
.nxcp-aviso:empty,.nxcp [hidden]{display:none!important}
.nxcp-forma{display:grid;gap:8px}
.nxcp .nxcp-forma input{width:100%;box-sizing:border-box;min-height:46px;margin:0;padding:0 12px;border:0;border-radius:12px;background:#fff;color:#16202c;font:inherit;font-size:16px}`;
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
        capa.innerHTML = `<img src="${url}" alt="Comprobante"><div class="nxcp-botones">
            ${puedeCompartir ? `<button type="button" class="nxcp-principal" data-nxcp="compartir">Mandar comprobante</button>` : ""}
            ${puedeCopiar ? `<button type="button" class="nxcp-principal" data-nxcp="copiar">Copiar imagen para pegarla en WhatsApp</button>` : ""}
            ${conTitular ? `<div class="nxcp-titular">
                <p class="nxcp-aviso" role="status"></p>
                <button type="button" data-nxcp="foto">📷 Foto del recibo</button>
                <button type="button" data-nxcp="escribir">✏️ Escribir nombre</button>
                <input type="file" accept="image/*" capture="environment" hidden>
                <div class="nxcp-forma" hidden><input name="nombre" maxlength="80" placeholder="Nombre del titular" aria-label="Nombre del titular"><input name="domicilio" maxlength="160" placeholder="Domicilio" aria-label="Domicilio"><button type="button" data-nxcp="guardar-titular">Poner en el comprobante</button></div>
            </div>` : ""}
            <button type="button" data-nxcp="guardar">Guardar imagen</button>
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
            if (evento.target === capa || accion === "cerrar") return cerrar();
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
                try { await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]); boton.textContent = "¡Copiada! Pégala en el chat"; }
                catch (error) { boton.textContent = "No se pudo copiar: usa Guardar imagen"; }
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
})();
