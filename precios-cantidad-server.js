// Precio por cantidad (mayoreo automatico): un producto puede tener hasta 3 escalones "desde N piezas, a $X cada una".
// El carrito los aplica solo al llegar a la cantidad (ver public/js/precios-cantidad.js). Un producto sin escalones se cobra como siempre.
//
// Se guardan en productos.precios_por_cantidad (JSONB): [{ "desde": 6, "precio": 14 }, { "desde": 10, "precio": 12.8 }].
//
//   PUT /productos/:id/precios-cantidad   { escalones: [{ desde, precio }, ...] }   (lista vacia = quitarlos)

const { responderError } = require("./error-utils");
const { PERMISOS, requerirPermiso } = require("./rbac");

const MAXIMO_ESCALONES = 3;

let columnaLista = false;

async function asegurarColumna(pool) {
    if (columnaLista) return;
    await pool.query(`ALTER TABLE public.productos ADD COLUMN IF NOT EXISTS precios_por_cantidad JSONB`);
    columnaLista = true;
}

// Devuelve la lista limpia o lanza un error con el motivo (para mostrarselo al dueño).
function validarEscalones(entrada) {
    const lista = Array.isArray(entrada) ? entrada : [];

    if (lista.length > MAXIMO_ESCALONES) {
        throw Object.assign(new Error(`Maximo ${MAXIMO_ESCALONES} precios por cantidad.`), { esDeValidacion: true });
    }

    const limpia = lista.map(e => ({
        desde: Math.round(Number(e?.desde) * 1000) / 1000,
        precio: Math.round(Number(e?.precio) * 100) / 100
    }));

    limpia.forEach((e, i) => {
        if (!(e.desde > 1) || !(e.precio > 0)) {
            throw Object.assign(new Error(`El precio ${i + 1} necesita una cantidad mayor a 1 y un precio mayor a $0.`), { esDeValidacion: true });
        }
        if (i > 0 && !(e.desde > limpia[i - 1].desde)) {
            throw Object.assign(new Error("Las cantidades deben ir de menor a mayor."), { esDeValidacion: true });
        }
        if (i > 0 && !(e.precio < limpia[i - 1].precio)) {
            throw Object.assign(new Error("Mientras mas piezas, el precio debe ser menor."), { esDeValidacion: true });
        }
    });

    return limpia;
}

function instalar(app, pool, requerirAccesoNegocio) {
    asegurarColumna(pool).catch(error => console.warn("Precio por cantidad: no se pudo preparar la columna:", error.message));

    app.put("/productos/:id/precios-cantidad", requerirAccesoNegocio, requerirPermiso(PERMISOS.MODIFICAR_INVENTARIO), async (req, res) => {
        try {
            await asegurarColumna(pool);
            const negocioId = req.negocioDispositivo?.negocio_id ?? req.negocioAutenticado?.negocio_id;

            if (!negocioId) {
                res.status(401).json({ ok: false, error: "Este equipo no esta vinculado a ningun negocio" });
                return;
            }

            let escalones;
            try {
                escalones = validarEscalones(req.body?.escalones);
            } catch (error) {
                if (!error.esDeValidacion) throw error;
                res.status(400).json({ ok: false, error: error.message });
                return;
            }

            const resultado = await pool.query(
                `UPDATE public.productos SET precios_por_cantidad = $3::jsonb WHERE id = $1 AND negocio_id = $2 RETURNING id`,
                [Number(req.params.id), negocioId, escalones.length ? JSON.stringify(escalones) : null]
            );

            if (!resultado.rows.length) {
                res.status(404).json({ ok: false, error: "Producto no encontrado" });
                return;
            }

            res.json({ ok: true, escalones });
        } catch (error) {
            responderError(res, error);
        }
    });
}

module.exports = instalar;
module.exports.asegurarColumna = asegurarColumna;
module.exports.validarEscalones = validarEscalones;
