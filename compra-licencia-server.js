// Compra en línea del pago único (y su renovación anual) con Stripe Checkout.
// El comprador elige su contraseña al comprar; la cuenta se crea (o se actualiza)
// SOLO cuando Stripe confirma el pago, también el diferido (OXXO/transferencia).

const { responderError } = require("./error-utils");
const { normalizarSlug, SUBDOMINIOS_RESERVADOS } = require("./tenant");
const { hashPassword } = require("./password-utils");
const correos = require("./email");
const invitaciones = require("./invitaciones-server");
const { PLANES_UNICOS, PRECIO_RENOVACION, DIAS_AVISO_RENOVACION } = require("./compra-condiciones");

const URL_SITIO = (process.env.PUBLIC_SITE_URL || "https://nexoposoficial.com").replace(/\/$/, "");
const REGEX_CORREO = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const GIROS = new Set(["ferreteria", "abarrotes", "ambos", "papeleria", "general"]);

const limpiar = (valor, max) => String(valor ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const escapar = (t) => String(t ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;" }[c]));

let tablaLista = null;
function asegurarTabla(pool) {
    if (!tablaLista) {
        tablaLista = pool.query(`
            CREATE TABLE IF NOT EXISTS public.compras_licencia (
                id SERIAL PRIMARY KEY,
                tipo TEXT NOT NULL CHECK (tipo IN ('una', 'varias', 'renovacion')),
                nombre TEXT NOT NULL DEFAULT '',
                negocio TEXT NOT NULL DEFAULT '',
                correo TEXT NOT NULL,
                telefono TEXT NOT NULL DEFAULT '',
                giro TEXT NOT NULL DEFAULT '',
                password_hash TEXT,
                monto INTEGER NOT NULL,
                estado TEXT NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente', 'pagada')),
                stripe_session_id TEXT,
                stripe_payment_intent TEXT,
                negocio_id INTEGER REFERENCES public.negocios(id) ON DELETE SET NULL,
                respaldo_hasta TIMESTAMPTZ,
                aviso_renovacion_at TIMESTAMPTZ,
                created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                pagada_at TIMESTAMPTZ
            );
            ALTER TABLE public.licencias ADD COLUMN IF NOT EXISTS pago_unico TEXT;
        `).catch(error => { tablaLista = null; throw error; });
    }

    return tablaLista;
}

async function crearNegocio(client, compra) {
    const base = normalizarSlug(compra.negocio);
    let slug = base;

    for (let intento = 2; ; intento += 1) {
        const existe = await client.query("SELECT 1 FROM public.negocios WHERE slug = $1 LIMIT 1", [slug]);
        if (existe.rows.length === 0 && !SUBDOMINIOS_RESERVADOS.has(slug)) break;
        if (intento > 50) throw new Error("No se pudo generar un codigo unico para el negocio");
        slug = `${base}-${intento}`;
    }

    const giro = compra.giro === "ambos" ? "ferreteria" : compra.giro;
    const negocio = (await client.query(
        `INSERT INTO public.negocios
            (slug, nombre, giro, estado, plan, telefono, correo, password_hash, nivel_precio_por_defecto, correo_verificado, updated_at)
         VALUES ($1, $2, $3, 'prueba', 'prueba', $4, $5, $6, 'publico', true, NOW())
         RETURNING id`,
        [slug, compra.negocio, giro, compra.telefono, compra.correo, compra.password_hash]
    )).rows[0];

    for (const activo of compra.giro === "ambos" ? ["ferreteria", "abarrotes"] : [giro]) {
        await client.query("INSERT INTO public.negocio_giros (negocio_id, giro, activo) VALUES ($1, $2, true)", [negocio.id, activo]);
    }

    await client.query(
        `INSERT INTO public.licencias (negocio_id, license_key, estado, plan, fecha_vencimiento, gracia_dias, monto_mensual, notas, updated_at)
         VALUES ($1, $2, 'activa', 'pro', NULL, 15, 0, 'Pago unico en linea', NOW())`,
        [negocio.id, await invitaciones.licenciaUnica(client)]
    );

    return negocio.id;
}

// Se llama desde el webhook de Stripe. Es seguro llamarlo dos veces: solo la primera activa.
async function activarDesdeSesion(pool, stripe, sesion) {
    if (sesion?.metadata?.tipo !== "licencia" || sesion.payment_status !== "paid") return false;
    await asegurarTabla(pool);

    const client = await pool.connect();
    let compra;
    let cuentaNueva = false;
    let suscripcionAnterior = null;

    try {
        await client.query("BEGIN");

        compra = (await client.query(
            "SELECT * FROM public.compras_licencia WHERE id = $1 AND estado = 'pendiente' FOR UPDATE",
            [Number(sesion.metadata.compra_id) || 0]
        )).rows[0];

        if (!compra) {
            await client.query("ROLLBACK");
            return false;
        }

        let negocioId = (await client.query("SELECT id FROM public.negocios WHERE LOWER(correo) = $1 ORDER BY id LIMIT 1", [compra.correo])).rows[0]?.id;

        if (compra.tipo === "renovacion") {
            // El año se suma a partir de donde terminaba el anterior (o desde hoy si ya había vencido).
            await client.query(
                `UPDATE public.compras_licencia
                 SET respaldo_hasta = GREATEST(respaldo_hasta, NOW()) + INTERVAL '1 year', aviso_renovacion_at = NULL
                 WHERE id = (SELECT id FROM public.compras_licencia
                             WHERE correo = $1 AND estado = 'pagada' AND tipo <> 'renovacion' ORDER BY id DESC LIMIT 1)`,
                [compra.correo]
            );
        } else if (negocioId) {
            const anterior = (await client.query("SELECT stripe_subscription_id FROM public.licencias WHERE negocio_id = $1 FOR UPDATE", [negocioId])).rows[0];
            suscripcionAnterior = anterior?.stripe_subscription_id || null;

            // Se desliga de Stripe para que el fin de la renta anterior no cancele la licencia comprada.
            await client.query(
                `INSERT INTO public.licencias (negocio_id, license_key, estado, plan, fecha_vencimiento, gracia_dias, pago_unico)
                 VALUES ($1, $2, 'activa', 'pro', NULL, 15, $3)
                 ON CONFLICT (negocio_id) DO UPDATE SET estado = 'activa', plan = 'pro', fecha_vencimiento = NULL, piloto = false,
                     monto_mensual = 0, stripe_customer_id = NULL, stripe_subscription_id = NULL, pago_unico = $3, updated_at = NOW()`,
                [negocioId, await invitaciones.licenciaUnica(client), compra.tipo]
            );
        } else {
            negocioId = await crearNegocio(client, compra);
            cuentaNueva = true;
            await client.query("UPDATE public.licencias SET pago_unico = $2 WHERE negocio_id = $1", [negocioId, compra.tipo]);
        }

        await client.query(
            `UPDATE public.compras_licencia
             SET estado = 'pagada', pagada_at = NOW(), password_hash = NULL, negocio_id = $2, stripe_payment_intent = $3,
                 respaldo_hasta = CASE WHEN tipo = 'renovacion' THEN NULL ELSE NOW() + INTERVAL '1 year' END
             WHERE id = $1`,
            [compra.id, negocioId || null, typeof sesion.payment_intent === "string" ? sesion.payment_intent : null]
        );

        await client.query("COMMIT");
    } catch (error) {
        await client.query("ROLLBACK").catch(() => {});
        throw error;
    } finally {
        client.release();
    }

    if (suscripcionAnterior && stripe) {
        await stripe.subscriptions.update(suscripcionAnterior, { cancel_at_period_end: true })
            .catch(error => console.warn("No se pudo cancelar la renta anterior", suscripcionAnterior, error.message));
    }

    const instalador = await invitaciones.instaladorActual(pool).catch(() => null);
    await correos.enviarCorreoCompraLicencia({
        correo: compra.correo, nombre: compra.nombre, tipo: compra.tipo, cuentaNueva, instalador: instalador?.url || instalador?.url_descarga || null
    }).catch(error => console.warn("No se pudo enviar el correo de compra", error.message));

    await correos.enviarCorreoAvisoPiloto({
        asunto: `Venta: ${compra.tipo} - ${compra.negocio || compra.correo} ($${compra.monto})`,
        titulo: "Se pagó una compra en línea",
        lineas: [["Tipo", compra.tipo], ["Negocio", compra.negocio], ["Nombre", compra.nombre], ["Correo", compra.correo], ["Teléfono", compra.telefono], ["Monto", `$${compra.monto} MXN`], ["Cuenta", cuentaNueva ? "nueva" : "ya existía"]]
    }).catch(() => {});

    return true;
}

// Los reembolsos se hacen a mano en Stripe; aquí solo se avisa para desactivar la licencia.
async function avisarReembolso(pool, cargo) {
    const intento = typeof cargo?.payment_intent === "string" ? cargo.payment_intent : null;
    if (!intento) return;
    await asegurarTabla(pool);
    const compra = (await pool.query("SELECT * FROM public.compras_licencia WHERE stripe_payment_intent = $1", [intento])).rows[0];
    if (!compra) return;

    await correos.enviarCorreoAvisoPiloto({
        asunto: `Reembolso de ${compra.negocio || compra.correo}: falta desactivar la licencia`,
        titulo: "Hiciste un reembolso de una licencia",
        lineas: [["Negocio", compra.negocio], ["Correo", compra.correo], ["Qué hacer", "Suspende su licencia desde el panel de administrador."]]
    }).catch(() => {});
}

async function revisarRenovaciones(pool) {
    await asegurarTabla(pool);
    const filas = (await pool.query(
        `SELECT id, correo, nombre, respaldo_hasta FROM public.compras_licencia
         WHERE estado = 'pagada' AND tipo <> 'renovacion' AND aviso_renovacion_at IS NULL
           AND respaldo_hasta IS NOT NULL AND respaldo_hasta <= NOW() + make_interval(days => $1::int)`,
        [DIAS_AVISO_RENOVACION]
    )).rows;

    for (const fila of filas) {
        const envio = await correos.enviarCorreoRenovacion({
            correo: fila.correo, nombre: fila.nombre, fecha: fila.respaldo_hasta, monto: PRECIO_RENOVACION, enlace: `${URL_SITIO}/site/renovar.html`
        }).catch(() => null);
        if (envio?.ok) await pool.query("UPDATE public.compras_licencia SET aviso_renovacion_at = NOW() WHERE id = $1", [fila.id]);
    }
}

async function crearSesion(stripe, compraId, concepto, monto, correo, regreso) {
    return stripe.checkout.sessions.create({
        mode: "payment",
        customer_email: correo,
        customer_creation: "always",
        line_items: [{ quantity: 1, price_data: { currency: "mxn", unit_amount: monto * 100, product_data: { name: concepto } } }],
        metadata: { tipo: "licencia", compra_id: String(compraId) },
        success_url: `${URL_SITIO}/site/compra-lista.html`,
        cancel_url: `${URL_SITIO}${regreso}`
    });
}

module.exports = (app, pool, dependencias = {}) => {
    const obtenerStripe = dependencias.obtenerStripe || (() => require("./stripe-server").obtenerStripe());
    const intentos = new Map();
    const excedido = (ip) => {
        const recientes = (intentos.get(ip) || []).filter(t => Date.now() - t < 60 * 60 * 1000);
        recientes.push(Date.now());
        intentos.set(ip, recientes);
        return recientes.length > 10;
    };

    asegurarTabla(pool).catch(error => console.warn("No se pudo preparar la tabla de compras", error.message));

    function preparar(req, res) {
        if (limpiar(req.body?.empresaWeb, 200)) {
            res.status(400).json({ ok: false, error: "Solicitud invalida" });
            return null;
        }

        if (excedido(req.ip)) {
            res.status(429).json({ ok: false, error: "Demasiados intentos. Intenta de nuevo más tarde." });
            return null;
        }

        const stripe = obtenerStripe();
        if (!stripe) {
            res.status(503).json({ ok: false, error: "El pago en línea no está disponible por ahora" });
            return null;
        }

        return stripe;
    }

    app.post("/api/comprar-licencia", async (req, res) => {
        const stripe = preparar(req, res);
        if (!stripe) return;

        const tipo = limpiar(req.body?.tipo, 10);
        const plan = Object.hasOwn(PLANES_UNICOS, tipo) ? PLANES_UNICOS[tipo] : null;
        const datos = {
            nombre: limpiar(req.body?.nombre, 120),
            negocio: limpiar(req.body?.negocio, 140),
            correo: limpiar(req.body?.correo, 140).toLowerCase(),
            telefono: limpiar(req.body?.telefono, 40),
            giro: limpiar(req.body?.giro, 20)
        };
        const password = String(req.body?.password || "");

        const falta = !plan ? "Elige un plan"
            : !datos.nombre || !datos.negocio || !datos.telefono ? "Escribe tu nombre, tu negocio y tu teléfono"
                : !REGEX_CORREO.test(datos.correo) ? "Escribe un correo válido"
                    : !GIROS.has(datos.giro) ? "Elige el giro de tu negocio"
                        : password.length < 8 || password.length > 200 ? "La contraseña debe tener al menos 8 caracteres"
                            : req.body?.aceptaTerminos !== true && req.body?.aceptaTerminos !== "on" ? "Acepta los términos para continuar"
                                : "";

        if (falta) {
            res.status(400).json({ ok: false, error: falta });
            return;
        }

        try {
            await asegurarTabla(pool);
            const id = (await pool.query(
                `INSERT INTO public.compras_licencia (tipo, nombre, negocio, correo, telefono, giro, password_hash, monto)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
                [tipo, datos.nombre, datos.negocio, datos.correo, datos.telefono, datos.giro, hashPassword(password), plan.precio]
            )).rows[0].id;

            const sesion = await crearSesion(stripe, id, plan.concepto, plan.precio, datos.correo, `/site/${plan.pagina}`);
            await pool.query("UPDATE public.compras_licencia SET stripe_session_id = $2 WHERE id = $1", [id, sesion.id]);
            res.json({ ok: true, url: sesion.url });
        } catch (error) {
            responderError(res, error);
        }
    });

    app.post("/api/renovar-licencia", async (req, res) => {
        const stripe = preparar(req, res);
        if (!stripe) return;

        const correo = limpiar(req.body?.correo, 140).toLowerCase();
        if (!REGEX_CORREO.test(correo)) {
            res.status(400).json({ ok: false, error: "Escribe un correo válido" });
            return;
        }

        try {
            await asegurarTabla(pool);
            const compra = await pool.query("SELECT 1 FROM public.compras_licencia WHERE correo = $1 AND estado = 'pagada' AND tipo <> 'renovacion' LIMIT 1", [correo]);
            if (compra.rows.length === 0) {
                res.status(404).json({ ok: false, error: "No encontramos una compra de pago único con ese correo. Escríbenos por WhatsApp" });
                return;
            }

            const id = (await pool.query("INSERT INTO public.compras_licencia (tipo, correo, monto) VALUES ('renovacion', $1, $2) RETURNING id", [correo, PRECIO_RENOVACION])).rows[0].id;
            const sesion = await crearSesion(stripe, id, "Nexo POS - Respaldo y actualizaciones por 1 año", PRECIO_RENOVACION, correo, "/site/renovar.html");
            res.json({ ok: true, url: sesion.url });
        } catch (error) {
            responderError(res, error);
        }
    });

    if (!dependencias.sinReloj) {
        setInterval(() => revisarRenovaciones(pool).catch(error => console.warn("Avisos de renovacion", error.message)), 60 * 60 * 1000).unref();
    }
};

module.exports.activarDesdeSesion = activarDesdeSesion;
module.exports.avisarReembolso = avisarReembolso;
module.exports.revisarRenovaciones = revisarRenovaciones;
module.exports.asegurarTabla = asegurarTabla;
