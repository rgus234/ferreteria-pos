// Promociones por producto: "lleva N, paga M" (2x1 = lleva 2 paga 1, 3x2, 10+2 = lleva 12 paga 10), con fechas opcionales.
// El carrito las aplica solo: agrega un renglon de descuento ("Promo ...") debajo del producto (ver public/js/promociones-producto.js).
// Se guardan en productos.promocion (JSONB): { "lleva": 3, "paga": 2, "desde": "2026-12-20", "hasta": "2026-12-31" } (las fechas son opcionales).
//
//   PUT /productos/:id/promocion   { promocion: { lleva, paga, desde?, hasta? } | null }   (null = quitarla)

const { responderError } = require("./error-utils");
const { PERMISOS, requerirPermiso } = require("./rbac");

let columnaLista = false;

async function asegurarColumna(pool) {
    if (columnaLista) return;
    await pool.query(`ALTER TABLE public.productos ADD COLUMN IF NOT EXISTS promocion JSONB`);
    columnaLista = true;
}

const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const error400 = mensaje => Object.assign(new Error(mensaje), { esDeValidacion: true });

// Devuelve la promocion limpia (o null) o lanza un error con el motivo.
function validarPromocion(entrada) {
    if (entrada == null) return null;

    const lleva = Number(entrada.lleva);
    const paga = Number(entrada.paga);

    if (!Number.isInteger(lleva) || lleva < 2 || lleva > 100) throw error400("\"Lleva\" debe ser un numero entero de 2 a 100.");
    if (!Number.isInteger(paga) || paga < 1 || paga >= lleva) throw error400("\"Paga\" debe ser un numero entero menor a lo que lleva (por ejemplo lleva 3, paga 2).");

    const promocion = { lleva, paga };

    for (const campo of ["desde", "hasta"]) {
        const valor = entrada[campo];
        if (valor == null || valor === "") continue;
        if (!FECHA.test(String(valor)) || Number.isNaN(Date.parse(valor))) throw error400(`La fecha "${campo}" no es valida.`);
        promocion[campo] = String(valor);
    }

    if (promocion.desde && promocion.hasta && promocion.hasta < promocion.desde) throw error400("La fecha final no puede ser antes de la inicial.");

    return promocion;
}

function instalar(app, pool, requerirAccesoNegocio) {
    asegurarColumna(pool).catch(error => console.warn("Promociones: no se pudo preparar la columna:", error.message));

    app.put("/productos/:id/promocion", requerirAccesoNegocio, requerirPermiso(PERMISOS.MODIFICAR_INVENTARIO), async (req, res) => {
        try {
            await asegurarColumna(pool);
            const negocioId = req.negocioDispositivo?.negocio_id ?? req.negocioAutenticado?.negocio_id;

            if (!negocioId) {
                res.status(401).json({ ok: false, error: "Este equipo no esta vinculado a ningun negocio" });
                return;
            }

            let promocion;
            try {
                promocion = validarPromocion(req.body?.promocion);
            } catch (error) {
                if (!error.esDeValidacion) throw error;
                res.status(400).json({ ok: false, error: error.message });
                return;
            }

            const resultado = await pool.query(
                `UPDATE public.productos SET promocion = $3::jsonb WHERE id = $1 AND negocio_id = $2 RETURNING id`,
                [Number(req.params.id), negocioId, promocion ? JSON.stringify(promocion) : null]
            );

            if (!resultado.rows.length) {
                res.status(404).json({ ok: false, error: "Producto no encontrado" });
                return;
            }

            res.json({ ok: true, promocion });
        } catch (error) {
            responderError(res, error);
        }
    });
}

module.exports = instalar;
module.exports.asegurarColumna = asegurarColumna;
module.exports.validarPromocion = validarPromocion;
