// "Proveedor" al agregar o editar un producto: se elige de los que ya tienes registrados, no se escribe.
(function () {
    const NUEVO = "__nuevo__";
    const campo = document.getElementById("nuevoProveedor");
    if (!campo || campo.tagName !== "SELECT") return;

    const nativo = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value");
    const buscar = texto => [...campo.options].find(o => o.value !== NUEVO && o.value.toLowerCase() === texto.toLowerCase());
    const opcionNueva = () => [...campo.options].find(o => o.value === NUEVO);

    function poner(valor) {
        const texto = String(valor ?? "").trim();
        if (!texto) { nativo.set.call(campo, ""); return; }
        let opcion = buscar(texto);
        // Un nombre que todavia no esta registrado (sugerido o de un catalogo) no se pierde: se agrega a la lista.
        if (!opcion) { opcion = new Option(texto, texto); campo.add(opcion, opcionNueva() || null); }
        nativo.set.call(campo, opcion.value);
    }

    // El resto de Nexo sigue usando campo.value como antes.
    Object.defineProperty(campo, "value", {
        get() { const v = nativo.get.call(campo); return v === NUEVO ? "" : v; },
        set: poner
    });

    let anterior = "";

    function llenar(nombres) {
        const elegido = campo.value;
        campo.innerHTML = "";
        campo.add(new Option("Sin proveedor", ""));
        nombres.forEach(n => campo.add(new Option(n, n)));
        campo.add(new Option("+ Agregar proveedor nuevo…", NUEVO));
        poner(elegido);
    }

    let cargando = false;
    async function cargar() {
        if (cargando) return;
        cargando = true;
        try {
            const respuesta = await fetch("/proveedores");
            const datos = await respuesta.json();
            if (!respuesta.ok) return;
            const vistos = new Set();
            const nombres = (datos.proveedores || []).filter(p => p.activo !== false).map(p => String(p.nombre || "").trim())
                .filter(n => n && !vistos.has(n.toLowerCase()) && vistos.add(n.toLowerCase()))
                .sort((a, b) => a.localeCompare(b, "es"));
            const actuales = [...campo.options].slice(1, -1).map(o => o.value);
            // Solo se vuelve a pintar si cambio la lista (para no cerrarla mientras la ves).
            if (nombres.some(n => !actuales.some(a => a.toLowerCase() === n.toLowerCase())) || !opcionNueva()) llenar(nombres);
        } catch (error) {
            /* sin conexion: queda la lista que ya habia */
        } finally {
            cargando = false;
        }
    }

    llenar([]);

    campo.addEventListener("focus", () => { anterior = campo.value; cargar(); });
    campo.addEventListener("change", async () => {
        if (nativo.get.call(campo) !== NUEVO) { anterior = campo.value; return; }
        const nombre = typeof pedirTextoPOS === "function" ? await pedirTextoPOS("Nombre del proveedor", "", "Proveedor nuevo") : "";
        poner(String(nombre || "").trim() || anterior);
    });

    document.addEventListener("nexo-funciones-beta", cargar); // ya hay sesion
    const pantalla = campo.closest("section")?.parentElement;
    pantalla?.addEventListener("pointerenter", cargar);
})();
