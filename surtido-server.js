// "Que pedir" y los minimos/maximos de cada producto.
//   GET /que-pedir                      toda la tienda por familias: { diasHistoria, lineas, tabla }
//   GET /minimos/producto/:id           lo puesto y lo que sugieren las ventas (se usa al hacer inventario)
//   PUT /minimos                        { items: [{ id, minimo, maximo }] }  (0 y 0 = no volver a pedir)
//   GET /minimos/faltantes              lo ya contado en inventario que todavia no tiene minimo y maximo
const { responderError } = require("./error-utils");
const { PERMISOS, requerirPermiso } = require("./rbac");
const { armarLineas, sugerirPorVentas } = require("./surtido-calculo");
const { posicion } = require("./surtido-posicion");

const VENTANA_MAXIMA_DIAS = 365;

let tablaLista = null;
function asegurarTabla(db) {
    if (!tablaLista) {
        tablaLista = db.query(`CREATE TABLE IF NOT EXISTS public.producto_no_resurtir (
            producto_id INTEGER PRIMARY KEY,
            negocio_id INTEGER NOT NULL REFERENCES public.negocios(id) ON DELETE CASCADE,
            creado_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )`).catch(error => { tablaLista = null; throw error; });
    }
    return tablaLista;
}

// Lo vendido de cada producto. Lo vendido suelto (piezas) se convierte a paquetes, que es como se cuenta la existencia.
async function ventasDe(db, negocioId, ids = null) {
    const primera = (await db.query(
        `SELECT MIN(fecha) AS primera FROM public.historial_ventas WHERE negocio_id = $1 AND estado = 'completada'`,
        [negocioId]
    )).rows[0]?.primera;
    const dias = primera ? Math.min(VENTANA_MAXIMA_DIAS, Math.max(1, Math.ceil((Date.now() - new Date(primera).getTime()) / 86400000))) : 0;
    const ventas = new Map();
    if (!dias) return { dias, ventas };

    const filas = (await db.query(
        `SELECT v.id, COUNT(DISTINCT v.venta)::int AS tickets,
                SUM(CASE WHEN v.modo = 'pieza' AND COALESCE(p.piezas_por_bolsa, 0) > 0 THEN v.cantidad / p.piezas_por_bolsa ELSE v.cantidad END) AS vendido
         FROM (
             SELECT h.id AS venta, (item->>'id')::int AS id, (item->>'cantidad')::numeric AS cantidad, item->>'modoVenta' AS modo
             FROM public.historial_ventas h CROSS JOIN LATERAL jsonb_array_elements(h.productos) AS item
             WHERE h.negocio_id = $1 AND h.estado = 'completada' AND h.fecha >= NOW() - ($2 || ' days')::interval AND item->>'id' ~ '^[0-9]+$'
         ) v JOIN public.productos p ON p.id = v.id AND p.negocio_id = $1
         WHERE $3::int[] IS NULL OR v.id = ANY($3::int[])
         GROUP BY v.id`,
        [negocioId, String(dias), ids]
    )).rows;
    filas.forEach(f => ventas.set(f.id, { vendido: Number(f.vendido) || 0, tickets: f.tickets }));
    return { dias, ventas };
}

const SQL_PRODUCTO = `SELECT p.id, p.nombre, p.stock, p.stock_minimo, p.stock_maximo, p.costo, p.categoria, p.tipo_producto, p.proveedor,
        pr.nombre AS proveedor_nombre, (n.producto_id IS NOT NULL) AS no_resurtir
    FROM public.productos p
    LEFT JOIN public.proveedores pr ON pr.id = p.proveedor_id AND pr.negocio_id = p.negocio_id
    LEFT JOIN public.producto_no_resurtir n ON n.producto_id = p.id AND n.negocio_id = p.negocio_id`;

// Lo puesto (si ya tiene maximo, o "no volver a pedir") y lo que sugieren las ventas.
function estadoDe(p, venta, dias) {
    const noResurtir = Boolean(p.no_resurtir) && !(Number(p.stock_maximo) > 0);
    const puesto = noResurtir ? { minimo: 0, maximo: 0 }
        : Number(p.stock_maximo) > 0 ? { minimo: Number(p.stock_minimo) || 0, maximo: Number(p.stock_maximo) } : null;
    return { puesto, noResurtir, sugerido: sugerirPorVentas({ ...(venta || {}), diasHistoria: dias }) };
}

function limpiarItems(items) {
    if (!Array.isArray(items) || !items.length || items.length > 500) return null;
    const limpios = [];
    for (const it of items) {
        const id = Number(it?.id), minimo = Number(it?.minimo), maximo = Number(it?.maximo);
        if (it?.minimo === "" || it?.maximo === "" || it?.minimo === null || it?.maximo === null) return null;
        if (!Number.isInteger(id) || id <= 0 || !Number.isInteger(minimo) || !Number.isInteger(maximo)) return null;
        if (minimo < 0 || maximo < minimo || maximo > 100000) return null;
        limpios.push({ id, minimo, maximo });
    }
    return limpios;
}

function instalar(app, pool, requerirAccesoNegocio) {
    function ruta(metodo, camino, permiso, manejar) {
        const medios = [requerirAccesoNegocio, ...(permiso ? [requerirPermiso(permiso)] : [])];
        app[metodo](camino, ...medios, async (req, res) => {
            try {
                const id = req.negocioDispositivo?.negocio_id ?? req.negocioAutenticado?.negocio_id;
                if (!id) return res.status(401).json({ error: "Este equipo no esta vinculado a ningun negocio" });
                await asegurarTabla(pool);
                await manejar(req, res, id);
            } catch (error) {
                responderError(res, error);
            }
        });
    }

    ruta("get", "/que-pedir", null, async (req, res, negocioId) => {
        const productos = (await pool.query(`${SQL_PRODUCTO} WHERE p.negocio_id = $1 ORDER BY p.id`, [negocioId])).rows;
        const { dias, ventas } = await ventasDe(pool, negocioId);
        const { lineas } = armarLineas(productos, ventas, dias);
        lineas.forEach(l => Object.assign(l, posicion(l.nombre, l.familia)));
        res.json({ ok: true, diasHistoria: dias, lineas });
    });

    ruta("get", "/minimos/producto/:id", PERMISOS.VER_INVENTARIO, async (req, res, negocioId) => {
        const productoId = Number(req.params.id) || 0;
        const p = (await pool.query(`${SQL_PRODUCTO} WHERE p.negocio_id = $1 AND p.id = $2`, [negocioId, productoId])).rows[0];
        if (!p) return res.status(404).json({ error: "Ese producto ya no está." });
        const { dias, ventas } = await ventasDe(pool, negocioId, [productoId]);
        res.json({ ok: true, ...estadoDe(p, ventas.get(productoId), dias) });
    });

    // Lo pone quien esta contando (mismo permiso que contar).
    ruta("put", "/minimos", PERMISOS.VER_INVENTARIO, async (req, res, negocioId) => {
        const items = limpiarItems(req.body?.items);
        if (!items) return res.status(400).json({ error: "Escribe el mínimo y el máximo (el máximo no puede ser menor)." });

        const cliente = await pool.connect();
        try {
            await cliente.query("BEGIN");
            let guardados = 0;
            for (const it of items) {
                const r = await cliente.query(
                    `UPDATE public.productos SET stock_minimo = $3, stock_maximo = $4 WHERE id = $1 AND negocio_id = $2`,
                    [it.id, negocioId, it.minimo, it.maximo]
                );
                if (!r.rowCount) continue;
                guardados++;
                if (it.maximo === 0) await cliente.query(`INSERT INTO public.producto_no_resurtir (producto_id, negocio_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`, [it.id, negocioId]);
                else await cliente.query(`DELETE FROM public.producto_no_resurtir WHERE producto_id = $1 AND negocio_id = $2`, [it.id, negocioId]);
            }
            await cliente.query("COMMIT");
            res.json({ ok: true, guardados });
        } catch (error) {
            await cliente.query("ROLLBACK").catch(() => {});
            throw error;
        } finally {
            cliente.release();
        }
    });

    ruta("get", "/minimos/faltantes", PERMISOS.VER_INVENTARIO, async (req, res, negocioId) => {
        let filas = [];
        try {
            filas = (await pool.query(
                `${SQL_PRODUCTO}
                 WHERE p.negocio_id = $1 AND COALESCE(p.stock_maximo, 0) = 0 AND n.producto_id IS NULL
                   AND EXISTS (SELECT 1 FROM public.inventario_lineas l JOIN public.inventario_espacios e ON e.id = l.espacio_id
                               JOIN public.inventario_jornadas j ON j.id = e.jornada_id WHERE j.negocio_id = $1 AND l.producto_id = p.id)
                 ORDER BY p.nombre`,
                [negocioId]
            )).rows;
        } catch (error) {
            if (error.code !== "42P01") throw error; // todavia no hay tablas de inventario
        }
        const { dias, ventas } = await ventasDe(pool, negocioId, filas.map(f => f.id));
        res.json({ ok: true, productos: filas.map(f => ({ id: f.id, nombre: f.nombre, stock: Number(f.stock) || 0, sugerido: estadoDe(f, ventas.get(f.id), dias).sugerido })) });
    });
}

module.exports = { instalar };
