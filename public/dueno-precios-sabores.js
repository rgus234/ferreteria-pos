/* Celular: las dos ayudas de precio de abarrotes (js/alta-en-caja.js y js/precio-sabores.js) con la venta y el catalogo del celular. */
(function () {
    const soloAbarrotes = () => Boolean(window.duenoGiro && window.duenoGiro.abarrotesSolo);
    const productos = () => fetchAutenticado("/productos");
    // Los codigos que el cajero cancelo: la camara los sigue viendo y no debe volver a abrir la ventana.
    const cancelados = new Set();

    async function pedir(url, opciones = {}) {
        try {
            const datos = await fetchAutenticado(url, { ...opciones, headers: opciones.body ? { "Content-Type": "application/json" } : {} });
            return { status: 200, datos: datos || {} };
        } catch (error) {
            return { status: error.status || 0, datos: error.datos || { error: error.message } };
        }
    }

    function cobrar(producto) {
        duenoVentaUltimosResultados = [{ id: producto.id, nombre: producto.nombre, codigo: producto.codigo, precio: producto.precio, stock: 1, unidadVenta: "pieza" }];
        agregarAlCarritoVenderDueno(producto.id);
        refrescarCatalogoLocalDueno();
    }

    function rapido(nombre, precio) {
        cobrar({ id: -Date.now(), nombre, codigo: "", precio });
    }

    // true = se guardo y se cobro; false = que siga el aviso de siempre.
    window.altaDesdeEscaneoDueno = async function (codigo, estado) {
        if (document.getElementById("altaEnCaja")) return true;
        if (!soloAbarrotes() || !navigator.onLine || !/^\d{6,}$/.test(codigo) || cancelados.has(codigo)) return false;

        const catalogo = (await pedir(`/catalogo-proveedor/buscar-codigo?codigo=${encodeURIComponent(codigo)}`)).datos.producto || null;
        if (document.getElementById("altaEnCaja")) return true;

        const guardado = await window.abrirAltaEnCaja(codigo, catalogo, { productos, pedir, cobrar, rapido });
        if (!guardado) { cancelados.add(codigo); return false; }
        if (estado) estado.textContent = "Guardado y agregado. Sigue escaneando o cierra para cobrar.";
        return true;
    };

    window.ofrecerSaboresDueno = (antes, despues) => window.ofrecerCambiarSabores(antes, despues, {
        esAbarrotes: soloAbarrotes, productos, pedir, refrescar: () => refrescarCatalogoLocalDueno()
    });
})();
