/* Pantallas de equipo que comparten la computadora y el celular: el horario por dia y la lista "Mi equipo" (aprobar, corregir, quitar). */
(function () {
    const DIAS = [[1, "Lunes"], [2, "Martes"], [3, "Miércoles"], [4, "Jueves"], [5, "Viernes"], [6, "Sábado"], [0, "Domingo"]];
    const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

    const estilo = document.createElement("style");
    estilo.textContent = `.equ-capa{position:fixed;inset:0;z-index:2147482500;display:flex;align-items:center;justify-content:center;padding:calc(14px + env(safe-area-inset-top)) 14px 14px;background:rgba(3,10,26,.72)}
.equ-hoja{box-sizing:border-box;width:min(520px,100%);max-height:100%;overflow-y:auto;padding:20px;border-radius:26px;background:#fff;color:#0f172a;text-align:left;box-shadow:0 30px 70px -20px rgba(0,0,0,.6)}
.equ-hoja h2{margin:0 0 12px;font-size:23px;color:#0f172a}
.equ-hoja h3{margin:16px 0 8px;font-size:13px;letter-spacing:.04em;text-transform:uppercase;color:#64748b}
.equ-persona{margin-bottom:10px;overflow:hidden;border:1px solid #e2e8f0;border-radius:18px}
.equ-persona summary{display:flex;align-items:center;gap:12px;padding:12px;list-style:none;cursor:pointer}
.equ-persona summary::-webkit-details-marker{display:none}
.equ-foto{display:grid;place-items:center;flex:none;width:46px;height:46px;overflow:hidden;border-radius:50%;background:linear-gradient(145deg,#2563ff,#14b8a6);color:#fff;font-weight:800}
.equ-foto img{width:100%;height:100%;object-fit:cover}
.equ-persona b{display:block;font-size:16px;color:#0f172a}
.equ-persona small{display:block;color:#64748b;font-size:12.5px}
.equ-detalle{padding:0 12px 14px}
.equ-dia{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);align-items:center;gap:6px;padding:5px 0;color:#0f172a}
.equ-dia label{grid-column:1/-1;display:flex;align-items:center;gap:9px;margin:0;font-size:14.5px;font-weight:600;color:#0f172a}
.equ-dia input[type=checkbox]{flex:none;width:20px;height:20px;margin:0}
.equ-dia input[type=time]{box-sizing:border-box;width:100%;min-width:0;margin:0;padding:9px 8px;border:1px solid #cbd5e1;border-radius:10px;background:#fff;color:#0f172a;font-size:14px}
.equ-dia input[type=time]:disabled{display:none}
.equ-hoja select{width:100%;margin:10px 0 0;padding:11px;border:1px solid #cbd5e1;border-radius:12px;background:#fff;color:#0f172a;font-size:15px}
.equ-botones{display:flex;gap:8px;margin-top:12px}
.equ-hoja button{flex:1;margin:0;padding:12px;border:0;border-radius:13px;background:#eef2f7;color:#0f172a;font-size:15px;font-weight:800;cursor:pointer}
.equ-hoja button.equ-si{background:#2563ff;color:#fff}
.equ-hoja button.equ-no{color:#b91c1c}
.equ-hoja button.equ-cerrar{width:100%;margin-top:14px}
.equ-aviso{color:#64748b;font-size:14px;line-height:1.5}
.equ-hoja input.equ-campo{box-sizing:border-box;width:100%;margin:0 0 8px;padding:11px;border:1px solid #cbd5e1;border-radius:12px;background:#fff;color:#0f172a;font-size:15px}
.equ-llamar{display:grid;place-items:center;flex:1;border-radius:13px;background:#eef2f7;color:#0f172a;font-size:15px;font-weight:800;text-decoration:none}
:is(html,body).oscuro .equ-hoja input.equ-campo{border-color:#33415c;background:#0f172a;color:#f1f5f9}
:is(html,body).oscuro .equ-llamar{background:#243049;color:#f1f5f9}
.equ-capa{animation:equ-fondo .25s ease-out both}
.equ-hoja{animation:equ-sube .32s cubic-bezier(.2,.9,.3,1) both}
.equ-capa.equ-saliendo{animation:equ-fondo .22s ease-in reverse both;pointer-events:none}
.equ-saliendo .equ-hoja{animation:equ-baja .22s ease-in both}
@keyframes equ-fondo{from{opacity:0}to{opacity:1}}
@keyframes equ-sube{from{opacity:0;transform:translateY(60px)}to{opacity:1;transform:none}}
@keyframes equ-baja{to{opacity:0;transform:translateY(60px)}}
@media (max-width:600px){.equ-capa{align-items:flex-end;padding-left:0;padding-right:0;padding-bottom:0}
.equ-hoja{border-radius:26px 26px 0 0;padding-bottom:calc(20px + env(safe-area-inset-bottom))}
@keyframes equ-sube{from{transform:translateY(100%)}to{transform:none}}
@keyframes equ-baja{to{transform:translateY(100%)}}}
@media (prefers-reduced-motion:reduce){.equ-capa,.equ-hoja{animation-duration:.01s!important}}
:is(html,body).oscuro .equ-hoja{background:#111a2c;color:#f1f5f9;color-scheme:dark}
:is(html,body).oscuro .equ-hoja :is(h2,b,label,.equ-dia){color:#f1f5f9}
:is(html,body).oscuro .equ-hoja :is(h3,small,.equ-aviso){color:#94a3b8}
:is(html,body).oscuro .equ-persona{border-color:#2a3852;background:#17223a}
:is(html,body).oscuro .equ-hoja :is(select,input[type=time]){border-color:#33415c;background:#0f172a;color:#f1f5f9}
:is(html,body).oscuro .equ-hoja button{background:#243049;color:#f1f5f9}
:is(html,body).oscuro .equ-hoja button.equ-si{background:#2563ff;color:#fff}
:is(html,body).oscuro .equ-hoja button.equ-no{color:#fca5a5}`;
    document.head.appendChild(estilo);

    const horarioHtml = horario => `<div>${DIAS.map(([n, nombre]) => {
        const d = horario?.[n];
        return `<div class="equ-dia" data-dia="${n}"><label><input type="checkbox" ${d ? "checked" : ""}>${nombre}</label>
            <input type="time" data-de value="${esc(d?.de || "09:00")}" ${d ? "" : "disabled"} aria-label="Entrada ${nombre}">
            <input type="time" data-a value="${esc(d?.a || "18:00")}" ${d ? "" : "disabled"} aria-label="Salida ${nombre}"></div>`;
    }).join("")}</div>`;

    const enlazarHorario = zona => zona.querySelectorAll(".equ-dia input[type=checkbox]").forEach(c => c.addEventListener("change", () => {
        c.closest(".equ-dia").querySelectorAll("input[type=time]").forEach(t => { t.disabled = !c.checked; });
    }));

    const leerHorario = zona => {
        const horario = {};
        zona.querySelectorAll(".equ-dia").forEach(d => {
            if (d.querySelector("input[type=checkbox]").checked) horario[d.dataset.dia] = { de: d.querySelector("[data-de]").value, a: d.querySelector("[data-a]").value };
        });
        return horario;
    };

    const resumen = horario => DIAS.filter(([n]) => horario?.[n]).map(([, nombre]) => nombre.slice(0, 3)).join(", ") || "Sin horario";

    // pedir(ruta, opciones) devuelve el JSON o lanza un Error con el mensaje del servidor.
    async function abrirLista(pedir) {
        const capa = document.createElement("div");
        capa.className = "equ-capa";
        capa.innerHTML = `<div class="equ-hoja" role="dialog" aria-modal="true" aria-label="Mi equipo"><h2>Mi equipo</h2><div data-lista class="equ-aviso">Cargando…</div><button type="button" class="equ-cerrar">Cerrar</button></div>`;
        document.body.appendChild(capa);
        // Se quita al terminar la animacion de salida (con respaldo por si el telefono no la avisa).
        capa.querySelector(".equ-cerrar").addEventListener("click", () => {
            capa.classList.add("equ-saliendo");
            capa.querySelector(".equ-hoja").addEventListener("animationend", () => capa.remove(), { once: true });
            setTimeout(() => capa.remove(), 400);
        });
        const zona = capa.querySelector("[data-lista]");

        const cargar = async () => {
            let d;
            try { d = await pedir("/equipo-miembros"); } catch (error) { zona.textContent = error.message || "No se pudo cargar. Revisa tu internet."; return; }

            const tarjeta = m => {
                const soyYo = d.yo === m.id;
                const puede = d.quien === "dueno" || (!soyYo && m.rol !== "encargado");
                const nueva = m.estado === "pendiente";
                return `<details class="equ-persona" data-id="${m.id}"><summary><span class="equ-foto">${m.foto ? `<img src="${esc(m.foto)}" alt="">` : esc(String(m.nombre).slice(0, 1).toUpperCase())}</span>
                    <span><b>${esc(m.nombre)}${soyYo ? " (tú)" : ""}</b><small>${m.rol === "encargado" ? "Encargado · " : ""}${esc([m.area, resumen(m.horario)].filter(Boolean).join(" · "))}</small></span></summary>
                    <div class="equ-detalle">${d.quien === "dueno" ? `<h3>Celular · ${m.verificado ? "✓ verificado" : "sin verificar"}</h3>
                        <p class="equ-aviso">Llámale y, si suena el celular que trae, verifícalo. Ese número queda restringido para recargas.</p>
                        <input class="equ-campo" data-telefono inputmode="tel" maxlength="10" value="${esc(m.telefono)}" placeholder="10 dígitos" aria-label="Celular">
                        <input class="equ-campo" data-nip type="password" inputmode="numeric" placeholder="NIP del dueño" aria-label="NIP del dueño" autocomplete="off">
                        <div class="equ-botones"><a class="equ-llamar" href="tel:${esc(m.telefono)}">Llamar</a><button type="button" class="equ-si" data-accion="verificar-telefono">Verificar</button></div>`
                        : m.telefono ? `<small class="equ-aviso">Teléfono: ${esc(m.telefono)}</small>` : ""}
                    ${puede && !nueva && m.rol !== "encargado" ? `<h3>Tiempo extra${m.extra_hasta ? ` · hasta las ${new Date(m.extra_hasta).toLocaleTimeString("es-MX", { hour: "numeric", minute: "2-digit" })}` : ""}</h3>
                        <div class="equ-botones">${[[30, "30 min"], [60, "1 hora"], [120, "2 horas"]].map(([min, t]) => `<button type="button" data-accion="extra" data-minutos="${min}">${t}</button>`).join("")}</div><h3>Horario</h3>` : ""}
                    ${puede ? `${horarioHtml(m.horario)}
                        ${d.quien === "dueno" ? `<select aria-label="Puesto"><option value="empleado">Empleado</option><option value="encargado" ${m.rol === "encargado" ? "selected" : ""}>Encargado (puede aprobar)</option></select>` : ""}
                        <div class="equ-botones"><button type="button" class="equ-no" data-accion="${nueva ? "rechazar" : "baja"}">${nueva ? "Rechazar" : "Quitar"}</button>
                        <button type="button" class="equ-si" data-accion="${nueva ? "aprobar" : "guardar"}">${nueva ? "Aprobar" : "Guardar"}</button></div>`
                        : `<p class="equ-aviso">Solo el dueño puede cambiar a ${soyYo ? "ti" : "un encargado"}.</p>`}</div></details>`;
            };

            const nuevas = d.miembros.filter(m => m.estado === "pendiente");
            const activos = d.miembros.filter(m => m.estado === "activo");
            zona.className = "";
            zona.innerHTML = d.miembros.length
                ? `${nuevas.length ? `<h3>Esperan que los apruebes (${nuevas.length})</h3>${nuevas.map(tarjeta).join("")}` : ""}${activos.length ? `<h3>En el equipo (${activos.length})</h3>${activos.map(tarjeta).join("")}` : ""}`
                : `<p class="equ-aviso">Todavía no hay nadie. Cuando alguien escanee el código y llene su perfil, aparecerá aquí.</p>`;
            enlazarHorario(zona);

            zona.querySelectorAll("[data-accion]").forEach(b => b.addEventListener("click", async () => {
                const persona = b.closest(".equ-persona");
                const accion = b.dataset.accion;
                if (accion === "baja" && b.dataset.seguro !== "si") { b.dataset.seguro = "si"; b.textContent = "¿Seguro? Toca otra vez"; return; }
                b.disabled = true;
                try {
                    await pedir(`/equipo-miembros/${persona.dataset.id}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ accion, rol: persona.querySelector("select")?.value, horario: leerHorario(persona), minutos: Number(b.dataset.minutos) || undefined, telefono: persona.querySelector("[data-telefono]")?.value, nip: persona.querySelector("[data-nip]")?.value }) });
                    await cargar();
                } catch (error) { b.disabled = false; b.textContent = error.message || "No se pudo"; }
            }));
        };
        await cargar();
    }

    window.nexoEquipoUi = { horarioHtml, enlazarHorario, leerHorario, abrirLista };
})();
