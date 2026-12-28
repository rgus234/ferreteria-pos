// "Hacer mi inventario": una jornada con espacios (estante, panel, gabinete...) donde se escanea y se cuenta.
// Contar NUNCA cambia existencias: todo se queda en la jornada hasta que el dueño aplica.
// El mismo producto puede contarse en varios espacios y se SUMA. Al aplicar se suma a la existencia de ahora la DIFERENCIA
// (contado - lo que Nexo tenia al contarlo la primera vez), asi lo que se venda mientras tanto no se pisa.
const { responderError } = require("./error-utils");
const { PERMISOS, requerirPermiso } = require("./rbac");

const TIPOS = ["estante", "panel", "gabinete", "vitrina", "bodega", "mostrador"];
const num = v => Number(v) || 0;
const redondear = v => Math.round(num(v) * 1000) / 1000;
const entero = v => (Number.isInteger(Number(v)) && Number(v) > 0 ? Number(v) : 0);
const texto = (v, max) => String(v || "").replace(/\s+/g, " ").trim().slice(0, max);

module.exports = (app, pool, requerirAccesoNegocio) => {
    let listas = false;

    async function asegurarTablas() {
        if (listas) return;
        await pool.query(`CREATE TABLE IF NOT EXISTS public.inventario_jornadas (
            id SERIAL PRIMARY KEY,
            negocio_id INTEGER NOT NULL REFERENCES public.negocios(id) ON DELETE CASCADE,
            estado TEXT NOT NULL DEFAULT 'abierta',
            creado_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            cerrado_at TIMESTAMPTZ
        )`);
        await pool.query(`CREATE UNIQUE INDEX IF NOT EXISTS inventario_jornada_abierta ON public.inventario_jornadas (negocio_id) WHERE estado = 'abierta'`);
        await pool.query(`CREATE TABLE IF NOT EXISTS public.inventario_espacios (
            id SERIAL PRIMARY KEY,
            jornada_id INTEGER NOT NULL REFERENCES public.inventario_jornadas(id) ON DELETE CASCADE,
            nombre TEXT NOT NULL,
            tipo TEXT NOT NULL,
            terminado BOOLEAN NOT NULL DEFAULT false
        )`);
        await pool.query(`CREATE UNIQUE INDEX IF NOT EXISTS inventario_espacios_nombre ON public.inventario_espacios (jornada_id, lower(nombre))`);
        await pool.query(`CREATE TABLE IF NOT EXISTS public.inventario_lineas (
            espacio_id INTEGER NOT NULL REFERENCES public.inventario_espacios(id) ON DELETE CASCADE,
            producto_id INTEGER NOT NULL REFERENCES public.productos(id) ON DELETE CASCADE,
            cantidad NUMERIC(14,3) NOT NULL DEFAULT 0,
            sueltas NUMERIC(14,3) NOT NULL DEFAULT 0,
            base NUMERIC(14,3) NOT NULL DEFAULT 0,
            base_sueltas NUMERIC(14,3) NOT NULL DEFAULT 0,
            contado_por TEXT NOT NULL DEFAULT '',
            contado_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            PRIMARY KEY (espacio_id, producto_id)
        )`);
        // Cada respuesta a "¿cual tienes en la mano?" (y como estaba antes, para poder regresarlo). Asi no se vuelve a preguntar.
        await pool.query(`CREATE TABLE IF NOT EXISTS public.inventario_nombres_revisados (
            producto_id INTEGER NOT NULL REFERENCES public.productos(id) ON DELETE CASCADE,
            catalogo_maestro_id INTEGER NOT NULL,
            negocio_id INTEGER NOT NULL,
            eleccion TEXT NOT NULL,
            nombre_antes TEXT, marca_antes TEXT, maestro_antes INTEGER,
            usuario TEXT NOT NULL DEFAULT '',
            creado_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            PRIMARY KEY (producto_id, catalogo_maestro_id)
        )`);
        // Productos agregados "a la rapida": los que se apartan para verlos despues y como estaban antes de completarlos.
        await pool.query(`CREATE TABLE IF NOT EXISTS public.inventario_por_revisar (
            producto_id INTEGER PRIMARY KEY REFERENCES public.productos(id) ON DELETE CASCADE,
            negocio_id INTEGER NOT NULL,
            usuario TEXT NOT NULL DEFAULT '',
            creado_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )`);
        await pool.query(`CREATE TABLE IF NOT EXISTS public.inventario_completados (
            id SERIAL PRIMARY KEY,
            producto_id INTEGER NOT NULL REFERENCES public.productos(id) ON DELETE CASCADE,
            negocio_id INTEGER NOT NULL,
            antes JSONB NOT NULL,
            usuario TEXT NOT NULL DEFAULT '',
            creado_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )`);
        // El peso de una bolsa se guarda en kilos: con dos decimales se perdian los gramos (355 g quedaba en 360).
        const peso = await pool.query(`SELECT numeric_scale AS s FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'productos' AND column_name = 'piezas_por_bolsa'`);
        if (peso.rows[0]?.s < 3) await pool.query(`ALTER TABLE public.productos ALTER COLUMN piezas_por_bolsa TYPE NUMERIC(12,3)`).catch(e => console.error("piezas_por_bolsa:", e.message));
        listas = true;
    }

    const negocioDe = req => req.negocioDispositivo?.negocio_id ?? req.negocioAutenticado?.negocio_id;
    const quien = req => req.equipoMiembro?.nombre || "Dueño";
    const fallo = (res, estado, error) => res.status(estado).json({ ok: false, error });
    const abierta = async (db, negocioId) => (await db.query(`SELECT id, creado_at FROM public.inventario_jornadas WHERE negocio_id = $1 AND estado = 'abierta'`, [negocioId])).rows[0] || null;

    // Todas las rutas: tablas listas, negocio identificado y errores respondidos igual.
    function ruta(metodo, camino, permiso, manejar) {
        app[metodo](camino, requerirAccesoNegocio, requerirPermiso(permiso), async (req, res) => {
            try {
                const negocioId = negocioDe(req);
                if (!negocioId) return fallo(res, 401, "Este equipo no está vinculado a ningún negocio.");
                await asegurarTablas();
                await manejar(req, res, negocioId);
            } catch (error) {
                responderError(res, error);
            }
        });
    }

    async function espacioDe(db, negocioId, id) {
        return (await db.query(
            `SELECT e.id, e.jornada_id, e.nombre FROM public.inventario_espacios e JOIN public.inventario_jornadas j ON j.id = e.jornada_id
             WHERE e.id = $1 AND j.negocio_id = $2 AND j.estado = 'abierta'`,
            [entero(id), negocioId]
        )).rows[0] || null;
    }

    async function estado(negocioId) {
        const jornada = await abierta(pool, negocioId);
        if (!jornada) return { ok: true, jornada: null, espacios: [], productos: 0 };
        const espacios = (await pool.query(
            `SELECT e.id, e.nombre, e.tipo, e.terminado, COUNT(l.producto_id)::int AS productos
             FROM public.inventario_espacios e LEFT JOIN public.inventario_lineas l ON l.espacio_id = e.id
             WHERE e.jornada_id = $1 GROUP BY e.id ORDER BY e.id`,
            [jornada.id]
        )).rows;
        const total = (await pool.query(
            `SELECT COUNT(DISTINCT l.producto_id)::int AS n FROM public.inventario_lineas l JOIN public.inventario_espacios e ON e.id = l.espacio_id WHERE e.jornada_id = $1`,
            [jornada.id]
        )).rows[0].n;
        return { ok: true, jornada: { id: jornada.id, creadoAt: jornada.creado_at }, espacios, productos: total };
    }

    ruta("get", "/inventario-guiado", PERMISOS.VER_INVENTARIO, async (req, res, negocioId) => {
        res.json(await estado(negocioId));
    });

    ruta("post", "/inventario-guiado", PERMISOS.MODIFICAR_INVENTARIO, async (req, res, negocioId) => {
        await pool.query(`INSERT INTO public.inventario_jornadas (negocio_id) VALUES ($1) ON CONFLICT DO NOTHING`, [negocioId]);
        res.json(await estado(negocioId));
    });

    ruta("post", "/inventario-guiado/espacios", PERMISOS.VER_INVENTARIO, async (req, res, negocioId) => {
        const jornada = await abierta(pool, negocioId);
        if (!jornada) return fallo(res, 409, "Ese inventario ya se cerró.");
        const tipo = TIPOS.includes(req.body?.tipo) ? req.body.tipo : "";
        const nombre = texto(req.body?.nombre, 60);
        if (!tipo || !nombre) return fallo(res, 400, "Elige el tipo y escribe el nombre.");
        await pool.query(`INSERT INTO public.inventario_espacios (jornada_id, nombre, tipo) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`, [jornada.id, nombre, tipo]);
        const espacio = (await pool.query(`SELECT id, nombre, tipo, terminado FROM public.inventario_espacios WHERE jornada_id = $1 AND lower(nombre) = lower($2)`, [jornada.id, nombre])).rows[0];
        res.json({ ok: true, espacio });
    });

    ruta("patch", "/inventario-guiado/espacios/:id", PERMISOS.VER_INVENTARIO, async (req, res, negocioId) => {
        const espacio = await espacioDe(pool, negocioId, req.params.id);
        if (!espacio) return fallo(res, 404, "Ese espacio ya no está.");
        await pool.query(`UPDATE public.inventario_espacios SET terminado = $2 WHERE id = $1`, [espacio.id, req.body?.terminado === true]);
        res.json({ ok: true });
    });

    ruta("get", "/inventario-guiado/espacios/:id", PERMISOS.VER_INVENTARIO, async (req, res, negocioId) => {
        const espacio = await espacioDe(pool, negocioId, req.params.id);
        if (!espacio) return fallo(res, 404, "Ese espacio ya no está.");
        const lineas = (await pool.query(
            `SELECT l.producto_id AS "productoId", p.nombre, l.cantidad::float, l.sueltas::float
             FROM public.inventario_lineas l JOIN public.productos p ON p.id = l.producto_id
             WHERE l.espacio_id = $1 ORDER BY l.contado_at DESC`,
            [espacio.id]
        )).rows;
        res.json({ ok: true, lineas });
    });

    // El codigo de barras escaneado, segun la lista del fabricante, ¿es de OTRO producto distinto al que la tienda tiene guardado?
    async function dudaDe(db, negocioId, productoId, codigo) {
        const barras = String(codigo || "").trim();
        if (!/^\d{12,14}$/.test(barras)) return null;
        const p = (await db.query(
            `SELECT p.id, p.nombre, p.marca, p.catalogo_maestro_id FROM public.productos p
             WHERE p.id = $1 AND p.negocio_id = $2
               AND (p.codigo = $3 OR EXISTS (SELECT 1 FROM public.producto_codigos c WHERE c.producto_id = p.id AND c.codigo = $3))`,
            [entero(productoId), negocioId, barras]
        )).rows[0];
        if (!p) return null;
        const otro = (await db.query(
            `SELECT m.id, m.codigo, m.nombre, m.marca, f.precio_publico::float AS precio
             FROM public.catalogo_maestro_identificadores i
             JOIN public.catalogo_maestro_productos m ON m.id = i.producto_maestro_id
             LEFT JOIN public.catalogo_fabricante_productos f ON f.codigo = m.codigo_fabricante AND f.estado = 'activo'
             WHERE i.tipo = 'ean' AND i.fuente = 'Diprofer' AND i.valor = $1 LIMIT 1`,
            [barras]
        )).rows[0];
        if (!otro || !otro.nombre || otro.id === p.catalogo_maestro_id || texto(otro.nombre, 300).toLowerCase() === texto(p.nombre, 300).toLowerCase()) return null;
        if ((await db.query(`SELECT 1 FROM public.inventario_nombres_revisados WHERE producto_id = $1 AND catalogo_maestro_id = $2`, [p.id, otro.id])).rows[0]) return null;
        // Si otro producto de la tienda ya tiene ese codigo de barras, no se ofrece renombrar: se duplicaria el nombre y el equivocado puede ser el codigo.
        if ((await db.query(
            `SELECT 1 FROM public.productos x WHERE x.negocio_id = $1 AND x.id <> $2
               AND (x.codigo = $3 OR EXISTS (SELECT 1 FROM public.producto_codigos c WHERE c.producto_id = x.id AND c.codigo = $3)) LIMIT 1`,
            [negocioId, p.id, barras]
        )).rows[0]) return null;
        const mio = p.catalogo_maestro_id ? (await db.query(
            `SELECT m.codigo, f.precio_publico::float AS precio FROM public.catalogo_maestro_productos m
             LEFT JOIN public.catalogo_fabricante_productos f ON f.codigo = m.codigo_fabricante AND f.estado = 'activo' WHERE m.id = $1 LIMIT 1`,
            [p.catalogo_maestro_id]
        )).rows[0] : null;
        return { producto: p, mio: mio || {}, otro };
    }

    ruta("get", "/inventario-guiado/duda", PERMISOS.VER_INVENTARIO, async (req, res, negocioId) => {
        const d = await dudaDe(pool, negocioId, req.query.productoId, req.query.codigo);
        res.json({ ok: true, duda: d && { mio: { codigo: d.mio.codigo || "", precio: d.mio.precio || 0 }, otro: d.otro } });
    });

    // La respuesta: "mio" deja todo igual; "otro" corrige nombre, marca y ficha del catalogo (nunca precio ni existencia).
    ruta("post", "/inventario-guiado/duda", PERMISOS.MODIFICAR_INVENTARIO, async (req, res, negocioId) => {
        const eleccion = req.body?.eleccion === "otro" ? "otro" : "mio";
        const d = await dudaDe(pool, negocioId, req.body?.productoId, req.body?.codigo);
        if (!d) return res.json({ ok: true, producto: null });
        const marca = d.otro.marca || d.producto.marca;
        await pool.query(
            `INSERT INTO public.inventario_nombres_revisados (producto_id, catalogo_maestro_id, negocio_id, eleccion, nombre_antes, marca_antes, maestro_antes, usuario)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT DO NOTHING`,
            [d.producto.id, d.otro.id, negocioId, eleccion, d.producto.nombre, d.producto.marca, d.producto.catalogo_maestro_id, quien(req)]
        );
        if (eleccion === "mio") return res.json({ ok: true, producto: null });
        await pool.query(`UPDATE public.productos SET nombre = $3, marca = $4, catalogo_maestro_id = $5 WHERE id = $1 AND negocio_id = $2`, [d.producto.id, negocioId, d.otro.nombre, marca, d.otro.id]);
        res.json({ ok: true, producto: { nombre: d.otro.nombre, marca, catalogo_maestro_id: d.otro.id } });
    });

    ruta("get", "/inventario-guiado/por-revisar", PERMISOS.VER_INVENTARIO, async (req, res, negocioId) => {
        const productos = (await pool.query(
            `SELECT p.id, p.nombre, p.codigo FROM public.inventario_por_revisar r JOIN public.productos p ON p.id = r.producto_id
             WHERE r.negocio_id = $1 AND p.negocio_id = $1 ORDER BY r.creado_at`,
            [negocioId]
        )).rows;
        res.json({ ok: true, productos });
    });

    // Completa un producto mal agregado con lo de la lista del proveedor. Los precios solo cambian si se mandan.
    ruta("post", "/inventario-guiado/completar", PERMISOS.MODIFICAR_INVENTARIO, async (req, res, negocioId) => {
        const antes = (await pool.query(
            `SELECT id, nombre, marca, proveedor, proveedor_id, precio, precio_publico, precio_mayoreo, precio_distribuidor
             FROM public.productos WHERE id = $1 AND negocio_id = $2`,
            [entero(req.body?.productoId), negocioId]
        )).rows[0];
        if (!antes) return fallo(res, 404, "Ese producto ya no está.");

        if (req.body?.porRevisar === true) {
            await pool.query(`INSERT INTO public.inventario_por_revisar (producto_id, negocio_id, usuario) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING`, [antes.id, negocioId, quien(req)]);
            return res.json({ ok: true });
        }

        const cambios = {};
        const nombre = texto(req.body?.nombre, 200);
        if (nombre) cambios.nombre = nombre;
        const marca = texto(req.body?.marca, 80);
        if (marca) cambios.marca = marca;
        const proveedor = (await pool.query(`SELECT id, nombre FROM public.proveedores WHERE id = $1 AND negocio_id = $2 AND activo = true`, [entero(req.body?.proveedorId), negocioId])).rows[0];
        if (proveedor) Object.assign(cambios, { proveedor_id: proveedor.id, proveedor: proveedor.nombre });
        for (const [campo, valor] of [["precio", req.body?.precio], ["precio_publico", req.body?.precioPublico], ["precio_mayoreo", req.body?.precioMayoreo], ["precio_distribuidor", req.body?.precioDistribuidor]]) {
            const n = Number(valor);
            if (n > 0 && n <= 1e7) cambios[campo] = n;
        }
        const campos = Object.keys(cambios);
        if (!campos.length) return fallo(res, 400, "No hay nada que guardar.");

        await pool.query(`INSERT INTO public.inventario_completados (producto_id, negocio_id, antes, usuario) VALUES ($1,$2,$3,$4)`, [antes.id, negocioId, JSON.stringify(antes), quien(req)]);
        await pool.query(
            `UPDATE public.productos SET ${campos.map((c, i) => `${c} = $${i + 3}`).join(", ")} WHERE id = $1 AND negocio_id = $2`,
            [antes.id, negocioId, ...campos.map(c => cambios[c])]
        );
        await pool.query(`DELETE FROM public.inventario_por_revisar WHERE producto_id = $1`, [antes.id]);
        res.json({ ok: true, producto: cambios });
    });

    ruta("post", "/inventario-guiado/al-maestro", PERMISOS.MODIFICAR_INVENTARIO, async (req, res, negocioId) => {
        const { aportarAlMaestro } = require("./aporte-maestro");
        res.json({ ok: true, ...(await aportarAlMaestro(pool, negocioId, entero(req.body?.productoId), req.body?.fotoDeEstudio === true)) });
    });

    // Lo ya contado de un producto en toda la jornada, por espacio (para no contar dos veces sin darse cuenta).
    ruta("get", "/inventario-guiado/productos/:id", PERMISOS.VER_INVENTARIO, async (req, res, negocioId) => {
        const jornada = await abierta(pool, negocioId);
        const contado = jornada ? (await pool.query(
            `SELECT e.id AS "espacioId", e.nombre AS espacio, l.cantidad::float, l.sueltas::float
             FROM public.inventario_lineas l JOIN public.inventario_espacios e ON e.id = l.espacio_id
             WHERE e.jornada_id = $1 AND l.producto_id = $2 ORDER BY e.id`,
            [jornada.id, entero(req.params.id)]
        )).rows : [];
        res.json({ ok: true, contado });
    });

    // Guarda (o corrige) lo contado de un producto en un espacio. Devuelve lo que Nexo tenia, para enseñarlo DESPUES de contar.
    ruta("put", "/inventario-guiado/espacios/:id/productos/:productoId", PERMISOS.VER_INVENTARIO, async (req, res, negocioId) => {
        const cantidad = Number(req.body?.cantidad), sueltas = Number(req.body?.sueltas || 0);
        if (req.body?.cantidad === "" || req.body?.cantidad === null || !(cantidad >= 0 && cantidad <= 1e7) || !(sueltas >= 0 && sueltas <= 1e7)) return fallo(res, 400, "Escribe cuántos hay.");
        const espacio = await espacioDe(pool, negocioId, req.params.id);
        if (!espacio) return fallo(res, 404, "Ese espacio ya no está.");
        const producto = (await pool.query(
            `SELECT id, proveedor, proveedor_id, stock + COALESCE(stock_resto, 0) AS existencia, COALESCE(piezas_sueltas_stock, 0) AS sueltas
             FROM public.productos WHERE id = $1 AND negocio_id = $2`,
            [entero(req.params.productoId), negocioId]
        )).rows[0];
        if (!producto) return fallo(res, 404, "Ese producto ya no está.");

        // El proveedor es obligatorio: si el producto no tiene, hay que elegirlo al contarlo.
        if (!producto.proveedor_id && !texto(producto.proveedor, 200)) {
            const proveedor = (await pool.query(`SELECT id, nombre FROM public.proveedores WHERE id = $1 AND negocio_id = $2 AND activo = true`, [entero(req.body?.proveedorId), negocioId])).rows[0];
            if (!proveedor) return fallo(res, 400, "Elige el proveedor.");
            await pool.query(`UPDATE public.productos SET proveedor_id = $2, proveedor = $3 WHERE id = $1`, [producto.id, proveedor.id, proveedor.nombre]);
        }

        // La primera vez que se cuenta en la jornada se guarda lo que habia; en los demas espacios se reutiliza ese mismo dato.
        const previa = (await pool.query(
            `SELECT l.base, l.base_sueltas FROM public.inventario_lineas l JOIN public.inventario_espacios e ON e.id = l.espacio_id
             WHERE e.jornada_id = $1 AND l.producto_id = $2 LIMIT 1`,
            [espacio.jornada_id, producto.id]
        )).rows[0];
        const base = previa ? num(previa.base) : num(producto.existencia);
        const baseSueltas = previa ? num(previa.base_sueltas) : num(producto.sueltas);

        await pool.query(
            `INSERT INTO public.inventario_lineas (espacio_id, producto_id, cantidad, sueltas, base, base_sueltas, contado_por)
             VALUES ($1, $2, $3, $4, $5, $6, $7)
             ON CONFLICT (espacio_id, producto_id) DO UPDATE SET cantidad = $3, sueltas = $4, contado_por = $7, contado_at = NOW()`,
            [espacio.id, producto.id, redondear(cantidad), redondear(sueltas), base, baseSueltas, quien(req)]
        );
        res.json({ ok: true, antes: base, antesSueltas: baseSueltas });
    });

    ruta("delete", "/inventario-guiado/espacios/:id/productos/:productoId", PERMISOS.VER_INVENTARIO, async (req, res, negocioId) => {
        const espacio = await espacioDe(pool, negocioId, req.params.id);
        if (!espacio) return fallo(res, 404, "Ese espacio ya no está.");
        await pool.query(`DELETE FROM public.inventario_lineas WHERE espacio_id = $1 AND producto_id = $2`, [espacio.id, entero(req.params.productoId)]);
        res.json({ ok: true });
    });

    const SUMA = `SELECT l.producto_id, SUM(l.cantidad) AS contado, SUM(l.sueltas) AS sueltas, MIN(l.base) AS base, MIN(l.base_sueltas) AS base_sueltas
                  FROM public.inventario_lineas l JOIN public.inventario_espacios e ON e.id = l.espacio_id WHERE e.jornada_id = $1 GROUP BY l.producto_id`;

    ruta("get", "/inventario-guiado/revision", PERMISOS.MODIFICAR_INVENTARIO, async (req, res, negocioId) => {
        const jornada = await abierta(pool, negocioId);
        if (!jornada) return fallo(res, 409, "Ese inventario ya se cerró.");
        const filas = (await pool.query(
            `SELECT s.producto_id AS "productoId", p.nombre, s.contado::float, s.sueltas::float, s.base::float AS antes, s.base_sueltas::float AS "antesSueltas"
             FROM (${SUMA}) s JOIN public.productos p ON p.id = s.producto_id
             ORDER BY ABS(s.contado - s.base) DESC, p.nombre`,
            [jornada.id]
        )).rows;
        res.json({ ok: true, filas });
    });

    ruta("post", "/inventario-guiado/aplicar", PERMISOS.MODIFICAR_INVENTARIO, async (req, res, negocioId) => {
        const cliente = await pool.connect();
        try {
            await cliente.query("BEGIN");
            const jornada = (await cliente.query(`SELECT id FROM public.inventario_jornadas WHERE negocio_id = $1 AND estado = 'abierta' FOR UPDATE`, [negocioId])).rows[0];
            if (!jornada) { await cliente.query("ROLLBACK"); return fallo(res, 409, "Ese inventario ya se cerró."); }

            const filas = (await cliente.query(`${SUMA} ORDER BY l.producto_id`, [jornada.id])).rows;
            let aplicados = 0;

            for (const f of filas) {
                const p = (await cliente.query(
                    `SELECT id, nombre, codigo, stock + COALESCE(stock_resto, 0) AS existencia, COALESCE(piezas_sueltas_stock, 0) AS sueltas
                     FROM public.productos WHERE id = $1 AND negocio_id = $2 FOR UPDATE`,
                    [f.producto_id, negocioId]
                )).rows[0];
                if (!p) continue;

                const dif = redondear(num(f.contado) - num(f.base));
                const difSueltas = redondear(num(f.sueltas) - num(f.base_sueltas));
                if (!dif && !difSueltas) continue;

                const nuevo = Math.max(0, redondear(num(p.existencia) + dif));
                const nuevoSueltas = Math.max(0, redondear(num(p.sueltas) + difSueltas));
                await cliente.query(
                    `UPDATE public.productos SET stock = FLOOR($3::numeric)::int, stock_resto = $3::numeric - FLOOR($3::numeric),
                            piezas_sueltas_stock = CASE WHEN $4::boolean THEN ROUND($5::numeric)::int ELSE piezas_sueltas_stock END
                     WHERE id = $1 AND negocio_id = $2`,
                    [p.id, negocioId, nuevo, difSueltas !== 0, nuevoSueltas]
                );
                await cliente.query(
                    `INSERT INTO public.ajustes_inventario (negocio_id, producto_id, producto_nombre, codigo, tipo, cantidad, stock_anterior, stock_nuevo, motivo, referencia, usuario_nombre, fecha_ajuste)
                     VALUES ($1,$2,$3,$4,'conteo',$5,$6,$7,'Inventario',$8,$9,CURRENT_DATE)`,
                    [negocioId, p.id, p.nombre, p.codigo || "", Math.abs(dif || difSueltas), dif ? num(p.existencia) : num(p.sueltas), dif ? nuevo : nuevoSueltas, `Inventario #${jornada.id}${dif ? "" : " (piezas sueltas)"}`, quien(req)]
                );
                aplicados++;
            }

            await cliente.query(`UPDATE public.inventario_jornadas SET estado = 'aplicada', cerrado_at = NOW() WHERE id = $1`, [jornada.id]);
            await cliente.query("COMMIT");
            res.json({ ok: true, aplicados, contados: filas.length });
        } catch (error) {
            await cliente.query("ROLLBACK").catch(() => {});
            throw error;
        } finally {
            cliente.release();
        }
    });

    ruta("post", "/inventario-guiado/cancelar", PERMISOS.MODIFICAR_INVENTARIO, async (req, res, negocioId) => {
        await pool.query(`UPDATE public.inventario_jornadas SET estado = 'cancelada', cerrado_at = NOW() WHERE negocio_id = $1 AND estado = 'abierta'`, [negocioId]);
        res.json({ ok: true });
    });
};
