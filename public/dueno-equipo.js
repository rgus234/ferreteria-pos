/* Celular de un empleado que llego por la invitacion de la tienda (QR de "Invitar a mi equipo"). La invitacion no da acceso:
   solo identifica a la tienda. Aqui se le da la bienvenida; el perfil "Soy nuevo" es el siguiente paso. */
(function () {
    const LLAVE = "nexoEquipoInvitacion";
    const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
    const guardar = c => { try { c ? localStorage.setItem(LLAVE, c) : localStorage.removeItem(LLAVE); } catch (error) { /* sin almacenamiento */ } };
    const guardada = () => { try { return localStorage.getItem(LLAVE) || ""; } catch (error) { return ""; } };

    async function revisar() {
        const deLaUrl = new URLSearchParams(location.search).get("equipo") || "";
        const codigo = deLaUrl || guardada();
        if (!codigo) return;

        // El celular que ya tiene sesion (el del dueño) no cambia en nada.
        if (typeof window.haySesionActivaDueno === "function" && window.haySesionActivaDueno()) { guardar(""); return; }

        let datos = null;
        try {
            const r = await fetch(`/unirse/info?i=${encodeURIComponent(codigo)}`);
            if (r.status === 404) { guardar(""); return; }
            if (r.ok) datos = await r.json();
        } catch (error) { /* sin internet: se intenta la siguiente vez */ }
        if (!datos) return;

        guardar(codigo);
        const capa = document.createElement("div");
        capa.className = "deq-capa";
        capa.innerHTML = `<img src="/icons/nexo-pos-icon-192.png" alt="">
            <i aria-hidden="true">✓</i>
            <h1>Ya estás en ${esc(datos.negocio)}</h1>
            <p>Tu celular quedó unido a la tienda.</p>
            <p class="deq-sig"><b>Falta tu perfil.</b> Muy pronto podrás llenar aquí tu nombre, tus días y tu horario para que te aprueben.</p>
            <button type="button">Soy el dueño: entrar con mi cuenta</button>`;
        document.body.appendChild(capa);
        capa.querySelector("button").addEventListener("click", () => { guardar(""); history.replaceState(null, "", "/dueno"); capa.remove(); });
    }

    const estilo = document.createElement("style");
    estilo.textContent = `.deq-capa{position:fixed;inset:0;z-index:2147482000;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;overflow-y:auto;padding:32px 24px;background:#071530 radial-gradient(ellipse 100% 45% at 50% 20%,#14387f,rgba(7,21,48,0));color:#fff;text-align:center}
.deq-capa img{width:92px;height:92px;border-radius:26px;box-shadow:0 22px 44px -16px rgba(0,120,255,.85)}
.deq-capa i{display:grid;place-items:center;width:46px;height:46px;margin-top:-30px;border-radius:50%;background:linear-gradient(145deg,#16a34a,#14b8a6);font-size:24px;font-style:normal;font-weight:900}
.deq-capa h1{margin:8px 0 0;font-size:26px;line-height:1.2}
.deq-capa p{margin:0;color:rgba(255,255,255,.75);font-size:15px;line-height:1.5}
.deq-capa .deq-sig{max-width:330px;margin-top:10px;padding:16px;border-radius:20px;background:rgba(255,255,255,.08)}
.deq-capa button{margin-top:18px;border:0;background:transparent;color:#8fc2ff;font:700 14px/1 inherit;padding:12px}`;
    document.head.appendChild(estilo);

    window.addEventListener("load", revisar);
})();
