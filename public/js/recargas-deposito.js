/* "Agregar saldo" igual en el celular, la computadora y el admin: eliges la bolsa (tiempo aire o servicios), que es lo que cambia la referencia,
   y copias los datos a tu banco. window.nexoDeposito(info, bolsaInicial) con info = { referenciaPagos, referenciaServicios, deposito: { banco, clabe, beneficiario } }. */
(function () {
    const esc = v => String(v == null ? "" : v).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
    const BOLSAS = {
        aire: { nombre: "Universal", ayuda: "Recargas y servicios", color: "#1f62c4", campo: "referenciaPagos", minimo: "$50" },
        servicios: { nombre: "Servicios", ayuda: "Luz, agua, tarjetas", color: "#7c3aed", campo: "referenciaServicios", minimo: "$1,000" }
    };

    function estilos() {
        if (document.getElementById("nxdpCss")) return;
        const e = document.createElement("style");
        e.id = "nxdpCss";
        e.textContent = `.nxdp{position:fixed;inset:0;z-index:2147482000;display:flex;align-items:flex-end;justify-content:center;background:rgba(10,14,22,.6)}
.nxdp-hoja{width:min(440px,100%);max-height:94vh;overflow:auto;box-sizing:border-box;background:#fff;color:#16202c;border-radius:22px 22px 0 0;padding:18px 16px calc(16px + env(safe-area-inset-bottom));font-family:inherit;text-align:left}
@media(min-width:700px){.nxdp{align-items:center}.nxdp-hoja{border-radius:22px}}
.nxdp h3{margin:0 0 4px;font-size:20px;color:#16202c}.nxdp p{margin:0 0 12px;font-size:14px;line-height:1.4;color:#5a6577}
.nxdp-bolsas{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:12px}
.nxdp .nxdp-bolsas button{display:grid;gap:2px;margin:0;padding:12px 8px;border:2px solid #d8dee8;border-radius:14px;background:#fff;color:#16202c;font:inherit;font-weight:800;font-size:16px;cursor:pointer}
.nxdp .nxdp-bolsas small{font-weight:500;font-size:12px;color:#5a6577}
.nxdp .nxdp-bolsas button.on{border-color:var(--c);background:var(--c);color:#fff}.nxdp .nxdp-bolsas button.on small{color:#e8eefc}
.nxdp-ref{border:2px solid var(--c);border-radius:16px;padding:12px;text-align:center;margin-bottom:10px}
.nxdp-ref span{display:block;font-size:13px;color:#5a6577}.nxdp-ref strong{display:block;font-size:34px;letter-spacing:2px;color:var(--c);margin:2px 0 8px}
.nxdp .nxdp-ref button{width:100%;min-height:48px;margin:0;border:0;border-radius:12px;background:var(--c);color:#fff;font:inherit;font-weight:800;font-size:16px;cursor:pointer}
.nxdp-aviso{background:#fff6e0;border:1px solid #f0cf7a;border-radius:12px;padding:10px 12px;margin-bottom:10px;font-size:13px;line-height:1.45;color:#5c4300}.nxdp-aviso strong{font-size:15px}
.nxdp-fila{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px 0;border-top:1px solid #eef1f6}
.nxdp-fila span{display:block;font-size:12px;color:#5a6577}.nxdp-fila b{font-size:15px;overflow-wrap:anywhere}
.nxdp .nxdp-fila button{flex:none;margin:0;min-height:40px;padding:0 14px;border:1.5px solid #cdd5e0;border-radius:10px;background:#fff;color:#1f62c4;font:inherit;font-weight:700;cursor:pointer}
.nxdp .nxdp-cerrar{width:100%;min-height:46px;margin:10px 0 0;border:0;border-radius:12px;background:#eef1f6;color:#16202c;font:inherit;font-weight:700;cursor:pointer}`;
        document.head.appendChild(e);
    }

    // "Mis bolsas": con cuenta propia de Taecel el saldo de tiempo aire es el universal (sirve tambien para servicios).
    window.nexoBolsas = function ({ universal, servicios }) {
        estilos();
        const dinero = v => "$" + Number(v || 0).toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        const capa = document.createElement("div");
        capa.className = "nxdp";
        const bolsa = (color, nombre, monto, para) => `<div class="nxdp-ref" style="--c:${color}"><span><b>${nombre}</b></span><strong>${dinero(monto)}</strong><span>${para}</span></div>`;
        capa.innerHTML = `<div class="nxdp-hoja" role="dialog" aria-modal="true">
            <h3>Mis bolsas</h3><p>Así está repartido tu saldo en Taecel.</p>
            ${bolsa("#1f62c4", "Bolsa universal", universal, "Sirve para todo: recargas de celular y pago de servicios.")}
            ${bolsa("#7c3aed", "Bolsa de servicios", servicios, "Solo para pagar servicios y tarjetas.")}
            <button type="button" class="nxdp-cerrar" data-cerrar>Cerrar</button></div>`;
        capa.addEventListener("click", evento => {
            evento.stopPropagation();
            if (evento.target === capa || evento.target.closest("[data-cerrar]")) capa.remove();
        });
        document.body.appendChild(capa);
    };

    window.nexoDeposito = function (info, bolsaInicial) {
        estilos();
        const dep = info?.deposito || {};
        let bolsa = bolsaInicial === "servicios" && info?.referenciaServicios ? "servicios" : "aire";
        const capa = document.createElement("div");
        capa.className = "nxdp";

        const fila = (titulo, valor, copiable) => `<div class="nxdp-fila"><div><span>${titulo}</span><b>${esc(valor)}</b></div>${copiable ? `<button type="button" data-copiar="${esc(valor)}">Copiar</button>` : ""}</div>`;
        const pintar = () => {
            const b = BOLSAS[bolsa];
            const referencia = info?.[b.campo] || "";
            const opciones = Object.entries(BOLSAS).filter(([, x]) => info?.[x.campo]);
            capa.innerHTML = `<div class="nxdp-hoja" role="dialog" aria-modal="true" style="--c:${b.color}">
                <h3>Agregar saldo</h3><p>Haz una transferencia desde tu banco. Con la referencia no tienes que avisar a Taecel.</p>
                ${opciones.length > 1 ? `<div class="nxdp-bolsas">${opciones.map(([id, x]) => `<button type="button" data-bolsa="${id}" class="${id === bolsa ? "on" : ""}" style="--c:${x.color}">${x.nombre}<small>${x.ayuda}</small></button>`).join("")}</div>` : ""}
                <div class="nxdp-ref"><span>En <b>concepto</b> o <b>mensaje</b> escribe (${b.nombre.toLowerCase()}):</span><strong>${esc(referencia)}</strong><button type="button" data-copiar="${esc(referencia)}">Copiar referencia</button></div>
                <div class="nxdp-aviso"><strong>Mínimo ${b.minimo}</strong> en ${b.nombre.toLowerCase()}. Se refleja en máximo 30 minutos, de lunes a viernes de 8 am a 9 pm y sábado o domingo de 9 am a 3 pm; fuera de ese horario puede tardar hasta el siguiente. No hay devoluciones ni cambio de bolsa.</div>
                ${fila("CLABE", dep.clabe, true)}${fila("Banco", dep.banco)}${fila("Beneficiario", dep.beneficiario, true)}
                <button type="button" class="nxdp-cerrar" data-cerrar>Cerrar</button></div>`;
        };

        return new Promise(resolver => {
            capa.addEventListener("click", evento => {
                evento.stopPropagation();
                const boton = evento.target.closest("button");
                if (evento.target === capa || boton?.hasAttribute("data-cerrar")) { capa.remove(); resolver(); return; }
                if (boton?.dataset.bolsa) { bolsa = boton.dataset.bolsa; pintar(); return; }
                if (boton?.dataset.copiar) {
                    try { navigator.clipboard?.writeText(boton.dataset.copiar); } catch (error) { /* sin permiso: se copia a mano */ }
                    boton.textContent = "¡Copiado!";
                }
            });
            pintar();
            document.body.appendChild(capa);
        });
    };
})();
