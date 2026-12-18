const { DEFAULT_NEGOCIO_SLUG } = require("./tenant");
const { responderError } = require("./error-utils");
const { requerirFuncionPlan } = require("./plan-enforcement");
const { PERMISOS, requerirPermiso } = require("./rbac");
const { registrarLoteDeRecepcion } = require("./lotes-recepcion");
const { limpiarFecha, guardarPagoRecepcion } = require("./pago-recepcion");

module.exports = (app, pool, normalizarCodigo, requerirAccesoNegocio) => {
    const requerirPedidosProveedor = requerirFuncionPlan(
        "pedidos.estadisticas",
        "El modulo de Pedidos a proveedor esta disponible desde el plan Plus."
    );
    let listo = false;

    const n = valor => {
        const numero = Number(valor);
        return Number.isFinite(numero) ? numero : 0;
    };

    // Resuelve el negocio a partir del token ya verificado por
    // requerirAccesoNegocio (server.js) -- ya no confia en un slug sin
    // autenticar. Misma forma de retorno que antes (id/slug/nombre/...).
    async function negocioActual(req) {
        const negocioId = req.negocioDispositivo?.negocio_id ?? req.negocioAutenticado?.negocio_id;

        if (!negocioId) {
            const error = new Error("Este equipo no esta vinculado a ningun negocio");
            error.httpStatus = 401;
            throw error;
        }

        const resultado = await pool.query(
            `SELECT id, slug, nombre, giro, estado, plan FROM public.negocios WHERE id = $1 LIMIT 1`,
            [negocioId]
        );

        if (resultado.rows.length === 0) {
            const error = new Error("Negocio no encontrado");
            error.httpStatus = 404;
            throw error;
        }

        return resultado.rows[0];
    }

    async function asegurar() {
        if (listo) return;

        await pool.query(`
            CREATE TABLE IF NOT EXISTS public.pedidos_proveedor (
                id SERIAL PRIMARY KEY,
                negocio_id INTEGER REFERENCES public.negocios(id),
                proveedor TEXT NOT NULL DEFAULT '',
                estado TEXT NOT NULL DEFAULT 'borrador'
                    CHECK (estado IN ('borrador','enviado','parcial','recibido','cancelado')),
                notas TEXT NOT NULL DEFAULT '',
                total_estimado NUMERIC(12,2) NOT NULL DEFAULT 0,
                created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )
        `);

        await pool.query(`
            CREATE TABLE IF NOT EXISTS public.pedidos_proveedor_items (
                id SERIAL PRIMARY KEY,
                negocio_id INTEGER REFERENCES public.negocios(id),
                pedido_id INTEGER NOT NULL
                    REFERENCES public.pedidos_proveedor(id)
                    ON DELETE CASCADE,
                producto_id INTEGER REFERENCES public.productos(id) ON DELETE SET NULL,
                codigo TEXT NOT NULL DEFAULT '',
                nombre TEXT NOT NULL,
                proveedor TEXT NOT NULL DEFAULT '',
                cantidad NUMERIC(12,3) NOT NULL DEFAULT 0,
                recibido NUMERIC(12,3) NOT NULL DEFAULT 0,
                costo NUMERIC(12,2) NOT NULL DEFAULT 0,
                unidad TEXT NOT NULL DEFAULT 'pieza',
                notas TEXT NOT NULL DEFAULT ''
            )
        `);

        await pool.query(`
            CREATE TABLE IF NOT EXISTS public.recepciones_mercancia (
                id SERIAL PRIMARY KEY,
                negocio_id INTEGER REFERENCES public.negocios(id),
                pedido_id INTEGER REFERENCES public.pedidos_proveedor(id) ON DELETE SET NULL,
                proveedor TEXT NOT NULL DEFAULT '',
                referencia TEXT NOT NULL DEFAULT '',
                notas TEXT NOT NULL DEFAULT '',
                total NUMERIC(12,2) NOT NULL DEFAULT 0,
                created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )
        `);

        await pool.query(`
            CREATE TABLE IF NOT EXISTS public.recepciones_mercancia_items (
                id SERIAL PRIMARY KEY,
                negocio_id INTEGER REFERENCES public.negocios(id),
                recepcion_id INTEGER NOT NULL
                    REFERENCES public.recepciones_mercancia(id)
                    ON DELETE CASCADE,
                pedido_item_id INTEGER REFERENCES public.pedidos_proveedor_items(id) ON DELETE SET NULL,
                producto_id INTEGER REFERENCES public.productos(id) ON DELETE SET NULL,
                codigo TEXT NOT NULL DEFAULT '',
                nombre TEXT NOT NULL,
                cantidad NUMERIC(12,3) NOT NULL,
                costo NUMERIC(12,2) NOT NULL DEFAULT 0
            )
        `);

        await pool.query(`
            CREATE TABLE IF NOT EXISTS public.ajustes_inventario (
                id SERIAL PRIMARY KEY,
                negocio_id INTEGER REFERENCES public.negocios(id),
                producto_id INTEGER REFERENCES public.productos(id) ON DELETE SET NULL,
                producto_nombre TEXT NOT NULL,
                codigo TEXT NOT NULL DEFAULT '',
                tipo TEXT NOT NULL CHECK (tipo IN ('entrada','salida','conteo')),
                cantidad NUMERIC(12,3) NOT NULL,
                stock_anterior NUMERIC(12,3) NOT NULL DEFAULT 0,
                stock_nuevo NUMERIC(12,3) NOT NULL DEFAULT 0,
                motivo TEXT NOT NULL DEFAULT '',
                referencia TEXT NOT NULL DEFAULT '',
                usuario_nombre TEXT NOT NULL DEFAULT '',
                fecha_ajuste DATE NOT NULL DEFAULT CURRENT_DATE,
                created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )
        `);

        await pool.query(`
            ALTER TABLE public.ajustes_inventario
            ADD COLUMN IF NOT EXISTS usuario_nombre TEXT NOT NULL DEFAULT ''
        `);

        await pool.query(`
            ALTER TABLE public.ajustes_inventario
            ADD COLUMN IF NOT EXISTS fecha_ajuste DATE NOT NULL DEFAULT CURRENT_DATE
        `);

        const tablas = [
            "pedidos_proveedor",
            "pedidos_proveedor_items",
            "recepciones_mercancia",
            "recepciones_mercancia_items",
            "ajustes_inventario"
        ];

        for (const tabla of tablas) {
            await pool.query(`
                ALTER TABLE public.${tabla}
                ADD COLUMN IF NOT EXISTS negocio_id INTEGER REFERENCES public.negocios(id)
            `);
        }

        await pool.query(
            `
            UPDATE public.pedidos_proveedor
            SET negocio_id = (SELECT id FROM public.negocios WHERE slug = $1)
            WHERE negocio_id IS NULL
            `,
            [DEFAULT_NEGOCIO_SLUG]
        );

        await pool.query(`
            UPDATE public.pedidos_proveedor_items i
            SET negocio_id = p.negocio_id
            FROM public.pedidos_proveedor p
            WHERE i.pedido_id = p.id
            AND i.negocio_id IS NULL
        `);

        await pool.query(
            `
            UPDATE public.recepciones_mercancia
            SET negocio_id = (SELECT id FROM public.negocios WHERE slug = $1)
            WHERE negocio_id IS NULL
            `,
            [DEFAULT_NEGOCIO_SLUG]
        );

        await pool.query(`
            UPDATE public.recepciones_mercancia_items i
            SET negocio_id = r.negocio_id
            FROM public.recepciones_mercancia r
            WHERE i.recepcion_id = r.id
            AND i.negocio_id IS NULL
        `);

        await pool.query(
            `
            UPDATE public.ajustes_inventario
            SET negocio_id = (SELECT id FROM public.negocios WHERE slug = $1)
            WHERE negocio_id IS NULL
            `,
            [DEFAULT_NEGOCIO_SLUG]
        );

        listo = true;
    }

    function estado(items) {
        if (items.length && items.every(item => n(item.recibido) >= n(item.cantidad))) {
            return "recibido";
        }

        return items.some(item => n(item.recibido) > 0)
            ? "parcial"
            : "enviado";
    }

    app.get("/pedidos-proveedor", requerirAccesoNegocio, requerirPedidosProveedor, async (req, res) => {
        try {
            await asegurar();
            const negocio = await negocioActual(req);

            const resultado = await pool.query(`
                SELECT
                    p.*,
                    COUNT(i.id) AS partidas,
                    COALESCE(SUM(i.cantidad), 0) AS piezas,
                    COALESCE(SUM(i.recibido), 0) AS recibido
                FROM public.pedidos_proveedor p
                LEFT JOIN public.pedidos_proveedor_items i
                    ON i.pedido_id = p.id
                    AND i.negocio_id = p.negocio_id
                WHERE p.negocio_id = $1
                GROUP BY p.id
                ORDER BY p.created_at DESC
            `, [negocio.id]);

            res.json({ pedidos: resultado.rows });
        } catch (error) {
            responderError(res, error);
        }
    });

    app.get("/pedidos-proveedor/:id", requerirAccesoNegocio, requerirPedidosProveedor, async (req, res) => {
        try {
            await asegurar();
            const negocio = await negocioActual(req);

            const pedido = await pool.query(`
                SELECT *
                FROM public.pedidos_proveedor
                WHERE id = $1
                AND negocio_id = $2
            `, [req.params.id, negocio.id]);

            if (!pedido.rows.length) {
                res.status(404).json({ error: "Pedido no encontrado" });
                return;
            }

            const items = await pool.query(`
                SELECT *
                FROM public.pedidos_proveedor_items
                WHERE pedido_id = $1
                AND negocio_id = $2
                ORDER BY id ASC
            `, [req.params.id, negocio.id]);

            res.json({
                pedido: pedido.rows[0],
                items: items.rows
            });
        } catch (error) {
            responderError(res, error);
        }
    });

    app.post("/pedidos-proveedor", requerirAccesoNegocio, requerirPedidosProveedor, async (req, res) => {
        const { proveedor, estado: estadoPedido, notas, items } = req.body;

        if (!Array.isArray(items) || !items.length) {
            res.status(400).json({ error: "Agrega al menos una partida" });
            return;
        }

        const client = await pool.connect();

        try {
            await asegurar();
            const negocio = await negocioActual(req);
            await client.query("BEGIN");

            const total = items.reduce(
                (suma, item) => suma + n(item.cantidad) * n(item.costo),
                0
            );

            const pedido = await client.query(`
                INSERT INTO public.pedidos_proveedor
                    (negocio_id, proveedor, estado, notas, total_estimado)
                VALUES ($1, $2, $3, $4, $5)
                RETURNING *
            `, [
                negocio.id,
                proveedor || items[0]?.proveedor || "",
                estadoPedido || "enviado",
                notas || "",
                total
            ]);

            for (const item of items) {
                await client.query(`
                    INSERT INTO public.pedidos_proveedor_items
                        (negocio_id, pedido_id, producto_id, codigo, nombre, proveedor, cantidad, costo, unidad, notas)
                    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
                `, [
                    negocio.id,
                    pedido.rows[0].id,
                    item.productoId || item.producto_id || null,
                    normalizarCodigo(item.codigo) || item.codigo || "",
                    item.nombre,
                    item.proveedor || proveedor || "",
                    n(item.cantidad),
                    n(item.costo),
                    item.unidad || "pieza",
                    item.notas || ""
                ]);
            }

            await client.query("COMMIT");

            // Abarrotes: un pedido enviado con un producto encargado deja ese encargo "en proceso de resurtido". Nunca tumba el pedido.
            if ((estadoPedido || "enviado") === "enviado") {
                try { await require("./encargos-abarrotes").marcarResurtiendoPorPedido(pool, negocio.id, items.map(item => item.productoId || item.producto_id)); }
                catch (errorEncargos) { console.warn("[encargos] No se pudo actualizar por el pedido", errorEncargos.message); }
            }

            res.json({ pedido: pedido.rows[0] });
        } catch (error) {
            await client.query("ROLLBACK");
            responderError(res, error);
        } finally {
            client.release();
        }
    });

    app.post("/pedidos-proveedor/:id/recepciones", requerirAccesoNegocio, requerirPedidosProveedor, async (req, res) => {
        const { proveedor, referencia, notas, items } = req.body;

        if (!Array.isArray(items) || !items.length) {
            res.status(400).json({ error: "Agrega partidas recibidas" });
            return;
        }

        const client = await pool.connect();

        try {
            await asegurar();
            const negocio = await negocioActual(req);
            await client.query("BEGIN");

            const pedidoExiste = await client.query(`
                SELECT id
                FROM public.pedidos_proveedor
                WHERE id = $1
                AND negocio_id = $2
                FOR UPDATE
            `, [req.params.id, negocio.id]);

            if (!pedidoExiste.rows.length) {
                await client.query("ROLLBACK");
                res.status(404).json({ error: "Pedido no encontrado" });
                return;
            }

            const total = items.reduce(
                (suma, item) => suma + n(item.cantidad) * n(item.costo),
                0
            );

            const recepcion = await client.query(`
                INSERT INTO public.recepciones_mercancia
                    (negocio_id, pedido_id, proveedor, referencia, notas, total)
                VALUES ($1,$2,$3,$4,$5,$6)
                RETURNING *
            `, [
                negocio.id,
                req.params.id,
                proveedor || "",
                referencia || "",
                notas || "",
                total
            ]);

            for (const item of items) {
                const cantidad = n(item.cantidad);
                const costo = n(item.costo);
                const productoId = item.productoId || item.producto_id || null;
                const itemId = item.pedidoItemId || item.pedido_item_id || null;

                if (productoId && cantidad > 0) {
                    // NULLIF($2, 0) con el 0 sin tipo: Postgres decide el
                    // tipo de $2 localmente dentro del NULLIF (entero, por
                    // el literal), antes de que el COALESCE de afuera vea
                    // que en realidad va a una columna numeric -- un costo
                    // con centavos (la inmensa mayoria de los reales) tronaba
                    // "invalid input syntax for type integer". Encontrado
                    // real via Fase 7 (descuento por tramo, que sí produce
                    // decimales) pero el bug ya afectaba cualquier costo con
                    // centavos desde antes, en produccion.
                    await client.query(`
                        UPDATE public.productos
                        SET
                            stock = stock + $1,
                            precio_distribuidor = COALESCE(NULLIF($2, 0::numeric), precio_distribuidor)
                        WHERE id = $3
                        AND negocio_id = $4
                    `, [cantidad, costo, productoId, negocio.id]);

                    // Perecederos: la entrada abre su lote con la fecha que le toca.
                    await registrarLoteDeRecepcion(client, { negocioId: negocio.id, productoId, cantidad });
                }

                await client.query(`
                    INSERT INTO public.recepciones_mercancia_items
                        (negocio_id, recepcion_id, pedido_item_id, producto_id, codigo, nombre, cantidad, costo)
                    VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
                `, [
                    negocio.id,
                    recepcion.rows[0].id,
                    itemId,
                    productoId,
                    normalizarCodigo(item.codigo) || item.codigo || "",
                    item.nombre,
                    cantidad,
                    costo
                ]);

                if (itemId) {
                    await client.query(`
                        UPDATE public.pedidos_proveedor_items
                        SET recibido = recibido + $1
                        WHERE id = $2
                        AND negocio_id = $3
                    `, [cantidad, itemId, negocio.id]);
                }
            }

            const partidas = await client.query(`
                SELECT cantidad, recibido
                FROM public.pedidos_proveedor_items
                WHERE pedido_id = $1
                AND negocio_id = $2
            `, [req.params.id, negocio.id]);

            await client.query(`
                UPDATE public.pedidos_proveedor
                SET estado = $1, updated_at = NOW()
                WHERE id = $2
                AND negocio_id = $3
            `, [estado(partidas.rows), req.params.id, negocio.id]);

            await client.query("COMMIT");

            try { await require("./encargos-abarrotes").avanzarPorRecepcion(pool, negocio.id, items.map(item => item.productoId || item.producto_id)); }
            catch (errorEncargos) { console.warn("[encargos] No se pudo actualizar por la recepcion", errorEncargos.message); }

            res.json({ recepcion: recepcion.rows[0] });
        } catch (error) {
            await client.query("ROLLBACK");
            responderError(res, error);
        } finally {
            client.release();
        }
    });

    // Historial de recepciones "libres" -- la pantalla de Recepcion
    // (ferretero-flow.js, subir una factura XML/CSV suelta, sin pedido
    // a proveedor de por medio) aplicaba el stock directo con PUT/POST
    // a productos y nunca dejaba ningun registro de que se recibio.
    // Este endpoint SOLO guarda el historial -- el stock ya se aplico
    // en las peticiones a /editar-producto y /agregar-producto que el
    // cliente manda antes de llamar aqui, asi que aqui no se vuelve a
    // tocar productos (evita duplicar el aumento de stock). Reusa las
    // mismas tablas que ya llena la recepcion ligada a un pedido, solo
    // que con pedido_id = NULL (ya era nullable en el esquema).
    app.post("/recepciones-mercancia", requerirAccesoNegocio, requerirPermiso(PERMISOS.MODIFICAR_INVENTARIO), async (req, res) => {
        const { proveedor, referencia, notas, fechaDocumento, tipoDocumento, items } = req.body;

        if (!Array.isArray(items) || !items.length) {
            res.status(400).json({ error: "Sin conceptos que registrar" });
            return;
        }

        const client = await pool.connect();

        try {
            await asegurar();
            const negocio = await negocioActual(req);
            await client.query("BEGIN");

            const total = items.reduce(
                (suma, item) => suma + n(item.cantidad) * n(item.costo),
                0
            );

            const recepcion = await client.query(`
                INSERT INTO public.recepciones_mercancia
                    (negocio_id, pedido_id, proveedor, referencia, notas, total, fecha_documento, tipo_documento)
                VALUES ($1, NULL, $2, $3, $4, $5, $6, $7)
                RETURNING *
            `, [
                negocio.id,
                proveedor || "",
                referencia || "",
                notas || "",
                total,
                fechaDocumento || null,
                tipoDocumento || ""
            ]);

            for (const item of items) {
                await client.query(`
                    INSERT INTO public.recepciones_mercancia_items
                        (negocio_id, recepcion_id, producto_id, codigo, nombre, cantidad, costo)
                    VALUES ($1,$2,$3,$4,$5,$6,$7)
                `, [
                    negocio.id,
                    recepcion.rows[0].id,
                    item.productoId || item.producto_id || null,
                    normalizarCodigo(item.codigo) || item.codigo || "",
                    item.nombre || item.descripcion || "",
                    n(item.cantidad),
                    n(item.costo)
                ]);

                await registrarLoteDeRecepcion(client, { negocioId: negocio.id, productoId: item.productoId || item.producto_id, cantidad: n(item.cantidad) });
            }

            await client.query("COMMIT");
            res.status(201).json({ ok: true, recepcion: recepcion.rows[0] });
        } catch (error) {
            await client.query("ROLLBACK");
            responderError(res, error);
        } finally {
            client.release();
        }
    });

    // Recepcion rapida (celular, plan "celular como plan B"): a diferencia de
    // POST /recepciones-mercancia -- que solo guarda el historial porque el
    // escritorio ya aplico el stock con PUT /editar-producto -- esta SI aplica
    // el stock, y lo hace aqui adentro, en la misma transaccion que el
    // historial y el ajuste de inventario: si algo falla no queda stock
    // sumado sin recepcion ni recepcion sin stock. Suma con el stock
    // bloqueado (FOR UPDATE) en vez de que el celular lea-y-escriba un
    // numero que pudo cambiar mientras tanto (alguien vendiendo).
    app.post("/recepciones-mercancia/rapida", requerirAccesoNegocio, requerirPermiso(PERMISOS.MODIFICAR_INVENTARIO), async (req, res) => {
        const { proveedor, referencia, notas, usuarioNombre, idempotencyKey, items, sinFactura, pago } = req.body || {};
        // Recibir contra un pedido (abarrotes): la recepcion queda ligada al pedido y le suma lo recibido a cada producto.
        const pedidoLigado = Number(req.body?.pedidoId) > 0 ? Number(req.body.pedidoId) : null;

        if (!Array.isArray(items) || items.length === 0 || items.length > 200) {
            res.status(400).json({ ok: false, error: "Agrega al menos un producto (maximo 200)." });
            return;
        }

        // Una misma mercancia escaneada dos veces es una sola linea: se suman
        // las cantidades. Se ordena por id para bloquear siempre en el mismo
        // orden y no provocar interbloqueos entre dos recepciones a la vez.
        const lineasPorProducto = new Map();

        for (const item of items) {
            const productoId = Number(item?.productoId);
            const cantidad = n(item?.cantidad);
            const costo = n(item?.costo);
            // Fecha de caducidad de lo que llego (opcional): abre el lote con esa fecha en vez de calcularla con la vida util.
            const caducidad = limpiarFecha(item?.caducidad);

            if (!Number.isInteger(productoId) || productoId <= 0 || !(cantidad > 0) || cantidad > 1000000 || costo < 0) {
                res.status(400).json({ ok: false, error: "Hay una linea con producto, cantidad o costo invalido." });
                return;
            }

            const actual = lineasPorProducto.get(productoId) || { productoId, cantidad: 0, costo: 0, valor: 0, conCosto: 0, caducidad: null };
            actual.cantidad += cantidad;
            // Si el mismo producto llega en dos lineas con costos distintos, el costo es el promedio ponderado y el total suma cada linea.
            if (costo > 0) {
                actual.valor += cantidad * costo;
                actual.conCosto += cantidad;
                actual.costo = Math.round((actual.valor / actual.conCosto) * 100) / 100;
            }
            if (caducidad) actual.caducidad = caducidad;
            lineasPorProducto.set(productoId, actual);
        }

        const lineas = Array.from(lineasPorProducto.values()).sort((a, b) => a.productoId - b.productoId);
        const llave = String(idempotencyKey || "").trim().slice(0, 100) || null;
        const referenciaLimpia = String(referencia || "").trim().slice(0, 120);
        const usuario = String(usuarioNombre || "").trim().slice(0, 120);

        const client = await pool.connect();

        try {
            await asegurar();
            const negocio = await negocioActual(req);
            await client.query("BEGIN");

            if (llave) {
                const previa = await client.query(
                    `SELECT * FROM public.recepciones_mercancia WHERE negocio_id = $1 AND idempotency_key = $2`,
                    [negocio.id, llave]
                );

                if (previa.rows.length) {
                    await client.query("ROLLBACK");
                    res.json({ ok: true, repetida: true, recepcion: previa.rows[0] });
                    return;
                }
            }

            if (pedidoLigado) {
                const pedido = await client.query(
                    `SELECT id, estado FROM public.pedidos_proveedor WHERE id = $1 AND negocio_id = $2 FOR UPDATE`,
                    [pedidoLigado, negocio.id]
                );

                if (!pedido.rows.length || pedido.rows[0].estado === "cancelado") {
                    await client.query("ROLLBACK");
                    res.status(404).json({ ok: false, error: "Ese pedido ya no existe o esta cancelado." });
                    return;
                }
            }

            const aplicadas = [];
            const avisosCosto = [];
            let total = 0;

            for (const linea of lineas) {
                const producto = await client.query(`
                    SELECT id, nombre, codigo, stock, stock_resto, precio, precio_publico
                    FROM public.productos
                    WHERE id = $1 AND negocio_id = $2
                    FOR UPDATE
                `, [linea.productoId, negocio.id]);

                if (!producto.rows.length) {
                    await client.query("ROLLBACK");
                    res.status(404).json({ ok: false, error: `El producto ${linea.productoId} ya no existe.` });
                    return;
                }

                const fila = producto.rows[0];
                // La existencia real es stock (entero) + stock_resto (la fraccion): asi caben los kilos con decimales.
                const stockAnterior = n(fila.stock) + n(fila.stock_resto);
                const stockNuevo = Math.round((stockAnterior + linea.cantidad) * 1000) / 1000;

                // El costo solo se actualiza si esta recepcion trae uno
                // (> 0): recibir sin saber el costo no debe borrar el que ya
                // se tenia. Mismo criterio que Recepcion Inteligente.
                await client.query(`
                    UPDATE public.productos
                    SET stock = FLOOR($1::numeric)::int,
                        stock_resto = $1::numeric - FLOOR($1::numeric),
                        costo = COALESCE(NULLIF($2, 0::numeric), costo)
                    WHERE id = $3 AND negocio_id = $4
                `, [stockNuevo, linea.costo, fila.id, negocio.id]);

                await client.query(`
                    INSERT INTO public.ajustes_inventario
                        (negocio_id, producto_id, producto_nombre, codigo, tipo, cantidad, stock_anterior, stock_nuevo, motivo, referencia, usuario_nombre, fecha_ajuste)
                    VALUES ($1,$2,$3,$4,'entrada',$5,$6,$7,'Recepcion de mercancia (celular)',$8,$9,CURRENT_DATE)
                `, [
                    negocio.id, fila.id, fila.nombre, fila.codigo || "",
                    linea.cantidad, stockAnterior, stockNuevo, referenciaLimpia, usuario
                ]);

                await registrarLoteDeRecepcion(client, { negocioId: negocio.id, productoId: fila.id, cantidad: linea.cantidad, fechaCaducidad: linea.caducidad || null });

                total += linea.valor;
                const precioVenta = n(fila.precio_publico) > 0 ? n(fila.precio_publico) : n(fila.precio);
                if (linea.costo > 0 && precioVenta > 0 && linea.costo > precioVenta) avisosCosto.push({ id: fila.id, nombre: fila.nombre, costo: linea.costo, precio: precioVenta });
                aplicadas.push({ ...linea, nombre: fila.nombre, codigo: fila.codigo || "", stockNuevo });
            }

            // Proveedor marcado "no da factura": no hay factura que esperar, asi que la recepcion queda cerrada (conciliada) de una vez.
            let proveedorNoDaFactura = false;

            if (sinFactura === true && String(proveedor || "").trim()) {
                const marca = await client.query(
                    `SELECT 1 FROM public.proveedores WHERE negocio_id = $1 AND activo = true AND no_da_factura = true AND LOWER(nombre) = LOWER($2) LIMIT 1`,
                    [negocio.id, String(proveedor).trim().slice(0, 160)]
                );
                proveedorNoDaFactura = marca.rows.length > 0;
            }

            const recepcion = await client.query(`
                INSERT INTO public.recepciones_mercancia
                    (negocio_id, pedido_id, proveedor, referencia, notas, total, tipo_documento, idempotency_key, estado)
                VALUES ($1, $8, $2, $3, $4, $5, 'Recepcion rapida (celular)', $6, $7)
                RETURNING *
            `, [
                negocio.id,
                String(proveedor || "").trim().slice(0, 160),
                referenciaLimpia,
                String(notas || "").trim().slice(0, 500),
                total,
                llave,
                // "Sin factura": cuando llegue su factura por correo, Recepcion Inteligente la compara con esto y no suma dos veces.
                (sinFactura === true && String(proveedor || "").trim() && !proveedorNoDaFactura) ? "recibido_sin_factura" : "conciliado",
                pedidoLigado
            ]);

            for (const aplicada of aplicadas) {
                await client.query(`
                    INSERT INTO public.recepciones_mercancia_items
                        (negocio_id, recepcion_id, producto_id, codigo, nombre, cantidad, costo)
                    VALUES ($1,$2,$3,$4,$5,$6,$7)
                `, [negocio.id, recepcion.rows[0].id, aplicada.productoId, aplicada.codigo, aplicada.nombre, aplicada.cantidad, aplicada.costo]);
            }

            // Contra un pedido: lo recibido de cada producto se reparte entre sus renglones del pedido (primero lo que falta) y el pedido cambia de estado.
            let pedidoEstado = null;

            if (pedidoLigado) {
                const renglones = await client.query(
                    `SELECT id, producto_id, cantidad, recibido FROM public.pedidos_proveedor_items WHERE pedido_id = $1 AND negocio_id = $2 ORDER BY id`,
                    [pedidoLigado, negocio.id]
                );

                for (const aplicada of aplicadas) {
                    const suyos = renglones.rows.filter(r => Number(r.producto_id) === aplicada.productoId);
                    let resto = aplicada.cantidad;

                    for (let i = 0; i < suyos.length && resto > 0; i++) {
                        const ultimo = i === suyos.length - 1;
                        const falta = Math.max(0, n(suyos[i].cantidad) - n(suyos[i].recibido));
                        const parte = ultimo ? resto : Math.min(falta, resto);

                        if (parte <= 0) continue;

                        await client.query(`UPDATE public.pedidos_proveedor_items SET recibido = recibido + $1 WHERE id = $2 AND negocio_id = $3`, [parte, suyos[i].id, negocio.id]);
                        suyos[i].recibido = n(suyos[i].recibido) + parte;
                        resto -= parte;
                    }
                }

                pedidoEstado = estado(renglones.rows);
                await client.query(`UPDATE public.pedidos_proveedor SET estado = $1, updated_at = NOW() WHERE id = $2 AND negocio_id = $3`, [pedidoEstado, pedidoLigado, negocio.id]);
            }

            // Pago al repartidor (opcional): queda anotado en la recepcion; si no se pudo, la recepcion sigue y se avisa.
            const pagoGuardado = pago ? await guardarPagoRecepcion(client, { negocioId: negocio.id, recepcionId: recepcion.rows[0].id, pago }) : null;

            await client.query("COMMIT");

            // Abarrotes: si lo que llego completa un encargo, pasa a "listo para entregar" y se avisa. Nunca tumba la recepcion.
            try { await require("./encargos-abarrotes").avanzarPorRecepcion(pool, negocio.id, aplicadas.map(a => a.productoId)); }
            catch (errorEncargos) { console.warn("[encargos] No se pudo actualizar por la recepcion", errorEncargos.message); }

            res.status(201).json({
                ok: true,
                pagoGuardado,
                pedidoEstado,
                recepcion: recepcion.rows[0],
                avisosCosto,
                productos: aplicadas.map(a => ({ id: a.productoId, nombre: a.nombre, cantidad: a.cantidad, stockNuevo: a.stockNuevo }))
            });
        } catch (error) {
            await client.query("ROLLBACK").catch(() => {});

            // Dos peticiones a la vez con la misma llave: la segunda choca con
            // el indice unico -- no es un error, es la recepcion ya guardada.
            if (error.code === "23505" && llave) {
                const negocioId = req.negocioDispositivo?.negocio_id ?? req.negocioAutenticado?.negocio_id;
                const guardada = await pool.query(
                    `SELECT * FROM public.recepciones_mercancia WHERE negocio_id = $1 AND idempotency_key = $2 LIMIT 1`,
                    [negocioId, llave]
                );
                if (guardada.rows.length) {
                    res.json({ ok: true, repetida: true, recepcion: guardada.rows[0] });
                    return;
                }
            }

            responderError(res, error);
        } finally {
            client.release();
        }
    });

    app.get("/recepciones-mercancia", requerirAccesoNegocio, async (req, res) => {
        try {
            await asegurar();
            const negocio = await negocioActual(req);

            const resultado = await pool.query(`
                SELECT
                    r.*,
                    (SELECT COUNT(*) FROM public.recepciones_mercancia_items i WHERE i.recepcion_id = r.id) AS items_count
                FROM public.recepciones_mercancia r
                WHERE r.negocio_id = $1
                ORDER BY r.created_at DESC
                LIMIT 80
            `, [negocio.id]);

            res.json({ ok: true, recepciones: resultado.rows });
        } catch (error) {
            responderError(res, error);
        }
    });

    app.get("/recepciones-mercancia/:id", requerirAccesoNegocio, async (req, res) => {
        try {
            await asegurar();
            const negocio = await negocioActual(req);

            const recepcion = await pool.query(`
                SELECT * FROM public.recepciones_mercancia WHERE id = $1 AND negocio_id = $2
            `, [req.params.id, negocio.id]);

            if (!recepcion.rows.length) {
                res.status(404).json({ ok: false, error: "Recepcion no encontrada" });
                return;
            }

            const items = await pool.query(`
                SELECT i.*, COALESCE((SELECT SUM(d.cantidad) FROM public.devoluciones_proveedor_items d WHERE d.recepcion_item_id = i.id), 0) AS devuelto
                FROM public.recepciones_mercancia_items i
                WHERE i.recepcion_id = $1
                ORDER BY i.id ASC
            `, [req.params.id]).catch(async error => {
                // La tabla de devoluciones nace con la primera devolucion: antes de eso, el detalle sale como siempre.
                if (error.code !== "42P01") throw error;
                return pool.query(`SELECT *, 0 AS devuelto FROM public.recepciones_mercancia_items WHERE recepcion_id = $1 ORDER BY id ASC`, [req.params.id]);
            });

            let deuda = null;
            try { const d = await deudaDeRecepcion(pool, negocio.id, Number(req.params.id), false); if (d) deuda = { cuentaId: d.id, saldo: Number(d.saldo) }; } catch (e) { /* sin agenda: el detalle sale igual */ }

            res.json({ ok: true, recepcion: recepcion.rows[0], items: items.rows, deuda });
        } catch (error) {
            responderError(res, error);
        }
    });

    // La deuda que dejo una recepcion (agenda de pagos): cuentas_pagar con origen 'recepcion'. null si no hay o ya esta pagada.
    async function deudaDeRecepcion(db, negocioId, recepcionId, bloquear) {
        const existe = await db.query(`SELECT to_regclass('public.cuentas_pagar') AS t`);
        if (!existe.rows[0].t) return null;
        const r = await db.query(
            `SELECT id, monto_total, saldo, estado, notas FROM public.cuentas_pagar
             WHERE negocio_id = $1 AND origen_tipo = 'recepcion' AND origen_id = $2 AND estado IN ('pendiente','parcial') AND saldo > 0
             ORDER BY id DESC LIMIT 1${bloquear ? " FOR UPDATE" : ""}`,
            [negocioId, recepcionId]
        );
        return r.rows[0] || null;
    }

    // Devolucion al proveedor: se regresa mercancia que llego mal (danada, equivocada, de mas). Baja el inventario, deja el
    // movimiento en ajustes (por eso sale en el kardex del producto) y guarda la devolucion ligada a la recepcion.
    // Por defecto no toca pagos ni deudas (si ya se pago, el monto sirve para pedir la nota de credito); con bajarDeuda baja el saldo de la agenda.
    const MOTIVOS_DEVOLUCION = { danado: "Dañado", equivocado: "Producto equivocado", de_mas: "Llegó de más", otro: "Otro" };

    async function asegurarDevolucionesProveedor() {
        await pool.query(`
            CREATE TABLE IF NOT EXISTS public.devoluciones_proveedor (
                id SERIAL PRIMARY KEY,
                negocio_id INTEGER NOT NULL REFERENCES public.negocios(id) ON DELETE CASCADE,
                recepcion_id INTEGER NOT NULL REFERENCES public.recepciones_mercancia(id) ON DELETE CASCADE,
                proveedor TEXT NOT NULL DEFAULT '',
                motivo TEXT NOT NULL DEFAULT 'otro',
                nota TEXT NOT NULL DEFAULT '',
                total NUMERIC(12,2) NOT NULL DEFAULT 0,
                usuario_nombre TEXT NOT NULL DEFAULT '',
                created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )
        `);
        await pool.query(`ALTER TABLE public.devoluciones_proveedor ADD COLUMN IF NOT EXISTS deuda_bajada NUMERIC(12,2) NOT NULL DEFAULT 0`);
        await pool.query(`
            CREATE TABLE IF NOT EXISTS public.devoluciones_proveedor_items (
                id SERIAL PRIMARY KEY,
                devolucion_id INTEGER NOT NULL REFERENCES public.devoluciones_proveedor(id) ON DELETE CASCADE,
                recepcion_item_id INTEGER NOT NULL REFERENCES public.recepciones_mercancia_items(id) ON DELETE CASCADE,
                producto_id INTEGER REFERENCES public.productos(id) ON DELETE SET NULL,
                nombre TEXT NOT NULL,
                cantidad NUMERIC(12,3) NOT NULL,
                costo NUMERIC(12,2) NOT NULL DEFAULT 0
            )
        `);
    }

    app.post("/recepciones-mercancia/:id/devolucion", requerirAccesoNegocio, requerirPermiso(PERMISOS.MODIFICAR_INVENTARIO), async (req, res) => {
        const client = await pool.connect();

        try {
            await asegurar();
            await asegurarDevolucionesProveedor();
            const negocio = await negocioActual(req);
            const recepcionId = Number(req.params.id);
            const motivo = Object.prototype.hasOwnProperty.call(MOTIVOS_DEVOLUCION, req.body.motivo) ? req.body.motivo : "otro";
            const nota = String(req.body.nota || "").trim().slice(0, 300);
            const usuario = String(req.body.usuarioNombre || "").trim().slice(0, 120);
            const pedidas = new Map();

            for (const linea of Array.isArray(req.body.items) ? req.body.items : []) {
                const itemId = Number(linea?.itemId);
                const cantidad = Math.round(n(linea?.cantidad) * 1000) / 1000;
                if (!Number.isInteger(itemId) || !(cantidad > 0)) continue;
                pedidas.set(itemId, (pedidas.get(itemId) || 0) + cantidad);
            }

            if (!Number.isInteger(recepcionId) || !pedidas.size) {
                res.status(400).json({ ok: false, error: "Elige al menos un producto y cuántas piezas devuelves." });
                return;
            }

            await client.query("BEGIN");

            const recepcion = await client.query(
                `SELECT id, proveedor, referencia FROM public.recepciones_mercancia WHERE id = $1 AND negocio_id = $2 FOR UPDATE`,
                [recepcionId, negocio.id]
            );

            if (!recepcion.rows.length) {
                await client.query("ROLLBACK");
                res.status(404).json({ ok: false, error: "Recepcion no encontrada" });
                return;
            }

            const rechazar = async (mensaje) => {
                await client.query("ROLLBACK");
                res.status(400).json({ ok: false, error: mensaje });
            };

            const lineas = [];
            let total = 0;

            for (const [itemId, cantidad] of pedidas) {
                const item = await client.query(
                    `SELECT i.id, i.producto_id, i.nombre, i.cantidad, i.costo,
                            COALESCE((SELECT SUM(d.cantidad) FROM public.devoluciones_proveedor_items d WHERE d.recepcion_item_id = i.id), 0) AS devuelto
                     FROM public.recepciones_mercancia_items i
                     WHERE i.id = $1 AND i.recepcion_id = $2`,
                    [itemId, recepcionId]
                );

                if (!item.rows.length) return rechazar("Uno de los productos no es de esta recepcion.");

                const fila = item.rows[0];
                const disponible = Math.round((n(fila.cantidad) - n(fila.devuelto)) * 1000) / 1000;

                if (cantidad > disponible) {
                    return rechazar(`De ${fila.nombre} solo puedes devolver ${disponible} (llegaron ${n(fila.cantidad)}${n(fila.devuelto) > 0 ? `, ya devolviste ${n(fila.devuelto)}` : ""}).`);
                }
                if (!fila.producto_id) return rechazar(`${fila.nombre} ya no existe en tu inventario, no se puede devolver desde aqui.`);

                const producto = await client.query(
                    `SELECT id, nombre, codigo, stock, stock_resto FROM public.productos WHERE id = $1 AND negocio_id = $2 FOR UPDATE`,
                    [fila.producto_id, negocio.id]
                );

                if (!producto.rows.length) return rechazar(`${fila.nombre} ya no existe en tu inventario, no se puede devolver desde aqui.`);

                const p = producto.rows[0];
                const antes = n(p.stock) + n(p.stock_resto);
                const despues = Math.round((antes - cantidad) * 1000) / 1000;

                if (despues < 0) return rechazar(`De ${p.nombre} solo tienes ${antes} en inventario, no puedes devolver ${cantidad}.`);

                await client.query(
                    `UPDATE public.productos SET stock = FLOOR($1::numeric)::int, stock_resto = $1::numeric - FLOOR($1::numeric) WHERE id = $2 AND negocio_id = $3`,
                    [despues, p.id, negocio.id]
                );

                await client.query(
                    `INSERT INTO public.ajustes_inventario
                        (negocio_id, producto_id, producto_nombre, codigo, tipo, cantidad, stock_anterior, stock_nuevo, motivo, referencia, usuario_nombre, fecha_ajuste)
                     VALUES ($1,$2,$3,$4,'salida',$5,$6,$7,$8,$9,$10,CURRENT_DATE)`,
                    [negocio.id, p.id, p.nombre, p.codigo || "", cantidad, antes, despues,
                        `Devolución al proveedor: ${MOTIVOS_DEVOLUCION[motivo]}`, String(recepcion.rows[0].referencia || recepcion.rows[0].proveedor || "").slice(0, 120), usuario]
                );

                total += cantidad * n(fila.costo);
                lineas.push({ itemId, productoId: p.id, nombre: fila.nombre, cantidad, costo: n(fila.costo) });
            }

            total = Math.round(total * 100) / 100;

            const devolucion = await client.query(
                `INSERT INTO public.devoluciones_proveedor (negocio_id, recepcion_id, proveedor, motivo, nota, total, usuario_nombre)
                 VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
                [negocio.id, recepcionId, recepcion.rows[0].proveedor || "", motivo, nota, total, usuario]
            );

            for (const l of lineas) {
                await client.query(
                    `INSERT INTO public.devoluciones_proveedor_items (devolucion_id, recepcion_item_id, producto_id, nombre, cantidad, costo) VALUES ($1,$2,$3,$4,$5,$6)`,
                    [devolucion.rows[0].id, l.itemId, l.productoId, l.nombre, l.cantidad, l.costo]
                );
            }

            // Si lo pidieron, la devolucion baja lo que se le debe al proveedor por esta recepcion (agenda de pagos).
            // Solo baja hasta el saldo pendiente; lo que sobre (ya estaba pagado) se avisa como saldo a favor. Nunca cancela la cuenta.
            let deudaBajada = 0;
            let aFavor = 0;
            if (req.body && req.body.bajarDeuda === true) {
                const deuda = await deudaDeRecepcion(client, negocio.id, recepcionId, true);
                if (deuda) {
                    const saldo = n(deuda.saldo);
                    deudaBajada = Math.round(Math.min(total, saldo) * 100) / 100;
                    aFavor = Math.round((total - deudaBajada) * 100) / 100;
                    const nuevoSaldo = Math.round((saldo - deudaBajada) * 100) / 100;
                    const nuevoTotal = Math.max(Math.round((n(deuda.monto_total) - deudaBajada) * 100) / 100, 0);
                    const estado = nuevoSaldo <= 0 ? "pagada" : (nuevoSaldo < nuevoTotal ? "parcial" : "pendiente");
                    const renglon = `Devolución al proveedor -$${deudaBajada.toFixed(2)} (${new Date().toISOString().slice(0, 10)})`;
                    await client.query(
                        `UPDATE public.cuentas_pagar SET saldo = $1, monto_total = $2, estado = $3, notas = TRIM(BOTH E'\\n' FROM COALESCE(notas, '') || E'\\n' || $4::text), updated_at = NOW() WHERE id = $5 AND negocio_id = $6`,
                        [nuevoSaldo, nuevoTotal, estado, renglon, deuda.id, negocio.id]
                    );
                    await client.query(`UPDATE public.devoluciones_proveedor SET deuda_bajada = $1 WHERE id = $2`, [deudaBajada, devolucion.rows[0].id]);
                }
            }

            await client.query("COMMIT");
            res.json({ ok: true, devolucionId: devolucion.rows[0].id, total, piezas: lineas.reduce((a, l) => a + l.cantidad, 0), productos: lineas.length, deudaBajada, aFavor: deudaBajada > 0 || aFavor > 0 ? aFavor : 0 });
        } catch (error) {
            await client.query("ROLLBACK").catch(() => {});
            responderError(res, error);
        } finally {
            client.release();
        }
    });

    app.get("/ajustes-inventario", requerirAccesoNegocio, async (req, res) => {
        try {
            await asegurar();
            const negocio = await negocioActual(req);

            const resultado = await pool.query(`
                SELECT *
                FROM public.ajustes_inventario
                WHERE negocio_id = $1
                ORDER BY fecha_ajuste DESC, created_at DESC
                LIMIT 80
            `, [negocio.id]);

            res.json({ ajustes: resultado.rows });
        } catch (error) {
            responderError(res, error);
        }
    });

    app.post("/ajustes-inventario", requerirAccesoNegocio, requerirPermiso(PERMISOS.MODIFICAR_INVENTARIO), async (req, res) => {
        const { productoId, tipo, cantidad, motivo, referencia, usuarioNombre, fecha } = req.body;

        if (!productoId || !["entrada", "salida", "conteo"].includes(tipo)) {
            res.status(400).json({ error: "Producto y tipo requeridos" });
            return;
        }

        const cantidadAjuste = n(cantidad);
        const fechaAjuste = /^\d{4}-\d{2}-\d{2}$/.test(fecha || "")
            ? fecha
            : new Date().toISOString().slice(0, 10);
        const client = await pool.connect();

        try {
            await asegurar();
            const negocio = await negocioActual(req);
            await client.query("BEGIN");

            const producto = await client.query(`
                SELECT id, nombre, codigo, stock
                FROM public.productos
                WHERE id = $1
                AND negocio_id = $2
                FOR UPDATE
            `, [productoId, negocio.id]);

            if (!producto.rows.length) {
                await client.query("ROLLBACK");
                res.status(404).json({ error: "Producto no encontrado" });
                return;
            }

            const actual = n(producto.rows[0].stock);
            const nuevo =
                tipo === "entrada"
                    ? actual + cantidadAjuste
                    : tipo === "salida"
                        ? actual - cantidadAjuste
                        : cantidadAjuste;

            if (nuevo < 0) {
                await client.query("ROLLBACK");
                res.status(400).json({ error: "El ajuste deja stock negativo" });
                return;
            }

            await client.query(`
                UPDATE public.productos
                SET stock = $1
                WHERE id = $2
                AND negocio_id = $3
            `, [nuevo, productoId, negocio.id]);

            const ajuste = await client.query(`
                INSERT INTO public.ajustes_inventario
                    (negocio_id, producto_id, producto_nombre, codigo, tipo, cantidad, stock_anterior, stock_nuevo, motivo, referencia, usuario_nombre, fecha_ajuste)
                VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
                RETURNING *
            `, [
                negocio.id,
                productoId,
                producto.rows[0].nombre,
                producto.rows[0].codigo || "",
                tipo,
                cantidadAjuste,
                actual,
                nuevo,
                motivo || "",
                referencia || "",
                usuarioNombre || "",
                fechaAjuste
            ]);

            await client.query("COMMIT");
            res.json({ ajuste: ajuste.rows[0] });
        } catch (error) {
            await client.query("ROLLBACK");
            responderError(res, error);
        } finally {
            client.release();
        }
    });
};
