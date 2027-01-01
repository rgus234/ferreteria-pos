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
        const filas = [
            ["Negocio", d.negocio || "—"],
            [d.tipo === "pago" ? "Referencia" : d.tipo === "tarjeta" ? "Celular" : "Número", d.referencia || "—"],
            ["Fecha", fecha],
            ["Folio", d.folio || "—"]
        ];
        if (Number(d.cargo) > 0) filas.push([d.tipo === "pago" ? "Importe del recibo" : "Importe", dinero(d.monto)], ["Comisión por servicio", dinero(d.cargo)]);

        const altoPin = d.pin ? 190 : 0;
        const alto = 960 + filas.length * 96 + altoPin;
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
            texto(c, String(valor), ANCHO - 110, y + 62, { tam: 36, peso: 700, alinear: "right", max: 500 });
            y += 96;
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

    function estilos() {
        if (document.getElementById("nxcpCss")) return;
        const e = document.createElement("style");
        e.id = "nxcpCss";
        e.textContent = `.nxcp{position:fixed;inset:0;z-index:2147482500;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;padding:16px 16px calc(16px + env(safe-area-inset-bottom));box-sizing:border-box;background:rgba(8,12,20,.82);font-family:inherit}
.nxcp img{min-height:0;flex:0 1 auto;max-width:min(380px,100%);border-radius:16px;box-shadow:0 20px 50px rgba(0,0,0,.4)}
.nxcp-botones{flex:none;display:grid;gap:8px;width:min(380px,100%)}
.nxcp .nxcp-botones button{width:100%;min-height:50px;margin:0;border:0;border-radius:14px;background:#fff;color:#16202c;font:inherit;font-weight:800;font-size:16px;cursor:pointer;box-shadow:none}
.nxcp .nxcp-botones button.nxcp-principal{background:#16a34a;color:#fff}
.nxcp .nxcp-botones button.nxcp-cerrar{background:transparent;color:#fff;min-height:42px}`;
        document.head.appendChild(e);
    }

    async function abrir(d) {
        estilos();
        const blob = await aImagen(await dibujar(d));
        const nombre = `comprobante-${String(d.folio || Date.now()).replace(/[^A-Za-z0-9-]/g, "")}.png`;
        const archivo = typeof File === "function" ? new File([blob], nombre, { type: "image/png" }) : null;
        const puedeCompartir = Boolean(archivo && navigator.canShare && navigator.canShare({ files: [archivo] }));
        const puedeCopiar = Boolean(!puedeCompartir && navigator.clipboard?.write && window.ClipboardItem);
        const url = URL.createObjectURL(blob);

        document.querySelector(".nxcp")?.remove();
        const capa = document.createElement("div");
        capa.className = "nxcp";
        capa.innerHTML = `<img src="${url}" alt="Comprobante"><div class="nxcp-botones">
            ${puedeCompartir ? `<button type="button" class="nxcp-principal" data-nxcp="compartir">Mandar comprobante</button>` : ""}
            ${puedeCopiar ? `<button type="button" class="nxcp-principal" data-nxcp="copiar">Copiar imagen para pegarla en WhatsApp</button>` : ""}
            <button type="button" data-nxcp="guardar">Guardar imagen</button>
            <button type="button" class="nxcp-cerrar" data-nxcp="cerrar">Cerrar</button></div>`;

        const cerrar = () => { capa.remove(); URL.revokeObjectURL(url); };
        capa.addEventListener("click", async evento => {
            evento.stopPropagation();
            const boton = evento.target.closest("button");
            const accion = boton?.dataset.nxcp;
            if (evento.target === capa || accion === "cerrar") return cerrar();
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
