// Pantalla del cliente: idea real del dueno (un video de TikTok donde
// un empleado de ferreteria busca lo que el cliente describe con sus
// propias palabras y una segunda pantalla, viendo hacia el cliente,
// le muestra la foto del producto para que confirme "si, es ese" antes
// de que se lo cobren).
//
// Mecanismo deliberadamente simple: SIN websockets. Un dispositivo ya
// vinculado a este negocio (un tablet viejo, un celular, un segundo
// monitor -- el mismo mecanismo de vinculacion que ya usa cualquier
// caja) abre esta pantalla y hace polling corto (ver
// pantalla-cliente-view.js). Cualquier otra pantalla del mismo negocio
// (Explorar Nexo, Punto de venta, Inventario) manda aqui "esto es lo
// que se esta viendo ahorita" cada vez que alguien toca un resultado.
//
// Estado en memoria, no en base de datos a proposito: es lo que se
// esta mostrando EN ESTE INSTANTE, nunca algo que deba sobrevivir un
// reinicio del servidor ni consultarse desde otro lado. Un Map global
// del proceso (no por-negocio en la base) alcanza: Render corre un
// solo proceso Node para esta app, y el volumen de negocios activos a
// la vez es bajo.
const ESTADO_POR_NEGOCIO = new Map();

// No se queda pegado para siempre si nadie vuelve a tocar nada --
// pasados 10 minutos sin actualizarse se considera vencido y la
// pantalla del cliente vuelve sola a "esperando".
const VIGENCIA_MS = 10 * 60 * 1000;

function negocioIdDeRequest(req) {
    const negocioId = req.negocioDispositivo?.negocio_id ?? req.negocioAutenticado?.negocio_id;
    if (!negocioId) {
        const error = new Error("Este equipo no esta vinculado a ningun negocio");
        error.httpStatus = 401;
        throw error;
    }
    return negocioId;
}

// Lo que manda Catalogos: solo estos campos, para que al cliente nunca le llegue costo, proveedor ni existencias.
// De regreso: lo que el cliente esta viendo en la pantalla tactil y lo que marco con "Me interesa".
const DEL_CLIENTE = new Map();
const VIENDO_MS = 2 * 60 * 1000, INTERES_MS = 60 * 60 * 1000;
function delCliente(negocioId) {
    if (!DEL_CLIENTE.has(negocioId)) DEL_CLIENTE.set(negocioId, { viendo: null, intereses: [], pantalla: 0, siguiente: 1 });
    const d = DEL_CLIENTE.get(negocioId);
    if (d.viendo && Date.now() - d.viendo.en > VIENDO_MS) d.viendo = null;
    d.intereses = d.intereses.filter(x => Date.now() - x.en < INTERES_MS);
    return d;
}
const texto = (v, max) => typeof v === "string" ? v.slice(0, max) : "";
const precioDe = v => Number(v) > 0 && Number.isFinite(Number(v)) ? Number(v) : null;
function limpiarArticulo(x) {
    return {
        nombre: texto(x?.nombre, 200), marca: texto(x?.marca, 60), foto: texto(x?.foto, 500) || null,
        codigo: texto(x?.codigo, 40), clave: texto(x?.clave, 20), color: /^#[0-9a-f]{3,8}$/i.test(x?.color || "") ? x.color : null,
        precio: precioDe(x?.precio), medida: texto(x?.medida, 20), disponible: x?.disponible === true,
        medidas: (Array.isArray(x?.medidas) ? x.medidas : []).slice(0, 8)
            .map(m => ({ medida: texto(m?.medida, 20), precio: precioDe(m?.precio), disponible: m?.disponible === true, elegida: m?.elegida === true }))
    };
}
function limpiarCatalogo(c) {
    const articulos = (Array.isArray(c?.articulos) ? c.articulos : []).slice(0, 12).map(limpiarArticulo).filter(x => x.nombre);
    return articulos.length ? { tipo: c.tipo === "uno" ? "uno" : "lista", articulos } : null;
}

module.exports = (app, pool, requerirAccesoNegocio) => {
    app.post("/pantalla-cliente/mostrar", requerirAccesoNegocio, (req, res) => {
        try {
            const negocioId = negocioIdDeRequest(req);
            const { nombre, foto, fotos, precio, marca, origen } = req.body || {};

            if (req.body?.catalogo) {
                const catalogo = limpiarCatalogo(req.body.catalogo);
                if (!catalogo) { res.status(400).json({ ok: false, error: "No hay nada que mostrar" }); return; }
                // control: la caja maneja la pantalla y los toques no la mueven. forzar: "mostrar al cliente" tapa lo que este viendo.
                const antes = ESTADO_POR_NEGOCIO.get(negocioId);
                ESTADO_POR_NEGOCIO.set(negocioId, { nombre: catalogo.articulos[0].nombre, fotos: [], origen: "catalogos", catalogo, control: req.body.control === true,
                    forzado: req.body.forzar === true ? Date.now() : antes?.forzado || 0, actualizadoEn: Date.now() });
                res.json({ ok: true });
                return;
            }

            if (!nombre || typeof nombre !== "string") {
                res.status(400).json({ ok: false, error: "Falta el nombre del producto" });
                return;
            }

            // fotos: la galeria completa (Ver detalles / Recepcion
            // Inteligente ya la resuelven) -- se acota para que nadie
            // mande un arreglo gigante por error. foto se conserva
            // aparte por compatibilidad con quien todavia no manda
            // galeria; si falta, se toma la primera de fotos.
            const galeria = Array.isArray(fotos)
                ? fotos.filter(item => typeof item === "string" && item).slice(0, 12).map(item => item.slice(0, 500))
                : [];

            ESTADO_POR_NEGOCIO.set(negocioId, {
                nombre: nombre.slice(0, 200),
                foto: typeof foto === "string" && foto ? foto.slice(0, 500) : (galeria[0] || null),
                fotos: galeria,
                precio: Number.isFinite(Number(precio)) ? Number(precio) : null,
                marca: typeof marca === "string" && marca ? marca.slice(0, 100) : null,
                origen: typeof origen === "string" ? origen.slice(0, 40) : "",
                actualizadoEn: Date.now()
            });

            res.json({ ok: true });
        } catch (error) {
            if (error.httpStatus) { res.status(error.httpStatus).json({ ok: false, error: error.message }); return; }
            res.status(500).json({ ok: false, error: "No se pudo actualizar la pantalla del cliente" });
        }
    });

    const fallo = (res, error, que) => res.status(error.httpStatus || 500).json({ ok: false, error: error.httpStatus ? error.message : que });

    app.post("/pantalla-cliente/viendo", requerirAccesoNegocio, (req, res) => {
        try {
            const d = delCliente(negocioIdDeRequest(req));
            const articulo = req.body?.articulo ? limpiarArticulo(req.body.articulo) : null;
            d.pantalla = Date.now();
            d.viendo = articulo?.nombre ? { ...articulo, en: Date.now() } : null;
            if (req.body?.interes === true && d.viendo && !d.intereses.some(x => x.nombre === d.viendo.nombre && x.medida === d.viendo.medida)) {
                d.intereses = [...d.intereses, { ...d.viendo, id: d.siguiente++ }].slice(-20);
            }
            res.json({ ok: true });
        } catch (error) { fallo(res, error, "No se pudo avisar"); }
    });

    app.get("/pantalla-cliente/cliente", requerirAccesoNegocio, (req, res) => {
        try {
            const d = delCliente(negocioIdDeRequest(req));
            res.json({ ok: true, viendo: d.viendo, intereses: d.intereses, hayPantalla: Date.now() - d.pantalla < 15000 });
        } catch (error) { fallo(res, error, "No se pudo leer la pantalla del cliente"); }
    });

    app.post("/pantalla-cliente/atendido", requerirAccesoNegocio, (req, res) => {
        try {
            const d = delCliente(negocioIdDeRequest(req));
            d.intereses = req.body?.todos === true ? [] : d.intereses.filter(x => x.id !== Number(req.body?.id));
            res.json({ ok: true });
        } catch (error) { fallo(res, error, "No se pudo quitar"); }
    });

    app.get("/pantalla-cliente/actual", requerirAccesoNegocio, (req, res) => {
        try {
            const negocioId = negocioIdDeRequest(req);
            delCliente(negocioId).pantalla = Date.now();   // hay una pantalla encendida pidiendo
            const estado = ESTADO_POR_NEGOCIO.get(negocioId) || null;

            if (estado && Date.now() - estado.actualizadoEn > VIGENCIA_MS) {
                ESTADO_POR_NEGOCIO.delete(negocioId);
                res.json({ ok: true, producto: null });
                return;
            }

            res.json({ ok: true, producto: estado });
        } catch (error) {
            if (error.httpStatus) { res.status(error.httpStatus).json({ ok: false, error: error.message }); return; }
            res.status(500).json({ ok: false, error: "No se pudo leer la pantalla del cliente" });
        }
    });

    app.post("/pantalla-cliente/limpiar", requerirAccesoNegocio, (req, res) => {
        try {
            const negocioId = negocioIdDeRequest(req);
            // Al cerrar Catalogos solo se borra lo que el puso, no lo que ya puso otra pantalla.
            if (!req.body?.origen || ESTADO_POR_NEGOCIO.get(negocioId)?.origen === req.body.origen) ESTADO_POR_NEGOCIO.delete(negocioId);
            res.json({ ok: true });
        } catch (error) {
            if (error.httpStatus) { res.status(error.httpStatus).json({ ok: false, error: error.message }); return; }
            res.status(500).json({ ok: false, error: "No se pudo limpiar la pantalla del cliente" });
        }
    });
};
