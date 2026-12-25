// Cotizaciones desde la caja: se guardan con folio, se mandan por WhatsApp con un enlace publico (/c/:token)
// y despues se pasan a venta. Usa las mismas tablas que los pedidos del celular (cotizaciones-server.js),
// asi que ambos salen en la misma lista.
const crypto = require("crypto");
const { responderError } = require("./error-utils");

const DOMINIO = "https://nexoposoficial.com";
const DIAS_VALIDOS = [3, 7, 15, 30];
const DIAS_POR_DEFECTO = 7;

let columnasListas = null;

function asegurarColumnas(pool) {
    if (!columnasListas) {
        columnasListas = pool.query(`
            ALTER TABLE public.cotizaciones_pendientes
                ADD COLUMN IF NOT EXISTS folio_numero INTEGER,
                ADD COLUMN IF NOT EXISTS token TEXT,
                ADD COLUMN IF NOT EXISTS vence_at TIMESTAMPTZ,
                ADD COLUMN IF NOT EXISTS cliente_id INTEGER,
                ADD COLUMN IF NOT EXISTS descuento_tipo TEXT,
                ADD COLUMN IF NOT EXISTS descuento_valor NUMERIC(12,2),
                ADD COLUMN IF NOT EXISTS descuento NUMERIC(12,2),
                ADD COLUMN IF NOT EXISTS vendida_at TIMESTAMPTZ,
                ADD COLUMN IF NOT EXISTS historial_id INTEGER;
            ALTER TABLE public.cotizaciones_pendientes_items
                ADD COLUMN IF NOT EXISTS modo_venta TEXT,
                ADD COLUMN IF NOT EXISTS unidad TEXT;
            CREATE UNIQUE INDEX IF NOT EXISTS idx_cotizaciones_token
                ON public.cotizaciones_pendientes (token) WHERE token IS NOT NULL;
        `).catch(error => {
            columnasListas = null;
            throw error;
        });
    }
    return columnasListas;
}

const redondear = valor => Math.round((Number(valor) + Number.EPSILON) * 100) / 100;
const folio = numero => `C-${String(numero || 0).padStart(4, "0")}`;
const nuevoToken = () => crypto.randomBytes(9).toString("base64url");

// Los pedidos que llegan del celular no traen folio, enlace ni vigencia: se les pone al listarlos.
async function completarFaltantes(client, negocioId) {
    await client.query("SELECT pg_advisory_xact_lock(hashtext('cotizaciones-folio'), $1)", [negocioId]);
    const faltan = await client.query(
        `SELECT id FROM public.cotizaciones_pendientes
          WHERE negocio_id = $1 AND (folio_numero IS NULL OR token IS NULL) ORDER BY id`,
        [negocioId]
    );

    for (const { id } of faltan.rows) {
        await client.query(
            `UPDATE public.cotizaciones_pendientes
                SET folio_numero = COALESCE(folio_numero, (SELECT COALESCE(MAX(folio_numero), 0) + 1 FROM public.cotizaciones_pendientes WHERE negocio_id = $2)),
                    token = COALESCE(token, $3),
                    vence_at = COALESCE(vence_at, created_at + make_interval(days => $4))
              WHERE id = $1`,
            [id, negocioId, nuevoToken(), DIAS_POR_DEFECTO]
        );
    }
}

async function enTransaccion(pool, trabajo) {
    const client = await pool.connect();
    try {
        await client.query("BEGIN");
        const resultado = await trabajo(client);
        await client.query("COMMIT");
        return resultado;
    } catch (error) {
        await client.query("ROLLBACK");
        throw error;
    } finally {
        client.release();
    }
}

async function itemsDe(pool, ids) {
    const mapa = {};
    if (!ids.length) return mapa;

    const items = await pool.query(
        `SELECT cotizacion_id, producto_id, codigo, nombre, precio_unitario, cantidad, modo_venta, unidad
           FROM public.cotizaciones_pendientes_items WHERE cotizacion_id = ANY($1::int[]) ORDER BY id`,
        [ids]
    );

    for (const item of items.rows) {
        (mapa[item.cotizacion_id] = mapa[item.cotizacion_id] || []).push({
            productoId: item.producto_id,
            codigo: item.codigo,
            nombre: item.nombre,
            precioUnitario: Number(item.precio_unitario),
            cantidad: Number(item.cantidad),
            modoVenta: item.modo_venta || "bolsa",
            unidad: item.unidad || "pieza"
        });
    }
    return mapa;
}

function salida(fila, items) {
    const total = Number(fila.total_estimado);
    return {
        id: fila.id,
        folio: folio(fila.folio_numero),
        clienteId: fila.cliente_id,
        clienteNombre: fila.cliente_nombre,
        clienteTelefono: fila.cliente_telefono,
        notas: fila.notas,
        total,
        descuento: Number(fila.descuento || 0),
        descuentoTipo: fila.descuento_tipo || "ninguno",
        descuentoValor: Number(fila.descuento_valor || 0),
        creadaAt: fila.created_at,
        venceAt: fila.vence_at,
        estado: fila.vendida_at ? "vendida" : (fila.vence_at && new Date(fila.vence_at) < new Date() ? "vencida" : "pendiente"),
        enlace: `${DOMINIO}/c/${fila.token}`,
        items: items || []
    };
}

function registrarRutas(app, pool, { requerirAccesoNegocio, requerirPermiso, permisoVender, negocioActual }) {
    const protegidas = [requerirAccesoNegocio, requerirPermiso(permisoVender)];

    const ruta = manejador => async (req, res) => {
        try {
            const negocio = await negocioActual(req);
            await asegurarColumnas(pool);
            await manejador(req, res, negocio.id);
        } catch (error) {
            responderError(res, error);
        }
    };

    app.post("/cotizaciones", ...protegidas, ruta(async (req, res, negocioId) => {
        const texto = (valor, largo) => String(valor || "").trim().slice(0, largo);
        const clienteNombre = texto(req.body?.clienteNombre, 140) || "Público general";
        const eventId = texto(req.body?.eventId, 80) || crypto.randomUUID();
        const dias = DIAS_VALIDOS.includes(Number(req.body?.dias)) ? Number(req.body.dias) : DIAS_POR_DEFECTO;
        const items = (Array.isArray(req.body?.items) ? req.body.items : []).slice(0, 300)
            .filter(item => Number(item?.cantidad) > 0 && Number.isFinite(Number(item?.precioUnitario)));
        const subtotal = redondear(items.reduce((suma, item) => suma + Number(item.precioUnitario) * Number(item.cantidad), 0));
        const descuento = redondear(Math.min(Math.max(0, Number(req.body?.descuento) || 0), Math.max(0, subtotal)));
        const total = redondear(subtotal - descuento);

        if (!items.length || total <= 0) {
            res.status(400).json({ ok: false, error: "Agrega al menos un producto." });
            return;
        }

        const descuentoTipo = ["porcentaje", "monto"].includes(req.body?.descuentoTipo) ? req.body.descuentoTipo : "ninguno";

        const id = await enTransaccion(pool, async client => {
            await completarFaltantes(client, negocioId);

            const repetida = await client.query(
                "SELECT id FROM public.cotizaciones_pendientes WHERE negocio_id = $1 AND event_id = $2",
                [negocioId, eventId]
            );
            if (repetida.rows.length) return repetida.rows[0].id;

            const nueva = await client.query(
                `INSERT INTO public.cotizaciones_pendientes
                    (negocio_id, event_id, cliente_nombre, cliente_telefono, notas, total_estimado, creada_offline,
                     folio_numero, token, vence_at, cliente_id, descuento_tipo, descuento_valor, descuento)
                 VALUES ($1, $2, $3, $4, $5, $6, false,
                     (SELECT COALESCE(MAX(folio_numero), 0) + 1 FROM public.cotizaciones_pendientes WHERE negocio_id = $1),
                     $7, NOW() + make_interval(days => $8), $9, $10, $11, $12)
                 RETURNING id`,
                [negocioId, eventId, clienteNombre, texto(req.body?.clienteTelefono, 40), texto(req.body?.notas, 500), total,
                    nuevoToken(), dias, Number.parseInt(req.body?.clienteId, 10) || null,
                    descuentoTipo, Math.max(0, Number(req.body?.descuentoValor) || 0), descuento]
            );

            for (const item of items) {
                // Solo se liga a un producto que de verdad sea de este negocio.
                await client.query(
                    `INSERT INTO public.cotizaciones_pendientes_items
                        (negocio_id, cotizacion_id, producto_id, codigo, nombre, precio_unitario, cantidad, modo_venta, unidad)
                     VALUES ($1, $2, (SELECT id FROM public.productos WHERE id = $3 AND negocio_id = $1), $4, $5, $6, $7, $8, $9)`,
                    [negocioId, nueva.rows[0].id, Number(item.productoId) > 0 ? Number(item.productoId) : null,
                        texto(item.codigo, 80), texto(item.nombre, 200), Number(item.precioUnitario), Number(item.cantidad),
                        item.modoVenta === "pieza" ? "pieza" : "bolsa", texto(item.unidad, 30)]
                );
            }
            return nueva.rows[0].id;
        });

        const fila = await pool.query("SELECT * FROM public.cotizaciones_pendientes WHERE id = $1 AND negocio_id = $2", [id, negocioId]);
        res.json({ ok: true, cotizacion: salida(fila.rows[0], (await itemsDe(pool, [id]))[id]) });
    }));

    app.get("/cotizaciones", ...protegidas, ruta(async (req, res, negocioId) => {
        await enTransaccion(pool, client => completarFaltantes(client, negocioId));
        const filas = await pool.query(
            `SELECT * FROM public.cotizaciones_pendientes
              WHERE negocio_id = $1 AND estado <> 'descartada' ORDER BY created_at DESC, id DESC LIMIT 300`,
            [negocioId]
        );
        const items = await itemsDe(pool, filas.rows.map(fila => fila.id));
        res.json({ ok: true, cotizaciones: filas.rows.map(fila => salida(fila, items[fila.id])) });
    }));

    app.post("/cotizaciones/:id/vendida", ...protegidas, ruta(async (req, res, negocioId) => {
        const resultado = await pool.query(
            `UPDATE public.cotizaciones_pendientes
                SET vendida_at = COALESCE(vendida_at, NOW()), historial_id = COALESCE(historial_id, $3), updated_at = NOW()
              WHERE id = $1 AND negocio_id = $2 RETURNING id`,
            [Number.parseInt(req.params.id, 10) || 0, negocioId, Number.parseInt(req.body?.historialId, 10) || null]
        );
        res.status(resultado.rows.length ? 200 : 404).json({ ok: resultado.rows.length > 0 });
    }));

    app.post("/cotizaciones/:id/descartar", ...protegidas, ruta(async (req, res, negocioId) => {
        const resultado = await pool.query(
            `UPDATE public.cotizaciones_pendientes SET estado = 'descartada', updated_at = NOW()
              WHERE id = $1 AND negocio_id = $2 AND vendida_at IS NULL RETURNING id`,
            [Number.parseInt(req.params.id, 10) || 0, negocioId]
        );
        res.status(resultado.rows.length ? 200 : 404).json({ ok: resultado.rows.length > 0 });
    }));
}

// ---------- pagina publica de la cotizacion (sin sesion, solo con el enlace) ----------

const escapar = valor => String(valor ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#039;" }[c]));
const dinero = valor => "$" + (Number(valor) || 0).toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fechaLarga = valor => new Date(valor).toLocaleDateString("es-MX", { day: "numeric", month: "long", year: "numeric", timeZone: "America/Mexico_City" });

function paginaHtml(fila, items) {
    const estilos = `*{box-sizing:border-box}body{margin:0;font-family:"Segoe UI",Roboto,Arial,sans-serif;background:#f2f4f7;color:#1a2233;padding:24px 12px}
.t{max-width:480px;margin:0 auto;background:#fff;border-radius:14px;padding:24px 20px}
h1{font-size:19px;margin:0;text-align:center}.g{text-align:center;font-size:13px;opacity:.7}
.m{display:flex;justify-content:space-between;gap:12px;font-size:14px;padding:3px 0}
table{width:100%;border-collapse:collapse;font-size:13px;margin:14px 0}th{text-align:left;font-size:11px;text-transform:uppercase;opacity:.55;border-bottom:1px solid #ddd;padding:4px 2px}
td{padding:7px 2px;border-bottom:1px solid #eee}.d{text-align:right;white-space:nowrap}
.total{font-size:20px;font-weight:700}.a{margin:14px 0;padding:10px;border-radius:8px;text-align:center;font-size:13px;font-weight:600;background:#eaf1fc;color:#1f62c4}
.a.v{background:#fdecec;color:#b42318}button{width:100%;padding:12px;border:0;border-radius:10px;background:#1f62c4;color:#fff;font-weight:600;font-size:14px}
@media print{body{background:#fff;padding:0}button{display:none}}`;
    const inicio = titulo => `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${titulo}</title><style>${estilos}</style></head><body><div class="t">`;

    if (!fila) return `${inicio("Cotización no encontrada")}<p class="g">No encontramos esta cotización.</p></div></body></html>`;

    const vencida = fila.vence_at && new Date(fila.vence_at) < new Date();
    const aviso = fila.vendida_at ? "Esta cotización ya se convirtió en compra."
        : vencida ? `Venció el ${fechaLarga(fila.vence_at)}. Pide una nueva para ver precios actuales.`
            : `Precios válidos hasta el ${fechaLarga(fila.vence_at)}.`;
    const subtotal = items.reduce((suma, item) => suma + item.precioUnitario * item.cantidad, 0);

    return `${inicio(`Cotización ${folio(fila.folio_numero)} - ${escapar(fila.negocio_nombre)}`)}
<h1>${escapar(fila.negocio_nombre)}</h1>
${fila.negocio_direccion ? `<div class="g">${escapar(fila.negocio_direccion)}</div>` : ""}
${fila.negocio_telefono ? `<div class="g">${escapar(fila.negocio_telefono)}</div>` : ""}
<div style="margin-top:16px">
<div class="m"><span>Cotización</span><b>${folio(fila.folio_numero)}</b></div>
<div class="m"><span>Fecha</span><span>${fechaLarga(fila.created_at)}</span></div>
<div class="m"><span>Cliente</span><span>${escapar(fila.cliente_nombre)}</span></div></div>
<table><tr><th>Producto</th><th class="d">Cant.</th><th class="d">Precio</th><th class="d">Importe</th></tr>
${items.map(i => `<tr><td>${escapar(i.nombre)}</td><td class="d">${i.cantidad}</td><td class="d">${dinero(i.precioUnitario)}</td><td class="d">${dinero(i.precioUnitario * i.cantidad)}</td></tr>`).join("")}
</table>
${Number(fila.descuento) > 0 ? `<div class="m"><span>Subtotal</span><span>${dinero(subtotal)}</span></div><div class="m"><span>Descuento</span><span>-${dinero(fila.descuento)}</span></div>` : ""}
<div class="m total"><span>Total</span><span>${dinero(fila.total_estimado)}</span></div>
${fila.notas ? `<p style="font-size:13px">${escapar(fila.notas)}</p>` : ""}
<div class="a${vencida && !fila.vendida_at ? " v" : ""}">${aviso}</div>
<button type="button" onclick="window.print()">Imprimir</button>
<p class="g" style="font-size:11px">No es un comprobante fiscal · Nexo</p>
</div></body></html>`;
}

async function servirCotizacionPublica(pool, req, res) {
    await asegurarColumnas(pool);
    const token = String(req.params.token || "").replace(/[^A-Za-z0-9_-]/g, "").slice(0, 40);
    const fila = token ? (await pool.query(
        `SELECT c.*, n.nombre AS negocio_nombre, n.direccion AS negocio_direccion, n.telefono AS negocio_telefono
           FROM public.cotizaciones_pendientes c JOIN public.negocios n ON n.id = c.negocio_id
          WHERE c.token = $1 AND c.estado <> 'descartada'`,
        [token]
    )).rows[0] : null;
    const items = fila ? (await itemsDe(pool, [fila.id]))[fila.id] || [] : [];

    res.status(fila ? 200 : 404).set("Content-Type", "text/html; charset=utf-8").send(paginaHtml(fila || null, items));
}

module.exports = { registrarRutas, servirCotizacionPublica, asegurarColumnas };
