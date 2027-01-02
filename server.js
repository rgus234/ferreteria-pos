const express = require("express");
const helmet = require("helmet");
const path = require("path");
const crypto = require("crypto");
const os = require("os");
const fs = require("fs");
const multer = require("multer");
const AdmZip = require("adm-zip");
const sharp = require("sharp");
const { config, validarConfigProduccion } = require("./config");
const pool = require("./db");
const { categoriasNexoDelNegocio } = require("./categorias-nexo-db");
const {
    DEFAULT_NEGOCIO_SLUG,
    DEFAULT_NEGOCIO_NOMBRE,
    SUBDOMINIOS_RESERVADOS,
    normalizarSlug
} = require("./tenant");
const { cargarModulosPOS } = require("./server-modules");
const {
    servirSitioNegocio,
    servirCatalogoNegocio,
    servirProductoNegocio,
    recibirPedidoPublico,
    recibirPedidoCarritoPublico,
    servirSolicitudCreditoNegocio,
    recibirSolicitudCreditoPublica,
    servirPortalClienteNegocio,
    iniciarSesionClientePublico,
    servirFavoritosNegocio,
    favoritosJson,
    servirComparadorNegocio,
    comparadorJson
} = require("./public-site-server");
const { servirMarketPagina, servirMarketCategoria, servirMarketOfertas, servirMarketNuevos, servirMarketExplora, servirMarketFerreterias, servirMarketCreditoNexo, buscarMarketJson, sugerenciasMarketJson, inicioMarketJson, favoritosMarketJson, carritoProductosMarketJson } = require("./market-server");
const { servirInicioTiendaMarket, servirCatalogoTiendaMarket, servirProductoTiendaMarket } = require("./market-tienda-server");
const { servirCuentaMarket, servirMisPedidosMarket } = require("./market-cuenta-server");
const { esVistaMovilMarket, servirCuentaMarketApp } = require("./market-cuenta-app-server");
const { servirMarketAyuda, servirMarketVender, servirMarketTerminos } = require("./market-paginas-server");
const { servirCarritoMarket, servirCheckoutMarket } = require("./market-carrito-server");
const {
    servirSeguimientoPedidoMarket,
    cancelarPedidoMarketPorCliente,
    reportarPedidoMarket,
    estadoPedidoMarketJson,
    servirQrPedidoMarket,
    servirBarcodePedidoMarket
} = require("./market-pedidos-server");
const { servirTicketPublico, servirQrTicketPublico } = require("./ticket-publico-server");
const { hashPassword, verificarPassword } = require("./password-utils");
const turnoExtension = require("./turno-extension");
const { duenoDeCaja, cajaDeAyerSinAutorizar } = require("./caja-compartida");
const { responderError } = require("./error-utils");
const { requerirFuncionPlan, funcionDelPlan, negocioIdDeRequest } = require("./plan-enforcement");
const { resolverOcrearProveedorId } = require("./proveedor-resolver");
const { resolverIdentidadNexo, PERMISOS, requerirPermiso } = require("./rbac");
const monedero = require("./monedero");
const { calcularAntiguedadCredito } = require("./credit-aging");
const { calcularHistorialComercial } = require("./credit-historial-comercial");
const { enviarPushADuenoDelNegocio, enviarPushAPersona } = require("./push-server");
const acuerdoCredito = require("./acuerdo-credito");
const { listarPlanes, listarCatalogoFunciones, funcionesDelPlan } = require("./features");
const {
    enviarCorreoVerificacion,
    enviarCorreoBienvenida,
    enviarCorreoRecuperacion,
    enviarCorreoActivacionCuenta,
    enviarCorreoLeadLanding,
    enviarCorreoConfirmacionLead,
    enviarCorreoAvisoPiloto
} = require("./email");
const { registrarPiezasNegocio, guardarPiezasAlTerminar } = require("./piezas-negocio-server");
const { DIAS_PRUEBA_PILOTO } = require("./piloto-condiciones");

validarConfigProduccion();

const app = express();

// Detras del proxy de Render (y de Cloudflare si el dominio queda
// proxiado ahi), la conexion TLS termina antes de llegar a este
// proceso -- sin esto, req.protocol e req.ip siempre ven "http" y la
// IP interna del proxy, sin importar que el visitante haya usado
// https de verdad. Necesario para que los enlaces de correo
// (urlBase) y el limitador de intentos por IP usen datos correctos.
app.set("trust proxy", 1);

const PORT = config.port;

// El verify callback guarda el body crudo en req.rawBody -- lo
// necesita el webhook de Stripe para verificar la firma (stripe.
// webhooks.constructEvent exige los bytes originales, no el JSON ya
// parseado). El resto de las rutas sigue usando req.body como siempre.
// Limite subido de los 100kb default de Express a 25mb -- un catalogo
// de proveedor completo (miles de productos) serializado facilmente
// supera 100kb; este middleware global corre ANTES que cualquier
// limite puesto a nivel de ruta (ese nunca alcanza a aplicarse si el
// global ya rechazo el body), asi que el limite real tiene que fijarse
// aqui.
app.use(express.json({
    limit: "25mb",
    verify: (req, res, buf) => {
        req.rawBody = buf;
    }
}));
// El formulario publico "Pedir este producto" (sitio web por
// negocio, Fase 3) es un <form method="POST"> real (sin fetch/JSON,
// mismo criterio de "JS solo para interactividad minima" del resto
// del sitio publico) -- llega como application/x-www-form-urlencoded,
// que express.json() no parsea.
app.use(express.urlencoded({ extended: true, limit: "1mb" }));
// CSP permite 'unsafe-inline' en script-src Y script-src-attr porque
// el frontend usa onclick="..." inline en toda la app -- sin
// scriptSrcAttr explicito, helmet le mete su propio default
// (script-src-attr 'none'), que bloquea los onclick por separado de
// script-src y rompe la aplicacion completa. El origen externo confiado
// es cdn.jsdelivr.net (Chart.js, JsBarcode, xlsx, Leaflet); imgSrc
// tambien permite *.tile.openstreetmap.org para los tiles del mapa de
// tiendas de Nexo Market (ver plan "Mapa real de tiendas").
// crossOriginEmbedderPolicy desactivado porque este proyecto no
// necesita aislamiento cross-origin y podria interferir con esa carga
// sin necesidad.
app.use(helmet({
    contentSecurityPolicy: {
        directives: {
            defaultSrc: ["'self'"],
            scriptSrc: ["'self'", "'unsafe-inline'", "https://cdn.jsdelivr.net", "https://js.stripe.com"],
            scriptSrcAttr: ["'unsafe-inline'"],
            styleSrc: ["'self'", "'unsafe-inline'", "https://cdn.jsdelivr.net"],
            // https://nexoposoficial.com se agrega para el QR del ticket
            // digital: la app POS corre en {slug}.nexoposoficial.com /
            // app.nexoposoficial.com, nunca en el dominio raiz, asi que
            // el <img> del ticket que apunta a /ticket/:codigo/qr.png es
            // cross-origin (ver ticket-publico-server.js). www.truper.com
            // se agrega porque Explorar Nexo, Ver detalles, Recepcion
            // Inteligente y Proyectar muestran ahi las fotos que el
            // fabricante ya publica cuando el producto no tiene una
            // curada en el Banco de Nexo (ver banco-fotos-fabricante.js)
            // -- sin este origen, el navegador las bloquea en silencio.
            imgSrc: ["'self'", "data:", "blob:", "https://cdn.jsdelivr.net", "https://*.tile.openstreetmap.org", "https://nexoposoficial.com", "https://www.truper.com"],
            fontSrc: ["'self'", "data:"],
            connectSrc: ["'self'", "https://api.stripe.com"],
            frameSrc: ["https://js.stripe.com", "https://hooks.stripe.com"],
            frameAncestors: ["'none'"],
            baseUri: ["'self'"],
            objectSrc: ["'none'"],
            formAction: ["'self'"]
        }
    },
    crossOriginEmbedderPolicy: false
}));
app.use((req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
});
// index:false porque "/" se resuelve mas abajo segun el dominio
// (nexoposoficial.com = landing comercial, cualquier otro host,
// incluido app.nexoposoficial.com, = la app del POS).
app.use(express.static(path.join(__dirname, "public"), { index: false }));

// express.static ignora por defecto cualquier carpeta que empiece con
// "." (dotfiles:"ignore") -- Digital Asset Links (verificacion del
// TWA de /dueno en Play Store) exige servir publicamente
// /.well-known/assetlinks.json, asi que se habilita dotfiles solo
// para esa carpeta puntual, sin tocar la politica del resto de public/.
app.use("/.well-known", express.static(path.join(__dirname, "public", ".well-known"), { dotfiles: "allow" }));

const DOMINIOS_LANDING_COMERCIAL = new Set(["nexoposoficial.com", "www.nexoposoficial.com"]);

// Cada negocio tiene su propio sitio publico en {slug}.nexoposoficial.com
// (ver public-site-server.js) -- estos subdominios quedan reservados
// para no chocar con un slug real (tambien reforzado en tenant.js,
// SUBDOMINIOS_RESERVADOS, al momento de generar el slug de un negocio).
const DOMINIO_RAIZ_NEXO = "nexoposoficial.com";

function slugDesdeSubdominio(host) {
    const sufijo = `.${DOMINIO_RAIZ_NEXO}`;
    if (!host || !host.endsWith(sufijo)) return null;
    const sub = host.slice(0, -sufijo.length);
    if (!sub || sub.includes(".") || SUBDOMINIOS_RESERVADOS.has(sub)) return null;
    return sub;
}

app.get("/health", async (req, res) => {
    try {
        await pool.query("SELECT 1");

        res.json({
            ok: true,
            app: config.appName,
            env: config.appEnv,
            version: config.appVersion,
            database: "connected",
            timestamp: new Date().toISOString(),
        });
    } catch (error) {
        console.error(error);

        res.status(503).json({
            ok: false,
            app: config.appName,
            env: config.appEnv,
            version: config.appVersion,
            database: "error",
            error: config.isProduction ? "No se pudo conectar a la base de datos" : error.message,
            timestamp: new Date().toISOString(),
        });
    }
});

app.get("/version", (req, res) => {
    res.json({
        app: config.appName,
        env: config.appEnv,
        version: config.appVersion,
    });
});

function compararVersiones(versionA, versionB) {
    const partesA = String(versionA || "0.0.0").split(/[.-]/);
    const partesB = String(versionB || "0.0.0").split(/[.-]/);
    const largo = Math.max(partesA.length, partesB.length, 3);

    for (let index = 0; index < largo; index += 1) {
        const valorA = Number.parseInt(partesA[index] || "0", 10) || 0;
        const valorB = Number.parseInt(partesB[index] || "0", 10) || 0;

        if (valorA > valorB) return 1;
        if (valorA < valorB) return -1;
    }

    return 0;
}

function versionEsMayor(versionNueva, versionActual) {
    return compararVersiones(versionNueva, versionActual) > 0;
}

function limpiarTexto(valor, max = 160) {
    return String(valor || "")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, max);
}

const REGEX_CORREO = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Los tokens de sesion/verificacion/reset son de alta entropia (32
// bytes al azar) -- a diferencia de una contrasena, no necesitan un
// hash lento tipo scrypt, con SHA-256 basta para poder buscarlos por
// su hash sin guardar el valor real en la base de datos.
function generarTokenSeguro() {
    return crypto.randomBytes(32).toString("hex");
}

function hashTokenSeguro(tokenPlano) {
    return crypto.createHash("sha256").update(String(tokenPlano)).digest("hex");
}

function generarCodigoNumerico() {
    return String(crypto.randomInt(100000, 1000000));
}

// Codigo de acceso del portal de cliente final (Fase 6 del sitio web
// por negocio) -- sin 0/O/1/I para que se pueda leer/escribir a mano
// sin confusion. 32^8 combinaciones, resistente a fuerza bruta aunque
// se comparta de palabra.
const ALFABETO_CODIGO_ACCESO_CLIENTE = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
function generarCodigoAccesoCliente() {
    let codigo = "";
    for (let i = 0; i < 8; i++) {
        codigo += ALFABETO_CODIGO_ACCESO_CLIENTE[crypto.randomInt(ALFABETO_CODIGO_ACCESO_CLIENTE.length)];
    }
    return codigo;
}

// El PIN de un empleado se guarda dos veces: pin_hash (scrypt, igual
// que la contrasena de la cuenta) para verificar en linea, y un
// verificador ligero (PBKDF2) para que el navegador pueda comparar el
// PIN sin internet -- se calcula UNA sola vez, al momento de poner el
// PIN (que es cuando el servidor todavia tiene el PIN en claro; un
// hash scrypt no se puede "recalcular" despues porque es de un solo
// sentido). PBKDF2 se eligio para el verificador offline porque el
// navegador ya lo trae integrado (Web Crypto, sin libreria nueva) y,
// a diferencia de un SHA-256 simple, es deliberadamente lento -- hace
// que probar los ~1,000,000 PIN posibles fuera de linea sea costoso.
const PIN_OFFLINE_ITERACIONES = 100000;
const PIN_OFFLINE_KEYLEN = 32;

function calcularVerificadorPinOffline(pin, saltHex) {
    return crypto.pbkdf2Sync(
        String(pin),
        Buffer.from(saltHex, "hex"),
        PIN_OFFLINE_ITERACIONES,
        PIN_OFFLINE_KEYLEN,
        "sha256"
    ).toString("hex");
}

function generarVerificadorPinOffline(pin) {
    const saltHex = crypto.randomBytes(16).toString("hex");

    return {
        salt: saltHex,
        verificador: calcularVerificadorPinOffline(pin, saltHex),
        iteraciones: PIN_OFFLINE_ITERACIONES
    };
}

function urlBase(req) {
    // APP_BASE_URL (si esta configurada) manda siempre -- asi los
    // enlaces de correo usan el dominio propio aunque alguien entre
    // por la URL vieja de Render.
    return process.env.APP_BASE_URL || `${req.protocol}://${req.get("host")}`;
}

async function crearVerificacionCorreo(client, negocioId, correo) {
    const tokenPlano = generarTokenSeguro();

    await client.query(
        `
        INSERT INTO public.verificaciones_correo (negocio_id, correo, token_hash, expira_at)
        VALUES ($1, $2, $3, NOW() + INTERVAL '24 hours')
        `,
        [negocioId, correo, hashTokenSeguro(tokenPlano)]
    );

    return tokenPlano;
}

function normalizarLicencia(valor) {
    return String(valor || "")
        .toUpperCase()
        .replace(/[^A-Z0-9-]/g, "")
        .replace(/-+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 80);
}

function compactarLicencia(valor) {
    return String(valor || "")
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, "");
}

function generarLicenciaKey() {
    return [
        "NXP",
        crypto.randomBytes(3).toString("hex"),
        crypto.randomBytes(3).toString("hex"),
        crypto.randomBytes(3).toString("hex")
    ].join("-").toUpperCase();
}

async function generarLicenciaUnica(client) {
    for (let intento = 0; intento < 8; intento += 1) {
        const licenciaKey = generarLicenciaKey();
        const existe = await client.query(
            "SELECT 1 FROM public.licencias WHERE license_key = $1 LIMIT 1",
            [licenciaKey]
        );

        if (existe.rows.length === 0) {
            return licenciaKey;
        }
    }

    throw new Error("No se pudo generar una licencia unica");
}

async function buscarNegocioPorLicencia(client, licenseKey) {
    const limpia = compactarLicencia(licenseKey);

    if (!limpia) return null;

    const resultado = await client.query(
        `
        SELECT
            n.*,
            l.id AS licencia_id,
            l.estado AS licencia_estado,
            l.plan AS licencia_plan,
            l.fecha_inicio,
            l.fecha_vencimiento,
            l.gracia_dias,
            l.ultimo_pago_at,
            l.monto_mensual,
            l.notas,
            l.license_key
        FROM public.licencias l
        JOIN public.negocios n ON n.id = l.negocio_id
        WHERE regexp_replace(upper(l.license_key), '[^A-Z0-9]', '', 'g') = $1
        LIMIT 1
        `,
        [limpia]
    );

    return resultado.rows[0] || null;
}

app.get("/negocio-actual", requerirAccesoNegocio, async (req, res) => {
    try {
        const negocio = await negocioActual(req);
        const identidad = await resolverIdentidadNexo(req);

        // Giros activos (negocio_giros): un negocio "ambos" es ferreteria + abarrotes. El cliente los usa para
        // dar las herramientas de abarrotes tambien a quien no tiene el perfil simple.
        const giros = await pool.query(`SELECT giro FROM public.negocio_giros WHERE negocio_id = $1 AND activo = true ORDER BY giro`, [negocio.id]);

        res.json({
            ok: true,
            negocio: { ...negocio, girosActivos: giros.rows.map(f => f.giro) },
            rol: identidad.rol,
            // null = sin restriccion (dueño). Un empleado trae sus permisos
            // reales para que /dueno muestre solo las pestañas que puede usar.
            permisos: identidad.permisos ?? null,
            personaNombre: req.negocioAutenticado?.persona_nombre || null
        });
    } catch (error) {
        responderError(res, error);
    }
});

// Con que nivel de precio arranca cada venta.
//
// Es un ajuste del NEGOCIO, no del dispositivo: si viviera en el
// localStorage de cada caja --como la configuracion de ticket e
// impresora-- habria que ponerlo en cada una, y una caja nueva empezaria
// cobrando publico sin que nadie lo note.
//
// El nivel del CLIENTE sigue mandando sobre este: al seleccionar un
// cliente de credito con nivel_precio_preferido, ese gana.
const NIVELES_PRECIO = ["publico", "mayoreo", "distribuidor"];

app.post("/negocio-actual/nivel-precio", requerirAccesoNegocio, async (req, res) => {
    try {
        const negocio = await negocioActual(req);
        const nivel = String(req.body?.nivel || "").trim();

        if (!NIVELES_PRECIO.includes(nivel)) {
            // Se responde aqui en vez de lanzar: responderError() manda
            // 500 siempre --ignora error.httpStatus-- y esto es un dato
            // mal escrito del cliente, no una falla del servidor.
            res.status(400).json({
                ok: false,
                error: `Nivel de precio no valido: ${nivel}`
            });
            return;
        }

        await pool.query(
            `UPDATE public.negocios SET nivel_precio_por_defecto = $1, updated_at = NOW() WHERE id = $2`,
            [nivel, negocio.id]
        );

        res.json({ ok: true, nivel });
    } catch (error) {
        responderError(res, error);
    }
});

app.get("/negocios/buscar", async (req, res) => {
    const texto = String(req.query.q || "").trim();

    if (texto.length < 3) {
        res.json({ ok: true, negocios: [] });
        return;
    }

    try {
        const resultado = await pool.query(
            `
            SELECT slug, nombre
            FROM public.negocios
            WHERE nombre ILIKE $1
            OR telefono ILIKE $1
            ORDER BY nombre ASC
            LIMIT 8
            `,
            [`%${texto}%`]
        );

        res.json({
            ok: true,
            negocios: resultado.rows
        });
    } catch (error) {
        responderError(res, error);
    }
});

app.get("/licencia/estado", requerirAccesoNegocio, async (req, res) => {
    try {
        const negocio = await negocioActual(req);
        const licencia = await licenciaActual(negocio);

        const correoActual = await pool.query(
            `SELECT correo, correo_verificado, hora_cierre, persona_id FROM public.negocios WHERE id = $1`,
            [negocio.id]
        );

        res.json({
            ok: true,
            negocio: {
                id: negocio.id,
                slug: negocio.slug,
                nombre: negocio.nombre,
                estado: negocio.estado,
                plan: negocio.plan,
                correo: correoActual.rows[0]?.correo || null,
                correoVerificado: correoActual.rows[0]?.correo_verificado || false,
                horaCierre: correoActual.rows[0]?.hora_cierre || null,
                vinculadoAPersona: Boolean(correoActual.rows[0]?.persona_id)
            },
            licencia: {
                licenseKey: licencia.license_key,
                estado: licencia.estado,
                plan: licencia.plan,
                modo: licencia.modo,
                fechaInicio: licencia.fecha_inicio,
                fechaVencimiento: licencia.fecha_vencimiento,
                graciaDias: licencia.gracia_dias,
                ultimoPagoAt: licencia.ultimo_pago_at,
                tieneStripe: Boolean(licencia.stripe_customer_id)
            }
        });
    } catch (error) {
        responderError(res, error);
    }
});

// Ruta antigua, sin autenticacion, resuelta solo por el slug del
// negocio (igual que las rutas operativas). Se deja viva unicamente
// para negocios que todavia no tienen contrasena de cuenta (no han
// migrado al login por correo) -- una vez que un negocio tiene
// password_hash, cambiar su correo aqui sin autenticacion abriria un
// robo de cuenta (cambiar el correo y despues usar "olvide mi
// contrasena" con el correo nuevo). Los negocios ya migrados deben
// usar PUT /cuenta/correo, protegida por sesion.
app.put("/negocio-actual/correo", requerirAccesoNegocio, async (req, res) => {
    try {
        const negocio = await negocioActual(req);
        const correo = String(req.body?.correo || "").trim();

        if (correo && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correo)) {
            res.status(400).json({
                ok: false,
                error: "Correo invalido"
            });
            return;
        }

        const actual = await pool.query(
            `SELECT password_hash FROM public.negocios WHERE id = $1`,
            [negocio.id]
        );

        if (actual.rows[0]?.password_hash) {
            res.status(403).json({
                ok: false,
                error: "Esta cuenta ya tiene contrasena. Inicia sesion y cambia tu correo desde Cuenta."
            });
            return;
        }

        await pool.query(
            `UPDATE public.negocios SET correo = $1, updated_at = NOW() WHERE id = $2`,
            [correo || null, negocio.id]
        );

        res.json({
            ok: true,
            correo: correo || null
        });
    } catch (error) {
        responderError(res, error);
    }
});

// Hora de cierre habitual del negocio -- alimenta el recordatorio de
// "no olvides cerrar la caja" en el POS. Cualquier equipo o sesion de
// cuenta ya autenticada puede ajustarla (no es un dato sensible como
// el correo de acceso), mismo criterio que el resto de datos
// operativos del negocio.
app.put("/negocio-actual/hora-cierre", requerirAccesoNegocio, async (req, res) => {
    try {
        const negocio = await negocioActual(req);
        const horaCierre = String(req.body?.horaCierre || "").trim();

        if (horaCierre && !/^([01]\d|2[0-3]):[0-5]\d$/.test(horaCierre)) {
            res.status(400).json({
                ok: false,
                error: "Hora invalida. Usa el formato HH:MM."
            });
            return;
        }

        await pool.query(
            `UPDATE public.negocios SET hora_cierre = $1, updated_at = NOW() WHERE id = $2`,
            [horaCierre || null, negocio.id]
        );

        res.json({
            ok: true,
            horaCierre: horaCierre || null
        });
    } catch (error) {
        responderError(res, error);
    }
});

// Logo y color de marca -- antes solo vivian en localStorage del
// dispositivo (se perdian si ese almacenamiento se corrompia o se
// limpiaba, sin forma de recuperarlos). Guardarlos aqui permite que
// intentarReconexionAutomaticaNegocio() (config-auth.js) los traiga de
// vuelta igual que el resto de la configuracion del negocio.
require("./ajustes-negocio-server")({ app, pool, requerirAccesoNegocio, negocioActual, responderError });
require("./tickets-cola-server")({ app, pool, requerirAccesoNegocio, negocioActual });
require("./surtido-server").instalar(app, pool, requerirAccesoNegocio);

app.put("/negocio-actual/marca", requerirAccesoNegocio, async (req, res) => {
    try {
        const negocio = await negocioActual(req);
        const color = String(req.body?.color || "").trim();
        const logo = req.body?.logo === null || req.body?.logo === "" ? null : String(req.body?.logo || "");

        if (color && !/^#[0-9a-fA-F]{6}$/.test(color)) {
            res.status(400).json({
                ok: false,
                error: "Color invalido"
            });
            return;
        }

        if (logo && !/^data:image\/(png|jpe?g|webp|gif|svg\+xml);base64,/.test(logo)) {
            res.status(400).json({
                ok: false,
                error: "El logo debe ser una imagen valida"
            });
            return;
        }

        if (logo && logo.length > 3 * 1024 * 1024) {
            res.status(400).json({
                ok: false,
                error: "El logo es demasiado grande. Usa una imagen mas chica."
            });
            return;
        }

        await pool.query(
            `UPDATE public.negocios SET color = $1, logo = $2, updated_at = NOW() WHERE id = $3`,
            [color || null, logo, negocio.id]
        );

        res.json({
            ok: true,
            color: color || null,
            logo: logo || null
        });
    } catch (error) {
        responderError(res, error);
    }
});

// Giros validos que ya existen como plantilla en config-auth.js
// (PLANTILLAS_GIRO_NEGOCIO) -- evita que llegue basura arbitraria a
// negocio_giros mientras esa sigue siendo la unica fuente de nombres
// de giro reconocidos por el sistema.
const GIROS_NEGOCIO_VALIDOS = new Set(["ferreteria", "abarrotes", "papeleria", "vinateria", "general"]);

// Fase 1 de "Catalogo Maestro Nexo": guarda el giro del negocio en el
// servidor en vez de solo en localStorage (ver migracion
// 20260826_negocio_giros -- ese es el hallazgo real: hoy el giro
// elegido en Configuracion nunca llega aqui). Activa/desactiva UN giro
// sin tocar los demas -- la tabla ya soporta varios giros activos a la
// vez y el lado de lectura (/categorias-nexo, IA) ya los combina bien;
// lo unico que faltaba era dejar de forzar seleccion unica aqui, ahora
// que ferreteria/abarrotes/papeleria ya tienen arbol curado real
// (Fase 2). "activo:false" se rechaza si es el ultimo giro activo del
// negocio -- nunca puede quedarse sin ninguno.
app.put("/negocio-actual/giro", requerirAccesoNegocio, async (req, res) => {
    try {
        const negocio = await negocioActual(req);
        const giro = String(req.body?.giro || "").trim().toLowerCase();
        const activo = req.body?.activo === undefined ? true : Boolean(req.body.activo);

        if (!GIROS_NEGOCIO_VALIDOS.has(giro)) {
            res.status(400).json({ ok: false, error: "Giro invalido" });
            return;
        }

        // El tipo principal (negocios.giro) define como se ve y se comporta Nexo:
        // no se apaga desde aqui (ver PUT /negocio-actual/perfil).
        if (!activo && giro === String(negocio.giro || "").trim().toLowerCase()) {
            res.status(400).json({ ok: false, error: "Ese es el tipo principal de tu negocio y no se puede quitar. Si necesitas cambiarlo, escribenos." });
            return;
        }

        if (!activo) {
            const restantes = await pool.query(
                `SELECT count(*)::int AS total FROM public.negocio_giros WHERE negocio_id = $1 AND activo = true AND giro <> $2`,
                [negocio.id, giro]
            );

            if (restantes.rows[0].total === 0) {
                res.status(400).json({ ok: false, error: "Debe quedar al menos un giro activo" });
                return;
            }
        }

        await pool.query(
            `INSERT INTO public.negocio_giros (negocio_id, giro, activo) VALUES ($1, $2, $3)
             ON CONFLICT (negocio_id, giro) DO UPDATE SET activo = $3`,
            [negocio.id, giro, activo]
        );

        const girosActivos = await pool.query(
            `SELECT giro FROM public.negocio_giros WHERE negocio_id = $1 AND activo = true ORDER BY giro`,
            [negocio.id]
        );

        res.json({ ok: true, giro, activo, girosActivos: girosActivos.rows.map(fila => fila.giro) });
    } catch (error) {
        responderError(res, error);
    }
});

// Tipo de negocio ESTRICTO (perfil). negocios.giro es el tipo principal: define
// que menu, que formulario y que avisos ve el negocio (abarrotes, ferreteria...).
//
// Solo se puede definir mientras el asistente de inicio no se haya terminado:
// ahi la persona lo elige (con confirmacion) y despues queda fijo. Cambiarlo
// despues lo hace Nexo desde el panel de administrador, nunca el propio
// negocio (ni un empleado): por eso un negocio que ya existia, o que ya termino
// el asistente, recibe 409.
app.put("/negocio-actual/perfil", requerirAccesoNegocio, requerirPermiso(PERMISOS.ADMINISTRAR_USUARIOS), async (req, res) => {
    try {
        const negocio = await negocioActual(req);
        const perfil = String(req.body?.perfil || "").trim().toLowerCase();

        if (!GIROS_NEGOCIO_VALIDOS.has(perfil)) {
            res.status(400).json({ ok: false, error: "Tipo de negocio invalido" });
            return;
        }

        if (perfil === String(negocio.giro || "").trim().toLowerCase()) {
            res.json({ ok: true, perfil, sinCambios: true });
            return;
        }

        if (negocio.onboarding_completado_at) {
            res.status(409).json({ ok: false, error: "El tipo de negocio ya quedo definido. Para cambiarlo, escribenos y lo hacemos por ti." });
            return;
        }

        await pool.query(`UPDATE public.negocios SET giro = $1, updated_at = NOW() WHERE id = $2`, [perfil, negocio.id]);

        // El tipo principal siempre es un giro activo (sus categorias oficiales).
        await pool.query(
            `INSERT INTO public.negocio_giros (negocio_id, giro, activo) VALUES ($1, $2, true)
             ON CONFLICT (negocio_id, giro) DO UPDATE SET activo = true`,
            [negocio.id, perfil]
        );

        res.json({ ok: true, perfil });
    } catch (error) {
        responderError(res, error);
    }
});

// ---------------------------------------------------------------------
// Asistente de inicio (primer uso): estado y guardado por pasos.
//
// Solo el dueno / administrador (administrar_usuarios) lo ve y lo guarda:
// trae el correo de acceso de la cuenta y cambia datos del negocio.
// El giro, el nivel de precio y el logo/color se guardan por sus rutas de
// siempre (/giro, /nivel-precio, /marca); aqui van el resto de los datos,
// las respuestas de "como vendes" y la marca de "terminado".
// ---------------------------------------------------------------------

// Solo estas respuestas, solo estos valores: nunca lo que llegue en el body
// tal cual (es un JSONB que despues leen otras pantallas).
const RESPUESTAS_ASISTENTE_VALIDAS = {
    granel: ["si", "no"],
    fiado: ["si", "no"],
    caducidad: ["si", "no"],
    impresora: ["si", "no", "no_se"],
    lector: ["si", "no", "no_se"],
    cajon: ["si", "no", "no_se"],
    primerPaso: ["agregar_productos", "primera_venta", "inicio", "agregar_equipo"],
    practica: ["hecha", "saltada"]
};

async function estadoAsistenteInicio(negocioId) {
    const fila = await pool.query(
        `SELECT nombre, telefono, direccion, slogan, correo, correo_verificado, correo_negocio, color, giro,
                (logo IS NOT NULL AND logo <> '') AS tiene_logo,
                nivel_precio_por_defecto, onboarding_respuestas, onboarding_completado_at
           FROM public.negocios WHERE id = $1`,
        [negocioId]
    );
    const giros = await pool.query(
        `SELECT giro FROM public.negocio_giros WHERE negocio_id = $1 AND activo = true ORDER BY giro`,
        [negocioId]
    );
    const n = fila.rows[0];

    return {
        ok: true,
        completado: Boolean(n.onboarding_completado_at),
        completadoAt: n.onboarding_completado_at,
        respuestas: n.onboarding_respuestas || {},
        datos: {
            nombre: n.nombre || "",
            telefono: n.telefono || "",
            direccion: n.direccion || "",
            slogan: n.slogan || "",
            correoNegocio: n.correo_negocio || "",
            color: n.color || "",
            tieneLogo: Boolean(n.tiene_logo)
        },
        correoAcceso: n.correo || "",
        correoVerificado: Boolean(n.correo_verificado),
        nivelPrecio: n.nivel_precio_por_defecto,
        perfil: String(n.giro || "").trim().toLowerCase(),
        giros: giros.rows.map(f => f.giro)
    };
}

app.get("/negocio-actual/onboarding", requerirAccesoNegocio, requerirPermiso(PERMISOS.ADMINISTRAR_USUARIOS), async (req, res) => {
    try {
        const negocio = await negocioActual(req);
        res.json(await estadoAsistenteInicio(negocio.id));
    } catch (error) {
        responderError(res, error);
    }
});

app.put("/negocio-actual/onboarding", requerirAccesoNegocio, requerirPermiso(PERMISOS.ADMINISTRAR_USUARIOS), async (req, res) => {
    try {
        const negocio = await negocioActual(req);
        const datos = req.body?.datos && typeof req.body.datos === "object" ? req.body.datos : {};
        const respuestas = req.body?.respuestas && typeof req.body.respuestas === "object" ? req.body.respuestas : {};
        const tiene = (objeto, clave) => Object.prototype.hasOwnProperty.call(objeto, clave);

        const sets = [];
        const valores = [];
        const agregar = (columna, valor) => {
            valores.push(valor);
            sets.push(`${columna} = $${valores.length}`);
        };

        if (tiene(datos, "nombre")) {
            const nombre = limpiarTexto(datos.nombre, 140);
            if (nombre.length < 2) {
                res.status(400).json({ ok: false, error: "Escribe el nombre del negocio." });
                return;
            }
            agregar("nombre", nombre);
        }

        if (tiene(datos, "telefono")) agregar("telefono", limpiarTexto(datos.telefono, 40) || null);
        if (tiene(datos, "slogan")) agregar("slogan", limpiarTexto(datos.slogan, 120));

        if (tiene(datos, "correoNegocio")) {
            const correo = limpiarTexto(datos.correoNegocio, 140).toLowerCase();
            if (correo && !REGEX_CORREO.test(correo)) {
                res.status(400).json({ ok: false, error: "El correo del negocio no es valido." });
                return;
            }
            agregar("correo_negocio", correo);
        }

        // La direccion se geocodifica (mapa de Nexo Market) solo si cambio y no
        // es vacia; si el servicio gratuito no responde, la direccion se guarda
        // igual, sin coordenadas.
        if (tiene(datos, "direccion")) {
            const direccionNueva = limpiarTexto(datos.direccion, 180);

            if (direccionNueva !== (negocio.direccion || "")) {
                let coordenadas = null;

                if (direccionNueva) {
                    coordenadas = await require("./geocodificacion").geocodificarDireccion(direccionNueva).catch(() => null);
                }

                agregar("direccion", direccionNueva || null);
                agregar("direccion_lat", coordenadas ? coordenadas.lat : null);
                agregar("direccion_lng", coordenadas ? coordenadas.lng : null);
                sets.push("direccion_geocodificada_en = NOW()");
            }
        }

        // Respuestas de "como vendes": se mezclan con las que ya habia.
        const limpias = {};
        for (const [clave, permitidos] of Object.entries(RESPUESTAS_ASISTENTE_VALIDAS)) {
            if (tiene(respuestas, clave)) {
                if (!permitidos.includes(respuestas[clave])) {
                    res.status(400).json({ ok: false, error: `Respuesta no valida: ${clave}` });
                    return;
                }
                limpias[clave] = respuestas[clave];
            }
        }

        if (tiene(req.body || {}, "paso")) {
            const paso = Number(req.body.paso);
            if (Number.isInteger(paso) && paso >= 0 && paso <= 9) limpias.paso = paso;
        }

        if (Object.keys(limpias).length > 0) {
            valores.push(JSON.stringify(limpias));
            sets.push(`onboarding_respuestas = onboarding_respuestas || $${valores.length}::jsonb`);
        }

        if (req.body?.completado === true) {
            sets.push("onboarding_completado_at = COALESCE(onboarding_completado_at, NOW())");
        }

        if (sets.length > 0) {
            valores.push(negocio.id);
            await pool.query(
                `UPDATE public.negocios SET ${sets.join(", ")}, updated_at = NOW() WHERE id = $${valores.length}`,
                valores
            );
        }

        // Cuenta nueva: al terminar el asistente por primera vez queda con el menu simplificado (se apaga en Funciones nuevas).
        // Los negocios que ya existian no pasan por aqui (su asistente ya estaba terminado).
        if (req.body?.completado === true && !negocio.onboarding_completado_at) {
            try {
                await pool.query(`ALTER TABLE public.negocios ADD COLUMN IF NOT EXISTS funciones_beta JSONB NOT NULL DEFAULT '{}'::jsonb`);
                await pool.query(
                    `UPDATE public.negocios SET funciones_beta = jsonb_set(COALESCE(funciones_beta, '{}'::jsonb), '{menu_simplificado}', 'true'::jsonb)
                     WHERE id = $1 AND NOT (COALESCE(funciones_beta, '{}'::jsonb) ? 'menu_simplificado')`,
                    [negocio.id]
                );
            } catch (errorMenu) {
                console.warn("No se pudo dejar el menu simplificado por defecto:", errorMenu.message);
            }
        }

        // Lo contestado (peso, fiado, caducidad) decide que se ve. Solo cuentas que terminan el asistente desde ahora.
        if (req.body?.completado === true && !negocio.onboarding_completado_at) {
            await guardarPiezasAlTerminar(pool, negocio.id).catch(errorPiezas => console.warn("No se pudieron guardar las piezas:", errorPiezas.message));
        }

        res.json(await estadoAsistenteInicio(negocio.id));
    } catch (error) {
        responderError(res, error);
    }
});

registrarPiezasNegocio(app, pool, { requerirAccesoNegocio, negocioActual });

app.post("/api/clientes/registro", async (req, res) => {
    if (limpiarTexto(req.body?.empresaWeb, 200)) {
        return res.status(400).json({
            ok: false,
            error: "Solicitud invalida"
        });
    }

    if (limitadorRegistroPublico.bloqueado(req.ip)) {
        return res.status(429).json({
            ok: false,
            error: "Demasiadas solicitudes. Intenta de nuevo mas tarde."
        });
    }

    // Cuenta cada intento (exito o error) contra el limite de 5/hora -- no se llama
    // registrarExito() para este limitador, el tope aplica sin importar el resultado.
    limitadorRegistroPublico.registrarFallo(req.ip);

    const nombreNegocio = limpiarTexto(req.body?.nombreNegocio || req.body?.negocio, 140);
    const telefono = limpiarTexto(req.body?.telefono, 40);
    const correo = limpiarTexto(req.body?.correo, 140).toLowerCase();
    const password = String(req.body?.password || "");
    const confirmarPassword = String(req.body?.confirmarPassword || "");
    const ciudad = limpiarTexto(req.body?.ciudad || req.body?.direccion, 180);
    const nombreContacto = limpiarTexto(req.body?.nombreContacto || req.body?.nombre, 120);
    const giro = limpiarTexto(req.body?.giro, 80) || "ferreteria";
    // El plan lo decide el servidor: es un alta publica sin autenticacion y no puede pedir "pro".
    const plan = "prueba";
    // "Quiero vender en Market" (Fase 1 de vender en Market): cuenta con la funcion vendedor_market, sin punto de venta y oculta en Market hasta que Nexo la apruebe.
    const quiereVenderMarket = req.body?.quieroVenderMarket === true;

    // Validaciones que no necesitan tocar la base de datos se resuelven
    // antes de pedir una conexion del pool -- asi un intento con datos
    // invalidos no deja una conexion sin liberar.
    if (!nombreNegocio || !telefono) {
        return res.status(400).json({
            ok: false,
            error: "Nombre del negocio y telefono son requeridos"
        });
    }

    if (!correo || !REGEX_CORREO.test(correo)) {
        return res.status(400).json({
            ok: false,
            error: "Escribe un correo valido"
        });
    }

    if (password.length < 8) {
        return res.status(400).json({
            ok: false,
            error: "La contrasena debe tener al menos 8 caracteres"
        });
    }

    if (password !== confirmarPassword) {
        return res.status(400).json({
            ok: false,
            error: "Las contrasenas no coinciden"
        });
    }

    const client = await pool.connect();

    try {
        const correoExistente = await client.query(
            "SELECT 1 FROM public.negocios WHERE LOWER(correo) = $1 LIMIT 1",
            [correo]
        );

        if (correoExistente.rows.length > 0) {
            return res.status(409).json({
                ok: false,
                error: "Ya existe una cuenta con ese correo"
            });
        }

        const slugBase = normalizarSlug(nombreNegocio);

        await client.query("BEGIN");

        let slug = slugBase;
        let slugDisponible = false;
        for (let intento = 2; intento <= 50; intento += 1) {
            const existe = await client.query(
                "SELECT 1 FROM public.negocios WHERE slug = $1 LIMIT 1",
                [slug]
            );

            if (existe.rows.length === 0 && !SUBDOMINIOS_RESERVADOS.has(slug)) {
                slugDisponible = true;
                break;
            }

            slug = `${slugBase}-${intento}`;
        }

        if (!slugDisponible) {
            throw new Error("No se pudo generar un codigo unico para el negocio");
        }

        // Un negocio nuevo arranca vendiendo al PUBLICO. El default de la tabla
        // sigue siendo 'mayoreo' a proposito (es lo que usaban los negocios que
        // ya existian, ver 20260929_restaurar_nivel_precio_mayoreo.sql), pero un
        // cliente nuevo con precio publico y de mayoreo cobraria el de mayoreo a
        // todo el que llega al mostrador. Lo cambia en Configuracion si quiere.
        const negocio = await client.query(
            `
            INSERT INTO public.negocios
                (slug, nombre, giro, estado, plan, telefono, correo, password_hash, direccion, nivel_precio_por_defecto, updated_at)
            VALUES
                ($1, $2, $3, 'prueba', $4, $5, $6, $7, $8, 'publico', NOW())
            RETURNING *
            `,
            [slug, nombreNegocio, giro === "ambos" ? "ferreteria" : giro, plan, telefono, correo, hashPassword(password), ciudad || null]
        );

        if (quiereVenderMarket) {
            await client.query(`ALTER TABLE public.negocios ADD COLUMN IF NOT EXISTS market_estado TEXT, ADD COLUMN IF NOT EXISTS funciones_beta JSONB NOT NULL DEFAULT '{}'::jsonb`);
            await client.query(
                // 'activo' y no 'prueba': su pagina y Market solo muestran negocios activos. La puerta a Market sigue siendo la aprobacion.
                `UPDATE public.negocios SET funciones_beta = '{"vendedor_market": true}'::jsonb, market_estado = 'borrador', estado = 'activo' WHERE id = $1`,
                [negocio.rows[0].id]
            );
        }

        // Antes de esta migracion (Fase 1 de "Catalogo Maestro Nexo")
        // ningun negocio nuevo quedaba con fila en negocio_giros -- el
        // giro elegido en el registro se guardaba en negocios.giro pero
        // /categorias-nexo solo lo lee de aqui, asi que sin esta fila
        // el negocio arrancaba en ferreteria sin importar lo elegido.
        // "ambos" = ferreteria y abarrotes activos, igual que en las invitaciones.
        const girosActivos = giro === "ambos" ? ["ferreteria", "abarrotes"] : [GIROS_NEGOCIO_VALIDOS.has(giro) ? giro : "ferreteria"];
        for (const activo of girosActivos) {
            await client.query(
                `INSERT INTO public.negocio_giros (negocio_id, giro, activo) VALUES ($1, $2, true)`,
                [negocio.rows[0].id, activo]
            );
        }

        const licenciaKey = await generarLicenciaUnica(client);
        // Siempre 30 dias, nunca un valor que mande el cliente -- este
        // endpoint es publico y sin autenticacion, asi que un
        // "diasPrueba" leido del body dejaba a cualquiera pedir hasta
        // 90 dias de prueba con una sola peticion directa a la API,
        // sin pasar por el formulario (que nunca manda ese campo).
        // Un vendedor de Market no paga mensualidad (publicar es gratis, Nexo cobra comision por venta): su licencia no vence en la practica.
        const venceEnDias = quiereVenderMarket ? 3650 : DIAS_PRUEBA_PILOTO;

        const licencia = await client.query(
            `
            INSERT INTO public.licencias
                (negocio_id, license_key, estado, plan, fecha_vencimiento, gracia_dias, monto_mensual, notas, piloto, updated_at)
            VALUES
                ($1, $2, 'activa', $3, NOW() + ($4::int * INTERVAL '1 day'), 15, 0, $5, $6, NOW())
            RETURNING *
            `,
            [
                negocio.rows[0].id,
                licenciaKey,
                plan,
                venceEnDias,
                (quiereVenderMarket ? "Alta publica (vendedor de Market)" : "Alta publica") + (nombreContacto ? `. Contacto: ${nombreContacto}` : ""),
                // Con piloto=true el negocio ve "Tu prueba", recibe el aviso antes de que termine y puede pagar la cuota.
                !quiereVenderMarket
            ]
        );

        // No se crea ningun perfil de empleado aqui a proposito -- el
        // dueño lo crea el mismo (nombre + PIN que el elige) en su
        // primer inicio de sesion con correo/contrasena, via el nuevo
        // paso "Crea tu perfil de administrador" en el login
        // (mostrarPantallaDeEntradaPOS() en config-auth.js). Asi nadie
        // arranca con un PIN por defecto adivinable.

        const version = await client.query(
            `
            SELECT version, url_descarga, archivo
            FROM public.app_versiones
            WHERE canal = 'stable'
            AND plataforma = 'windows'
            AND publicada = true
            ORDER BY created_at DESC, id DESC
            LIMIT 1
            `
        );

        const tokenVerificacion = await crearVerificacionCorreo(client, negocio.rows[0].id, correo);

        await client.query("COMMIT");

        // El correo se manda ya fuera de la transaccion: si Resend falla,
        // el negocio de todos modos quedo creado -- el usuario puede pedir
        // que se lo reenvien desde /cuenta/reenviar-verificacion.
        enviarCorreoVerificacion(
            correo,
            nombreNegocio,
            `${urlBase(req)}/verificar-correo/${tokenVerificacion}`
        ).catch(error => console.warn("No se pudo enviar el correo de verificacion", error.message));

        const latest = version.rows[0] || null;

        // Aviso a Nexo de cada alta nueva (el registro es abierto, nadie la aprueba antes).
        Promise.resolve(enviarCorreoAvisoPiloto({
            asunto: `Cuenta nueva: ${nombreNegocio}`,
            titulo: "Alguien creo su cuenta desde la pagina",
            lineas: [["Negocio", nombreNegocio], ["Giro", giro], ["WhatsApp", telefono], ["Correo", correo], ["Vende en Market", quiereVenderMarket ? "si" : "no"]]
        })).catch(error => console.warn("No se pudo avisar la cuenta nueva", error.message));

        res.status(201).json({
            ok: true,
            negocio: {
                id: negocio.rows[0].id,
                slug: negocio.rows[0].slug,
                nombre: negocio.rows[0].nombre,
                estado: negocio.rows[0].estado,
                plan: negocio.rows[0].plan,
                correo,
                correoVerificado: false
            },
            licencia: {
                licenseKey: licencia.rows[0].license_key,
                estado: licencia.rows[0].estado,
                plan: licencia.rows[0].plan,
                modo: calcularModoLicencia(licencia.rows[0]),
                fechaVencimiento: licencia.rows[0].fecha_vencimiento,
                graciaDias: licencia.rows[0].gracia_dias
            },
            modo: quiereVenderMarket ? "vendedor_market" : "punto_de_venta",
            appUrl: "https://app.nexoposoficial.com",
            instalador: {
                version: latest?.version || config.appVersion,
                url: latest?.url_descarga || "/downloads/NexoPOS_Setup_1.0.0.exe",
                archivo: latest?.archivo || "NexoPOS_Setup_1.0.0.exe"
            }
        });
    } catch (error) {
        await client.query("ROLLBACK");

        responderError(res, error);
    } finally {
        client.release();
    }
});

// Formulario de "quiero informacion" del sitio publico -- a
// diferencia de /api/clientes/registro, NUNCA pide contrasena ni crea
// una cuenta. Solo guarda el lead y avisa por correo; el dueno le da
// seguimiento a mano (WhatsApp, llamada, etc.).
app.post("/api/contacto-landing", async (req, res) => {
    if (limpiarTexto(req.body?.empresaWeb, 200)) {
        res.status(400).json({ ok: false, error: "Solicitud invalida" });
        return;
    }

    if (limitadorContactoLanding.bloqueado(req.ip)) {
        res.status(429).json({
            ok: false,
            error: "Demasiadas solicitudes. Intenta de nuevo mas tarde."
        });
        return;
    }

    limitadorContactoLanding.registrarFallo(req.ip);

    const nombre = limpiarTexto(req.body?.nombre, 140);
    const negocio = limpiarTexto(req.body?.negocio, 140);
    const telefono = limpiarTexto(req.body?.telefono, 40);
    const correo = limpiarTexto(req.body?.correo, 140).toLowerCase();
    const mensaje = limpiarTexto(req.body?.mensaje, 500);

    if (!nombre) {
        res.status(400).json({ ok: false, error: "Escribe tu nombre" });
        return;
    }

    if (!telefono && !correo) {
        res.status(400).json({ ok: false, error: "Deja un telefono o un correo para contactarte" });
        return;
    }

    if (correo && !REGEX_CORREO.test(correo)) {
        res.status(400).json({ ok: false, error: "Escribe un correo valido" });
        return;
    }

    try {
        await pool.query(
            `INSERT INTO public.contactos_landing (nombre, negocio, telefono, correo, mensaje, ip)
             VALUES ($1, $2, $3, $4, $5, $6)`,
            [nombre, negocio, telefono, correo, mensaje, req.ip]
        );

        enviarCorreoLeadLanding({ nombre, negocio, telefono, correo, mensaje })
            .catch(error => console.warn("No se pudo enviar el aviso de lead", error.message));

        if (correo) {
            // El formulario manda "Giro: X | Ciudad: Y | ..." dentro de mensaje: de ahi sale el giro que eligio.
            const giroElegido = (/(?:^|\|\s*)Giro:\s*([^|]+)/i.exec(mensaje) || [])[1] || "";

            enviarCorreoConfirmacionLead(correo, nombre, giroElegido.trim())
                .catch(error => console.warn("No se pudo enviar la confirmacion al lead", error.message));
        }

        res.status(201).json({ ok: true });
    } catch (error) {
        responderError(res, error);
    }
});

// Mismos numeros reales que LIMITES_NIVEL3_POR_PLAN en ia-server.js --
// se repiten aqui (no se importa el modulo completo) porque esta ruta
// es publica y solo necesita esta constante, no el resto de ia-server.js.
const LIMITES_NIVEL3_POR_PLAN_PUBLICO = { basico: 0, plus: 50, pro: 500 };

// Comparativa de planes para la pagina publica -- sin autenticacion,
// solo lectura, alimenta el modal "Ver detalles" de cada plan.
app.get("/api/planes-publico", async (_req, res) => {
    try {
        const planes = await listarPlanes();
        const catalogo = await listarCatalogoFunciones();
        const catalogoActivo = catalogo.filter(f => f.estado === "activo");

        const resultado = await Promise.all(planes.map(async plan => {
            const funciones = await funcionesDelPlan(plan.clave);
            const porCategoria = {};

            for (const f of catalogoActivo) {
                const entrada = funciones.find(x => x.clave === f.clave);
                if (!porCategoria[f.categoria_nombre]) porCategoria[f.categoria_nombre] = [];
                porCategoria[f.categoria_nombre].push({
                    nombre: f.nombre,
                    incluido: entrada?.incluido || false,
                    limite: entrada?.limite_numerico ?? null
                });
            }

            return {
                clave: plan.clave,
                nombre: plan.nombre,
                descripcion: plan.descripcion,
                categorias: Object.entries(porCategoria).map(([nombre, funciones]) => ({ nombre, funciones })),
                nexoIA: { limiteNivel3: LIMITES_NIVEL3_POR_PLAN_PUBLICO[plan.clave] ?? 0 }
            };
        }));

        res.json({ ok: true, planes: resultado });
    } catch (error) {
        responderError(res, error);
    }
});

// Se abre desde el enlace del correo (fuera del SPA), asi que responde
// una pagina HTML sencilla en vez de JSON.
function paginaCorreoHtml(titulo, mensaje, exito) {
    return `
    <!doctype html>
    <html lang="es">
    <head>
        <meta charset="utf-8">
        <title>${titulo} -- Nexo</title>
        <meta name="viewport" content="width=device-width, initial-scale=1">
    </head>
    <body style="margin:0;background:#f4f5f7;font-family:Segoe UI,Arial,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;">
        <div style="max-width:420px;margin:24px;background:#fff;border-radius:16px;padding:32px;text-align:center;border:1px solid #e4e7ec;">
            <div style="width:56px;height:56px;border-radius:50%;margin:0 auto 16px;display:flex;align-items:center;justify-content:center;font-size:28px;background:${exito ? "#dcfce7" : "#fee2e2"};color:${exito ? "#16a34a" : "#dc2626"};">${exito ? "OK" : "!"}</div>
            <h1 style="font-size:20px;margin:0 0 8px;color:#101828;">${titulo}</h1>
            <p style="color:#667085;font-size:14px;line-height:1.5;margin:0;">${mensaje}</p>
        </div>
    </body>
    </html>
    `;
}

app.get("/verificar-correo/:token", async (req, res) => {
    try {
        const tokenHash = hashTokenSeguro(req.params.token);

        const fila = await pool.query(
            `
            SELECT v.id, v.negocio_id, v.correo, n.nombre AS negocio_nombre
            FROM public.verificaciones_correo v
            JOIN public.negocios n ON n.id = v.negocio_id
            WHERE v.token_hash = $1 AND v.usado_at IS NULL AND v.expira_at > NOW()
            LIMIT 1
            `,
            [tokenHash]
        );

        if (fila.rows.length === 0) {
            res.status(400).send(paginaCorreoHtml(
                "Enlace invalido o vencido",
                "Pide que te reenvien el correo de verificacion desde la pantalla de Cuenta e intenta de nuevo.",
                false
            ));
            return;
        }

        const verificacion = fila.rows[0];

        await pool.query(
            `UPDATE public.negocios SET correo_verificado = true, correo = $1, updated_at = NOW() WHERE id = $2`,
            [verificacion.correo, verificacion.negocio_id]
        );

        await pool.query(
            `UPDATE public.verificaciones_correo SET usado_at = NOW() WHERE id = $1`,
            [verificacion.id]
        );

        enviarCorreoBienvenida(verificacion.correo, verificacion.negocio_nombre, `${urlBase(req)}/`).catch(() => {});

        res.send(paginaCorreoHtml(
            "Correo verificado",
            "Tu correo quedo confirmado. Ya puedes cerrar esta ventana e iniciar sesion en Nexo.",
            true
        ));
    } catch (error) {
        console.error(error);
        res.status(500).send(paginaCorreoHtml("No se pudo verificar", "Ocurrio un error inesperado. Intenta de nuevo o pide un nuevo enlace.", false));
    }
});

// Pagina que se abre desde el correo de activacion de cuenta (Fase 7,
// migracion de negocios que ya existian antes del login por correo).
// El token en la URL ya es la prueba de que el dueno recibio el
// correo -- por eso aqui se pide contrasena directo, sin pedir un
// codigo aparte. Reusa /cuenta/restablecer-password tal cual, mismo
// mecanismo que "olvide mi contrasena".
app.get("/activar-cuenta/:token", async (req, res) => {
    try {
        const fila = await pool.query(
            `
            SELECT r.id, n.nombre, n.correo
            FROM public.restablecimientos_password r
            JOIN public.negocios n ON n.id = r.negocio_id
            WHERE r.codigo_hash = $1 AND r.usado_at IS NULL AND r.expira_at > NOW()
            LIMIT 1
            `,
            [hashTokenSeguro(req.params.token)]
        );

        if (fila.rows.length === 0) {
            res.status(400).send(paginaCorreoHtml(
                "Enlace invalido o vencido",
                "Pide que te manden un nuevo correo de activacion e intenta de nuevo.",
                false
            ));
            return;
        }

        const limpiar = valor => String(valor ?? "")
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;");

        res.send(`
        <!doctype html>
        <html lang="es">
        <head>
            <meta charset="utf-8">
            <title>Crea tu contrasena -- Nexo</title>
            <meta name="viewport" content="width=device-width, initial-scale=1">
        </head>
        <body style="margin:0;background:#f4f5f7;font-family:Segoe UI,Arial,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;">
            <div style="max-width:420px;margin:24px;width:100%;background:#fff;border-radius:16px;padding:32px;border:1px solid #e4e7ec;">
                <h1 style="font-size:20px;margin:0 0 6px;color:#101828;">Crea tu contrasena</h1>
                <p style="color:#667085;font-size:14px;margin:0 0 20px;">${limpiar(fila.rows[0].nombre)} -- ${limpiar(fila.rows[0].correo)}</p>
                <div id="error" style="display:none;margin-bottom:14px;padding:10px 12px;border-radius:10px;background:#fee2e2;color:#dc2626;font-size:13px;"></div>
                <input id="password" type="password" placeholder="Contrasena (minimo 8 caracteres)" style="width:100%;box-sizing:border-box;min-height:44px;padding:0 14px;margin-bottom:10px;border:1px solid #dbe3ef;border-radius:10px;font-size:14px;">
                <input id="confirmar" type="password" placeholder="Confirmar contrasena" style="width:100%;box-sizing:border-box;min-height:44px;padding:0 14px;margin-bottom:16px;border:1px solid #dbe3ef;border-radius:10px;font-size:14px;">
                <button id="btnActivar" style="width:100%;min-height:46px;border:0;border-radius:10px;background:#0d6efd;color:#fff;font-weight:700;font-size:15px;cursor:pointer;">Crear contrasena</button>
            </div>
            <script>
                document.getElementById("btnActivar").addEventListener("click", async () => {
                    const password = document.getElementById("password").value;
                    const confirmarPassword = document.getElementById("confirmar").value;
                    const cajaError = document.getElementById("error");
                    cajaError.style.display = "none";
                    try {
                        const respuesta = await fetch("/cuenta/restablecer-password", {
                            method: "POST",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({
                                tokenRestablecimiento: ${JSON.stringify(req.params.token)},
                                password,
                                confirmarPassword
                            })
                        });
                        const datos = await respuesta.json();
                        if (!datos.ok) {
                            cajaError.textContent = datos.error || "No se pudo crear tu contrasena.";
                            cajaError.style.display = "block";
                            return;
                        }
                        document.body.innerHTML = '<div style="max-width:420px;margin:24px;width:100%;background:#fff;border-radius:16px;padding:32px;border:1px solid #e4e7ec;text-align:center;font-family:Segoe UI,Arial,sans-serif;"><h1 style="font-size:20px;color:#101828;">Listo</h1><p style="color:#667085;font-size:14px;">Tu contrasena quedo creada. Ya puedes cerrar esta ventana e iniciar sesion en Nexo con tu correo y tu nueva contrasena.</p></div>';
                    } catch (error) {
                        cajaError.textContent = "No se pudo conectar. Revisa tu internet e intenta de nuevo.";
                        cajaError.style.display = "block";
                    }
                });
            </script>
        </body>
        </html>
        `);
    } catch (error) {
        console.error(error);
        res.status(500).send(paginaCorreoHtml("No se pudo cargar", "Ocurrio un error inesperado. Intenta de nuevo o pide un nuevo enlace.", false));
    }
});

app.post("/cuenta/reenviar-verificacion", async (req, res) => {
    if (limitadorReenviarVerificacion.bloqueado(req.ip)) {
        return res.status(429).json({ ok: false, error: "Demasiadas solicitudes. Intenta de nuevo mas tarde." });
    }

    limitadorReenviarVerificacion.registrarFallo(req.ip);

    const correo = limpiarTexto(req.body?.correo, 140).toLowerCase();

    if (!correo || !REGEX_CORREO.test(correo)) {
        return res.status(400).json({ ok: false, error: "Escribe un correo valido" });
    }

    try {
        const negocio = await pool.query(
            "SELECT id, nombre, correo_verificado FROM public.negocios WHERE LOWER(correo) = $1 LIMIT 1",
            [correo]
        );

        // Respuesta identica exista o no la cuenta / ya este verificada,
        // para no revelar que correos estan registrados.
        if (negocio.rows.length === 0 || negocio.rows[0].correo_verificado) {
            res.json({ ok: true });
            return;
        }

        const token = await crearVerificacionCorreo(pool, negocio.rows[0].id, correo);

        await enviarCorreoVerificacion(correo, negocio.rows[0].nombre, `${urlBase(req)}/verificar-correo/${token}`);

        res.json({ ok: true });
    } catch (error) {
        responderError(res, error);
    }
});

// Busquedas compartidas por token, reusadas por requerirSesionCuenta,
// requerirDispositivoVinculado y requerirAccesoNegocio -- una sola
// version de cada consulta en vez de repetirla en los tres.
async function buscarNegocioPorTokenCuenta(token) {
    const fila = await pool.query(
        `
        SELECT s.id AS sesion_id, n.id AS negocio_id, n.slug, n.nombre, n.correo, n.correo_verificado,
               s.persona_id, s.rol, p.nombre AS persona_nombre
        FROM public.sesiones_cuenta s
        JOIN public.negocios n ON n.id = s.negocio_id
        LEFT JOIN public.personas p ON p.id = s.persona_id
        WHERE s.token_hash = $1 AND s.revocado_at IS NULL
        LIMIT 1
        `,
        [hashTokenSeguro(token)]
    );

    if (fila.rows.length === 0) return null;

    pool.query(
        `UPDATE public.sesiones_cuenta SET ultimo_uso_at = NOW() WHERE id = $1`,
        [fila.rows[0].sesion_id]
    ).catch(() => {});

    return fila.rows[0];
}

async function buscarNegocioPorTokenDispositivo(token) {
    const fila = await pool.query(
        `
        SELECT d.id AS dispositivo_id, n.id AS negocio_id, n.slug, n.nombre
        FROM public.dispositivos_vinculados d
        JOIN public.negocios n ON n.id = d.negocio_id
        WHERE d.token_hash = $1 AND d.revocado_at IS NULL
        LIMIT 1
        `,
        [hashTokenSeguro(token)]
    );

    if (fila.rows.length === 0) return null;

    pool.query(
        `UPDATE public.dispositivos_vinculados SET ultimo_uso_at = NOW() WHERE id = $1`,
        [fila.rows[0].dispositivo_id]
    ).catch(() => {});

    return fila.rows[0];
}

// Middleware para las rutas de /cuenta/* que requieren haber iniciado
// sesion con correo/contrasena -- separado por completo del PIN local
// del cajero y de la resolucion de negocio por token de dispositivo
// que usan las rutas operativas del POS (ver requerirAccesoNegocio).
async function requerirSesionCuenta(req, res, next) {
    const encabezado = req.headers.authorization || "";
    const token = encabezado.startsWith("Bearer ") ? encabezado.slice(7).trim() : "";

    if (!token) {
        res.status(401).json({ ok: false, error: "Sesion requerida" });
        return;
    }

    try {
        const negocio = await buscarNegocioPorTokenCuenta(token);

        if (!negocio) {
            res.status(401).json({ ok: false, error: "Sesion invalida o cerrada" });
            return;
        }

        req.negocioAutenticado = negocio;
        req.sesionCuentaId = negocio.sesion_id;
        next();
    } catch (error) {
        responderError(res, error);
    }
}

app.post("/cuenta/login", async (req, res) => {
    const correo = limpiarTexto(req.body?.correo, 140).toLowerCase();
    const password = String(req.body?.password || "");

    if (!correo || !password) {
        res.status(400).json({ ok: false, error: "Correo y contrasena son requeridos" });
        return;
    }

    if (limitadorLoginCuenta.bloqueado(req.ip) || limitadorLoginCuenta.bloqueado(correo)) {
        res.status(429).json({ ok: false, error: "Demasiados intentos. Espera unos minutos e intenta de nuevo." });
        return;
    }

    try {
        const negocio = await pool.query(
            "SELECT id, slug, nombre, correo, correo_verificado, password_hash, giro FROM public.negocios WHERE LOWER(correo) = $1 LIMIT 1",
            [correo]
        );

        const fila = negocio.rows[0] || null;
        const valido = Boolean(fila && verificarPassword(password, fila.password_hash));

        // Siempre queda registrado el intento, exista o no la cuenta --
        // es la bitacora que alimenta "Ultimo acceso" en Cuenta.
        await pool.query(
            `INSERT INTO public.intentos_login (negocio_id, correo_intentado, ip, exito) VALUES ($1, $2, $3, $4)`,
            [fila?.id || null, correo, req.ip, valido]
        );

        if (!valido) {
            limitadorLoginCuenta.registrarFallo(req.ip);
            limitadorLoginCuenta.registrarFallo(correo);
            res.status(401).json({ ok: false, error: "Correo o contrasena incorrectos" });
            return;
        }

        if (!fila.correo_verificado) {
            // Contrasena correcta pero correo sin verificar todavia --
            // no cuenta como fallo de contrasena para el limitador (son
            // credenciales validas), pero tampoco se crea sesion.
            res.status(403).json({
                ok: false,
                error: "Verifica tu correo antes de iniciar sesion. Revisa tu bandeja de entrada o pide que te reenviemos el correo.",
                correoSinVerificar: true
            });
            return;
        }

        limitadorLoginCuenta.registrarExito(req.ip);
        limitadorLoginCuenta.registrarExito(correo);

        const tokenPlano = generarTokenSeguro();
        const dispositivo = limpiarTexto(req.headers["user-agent"], 200) || "Dispositivo desconocido";

        await pool.query(
            `INSERT INTO public.sesiones_cuenta (negocio_id, token_hash, dispositivo, ip) VALUES ($1, $2, $3, $4)`,
            [fila.id, hashTokenSeguro(tokenPlano), dispositivo, req.ip]
        );

        res.json({
            ok: true,
            token: tokenPlano,
            negocio: {
                slug: fila.slug,
                nombre: fila.nombre,
                correo: fila.correo,
                correoVerificado: fila.correo_verificado,
                // El tipo de negocio decide el menu y los formularios (perfil-negocio.js): sin esto,
                // quien entra con correo y contrasena nunca recibia su perfil.
                giro: fila.giro
            }
        });
    } catch (error) {
        responderError(res, error);
    }
});

app.post("/cuenta/logout", requerirSesionCuenta, async (req, res) => {
    try {
        await pool.query(
            `UPDATE public.sesiones_cuenta SET revocado_at = NOW() WHERE id = $1`,
            [req.sesionCuentaId]
        );

        res.json({ ok: true });
    } catch (error) {
        responderError(res, error);
    }
});

app.post("/cuenta/logout-todos", requerirSesionCuenta, async (req, res) => {
    try {
        await pool.query(
            `UPDATE public.sesiones_cuenta SET revocado_at = NOW() WHERE negocio_id = $1 AND revocado_at IS NULL`,
            [req.negocioAutenticado.negocio_id]
        );

        res.json({ ok: true });
    } catch (error) {
        responderError(res, error);
    }
});

app.post("/cuenta/sesiones/:id/cerrar", requerirSesionCuenta, async (req, res) => {
    try {
        await pool.query(
            `UPDATE public.sesiones_cuenta SET revocado_at = NOW() WHERE id = $1 AND negocio_id = $2`,
            [Number(req.params.id), req.negocioAutenticado.negocio_id]
        );

        res.json({ ok: true });
    } catch (error) {
        responderError(res, error);
    }
});

app.get("/cuenta/sesiones", requerirSesionCuenta, async (req, res) => {
    try {
        const filas = await pool.query(
            `
            SELECT id, dispositivo, ip, creado_at, ultimo_uso_at
            FROM public.sesiones_cuenta
            WHERE negocio_id = $1 AND revocado_at IS NULL
            ORDER BY ultimo_uso_at DESC
            `,
            [req.negocioAutenticado.negocio_id]
        );

        res.json({
            ok: true,
            sesiones: filas.rows.map(fila => ({
                id: fila.id,
                dispositivo: fila.dispositivo,
                ip: fila.ip,
                creadoAt: fila.creado_at,
                ultimoUsoAt: fila.ultimo_uso_at,
                actual: fila.id === req.sesionCuentaId
            }))
        });
    } catch (error) {
        responderError(res, error);
    }
});

// Centro de seguridad (Fase "Finanzas avanzadas real" + Centro de
// seguridad, ver plan) -- valor nuevo genuino, no prometido hoy en la
// pagina de precios, exclusivo Pro (clave ya sembrada desde hace
// semanas en catalogo_funciones, sin usar todavia). Nunca re-canda
// Sesiones/Dispositivos (arriba/abajo, gratis para cualquier plan) --
// solo agrega dos vistas que hoy nadie puede consultar: la bitacora de
// acciones delicadas (bitacora_acciones, se llena desde hace semanas
// pero nunca tuvo un lector) y los intentos de acceso a la cuenta
// (intentos_login, igual).
app.get("/cuenta/centro-seguridad/estado", requerirSesionCuenta, async (req, res) => {
    try {
        const { incluido } = await funcionDelPlan(req.negocioAutenticado.negocio_id, "centro_seguridad.panel_unificado");
        res.json({ ok: true, disponibleEnPlan: incluido });
    } catch (error) {
        responderError(res, error);
    }
});

app.get(
    "/cuenta/bitacora",
    requerirSesionCuenta,
    requerirFuncionPlan("centro_seguridad.panel_unificado", "El Centro de seguridad esta disponible desde el plan Pro."),
    async (req, res) => {
        try {
            const filas = await pool.query(
                `
                SELECT b.id, b.accion, b.detalle, b.created_at, e.nombre AS empleado_nombre
                FROM public.bitacora_acciones b
                LEFT JOIN public.empleados e ON e.id = b.empleado_id
                WHERE b.negocio_id = $1
                ORDER BY b.created_at DESC
                LIMIT 50
                `,
                [req.negocioAutenticado.negocio_id]
            );

            res.json({
                ok: true,
                acciones: filas.rows.map(fila => ({
                    id: fila.id,
                    accion: fila.accion,
                    detalle: fila.detalle,
                    empleadoNombre: fila.empleado_nombre,
                    creadoAt: fila.created_at
                }))
            });
        } catch (error) {
            responderError(res, error);
        }
    }
);

app.get(
    "/cuenta/intentos-acceso",
    requerirSesionCuenta,
    requerirFuncionPlan("centro_seguridad.panel_unificado", "El Centro de seguridad esta disponible desde el plan Pro."),
    async (req, res) => {
        try {
            const negocioId = req.negocioAutenticado.negocio_id;

            const filas = await pool.query(
                `
                SELECT ip, exito, creado_at
                FROM public.intentos_login
                WHERE negocio_id = $1
                ORDER BY creado_at DESC
                LIMIT 50
                `,
                [negocioId]
            );

            // Una sola regla honesta y explicada en la pantalla -- nunca
            // se insinua deteccion de anomalias sofisticada que no existe.
            const fallidosRecientes = await pool.query(
                `
                SELECT COUNT(*) AS total
                FROM public.intentos_login
                WHERE negocio_id = $1 AND exito = false AND creado_at >= NOW() - INTERVAL '24 hours'
                `,
                [negocioId]
            );

            res.json({
                ok: true,
                intentos: filas.rows.map(fila => ({
                    ip: fila.ip,
                    exito: fila.exito,
                    creadoAt: fila.creado_at
                })),
                alertaIntentosFallidos: Number(fallidosRecientes.rows[0].total || 0) >= 3
            });
        } catch (error) {
            responderError(res, error);
        }
    }
);

app.get("/cuenta/ultimo-acceso", requerirSesionCuenta, async (req, res) => {
    try {
        const fila = await pool.query(
            `
            SELECT ip, creado_at FROM public.intentos_login
            WHERE negocio_id = $1 AND exito = true
            ORDER BY creado_at DESC
            LIMIT 1 OFFSET 1
            `,
            [req.negocioAutenticado.negocio_id]
        );

        res.json({
            ok: true,
            ultimoAcceso: fila.rows[0]
                ? { ip: fila.rows[0].ip, fecha: fila.rows[0].creado_at }
                : null
        });
    } catch (error) {
        responderError(res, error);
    }
});

// Middleware para las rutas de /dispositivo/* -- token distinto del
// de /cuenta/* a proposito: la sesion de cuenta es el login personal
// del administrador (se puede cerrar sin afectar la caja), mientras
// que el token de dispositivo representa que ESTA COMPUTADORA
// pertenece al negocio y vive mucho mas tiempo (hasta que se
// desvincule a mano). Header propio para no mezclarlos.
async function requerirDispositivoVinculado(req, res, next) {
    const token = limpiarTexto(req.headers["x-dispositivo-token"], 200);

    if (!token) {
        res.status(401).json({ ok: false, error: "Este equipo no esta vinculado" });
        return;
    }

    try {
        const negocio = await buscarNegocioPorTokenDispositivo(token);

        if (!negocio) {
            res.status(401).json({ ok: false, error: "Este equipo no esta vinculado o fue desvinculado" });
            return;
        }

        req.negocioDispositivo = negocio;
        req.dispositivoTokenPlano = token;
        next();
    } catch (error) {
        responderError(res, error);
    }
}

// Middleware para las ~70 rutas operativas del POS (productos, ventas,
// creditos, caja, reportes, etc.). Reemplaza la resolucion antigua por
// slug sin autenticar (tenant.js/asegurarNegocioActual): acepta el
// token de dispositivo (caso normal, la caja ya vinculada) o, si no
// hay, la sesion de cuenta del dueno (util para probar/administrar).
// Si ninguno es valido, la ruta nunca llega a tocar datos de ningun
// negocio.
async function requerirAccesoNegocio(req, res, next) {
    // Celular de un empleado con su propio acceso (solo las rutas permitidas): ver equipo-miembros.js
    if (req.headers["x-equipo-token"]) return require("./equipo-miembros").autorizar(pool, req, res, next);

    const tokenDispositivo = limpiarTexto(req.headers["x-dispositivo-token"], 200);
    const encabezadoAuth = req.headers.authorization || "";
    const tokenCuenta = encabezadoAuth.startsWith("Bearer ") ? encabezadoAuth.slice(7).trim() : "";

    if (!tokenDispositivo && !tokenCuenta) {
        res.status(401).json({
            ok: false,
            error: "Este equipo no esta vinculado. Vincula el equipo con tu cuenta para continuar.",
            equipoNoVinculado: true
        });
        return;
    }

    try {
        if (tokenDispositivo) {
            const negocio = await buscarNegocioPorTokenDispositivo(tokenDispositivo);

            if (negocio) {
                req.negocioDispositivo = negocio;
                req.dispositivoTokenPlano = tokenDispositivo;
                next();
                return;
            }
        }

        if (tokenCuenta) {
            const negocio = await buscarNegocioPorTokenCuenta(tokenCuenta);

            if (negocio) {
                req.negocioAutenticado = negocio;
                req.sesionCuentaId = negocio.sesion_id;
                next();
                return;
            }
        }

        res.status(401).json({
            ok: false,
            error: "Este equipo no esta vinculado o fue desvinculado.",
            equipoNoVinculado: true
        });
    } catch (error) {
        responderError(res, error);
    }
}

// Las rutas que sirven imagenes no pueden exigir el header
// Authorization/x-dispositivo-token -- un <img src="..."> nunca puede
// mandar headers propios. En vez de meter el token de sesion completo
// (valido para las ~70 rutas operativas) en la URL -- se veria en
// logs del servidor y en el historial del navegador -- se firma un
// token aparte, de un solo uso practico: solo sirve para ver LA foto
// de ESE producto, expira en minutos, y no da acceso a nada mas.
// El secreto vive solo en memoria (se regenera con cada arranque del
// servidor) porque no hace falta que sobreviva un reinicio: las URLs
// de imagen se regeneran cada vez que /productos responde.
const SECRETO_TOKEN_IMAGEN = crypto.randomBytes(32);
const DURACION_TOKEN_IMAGEN_MS = 15 * 60 * 1000;

// Fotos de producto: enlace de varios dias (ver fotos-token.js). Lo de arriba y esto de abajo es para empleados.
const tokenFotosProducto = require("./fotos-token").crearTokenFotosProducto(process.env.DATABASE_URL);
function firmarTokenImagen(negocioId, codigo) {
    return tokenFotosProducto.firmar(negocioId, codigo);
}

function firmarTokenImagenEmpleado(negocioId, codigo) {
    const expiraEn = Date.now() + DURACION_TOKEN_IMAGEN_MS;
    const payload = `${negocioId}:${codigo}:${expiraEn}`;
    const firma = crypto.createHmac("sha256", SECRETO_TOKEN_IMAGEN).update(payload).digest("hex");
    return `${expiraEn}.${firma}`;
}

function verificarTokenImagenEmpleado(token, negocioId, codigo) {
    if (typeof token !== "string" || !token.includes(".")) return false;

    const [expiraEnTexto, firma] = token.split(".");
    const expiraEn = Number(expiraEnTexto);

    if (!Number.isFinite(expiraEn) || Date.now() > expiraEn || !firma) return false;

    const payload = `${negocioId}:${codigo}:${expiraEn}`;
    const esperada = crypto.createHmac("sha256", SECRETO_TOKEN_IMAGEN).update(payload).digest("hex");
    const bufferFirma = Buffer.from(firma);
    const bufferEsperada = Buffer.from(esperada);

    return bufferFirma.length === bufferEsperada.length && crypto.timingSafeEqual(bufferFirma, bufferEsperada);
}

// Variante de requerirAccesoNegocio solo para las rutas que sirven
// imagenes: intenta primero el header normal (por si algun dia se
// llaman por fetch), y si no hay header, cae al token de imagen
// firmado en la URL (?negocio=slug&token=...). El resto de las ~70
// rutas operativas siguen exigiendo el header, nunca la URL.
async function requerirAccesoNegocioImagen(req, res, next) {
    if (req.headers["x-dispositivo-token"] || req.headers.authorization) {
        return requerirAccesoNegocio(req, res, next);
    }

    const slug = limpiarTexto(req.query?.negocio, 120);
    const tokenImagen = limpiarTexto(req.query?.token, 200);
    const codigo = limpiarTexto(req.params?.codigo || req.params?.id, 120);

    if (!slug || !tokenImagen || !codigo) {
        res.status(401).json({ ok: false, error: "Enlace de imagen invalido o vencido." });
        return;
    }

    try {
        const resultado = await pool.query(
            `SELECT id FROM public.negocios WHERE slug = $1 LIMIT 1`,
            [slug]
        );

        const negocio = resultado.rows[0];

        const deEmpleado = String(req.route?.path || req.path).startsWith("/empleados/");
        const valido = negocio && (deEmpleado
            ? verificarTokenImagenEmpleado(tokenImagen, negocio.id, codigo)
            : tokenFotosProducto.verificar(tokenImagen, negocio.id, codigo));

        if (!valido) {
            res.status(401).json({ ok: false, error: "Enlace de imagen invalido o vencido." });
            return;
        }

        req.negocioDispositivo = { negocio_id: negocio.id };
        next();
    } catch (error) {
        responderError(res, error);
    }
}

// Conectar otra computadora con un codigo, sin dar la contrasena de la cuenta.
require("./computadoras-server").registrarRutas(app, pool, {
    requerirAccesoNegocio,
    negocioIdDeRequest: require("./plan-enforcement").negocioIdDeRequest,
    funcionDelPlan,
    validarPinAdministrador,
    generarToken: generarTokenSeguro,
    hashToken: hashTokenSeguro,
    responderError
});

require("./facturacion-cancelar").registrarRutas(app, {
    pool,
    requerirAccesoNegocio,
    negocioIdDeRequest: require("./plan-enforcement").negocioIdDeRequest,
    validarPinAdministrador,
    responderError
});

require("./cobro-sin-venta-server").registrarRutas(app, {
    requerirAccesoNegocio,
    negocioIdDeRequest: require("./plan-enforcement").negocioIdDeRequest,
    pool,
    validarPinAdministrador
});

require("./cobro-terminal-server").registrarRutas(app, {
    requerirAccesoNegocio,
    negocioIdDeRequest: require("./plan-enforcement").negocioIdDeRequest,
    pool,
    validarPinAdministrador
});

app.post("/dispositivo/vincular", requerirSesionCuenta, async (req, res) => {
    const nombreDispositivo = limpiarTexto(req.body?.nombreDispositivo, 120) ||
        limpiarTexto(req.headers["user-agent"], 200) ||
        "Equipo sin nombre";

    try {
        let { limite } = await funcionDelPlan(req.negocioAutenticado.negocio_id, "dispositivos.vincular");

        // El pago único cubre las computadoras que se compraron.
        const unico = await pool.query(
            `SELECT to_jsonb(l)->>'pago_unico' AS tipo FROM public.licencias l WHERE negocio_id = $1`,
            [req.negocioAutenticado.negocio_id]
        );
        const comprado = require("./compra-condiciones").PLANES_UNICOS[unico.rows[0]?.tipo];
        if (comprado) limite = comprado.equipos;

        if (limite !== null) {
            const vinculados = await pool.query(
                `SELECT COUNT(*) FROM public.dispositivos_vinculados WHERE negocio_id = $1 AND revocado_at IS NULL`,
                [req.negocioAutenticado.negocio_id]
            );

            if (Number(vinculados.rows[0].count) >= limite) {
                res.status(403).json({
                    ok: false,
                    error: `Tu plan permite hasta ${limite} equipo(s) vinculado(s). Mejora tu plan desde Cuenta para vincular mas.`,
                    requiereUpgrade: true,
                    funcion: "dispositivos.vincular"
                });
                return;
            }
        }

        const tokenPlano = generarTokenSeguro();

        await pool.query(
            `INSERT INTO public.dispositivos_vinculados (negocio_id, token_hash, nombre_dispositivo, vinculado_por_correo)
             VALUES ($1, $2, $3, $4)`,
            [req.negocioAutenticado.negocio_id, hashTokenSeguro(tokenPlano), nombreDispositivo, req.negocioAutenticado.correo]
        );

        res.json({ ok: true, token: tokenPlano });
    } catch (error) {
        responderError(res, error);
    }
});

app.post("/dispositivo/desvincular", requerirDispositivoVinculado, async (req, res) => {
    const correo = limpiarTexto(req.body?.correo, 140).toLowerCase();
    const password = String(req.body?.password || "");

    if (!correo || !password) {
        res.status(400).json({ ok: false, error: "Confirma tu correo y contrasena para desvincular este equipo" });
        return;
    }

    try {
        const negocio = await pool.query(
            "SELECT id, password_hash FROM public.negocios WHERE id = $1 AND LOWER(correo) = $2 LIMIT 1",
            [req.negocioDispositivo.negocio_id, correo]
        );

        if (negocio.rows.length === 0 || !verificarPassword(password, negocio.rows[0].password_hash)) {
            res.status(401).json({ ok: false, error: "Correo o contrasena incorrectos" });
            return;
        }

        await pool.query(
            `UPDATE public.dispositivos_vinculados SET revocado_at = NOW() WHERE id = $1`,
            [req.negocioDispositivo.dispositivo_id]
        );

        res.json({ ok: true });
    } catch (error) {
        responderError(res, error);
    }
});

app.get("/cuenta/dispositivos", requerirSesionCuenta, async (req, res) => {
    try {
        const filas = await pool.query(
            `
            SELECT id, nombre_dispositivo, creado_at, ultimo_uso_at
            FROM public.dispositivos_vinculados
            WHERE negocio_id = $1 AND revocado_at IS NULL
            ORDER BY ultimo_uso_at DESC
            `,
            [req.negocioAutenticado.negocio_id]
        );

        res.json({
            ok: true,
            dispositivos: filas.rows.map(fila => ({
                id: fila.id,
                nombre: fila.nombre_dispositivo,
                creadoAt: fila.creado_at,
                ultimoUsoAt: fila.ultimo_uso_at
            }))
        });
    } catch (error) {
        responderError(res, error);
    }
});

app.post("/cuenta/dispositivos/:id/revocar", requerirSesionCuenta, requerirFuncionPlan("dispositivos.revocacion_remota", "Revocar un equipo a distancia esta disponible desde el plan Plus."), async (req, res) => {
    try {
        await pool.query(
            `
            UPDATE public.dispositivos_vinculados SET revocado_at = NOW()
            WHERE id = $1 AND negocio_id = $2
            `,
            [Number(req.params.id), req.negocioAutenticado.negocio_id]
        );

        res.json({ ok: true });
    } catch (error) {
        responderError(res, error);
    }
});

app.put("/cuenta/dispositivos/:id/nombre", requerirSesionCuenta, async (req, res) => {
    try {
        const nombre = limpiarTexto(req.body?.nombre, 60);
        if (!nombre) { res.status(400).json({ error: "Escribe un nombre para el equipo." }); return; }

        const resultado = await pool.query(
            `
            UPDATE public.dispositivos_vinculados SET nombre_dispositivo = $1
            WHERE id = $2 AND negocio_id = $3 AND revocado_at IS NULL
            RETURNING id
            `,
            [nombre, Number(req.params.id), req.negocioAutenticado.negocio_id]
        );

        if (resultado.rowCount === 0) { res.status(404).json({ error: "Equipo no encontrado." }); return; }

        res.json({ ok: true, nombre });
    } catch (error) {
        responderError(res, error);
    }
});

const PALETA_AVATAR_EMPLEADO = [
    "#0d6efd", "#7c3aed", "#dc2626", "#ea580c", "#16a34a",
    "#0891b2", "#c026d3", "#4f46e5", "#0f766e", "#b45309"
];

function colorAvatarAleatorio() {
    return PALETA_AVATAR_EMPLEADO[Math.floor(Math.random() * PALETA_AVATAR_EMPLEADO.length)];
}

// La foto nunca viaja inline en el JSON del empleado (serian varios KB
// por fila en una lista que se pide seguido) -- solo una URL firmada
// hacia /empleados/:id/foto, mismo patron que fotos-producto: un
// <img src> no puede mandar el header x-dispositivo-token ni
// Authorization, asi que requerirAccesoNegocioImagen acepta tambien
// este token de un solo uso practico en la query string.
function urlFotoEmpleado(fila, negocio) {
    if (!fila.foto) return null;
    return `/empleados/${fila.id}/foto?negocio=${encodeURIComponent(negocio.slug)}&token=${firmarTokenImagenEmpleado(negocio.negocio_id, String(fila.id))}`;
}

function empleadoParaAdmin(fila, negocio) {
    return {
        id: fila.id,
        nombre: fila.nombre,
        rol: fila.rol,
        colorAvatar: fila.color_avatar,
        fotoUrl: urlFotoEmpleado(fila, negocio),
        activo: fila.activo,
        permisos: fila.permisos,
        widgets: fila.widgets,
        creadoAt: fila.creado_at,
        // Fase 3.2 del ecosistema Nexo: si este empleado ya vinculo su
        // propia cuenta Nexo (persona_id), aqui va el estado real de sus
        // permisos granulares en negocio_miembros -- lo que decide si
        // puede vender/hacer corte/etc desde /dueno. null = todavia no
        // vincula ninguna cuenta.
        vinculadoNexo: fila.persona_id !== null && fila.persona_id !== undefined,
        permisosNexo: fila.persona_id !== null && fila.persona_id !== undefined ? (fila.permisos_nexo || {}) : null,
        horarioLaboral: fila.horario_laboral || null
    };
}

function empleadoParaDispositivo(fila, negocio) {
    return {
        id: fila.id,
        nombre: fila.nombre,
        rol: fila.rol,
        colorAvatar: fila.color_avatar,
        fotoUrl: urlFotoEmpleado(fila, negocio),
        permisos: fila.permisos,
        widgets: fila.widgets,
        horarioLaboral: fila.horario_laboral || null,
        pinOffline: {
            salt: fila.pin_salt_offline,
            verificador: fila.pin_verificador_offline,
            iteraciones: PIN_OFFLINE_ITERACIONES
        }
    };
}

function validarPin(pin) {
    return /^[0-9]{4,6}$/.test(String(pin || ""));
}

const REGEX_HORA_HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

// Allowlist estricta, mismo criterio que permisos-nexo mas abajo:
// solo se aceptan los 7 dias conocidos, cada uno null (no trabaja) o
// {inicio, fin} en formato HH:MM valido -- nunca lo que venga en el
// body tal cual. undefined -> null (limpia el horario del empleado).
function limpiarHorarioLaboral(valor) {
    if (valor === null || valor === undefined) return null;
    if (typeof valor !== "object") return null;

    const limpio = {};

    for (const dia of DIAS_SEMANA_HORARIO) {
        const deDia = valor[dia];

        if (!deDia || typeof deDia !== "object") {
            limpio[dia] = null;
            continue;
        }

        const inicio = String(deDia.inicio || "");
        const fin = String(deDia.fin || "");

        limpio[dia] = REGEX_HORA_HHMM.test(inicio) && REGEX_HORA_HHMM.test(fin) && inicio < fin
            ? { inicio, fin }
            : null;
    }

    return limpio;
}

app.get("/cuenta/empleados", requerirSesionCuenta, requerirPermiso(PERMISOS.ADMINISTRAR_USUARIOS), async (req, res) => {
    try {
        const filas = await pool.query(
            `
            SELECT e.*, m.permisos AS permisos_nexo
            FROM public.empleados e
            LEFT JOIN public.negocio_miembros m
                ON m.persona_id = e.persona_id AND m.negocio_id = e.negocio_id AND m.activo = true
            WHERE e.negocio_id = $1
            ORDER BY e.creado_at ASC
            `,
            [req.negocioAutenticado.negocio_id]
        );

        res.json({ ok: true, empleados: filas.rows.map(f => empleadoParaAdmin(f, req.negocioAutenticado)) });
    } catch (error) {
        responderError(res, error);
    }
});

app.post("/cuenta/empleados", requerirSesionCuenta, requerirPermiso(PERMISOS.ADMINISTRAR_USUARIOS), async (req, res) => {
    const nombre = limpiarTexto(req.body?.nombre, 80);
    const rol = limpiarTexto(req.body?.rol, 40) || "Cajero";
    const pin = String(req.body?.pin || "");
    const permisos = req.body?.permisos && typeof req.body.permisos === "object" ? req.body.permisos : {};
    const widgets = req.body?.widgets && typeof req.body.widgets === "object" ? req.body.widgets : {};
    const horarioLaboral = limpiarHorarioLaboral(req.body?.horarioLaboral);

    if (!nombre) {
        res.status(400).json({ ok: false, error: "Escribe el nombre del empleado" });
        return;
    }

    if (!validarPin(pin)) {
        res.status(400).json({ ok: false, error: "El PIN debe tener entre 4 y 6 digitos" });
        return;
    }

    try {
        const empleadosPin = await funcionDelPlan(req.negocioAutenticado.negocio_id, "multiusuario.empleados_pin");

        if (empleadosPin.limite !== null) {
            // Los perfiles que vienen de "Mi equipo" no cuentan para el limite del plan.
            await require("./perfiles-mostrador").asegurar(pool);
            const activos = await pool.query(
                `SELECT COUNT(*) FROM public.empleados WHERE negocio_id = $1 AND activo = true AND equipo_miembro_id IS NULL`,
                [req.negocioAutenticado.negocio_id]
            );

            if (Number(activos.rows[0].count) >= empleadosPin.limite) {
                res.status(403).json({
                    ok: false,
                    error: `Tu plan permite hasta ${empleadosPin.limite} empleado(s) con PIN. Mejora tu plan desde Cuenta para agregar mas.`,
                    requiereUpgrade: true,
                    funcion: "multiusuario.empleados_pin"
                });
                return;
            }
        }

        const permisosGranulares = await funcionDelPlan(req.negocioAutenticado.negocio_id, "multiusuario.permisos_granulares");
        const permisosAGuardar = permisosGranulares.incluido ? permisos : {};

        const offline = generarVerificadorPinOffline(pin);

        const fila = await pool.query(
            `
            INSERT INTO public.empleados
                (negocio_id, nombre, rol, pin_hash, pin_verificador_offline, pin_salt_offline, color_avatar, permisos, widgets, horario_laboral)
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
            RETURNING *
            `,
            [
                req.negocioAutenticado.negocio_id,
                nombre,
                rol,
                hashPassword(pin),
                offline.verificador,
                offline.salt,
                colorAvatarAleatorio(),
                JSON.stringify(permisosAGuardar),
                JSON.stringify(widgets),
                horarioLaboral ? JSON.stringify(horarioLaboral) : null
            ]
        );

        res.status(201).json({ ok: true, empleado: empleadoParaAdmin(fila.rows[0], req.negocioAutenticado) });
    } catch (error) {
        responderError(res, error);
    }
});

app.put("/cuenta/empleados/:id", requerirSesionCuenta, requerirPermiso(PERMISOS.ADMINISTRAR_USUARIOS), async (req, res) => {
    const id = Number(req.params.id);

    try {
        const actual = await pool.query(
            `SELECT * FROM public.empleados WHERE id = $1 AND negocio_id = $2 LIMIT 1`,
            [id, req.negocioAutenticado.negocio_id]
        );

        if (actual.rows.length === 0) {
            res.status(404).json({ ok: false, error: "Empleado no encontrado" });
            return;
        }

        const fila = actual.rows[0];
        const nombre = req.body?.nombre !== undefined ? limpiarTexto(req.body.nombre, 80) : fila.nombre;
        const rol = req.body?.rol !== undefined ? (limpiarTexto(req.body.rol, 40) || fila.rol) : fila.rol;
        const activo = req.body?.activo !== undefined ? Boolean(req.body.activo) : fila.activo;
        const widgets = req.body?.widgets && typeof req.body.widgets === "object" ? req.body.widgets : fila.widgets;

        let permisos = req.body?.permisos && typeof req.body.permisos === "object" ? req.body.permisos : fila.permisos;
        if (req.body?.permisos !== undefined) {
            const permisosGranulares = await funcionDelPlan(req.negocioAutenticado.negocio_id, "multiusuario.permisos_granulares");
            if (!permisosGranulares.incluido) permisos = fila.permisos;
        }

        const horarioLaboral = req.body?.horarioLaboral !== undefined
            ? limpiarHorarioLaboral(req.body.horarioLaboral)
            : fila.horario_laboral;

        if (!nombre) {
            res.status(400).json({ ok: false, error: "Escribe el nombre del empleado" });
            return;
        }

        let pinHash = fila.pin_hash;
        let pinVerificador = fila.pin_verificador_offline;
        let pinSalt = fila.pin_salt_offline;

        if (req.body?.pin !== undefined && req.body.pin !== "") {
            if (!validarPin(req.body.pin)) {
                res.status(400).json({ ok: false, error: "El PIN debe tener entre 4 y 6 digitos" });
                return;
            }

            pinHash = hashPassword(String(req.body.pin));

            const offline = generarVerificadorPinOffline(String(req.body.pin));
            pinVerificador = offline.verificador;
            pinSalt = offline.salt;
        }

        const actualizado = await pool.query(
            `
            UPDATE public.empleados
            SET nombre = $1, rol = $2, activo = $3, permisos = $4, widgets = $5,
                pin_hash = $6, pin_verificador_offline = $7, pin_salt_offline = $8,
                horario_laboral = $9, actualizado_at = NOW()
            WHERE id = $10
            RETURNING *
            `,
            [nombre, rol, activo, JSON.stringify(permisos), JSON.stringify(widgets), pinHash, pinVerificador, pinSalt, horarioLaboral ? JSON.stringify(horarioLaboral) : null, id]
        );

        res.json({ ok: true, empleado: empleadoParaAdmin(actualizado.rows[0], req.negocioAutenticado) });
    } catch (error) {
        responderError(res, error);
    }
});

// Foto de perfil opcional -- reemplaza el circulo de iniciales en la
// pantalla de "Quien esta trabajando?" cuando existe. Mismo flujo que
// /fotos-producto/:codigo/principal (base64 en el body, comprimida con
// sharp antes de guardar), pero gated por sesion de cuenta en vez de
// acceso de negocio porque solo el dueno/administrador edita perfiles.
app.post("/cuenta/empleados/:id/foto", requerirSesionCuenta, requerirPermiso(PERMISOS.ADMINISTRAR_USUARIOS), async (req, res) => {
    const id = Number(req.params.id);
    const imagenBase64 = String(req.body?.imagenBase64 || "");

    if (!id || !imagenBase64) {
        res.status(400).json({ ok: false, error: "Falta la imagen" });
        return;
    }

    try {
        const base64Limpio = imagenBase64.replace(/^data:image\/\w+;base64,/, "");
        const bufferOriginal = Buffer.from(base64Limpio, "base64");
        const bufferComprimido = await comprimirImagen(bufferOriginal, 240);

        const actualizado = await pool.query(
            `
            UPDATE public.empleados SET foto = $1, foto_tipo = 'image/jpeg', actualizado_at = NOW()
            WHERE id = $2 AND negocio_id = $3
            RETURNING *
            `,
            [bufferComprimido, id, req.negocioAutenticado.negocio_id]
        );

        if (actualizado.rows.length === 0) {
            res.status(404).json({ ok: false, error: "Empleado no encontrado" });
            return;
        }

        res.json({ ok: true, empleado: empleadoParaAdmin(actualizado.rows[0], req.negocioAutenticado) });
    } catch (error) {
        responderError(res, error);
    }
});

app.delete("/cuenta/empleados/:id/foto", requerirSesionCuenta, requerirPermiso(PERMISOS.ADMINISTRAR_USUARIOS), async (req, res) => {
    const id = Number(req.params.id);

    try {
        const actualizado = await pool.query(
            `
            UPDATE public.empleados SET foto = NULL, foto_tipo = NULL, actualizado_at = NOW()
            WHERE id = $1 AND negocio_id = $2
            RETURNING *
            `,
            [id, req.negocioAutenticado.negocio_id]
        );

        if (actualizado.rows.length === 0) {
            res.status(404).json({ ok: false, error: "Empleado no encontrado" });
            return;
        }

        res.json({ ok: true, empleado: empleadoParaAdmin(actualizado.rows[0], req.negocioAutenticado) });
    } catch (error) {
        responderError(res, error);
    }
});

// Sirve la foto -- la pide tanto la pantalla de Cuenta (sesion normal,
// con header Authorization) como la pantalla de "Quien esta
// trabajando?" en un <img src> antes de cualquier login (sin headers
// posibles, de ahi requerirAccesoNegocioImagen y el token firmado en
// la URL que arma urlFotoEmpleado).
app.get("/empleados/:id/foto", requerirAccesoNegocioImagen, async (req, res) => {
    try {
        const negocioId = req.negocioDispositivo?.negocio_id || req.negocioAutenticado?.negocio_id;
        const id = Number(req.params.id);

        const resultado = await pool.query(
            `SELECT foto, foto_tipo FROM public.empleados WHERE id = $1 AND negocio_id = $2`,
            [id, negocioId]
        );

        const fila = resultado.rows[0];

        if (!fila || !fila.foto) {
            res.status(404).end();
            return;
        }

        res.set("Content-Type", fila.foto_tipo || "image/jpeg");
        res.set("Cache-Control", "private, max-age=600");
        res.send(fila.foto);
    } catch (error) {
        responderError(res, error);
    }
});

app.delete("/cuenta/empleados/:id", requerirSesionCuenta, requerirPermiso(PERMISOS.ADMINISTRAR_USUARIOS), async (req, res) => {
    try {
        const actualizado = await pool.query(
            `
            UPDATE public.empleados SET activo = false, actualizado_at = NOW()
            WHERE id = $1 AND negocio_id = $2
            RETURNING id
            `,
            [Number(req.params.id), req.negocioAutenticado.negocio_id]
        );

        if (actualizado.rows.length === 0) {
            res.status(404).json({ ok: false, error: "Empleado no encontrado" });
            return;
        }

        res.json({ ok: true });
    } catch (error) {
        responderError(res, error);
    }
});

// Fase 0 del ecosistema Nexo (RBAC2): el dueno genera un codigo de un
// solo uso para que el empleado vincule su propia cuenta Nexo (persona)
// a su fila de empleado -- mismo patron ya probado en
// /creditos/clientes/:id/codigo-acceso (el codigo solo se regresa una
// vez, en texto plano, aqui; nunca se puede volver a consultar despues).
app.post("/cuenta/empleados/:id/generar-codigo-vinculo", requerirSesionCuenta, requerirPermiso(PERMISOS.ADMINISTRAR_USUARIOS), async (req, res) => {
    try {
        const codigo = generarCodigoAccesoCliente();
        // A diferencia del codigo_acceso de clientes_credito (que se
        // verifica contra un scrypt hash acotado por telefono+negocio
        // conocidos de antemano), este codigo tiene que resolverse SIN
        // ningun campo previo para acotar la busqueda -- por eso usa el
        // mismo hash rapido y determinista que ya usan los tokens de
        // sesion (dispositivos_vinculados, sesiones_persona), que si
        // permite buscar por igualdad directa.
        const codigoHash = hashTokenSeguro(codigo);

        const actualizado = await pool.query(
            `UPDATE public.empleados SET codigo_vinculo_hash = $1 WHERE id = $2 AND negocio_id = $3 RETURNING id`,
            [codigoHash, Number(req.params.id), req.negocioAutenticado.negocio_id]
        );

        if (actualizado.rows.length === 0) {
            res.status(404).json({ ok: false, error: "Empleado no encontrado" });
            return;
        }

        res.json({ ok: true, codigo });
    } catch (error) {
        responderError(res, error);
    }
});

// Fase 3.2 del ecosistema Nexo: el dueno autoriza, por empleado, cuales
// de los permisos granulares de rbac.js (PERMISOS.*) puede usar ese
// empleado desde /dueno con su propia cuenta Nexo -- antes de esto la
// unica forma de tocar negocio_miembros.permisos era una UPDATE manual
// en la base de datos, no habia ningun boton para el dueno.
app.put("/cuenta/empleados/:id/permisos-nexo", requerirSesionCuenta, requerirPermiso(PERMISOS.ADMINISTRAR_USUARIOS), async (req, res) => {
    const id = Number(req.params.id);

    try {
        const permisosGranulares = await funcionDelPlan(req.negocioAutenticado.negocio_id, "multiusuario.permisos_granulares");

        if (!permisosGranulares.incluido) {
            res.status(403).json({
                ok: false,
                error: "Tu plan no incluye permisos granulares por empleado. Mejora tu plan desde Cuenta para asignarlos.",
                requiereUpgrade: true,
                funcion: "multiusuario.permisos_granulares"
            });
            return;
        }

        const empleado = await pool.query(
            `SELECT persona_id FROM public.empleados WHERE id = $1 AND negocio_id = $2 LIMIT 1`,
            [id, req.negocioAutenticado.negocio_id]
        );

        if (empleado.rows.length === 0) {
            res.status(404).json({ ok: false, error: "Empleado no encontrado" });
            return;
        }

        if (!empleado.rows[0].persona_id) {
            res.status(400).json({ ok: false, error: "Este empleado todavia no vincula su propia cuenta Nexo -- genera un codigo de vinculacion primero." });
            return;
        }

        // Allowlist estricta: solo se aceptan las llaves que rbac.js ya
        // conoce, nunca lo que venga en el body tal cual -- evita que
        // se cuele cualquier otra clave dentro del JSONB.
        const permisosBody = req.body?.permisos && typeof req.body.permisos === "object" ? req.body.permisos : {};
        const permisosValidos = {};
        for (const clave of Object.values(PERMISOS)) {
            if (permisosBody[clave] !== undefined) {
                permisosValidos[clave] = Boolean(permisosBody[clave]);
            }
        }

        const actualizado = await pool.query(
            `
            UPDATE public.negocio_miembros
            SET permisos = $1
            WHERE persona_id = $2 AND negocio_id = $3 AND rol = 'employee'
            RETURNING permisos
            `,
            [JSON.stringify(permisosValidos), empleado.rows[0].persona_id, req.negocioAutenticado.negocio_id]
        );

        if (actualizado.rows.length === 0) {
            res.status(404).json({ ok: false, error: "No se encontro la membresia Nexo de este empleado" });
            return;
        }

        res.json({ ok: true, permisos: actualizado.rows[0].permisos });
    } catch (error) {
        responderError(res, error);
    }
});

app.post("/cuenta/empleados/importar-locales", requerirSesionCuenta, requerirPermiso(PERMISOS.ADMINISTRAR_USUARIOS), async (req, res) => {
    const empleadosLocales = Array.isArray(req.body?.empleados) ? req.body.empleados : [];

    if (empleadosLocales.length === 0) {
        res.json({ ok: true, importados: 0 });
        return;
    }

    try {
        const existentes = await pool.query(
            `SELECT LOWER(nombre) AS nombre_lower FROM public.empleados WHERE negocio_id = $1`,
            [req.negocioAutenticado.negocio_id]
        );

        const nombresExistentes = new Set(existentes.rows.map(fila => fila.nombre_lower));
        let importados = 0;

        for (const local of empleadosLocales) {
            const nombre = limpiarTexto(local?.nombre, 80);
            const pin = String(local?.pin || "");

            if (!nombre || !validarPin(pin) || nombresExistentes.has(nombre.toLowerCase())) {
                continue;
            }

            const offline = generarVerificadorPinOffline(pin);

            await pool.query(
                `
                INSERT INTO public.empleados
                    (negocio_id, nombre, rol, pin_hash, pin_verificador_offline, pin_salt_offline, color_avatar, permisos, widgets)
                VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
                `,
                [
                    req.negocioAutenticado.negocio_id,
                    nombre,
                    limpiarTexto(local?.rol, 40) || "Cajero",
                    hashPassword(pin),
                    offline.verificador,
                    offline.salt,
                    colorAvatarAleatorio(),
                    JSON.stringify(local?.permisos && typeof local.permisos === "object" ? local.permisos : {}),
                    JSON.stringify(local?.widgets && typeof local.widgets === "object" ? local.widgets : {})
                ]
            );

            nombresExistentes.add(nombre.toLowerCase());
            importados += 1;
        }

        res.json({ ok: true, importados });
    } catch (error) {
        responderError(res, error);
    }
});

app.get("/dispositivo/empleados", requerirDispositivoVinculado, async (req, res) => {
    try {
        // Nexo Mostrador: los perfiles de "Mi equipo" tambien entran aqui, con su NIP.
        const soloMostrador = await require("./perfiles-mostrador").sincronizar(pool, req.negocioDispositivo.negocio_id);

        const filas = await pool.query(
            `
            SELECT * FROM public.empleados
            WHERE negocio_id = $1 AND activo = true
            ORDER BY creado_at ASC
            `,
            [req.negocioDispositivo.negocio_id]
        );

        res.json({ ok: true, soloMostrador, empleados: filas.rows.map(f => empleadoParaDispositivo(f, req.negocioDispositivo)) });
    } catch (error) {
        responderError(res, error);
    }
});

app.post("/dispositivo/empleados/verificar-pin", requerirDispositivoVinculado, async (req, res) => {
    const empleadoId = Number(req.body?.empleadoId);
    const pin = String(req.body?.pin || "");

    const clave = `${req.negocioDispositivo.dispositivo_id}:${empleadoId}`;

    if (limitadorPinEmpleado.bloqueado(clave)) {
        res.status(429).json({ ok: false, error: "Demasiados intentos. Espera unos minutos e intenta de nuevo." });
        return;
    }

    try {
        const fila = await pool.query(
            `
            SELECT * FROM public.empleados
            WHERE id = $1 AND negocio_id = $2 AND activo = true
            LIMIT 1
            `,
            [empleadoId, req.negocioDispositivo.negocio_id]
        );

        const valido = fila.rows.length > 0 && await require("./perfiles-mostrador").nipCorrecto(pool, fila.rows[0], pin);

        if (!valido) {
            limitadorPinEmpleado.registrarFallo(clave);
            res.status(401).json({ ok: false, error: "PIN incorrecto" });
            return;
        }

        limitadorPinEmpleado.registrarExito(clave);

        res.json({ ok: true, empleado: empleadoParaDispositivo(fila.rows[0], req.negocioDispositivo) });
    } catch (error) {
        responderError(res, error);
    }
});

// Nexo Mostrador: se escribe solo el NIP (sin escoger perfil) y se reconoce a la persona.
app.post("/dispositivo/empleados/entrar-nip", requerirDispositivoVinculado, async (req, res) => {
    const pin = String(req.body?.pin || "");
    const clave = `${req.negocioDispositivo.dispositivo_id}:nip`;

    if (limitadorPinEmpleado.bloqueado(clave)) {
        res.status(429).json({ ok: false, error: "Demasiados intentos. Espera unos minutos e intenta de nuevo." });
        return;
    }

    try {
        const perfiles = require("./perfiles-mostrador");
        const negocioId = req.negocioDispositivo.negocio_id;

        if (!(await perfiles.sincronizar(pool, negocioId))) {
            res.status(404).json({ ok: false, error: "Esta función todavía no está disponible para tu negocio." });
            return;
        }

        const hallados = validarPin(pin) ? await perfiles.porNip(pool, negocioId, pin) : [];

        if (hallados.length !== 1) {
            limitadorPinEmpleado.registrarFallo(clave);
            res.status(401).json({ ok: false, error: hallados.length ? "Dos personas tienen ese NIP. Cambien el de una en Usuarios." : "NIP incorrecto" });
            return;
        }

        limitadorPinEmpleado.registrarExito(clave);

        // Para poder entrar sin internet la proxima vez.
        const offline = generarVerificadorPinOffline(pin);
        const fila = (await pool.query(
            `UPDATE public.empleados SET pin_verificador_offline = $2, pin_salt_offline = $3 WHERE id = $1 RETURNING *`,
            [hallados[0].id, offline.verificador, offline.salt]
        )).rows[0];

        res.json({ ok: true, empleado: empleadoParaDispositivo(fila, req.negocioDispositivo) });
    } catch (error) {
        responderError(res, error);
    }
});

app.put("/cuenta/correo", requerirSesionCuenta, async (req, res) => {
    const correo = limpiarTexto(req.body?.correo, 140).toLowerCase();

    if (!correo || !REGEX_CORREO.test(correo)) {
        res.status(400).json({ ok: false, error: "Escribe un correo valido" });
        return;
    }

    try {
        const existente = await pool.query(
            "SELECT id FROM public.negocios WHERE LOWER(correo) = $1 AND id != $2 LIMIT 1",
            [correo, req.negocioAutenticado.negocio_id]
        );

        if (existente.rows.length > 0) {
            res.status(409).json({ ok: false, error: "Ya existe una cuenta con ese correo" });
            return;
        }

        await pool.query(
            `UPDATE public.negocios SET correo = $1, correo_verificado = false, updated_at = NOW() WHERE id = $2`,
            [correo, req.negocioAutenticado.negocio_id]
        );

        const token = await crearVerificacionCorreo(pool, req.negocioAutenticado.negocio_id, correo);

        enviarCorreoVerificacion(
            correo,
            req.negocioAutenticado.nombre,
            `${urlBase(req)}/verificar-correo/${token}`
        ).catch(error => console.warn("No se pudo enviar el correo de verificacion", error.message));

        res.json({ ok: true, correo, correoVerificado: false });
    } catch (error) {
        responderError(res, error);
    }
});

app.put("/cuenta/password", requerirSesionCuenta, async (req, res) => {
    const passwordActual = String(req.body?.passwordActual || "");
    const passwordNueva = String(req.body?.passwordNueva || "");
    const confirmarPasswordNueva = String(req.body?.confirmarPasswordNueva || "");

    if (!passwordActual) {
        res.status(400).json({ ok: false, error: "Escribe tu contrasena actual" });
        return;
    }

    if (passwordNueva.length < 8) {
        res.status(400).json({ ok: false, error: "La contrasena nueva debe tener al menos 8 caracteres" });
        return;
    }

    if (passwordNueva !== confirmarPasswordNueva) {
        res.status(400).json({ ok: false, error: "Las contrasenas nuevas no coinciden" });
        return;
    }

    try {
        const fila = await pool.query(
            "SELECT password_hash FROM public.negocios WHERE id = $1 LIMIT 1",
            [req.negocioAutenticado.negocio_id]
        );

        if (!verificarPassword(passwordActual, fila.rows[0]?.password_hash)) {
            res.status(401).json({ ok: false, error: "Tu contrasena actual no es correcta" });
            return;
        }

        await pool.query(
            `UPDATE public.negocios SET password_hash = $1, updated_at = NOW() WHERE id = $2`,
            [hashPassword(passwordNueva), req.negocioAutenticado.negocio_id]
        );

        // Cierra cualquier otra sesion activa -- la sesion actual se deja
        // viva para que quien acaba de cambiar su contrasena no se quede
        // fuera de su propia cuenta.
        await pool.query(
            `UPDATE public.sesiones_cuenta SET revocado_at = NOW() WHERE negocio_id = $1 AND revocado_at IS NULL AND id != $2`,
            [req.negocioAutenticado.negocio_id, req.sesionCuentaId]
        );

        res.json({ ok: true });
    } catch (error) {
        responderError(res, error);
    }
});

app.post("/cuenta/olvide-password", async (req, res) => {
    const correo = limpiarTexto(req.body?.correo, 140).toLowerCase();

    if (!correo || !REGEX_CORREO.test(correo)) {
        res.status(400).json({ ok: false, error: "Escribe un correo valido" });
        return;
    }

    if (limitadorOlvidePassword.bloqueado(req.ip) || limitadorOlvidePassword.bloqueado(correo)) {
        res.status(429).json({ ok: false, error: "Demasiadas solicitudes. Intenta de nuevo mas tarde." });
        return;
    }

    limitadorOlvidePassword.registrarFallo(req.ip);
    limitadorOlvidePassword.registrarFallo(correo);

    try {
        const negocio = await pool.query(
            "SELECT id, nombre FROM public.negocios WHERE LOWER(correo) = $1 LIMIT 1",
            [correo]
        );

        // Respuesta identica exista o no la cuenta, para no revelar
        // que correos estan registrados.
        if (negocio.rows.length === 0) {
            res.json({ ok: true });
            return;
        }

        const codigo = generarCodigoNumerico();

        await pool.query(
            `INSERT INTO public.restablecimientos_password (negocio_id, codigo_hash, expira_at)
             VALUES ($1, $2, NOW() + INTERVAL '15 minutes')`,
            [negocio.rows[0].id, hashTokenSeguro(codigo)]
        );

        await enviarCorreoRecuperacion(correo, negocio.rows[0].nombre, codigo);

        res.json({ ok: true });
    } catch (error) {
        responderError(res, error);
    }
});

app.post("/cuenta/verificar-codigo-reset", async (req, res) => {
    const correo = limpiarTexto(req.body?.correo, 140).toLowerCase();
    const codigo = limpiarTexto(req.body?.codigo, 10);

    if (!correo || !codigo) {
        res.status(400).json({ ok: false, error: "Correo y codigo son requeridos" });
        return;
    }

    if (limitadorVerificarCodigo.bloqueado(req.ip) || limitadorVerificarCodigo.bloqueado(correo)) {
        res.status(429).json({ ok: false, error: "Demasiados intentos. Espera unos minutos e intenta de nuevo." });
        return;
    }

    try {
        const negocio = await pool.query(
            "SELECT id FROM public.negocios WHERE LOWER(correo) = $1 LIMIT 1",
            [correo]
        );

        if (negocio.rows.length === 0) {
            limitadorVerificarCodigo.registrarFallo(req.ip);
            limitadorVerificarCodigo.registrarFallo(correo);
            res.status(400).json({ ok: false, error: "Codigo invalido o vencido" });
            return;
        }

        const fila = await pool.query(
            `
            SELECT id, codigo_hash, intentos
            FROM public.restablecimientos_password
            WHERE negocio_id = $1 AND usado_at IS NULL AND expira_at > NOW()
            ORDER BY creado_at DESC
            LIMIT 1
            `,
            [negocio.rows[0].id]
        );

        if (fila.rows.length === 0) {
            limitadorVerificarCodigo.registrarFallo(req.ip);
            limitadorVerificarCodigo.registrarFallo(correo);
            res.status(400).json({ ok: false, error: "Codigo invalido o vencido" });
            return;
        }

        const solicitud = fila.rows[0];

        if (solicitud.intentos >= 5) {
            res.status(429).json({ ok: false, error: "Demasiados intentos. Solicita un codigo nuevo." });
            return;
        }

        if (hashTokenSeguro(codigo) !== solicitud.codigo_hash) {
            await pool.query(
                `UPDATE public.restablecimientos_password SET intentos = intentos + 1 WHERE id = $1`,
                [solicitud.id]
            );
            limitadorVerificarCodigo.registrarFallo(req.ip);
            limitadorVerificarCodigo.registrarFallo(correo);
            res.status(400).json({ ok: false, error: "Codigo invalido o vencido" });
            return;
        }

        limitadorVerificarCodigo.registrarExito(req.ip);
        limitadorVerificarCodigo.registrarExito(correo);

        const tokenPlano = generarTokenSeguro();

        await pool.query(
            `UPDATE public.restablecimientos_password SET codigo_hash = $1 WHERE id = $2`,
            [hashTokenSeguro(tokenPlano), solicitud.id]
        );

        res.json({ ok: true, tokenRestablecimiento: tokenPlano });
    } catch (error) {
        responderError(res, error);
    }
});

app.post("/cuenta/restablecer-password", async (req, res) => {
    const tokenRestablecimiento = limpiarTexto(req.body?.tokenRestablecimiento, 200);
    const password = String(req.body?.password || "");
    const confirmarPassword = String(req.body?.confirmarPassword || "");

    if (!tokenRestablecimiento) {
        res.status(400).json({ ok: false, error: "Solicitud invalida" });
        return;
    }

    if (password.length < 8) {
        res.status(400).json({ ok: false, error: "La contrasena debe tener al menos 8 caracteres" });
        return;
    }

    if (password !== confirmarPassword) {
        res.status(400).json({ ok: false, error: "Las contrasenas no coinciden" });
        return;
    }

    try {
        const fila = await pool.query(
            `
            SELECT id, negocio_id
            FROM public.restablecimientos_password
            WHERE codigo_hash = $1 AND usado_at IS NULL AND expira_at > NOW()
            LIMIT 1
            `,
            [hashTokenSeguro(tokenRestablecimiento)]
        );

        if (fila.rows.length === 0) {
            res.status(400).json({ ok: false, error: "Solicitud invalida o vencida" });
            return;
        }

        const solicitud = fila.rows[0];

        await pool.query(
            `UPDATE public.negocios SET password_hash = $1, updated_at = NOW() WHERE id = $2`,
            [hashPassword(password), solicitud.negocio_id]
        );

        await pool.query(
            `UPDATE public.restablecimientos_password SET usado_at = NOW() WHERE id = $1`,
            [solicitud.id]
        );

        // Si alguien recupero la contrasena, cualquier sesion robada
        // anterior se cierra sola.
        await pool.query(
            `UPDATE public.sesiones_cuenta SET revocado_at = NOW() WHERE negocio_id = $1 AND revocado_at IS NULL`,
            [solicitud.negocio_id]
        );

        res.json({ ok: true });
    } catch (error) {
        responderError(res, error);
    }
});

function crearLimitadorPorIp(maxIntentos, ventanaMs) {
    const registro = new Map();

    return {
        bloqueado(ip) {
            const entrada = registro.get(ip);
            return Boolean(entrada?.bloqueadoHasta && entrada.bloqueadoHasta > Date.now());
        },
        registrarFallo(ip) {
            const entrada = registro.get(ip) || { fallos: 0, bloqueadoHasta: 0 };
            entrada.fallos += 1;

            if (entrada.fallos >= maxIntentos) {
                entrada.bloqueadoHasta = Date.now() + ventanaMs;
            }

            registro.set(ip, entrada);
        },
        registrarExito(ip) {
            registro.delete(ip);
        }
    };
}

const limitadorAdminKey = crearLimitadorPorIp(8, 15 * 60 * 1000);
const limitadorRegistroPublico = crearLimitadorPorIp(5, 60 * 60 * 1000);
const limitadorContactoLanding = crearLimitadorPorIp(5, 60 * 60 * 1000);
const limitadorReenviarVerificacion = crearLimitadorPorIp(5, 60 * 60 * 1000);
const limitadorLoginCuenta = crearLimitadorPorIp(8, 15 * 60 * 1000);
const limitadorOlvidePassword = crearLimitadorPorIp(5, 60 * 60 * 1000);
const limitadorVerificarCodigo = crearLimitadorPorIp(8, 15 * 60 * 1000);
const limitadorPinEmpleado = crearLimitadorPorIp(6, 5 * 60 * 1000);

// "Sigo trabajando": el empleado extiende su turno con su propio PIN (ver turno-extension.js).
require("./turno-extension")(app, pool, requerirAccesoNegocio, limitadorPinEmpleado);

// Un administrador deja seguir vendiendo hoy sobre una caja de un dia anterior (queda en la bitacora).
app.post("/caja/autorizar-vieja", requerirAccesoNegocio, async (req, res) => {
    try {
        const negocio = await negocioActual(req);
        const clave = `caja-vieja:${negocio.id}`;
        if (limitadorPinEmpleado.bloqueado(clave)) { res.status(429).json({ ok: false, error: "Demasiados intentos. Espera unos minutos." }); return; }

        const admin = await validarPinAdministrador(pool, negocio.id, req.body?.adminPin);
        if (!admin) { limitadorPinEmpleado.registrarFallo(clave); res.status(401).json({ ok: false, error: "Ese PIN no es de un administrador." }); return; }
        limitadorPinEmpleado.registrarExito(clave);

        const vieja = await cajaDeAyerSinAutorizar(pool, negocio.id);
        if (vieja) await registrarBitacora(pool, negocio.id, Number(req.headers["x-empleado-id"]) || null, "caja_vieja_autorizada", { turnoId: vieja.turnoId, adminId: admin.id, adminNombre: admin.usuario });
        res.json({ ok: true });
    } catch (error) {
        responderError(res, error);
    }
});

async function validarAdminKey(req, res, next) {
    // Sesion del administrador (correo + contrasena): llega en el mismo encabezado x-admin-key.
    try {
        if (await require("./admin-cuenta").sesionValida(pool, req.get("x-admin-key"))) { next(); return; }
    } catch (error) { console.error(error); }

    if (!config.adminKey) {
        return res.status(503).json({
            ok: false,
            error: "ADMIN_KEY no configurado en el servidor"
        });
    }

    const ip = req.ip;

    if (limitadorAdminKey.bloqueado(ip)) {
        return res.status(429).json({
            ok: false,
            error: "Demasiados intentos fallidos. Intenta de nuevo mas tarde."
        });
    }

    const headerKey =
        req.get("x-admin-key") || "";

    if (headerKey !== config.adminKey) {
        limitadorAdminKey.registrarFallo(ip);

        return res.status(401).json({
            ok: false,
            error: "Clave de administrador invalida"
        });
    }

    limitadorAdminKey.registrarExito(ip);
    next();
}

app.use("/admin/api", validarAdminKey);

// Estimado de costo por pregunta de analisis profundo (Nivel 3,
// claude-opus-4-8 con thinking adaptativo -- ver ia-server.js). No se
// guarda el conteo real de tokens por llamada, asi que esto es una
// aproximacion declarada, nunca una cifra exacta: ~4,000 tokens de
// entrada + ~1,500 de salida/razonamiento (typical de una respuesta
// con 1-2 llamadas a herramientas), a $5/$25 por millon de tokens
// (precio publico de Opus 4.8) y ~18 MXN por USD.
const COSTO_ESTIMADO_MXN_POR_PREGUNTA_NIVEL3 = { min: 1, max: 3 };

app.get("/admin/api/resumen", async (_req, res) => {
    try {
        const negocios = await pool.query(`
            SELECT
                COUNT(*)::int AS total,
                COUNT(*) FILTER (WHERE estado = 'activo')::int AS activos,
                COUNT(*) FILTER (WHERE estado = 'prueba')::int AS prueba,
                COUNT(*) FILTER (WHERE estado IN ('suspendido', 'cancelado'))::int AS suspendidos,
                COUNT(*) FILTER (
                    WHERE telefono IS NULL AND correo IS NULL AND direccion IS NULL
                    AND NOT EXISTS (SELECT 1 FROM public.productos p WHERE p.negocio_id = negocios.id)
                    AND NOT EXISTS (SELECT 1 FROM public.ventas v WHERE v.negocio_id = negocios.id)
                )::int AS fantasmas
            FROM public.negocios
        `);

        const licencias = await pool.query(`
            SELECT
                COALESCE(SUM(monto_mensual) FILTER (WHERE estado = 'activa'), 0)::numeric AS mrr,
                COUNT(*) FILTER (WHERE estado = 'vencida')::int AS vencidas,
                COUNT(*) FILTER (WHERE estado = 'suspendida')::int AS suspendidas
            FROM public.licencias
        `);

        const dispositivos = await pool.query(`
            SELECT
                COUNT(*)::int AS total,
                COUNT(*) FILTER (WHERE ultimo_checkin_at > NOW() - INTERVAL '5 minutes')::int AS en_linea,
                COALESCE(SUM(sync_pendientes), 0)::int AS sync_pendientes,
                COALESCE(SUM(sync_errores), 0)::int AS sync_errores
            FROM public.dispositivos
        `);

        const ia = await pool.query(`
            SELECT COALESCE(SUM(ia_nivel3_usos) FILTER (WHERE ia_nivel3_periodo = to_char(NOW(), 'YYYY-MM')), 0)::int AS usos_nivel3_mes
            FROM public.licencias
        `);

        const usosNivel3Mes = ia.rows[0].usos_nivel3_mes;

        res.json({
            ok: true,
            negocios: negocios.rows[0],
            licencias: licencias.rows[0],
            dispositivos: dispositivos.rows[0],
            ia: {
                usosNivel3Mes,
                costoEstimadoMxn: {
                    min: Math.round(usosNivel3Mes * COSTO_ESTIMADO_MXN_POR_PREGUNTA_NIVEL3.min),
                    max: Math.round(usosNivel3Mes * COSTO_ESTIMADO_MXN_POR_PREGUNTA_NIVEL3.max)
                },
                // Si la cuenta se queda sin saldo, Nexo IA deja de
                // responder a TODOS los clientes. Antes eso solo se sabia
                // cuando alguien se quejaba.
                salud: await require("./ia-salud").estadoIA(pool)
            }
        });
    } catch (error) {
        responderError(res, error);
    }
});

// Leads del formulario "quiero informacion" del sitio publico --
// solo lectura, protegida por validarAdminKey (montada mas arriba
// sobre todo el prefijo /admin/api). Sin UI propia todavia; se
// consulta con la admin key hasta que se justifique una pantalla.
app.get("/admin/api/contactos-landing", async (_req, res) => {
    try {
        const resultado = await pool.query(`
            SELECT id, nombre, negocio, telefono, correo, mensaje, atendido, created_at
            FROM public.contactos_landing
            ORDER BY created_at DESC
            LIMIT 200
        `);

        res.json({ ok: true, contactos: resultado.rows });
    } catch (error) {
        responderError(res, error);
    }
});

app.get("/admin/api/negocios", async (_req, res) => {
    try {
        const resultado = await pool.query(`
            WITH telefonos_duplicados AS (
                SELECT telefono
                FROM public.negocios
                WHERE telefono IS NOT NULL AND telefono <> ''
                GROUP BY telefono
                HAVING COUNT(*) > 1
            )
            SELECT
                n.id,
                n.slug,
                n.nombre,
                n.giro,
                n.estado AS negocio_estado,
                n.plan AS negocio_plan,
                n.telefono,
                n.correo,
                n.direccion,
                n.created_at,
                l.estado AS licencia_estado,
                l.plan AS licencia_plan,
                l.fecha_inicio,
                l.fecha_vencimiento,
                l.gracia_dias,
                l.ultimo_pago_at,
                l.monto_mensual,
                l.license_key,
                l.notas,
                COUNT(d.id)::int AS dispositivos,
                COUNT(d.id) FILTER (WHERE d.ultimo_checkin_at > NOW() - INTERVAL '5 minutes')::int AS dispositivos_en_linea,
                MAX(d.ultimo_checkin_at) AS ultimo_uso,
                MAX(d.last_sync_at) AS ultima_sync,
                MAX(d.created_at) AS instalado_at,
                MAX(d.app_version) AS app_version,
                MAX(d.update_latest_version) AS latest_version,
                BOOL_OR(COALESCE(d.update_available, false)) AS update_available,
                MAX(d.plataforma) AS plataforma,
                MAX(d.os_version) AS os_version,
                MAX(d.arch) AS arch,
                COALESCE(SUM(d.sync_pendientes), 0)::int AS sync_pendientes,
                COALESCE(SUM(d.sync_errores), 0)::int AS sync_errores,
                (SELECT COUNT(*)::int FROM public.productos p WHERE p.negocio_id = n.id) AS productos_count,
                (SELECT COUNT(*)::int FROM public.ventas v WHERE v.negocio_id = n.id) AS ventas_count,
                (td.telefono IS NOT NULL) AS duplicados_telefono,
                EXISTS (
                    SELECT 1 FROM public.tenant_auto_provision_log t
                    WHERE t.negocio_id = n.id
                ) AS tuvo_auto_provision
            FROM public.negocios n
            LEFT JOIN public.licencias l ON l.negocio_id = n.id
            LEFT JOIN public.dispositivos d ON d.negocio_id = n.id
            LEFT JOIN telefonos_duplicados td ON td.telefono = n.telefono
            GROUP BY n.id, l.id, td.telefono
            ORDER BY n.created_at DESC
        `);

        res.json({
            ok: true,
            negocios: resultado.rows.map(row => {
                const sinDatosContacto =
                    !row.telefono && !row.correo && !row.direccion;

                const sinActividad =
                    Number(row.productos_count) === 0 && Number(row.ventas_count) === 0;

                return {
                    ...row,
                    licencia_modo: calcularModoLicencia({
                        estado: row.licencia_estado,
                        fecha_vencimiento: row.fecha_vencimiento,
                        gracia_dias: row.gracia_dias
                    }),
                    anomalia_auto_provisionado: sinDatosContacto,
                    anomalia_sin_actividad: sinActividad,
                    anomalia_fantasma: sinDatosContacto && sinActividad,
                    anomalia_posible_duplicado: Number(row.duplicados_telefono) > 0,
                    dias_desde_creacion: row.created_at
                        ? Math.max(0, Math.floor((Date.now() - new Date(row.created_at).getTime()) / 86400000))
                        : null
                };
            })
        });
    } catch (error) {
        responderError(res, error);
    }
});

app.post("/admin/api/negocios", async (req, res) => {
    const client = await pool.connect();

    try {
        const nombre = limpiarTexto(req.body?.nombre, 140);
        const slugSolicitado = normalizarSlug(req.body?.slug || nombre);
        const giro = limpiarTexto(req.body?.giro, 80) || "ferreteria";
        const plan = limpiarTexto(req.body?.plan, 80) || "ferreteria-base";
        const estado = limpiarTexto(req.body?.estado, 40) || "activo";
        const licenciaEstado = limpiarTexto(req.body?.licenciaEstado, 40) || "activa";
        const telefono = limpiarTexto(req.body?.telefono, 40);
        const correo = limpiarTexto(req.body?.correo, 140).toLowerCase();
        const direccion = limpiarTexto(req.body?.direccion, 180);
        const montoMensual = Number.isFinite(Number(req.body?.montoMensual))
            ? Number(req.body.montoMensual)
            : 0;
        const graciaDias = Number.isFinite(Number(req.body?.graciaDias))
            ? Math.max(0, Number(req.body.graciaDias))
            : 15;
        const fechaVencimiento = req.body?.fechaVencimiento || null;
        const notas = limpiarTexto(req.body?.notas, 500);

        if (!nombre) {
            return res.status(400).json({
                ok: false,
                error: "El nombre del cliente es requerido"
            });
        }

        if (!slugSolicitado) {
            return res.status(400).json({
                ok: false,
                error: "No se pudo generar el codigo del cliente"
            });
        }

        if (SUBDOMINIOS_RESERVADOS.has(slugSolicitado)) {
            return res.status(400).json({
                ok: false,
                error: `El codigo "${slugSolicitado}" esta reservado por el sistema -- elige otro.`
            });
        }

        await client.query("BEGIN");

        const existe = await client.query(
            "SELECT 1 FROM public.negocios WHERE slug = $1 LIMIT 1",
            [slugSolicitado]
        );

        if (existe.rows.length > 0) {
            throw new Error("Ya existe un cliente con ese codigo");
        }

        const negocio = await client.query(
            `
            INSERT INTO public.negocios
                (slug, nombre, giro, estado, plan, telefono, correo, direccion, nivel_precio_por_defecto, updated_at)
            VALUES
                ($1, $2, $3, $4, $5, $6, $7, $8, 'publico', NOW())
            RETURNING *
            `,
            [
                slugSolicitado,
                nombre,
                giro,
                estado,
                plan,
                telefono || null,
                correo || null,
                direccion || null
            ]
        );

        await client.query(
            `INSERT INTO public.negocio_giros (negocio_id, giro, activo) VALUES ($1, $2, true)`,
            [negocio.rows[0].id, GIROS_NEGOCIO_VALIDOS.has(giro) ? giro : "ferreteria"]
        );

        const licenciaKey = await generarLicenciaUnica(client);
        const licencia = await client.query(
            `
            INSERT INTO public.licencias
                (negocio_id, license_key, estado, plan, fecha_vencimiento, gracia_dias, monto_mensual, notas, updated_at)
            VALUES
                ($1, $2, $3, $4, $5, $6, $7, $8, NOW())
            RETURNING *
            `,
            [
                negocio.rows[0].id,
                licenciaKey,
                licenciaEstado,
                plan,
                fechaVencimiento,
                graciaDias,
                montoMensual,
                notas || "Alta desde panel admin"
            ]
        );

        // Nota: los negocios creados desde Admin no traen correo/
        // password_hash (ese INSERT no los pide), asi que hoy no
        // pueden usar /cuenta/login -- el flujo de "Crea tu perfil de
        // administrador" del login (que depende de una sesion de
        // cuenta) no aplica todavia a clientes dados de alta por aqui.
        // Sin cambios de alcance en esta pasada: se documenta como
        // pendiente en vez de dejar un PIN por defecto adivinable.

        await client.query("COMMIT");

        res.status(201).json({
            ok: true,
            negocio: negocio.rows[0],
            licencia: {
                ...licencia.rows[0],
                modo: calcularModoLicencia(licencia.rows[0])
            }
        });
    } catch (error) {
        await client.query("ROLLBACK");

        responderError(res, error);
    } finally {
        client.release();
    }
});

app.get("/admin/api/negocios/:id/dispositivos", async (req, res) => {
    try {
        const negocioId = Number(req.params.id);
        const resultado = await pool.query(
            `
            SELECT
                device_id,
                nombre_equipo,
                plataforma,
                app_version,
                estado,
                sync_pendientes,
                sync_errores,
                sync_ultimo_error,
                local_stats,
                os_version,
                arch,
                installed_at,
                last_sync_at,
                update_latest_version,
                update_available,
                ultimo_checkin_at,
                CASE
                    WHEN ultimo_checkin_at > NOW() - INTERVAL '5 minutes' THEN true
                    ELSE false
                END AS en_linea
            FROM public.dispositivos
            WHERE negocio_id = $1
            ORDER BY ultimo_checkin_at DESC NULLS LAST
            `,
            [negocioId]
        );

        res.json({
            ok: true,
            dispositivos: resultado.rows
        });
    } catch (error) {
        responderError(res, error);
    }
});

async function eliminarDatosNegocioAdmin(client, negocioId) {
    const tablas = [
        "pagos_proveedor",
        "cuentas_pagar",
        "gastos_operativos",
        "movimientos_caja",
        "cobros_sin_venta",
        "turnos_caja",
        "recepciones_mercancia_items",
        "recepciones_mercancia",
        "pedidos_proveedor_items",
        "pedidos_proveedor",
        "ajustes_inventario",
        "movimientos_credito",
        "clientes_credito",
        "producto_codigos",
        "productos",
        "historial_ventas",
        "ventas",
        "proveedores",
        "usuarios",
        "sync_eventos",
        "dispositivos",
        "licencias"
    ];

    // Ademas de la lista de arriba, se limpian TODAS las tablas que apuntan al negocio sin borrado automatico
    // (se descubren solas: asi una tabla nueva no vuelve a bloquear el borrado). Las que dependen de otras
    // (items de un pedido, etc.) se reintentan hasta que sus padres ya se borraron.
    const { rows: referencias } = await client.query(`
        SELECT DISTINCT c.conrelid::regclass::text AS tabla, a.attname AS columna
        FROM pg_constraint c
        JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY(c.conkey)
        WHERE c.contype = 'f' AND c.confrelid = 'public.negocios'::regclass AND c.confdeltype IN ('a', 'r')`);

    let pendientes = referencias.filter(r => /^[a-z0-9_.]+$/i.test(r.tabla) && /^[a-z0-9_]+$/i.test(r.columna));

    for (let pasada = 0; pasada < 6 && pendientes.length; pasada++) {
        const fallidas = [];
        for (const r of pendientes) {
            await client.query("SAVEPOINT limpiar_tabla");
            try {
                await client.query(`DELETE FROM ${r.tabla} WHERE ${r.columna} = $1`, [Number(negocioId)]);
                await client.query("RELEASE SAVEPOINT limpiar_tabla");
            } catch (error) {
                await client.query("ROLLBACK TO SAVEPOINT limpiar_tabla");
                if (error.code !== "23503") throw error;
                fallidas.push(r);
            }
        }
        if (fallidas.length === pendientes.length) break;
        pendientes = fallidas;
    }

    for (const tabla of tablas) {
        await client.query(
            `
            DO $$
            BEGIN
                IF to_regclass('public.${tabla}') IS NOT NULL THEN
                    DELETE FROM public.${tabla}
                    WHERE negocio_id = ${Number(negocioId)};
                END IF;
            END $$
            `
        );
    }
}

app.delete("/admin/api/negocios/:id", async (req, res) => {
    const client = await pool.connect();

    try {
        const negocioId = Number(req.params.id);
        const confirmarSlug = normalizarSlug(req.body?.confirmarSlug || "");

        if (!Number.isFinite(negocioId) || negocioId <= 0) {
            return res.status(400).json({
                ok: false,
                error: "Cliente invalido"
            });
        }

        await client.query("BEGIN");

        const negocio = await client.query(
            "SELECT id, slug, nombre FROM public.negocios WHERE id = $1 FOR UPDATE",
            [negocioId]
        );

        if (negocio.rows.length === 0) {
            throw new Error("Cliente no encontrado");
        }

        if (confirmarSlug !== negocio.rows[0].slug) {
            throw new Error("Para eliminar escribe exactamente el codigo del cliente");
        }

        await eliminarDatosNegocioAdmin(client, negocioId);
        await client.query("DELETE FROM public.negocios WHERE id = $1", [negocioId]);
        await client.query("COMMIT");

        res.json({
            ok: true,
            eliminado: negocio.rows[0]
        });
    } catch (error) {
        await client.query("ROLLBACK");

        responderError(res, error);
    } finally {
        client.release();
    }
});

app.get("/admin/api/versiones", async (_req, res) => {
    try {
        const resultado = await pool.query(`
            SELECT
                id,
                version,
                canal,
                plataforma,
                url_descarga,
                notas,
                obligatoria,
                publicada,
                archivo,
                sha512,
                tamano_bytes,
                created_at
            FROM public.app_versiones
            ORDER BY created_at DESC, id DESC
            LIMIT 20
        `);

        res.json({
            ok: true,
            currentServerVersion: config.appVersion,
            versiones: resultado.rows
        });
    } catch (error) {
        responderError(res, error);
    }
});

// Cambio de tipo de negocio por parte de Nexo (panel de administrador).
app.patch("/admin/api/negocios/:id/perfil", async (req, res) => {
    try {
        const id = Number(req.params.id);
        const perfil = String(req.body?.perfil || "").trim().toLowerCase();

        if (!Number.isInteger(id) || id <= 0) {
            res.status(400).json({ ok: false, error: "Negocio invalido" });
            return;
        }

        if (!GIROS_NEGOCIO_VALIDOS.has(perfil)) {
            res.status(400).json({ ok: false, error: "Tipo de negocio invalido" });
            return;
        }

        const actualizado = await pool.query(`UPDATE public.negocios SET giro = $1, updated_at = NOW() WHERE id = $2 RETURNING id, nombre, giro`, [perfil, id]);

        if (actualizado.rows.length === 0) {
            res.status(404).json({ ok: false, error: "Negocio no encontrado" });
            return;
        }

        await pool.query(
            `INSERT INTO public.negocio_giros (negocio_id, giro, activo) VALUES ($1, $2, true)
             ON CONFLICT (negocio_id, giro) DO UPDATE SET activo = true`,
            [id, perfil]
        );

        res.json({ ok: true, negocio: actualizado.rows[0] });
    } catch (error) {
        responderError(res, error);
    }
});

app.put("/admin/api/negocios/:id/licencia", async (req, res) => {
    const client = await pool.connect();

    try {
        const negocioId = Number(req.params.id);
        const {
            negocioEstado,
            plan,
            licenciaEstado,
            fechaVencimiento,
            graciaDias,
            ultimoPagoAt,
            montoMensual,
            notas
        } = req.body || {};

        await client.query("BEGIN");

        const negocioActualizado = await client.query(
            `
            UPDATE public.negocios
            SET estado = COALESCE($2, estado),
                plan = COALESCE($3, plan)
            WHERE id = $1
            RETURNING *
            `,
            [
                negocioId,
                negocioEstado || null,
                plan || null
            ]
        );

        if (negocioActualizado.rows.length === 0) {
            throw new Error("Negocio no encontrado");
        }

        const licencia = await client.query(
            `
            INSERT INTO public.licencias
                (negocio_id, estado, plan, fecha_vencimiento, gracia_dias, ultimo_pago_at, monto_mensual, notas, updated_at)
            VALUES
                ($1, $2, $3, $4, $5, $6, $7, $8, NOW())
            ON CONFLICT (negocio_id)
            DO UPDATE SET
                estado = EXCLUDED.estado,
                plan = EXCLUDED.plan,
                fecha_vencimiento = EXCLUDED.fecha_vencimiento,
                gracia_dias = EXCLUDED.gracia_dias,
                ultimo_pago_at = EXCLUDED.ultimo_pago_at,
                monto_mensual = EXCLUDED.monto_mensual,
                notas = EXCLUDED.notas,
                updated_at = NOW()
            RETURNING *
            `,
            [
                negocioId,
                licenciaEstado || "activa",
                plan || negocioActualizado.rows[0].plan || "demo",
                fechaVencimiento || null,
                Number.isFinite(Number(graciaDias)) ? Number(graciaDias) : 15,
                ultimoPagoAt || null,
                Number.isFinite(Number(montoMensual)) ? Number(montoMensual) : 0,
                notas || null
            ]
        );

        await client.query("COMMIT");

        res.json({
            ok: true,
            negocio: negocioActualizado.rows[0],
            licencia: {
                ...licencia.rows[0],
                modo: calcularModoLicencia(licencia.rows[0])
            }
        });
    } catch (error) {
        await client.query("ROLLBACK");

        responderError(res, error);
    } finally {
        client.release();
    }
});

app.post("/admin/api/negocios/:id/licencia/regenerar-clave", async (req, res) => {
    const client = await pool.connect();

    try {
        const negocioId = Number(req.params.id);

        if (!Number.isFinite(negocioId) || negocioId <= 0) {
            return res.status(400).json({
                ok: false,
                error: "Cliente invalido"
            });
        }

        await client.query("BEGIN");

        const nuevaClave = await generarLicenciaUnica(client);

        const resultado = await client.query(
            `
            UPDATE public.licencias
            SET license_key = $2, updated_at = NOW()
            WHERE negocio_id = $1
            RETURNING license_key
            `,
            [negocioId, nuevaClave]
        );

        if (resultado.rows.length === 0) {
            throw new Error("El cliente no tiene una licencia registrada");
        }

        await client.query("COMMIT");

        res.json({
            ok: true,
            licenseKey: resultado.rows[0].license_key
        });
    } catch (error) {
        await client.query("ROLLBACK");

        responderError(res, error);
    } finally {
        client.release();
    }
});

// Nota: esta ruta NO lleva requerirAccesoNegocio a proposito -- es el
// bootstrap de activacion por licencia (usado por el instalador de
// escritorio) para un equipo que todavia no tiene ningun token. En
// produccion exige licenseKey (su propio credencial); el fallback sin
// licencia solo aplica fuera de produccion.
app.post("/dispositivos/activar", async (req, res) => {
    try {
        const licenseKey =
            normalizarLicencia(req.body?.licenseKey || req.body?.licencia || "");
        let negocioActivacion = null;

        if (licenseKey) {
            const porLicencia =
                await buscarNegocioPorLicencia(pool, licenseKey);

            if (!porLicencia) {
                return res.status(404).json({
                    ok: false,
                    error: "Licencia no encontrada"
                });
            }

            negocioActivacion = {
                id: porLicencia.id,
                slug: porLicencia.slug,
                nombre: porLicencia.nombre,
                giro: porLicencia.giro,
                estado: porLicencia.estado,
                plan: porLicencia.plan
            };
        } else if (config.isProduction) {
            return res.status(400).json({
                ok: false,
                error: "Licencia requerida para activar Nexo"
            });
        } else {
            negocioActivacion = await negocioActual(req);
        }

        const licenciaActualizada = await licenciaActual(negocioActivacion);

        if (["bloqueado"].includes(licenciaActualizada.modo)) {
            return res.status(403).json({
                ok: false,
                error: "Licencia bloqueada. Contacta a soporte Nexo."
            });
        }

        const deviceId =
            obtenerDeviceId(req) || crypto.randomUUID();
        const nombreEquipo =
            req.body?.nombreEquipo || req.body?.hostname || "Equipo Windows";
        const plataforma =
            req.body?.plataforma || "windows";
        const appVersion =
            req.body?.appVersion || config.appVersion;
        const osVersion =
            req.body?.osVersion || null;
        const arch =
            req.body?.arch || null;
        const updateLatestVersion =
            req.body?.update?.latestVersion || null;
        const updateAvailable =
            Boolean(req.body?.update?.updateAvailable);

        const resultado =
        await pool.query(
            `
            INSERT INTO public.dispositivos
                (negocio_id, device_id, nombre_equipo, plataforma, app_version, os_version, arch, installed_at, update_latest_version, update_available, ultimo_checkin_at)
            VALUES
                ($1, $2, $3, $4, $5, $6, $7, COALESCE((SELECT installed_at FROM public.dispositivos WHERE negocio_id = $1 AND device_id = $2), NOW()), $8, $9, NOW())
            ON CONFLICT (negocio_id, device_id)
            DO UPDATE SET
                nombre_equipo = EXCLUDED.nombre_equipo,
                plataforma = EXCLUDED.plataforma,
                app_version = EXCLUDED.app_version,
                os_version = COALESCE(EXCLUDED.os_version, public.dispositivos.os_version),
                arch = COALESCE(EXCLUDED.arch, public.dispositivos.arch),
                update_latest_version = COALESCE(EXCLUDED.update_latest_version, public.dispositivos.update_latest_version),
                update_available = EXCLUDED.update_available,
                estado = 'activo',
                ultimo_checkin_at = NOW(),
                updated_at = NOW()
            RETURNING *
            `,
            [negocioActivacion.id, deviceId, nombreEquipo, plataforma, appVersion, osVersion, arch, updateLatestVersion, updateAvailable]
        );

        await pool.query(
            `
            UPDATE public.licencias
            SET activated_at = COALESCE(activated_at, NOW()),
                updated_at = NOW()
            WHERE negocio_id = $1
            `,
            [negocioActivacion.id]
        );

        res.json({
            ok: true,
            negocio: negocioActivacion,
            dispositivo: resultado.rows[0],
            licencia: await licenciaActual(negocioActivacion)
        });
    } catch (error) {
        responderError(res, error);
    }
});

// UPSERT a proposito, no solo UPDATE: desde que se quito la pantalla
// vieja de activacion (commit 6cc75af, /dispositivos/activar dejo de
// existir) ningun equipo nuevo llegaba a tener fila aqui -- checkin
// hacia UPDATE ... WHERE device_id = X, encontraba 0 filas, y
// respondia 404 "Dispositivo no registrado" en silencio (el cliente
// desktop tampoco llamaba a este endpoint entonces, asi que nadie lo
// habia notado). El primer checkin de un equipo ahora se auto-registra
// solo, igual que el resto del flujo nuevo (todo se resuelve con la
// sesion, sin paso de activacion aparte).
app.post("/dispositivos/checkin", requerirAccesoNegocio, async (req, res) => {
    try {
        const negocio = await negocioActual(req);
        const deviceId = obtenerDeviceId(req);

        if (!deviceId) {
            return res.status(400).json({
                ok: false,
                error: "deviceId requerido"
            });
        }

        const syncPendientes = Number.isFinite(Number(req.body?.sync?.pendiente)) ? Number(req.body.sync.pendiente) : null;
        const syncErrores = Number.isFinite(Number(req.body?.sync?.error)) ? Number(req.body.sync.error) : null;
        const syncUltimoError = req.body?.sync?.ultimoError || null;
        const localStats = req.body?.localStats ? JSON.stringify(req.body.localStats) : null;

        const resultado =
        await pool.query(
            `
            INSERT INTO public.dispositivos
                (negocio_id, device_id, nombre_equipo, plataforma, app_version, os_version, arch,
                 update_latest_version, update_available, sync_pendientes, sync_errores, sync_ultimo_error,
                 local_stats, ultimo_checkin_at)
            VALUES
                ($1, $2, $3, $4, $5, $6, $7, $8, $9, COALESCE($10, 0), COALESCE($11, 0), $12, COALESCE($13::jsonb, '{}'::jsonb), NOW())
            ON CONFLICT (negocio_id, device_id)
            DO UPDATE SET
                nombre_equipo = COALESCE(EXCLUDED.nombre_equipo, public.dispositivos.nombre_equipo),
                app_version = COALESCE(EXCLUDED.app_version, public.dispositivos.app_version),
                sync_pendientes = COALESCE($10, public.dispositivos.sync_pendientes),
                sync_errores = COALESCE($11, public.dispositivos.sync_errores),
                sync_ultimo_error = COALESCE($12, public.dispositivos.sync_ultimo_error),
                local_stats = COALESCE($13::jsonb, public.dispositivos.local_stats),
                os_version = COALESCE(EXCLUDED.os_version, public.dispositivos.os_version),
                arch = COALESCE(EXCLUDED.arch, public.dispositivos.arch),
                update_latest_version = COALESCE(EXCLUDED.update_latest_version, public.dispositivos.update_latest_version),
                update_available = EXCLUDED.update_available,
                estado = 'activo',
                last_sync_at = CASE
                    WHEN COALESCE($10, public.dispositivos.sync_pendientes) = 0
                     AND COALESCE($11, public.dispositivos.sync_errores) = 0
                    THEN NOW()
                    ELSE public.dispositivos.last_sync_at
                END,
                ultimo_checkin_at = NOW(),
                updated_at = NOW()
            RETURNING *
            `,
            [
                negocio.id,
                deviceId,
                req.body?.nombreEquipo || null,
                req.body?.plataforma || "windows",
                req.body?.appVersion || null,
                req.body?.osVersion || null,
                req.body?.arch || null,
                req.body?.update?.latestVersion || null,
                req.body?.update?.updateAvailable === undefined ? false : Boolean(req.body.update.updateAvailable),
                syncPendientes,
                syncErrores,
                syncUltimoError,
                localStats
            ]
        );

        res.json({
            ok: true,
            dispositivo: resultado.rows[0],
            licencia: await licenciaActual(negocio)
        });
    } catch (error) {
        responderError(res, error);
    }
});

app.get("/dispositivos", requerirAccesoNegocio, async (req, res) => {
    try {
        const negocio = await negocioActual(req);
        const resultado = await pool.query(
            `
            SELECT
                device_id,
                nombre_equipo,
                plataforma,
                app_version,
                estado,
                sync_pendientes,
                sync_errores,
                sync_ultimo_error,
                local_stats,
                os_version,
                arch,
                installed_at,
                last_sync_at,
                update_latest_version,
                update_available,
                ultimo_checkin_at,
                created_at,
                updated_at,
                CASE
                    WHEN ultimo_checkin_at IS NULL THEN false
                    WHEN ultimo_checkin_at > NOW() - INTERVAL '5 minutes' THEN true
                    ELSE false
                END AS en_linea
            FROM public.dispositivos
            WHERE negocio_id = $1
            ORDER BY ultimo_checkin_at DESC NULLS LAST, created_at DESC
            `,
            [negocio.id]
        );

        res.json({
            ok: true,
            negocio,
            dispositivos: resultado.rows
        });
    } catch (error) {
        responderError(res, error);
    }
});

app.post("/sync/push", requerirAccesoNegocio, async (req, res) => {
    try {
        const negocio = await negocioActual(req);
        const deviceId = obtenerDeviceId(req);
        const eventos = Array.isArray(req.body?.eventos)
            ? req.body.eventos
            : [];

        if (!deviceId) {
            return res.status(400).json({
                ok: false,
                error: "deviceId requerido"
            });
        }

        if (eventos.length === 0) {
            return res.json({
                ok: true,
                aceptados: [],
                duplicados: [],
                errores: []
            });
        }

        const licenciaSync = await licenciaActual(negocio);
        const licenciaBloqueada = ["limitado", "bloqueado"].includes(licenciaSync.modo);
        const TIPOS_RESTRINGIDOS_LICENCIA = new Set([
            "venta_creada",
            "credito_cargo_creado",
            "producto_creado",
            "producto_actualizado"
        ]);

        const aceptados = [];
        const duplicados = [];
        const errores = [];
        const aplicados = [];
        const idMappings = {
            producto: new Map(),
            cliente_credito: new Map()
        };

        for (const evento of eventos) {
            const eventId =
                String(evento.eventId || evento.event_id || "").trim();
            const tipo =
                String(evento.tipo || "").trim();

            if (!eventId || !tipo) {
                errores.push({
                    eventId,
                    error: "eventId y tipo son requeridos"
                });
                continue;
            }

            if (licenciaBloqueada && TIPOS_RESTRINGIDOS_LICENCIA.has(tipo)) {
                errores.push({
                    eventId,
                    error: `Licencia en modo ${licenciaSync.modo}: operacion no permitida.`
                });
                continue;
            }

            const client = await pool.connect();

            try {
                await client.query("BEGIN");

                const insertado =
                await client.query(
                    `
                    INSERT INTO public.sync_eventos
                        (negocio_id, device_id, event_id, tipo, entidad, entidad_id, payload)
                    VALUES
                        ($1, $2, $3, $4, $5, $6, $7::jsonb)
                    ON CONFLICT (negocio_id, event_id) DO NOTHING
                    RETURNING id
                    `,
                    [
                        negocio.id,
                        deviceId,
                        eventId,
                        tipo,
                        evento.entidad || null,
                        evento.entidadId || evento.entidad_id || null,
                        JSON.stringify(evento.payload || {})
                    ]
                );

                if (insertado.rows.length === 0) {
                    await client.query("COMMIT");
                    duplicados.push(eventId);
                    continue;
                }

                const payloadEvento =
                    evento.payload || {};

                if (
                    payloadEvento.productoId &&
                    idMappings.producto.has(String(payloadEvento.productoId))
                ) {
                    payloadEvento.productoId =
                        idMappings.producto.get(String(payloadEvento.productoId));
                }

                if (
                    payloadEvento.clienteId &&
                    idMappings.cliente_credito.has(String(payloadEvento.clienteId))
                ) {
                    payloadEvento.clienteId =
                        idMappings.cliente_credito.get(String(payloadEvento.clienteId));
                }

                const resultadoAplicacion =
                    await aplicarEventoSync(client, negocio, {
                        ...evento,
                        eventId,
                        tipo,
                        payload: payloadEvento
                    });

                await client.query(
                    `
                    UPDATE public.sync_eventos
                    SET estado = 'aplicado',
                        aplicado_at = NOW(),
                        error = NULL
                    WHERE id = $1
                    `,
                    [insertado.rows[0].id]
                );

                await client.query("COMMIT");

                aceptados.push(eventId);

                if (payloadEvento.localId && resultadoAplicacion?.productoId) {
                    idMappings.producto.set(
                        String(payloadEvento.localId),
                        resultadoAplicacion.productoId
                    );
                }

                if (payloadEvento.localId && resultadoAplicacion?.clienteId) {
                    idMappings.cliente_credito.set(
                        String(payloadEvento.localId),
                        resultadoAplicacion.clienteId
                    );
                }

                aplicados.push({
                    eventId,
                    localId: payloadEvento.localId || null,
                    ...resultadoAplicacion
                });
            } catch (error) {
                await client.query("ROLLBACK");

                await pool.query(
                    `
                    UPDATE public.sync_eventos
                    SET estado = 'error',
                        error = $3,
                        aplicado_at = NULL
                    WHERE negocio_id = $1
                    AND event_id = $2
                    `,
                    [negocio.id, eventId, error.message]
                );

                errores.push({
                    eventId,
                    error: error.message
                });
            } finally {
                client.release();
            }
        }

        await pool.query(
            `
            UPDATE public.dispositivos
            SET ultimo_checkin_at = NOW(), updated_at = NOW()
            WHERE negocio_id = $1
            AND device_id = $2
            `,
            [negocio.id, deviceId]
        );

        res.json({
            ok: true,
            aceptados,
            duplicados,
            aplicados,
            errores
        });
    } catch (error) {
        responderError(res, error);
    }
});

app.get("/sync/pull", requerirAccesoNegocio, async (req, res) => {
    try {
        const negocio = await negocioActual(req);
        const deviceId = obtenerDeviceId(req);
        const fechaDesde =
            req.query.desde ? new Date(req.query.desde) : new Date(0);
        const desde =
            Number.isNaN(fechaDesde.getTime()) ? new Date(0) : fechaDesde;
        const limiteSolicitado =
            Number(req.query.limite || 100);
        const limite =
            Number.isFinite(limiteSolicitado)
                ? Math.min(Math.max(limiteSolicitado, 1), 500)
                : 100;

        const resultado =
        await pool.query(
            `
            SELECT
                event_id AS "eventId",
                tipo,
                entidad,
                entidad_id AS "entidadId",
                payload,
                estado,
                recibido_at AS "recibidoAt"
            FROM public.sync_eventos
            WHERE negocio_id = $1
            AND recibido_at > $2
            AND ($3::text = '' OR device_id <> $3)
            ORDER BY recibido_at ASC
            LIMIT $4
            `,
            [negocio.id, desde, deviceId || "", limite]
        );

        res.json({
            ok: true,
            eventos: resultado.rows
        });
    } catch (error) {
        responderError(res, error);
    }
});

app.get("/updates/latest", requerirAccesoNegocio, async (req, res) => {
    try {
        const canal =
            String(req.query.canal || "stable");
        const plataforma =
            String(req.query.plataforma || "windows");
        const currentVersion =
            String(req.query.currentVersion || req.get("x-app-version") || config.appVersion);

        const resultado =
        await pool.query(
            `
            SELECT *
            FROM public.app_versiones
            WHERE canal = $1
            AND plataforma = $2
            AND publicada = true
            ORDER BY created_at DESC, id DESC
            LIMIT 1
            `,
            [canal, plataforma]
        );

        const version =
            resultado.rows[0] || null;
        const updateAvailable =
            Boolean(version && versionEsMayor(version.version, currentVersion));

        res.json({
            ok: true,
            updateAvailable,
            currentVersion,
            currentServerVersion: config.appVersion,
            latest: version
        });
    } catch (error) {
        responderError(res, error);
    }
});

function normalizarCodigo(codigo) {
    const texto = String(codigo || "").trim();
    if (PINTURA.test(texto)) return texto.toUpperCase();
    return texto
        .replace(/[^a-zA-Z0-9]/g, "")
        .trim();
}

// Resuelve el negocio de la peticion a partir del token ya verificado
// por requerirAccesoNegocio (dispositivo o cuenta) -- ya no confia en
// ningun slug mandado por el cliente. Se re-consulta la fila completa
// para conservar la misma forma que usaba el codigo existente
// (negocio.id, .slug, .nombre, .estado, .plan).
async function negocioActual(req) {
    const negocioId = req.negocioDispositivo?.negocio_id ?? req.negocioAutenticado?.negocio_id;

    if (!negocioId) {
        const error = new Error("Este equipo no esta vinculado a ningun negocio");
        error.httpStatus = 401;
        throw error;
    }

    const resultado = await pool.query(
        `SELECT id, slug, nombre, giro, estado, plan, telefono, direccion, logo, color,
                nivel_precio_por_defecto, slogan, correo_negocio, onboarding_completado_at
           FROM public.negocios WHERE id = $1 LIMIT 1`,
        [negocioId]
    );

    if (resultado.rows.length === 0) {
        const error = new Error("Negocio no encontrado");
        error.httpStatus = 404;
        throw error;
    }

    return resultado.rows[0];
}

// "Identificar producto por foto" (catalogado en catalogo_funciones
// como 'ia.identificar_producto_foto') ya no es un stub -- la
// implementacion real vive en ia-server.js junto con las demas rutas
// de IA de un turno (mismo patron: Haiku, gateado por
// licenciaDelNegocio().iaDisponible).

const { normalizarCodigoFoto, sqlCodigoComparable, PINTURA } = require("./llave-foto");

async function comprimirImagen(buffer, anchoMax = 320) {
    return sharp(buffer)
        .resize({ width: anchoMax, withoutEnlargement: true })
        .jpeg({ quality: 72 })
        .toBuffer();
}

// Un zip de varias paginas del Banco de Contenido Digital de Truper (hasta
// 5 paginas por descarga, cada una con varias fotos por producto en alta
// resolucion) puede pesar bastante mas que un zip de una sola pagina --
// 200MB de margen cubre eso comodo; las fotos igual se comprimen a ~320px
// del lado del servidor antes de guardarse, asi que el tamano original de
// subida no afecta lo que se guarda en la base de datos.
const uploadZipsFotosProducto = multer({
    dest: os.tmpdir(),
    limits: { fileSize: 200 * 1024 * 1024, files: 30 }
});

// Envuelve multer a mano (en vez de pasarlo directo como middleware) para
// que cualquier error de subida (archivo muy pesado, multipart mal formado,
// etc.) siempre regrese JSON -- si no, Express cae a su pagina de error en
// HTML y el navegador truena con "Unexpected token '<'" al parsearla como
// JSON.
function manejarSubidaFotosProducto(req, res, next) {
    uploadZipsFotosProducto.array("zips", 30)(req, res, error => {
        if (error) {
            const esMuyPesado = error.code === "LIMIT_FILE_SIZE";

            res.status(400).json({
                ok: false,
                error: esMuyPesado
                    ? "Este archivo pesa mas de 200MB. Descarga menos paginas juntas o en menor resolucion desde el Banco de Contenido Digital e intenta de nuevo."
                    : (error.message || "No se pudo procesar el archivo subido")
            });
            return;
        }
        next();
    });
}

async function procesarZipFotosProducto(rutaZip, negocioId) {
    const resumen = { fotosGuardadas: 0, errores: [] };

    let zip;
    try {
        zip = new AdmZip(rutaZip);
    } catch (error) {
        resumen.errores.push(`Zip invalido: ${error.message}`);
        return resumen;
    }

    const carpetas = new Map();

    for (const entry of zip.getEntries()) {
        if (entry.isDirectory) continue;

        const partes = entry.entryName.split("/").filter(Boolean);
        if (partes.length < 2) continue;

        const carpeta = partes[0];
        const nombreArchivo = partes[partes.length - 1];

        if (!/\.(jpg|jpeg|png|webp)$/i.test(nombreArchivo)) continue;

        if (!carpetas.has(carpeta)) carpetas.set(carpeta, []);
        carpetas.get(carpeta).push({ nombreArchivo, entry });
    }

    for (const [carpeta, archivos] of carpetas) {
        try {
            const principal = archivos[0];
            const resto = archivos.slice(1);

            const codigoArchivo = principal.nombreArchivo
                .replace(/\.(jpg|jpeg|png|webp)$/i, "")
                .split("+")[0];

            // El nombre de carpeta del zip suele ser el ID interno numerico de
            // Truper para ese producto (ej. "14928"), distinto de la clave
            // impresa en el empaque (ej. "ACES-4T-14") -- Diprofer a veces usa
            // ese mismo numero como codigo real del producto, asi que se
            // guarda la foto bajo los dos para que cualquiera de los dos
            // haga match.
            const codigos = [...new Set([
                normalizarCodigoFoto(codigoArchivo),
                normalizarCodigoFoto(carpeta)
            ])].filter(Boolean);

            if (codigos.length === 0) continue;

            const bufferPrincipal = await comprimirImagen(principal.entry.getData(), 320);
            const buffersGaleria = [];

            for (const item of resto) {
                buffersGaleria.push(await comprimirImagen(item.entry.getData(), 480));
            }

            for (const codigo of codigos) {
                const upsert = await pool.query(
                    `
                    INSERT INTO public.fotos_producto (negocio_id, codigo, imagen_principal, imagen_principal_tipo, actualizado_at)
                    VALUES ($1, $2, $3, 'image/jpeg', NOW())
                    ON CONFLICT (negocio_id, codigo)
                    DO UPDATE SET imagen_principal = $3, imagen_principal_tipo = 'image/jpeg', actualizado_at = NOW()
                    RETURNING id
                    `,
                    [negocioId, codigo, bufferPrincipal]
                );

                const fotoProductoId = upsert.rows[0].id;

                await pool.query(
                    `DELETE FROM public.fotos_producto_galeria WHERE foto_producto_id = $1`,
                    [fotoProductoId]
                );

                let orden = 0;
                for (const bufferGaleria of buffersGaleria) {
                    await pool.query(
                        `
                        INSERT INTO public.fotos_producto_galeria (foto_producto_id, orden, imagen, tipo)
                        VALUES ($1, $2, $3, 'image/jpeg')
                        `,
                        [fotoProductoId, orden, bufferGaleria]
                    );

                    orden += 1;
                }
            }

            resumen.fotosGuardadas += 1;
        } catch (error) {
            resumen.errores.push(error.message);
        }
    }

    return resumen;
}

function obtenerDeviceId(req) {
    return String(
        req.headers["x-device-id"] ||
        req.body?.deviceId ||
        req.query.deviceId ||
        ""
    ).trim();
}

function calcularModoLicencia(licencia) {
    if (!licencia) return "bloqueado";
    if (licencia.estado === "suspendida" || licencia.estado === "cancelada") {
        return "bloqueado";
    }

    if (!licencia.fecha_vencimiento) {
        return licencia.estado === "vencida" ? "limitado" : "normal";
    }

    const vence =
        new Date(licencia.fecha_vencimiento).getTime();
    const ahora =
        Date.now();

    if (ahora <= vence) return "normal";

    const graciaMs =
        Number(licencia.gracia_dias || 0) * 24 * 60 * 60 * 1000;

    if (ahora <= vence + graciaMs) return "gracia";

    return "limitado";
}

async function licenciaActual(negocio) {
    const resultado =
    await pool.query(
        `
        INSERT INTO public.licencias
            (negocio_id, estado, plan, fecha_vencimiento, gracia_dias)
        VALUES
            ($1, 'activa', $2, NOW() + INTERVAL '30 days', 15)
        ON CONFLICT (negocio_id)
        DO UPDATE SET updated_at = NOW()
        RETURNING *
        `,
        [negocio.id, negocio.plan || "demo"]
    );

    const licencia =
        resultado.rows[0];

    return {
        ...licencia,
        licenseKey: licencia.license_key,
        modo: calcularModoLicencia(licencia)
    };
}

async function exigirLicenciaActiva(res, negocio, operacion) {
    const licencia = await licenciaActual(negocio);

    if (["limitado", "bloqueado"].includes(licencia.modo)) {
        res.status(402).json({
            ok: false,
            error: `No se puede continuar con ${operacion} porque la licencia esta en modo ${licencia.modo}.`,
            licenciaModo: licencia.modo
        });

        return null;
    }

    return licencia;
}

// Esta funcion corre ~33 sentencias DDL (CREATE TABLE / ALTER TABLE
// ADD COLUMN IF NOT EXISTS) contra Postgres. Se llama antes de 8 rutas
// distintas (ventas, historial, reportes...) para asegurar que el
// esquema ya tenga las columnas que el codigo espera -- pero sin este
// candado se repetian las 33 sentencias en CADA peticion, aunque el
// esquema ya estuviera al dia desde hace rato. Cada ALTER TABLE ADD
// COLUMN IF NOT EXISTS toma brevemente un lock de la tabla aunque no
// haga nada, y sumados esos ~33 viajes de ida y vuelta a una base de
// datos remota facilmente pasaban de 5 segundos por peticion -- medido
// en vivo: la pantalla de Reportes tardaba hasta 16s en cargar por
// esto. Una vez que corre exitosamente en este proceso, el esquema no
// vuelve a cambiar solo -- cambia con un despliegue de codigo nuevo,
// que reinicia el proceso y limpia esta bandera de todos modos.
let columnasHistorialVentasAseguradas = false;

async function asegurarColumnasHistorialVentas(client = pool) {
    if (columnasHistorialVentasAseguradas) return;

    await client.query(`
        CREATE TABLE IF NOT EXISTS public.folio_contadores (
            negocio_id INTEGER NOT NULL REFERENCES public.negocios(id) ON DELETE CASCADE,
            tipo TEXT NOT NULL,
            ultimo_numero INTEGER NOT NULL DEFAULT 0,
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            PRIMARY KEY (negocio_id, tipo)
        )
    `);
    await client.query(`
        ALTER TABLE public.historial_ventas
        ADD COLUMN IF NOT EXISTS subtotal NUMERIC(12,2) NOT NULL DEFAULT 0
    `);
    await client.query(`
        ALTER TABLE public.historial_ventas
        ADD COLUMN IF NOT EXISTS descuento NUMERIC(12,2) NOT NULL DEFAULT 0
    `);
    await client.query(`
        ALTER TABLE public.historial_ventas
        ADD COLUMN IF NOT EXISTS descuento_tipo TEXT NOT NULL DEFAULT 'ninguno'
    `);
    await client.query(`
        ALTER TABLE public.historial_ventas
        ADD COLUMN IF NOT EXISTS descuento_valor NUMERIC(12,2) NOT NULL DEFAULT 0
    `);
    await client.query(`
        ALTER TABLE public.historial_ventas
        ADD COLUMN IF NOT EXISTS cliente_id INTEGER
    `);
    await client.query(`
        ALTER TABLE public.historial_ventas
        ADD COLUMN IF NOT EXISTS productos JSONB NOT NULL DEFAULT '[]'::jsonb
    `);
    await client.query(`
        ALTER TABLE public.historial_ventas
        ADD COLUMN IF NOT EXISTS metodo_pago TEXT NOT NULL DEFAULT 'efectivo'
    `);
    await client.query(`
        ALTER TABLE public.historial_ventas
        ADD COLUMN IF NOT EXISTS pago_efectivo NUMERIC(12,2) NOT NULL DEFAULT 0
    `);
    await client.query(`
        ALTER TABLE public.historial_ventas
        ADD COLUMN IF NOT EXISTS pago_tarjeta NUMERIC(12,2) NOT NULL DEFAULT 0
    `);
    await client.query(`
        ALTER TABLE public.historial_ventas
        ADD COLUMN IF NOT EXISTS pago_transferencia NUMERIC(12,2) NOT NULL DEFAULT 0
    `);
    await client.query(`
        ALTER TABLE public.historial_ventas
        ADD COLUMN IF NOT EXISTS pago_credito NUMERIC(12,2) NOT NULL DEFAULT 0
    `);
    await client.query(`
        ALTER TABLE public.historial_ventas
        ADD COLUMN IF NOT EXISTS pago_recibido NUMERIC(12,2) NOT NULL DEFAULT 0
    `);
    await client.query(`
        ALTER TABLE public.historial_ventas
        ADD COLUMN IF NOT EXISTS cambio NUMERIC(12,2) NOT NULL DEFAULT 0
    `);
    await client.query(`
        ALTER TABLE public.historial_ventas
        ADD COLUMN IF NOT EXISTS pagos_json JSONB NOT NULL DEFAULT '{}'::jsonb
    `);
    await client.query(`
        ALTER TABLE public.historial_ventas
        ADD COLUMN IF NOT EXISTS venta_id INTEGER
    `);
    await client.query(`
        ALTER TABLE public.historial_ventas
        ADD COLUMN IF NOT EXISTS folio TEXT
    `);
    await client.query(`
        ALTER TABLE public.historial_ventas
        ADD COLUMN IF NOT EXISTS folio_numero INTEGER
    `);
    await client.query(`
        ALTER TABLE public.historial_ventas
        ADD COLUMN IF NOT EXISTS turno_id INTEGER
    `);
    await client.query(`
        ALTER TABLE public.historial_ventas
        ADD COLUMN IF NOT EXISTS cajero_usuario TEXT
    `);
    await client.query(`
        ALTER TABLE public.historial_ventas
        ADD COLUMN IF NOT EXISTS cajero_nombre TEXT
    `);
    await client.query(`
        ALTER TABLE public.historial_ventas
        ADD COLUMN IF NOT EXISTS cliente_nombre TEXT
    `);
    await client.query(`
        ALTER TABLE public.historial_ventas
        ADD COLUMN IF NOT EXISTS estado TEXT NOT NULL DEFAULT 'completada'
    `);
    await client.query(`
        ALTER TABLE public.ventas
        ADD COLUMN IF NOT EXISTS folio TEXT
    `);
    await client.query(`
        ALTER TABLE public.ventas
        ADD COLUMN IF NOT EXISTS folio_numero INTEGER
    `);
    await client.query(`
        ALTER TABLE public.ventas
        ADD COLUMN IF NOT EXISTS turno_id INTEGER
    `);
    await client.query(`
        ALTER TABLE public.ventas
        ADD COLUMN IF NOT EXISTS estado TEXT NOT NULL DEFAULT 'completada'
    `);
    await client.query(`
        WITH maximos AS (
            SELECT negocio_id, COALESCE(MAX(folio_numero), 0) AS base
            FROM public.historial_ventas
            WHERE folio_numero IS NOT NULL
            GROUP BY negocio_id
        ),
        numeradas AS (
            SELECT
                h.id,
                COALESCE(m.base, 0) +
                ROW_NUMBER() OVER (PARTITION BY h.negocio_id ORDER BY h.fecha ASC, h.id ASC) AS numero
            FROM public.historial_ventas h
            LEFT JOIN maximos m ON m.negocio_id = h.negocio_id
            WHERE h.folio IS NULL
        )
        UPDATE public.historial_ventas h
        SET
            folio_numero = numeradas.numero,
            folio = 'V-' || LPAD(numeradas.numero::text, 6, '0')
        FROM numeradas
        WHERE h.id = numeradas.id
    `);
    await client.query(`
        UPDATE public.ventas v
        SET
            folio = h.folio,
            folio_numero = h.folio_numero
        FROM public.historial_ventas h
        WHERE h.venta_id = v.id
        AND v.negocio_id = h.negocio_id
        AND v.folio IS NULL
    `);
    await client.query(`
        INSERT INTO public.folio_contadores (negocio_id, tipo, ultimo_numero, updated_at)
        SELECT negocio_id, 'venta', COALESCE(MAX(folio_numero), 0), NOW()
        FROM public.historial_ventas
        GROUP BY negocio_id
        ON CONFLICT (negocio_id, tipo)
        DO UPDATE SET
            ultimo_numero = GREATEST(public.folio_contadores.ultimo_numero, EXCLUDED.ultimo_numero),
            updated_at = NOW()
    `);
    await client.query(`
        CREATE UNIQUE INDEX IF NOT EXISTS idx_historial_ventas_negocio_folio
        ON public.historial_ventas (negocio_id, folio)
        WHERE folio IS NOT NULL
    `);
    // Deja que /ventas y /creditos/clientes/:id/cargos sean idempotentes:
    // si el mismo intento de cobro se reenvia (red que se cae despues de
    // que el servidor ya guardo la venta, cajero que reintenta), la
    // segunda peticion con la misma llave regresa la venta original en
    // vez de registrarla -- y descontar stock -- una segunda vez.
    await client.query(`
        ALTER TABLE public.historial_ventas
        ADD COLUMN IF NOT EXISTS idempotency_key TEXT
    `);
    await client.query(`
        CREATE UNIQUE INDEX IF NOT EXISTS idx_historial_ventas_negocio_idempotency
        ON public.historial_ventas (negocio_id, idempotency_key)
        WHERE idempotency_key IS NOT NULL
    `);
    // Codigo publico corto para el ticket digital (QR + link en el
    // recibo impreso, ver ticket-publico-server.js). Sin negocio_id en
    // el indice -- igual que pedidos_market.codigo_recogida, la
    // unicidad es global. Nullable para siempre: ventas viejas y el
    // raro caso de colision (ver el catch de 23505 mas abajo) se
    // quedan sin codigo, nunca se rellenan retroactivamente.
    await client.query(`
        ALTER TABLE public.historial_ventas
        ADD COLUMN IF NOT EXISTS codigo_publico TEXT
    `);
    await client.query(`
        CREATE UNIQUE INDEX IF NOT EXISTS idx_historial_ventas_codigo_publico
        ON public.historial_ventas (codigo_publico)
        WHERE codigo_publico IS NOT NULL
    `);
    await client.query(`
        CREATE TABLE IF NOT EXISTS public.comprobantes_venta (
            id SERIAL PRIMARY KEY,
            negocio_id INTEGER NOT NULL REFERENCES public.negocios(id) ON DELETE CASCADE,
            venta_id INTEGER,
            historial_id INTEGER NOT NULL REFERENCES public.historial_ventas(id) ON DELETE CASCADE,
            folio TEXT NOT NULL,
            tipo TEXT NOT NULL DEFAULT 'nota',
            cliente_nombre TEXT,
            obra TEXT,
            observaciones TEXT,
            subtotal_original NUMERIC(12,2) NOT NULL DEFAULT 0,
            total_original NUMERIC(12,2) NOT NULL DEFAULT 0,
            total_mostrado NUMERIC(12,2) NOT NULL DEFAULT 0,
            motivo_ajuste TEXT,
            autorizado_por TEXT,
            creado_por TEXT,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
    `);
    await client.query(`
        CREATE TABLE IF NOT EXISTS public.bitacora_comprobantes (
            id SERIAL PRIMARY KEY,
            negocio_id INTEGER NOT NULL REFERENCES public.negocios(id) ON DELETE CASCADE,
            comprobante_id INTEGER REFERENCES public.comprobantes_venta(id) ON DELETE SET NULL,
            historial_id INTEGER NOT NULL REFERENCES public.historial_ventas(id) ON DELETE CASCADE,
            folio TEXT NOT NULL,
            usuario_autorizo TEXT NOT NULL,
            total_original NUMERIC(12,2) NOT NULL DEFAULT 0,
            total_mostrado NUMERIC(12,2) NOT NULL DEFAULT 0,
            motivo TEXT NOT NULL DEFAULT '',
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
    `);

    columnasHistorialVentasAseguradas = true;
}

async function siguienteFolioVenta(client, negocioId) {
    const resultado = await client.query(
        `
        INSERT INTO public.folio_contadores (negocio_id, tipo, ultimo_numero, updated_at)
        VALUES ($1, 'venta', 1, NOW())
        ON CONFLICT (negocio_id, tipo)
        DO UPDATE SET
            ultimo_numero = public.folio_contadores.ultimo_numero + 1,
            updated_at = NOW()
        RETURNING ultimo_numero
        `,
        [negocioId]
    );

    const numero = Number(resultado.rows[0]?.ultimo_numero || 1);
    return {
        numero,
        folio: `V-${String(numero).padStart(6, "0")}`
    };
}

// empleadoId opcional: con "usuarios del sistema" (x-empleado-id),
// resuelve el turno de ESE empleado -- no "el mas reciente del
// negocio" -- para que una venta se atribuya al turno correcto durante
// un relevo (cajero de la manana y de la tarde con turno abierto a la
// vez). Sin empleadoId, mismo comportamiento negocio-wide de siempre.
async function turnoActivoVenta(client, negocioId, empleadoId = null) {
    // Con un solo cajon (caja-compartida.js) la venta entra a la caja abierta del negocio, la tenga quien la tenga.
    empleadoId = await duenoDeCaja(client, negocioId, empleadoId);
    const resultado = await client.query(
        `
        SELECT id, usuario
        FROM public.turnos_caja
        WHERE negocio_id = $1
        AND estado = 'abierto'
        AND ($2::integer IS NULL OR empleado_id = $2)
        ORDER BY abierto_at DESC
        LIMIT 1
        `,
        [negocioId, empleadoId]
    );

    return resultado.rows[0] || null;
}

async function validarPinAdministrador(client, negocioId, pin) {
    const limpio = String(pin || "").trim();
    if (!limpio) return null;

    // usuarios.password es una columna vieja sin uso real (los usuarios
    // se crean con password_hash) -- el PIN de administrador real vive en
    // empleados.pin_hash (mismo sistema que /dispositivo/empleados/verificar-pin).
    const resultado = await client.query(
        `
        SELECT id, nombre AS usuario, rol, pin_hash
        FROM public.empleados
        WHERE negocio_id = $1
        AND activo = true
        AND rol = 'Administrador'
        `,
        [negocioId]
    );

    const admin = resultado.rows.find(fila => verificarPassword(limpio, fila.pin_hash));
    return admin ? { id: admin.id, usuario: admin.usuario, rol: admin.rol } : null;
}

// Auditoria minima: quien hizo que en las acciones mas sensibles --
// las que ya piden PIN de administrador, o las que borran/cambian
// algo que no se deshace con un clic (eliminar producto, renombrar
// categoria en masa). Alcance chico a proposito, no un log general de
// toda accion del sistema. Nunca debe tumbar la accion que esta
// registrando -- si la escritura falla, solo se avisa en consola.
async function registrarBitacora(clientOPool, negocioId, empleadoId, accion, detalle = {}) {
    try {
        await clientOPool.query(
            `INSERT INTO public.bitacora_acciones (negocio_id, empleado_id, accion, detalle) VALUES ($1, $2, $3, $4::jsonb)`,
            [negocioId, empleadoId || null, accion, JSON.stringify(detalle)]
        );
    } catch (error) {
        console.warn(`No se pudo registrar bitacora (${accion}):`, error.message);
    }
}

async function asegurarColumnasMovimientosCredito(client = pool) {
    // Turno de caja en el que se cobro un abono: con turnos simultaneos cada corte cuenta solo los abonos de su turno.
    // Nulo en los abonos viejos (esos se siguen asignando por horario).
    await client.query(`
        ALTER TABLE public.movimientos_credito
        ADD COLUMN IF NOT EXISTS turno_id INTEGER
    `);
    await client.query(`
        ALTER TABLE public.movimientos_credito
        ADD COLUMN IF NOT EXISTS subtotal NUMERIC(12,2) NOT NULL DEFAULT 0
    `);
    await client.query(`
        ALTER TABLE public.movimientos_credito
        ADD COLUMN IF NOT EXISTS descuento NUMERIC(12,2) NOT NULL DEFAULT 0
    `);
    await client.query(`
        ALTER TABLE public.movimientos_credito
        ADD COLUMN IF NOT EXISTS descuento_tipo TEXT NOT NULL DEFAULT 'ninguno'
    `);
    await client.query(`
        ALTER TABLE public.movimientos_credito
        ADD COLUMN IF NOT EXISTS descuento_valor NUMERIC(12,2) NOT NULL DEFAULT 0
    `);
}

function productosEvento(payload) {
    return Array.isArray(payload?.productos)
        ? payload.productos
        : [];
}

function numeroSync(valor, fallback = 0) {
    const numero =
        Number(valor ?? fallback);

    return Number.isFinite(numero)
        ? numero
        : fallback;
}

function datosProductoSync(payload = {}) {
    // El formulario manda "" en lo que se dejo en blanco; Postgres no acepta "" como numero.
    const vacio = valor => valor === "" ? null : valor;

    return {
        nombre: String(payload.nombre || "").trim(),
        precio: numeroSync(payload.precio ?? payload.precioPublico, 0),
        stock: numeroSync(payload.stock, 0),
        codigo: normalizarCodigo(payload.codigo) || payload.codigo || "",
        proveedor: payload.proveedor || "",
        ubicacion: payload.ubicacion || "",
        categoria: payload.categoria || "",
        subcategoria: payload.subcategoria || "",
        marca: payload.marca || "",
        descripcion: payload.descripcion || "",
        unidadVenta: payload.unidadVenta || payload.unidad_venta || "pieza",
        precioDistribuidor: vacio(payload.precioDistribuidor ?? payload.precio_distribuidor ?? null),
        precioMayoreo: vacio(payload.precioMayoreo ?? payload.precio_mayoreo ?? null),
        precioPublico: vacio(payload.precioPublico ?? payload.precio_publico ?? null) ?? vacio(payload.precio ?? null),
        stockMinimo: vacio(payload.stockMinimo ?? payload.stock_minimo ?? null) ?? 3,
        altaRotacion: payload.altaRotacion ?? payload.alta_rotacion ?? "",
        tipoProducto: payload.tipoProducto ?? payload.tipo_producto ?? "catalogo",
        presentacionCompra: payload.presentacionCompra ?? payload.presentacion_compra ?? "",
        factorConversion: vacio(payload.factorConversion ?? payload.factor_conversion ?? null),
        basculaDigital: payload.basculaDigital ?? payload.bascula_digital ?? "no",
        codigosRelacionados: payload.codigosRelacionados || payload.codigos_relacionados || []
    };
}

// Mueve el stock entero de un producto aceptando cantidades con decimales.
// productos.stock es INTEGER; la fraccion vive en stock_resto (0 <= resto < 1)
// y la existencia real es stock + stock_resto. Con cantidades enteras el
// resultado es identico a "stock = stock + delta" de siempre (resto queda en
// 0). Un solo UPDATE atomico: dos cajas moviendo el mismo producto no se
// pisan. piso:true evita que la existencia quede negativa (ventas).
async function moverStockDecimal(client, negocioId, productoId, delta, { piso = false } = {}) {
    await client.query(
        `
        UPDATE public.productos
        SET stock = CASE
                WHEN $4::boolean AND (stock + stock_resto + $1::numeric) <= 0 THEN 0
                ELSE FLOOR(stock + stock_resto + $1::numeric)::int
            END,
            stock_resto = CASE
                WHEN $4::boolean AND (stock + stock_resto + $1::numeric) <= 0 THEN 0
                ELSE (stock + stock_resto + $1::numeric)
                     - FLOOR(stock + stock_resto + $1::numeric)
            END
        WHERE id = $2
        AND negocio_id = $3
        `,
        [delta, productoId, negocioId, piso]
    );
}

async function descontarStockVentaProducto(client, negocioId, productoVenta = {}) {
    const productoId =
        Number(productoVenta.id || productoVenta.productoId || 0);
    const cantidad =
        Number(productoVenta.cantidad || 1);

    if (!productoId || !Number.isFinite(cantidad) || cantidad <= 0) {
        return;
    }

    const modoVenta =
        productoVenta.modoVenta === "pieza" ? "pieza" : "bolsa";

    if (modoVenta !== "pieza") {
        // GREATEST evita que el stock quede en negativo si se vendio de
        // mas (dos cajas cobrando la ultima pieza casi al mismo tiempo,
        // o inventario ya desfasado de la realidad) -- no bloquea la
        // venta (eso es una decision de negocio aparte, no se toca
        // aqui), solo evita que el numero deje de tener sentido.
        await moverStockDecimal(client, negocioId, productoId, -cantidad, { piso: true });
        return;
    }

    // Venta por pieza suelta: si no alcanzan las piezas sueltas en existencia,
    // se abren bolsas cerradas automaticamente (sin interrumpir al cajero) para
    // completar la venta, hasta donde alcancen las bolsas disponibles.
    // FOR UPDATE bloquea la fila mientras dura esta transaccion -- sin
    // esto, dos ventas del mismo producto casi al mismo tiempo podian
    // leer el mismo stock inicial y una de las dos actualizaciones se
    // perdia (la clasica carrera de leer-calcular-escribir en el
    // servidor en vez de dejar que Postgres lo haga atomico).
    const actual = await client.query(
        `
        SELECT stock, piezas_sueltas_stock, piezas_por_bolsa
        FROM public.productos
        WHERE id = $1
        AND negocio_id = $2
        FOR UPDATE
        `,
        [productoId, negocioId]
    );

    const fila = actual.rows[0];

    if (!fila) return;

    const piezasActuales =
        Number(fila.piezas_sueltas_stock || 0);
    const bolsasActuales =
        Number(fila.stock || 0);
    const piezasPorBolsa =
        Number(fila.piezas_por_bolsa || 0);

    let nuevasBolsas = bolsasActuales;
    let nuevasPiezas = piezasActuales - cantidad;

    if (piezasActuales < cantidad && piezasPorBolsa > 0) {
        const faltante = cantidad - piezasActuales;
        const bolsasNecesarias = Math.ceil(faltante / piezasPorBolsa);
        const bolsasAAbrir = Math.min(bolsasNecesarias, Math.max(0, bolsasActuales));

        nuevasBolsas = bolsasActuales - bolsasAAbrir;
        nuevasPiezas = piezasActuales + (bolsasAAbrir * piezasPorBolsa) - cantidad;
    }

    // Mismo piso que el modo bolsa -- si se vendieron mas piezas de las
    // que alcanzaba a cubrir ni abriendo todas las bolsas disponibles,
    // no se deja el conteo en negativo.
    nuevasPiezas = Math.max(0, nuevasPiezas);

    await client.query(
        `
        UPDATE public.productos
        SET stock = $1,
            piezas_sueltas_stock = $2
        WHERE id = $3
        AND negocio_id = $4
        `,
        [nuevasBolsas, nuevasPiezas, productoId, negocioId]
    );
}

async function descontarInventarioPorProductos(client, negocioId, productos = []) {
    for (const producto of productos) {
        await descontarStockVentaProducto(client, negocioId, producto);
    }
}

// Espejo de descontarStockVentaProducto, usado por "Cancelar venta" --
// nunca intenta volver a cerrar una bolsa que se abrio automaticamente
// durante la venta original (no hay forma de saber cuantas se abrieron,
// y fisicamente tampoco tendria sentido "re-sellar" una bolsa ya
// abierta): las piezas sueltas vuelven a la existencia suelta, que es
// lo correcto. Mismo "mejor esfuerzo" que ya acepta "Cambiar producto"
// si la venta original topo el piso de stock en 0 por vender de mas.
async function restaurarStockVentaProducto(client, negocioId, productoVenta = {}) {
    const productoId =
        Number(productoVenta.id || productoVenta.productoId || 0);
    const cantidad =
        Number(productoVenta.cantidad || 0);

    if (!productoId || !Number.isFinite(cantidad) || cantidad <= 0) {
        return;
    }

    const modoVenta =
        productoVenta.modoVenta === "pieza" ? "pieza" : "bolsa";

    if (modoVenta === "pieza") {
        await client.query(
            `
            UPDATE public.productos
            SET piezas_sueltas_stock = COALESCE(piezas_sueltas_stock, 0) + $1
            WHERE id = $2
            AND negocio_id = $3
            `,
            [cantidad, productoId, negocioId]
        );
        return;
    }

    await moverStockDecimal(client, negocioId, productoId, cantidad);
}

async function restaurarInventarioPorProductos(client, negocioId, productos = []) {
    for (const producto of productos) {
        await restaurarStockVentaProducto(client, negocioId, producto);
    }
}

async function guardarCodigosProductoClient(client, productoId, datos, negocioId) {
    const codigos =
        new Map();

    const agregarCodigo = (codigo, tipo = "barra", proveedor = "") => {
        const limpio =
            normalizarCodigo(codigo);

        if (!limpio) return;

        const llave =
            `${limpio}-${tipo}-${proveedor || ""}`.toLowerCase();

        codigos.set(llave, {
            codigo: limpio,
            tipo,
            proveedor: proveedor || ""
        });
    };

    agregarCodigo(datos.codigo, "barra", datos.proveedor);

    if (Array.isArray(datos.codigosRelacionados)) {
        for (const item of datos.codigosRelacionados) {
            if (typeof item === "string") {
                agregarCodigo(item, "alterno", datos.proveedor);
            } else {
                agregarCodigo(
                    item.codigo,
                    item.tipo || "alterno",
                    item.proveedor || datos.proveedor
                );
            }
        }
    } else if (typeof datos.codigosRelacionados === "string") {
        datos.codigosRelacionados
            .split(/[\n,; ]+/)
            .forEach(codigo =>
                agregarCodigo(codigo, "alterno", datos.proveedor)
            );
    }

    await client.query(
        `
        DELETE FROM public.producto_codigos
        WHERE producto_id = $1
        AND negocio_id = $2
        `,
        [productoId, negocioId]
    );

    for (const item of codigos.values()) {
        await client.query(
            `
            INSERT INTO public.producto_codigos
                (negocio_id, producto_id, codigo, tipo, proveedor)
            VALUES ($1, $2, $3, $4, $5)
            ON CONFLICT DO NOTHING
            `,
            [
                negocioId,
                productoId,
                item.codigo,
                item.tipo,
                item.proveedor
            ]
        );
    }
}

const DIAS_VIGENCIA_PRODUCTO_OFFLINE = 3;

async function aplicarProductoSync(client, negocio, tipo, payload = {}) {
    const productoId =
        Number(payload.productoId || payload.id || 0);

    if (tipo === "producto_eliminado") {
        if (!productoId) {
            throw new Error("Producto offline sin productoId para eliminar");
        }

        await client.query(
            `
            DELETE FROM public.productos
            WHERE id = $1
            AND negocio_id = $2
            `,
            [productoId, negocio.id]
        );

        return {
            accion: "producto_eliminado",
            productoId
        };
    }

    // Un alta o edicion que se quedo atorada varios dias ya no se aplica: pisaria el precio
    // y las existencias actuales (o duplicaria un producto que ya se volvio a capturar).
    const capturado = Date.parse(payload.fechaLocal || "");
    if (Number.isFinite(capturado) && Date.now() - capturado > DIAS_VIGENCIA_PRODUCTO_OFFLINE * 86400000) {
        return {
            accion: "producto_offline_viejo_ignorado",
            productoId: productoId || null
        };
    }

    const datos =
        datosProductoSync(payload);

    if (!datos.nombre) {
        throw new Error("Producto offline sin nombre");
    }

    if (tipo === "producto_actualizado" && productoId) {
        const resultado = await client.query(
            `
            UPDATE public.productos
            SET
                nombre = $1,
                precio = $2,
                stock = $3,
                codigo = $4,
                proveedor = $5,
                ubicacion = $6,
                categoria = $7,
                subcategoria = $8,
                marca = $9,
                descripcion = $10,
                unidad_venta = $11,
                precio_distribuidor = $12,
                precio_mayoreo = $13,
                precio_publico = $14,
                stock_minimo = $15,
                alta_rotacion = $16,
                tipo_producto = $17,
                presentacion_compra = $18,
                factor_conversion = $19,
                bascula_digital = $20
            WHERE id = $21
            AND negocio_id = $22
            RETURNING id
            `,
            [
                datos.nombre,
                datos.precio,
                datos.stock,
                datos.codigo,
                datos.proveedor,
                datos.ubicacion,
                datos.categoria,
                datos.subcategoria,
                datos.marca,
                datos.descripcion,
                datos.unidadVenta,
                datos.precioDistribuidor,
                datos.precioMayoreo,
                datos.precioPublico,
                datos.stockMinimo,
                datos.altaRotacion,
                datos.tipoProducto,
                datos.presentacionCompra,
                datos.factorConversion,
                datos.basculaDigital,
                productoId,
                negocio.id
            ]
        );

        if (resultado.rows.length === 0) {
            throw new Error("Producto no encontrado para actualizar");
        }

        await guardarCodigosProductoClient(client, productoId, datos, negocio.id);

        return {
            accion: "producto_actualizado",
            productoId
        };
    }

    const resultado = await client.query(
        `
        INSERT INTO public.productos
        (
            negocio_id,
            nombre,
            precio,
            stock,
            codigo,
            proveedor,
            ubicacion,
            categoria,
            subcategoria,
            marca,
            descripcion,
            unidad_venta,
            precio_distribuidor,
            precio_mayoreo,
            precio_publico,
            stock_minimo,
            alta_rotacion,
            tipo_producto,
            presentacion_compra,
            factor_conversion,
            bascula_digital
        )
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21)
        RETURNING id
        `,
        [
            negocio.id,
            datos.nombre,
            datos.precio,
            datos.stock,
            datos.codigo,
            datos.proveedor,
            datos.ubicacion,
            datos.categoria,
            datos.subcategoria,
            datos.marca,
            datos.descripcion,
            datos.unidadVenta,
            datos.precioDistribuidor,
            datos.precioMayoreo,
            datos.precioPublico,
            datos.stockMinimo,
            datos.altaRotacion,
            datos.tipoProducto,
            datos.presentacionCompra,
            datos.factorConversion,
            datos.basculaDigital
        ]
    );

    const creadoId =
        resultado.rows[0]?.id || null;

    await guardarCodigosProductoClient(client, creadoId, datos, negocio.id);

    return {
        accion: "producto_creado",
        productoId: creadoId
    };
}

async function aplicarClienteCreditoSync(client, negocio, tipo, payload = {}) {
    const clienteId =
        Number(payload.clienteId || payload.id || 0);

    if (tipo === "cliente_credito_eliminado") {
        if (!clienteId) {
            throw new Error("Cliente offline sin clienteId para baja");
        }

        await client.query(
            `
            UPDATE public.clientes_credito
            SET activo = false
            WHERE id = $1
            AND negocio_id = $2
            `,
            [clienteId, negocio.id]
        );

        return {
            accion: "cliente_credito_eliminado",
            clienteId
        };
    }

    const nombre =
        String(payload.nombre || "").trim();

    if (!nombre) {
        throw new Error("Cliente offline sin nombre");
    }

    if (tipo === "cliente_credito_actualizado" && clienteId) {
        const resultado = await client.query(
            `
            UPDATE public.clientes_credito
            SET nombre = $1,
                telefono = $2,
                limite_credito = $3
            WHERE id = $4
            AND negocio_id = $5
            RETURNING id
            `,
            [
                nombre,
                payload.telefono || "",
                numeroSync(payload.limiteCredito ?? payload.limite_credito, 0),
                clienteId,
                negocio.id
            ]
        );

        if (resultado.rows.length === 0) {
            throw new Error("Cliente no encontrado para actualizar");
        }

        return {
            accion: "cliente_credito_actualizado",
            clienteId
        };
    }

    const resultado = await client.query(
        `
        INSERT INTO public.clientes_credito
            (negocio_id, nombre, telefono, limite_credito)
        VALUES ($1, $2, $3, $4)
        RETURNING id
        `,
        [
            negocio.id,
            nombre,
            payload.telefono || null,
            numeroSync(payload.limiteCredito ?? payload.limite_credito, 0)
        ]
    );

    return {
        accion: "cliente_credito_creado",
        clienteId: resultado.rows[0]?.id || null
    };
}

async function aplicarVentaSync(client, negocio, payload) {
    if (payload?.ventaId || payload?.historialId) {
        return {
            accion: "venta_ya_confirmada",
            ventaId: payload.ventaId || null,
            historialId: payload.historialId || null
        };
    }

    const total =
        Number(payload?.total || 0);

    if (!Number.isFinite(total) || total <= 0) {
        throw new Error("Venta offline sin total valido");
    }

    await asegurarColumnasHistorialVentas(client);

    // Cubre el hueco que el propio event_id de sync no puede: la venta
    // se intento primero en linea (con esta misma idempotencyKey), el
    // navegador la dio por fallida porque la respuesta nunca llego, y
    // la encolo offline con un event_id nuevo -- pero el servidor si la
    // habia guardado. Sin este chequeo, aqui se crearia una segunda
    // venta real por el mismo cobro.
    if (payload?.idempotencyKey) {
        const yaExiste = await buscarVentaPorIdempotencyKey(client, negocio.id, payload.idempotencyKey);
        if (yaExiste) {
            return {
                accion: "venta_ya_confirmada",
                folio: yaExiste.folio,
                ventaId: yaExiste.venta_id,
                historialId: yaExiste.id,
                fecha: yaExiste.fecha
            };
        }
    }

    const pagosVenta =
        payload?.pagos || {};
    const metodoPago =
        payload?.metodoPago || "efectivo";
    const recibido =
        Number(payload?.recibido || pagosVenta.efectivo || total);
    const cambio =
        Number(payload?.cambio || 0);
    const folioVenta = await siguienteFolioVenta(client, negocio.id);
    const turno = await turnoActivoVenta(client, negocio.id);

    const ventaCreada = await client.query(
        `
        INSERT INTO public.ventas(negocio_id, total, folio, folio_numero, turno_id, estado)
        VALUES($1, $2, $3, $4, $5, 'completada')
        RETURNING id, fecha, folio
        `,
        [negocio.id, total, folioVenta.folio, folioVenta.numero, turno?.id || null]
    );

    const parametrosHistorialSync = [
        negocio.id,
        ventaCreada.rows[0]?.id || null,
        folioVenta.folio,
        folioVenta.numero,
        turno?.id || null,
        total,
        numeroSync(payload?.subtotal, total),
        numeroSync(payload?.descuento, 0),
        payload?.descuentoTipo || "ninguno",
        numeroSync(payload?.descuentoValor, 0),
        payload?.clienteId ? Number(payload.clienteId) : null,
        payload?.clienteNombre || null,
        payload?.cajeroUsuario || null,
        payload?.cajeroNombre || turno?.usuario || null,
        JSON.stringify(productosEvento(payload)),
        metodoPago,
        Number(pagosVenta.efectivo || (metodoPago === "efectivo" ? recibido : 0)),
        Number(pagosVenta.tarjeta || 0),
        Number(pagosVenta.transferencia || 0),
        Number(pagosVenta.credito || 0),
        recibido,
        cambio,
        JSON.stringify(pagosVenta),
        payload?.idempotencyKey || null,
        Boolean(payload?.requiereFactura),
        payload?.codigoPublico || null
    ];
    const sqlInsertHistorialSync = `
        INSERT INTO public.historial_ventas
            (negocio_id, venta_id, folio, folio_numero, turno_id, total, subtotal, descuento, descuento_tipo, descuento_valor, cliente_id, cliente_nombre, cajero_usuario, cajero_nombre, productos, metodo_pago, pago_efectivo, pago_tarjeta, pago_transferencia, pago_credito, pago_recibido, cambio, pagos_json, estado, idempotency_key, requiere_factura, codigo_publico)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15::jsonb,$16,$17,$18,$19,$20,$21,$22,$23::jsonb,'completada',$24,$25,$26)
        RETURNING id, fecha, folio, codigo_publico
        `;

    let historialCreado;
    await client.query("SAVEPOINT antes_insertar_historial_sync");
    try {
        historialCreado = await client.query(sqlInsertHistorialSync, parametrosHistorialSync);
    } catch (error) {
        // Aqui es obligatorio, no opcional: sin este catch, una venta
        // offline cuyo codigo colisiona fallaria en cada intento de
        // sync con el mismo payload y el mismo codigo, bloqueandose
        // para siempre (markEventsFailed reintenta indefinidamente).
        // ROLLBACK TO SAVEPOINT (no un ROLLBACK completo, y no solo
        // reintentar) es obligatorio: Postgres deja la transaccion
        // "abortada" tras un error, cualquier query nueva en el mismo
        // client truena hasta deshacer el error con el savepoint.
        if (error.code === "23505" && error.constraint === "idx_historial_ventas_codigo_publico") {
            await client.query("ROLLBACK TO SAVEPOINT antes_insertar_historial_sync");
            parametrosHistorialSync[25] = null;
            historialCreado = await client.query(sqlInsertHistorialSync, parametrosHistorialSync);
        } else {
            throw error;
        }
    }

    await descontarInventarioPorProductos(
        client,
        negocio.id,
        productosEvento(payload)
    );

    return {
        accion: "venta_aplicada",
        folio: folioVenta.folio,
        ventaId: ventaCreada.rows[0]?.id || null,
        historialId: historialCreado.rows[0]?.id || null,
        fecha: historialCreado.rows[0]?.fecha || ventaCreada.rows[0]?.fecha || null,
        codigoPublico: historialCreado.rows[0]?.codigo_publico || null
    };
}

async function aplicarCreditoCargoSync(client, negocio, payload) {
    if (payload?.movimientoId) {
        return {
            accion: "credito_ya_confirmado",
            movimientoId: payload.movimientoId
        };
    }

    const clienteId =
        Number(payload?.clienteId || 0);
    const total =
        Number(payload?.total || payload?.monto || 0);

    if (!clienteId) {
        throw new Error("Credito offline sin clienteId");
    }

    if (!Number.isFinite(total) || total <= 0) {
        throw new Error("Credito offline sin total valido");
    }

    const clienteFila = await client.query(
        `SELECT id, nombre, dias_credito, acuerdo_vigente_id, suspendido FROM public.clientes_credito WHERE id = $1 AND negocio_id = $2 FOR UPDATE`,
        [clienteId, negocio.id]
    );

    if (!clienteFila.rows.length) {
        throw new Error("Cliente de credito no encontrado para este negocio");
    }

    const cliente = clienteFila.rows[0];

    const faltaAceptarCondiciones = !cliente.acuerdo_vigente_id && await acuerdoCredito.exigirAceptacionAcuerdo(client, negocio.id);

    if (faltaAceptarCondiciones || cliente.suspendido) {
        throw new Error("Este cliente no tiene un credito activo (falta aceptar sus condiciones, o esta suspendido)");
    }
    const productos = productosEvento(payload);

    // Mismo tratamiento que aplicarVentaSync -- folio real en
    // historial_ventas (metodo_pago='credito') ligado por historial_id,
    // asi una compra a credito hecha sin internet tambien puede usar
    // "Buscar ticket" y "Cambiar producto" despues.
    await asegurarColumnasHistorialVentas(client);

    if (payload?.idempotencyKey) {
        const yaExiste = await buscarVentaPorIdempotencyKey(client, negocio.id, payload.idempotencyKey);
        if (yaExiste) {
            return {
                accion: "credito_ya_confirmado",
                folio: yaExiste.folio,
                historialId: yaExiste.id
            };
        }
    }

    const folioVenta = await siguienteFolioVenta(client, negocio.id);

    const parametrosHistorialCreditoSync = [
        negocio.id,
        folioVenta.folio,
        folioVenta.numero,
        total,
        numeroSync(payload?.subtotal, total),
        numeroSync(payload?.descuento, 0),
        payload?.descuentoTipo || "ninguno",
        numeroSync(payload?.descuentoValor, 0),
        cliente.id,
        cliente.nombre,
        JSON.stringify(productos),
        payload?.idempotencyKey || null,
        Boolean(payload?.requiereFactura),
        payload?.codigoPublico || null
    ];
    const sqlInsertHistorialCreditoSync = `
        INSERT INTO public.historial_ventas
            (negocio_id, folio, folio_numero, total, subtotal, descuento, descuento_tipo, descuento_valor, cliente_id, cliente_nombre, productos, metodo_pago, pago_credito, estado, idempotency_key, requiere_factura, codigo_publico)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, 'credito', $4, 'completada', $12, $13, $14)
        RETURNING id, fecha, folio, codigo_publico
        `;

    let historialCreado;
    await client.query("SAVEPOINT antes_insertar_historial_sync");
    try {
        historialCreado = await client.query(sqlInsertHistorialCreditoSync, parametrosHistorialCreditoSync);
    } catch (error) {
        // ROLLBACK TO SAVEPOINT obligatorio -- ver el comentario en
        // aplicarVentaSync, mismo motivo exacto.
        if (error.code === "23505" && error.constraint === "idx_historial_ventas_codigo_publico") {
            await client.query("ROLLBACK TO SAVEPOINT antes_insertar_historial_sync");
            parametrosHistorialCreditoSync[13] = null;
            historialCreado = await client.query(sqlInsertHistorialCreditoSync, parametrosHistorialCreditoSync);
        } else {
            throw error;
        }
    }

    const resultado = await client.query(
        `
        INSERT INTO public.movimientos_credito
        (
            negocio_id,
            cliente_id,
            tipo,
            referencia,
            concepto,
            monto,
            productos,
            fecha_vencimiento,
            historial_id
        )
        VALUES ($1, $2, 'venta', $3, $4, $5, $6::jsonb, NOW() + ($8 || ' days')::interval, $7)
        RETURNING *
        `,
        [
            negocio.id,
            cliente.id,
            payload?.referencia || `CR-SYNC-${Date.now()}`,
            payload?.concepto || "Venta a credito",
            total,
            JSON.stringify(productos),
            historialCreado.rows[0].id,
            cliente.dias_credito || 15
        ]
    );

    await descontarInventarioPorProductos(
        client,
        negocio.id,
        productos
    );

    return {
        accion: "credito_aplicado",
        movimientoId: resultado.rows[0]?.id || null,
        referencia: resultado.rows[0]?.referencia || null,
        fecha: resultado.rows[0]?.fecha || null,
        folio: folioVenta.folio,
        historialId: historialCreado.rows[0]?.id || null,
        codigoPublico: historialCreado.rows[0]?.codigo_publico || null
    };
}

async function aplicarEventoSync(client, negocio, evento) {
    const tipo =
        String(evento.tipo || "").trim();
    const payload =
        evento.payload || {};

    if (tipo === "venta_creada") {
        return aplicarVentaSync(client, negocio, payload);
    }

    if (tipo === "credito_cargo_creado") {
        return aplicarCreditoCargoSync(client, negocio, payload);
    }

    if (
        tipo === "producto_creado" ||
        tipo === "producto_actualizado" ||
        tipo === "producto_eliminado"
    ) {
        return aplicarProductoSync(client, negocio, tipo, payload);
    }

    if (
        tipo === "cliente_credito_creado" ||
        tipo === "cliente_credito_actualizado" ||
        tipo === "cliente_credito_eliminado"
    ) {
        return aplicarClienteCreditoSync(client, negocio, tipo, payload);
    }

    return {
        accion: "evento_guardado_sin_aplicar"
    };
}

app.get("/", async (req, res) => {
    const host = (req.hostname || "").toLowerCase();

    if (DOMINIOS_LANDING_COMERCIAL.has(host)) {
        res.sendFile(path.join(__dirname, "public", "site", "index.html"));
        return;
    }

    const slugTenant = slugDesdeSubdominio(host);
    if (slugTenant) {
        await servirSitioNegocio(pool, req, res, slugTenant, firmarTokenImagen);
        return;
    }

    res.sendFile(path.join(__dirname, "public", "index.html"));
});

app.get("/catalogo", async (req, res) => {
    const slugTenant = slugDesdeSubdominio((req.hostname || "").toLowerCase());
    if (!slugTenant) { res.status(404).send("No encontrado"); return; }
    await servirCatalogoNegocio(pool, req, res, slugTenant, firmarTokenImagen);
});

// Debe registrarse ANTES de "/catalogo/:codigo" -- Express matchea
// rutas en orden de registro, y ":codigo" capturaria literalmente
// "favoritos-json" si esta ruta fija se registrara despues.
app.get("/catalogo/favoritos-json", async (req, res) => {
    const slugTenant = slugDesdeSubdominio((req.hostname || "").toLowerCase());
    if (!slugTenant) { res.status(404).json({ ok: false, error: "No encontrado" }); return; }
    await favoritosJson(pool, req, res, slugTenant, firmarTokenImagen);
});

// Debe registrarse ANTES de "/catalogo/:codigo", mismo motivo que
// favoritos-json (Express matchea en orden de registro).
app.get("/catalogo/comparador-json", async (req, res) => {
    const slugTenant = slugDesdeSubdominio((req.hostname || "").toLowerCase());
    if (!slugTenant) { res.status(404).json({ ok: false, error: "No encontrado" }); return; }
    await comparadorJson(pool, req, res, slugTenant, firmarTokenImagen);
});

app.get("/catalogo/:codigo", async (req, res) => {
    const slugTenant = slugDesdeSubdominio((req.hostname || "").toLowerCase());
    if (!slugTenant) { res.status(404).send("No encontrado"); return; }
    await servirProductoNegocio(pool, req, res, slugTenant, req.params.codigo, firmarTokenImagen);
});

app.post("/catalogo/:codigo/pedido", async (req, res) => {
    const slugTenant = slugDesdeSubdominio((req.hostname || "").toLowerCase());
    if (!slugTenant) { res.status(404).send("No encontrado"); return; }
    await recibirPedidoPublico(pool, req, res, slugTenant, req.params.codigo);
});

app.post("/catalogo/pedido-carrito", async (req, res) => {
    const slugTenant = slugDesdeSubdominio((req.hostname || "").toLowerCase());
    if (!slugTenant) { res.status(404).json({ ok: false, error: "No encontrado" }); return; }
    await recibirPedidoCarritoPublico(pool, req, res, slugTenant);
});

app.get("/favoritos", async (req, res) => {
    const slugTenant = slugDesdeSubdominio((req.hostname || "").toLowerCase());
    if (!slugTenant) { res.status(404).send("No encontrado"); return; }
    await servirFavoritosNegocio(pool, req, res, slugTenant);
});

app.get("/comparar", async (req, res) => {
    const slugTenant = slugDesdeSubdominio((req.hostname || "").toLowerCase());
    if (!slugTenant) { res.status(404).send("No encontrado"); return; }
    await servirComparadorNegocio(pool, req, res, slugTenant);
});

app.get("/solicitud-credito", async (req, res) => {
    const slugTenant = slugDesdeSubdominio((req.hostname || "").toLowerCase());
    if (!slugTenant) { res.status(404).send("No encontrado"); return; }
    await servirSolicitudCreditoNegocio(pool, req, res, slugTenant);
});

// El formulario publico "Solicitar credito" sube 1-2 fotos de
// identificacion via multipart/form-data (input type="file" nativo,
// sin JS) -- multer las guarda en memoria (nunca disco) para que
// public-site-server.js las comprima con sharp antes de persistirlas.
const uploadSolicitudCredito = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 8 * 1024 * 1024, files: 2 }
});

app.post("/solicitud-credito", (req, res) => {
    uploadSolicitudCredito.fields([{ name: "ineFrente", maxCount: 1 }, { name: "ineReverso", maxCount: 1 }])(req, res, async (error) => {
        const slugTenant = slugDesdeSubdominio((req.hostname || "").toLowerCase());
        if (!slugTenant) { res.status(404).send("No encontrado"); return; }

        // Un error de multer (ej. archivo demasiado grande) no debe
        // mostrar la pagina de error HTML generica de Express -- se
        // trata igual que cualquier otra validacion fallida del
        // formulario publico, con el mismo redirect.
        if (error) {
            res.redirect(303, "/solicitud-credito?estado=error");
            return;
        }

        await recibirSolicitudCreditoPublica(pool, req, res, slugTenant);
    });
});

app.get("/portal-cliente", async (req, res) => {
    const slugTenant = slugDesdeSubdominio((req.hostname || "").toLowerCase());
    if (!slugTenant) { res.status(404).send("No encontrado"); return; }
    await servirPortalClienteNegocio(pool, req, res, slugTenant, firmarTokenImagen);
});

app.post("/portal-cliente/login", async (req, res) => {
    const slugTenant = slugDesdeSubdominio((req.hostname || "").toLowerCase());
    if (!slugTenant) { res.status(404).send("No encontrado"); return; }
    await iniciarSesionClientePublico(pool, req, res, slugTenant);
});

app.get(["/site", "/site/"], (req, res) => {
    res.sendFile(path.join(__dirname, "public", "site", "index.html"));
});

// Nexo Market -- buscador cruzado, vive en el dominio corporativo (no
// en un subdominio de negocio). Se guarda explicitamente que NO sea un
// subdominio de tenant para no interferir con las rutas propias de
// cada negocio si alguien llegara a visitar {slug}.nexoposoficial.com/market.
app.get("/market", (req, res) => {
    if (slugDesdeSubdominio((req.hostname || "").toLowerCase())) { res.status(404).send("No encontrado"); return; }
    servirMarketPagina(req, res);
});

// Alias de "/market" con su propia URL -- misma pagina (paginaMarketHtml
// ya lee ?buscar=/?categoria=/?vista=favoritos del lado cliente sin
// importar el pathname), asi el buscador y "Favoritos" navegan a un
// link real en vez de solo cambiar el query string de /market.
app.get("/market/buscar", (req, res) => {
    if (slugDesdeSubdominio((req.hostname || "").toLowerCase())) { res.status(404).send("No encontrado"); return; }
    servirMarketPagina(req, res);
});

app.get("/market/buscar-json", async (req, res) => {
    if (slugDesdeSubdominio((req.hostname || "").toLowerCase())) { res.status(404).json({ ok: false }); return; }
    await buscarMarketJson(pool, req, res, firmarTokenImagen);
});

app.get("/market/sugerencias-json", async (req, res) => {
    if (slugDesdeSubdominio((req.hostname || "").toLowerCase())) { res.status(404).json({ ok: false }); return; }
    await sugerenciasMarketJson(pool, req, res, firmarTokenImagen);
});

app.get("/market/inicio-json", async (req, res) => {
    if (slugDesdeSubdominio((req.hostname || "").toLowerCase())) { res.status(404).json({ ok: false }); return; }
    await inicioMarketJson(pool, req, res, firmarTokenImagen);
});

app.post("/market/favoritos-json", async (req, res) => {
    if (slugDesdeSubdominio((req.hostname || "").toLowerCase())) { res.status(404).json({ ok: false }); return; }
    await favoritosMarketJson(pool, req, res, firmarTokenImagen);
});

app.post("/market/carrito-productos-json", async (req, res) => {
    if (slugDesdeSubdominio((req.hostname || "").toLowerCase())) { res.status(404).json({ ok: false }); return; }
    await carritoProductosMarketJson(pool, req, res, firmarTokenImagen);
});

app.get("/market/carrito", (req, res) => {
    if (slugDesdeSubdominio((req.hostname || "").toLowerCase())) { res.status(404).send("No encontrado"); return; }
    servirCarritoMarket(req, res);
});

app.get("/market/checkout", (req, res) => {
    if (slugDesdeSubdominio((req.hostname || "").toLowerCase())) { res.status(404).send("No encontrado"); return; }
    servirCheckoutMarket(req, res, pool);
});

// Seguimiento de pedidos de Market (rediseno de pedidos, ver plan) --
// acceso por codigo, sin sesion. Rutas fijas de 2+ segmentos ("pedido"
// como primer segmento) -- no chocan con "GET /market/:slug" (1 solo
// segmento, mas abajo) pero se registran aqui junto al resto de rutas
// fijas de Market por orden de lectura.
app.get("/market/pedido/:codigo", async (req, res) => {
    if (slugDesdeSubdominio((req.hostname || "").toLowerCase())) { res.status(404).send("No encontrado"); return; }
    await servirSeguimientoPedidoMarket(pool, req, res, firmarTokenImagen);
});

app.get("/market/pedido/:codigo/estado", async (req, res) => {
    if (slugDesdeSubdominio((req.hostname || "").toLowerCase())) { res.status(404).json({ ok: false }); return; }
    await estadoPedidoMarketJson(pool, req, res);
});

app.post("/market/pedido/:codigo/cancelar", async (req, res) => {
    if (slugDesdeSubdominio((req.hostname || "").toLowerCase())) { res.status(404).json({ ok: false }); return; }
    await cancelarPedidoMarketPorCliente(pool, req, res, firmarTokenImagen);
});

app.post("/market/pedido/:codigo/reportar", async (req, res) => {
    if (slugDesdeSubdominio((req.hostname || "").toLowerCase())) { res.status(404).json({ ok: false }); return; }
    await reportarPedidoMarket(pool, req, res);
});

app.get("/market/pedido/:codigo/qr.png", async (req, res) => {
    if (slugDesdeSubdominio((req.hostname || "").toLowerCase())) { res.status(404).send("No encontrado"); return; }
    await servirQrPedidoMarket(pool, req, res);
});

app.get("/market/pedido/:codigo/barcode.png", async (req, res) => {
    if (slugDesdeSubdominio((req.hostname || "").toLowerCase())) { res.status(404).send("No encontrado"); return; }
    await servirBarcodePedidoMarket(pool, req, res);
});

// Ticket digital (ver plan stateless-doodling-tarjan.md): recibo
// publico de solo lectura por venta, sin sesion, para "a todos" los
// compradores -- mismo patron de acceso por codigo, sin autenticacion,
// que las rutas de seguimiento de pedido de arriba.
app.get("/c/:token", async (req, res) => {
    if (slugDesdeSubdominio((req.hostname || "").toLowerCase())) { res.status(404).send("No encontrado"); return; }
    try {
        await require("./cotizaciones-pos-server").servirCotizacionPublica(pool, req, res);
    } catch (error) {
        responderError(res, error);
    }
});

app.get("/ticket/:codigo", async (req, res) => {
    if (slugDesdeSubdominio((req.hostname || "").toLowerCase())) { res.status(404).send("No encontrado"); return; }
    await asegurarColumnasHistorialVentas(pool);
    await servirTicketPublico(pool, req, res);
});

app.get("/ticket/:codigo/qr.png", async (req, res) => {
    if (slugDesdeSubdominio((req.hostname || "").toLowerCase())) { res.status(404).send("No encontrado"); return; }
    await servirQrTicketPublico(pool, req, res);
});

// Identidad del comprador dentro de Market (Fase "arquitectura de
// navegacion del comprador", ver plan) -- ruta fija, debe quedar
// registrada ANTES de "GET /market/:slug" (mas abajo) o Express la
// capturaria como si "mi-cuenta" fuera un slug de tienda.
app.get("/market/mi-cuenta", async (req, res) => {
    if (slugDesdeSubdominio((req.hostname || "").toLowerCase())) { res.status(404).send("No encontrado"); return; }
    // Login/onboarding con mascota "Nexo" -- solo movil/PWA (ver plan
    // stateless-doodling-tarjan.md). Escritorio sigue exactamente igual.
    if (esVistaMovilMarket(req)) { await servirCuentaMarketApp(pool, req, res); return; }
    await servirCuentaMarket(pool, req, res);
});

// URL propia y compartible para "Mis pedidos" (rediseno de pedidos, ver
// plan) -- pinta el mismo hub de cuenta que /market/mi-cuenta, en la
// pestana de pedidos, pero SIN pasar por el atajo que salta directo a
// la app del dueno para cuentas puramente administradoras: "Mis
// pedidos" es siempre una intencion de comprador, sin importar que mas
// administre esa persona (bug real reportado: antes redirigia aqui a
// /market/mi-cuenta, que rebotaba a la app del dueno sin mostrar nunca
// los pedidos).
app.get("/market/mis-pedidos", async (req, res) => {
    if (slugDesdeSubdominio((req.hostname || "").toLowerCase())) { res.status(404).send("No encontrado"); return; }
    await servirMisPedidosMarket(pool, req, res);
});

// URL propia y compartible por categoria (antes solo existia como
// filtro por query string sobre /market -- ver plan "routing de
// categorias de Nexo Market"). Ruta fija, debe quedar registrada ANTES
// de "GET /market/:slug" (mas abajo) por el mismo motivo ya documentado
// para "/market/mi-cuenta" y "/market/carrito".
app.get("/market/categorias/:slug", async (req, res) => {
    if (slugDesdeSubdominio((req.hostname || "").toLowerCase())) { res.status(404).send("No encontrado"); return; }
    await servirMarketCategoria(pool, req, res);
});

app.get("/market/ofertas", (req, res) => {
    if (slugDesdeSubdominio((req.hostname || "").toLowerCase())) { res.status(404).send("No encontrado"); return; }
    servirMarketOfertas(req, res);
});

app.get("/market/nuevos", (req, res) => {
    if (slugDesdeSubdominio((req.hostname || "").toLowerCase())) { res.status(404).send("No encontrado"); return; }
    servirMarketNuevos(req, res);
});

app.get("/market/explora", async (req, res) => {
    if (slugDesdeSubdominio((req.hostname || "").toLowerCase())) { res.status(404).send("No encontrado"); return; }
    await servirMarketExplora(pool, req, res, firmarTokenImagen);
});

app.get("/market/tiendas", async (req, res) => {
    if (slugDesdeSubdominio((req.hostname || "").toLowerCase())) { res.status(404).send("No encontrado"); return; }
    await servirMarketFerreterias(pool, req, res);
});

// Compatibilidad con el nombre viejo del directorio (antes de que
// Market dejara de ser solo ferreterias) -- 301 al nombre neutral.
app.get("/market/ferreterias", (req, res) => {
    if (slugDesdeSubdominio((req.hostname || "").toLowerCase())) { res.status(404).send("No encontrado"); return; }
    res.redirect(301, "/market/tiendas");
});

app.get("/market/credito-nexo", async (req, res) => {
    if (slugDesdeSubdominio((req.hostname || "").toLowerCase())) { res.status(404).send("No encontrado"); return; }
    await servirMarketCreditoNexo(pool, req, res);
});

// Ayuda y "Vende en Nexo" -- antes vivian en /site (el sitio comercial)
// y sacaban al usuario de Nexo Market por completo. Ahora son paginas
// reales dentro del mismo shell de Market (ver market-paginas-server.js).
app.get("/market/ayuda", async (req, res) => {
    if (slugDesdeSubdominio((req.hostname || "").toLowerCase())) { res.status(404).send("No encontrado"); return; }
    await servirMarketAyuda(req, res);
});

app.get("/market/vende-en-nexo", async (req, res) => {
    if (slugDesdeSubdominio((req.hostname || "").toLowerCase())) { res.status(404).send("No encontrado"); return; }
    await servirMarketVender(req, res);
});

app.get("/market/terminos", async (req, res) => {
    if (slugDesdeSubdominio((req.hostname || "").toLowerCase())) { res.status(404).send("No encontrado"); return; }
    await servirMarketTerminos(req, res);
});

// Nexo Market -- ver una tienda especifica SIN salir de
// nexoposoficial.com (nunca saltar al subdominio de la tienda como
// flujo principal; el subdominio se queda como acceso directo para
// compartir). Mismo guard invertido que las rutas de arriba -- si
// alguien visitara {slug}.nexoposoficial.com/market/algo, no debe
// interferir con las rutas propias de esa tienda.
//
// Prefijo canonico "/market/tienda/{slug}/..." -- neutral de giro
// (antes "/market/ferreteria/{slug}/...", que asumia que toda tienda
// Nexo Market era una ferreteria; dejo de ser cierto con el Catalogo
// Maestro Nexo multi-giro). "/market/ferreteria/{slug}/..." se
// convierte abajo en capa de compatibilidad (301 en GET, handler
// directo en POST), mismo patron ya usado para el prefijo "/market/
// {slug}/..." aun mas viejo -- ver esa capa mas abajo. Distinto de
// "/market/mi-cuenta" y "/market/carrito", que son fijos y ya
// quedaron registrados arriba. El alias "/producto/{codigo}" (en vez
// de "/catalogo/{codigo}") usa el mismo handler -- no se renombra el
// sufijo interno porque vistaProductoTenantHtml/recibirPedidoPublico/
// etc. son las MISMAS funciones que usa el subdominio propio de cada
// tienda ({slug}.nexoposoficial.com/catalogo/{codigo}), fuera de
// alcance de este cambio.
app.get("/market/tienda/:slug", async (req, res) => {
    if (slugDesdeSubdominio((req.hostname || "").toLowerCase())) { res.status(404).send("No encontrado"); return; }
    await servirInicioTiendaMarket(pool, req, res, req.params.slug, firmarTokenImagen);
});

app.get("/market/tienda/:slug/catalogo", async (req, res) => {
    if (slugDesdeSubdominio((req.hostname || "").toLowerCase())) { res.status(404).send("No encontrado"); return; }
    await servirCatalogoTiendaMarket(pool, req, res, req.params.slug, firmarTokenImagen);
});

app.get("/market/tienda/:slug/catalogo/:codigo", async (req, res) => {
    if (slugDesdeSubdominio((req.hostname || "").toLowerCase())) { res.status(404).send("No encontrado"); return; }
    await servirProductoTiendaMarket(pool, req, res, req.params.slug, req.params.codigo, firmarTokenImagen);
});

app.get("/market/tienda/:slug/producto/:codigo", async (req, res) => {
    if (slugDesdeSubdominio((req.hostname || "").toLowerCase())) { res.status(404).send("No encontrado"); return; }
    await servirProductoTiendaMarket(pool, req, res, req.params.slug, req.params.codigo, firmarTokenImagen);
});

app.post("/market/tienda/:slug/catalogo/pedido-carrito", async (req, res) => {
    if (slugDesdeSubdominio((req.hostname || "").toLowerCase())) { res.status(404).json({ ok: false, error: "No encontrado" }); return; }
    await recibirPedidoCarritoPublico(pool, req, res, req.params.slug);
});

app.post("/market/tienda/:slug/catalogo/:codigo/pedido", async (req, res) => {
    if (slugDesdeSubdominio((req.hostname || "").toLowerCase())) { res.status(404).send("No encontrado"); return; }
    await recibirPedidoPublico(pool, req, res, req.params.slug, req.params.codigo, `/market/tienda/${encodeURIComponent(req.params.slug)}`);
});

function redirigirMarketTiendaLegacy(sufijo) {
    return (req, res) => {
        if (slugDesdeSubdominio((req.hostname || "").toLowerCase())) { res.status(404).send("No encontrado"); return; }
        const indiceQuery = req.originalUrl.indexOf("?");
        const queryString = indiceQuery >= 0 ? req.originalUrl.slice(indiceQuery) : "";
        res.redirect(301, `/market/tienda/${encodeURIComponent(req.params.slug)}${sufijo(req.params)}${queryString}`);
    };
}

// Compatibilidad con el prefijo "/market/ferreteria/{slug}/..." (antes
// canonico, ver arriba). Los GET redirigen 301 a "/market/tienda/...";
// los POST NO se redirigen (cambiaria metodo/body en clientes viejos)
// -- se registran aparte, apuntando al mismo handler, durante una
// ventana de gracia. Retirar en una limpieza posterior una vez
// confirmado por logs que ya no reciben trafico (incluye QR/links ya
// impresos o compartidos con este prefijo).
app.get("/market/ferreteria/:slug", redirigirMarketTiendaLegacy(() => ""));
app.get("/market/ferreteria/:slug/catalogo", redirigirMarketTiendaLegacy(() => "/catalogo"));
app.get("/market/ferreteria/:slug/catalogo/:codigo", redirigirMarketTiendaLegacy(p => `/catalogo/${encodeURIComponent(p.codigo)}`));
app.get("/market/ferreteria/:slug/producto/:codigo", redirigirMarketTiendaLegacy(p => `/producto/${encodeURIComponent(p.codigo)}`));

app.post("/market/ferreteria/:slug/catalogo/pedido-carrito", async (req, res) => {
    if (slugDesdeSubdominio((req.hostname || "").toLowerCase())) { res.status(404).json({ ok: false, error: "No encontrado" }); return; }
    await recibirPedidoCarritoPublico(pool, req, res, req.params.slug);
});

app.post("/market/ferreteria/:slug/catalogo/:codigo/pedido", async (req, res) => {
    if (slugDesdeSubdominio((req.hostname || "").toLowerCase())) { res.status(404).send("No encontrado"); return; }
    await recibirPedidoPublico(pool, req, res, req.params.slug, req.params.codigo, `/market/tienda/${encodeURIComponent(req.params.slug)}`);
});

// Compatibilidad con el prefijo aun mas viejo "/market/{slug}/..."
// (antes de mover a "/market/ferreteria/{slug}/...", y ahora a
// "/market/tienda/{slug}/..."). Los GET redirigen 301 directo al
// prefijo canonico actual (sin pasar por "/market/ferreteria/..." de
// intermedio). Los POST NO se redirigen -- se registran aparte,
// apuntando al mismo handler, durante una ventana de gracia.
//
// CRITICO: deben quedar DESPUES de "/market/ferreteria/..." y
// "/market/tienda/..." (arriba) y de las rutas fijas "/market/*-json"/
// "/market/mi-cuenta"/"/market/carrito"/"/market/checkout" (mas
// arriba) -- si "/market/:slug" se registrara antes, ":slug"
// capturaria literalmente "ferreteria", "tienda", "buscar-json",
// "mi-cuenta", etc. (Express matchea en orden de registro).
app.post("/market/:slug/catalogo/pedido-carrito", async (req, res) => {
    if (slugDesdeSubdominio((req.hostname || "").toLowerCase())) { res.status(404).json({ ok: false, error: "No encontrado" }); return; }
    await recibirPedidoCarritoPublico(pool, req, res, req.params.slug);
});

app.post("/market/:slug/catalogo/:codigo/pedido", async (req, res) => {
    if (slugDesdeSubdominio((req.hostname || "").toLowerCase())) { res.status(404).send("No encontrado"); return; }
    await recibirPedidoPublico(pool, req, res, req.params.slug, req.params.codigo, `/market/tienda/${encodeURIComponent(req.params.slug)}`);
});

// Banners de Nexo Market (Fase "Ofertas destacadas", ver plan) --
// registrado aqui (no en cargarModulosPOS, que corre hasta el final
// del archivo) porque "/market/banners-json" es una ruta fija que debe
// quedar ANTES de "GET /market/:slug" (justo abajo) o Express la
// capturaria como si "banners-json" fuera un slug de tienda -- mismo
// motivo ya documentado para "/market/mi-cuenta" y "/market/carrito".
// Las rutas de /admin/api/banners-market y /banners-market/:id/imagen
// que registra este mismo modulo no tienen ese conflicto (prefijos
// distintos), se quedan aqui tambien para no partir el modulo en dos.
require("./banners-market-server")(app, pool);
require("./cotizaciones-pos-server").registrarRutas(app, pool, { requerirAccesoNegocio, requerirPermiso, permisoVender: PERMISOS.HACER_VENTAS, negocioActual });
require("./listas-proveedor-server").registrarRutasListasProveedor(app, pool, { requerirAccesoNegocio, requerirPermiso, permisoInventario: PERMISOS.MODIFICAR_INVENTARIO, negocioActual });

app.get("/market/:slug", redirigirMarketTiendaLegacy(() => ""));
app.get("/market/:slug/catalogo", redirigirMarketTiendaLegacy(() => "/catalogo"));
app.get("/market/:slug/catalogo/:codigo", redirigirMarketTiendaLegacy(p => `/catalogo/${encodeURIComponent(p.codigo)}`));

// Alias amigables en el dominio corporativo -- honran el mental model
// de rutas del usuario ("nexoposoficial.com/login", "/app") sin
// reescribir nada: ambos destinos ya existen y funcionan
// (/market/mi-cuenta y app.nexoposoficial.com).
app.get("/login", (req, res) => {
    if (!DOMINIOS_LANDING_COMERCIAL.has((req.hostname || "").toLowerCase())) { res.status(404).send("No encontrado"); return; }
    res.redirect(302, "/market/mi-cuenta");
});

app.get("/app", (req, res) => {
    if (!DOMINIOS_LANDING_COMERCIAL.has((req.hostname || "").toLowerCase())) { res.status(404).send("No encontrado"); return; }
    res.redirect(302, "https://app.nexoposoficial.com");
});

// Lo que leen los buscadores (solo en el dominio comercial): una pagina por tipo de negocio, el mapa del sitio y robots.txt.
const PAGINAS_POR_GIRO = ["punto-de-venta-para-ferreterias","punto-de-venta-para-abarrotes","punto-de-venta-para-papelerias"];
const PAGINAS_DEL_SITIO = ["", ...PAGINAS_POR_GIRO, "nexo-ia", "site/equipamiento.html", "site/plan-mensual.html", "site/plan-una-computadora.html", "site/plan-varias-computadoras.html", "terminos", "privacidad", "reembolsos"];

PAGINAS_POR_GIRO.forEach(pagina => app.get(`/${pagina}`, (req, res) => {
    res.sendFile(path.join(__dirname, "public", "site", `${pagina}.html`));
}));

// Centro de ayuda (paginas estaticas que genera scripts/ayuda-generar.js): /ayuda, /ayuda/<modulo>, /ayuda/<modulo>/<guia>.
app.use("/ayuda", express.static(path.join(__dirname, "public", "site", "ayuda"), { extensions: ["html"], index: "index.html" }));

app.get("/robots.txt", (req, res, next) => {
    if (!DOMINIOS_LANDING_COMERCIAL.has((req.hostname || "").toLowerCase())) return next();
    res.type("text/plain").send("User-agent: *\nAllow: /\n\nSitemap: https://nexoposoficial.com/sitemap.xml\n");
});

app.get("/sitemap.xml", (req, res, next) => {
    if (!DOMINIOS_LANDING_COMERCIAL.has((req.hostname || "").toLowerCase())) return next();
    let paginasAyuda = [];
    try { paginasAyuda = JSON.parse(require("fs").readFileSync(path.join(__dirname, "public", "site", "ayuda", "mapa.json"), "utf8")); } catch (error) { /* sin ayuda generada */ }
    const direcciones = PAGINAS_DEL_SITIO.map(p => `  <url><loc>https://nexoposoficial.com/${p}</loc></url>`).concat(paginasAyuda.map(p => `  <url><loc>https://nexoposoficial.com${p}</loc></url>`)).join("\n");
    res.type("application/xml").send(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${direcciones}\n</urlset>\n`);
});

app.get("/nexo-ia", (req, res) => {
    res.sendFile(path.join(__dirname, "public", "site", "nexo-ia.html"));
});

app.get("/terminos", (req, res) => {
    res.sendFile(path.join(__dirname, "public", "site", "terminos.html"));
});

app.get("/privacidad", (req, res) => {
    res.sendFile(path.join(__dirname, "public", "site", "privacidad.html"));
});

app.get("/reembolsos", (req, res) => {
    res.sendFile(path.join(__dirname, "public", "site", "reembolsos.html"));
});

// Pagina de descarga persistente -- antes de esto la unica forma de
// llegar al instalador era registrarse primero (el link vivia solo
// dentro del panel de exito del formulario). Alguien que ya tiene
// cuenta y solo quiere instalar Nexo en un equipo nuevo, o que cerro
// esa pantalla sin descargar, no tenia a donde volver. Reusa el mismo
// panel de exito/aviso de Windows que ya ve quien acaba de registrarse
// (mismas clases CSS en site/styles.css).
app.get("/descargar", async (req, res) => {
    try {
        const version = await pool.query(
            `
            SELECT version, url_descarga, archivo
            FROM public.app_versiones
            WHERE canal = 'stable'
            AND plataforma = 'windows'
            AND publicada = true
            ORDER BY created_at DESC, id DESC
            LIMIT 1
            `
        );

        const latest = version.rows[0] || null;
        const urlInstalador = latest?.url_descarga || "/downloads/NexoPOS_Setup_1.0.0.exe";
        const versionTexto = latest?.version ? `Version ${latest.version}` : "";

        res.set("Content-Type", "text/html; charset=utf-8").send(`<!doctype html>
<html lang="es">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Descargar Nexo para Windows</title>
  <meta name="description" content="Descarga el instalador de Nexo POS para Windows.">
  <link rel="icon" href="/nexo-pos-icon.jpg">
  <link rel="stylesheet" href="/site/styles.css">
  <style>
    .descarga-shell{ max-width:520px; margin:0 auto; padding:64px 20px 60px; }
    .descarga-brand{ display:flex; align-items:center; gap:10px; justify-content:center; margin-bottom:28px; font-weight:900; font-size:15px; color:var(--ink); text-decoration:none; }
    .descarga-brand img{ width:32px; height:32px; border-radius:9px; }
    .descarga-shell &gt; p.descarga-intro{ text-align:center; color:var(--muted); font-weight:700; font-size:13.5px; margin:-18px 0 26px; }
    .descarga-card{ padding:26px; border:1px solid rgba(255,255,255,.72); border-radius:28px; background:var(--glass); box-shadow:var(--shadow); }
    .descarga-giro{ margin:18px 0; padding:14px 16px; border-radius:18px; background:rgba(16,103,232,.07); text-align:left; }
    .descarga-giro h4{ margin:0 0 6px; font-size:15px; }
    .descarga-giro p{ margin:0 0 8px; color:var(--muted); font-weight:700; font-size:13.5px; }
    .descarga-volver{ display:block; text-align:center; margin-top:22px; color:var(--muted); font-size:13px; font-weight:700; }
  </style>
</head>
<body style="background:var(--paper);">
  <div class="descarga-shell">
    <a class="descarga-brand" href="/">
      <img src="/nexo-pos-icon.jpg" alt="">
      <span>Nexo</span>
    </a>
    <p class="descarga-intro">${versionTexto ? escaparHtmlDescarga(versionTexto) + " -- " : ""}Instalador para Windows</p>
    <div class="descarga-card">
      <div class="registro-exito">
        <div class="registro-exito-check" aria-hidden="true">&#8681;</div>
        <h3>Descarga Nexo para Windows</h3>
        <p>Instalalo en la computadora donde vas a cobrar. Si es tu primera vez, primero necesitas una cuenta.</p>

        <ol class="registro-pasos">
          <li>Descarga e instala Nexo en la computadora donde vas a cobrar.</li>
          <li>&Aacute;brelo y entra con el correo y la contrase&ntilde;a de tu cuenta Nexo.</li>
          <li>Si es tu primer equipo, ah&iacute; mismo eliges el nombre y el PIN de tu usuario administrador.</li>
        </ol>

        <div class="descarga-giro" data-solo="ferreteria abarrotes ambos" hidden>
          <h4>Despu&eacute;s de instalar: <span data-giro-campo="nombre"></span></h4>
          <p data-giro-campo="sigue"></p>
          <ol class="registro-pasos" data-giro-pasos></ol>
        </div>

        <a class="btn primary registro-descarga-btn" href="${escaparHtmlDescarga(urlInstalador)}" download>&#11015; Descargar instalador para Windows</a>

        <div class="registro-aviso-windows">
          <strong>&#9888; Windows puede mostrar una advertencia al abrir el instalador</strong>
          <p>Somos una empresa nueva y todav&iacute;a no tenemos el certificado de Microsoft (cuesta miles de pesos al a&ntilde;o) -- tu descarga es segura. Solo haz clic en <b>&quot;M&aacute;s informaci&oacute;n&quot;</b> y despu&eacute;s en <b>&quot;Ejecutar de todas formas&quot;</b>.</p>
        </div>
      </div>
    </div>
    <a class="descarga-volver" href="/#contacto">&iquest;A&uacute;n no tienes cuenta? Cr&eacute;ala gratis</a>
  </div>
  <script src="/site/giro-contenido.js?v=giro-20261030-01"></script>
  <script src="/site/site-giro.js?v=giro-20261030-01"></script>
</body>
</html>`);
    } catch (error) {
        responderError(res, error);
    }
});

function escaparHtmlDescarga(valor) {
    return String(valor ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#039;");
}

// La identidad del comprador ahora vive dentro de Nexo Market (ver
// "GET /market/mi-cuenta" arriba) -- este alias solo existe para no
// romper enlaces viejos (el picker de oficio de Market ya apunta
// directo a /market/mi-cuenta, sin pasar por aqui).
app.get("/mi-cuenta", (req, res) => {
    const indiceQuery = req.originalUrl.indexOf("?");
    const queryString = indiceQuery >= 0 ? req.originalUrl.slice(indiceQuery) : "";
    res.redirect(301, "/market/mi-cuenta" + queryString);
});

app.get("/dueno", (req, res) => {
    res.sendFile(
        path.join(__dirname, "public", "dueno.html")
    );
});

// express.static corre con { index: false } (evita que "/" sirva
// public/index.html automaticamente, ya que "/" tiene resolucion de
// subdominio propia) -- ese mismo ajuste tambien bloqueaba el indice
// automatico de "/admin", dejando la URL real del panel sin ruta.
app.get(["/admin", "/admin/"], (req, res) => {
    res.sendFile(path.join(__dirname, "public", "admin", "index.html"));
});

app.get("/productos", requerirAccesoNegocio, async (req, res) => {
    try {
        const negocio = await negocioActual(req);
        const resultado =
        await pool.query(
            `
            SELECT
                p.*,
                COALESCE(
                    json_agg(
                        json_build_object(
                            'codigo', pc.codigo,
                            'tipo', pc.tipo,
                            'proveedor', pc.proveedor
                        )
                    ) FILTER (WHERE pc.id IS NOT NULL),
                    '[]'::json
                ) AS codigos_relacionados
            FROM public.productos p
            LEFT JOIN public.producto_codigos pc
                ON pc.producto_id = p.id
                AND pc.negocio_id = p.negocio_id
            WHERE p.negocio_id = $1
            GROUP BY p.id
            ORDER BY p.nombre ASC
            `,
            [negocio.id]
        );

        const fotos = await pool.query(
            `SELECT codigo, actualizado_at FROM public.fotos_producto WHERE negocio_id = $1`,
            [negocio.id]
        );

        const mapaFotos = new Map(
            fotos.rows.map(fila => [fila.codigo, fila.actualizado_at])
        );

        const productosConFoto = resultado.rows.map(producto => {
            const candidatos = [
                normalizarCodigoFoto(producto.codigo),
                ...(Array.isArray(producto.codigos_relacionados)
                    ? producto.codigos_relacionados.map(item => normalizarCodigoFoto(item.codigo))
                    : [])
            ];

            const codigoConFoto = candidatos.find(candidato => candidato && mapaFotos.has(candidato));

            if (!codigoConFoto) {
                return { ...producto, imagenUrl: null, fotoCodigo: null };
            }

            const version = new Date(mapaFotos.get(codigoConFoto)).getTime();

            return {
                ...producto,
                imagenUrl: `/fotos-producto/${codigoConFoto}/principal?negocio=${negocio.slug}&v=${version}&token=${firmarTokenImagen(negocio.id, codigoConFoto)}`,
                fotoCodigo: codigoConFoto
            };
        });

        res.json(productosConFoto);

    } catch (error) {
        responderError(res, error);
    }
});

// Existencias de unos pocos productos (los del carrito) -- el cobro del celular antes bajaba TODO el catalogo solo para revisar esto.
app.get("/productos-existencias", requerirAccesoNegocio, async (req, res) => {
    try {
        const negocio = await negocioActual(req);
        const ids = [...new Set(String(req.query.ids || "").split(",").map(Number).filter(n => Number.isInteger(n) && n > 0))].slice(0, 200);
        if (!ids.length) return res.json([]);
        const r = await pool.query(
            `SELECT id, stock FROM public.productos WHERE negocio_id = $1 AND id = ANY($2::int[])`,
            [negocio.id, ids]
        );
        res.json(r.rows);
    } catch (error) {
        console.error("Error en existencias:", error);
        res.status(500).json({ error: "No se pudieron revisar las existencias" });
    }
});

app.get("/productos/:id", requerirAccesoNegocio, async (req, res) => {
    try {
        const negocio = await negocioActual(req);

        const resultado = await pool.query(
            `SELECT * FROM public.productos WHERE id = $1 AND negocio_id = $2`,
            [req.params.id, negocio.id]
        );

        if (resultado.rows.length === 0) {
            res.status(404).json({ ok: false, error: "Producto no encontrado." });
            return;
        }

        const producto = resultado.rows[0];

        const foto = await pool.query(
            `SELECT actualizado_at FROM public.fotos_producto WHERE negocio_id = $1 AND codigo = $2`,
            [negocio.id, normalizarCodigoFoto(producto.codigo)]
        );

        const imagenUrl = foto.rows.length
            ? `/fotos-producto/${normalizarCodigoFoto(producto.codigo)}/principal?negocio=${negocio.slug}&v=${new Date(foto.rows[0].actualizado_at).getTime()}&token=${firmarTokenImagen(negocio.id, normalizarCodigoFoto(producto.codigo))}`
            : null;

        res.json({ ok: true, producto: { ...producto, imagenUrl } });
    } catch (error) {
        responderError(res, error);
    }
});

app.get("/fotos-producto-existe/:codigo", requerirAccesoNegocio, async (req, res) => {
    try {
        const negocio = await negocioActual(req);
        const codigo = normalizarCodigoFoto(req.params.codigo);

        const resultado = await pool.query(
            `SELECT actualizado_at FROM public.fotos_producto WHERE negocio_id = $1 AND codigo = $2 LIMIT 1`,
            [negocio.id, codigo]
        );

        const fila = resultado.rows[0];
        if (!fila) {
            res.json({ ok: true, existe: false });
            return;
        }

        const version = new Date(fila.actualizado_at).getTime();
        res.json({
            ok: true,
            existe: true,
            imagenUrl: `/fotos-producto/${codigo}/principal?negocio=${negocio.slug}&v=${version}&token=${firmarTokenImagen(negocio.id, codigo)}`
        });
    } catch (error) {
        responderError(res, error);
    }
});

app.get("/fotos-producto-resumen", requerirAccesoNegocio, async (req, res) => {
    try {
        const negocio = await negocioActual(req);

        const resultado = await pool.query(
            `SELECT COUNT(*)::int AS total, MAX(actualizado_at) AS ultima_actualizacion
             FROM public.fotos_producto WHERE negocio_id = $1`,
            [negocio.id]
        );

        const fila = resultado.rows[0] || { total: 0, ultima_actualizacion: null };

        res.json({
            ok: true,
            total: fila.total || 0,
            ultimaActualizacion: fila.ultima_actualizacion
        });
    } catch (error) {
        responderError(res, error);
    }
});

app.get("/fotos-producto-lista", requerirAccesoNegocio, async (req, res) => {
    try {
        const negocio = await negocioActual(req);

        const fotos = await pool.query(
            `SELECT codigo, actualizado_at FROM public.fotos_producto
             WHERE negocio_id = $1 ORDER BY actualizado_at DESC`,
            [negocio.id]
        );

        const productos = await pool.query(
            `
            SELECT p.nombre, p.codigo,
                COALESCE(
                    json_agg(pc.codigo) FILTER (WHERE pc.id IS NOT NULL),
                    '[]'::json
                ) AS codigos_relacionados
            FROM public.productos p
            LEFT JOIN public.producto_codigos pc
                ON pc.producto_id = p.id AND pc.negocio_id = p.negocio_id
            WHERE p.negocio_id = $1
            GROUP BY p.id
            `,
            [negocio.id]
        );

        const nombrePorCodigo = new Map();

        productos.rows.forEach(producto => {
            const candidatos = [
                normalizarCodigoFoto(producto.codigo),
                ...(Array.isArray(producto.codigos_relacionados)
                    ? producto.codigos_relacionados.map(normalizarCodigoFoto)
                    : [])
            ];

            candidatos.forEach(candidato => {
                if (candidato) nombrePorCodigo.set(candidato, producto.nombre);
            });
        });

        const lista = fotos.rows.map(fila => ({
            codigo: fila.codigo,
            actualizadoAt: fila.actualizado_at,
            imagenUrl: `/fotos-producto/${fila.codigo}/principal?negocio=${negocio.slug}&v=${new Date(fila.actualizado_at).getTime()}&token=${firmarTokenImagen(negocio.id, fila.codigo)}`,
            producto: nombrePorCodigo.get(fila.codigo) || null
        }));

        res.json({ ok: true, fotos: lista });
    } catch (error) {
        responderError(res, error);
    }
});

app.post("/fotos-producto/importar-lote", requerirAccesoNegocio, requerirFuncionPlan("catalogo.fotos_lote", "Importar fotos por lote esta disponible desde el plan Plus."), manejarSubidaFotosProducto, async (req, res) => {
    const archivos = req.files || [];

    try {
        const negocio = await negocioActual(req);

        if (archivos.length === 0) {
            res.status(400).json({ ok: false, error: "No se recibio ningun archivo .zip" });
            return;
        }

        const resumen = { zipsProcesados: 0, fotosGuardadas: 0, errores: [] };

        for (const archivo of archivos) {
            const resultadoZip = await procesarZipFotosProducto(archivo.path, negocio.id);
            resumen.zipsProcesados += 1;
            resumen.fotosGuardadas += resultadoZip.fotosGuardadas;
            if (resultadoZip.errores.length) {
                resumen.errores.push(`${archivo.originalname}: ${resultadoZip.errores.join("; ")}`);
            }
        }

        res.json({ ok: true, ...resumen });
    } catch (error) {
        responderError(res, error);
    } finally {
        for (const archivo of archivos) {
            fs.unlink(archivo.path, () => {});
        }
    }
});

app.post("/fotos-producto/:codigo/principal", requerirAccesoNegocio, async (req, res) => {
    try {
        const negocio = await negocioActual(req);
        const codigo = normalizarCodigoFoto(req.params.codigo);
        const imagenBase64 = String(req.body?.imagenBase64 || "");

        if (!codigo || !imagenBase64) {
            res.status(400).json({ ok: false, error: "Falta codigo o imagen" });
            return;
        }

        const base64Limpio = imagenBase64.replace(/^data:image\/\w+;base64,/, "");
        const bufferOriginal = Buffer.from(base64Limpio, "base64");
        const bufferComprimido = await comprimirImagen(bufferOriginal, 320);

        await pool.query(
            `
            INSERT INTO public.fotos_producto (negocio_id, codigo, imagen_principal, imagen_principal_tipo, actualizado_at)
            VALUES ($1, $2, $3, 'image/jpeg', NOW())
            ON CONFLICT (negocio_id, codigo)
            DO UPDATE SET imagen_principal = $3, imagen_principal_tipo = 'image/jpeg', actualizado_at = NOW()
            `,
            [negocio.id, codigo, bufferComprimido]
        );

        res.json({ ok: true, codigo });
    } catch (error) {
        responderError(res, error);
    }
});

// Miniaturas (?w=160) de la foto principal: las listas del celular no necesitan la imagen completa. Se guardan en memoria para no repetir el trabajo.
const miniaturasFoto = new Map();
const MINIATURAS_FOTO_MAX = 800;

app.get("/fotos-producto/:codigo/principal", requerirAccesoNegocioImagen, async (req, res) => {
    try {
        const negocio = await negocioActual(req);
        const codigo = normalizarCodigoFoto(req.params.codigo);

        const resultado = await pool.query(
            `SELECT imagen_principal, imagen_principal_tipo FROM public.fotos_producto WHERE negocio_id = $1 AND codigo = $2`,
            [negocio.id, codigo]
        );

        const fila = resultado.rows[0];

        if (!fila) {
            res.status(404).end();
            return;
        }

        const cacheFoto = req.query.v ? "public, max-age=2592000, immutable" : "public, max-age=600";
        const ancho = Math.round(Number(req.query.w));

        if (Number.isFinite(ancho) && ancho >= 48 && ancho <= 640) {
            const clave = `${negocio.id}:${codigo}:${ancho}:${req.query.v || ""}`;
            let mini = miniaturasFoto.get(clave);

            if (!mini) {
                try {
                    mini = await sharp(fila.imagen_principal).rotate().resize({ width: ancho, withoutEnlargement: true }).jpeg({ quality: 70 }).toBuffer();
                } catch (errorMiniatura) {
                    mini = null; // si no se puede reducir, se manda la original
                }

                if (mini) {
                    if (miniaturasFoto.size >= MINIATURAS_FOTO_MAX) miniaturasFoto.delete(miniaturasFoto.keys().next().value);
                    miniaturasFoto.set(clave, mini);
                }
            }

            if (mini) {
                res.set("Content-Type", "image/jpeg");
                res.set("Cache-Control", cacheFoto);
                res.send(mini);
                return;
            }
        }

        res.set("Content-Type", fila.imagen_principal_tipo || "image/jpeg");
        res.set("Cache-Control", cacheFoto);
        res.send(fila.imagen_principal);
    } catch (error) {
        responderError(res, error);
    }
});

app.get("/fotos-producto/:codigo/galeria", requerirAccesoNegocioImagen, async (req, res) => {
    try {
        const negocio = await negocioActual(req);
        const codigo = normalizarCodigoFoto(req.params.codigo);

        const resultado = await pool.query(
            `
            SELECT fg.id, fg.orden
            FROM public.fotos_producto_galeria fg
            JOIN public.fotos_producto fp ON fp.id = fg.foto_producto_id
            WHERE fp.negocio_id = $1 AND fp.codigo = $2
            ORDER BY fg.orden ASC
            `,
            [negocio.id, codigo]
        );

        res.json({
            ok: true,
            imagenes: resultado.rows.map(fila => ({
                id: fila.id,
                url: `/fotos-producto-galeria/${fila.id}?negocio=${negocio.slug}&token=${firmarTokenImagen(negocio.id, String(fila.id))}`
            }))
        });
    } catch (error) {
        responderError(res, error);
    }
});

app.get("/fotos-producto-galeria/:id", requerirAccesoNegocioImagen, async (req, res) => {
    try {
        const negocio = await negocioActual(req);
        const id = Number(req.params.id);

        const resultado = await pool.query(
            `
            SELECT fg.imagen, fg.tipo
            FROM public.fotos_producto_galeria fg
            JOIN public.fotos_producto fp ON fp.id = fg.foto_producto_id
            WHERE fg.id = $1 AND fp.negocio_id = $2
            `,
            [id, negocio.id]
        );

        const fila = resultado.rows[0];

        if (!fila) {
            res.status(404).end();
            return;
        }

        res.set("Content-Type", fila.tipo || "image/jpeg");
        res.set("Cache-Control", "public, max-age=2592000, immutable");
        res.send(fila.imagen);
    } catch (error) {
        responderError(res, error);
    }
});

app.get("/producto-codigo/:codigo", requerirAccesoNegocio, async (req, res) => {

    const codigo = normalizarCodigo(req.params.codigo);

    try {
        const negocio = await negocioActual(req);

        const resultado =
        await pool.query(
            `
            SELECT DISTINCT ON (p.id)
                p.*
            FROM public.productos p
            LEFT JOIN public.producto_codigos pc
                ON pc.producto_id = p.id
                AND pc.negocio_id = p.negocio_id
            WHERE
                p.negocio_id = $2
                AND (
                    ${sqlCodigoComparable("p.codigo", codigo)} = LOWER($1)
                    OR ${sqlCodigoComparable("pc.codigo", codigo)} = LOWER($1)
                )
            ORDER BY p.id
            LIMIT 1
            `,
            [codigo, negocio.id]
        );

        res.json(
            resultado.rows[0] || null
        );

    } catch (error) {

        console.log(error);

        res.status(500).json({
            error: "Error código"
        });
    }
});

// Catalogo canonico de categorias de Nexo (ver categorias-nexo.js). Si
// el body trae categoriaNexoId, se resuelve contra la tabla real (nunca
// se confia en un id que venga del cliente) y su "departamento" pasa a
// ser el texto de categoria -- asi el texto que se guarda ya sale
// limpio y consistente, sin tocar el resto del pipeline que sigue
// leyendo esa columna como texto. subcategoria se deja intacta (sigue
// siendo el input de chips existente, el frontend agrega el nombre de
// la subcategoria elegida ahi como un chip mas).
async function resolverCategoriaNexo(categoriaNexoId) {
    const id = Number(categoriaNexoId);
    if (!Number.isInteger(id) || id <= 0) return null;

    const fila = await pool.query(
        `SELECT id, departamento, nombre FROM public.categorias_nexo WHERE id = $1 LIMIT 1`,
        [id]
    );

    return fila.rows[0] || null;
}

// Catalogo completo de categorias de Nexo, agrupado por departamento --
// lo consume el selector de Agregar/Editar producto. Cacheado en
// memoria por combinacion de giros (el catalogo solo cambia por
// deploy, ver categorias-nexo.js) -- Fase 2 de "Catalogo Maestro
// Nexo": la tabla ahora tiene arboles de mas de un giro, asi que la
// respuesta se filtra a los giros activos del negocio. Sin esto, en
// cuanto existieran filas de abarrotes/papeleria, un negocio ferretero
// las veria mezcladas en su selector.
app.get("/categorias-nexo", requerirAccesoNegocio, async (req, res) => {
    try {
        const negocio = await negocioActual(req);
        const filasGiro = await pool.query(
            `SELECT giro FROM public.negocio_giros WHERE negocio_id = $1 AND activo = true ORDER BY giro`,
            [negocio.id]
        );
        const girosActivos = filasGiro.rows.length ? filasGiro.rows.map(fila => fila.giro) : ["ferreteria"];

        // Ferreteria usa el arbol de 3 niveles (categoria = nivel de en medio); ver categorias-nexo-db.js.
        const filas = await categoriasNexoDelNegocio(pool, girosActivos, negocio.id);
        const porDepartamento = new Map();
        for (const fila of filas) {
            if (!porDepartamento.has(fila.departamento)) porDepartamento.set(fila.departamento, []);
            porDepartamento.get(fila.departamento).push({ id: fila.id, nombre: fila.nombre, categoria: fila.categoria || "" });
        }

        res.json({
            ok: true,
            departamentos: Array.from(porDepartamento.entries()).map(([departamento, subcategorias]) => ({ departamento, subcategorias })),
            girosActivos
        });
    } catch (error) {
        responderError(res, error);
    }
});

app.post("/agregar-producto", requerirAccesoNegocio, requerirPermiso(PERMISOS.MODIFICAR_INVENTARIO), async (req, res) => {

   const {
    nombre,
    precio,
    stock,
    codigo,
    proveedor,
    proveedorId,
    ubicacion,
    categoria,
    subcategoria,
    categoriaNexoId,
    marca,
    descripcion,
    unidadVenta,
    precioDistribuidor,
    precioMayoreo,
    precioPublico,
    stockMinimo,
    altaRotacion,
    tipoProducto,
    presentacionCompra,
    factorConversion,
    basculaDigital,
    codigosRelacionados,
    permiteVentaPieza,
    piezasPorBolsa,
    precioPieza,
    precioPiezaPublico,
    precioPiezaMayoreo,
    precioPiezaDistribuidor,
    catalogoMaestroId,
    piezasSueltasIniciales,
    tieneGarantia,
    garantiaDetalle,
    stockMaximo,
    peso,
    largoCm,
    anchoCm,
    altoCm,
    notasInternas,
    admiteCambios,
    destacado,
    precioOferta,
    unidadSuelta,
    visiblePos,
    visibleMarket,
    disponiblePedidos,
    fechaCaducidad,
    vidaUtilDias
} = req.body;
    try {
        const negocio = await negocioActual(req);

        if (!(await exigirLicenciaActiva(res, negocio, "agregar un producto"))) return;

        // Abarrotes: si no mandaron categoria, se asigna por reglas de nombre para que nunca quede un producto sin categoria Nexo.
        let categoriaNexo = await resolverCategoriaNexo(categoriaNexoId);
        let categoriaAsignada = false;
        if (!categoriaNexo) {
            try { categoriaNexo = await require("./clasificar-abarrotes").categoriaAbarrotesParaNegocio(pool, negocio.id, nombre); categoriaAsignada = Boolean(categoriaNexo); }
            catch (errorCategoria) { categoriaNexo = null; }
        }
        // Si la categoria la puso el sistema y ya venia un texto de categoria, se respeta el texto.
        const categoriaFinal = categoriaNexo ? (categoriaAsignada && categoria ? categoria : categoriaNexo.departamento) : (categoria || "");
        const subcategoriaFinal = subcategoria || "";

        const resultado = await pool.query(
`
INSERT INTO public.productos
(
  negocio_id,
  nombre,
  precio,
  stock,
  codigo,
  proveedor,
  ubicacion,
  categoria,
  subcategoria,
  marca,
  descripcion,
  unidad_venta,
  precio_distribuidor,
  precio_mayoreo,
  precio_publico,
  stock_minimo,
  alta_rotacion,
  tipo_producto,
  presentacion_compra,
  factor_conversion,
  bascula_digital,
  permite_venta_pieza,
  piezas_por_bolsa,
  precio_pieza,
  piezas_sueltas_stock,
  tiene_garantia,
  garantia_detalle,
  stock_maximo,
  peso,
  largo_cm,
  ancho_cm,
  alto_cm,
  notas_internas,
  admite_cambios,
  destacado,
  precio_oferta,
  unidad_suelta,
  visible_pos,
  visible_market,
  disponible_pedidos,
  fecha_caducidad,
  precio_pieza_publico,
  precio_pieza_mayoreo,
  precio_pieza_distribuidor,
  -- De que producto del Catalogo Maestro salio este. Solo viene con
  -- valor cuando la pantalla se lleno escaneando desde el catalogo;
  -- capturado a mano queda null, que es la verdad.
  --
  -- Es lo que permite que Nexo Market encuentre las fotos del
  -- fabricante: el banco se indexa por el codigo de CATALOGO (46813) y
  -- la tienda da de alta con el de BARRAS (7506240634553).
  --
  -- Antes no se guardaba, y recuperarlo despues sale caro e incompleto:
  -- en Ferreteria Olimpico hubo que adivinarlo comparando nombres, y 284
  -- productos de 537 se quedaron sin fotos por no poder confirmarlos.
  catalogo_maestro_id
)
VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$31,$32,$33,$34,$35,$36,$37,$38,$39,$40,$41,$42,$43,$44,$45)
RETURNING id
`,
[
  negocio.id,
  nombre,
  precio,
  stock,
  normalizarCodigo(codigo) || codigo || "",
  proveedor || "",
  ubicacion || "",
  categoriaFinal,
  subcategoriaFinal,
  marca || "",
  descripcion || "",
  unidadVenta || "pieza",
  precioDistribuidor || null,
  precioMayoreo || null,
  precioPublico || precio || null,
  stockMinimo || 3,
  altaRotacion || "",
  tipoProducto || "catalogo",
  presentacionCompra || "",
  factorConversion || null,
  basculaDigital || "no",
  permiteVentaPieza === true || permiteVentaPieza === "true",
  piezasPorBolsa || null,
  precioPieza || null,
  piezasSueltasIniciales || 0,
  tieneGarantia === true || tieneGarantia === "true",
  garantiaDetalle || "",
  stockMaximo || null,
  peso || null,
  largoCm || null,
  anchoCm || null,
  altoCm || null,
  notasInternas || "",
  admiteCambios !== false && admiteCambios !== "false",
  destacado === true || destacado === "true",
  precioOferta || null,
  unidadSuelta || "pieza",
  visiblePos !== false && visiblePos !== "false",
  visibleMarket !== false && visibleMarket !== "false",
  disponiblePedidos !== false && disponiblePedidos !== "false",
  fechaCaducidad || null,
  precioPiezaPublico || null,
  precioPiezaMayoreo || null,
  precioPiezaDistribuidor || null,
  // Lo manda el navegador, asi que no se pasa tal cual a una llave
  // foranea: entero positivo o null.
  Number.isInteger(Number(catalogoMaestroId)) && Number(catalogoMaestroId) > 0
    ? Number(catalogoMaestroId)
    : null
]
);

        const productoId = resultado.rows[0].id;
        await guardarCodigosProducto(productoId, {
            codigo,
            proveedor,
            codigosRelacionados
        }, negocio.id);

        if (categoriaNexo) {
            await pool.query(`UPDATE public.productos SET categoria_nexo_id = $1 WHERE id = $2`, [categoriaNexo.id, productoId]);
        }

        // Perecederos: vida util (dias) y el primer lote de lo que ya hay. Nunca bloquea el alta.
        // Precio de mayoreo (aparte del de distribuidor): solo si la pantalla lo manda, los demas clientes no lo tocan.
        if (req.body.precioMayor !== undefined) {
            const mayor = Number(req.body.precioMayor);
            await pool.query("UPDATE public.productos SET precio_mayor = $1 WHERE id = $2 AND negocio_id = $3", [mayor > 0 ? mayor : null, productoId, negocio.id]);
        }

        try {
            await require("./lotes-server").registrarAltaConLote(pool, {
                negocioId: negocio.id,
                productoId,
                stock: Number(stock) || 0,
                vidaUtilDias,
                fechaCaducidad
            });
        } catch (errorLote) {
            console.error("No se pudo registrar el lote inicial", errorLote.message);
        }

        // Fase 6 del plan "Catalogo Maestro Nexo": dual-write -- si la
        // UI ya manda un proveedorId real, se usa directo; si solo
        // manda el texto de siempre, se resuelve/crea el proveedor real
        // a partir de ese texto (mismo criterio que usan los productos
        // creados desde catalogo). Nunca bloquea el alta si algo no
        // resuelve limpio -- el producto ya se creo, proveedor_id
        // simplemente se queda NULL.
        const proveedorIdNumerico = Number(proveedorId);
        const proveedorIdFinal = Number.isInteger(proveedorIdNumerico) && proveedorIdNumerico > 0
            ? proveedorIdNumerico
            : (proveedor ? await resolverOcrearProveedorId(pool, negocio.id, proveedor, { parecido: "typos" }) : null);

        if (proveedorIdFinal) {
            await pool.query(`UPDATE public.productos SET proveedor_id = $1 WHERE id = $2`, [proveedorIdFinal, productoId]);
        }

        // Fase 3 de identidad multi-proveedor: "aprender EAN por
        // escaneo". Si esta alta viene de un producto ya identificado en
        // el Catalogo Maestro (catalogoMaestroId, Fase 1 -- por su
        // codigo GAFI/fabricante) y el codigo que se capturo o escaneo
        // aqui es un EAN real que ese producto todavia no tiene
        // registrado, se confirma de una vez: la proxima vez que
        // cualquier negocio escanee ese mismo codigo de barras, ya
        // encuentra el producto. Nunca bloquea el alta si falla o si el
        // EAN ya pertenece a otro producto -- este producto ya se dio
        // de alta bien de cualquier forma.
        const catalogoMaestroIdNumerico = Number.isInteger(Number(catalogoMaestroId)) && Number(catalogoMaestroId) > 0
            ? Number(catalogoMaestroId)
            : null;
        if (catalogoMaestroIdNumerico) {
            try {
                const { confirmarEanCatalogoMaestro } = require("./catalogo-maestro-resolver");
                await confirmarEanCatalogoMaestro(pool, catalogoMaestroIdNumerico, codigo, `agregar-producto:negocio-${negocio.id}`);
            } catch (errorEan) {
                console.error("No se pudo confirmar EAN al agregar producto", errorEan);
            }
        }

        // Catalogo de marcas (marcas-catalogo.js): en un abarrotes el producto cae solo en el exhibidor de su marca. Es un extra: si falla, el alta ya quedo.
        try {
            const marcasCatalogo = require("./marcas-catalogo");
            if (await marcasCatalogo.esNegocioDeAbarrotes(pool, negocio.id)) {
                await marcasCatalogo.colocarProductoEnMarca(pool, negocio.id, productoId, nombre);
                // Y su proveedor: el de la marca (Doritos -> Sabritas). Nunca pisa uno que el producto ya traiga.
                await require("./proveedores-marca").asignarProveedorAlAlta(pool, negocio.id, productoId, nombre);
            }
        } catch (errorMarca) {
            console.error("No se pudo acomodar el producto por marca", errorMarca.message);
        }

        res.json({
            success: true,
            productoId,
            producto: {
                id: productoId,
                negocio_id: negocio.id,
                nombre,
                precio,
                stock,
                codigo: normalizarCodigo(codigo) || codigo || "",
                proveedor: proveedor || "",
                proveedor_id: proveedorIdFinal,
                ubicacion: ubicacion || "",
                categoria: categoriaFinal,
                subcategoria: subcategoriaFinal,
                categoria_nexo_id: categoriaNexo ? categoriaNexo.id : null,
                visible_pos: visiblePos !== false && visiblePos !== "false",
                visible_market: visibleMarket !== false && visibleMarket !== "false",
                disponible_pedidos: disponiblePedidos !== false && disponiblePedidos !== "false",
                marca: marca || "",
                descripcion: descripcion || "",
                unidad_venta: unidadVenta || "pieza",
                precio_distribuidor: precioDistribuidor || null,
                precio_mayoreo: precioMayoreo || null,
                precio_publico: precioPublico || precio || null,
                stock_minimo: stockMinimo || 3,
                alta_rotacion: altaRotacion || "",
                tipo_producto: tipoProducto || "catalogo",
                presentacion_compra: presentacionCompra || "",
                factor_conversion: factorConversion || null,
                bascula_digital: basculaDigital || "no",
                codigos_relacionados: codigosRelacionados || [],
                permite_venta_pieza: permiteVentaPieza === true || permiteVentaPieza === "true",
                piezas_por_bolsa: piezasPorBolsa || null,
                precio_pieza: precioPieza || null,
                precio_pieza_publico: precioPiezaPublico || null,
                precio_pieza_mayoreo: precioPiezaMayoreo || null,
                precio_pieza_distribuidor: precioPiezaDistribuidor || null,
                tiene_garantia: tieneGarantia === true || tieneGarantia === "true",
                garantia_detalle: garantiaDetalle || "",
                stock_maximo: stockMaximo || null,
                peso: peso || null,
                largo_cm: largoCm || null,
                ancho_cm: anchoCm || null,
                alto_cm: altoCm || null,
                notas_internas: notasInternas || "",
                admite_cambios: admiteCambios !== false && admiteCambios !== "false",
                destacado: destacado === true || destacado === "true",
                precio_oferta: precioOferta || null,
                precio_mayor: Number(req.body.precioMayor) > 0 ? Number(req.body.precioMayor) : null,
                unidad_suelta: unidadSuelta || "pieza",
                fecha_caducidad: fechaCaducidad || null
            }
        });

    } catch (error) {

        console.log(error);

        res.status(500).json({
            error: "Error agregar"
        });
    }
});

// Edicion PARCIAL para el celular (plan "celular como plan B").
// PUT /editar-producto reemplaza el producto completo (~40 campos): si el
// celular le mandara solo nombre y precio, borraria categoria, marca,
// proveedor, descripcion, garantia, precios de pieza, etc. Aqui solo se
// tocan los campos que vienen en el cuerpo, de una lista fija.
//
// precio y precio_publico NO son lo mismo en este inventario (en
// Ferreteria Olimpico difieren en 998 de 1038 productos: precio es el
// "precio del carrito"). Cambiar el publico solo mueve tambien el precio
// del carrito cuando YA eran iguales -- nunca pisa uno distinto.
app.patch("/productos/:id/edicion-rapida", requerirAccesoNegocio, requerirPermiso(PERMISOS.MODIFICAR_INVENTARIO), async (req, res) => {
    const id = Number(req.params.id);
    const cuerpo = req.body || {};

    if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ ok: false, error: "Producto invalido" });
        return;
    }

    const asignaciones = [];
    const valores = [];
    const poner = (expresion, valor) => {
        valores.push(valor);
        asignaciones.push(expresion.replace("?", `$${valores.length}`));
    };

    // "" o null limpian el campo; cualquier otra cosa debe ser un numero >= 0.
    const numeroOpcional = (valor, etiqueta) => {
        if (valor === null || valor === "") return null;
        const numero = Number(valor);
        if (!Number.isFinite(numero) || numero < 0 || numero > 99999999) {
            const error = new Error(`${etiqueta} no es un numero valido`);
            error.httpStatus = 400;
            throw error;
        }
        return numero;
    };

    const client = await pool.connect();

    try {
        const negocio = await negocioActual(req);

        if (!(await exigirLicenciaActiva(res, negocio, "guardar productos"))) return;

        if (cuerpo.nombre !== undefined) {
            const nombre = String(cuerpo.nombre || "").trim().slice(0, 200);
            if (!nombre) {
                res.status(400).json({ ok: false, error: "El nombre no puede quedar vacio" });
                return;
            }
            poner("nombre = ?", nombre);
        }

        if (cuerpo.precioPublico !== undefined) {
            const publico = numeroOpcional(cuerpo.precioPublico, "El precio publico");
            if (publico === null) {
                res.status(400).json({ ok: false, error: "El precio publico no puede quedar vacio" });
                return;
            }
            // $n se usa dos veces: en precio_publico y en la comparacion del
            // precio del carrito (valores viejos, no los nuevos, dentro del SET).
            valores.push(publico);
            const posicion = valores.length;
            asignaciones.push(`precio_publico = $${posicion}`);
            asignaciones.push(`precio = CASE WHEN precio IS NOT DISTINCT FROM precio_publico THEN $${posicion} ELSE precio END`);
        }

        if (cuerpo.precioMayoreo !== undefined) poner("precio_mayoreo = ?", numeroOpcional(cuerpo.precioMayoreo, "El precio de mayoreo"));
        if (cuerpo.precioDistribuidor !== undefined) poner("precio_distribuidor = ?", numeroOpcional(cuerpo.precioDistribuidor, "El precio de distribuidor"));
        if (cuerpo.costo !== undefined) poner("costo = ?", numeroOpcional(cuerpo.costo, "El costo"));

        if (cuerpo.stockMinimo !== undefined) {
            const minimo = numeroOpcional(cuerpo.stockMinimo, "El stock minimo");
            poner("stock_minimo = ?", minimo === null ? 3 : minimo);
        }

        // Maximo que el dueño quiere tener (para el pedido sugerido por minimo y maximo); vacio lo quita.
        if (cuerpo.stockMaximo !== undefined) poner("stock_maximo = ?", numeroOpcional(cuerpo.stockMaximo, "El stock maximo"));

        if (cuerpo.ubicacion !== undefined) poner("ubicacion = ?", String(cuerpo.ubicacion || "").trim().slice(0, 120));

        // El grupo que se escoge en el celular (Nexo Mostrador); vacio no borra el que ya hubiera.
        if (String(cuerpo.categoria || "").trim()) poner("categoria = ?", String(cuerpo.categoria).trim().slice(0, 120));

        // Como se compra y se vende (se completa al terminar la ficha de un producto recien creado). Solo si vienen en el cuerpo.
        if (cuerpo.unidadVenta !== undefined) {
            const unidad = String(cuerpo.unidadVenta || "pieza").toLowerCase();
            if (!["pieza", "kilo", "metro", "litro", "paquete"].includes(unidad)) {
                res.status(400).json({ ok: false, error: "La unidad de venta no es valida" });
                return;
            }
            poner("unidad_venta = ?", unidad);
        }

        if (cuerpo.presentacionCompra !== undefined) poner("presentacion_compra = ?", String(cuerpo.presentacionCompra || "").trim().toUpperCase().slice(0, 30));
        if (cuerpo.factorConversion !== undefined) poner("factor_conversion = ?", numeroOpcional(cuerpo.factorConversion, "Las piezas por presentacion"));
        if (cuerpo.piezasPorBolsa !== undefined) poner("piezas_por_bolsa = ?", numeroOpcional(cuerpo.piezasPorBolsa, "Las piezas por bolsa"));
        if (cuerpo.permiteVentaPieza !== undefined) poner("permite_venta_pieza = ?", cuerpo.permiteVentaPieza === true || cuerpo.permiteVentaPieza === "true");
        // Precio de la pieza suelta (al activarlo desde el conteo): el mismo en los tres niveles que usa la caja.
        if (cuerpo.precioPieza !== undefined) {
            const pieza = numeroOpcional(cuerpo.precioPieza, "El precio por pieza");
            poner("precio_pieza = ?", pieza);
            poner("precio_pieza_publico = ?", pieza);
            poner("precio_pieza_mayoreo = ?", pieza);
            poner("unidad_suelta = ?", cuerpo.unidadSuelta === "kg" ? "kg" : "pieza");
        }
        if (cuerpo.basculaDigital !== undefined) poner("bascula_digital = ?", cuerpo.basculaDigital === "si" ? "si" : "no");

        if (cuerpo.fechaCaducidad !== undefined) {
            const fecha = cuerpo.fechaCaducidad ? String(cuerpo.fechaCaducidad) : null;
            if (fecha && !/^\d{4}-\d{2}-\d{2}$/.test(fecha)) {
                res.status(400).json({ ok: false, error: "La fecha de caducidad no es valida" });
                return;
            }
            poner("fecha_caducidad = ?", fecha);
        }

        const quiereCambiarCodigo = cuerpo.codigo !== undefined;
        const codigoNuevo = quiereCambiarCodigo ? normalizarCodigo(cuerpo.codigo) : null;

        if (!asignaciones.length && !quiereCambiarCodigo) {
            res.status(400).json({ ok: false, error: "No hay nada que guardar" });
            return;
        }

        await client.query("BEGIN");

        const actual = await client.query(
            `SELECT id, nombre, codigo, proveedor FROM public.productos WHERE id = $1 AND negocio_id = $2 FOR UPDATE`,
            [id, negocio.id]
        );

        if (!actual.rows.length) {
            await client.query("ROLLBACK");
            res.status(404).json({ ok: false, error: "Producto no encontrado" });
            return;
        }

        const producto = actual.rows[0];
        const codigoAnterior = normalizarCodigo(producto.codigo);
        const cambiaCodigo = quiereCambiarCodigo && codigoNuevo.toLowerCase() !== codigoAnterior.toLowerCase();

        if (cambiaCodigo && codigoNuevo) {
            // Mismo criterio que GET /producto-codigo/:codigo: el codigo
            // puede ser el principal o uno alterno de OTRO producto.
            const duplicado = await client.query(
                `
                SELECT DISTINCT p.id, p.nombre
                FROM public.productos p
                LEFT JOIN public.producto_codigos pc ON pc.producto_id = p.id AND pc.negocio_id = p.negocio_id
                WHERE p.negocio_id = $1
                AND p.id <> $2
                AND (
                    ${sqlCodigoComparable("p.codigo", codigoNuevo)} = LOWER($3)
                    OR ${sqlCodigoComparable("pc.codigo", codigoNuevo)} = LOWER($3)
                )
                LIMIT 1
                `,
                [negocio.id, id, codigoNuevo]
            );

            if (duplicado.rows.length) {
                await client.query("ROLLBACK");
                res.status(409).json({ ok: false, error: `Ese codigo ya lo tiene "${duplicado.rows[0].nombre}".` });
                return;
            }
        }

        if (cambiaCodigo) {
            poner("codigo = ?", codigoNuevo);
        }

        // Solo vino el mismo codigo que ya tenia: no hay nada que escribir.
        if (!asignaciones.length) {
            await client.query("ROLLBACK");
            res.json({ ok: true, sinCambios: true, producto: { id: producto.id, nombre: producto.nombre, codigo: producto.codigo } });
            return;
        }

        valores.push(id, negocio.id);

        const actualizado = await client.query(
            `
            UPDATE public.productos
            SET ${asignaciones.join(", ")}
            WHERE id = $${valores.length - 1} AND negocio_id = $${valores.length}
            RETURNING id, nombre, codigo, precio, precio_publico, precio_mayoreo, precio_distribuidor, costo, stock, stock_minimo, ubicacion, fecha_caducidad
            `,
            valores
        );

        if (cambiaCodigo) {
            // Solo se reemplaza el codigo principal (tipo 'barra') viejo --
            // guardarCodigosProducto() borra y regraba TODOS los codigos del
            // producto, incluidos los alternos y los de proveedor, y aqui no
            // se tocan.
            if (codigoAnterior) {
                await client.query(
                    `
                    DELETE FROM public.producto_codigos
                    WHERE producto_id = $1 AND negocio_id = $2 AND tipo = 'barra'
                    AND ${sqlCodigoComparable("codigo", codigoAnterior)} = LOWER($3)
                    `,
                    [id, negocio.id, codigoAnterior]
                );
            }

            if (codigoNuevo) {
                await client.query(
                    `INSERT INTO public.producto_codigos (negocio_id, producto_id, codigo, tipo, proveedor) VALUES ($1, $2, $3, 'barra', $4) ON CONFLICT DO NOTHING`,
                    [negocio.id, id, codigoNuevo, producto.proveedor || ""]
                );
            }
        }

        await client.query("COMMIT");

        res.json({ ok: true, producto: actualizado.rows[0] });
    } catch (error) {
        await client.query("ROLLBACK").catch(() => {});

        if (error.httpStatus === 400) {
            res.status(400).json({ ok: false, error: error.message });
            return;
        }

        responderError(res, error);
    } finally {
        client.release();
    }
});

app.put("/editar-producto/:id", requerirAccesoNegocio, requerirPermiso(PERMISOS.MODIFICAR_INVENTARIO), async (req, res) => {

    const { id } = req.params;

    const {
        nombre,
        precio,
        stock,
        codigo,
        proveedor,
        proveedorId,
        ubicacion,
        categoria,
        subcategoria,
        categoriaNexoId,
        marca,
        descripcion,
        unidadVenta,
        precioDistribuidor,
        precioMayoreo,
        precioPublico,
        stockMinimo,
        altaRotacion,
        tipoProducto,
        presentacionCompra,
        factorConversion,
        basculaDigital,
        codigosRelacionados,
        permiteVentaPieza,
        piezasPorBolsa,
        precioPieza,
    precioPiezaPublico,
    precioPiezaMayoreo,
    precioPiezaDistribuidor,
        tieneGarantia,
        garantiaDetalle,
        stockMaximo,
        peso,
        largoCm,
        anchoCm,
        altoCm,
        notasInternas,
        admiteCambios,
        destacado,
        precioOferta,
        unidadSuelta,
        visiblePos,
        visibleMarket,
        disponiblePedidos,
        fechaCaducidad
    } = req.body;

    try {
        const negocio = await negocioActual(req);

        if (!(await exigirLicenciaActiva(res, negocio, "guardar productos"))) return;

        const categoriaNexo = await resolverCategoriaNexo(categoriaNexoId);
        const categoriaFinal = categoriaNexo ? categoriaNexo.departamento : (categoria || "");
        const subcategoriaFinal = subcategoria || "";

        // Fase 6 del plan "Catalogo Maestro Nexo": mismo dual-write que
        // /agregar-producto -- proveedorId explicito gana, si no se
        // resuelve/crea desde el texto de siempre. COALESCE en el SET
        // de abajo preserva el vinculo existente si esta edicion no
        // trae ninguno de los dos (nunca lo borra por accidente).
        const proveedorIdNumerico = Number(proveedorId);
        const proveedorIdResuelto = Number.isInteger(proveedorIdNumerico) && proveedorIdNumerico > 0
            ? proveedorIdNumerico
            : (proveedor ? await resolverOcrearProveedorId(pool, negocio.id, proveedor, { parecido: "typos" }) : null);

        // Fase 8: los 3 toggles de visibilidad solo se tocan si esta
        // edicion los trae explicitos -- si vienen undefined (ninguna
        // UI todavia los manda), COALESCE preserva el valor actual en
        // vez de resetear a un default.
        const visiblePosNuevo = visiblePos === undefined ? null : (visiblePos !== false && visiblePos !== "false");
        const visibleMarketNuevo = visibleMarket === undefined ? null : (visibleMarket !== false && visibleMarket !== "false");
        const disponiblePedidosNuevo = disponiblePedidos === undefined ? null : (disponiblePedidos !== false && disponiblePedidos !== "false");

        const resultado = await pool.query(
            `
            UPDATE public.productos
            SET
                nombre = $1,
                precio = $2,
                stock = FLOOR($3::numeric)::int,
                stock_resto = CASE WHEN $3::numeric <> FLOOR($3::numeric) THEN $3::numeric - FLOOR($3::numeric) ELSE stock_resto END,
                codigo = $4,
                proveedor = $5,
                ubicacion = $6,
                categoria = $7,
                subcategoria = $8,
                marca = $9,
                descripcion = $10,
                unidad_venta = $11,
                precio_distribuidor = $12,
                precio_mayoreo = $13,
                precio_publico = $14,
                stock_minimo = $15,
                alta_rotacion = $16,
                tipo_producto = $17,
                presentacion_compra = $18,
                factor_conversion = $19,
                bascula_digital = $20,
                permite_venta_pieza = $21,
                piezas_por_bolsa = $22,
                precio_pieza = $23,
                tiene_garantia = $24,
                garantia_detalle = $25,
                stock_maximo = $26,
                peso = $27,
                largo_cm = $28,
                ancho_cm = $29,
                alto_cm = $30,
                notas_internas = $31,
                admite_cambios = $32,
                destacado = $33,
                precio_oferta = $34,
                unidad_suelta = $35,
                categoria_nexo_id = COALESCE($36, categoria_nexo_id),
                proveedor_id = COALESCE($37, proveedor_id),
                visible_pos = COALESCE($40, visible_pos),
                visible_market = COALESCE($41, visible_market),
                disponible_pedidos = COALESCE($42, disponible_pedidos),
                fecha_caducidad = $43,
                precio_pieza_publico = $44,
                precio_pieza_mayoreo = $45,
                precio_pieza_distribuidor = $46
            WHERE id = $38
            AND negocio_id = $39
            RETURNING id, categoria_nexo_id, proveedor_id, visible_pos, visible_market, disponible_pedidos, fecha_caducidad, catalogo_maestro_id
            `,
            [
                nombre,
                precio,
                stock,
                normalizarCodigo(codigo) || codigo || "",
                proveedor || "",
                ubicacion || "",
                categoriaFinal,
                subcategoriaFinal,
                marca || "",
                descripcion || "",
                unidadVenta || "pieza",
                precioDistribuidor || null,
                precioMayoreo || null,
                precioPublico || precio || null,
                stockMinimo || 3,
                altaRotacion || "",
                tipoProducto || "catalogo",
                presentacionCompra || "",
                factorConversion || null,
                basculaDigital || "no",
                permiteVentaPieza === true || permiteVentaPieza === "true",
                piezasPorBolsa || null,
                precioPieza || null,
                tieneGarantia === true || tieneGarantia === "true",
                garantiaDetalle || "",
                stockMaximo || null,
                peso || null,
                largoCm || null,
                anchoCm || null,
                altoCm || null,
                notasInternas || "",
                admiteCambios !== false && admiteCambios !== "false",
                destacado === true || destacado === "true",
                precioOferta || null,
                unidadSuelta || "pieza",
                categoriaNexo ? categoriaNexo.id : null,
                proveedorIdResuelto,
                id,
                negocio.id,
                visiblePosNuevo,
                visibleMarketNuevo,
                disponiblePedidosNuevo,
                fechaCaducidad || null,
                precioPiezaPublico || null,
                precioPiezaMayoreo || null,
                precioPiezaDistribuidor || null
            ]
        );

        if (resultado.rows.length === 0) {
            res.status(404).json({
                error: "Producto no encontrado"
            });
            return;
        }

        await guardarCodigosProducto(id, {
            codigo,
            proveedor,
            codigosRelacionados
        }, negocio.id);

        // Fase 3 de identidad multi-proveedor: mismo criterio que
        // /agregar-producto -- si este producto YA esta identificado en
        // el Catalogo Maestro (se guarda una sola vez, al crearlo) y el
        // codigo que se acaba de capturar/escanear es un EAN real que
        // todavia no tiene, se confirma. Nunca bloquea la edicion si
        // falla o si el EAN ya pertenece a otro producto.
        if (resultado.rows[0].catalogo_maestro_id) {
            try {
                const { confirmarEanCatalogoMaestro } = require("./catalogo-maestro-resolver");
                await confirmarEanCatalogoMaestro(pool, resultado.rows[0].catalogo_maestro_id, codigo, `editar-producto:negocio-${negocio.id}`);
            } catch (errorEan) {
                console.error("No se pudo confirmar EAN al editar producto", errorEan);
            }
        }

        // Precio de mayoreo (aparte del de distribuidor): solo si la pantalla lo manda, los demas clientes no lo tocan.
        if (req.body.precioMayor !== undefined) {
            const mayor = Number(req.body.precioMayor);
            await pool.query("UPDATE public.productos SET precio_mayor = $1 WHERE id = $2 AND negocio_id = $3", [mayor > 0 ? mayor : null, Number(id), negocio.id]);
        }

        // Vida util de perecederos: solo si el formulario la manda (los demas clientes no la tocan).
        if (req.body.vidaUtilDias !== undefined) {
            const vida = Number(req.body.vidaUtilDias);
            await pool.query(
                `UPDATE public.productos SET vida_util_dias = $1 WHERE id = $2 AND negocio_id = $3`,
                [Number.isInteger(vida) && vida >= 1 && vida <= 3650 ? vida : null, id, negocio.id]
            );
        }

        res.json({
            success: true,
            productoId: Number(id),
            producto: {
                id: Number(id),
                negocio_id: negocio.id,
                nombre,
                precio,
                stock,
                codigo: normalizarCodigo(codigo) || codigo || "",
                proveedor: proveedor || "",
                proveedor_id: resultado.rows[0].proveedor_id,
                ubicacion: ubicacion || "",
                categoria: categoriaFinal,
                subcategoria: subcategoriaFinal,
                categoria_nexo_id: resultado.rows[0].categoria_nexo_id,
                visible_pos: resultado.rows[0].visible_pos,
                visible_market: resultado.rows[0].visible_market,
                disponible_pedidos: resultado.rows[0].disponible_pedidos,
                marca: marca || "",
                descripcion: descripcion || "",
                unidad_venta: unidadVenta || "pieza",
                precio_distribuidor: precioDistribuidor || null,
                precio_mayoreo: precioMayoreo || null,
                precio_publico: precioPublico || precio || null,
                stock_minimo: stockMinimo || 3,
                alta_rotacion: altaRotacion || "",
                tipo_producto: tipoProducto || "catalogo",
                presentacion_compra: presentacionCompra || "",
                factor_conversion: factorConversion || null,
                bascula_digital: basculaDigital || "no",
                codigos_relacionados: codigosRelacionados || [],
                permite_venta_pieza: permiteVentaPieza === true || permiteVentaPieza === "true",
                piezas_por_bolsa: piezasPorBolsa || null,
                precio_pieza: precioPieza || null,
                precio_pieza_publico: precioPiezaPublico || null,
                precio_pieza_mayoreo: precioPiezaMayoreo || null,
                precio_pieza_distribuidor: precioPiezaDistribuidor || null,
                tiene_garantia: tieneGarantia === true || tieneGarantia === "true",
                garantia_detalle: garantiaDetalle || "",
                stock_maximo: stockMaximo || null,
                peso: peso || null,
                largo_cm: largoCm || null,
                ancho_cm: anchoCm || null,
                alto_cm: altoCm || null,
                notas_internas: notasInternas || "",
                admite_cambios: admiteCambios !== false && admiteCambios !== "false",
                destacado: destacado === true || destacado === "true",
                precio_oferta: precioOferta || null,
                precio_mayor: Number(req.body.precioMayor) > 0 ? Number(req.body.precioMayor) : null,
                unidad_suelta: unidadSuelta || "pieza",
                fecha_caducidad: resultado.rows[0].fecha_caducidad
            }
        });

    } catch (error) {

        res.status(500).json({
            error: "Error editar"
        });
    }
});

app.patch("/productos/categoria-masiva", requerirAccesoNegocio, async (req, res) => {
    const categoriaAnterior = String(req.body?.categoriaAnterior || "").trim().slice(0, 120);
    const categoriaNueva = String(req.body?.categoriaNueva || "").trim().slice(0, 120);

    if (!categoriaAnterior) {
        res.status(400).json({ ok: false, error: "Falta la categoria a reemplazar" });
        return;
    }

    try {
        const negocio = await negocioActual(req);

        // categoria_nexo_id se limpia a proposito -- este renombrado
        // masivo pisa el texto sin saber si el producto usaba la
        // taxonomia estructurada (Fase 3 del plan "Catalogo Maestro
        // Nexo"). Intentar adivinar si el id sigue correspondiendo al
        // texto nuevo es mas riesgoso que simplemente dejar el
        // producto "sin estructurar" -- sigue apareciendo por su
        // texto (fallback de Market) y se puede re-clasificar despues.
        const resultado = await pool.query(
            `UPDATE public.productos SET categoria = $1, categoria_nexo_id = NULL WHERE negocio_id = $2 AND categoria = $3 RETURNING id`,
            [categoriaNueva, negocio.id, categoriaAnterior]
        );

        await registrarBitacora(pool, negocio.id, Number(req.headers["x-empleado-id"]) || null, "categoria_renombrada", {
            categoriaAnterior,
            categoriaNueva,
            productosActualizados: resultado.rows.length
        });

        res.json({ ok: true, actualizados: resultado.rows.length });
    } catch (error) {
        responderError(res, error);
    }
});

app.get("/reglas-precios", requerirAccesoNegocio, async (req, res) => {
    try {
        const negocio = await negocioActual(req);

        const resultado = await pool.query(
            `
            SELECT
                proveedor,
                margen_general,
                redondeo,
                margenes_categoria,
                margenes_producto,
                tramos_descuento,
                actualizado_at
            FROM public.reglas_precios_proveedor
            WHERE negocio_id = $1
            ORDER BY proveedor ASC
            `,
            [negocio.id]
        );

        res.json({ reglas: resultado.rows });
    } catch (error) {
        console.log(error);

        res.status(500).json({
            error: "Error al leer reglas de precio"
        });
    }
});

app.get("/reglas-precios/:proveedor", requerirAccesoNegocio, async (req, res) => {
    try {
        const negocio = await negocioActual(req);

        // Comparacion sin distinguir mayusculas/minusculas ni espacios --
        // el mismo proveedor puede haberse escrito distinto en el catalogo
        // subido ("Gafi") y en la pantalla de configurar precios ("GAFI"),
        // y con comparacion exacta la regla ya guardada no se encontraba.
        const resultado = await pool.query(
            `
            SELECT
                proveedor,
                margen_general,
                redondeo,
                margenes_categoria,
                margenes_producto,
                tramos_descuento,
                actualizado_at
            FROM public.reglas_precios_proveedor
            WHERE negocio_id = $1
            AND LOWER(TRIM(proveedor)) = LOWER(TRIM($2))
            `,
            [negocio.id, req.params.proveedor]
        );

        res.json({ regla: resultado.rows[0] || null });
    } catch (error) {
        console.log(error);

        res.status(500).json({
            error: "Error al leer reglas de precio"
        });
    }
});

app.post("/reglas-precios", requerirAccesoNegocio, requerirFuncionPlan("catalogo.reglas_precio", "Las reglas de precio automaticas estan disponibles desde el plan Plus."), async (req, res) => {
    const {
        proveedor,
        margenGeneral,
        redondeo,
        margenesCategoria,
        margenesProducto,
        tramosDescuento
    } = req.body;

    if (!proveedor) {
        res.status(400).json({ error: "Falta el proveedor" });
        return;
    }

    // Fase 7 de identidad multi-proveedor: tramos de descuento por monto
    // de factura -- exclusivo del proveedor que se esta guardando aqui
    // (nunca se copia a otro), y nunca se activa solo: un proveedor sin
    // tramos configurados sigue exactamente igual que antes de esta
    // fase. Se sanea a numeros -- un tramo mal capturado (texto en vez
    // de numero) se descarta en vez de guardarse roto.
    const tramosDescuentoLimpios = Array.isArray(tramosDescuento)
        ? tramosDescuento
            .map(t => ({
                desde: Number(t?.desde) || 0,
                hasta: t?.hasta === "" || t?.hasta === null || t?.hasta === undefined ? null : Number(t.hasta),
                porcentaje: Number(t?.porcentaje) || 0
            }))
            .filter(t => t.porcentaje > 0 && (t.hasta === null || t.hasta >= t.desde))
        : [];

    try {
        const negocio = await negocioActual(req);

        const resultado = await pool.query(
            `
            INSERT INTO public.reglas_precios_proveedor
                (negocio_id, proveedor, margen_general, redondeo, margenes_categoria, margenes_producto, tramos_descuento, actualizado_at)
            VALUES ($1, $2, $3, $4, $5, $6, $7, NOW())
            ON CONFLICT (negocio_id, proveedor)
            DO UPDATE SET
                margen_general = EXCLUDED.margen_general,
                redondeo = EXCLUDED.redondeo,
                margenes_categoria = EXCLUDED.margenes_categoria,
                margenes_producto = EXCLUDED.margenes_producto,
                tramos_descuento = EXCLUDED.tramos_descuento,
                actualizado_at = NOW()
            RETURNING proveedor, margen_general, redondeo, margenes_categoria, margenes_producto, tramos_descuento, actualizado_at
            `,
            [
                negocio.id,
                String(proveedor).trim(),
                margenGeneral === "" || margenGeneral === undefined ? null : margenGeneral,
                redondeo || "ninguno",
                JSON.stringify(margenesCategoria || {}),
                JSON.stringify(margenesProducto || {}),
                JSON.stringify(tramosDescuentoLimpios)
            ]
        );

        res.json({ success: true, regla: resultado.rows[0] });
    } catch (error) {
        console.log(error);

        res.status(500).json({
            error: "Error al guardar reglas de precio"
        });
    }
});

// Margen de ganancia por categoria, independiente de proveedor -- ver
// migrations/20261009_margenes_categoria_negocio.sql. Caso real: un
// producto llega sin factura (costo dado de palabra por el proveedor)
// y en "Agregar producto" se quiere sugerir su precio de venta solo con
// costo + categoria, sin depender de que haya una regla configurada
// para ESE proveedor exacto.
app.get("/margenes-categoria", requerirAccesoNegocio, async (req, res) => {
    try {
        const negocio = await negocioActual(req);

        const resultado = await pool.query(
            `SELECT margenes_categoria, redondeo FROM public.margenes_categoria_negocio WHERE negocio_id = $1`,
            [negocio.id]
        );

        res.json({
            ok: true,
            margenesCategoria: resultado.rows[0]?.margenes_categoria || {},
            redondeo: resultado.rows[0]?.redondeo || "ninguno"
        });
    } catch (error) {
        console.log(error);
        res.status(500).json({ ok: false, error: "Error al leer margenes por categoria" });
    }
});

app.post("/margenes-categoria", requerirAccesoNegocio, requerirFuncionPlan("catalogo.reglas_precio", "Las reglas de precio automaticas estan disponibles desde el plan Plus."), async (req, res) => {
    const { margenesCategoria, redondeo } = req.body || {};

    try {
        const negocio = await negocioActual(req);

        const resultado = await pool.query(
            `
            INSERT INTO public.margenes_categoria_negocio (negocio_id, margenes_categoria, redondeo, actualizado_at)
            VALUES ($1, $2, $3, NOW())
            ON CONFLICT (negocio_id) DO UPDATE SET
                margenes_categoria = EXCLUDED.margenes_categoria,
                redondeo = EXCLUDED.redondeo,
                actualizado_at = NOW()
            RETURNING margenes_categoria, redondeo
            `,
            [negocio.id, JSON.stringify(margenesCategoria || {}), redondeo || "ninguno"]
        );

        res.json({ ok: true, margenesCategoria: resultado.rows[0].margenes_categoria, redondeo: resultado.rows[0].redondeo });
    } catch (error) {
        console.log(error);
        res.status(500).json({ ok: false, error: "Error al guardar margenes por categoria" });
    }
});

app.delete("/eliminar-producto/:id", requerirAccesoNegocio, requerirPermiso(PERMISOS.MODIFICAR_INVENTARIO), async (req, res) => {

    const { id } = req.params;

    try {
        const negocio = await negocioActual(req);

        const eliminado = await pool.query(
            `
            DELETE FROM public.productos
            WHERE id = $1
            AND negocio_id = $2
            RETURNING nombre, codigo
            `,
            [id, negocio.id]
        );

        if (eliminado.rows.length) {
            await registrarBitacora(pool, negocio.id, Number(req.headers["x-empleado-id"]) || null, "producto_eliminado", {
                productoId: Number(id),
                nombre: eliminado.rows[0].nombre,
                codigo: eliminado.rows[0].codigo
            });
        }

        res.json({
            success: true
        });

    } catch (error) {

        res.status(500).json({
            error: "Error eliminar"
        });
    }
});

async function guardarCodigosProducto(productoId, datos, negocioId) {
    const codigos =
        new Map();

    const agregarCodigo = (codigo, tipo = "barra", proveedor = "") => {
        const limpio =
            normalizarCodigo(codigo);

        if (!limpio) return;

        const llave =
            `${limpio}-${tipo}-${proveedor || ""}`.toLowerCase();

        codigos.set(llave, {
            codigo: limpio,
            tipo,
            proveedor: proveedor || ""
        });
    };

    agregarCodigo(datos.codigo, "barra", datos.proveedor);

    if (Array.isArray(datos.codigosRelacionados)) {
        for (const item of datos.codigosRelacionados) {
            if (typeof item === "string") {
                agregarCodigo(item, "alterno", datos.proveedor);
            } else {
                agregarCodigo(
                    item.codigo,
                    item.tipo || "alterno",
                    item.proveedor || datos.proveedor
                );
            }
        }
    } else if (typeof datos.codigosRelacionados === "string") {
        datos.codigosRelacionados
            .split(/[\n,; ]+/)
            .forEach(codigo =>
                agregarCodigo(codigo, "alterno", datos.proveedor)
            );
    }

    await pool.query(
        `
        DELETE FROM public.producto_codigos
        WHERE producto_id = $1
        AND negocio_id = $2
        `,
        [productoId, negocioId]
    );

    for (const item of codigos.values()) {
        await pool.query(
            `
            INSERT INTO public.producto_codigos
            (
                negocio_id,
                producto_id,
                codigo,
                tipo,
                proveedor
            )
            VALUES ($1, $2, $3, $4, $5)
            ON CONFLICT DO NOTHING
            `,
            [
                negocioId,
                productoId,
                item.codigo,
                item.tipo,
                item.proveedor
            ]
        );
    }
}

app.post("/login", requerirAccesoNegocio, async (req, res) => {

    const {
        usuario,
        password
    } = req.body;

    try {
        const negocio = await negocioActual(req);

        const resultado =
        await pool.query(
            `
            SELECT *
            FROM public.usuarios
            WHERE usuario = $1
            AND negocio_id = $2
            `,
            [usuario, negocio.id]
        );

        const fila =
        resultado.rows[0];

        let exito = false;

        if (fila) {
            if (fila.password_hash) {
                exito = verificarPassword(password, fila.password_hash);
            } else if (fila.password && String(password) === fila.password) {
                exito = true;

                await pool.query(
                    `
                    UPDATE public.usuarios
                    SET password_hash = $1
                    WHERE id = $2
                    `,
                    [hashPassword(password), fila.id]
                );
            }
        }

        res.json({
            success: exito
        });

    } catch (error) {

        res.status(500).json({
            error: "Error login"
        });
    }
});

// Unica fuente de verdad para calcular subtotal/descuento/total de una
// venta -- antes cada endpoint de cobro insertaba el total que mandaba
// el cliente tal cual, sin volver a sumarlo del lado del servidor. Un
// cliente modificado (o una peticion repetida a mano) podia registrar
// cualquier total para productos reales. Misma formula que ya usan
// resumenCarritoPOS (pos-sales.js) y resumenCarritoVenderDueno
// (dueno.js) -- porcentaje tope 100%, monto tope el subtotal, redondeo
// a centavos -- para no inventar una regla de redondeo nueva.
function calcularResumenVentaServidor(productos, descuentoTipo, descuentoValor) {
    const redondear = valor => Math.round((Number(valor) + Number.EPSILON) * 100) / 100;

    const subtotal = (productos || []).reduce((suma, producto) => {
        const cantidad = Number(producto?.cantidad || 1);
        const precio = Number(producto?.precio || 0);
        return suma + cantidad * precio;
    }, 0);

    // Descuento por producto: el precio ya viene rebajado y precioAntes dice cuanto costaba.
    const descuentoLineas = redondear((productos || []).reduce((suma, producto) => {
        const menos = Number(producto?.precioAntes || 0) - Number(producto?.precio || 0);
        return menos > 0 ? suma + menos * Number(producto?.cantidad || 1) : suma;
    }, 0));

    const valorDescuento = Math.max(0, Number(descuentoValor || 0));

    const descuentoBruto =
        descuentoTipo === "porcentaje" ? subtotal * Math.min(valorDescuento, 100) / 100
        : descuentoTipo === "monto" ? Math.min(valorDescuento, subtotal)
        : 0;

    const subtotalRedondeado = redondear(subtotal);
    const descuento = redondear(descuentoBruto);
    const total = redondear(Math.max(0, subtotalRedondeado - descuento));

    return {
        subtotal: subtotalRedondeado,
        descuento,
        descuentoLineas,
        total,
        descuentoTipo: descuentoTipo === "porcentaje" || descuentoTipo === "monto" ? descuentoTipo : "ninguno",
        descuentoValor: valorDescuento
    };
}

// Cualquier cajero podia dar cualquier descuento, hasta el 100%, sin
// que nadie se enterara -- ni tope ni aprobacion. 20% es un numero
// redondo y defendible (descuentos de cortesia normales quedan libres,
// uno grande necesita el visto bueno de un administrador) -- ajustable
// si el negocio prefiere otro umbral.
const UMBRAL_DESCUENTO_REQUIERE_PIN = 0.20;

function porcentajeDescontado(resumen) {
    const antes = Number(resumen.subtotal || 0) + Number(resumen.descuentoLineas || 0);
    return antes > 0 ? (Number(resumen.descuento || 0) + Number(resumen.descuentoLineas || 0)) / antes : 0;
}

function descuentoRequierePinAdmin(resumen) {
    if (!resumen.subtotal || resumen.subtotal <= 0) return false;
    return porcentajeDescontado(resumen) >= UMBRAL_DESCUENTO_REQUIERE_PIN;
}

// Respuesta reconocible por el cliente (requierePinAdmin:true) para
// que sepa que esto NO es una falla de red/servidor -- si lo tratara
// igual que cualquier otro error, encolaria la venta offline sin PIN
// y el control quedaria de adorno.
async function exigirPinAdminSiAplica(client, res, negocioId, resumen, adminPin, empleadoIdCajero) {
    if (!descuentoRequierePinAdmin(resumen)) return true;

    const admin = await validarPinAdministrador(client, negocioId, adminPin);
    const porcentaje = Math.round(porcentajeDescontado(resumen) * 100);

    if (!admin) {
        res.status(400).json({
            ok: false,
            error: `Este descuento (${porcentaje}%) necesita el PIN de un administrador.`,
            requierePinAdmin: true
        });
        return false;
    }

    await registrarBitacora(client, negocioId, empleadoIdCajero, "descuento_autorizado", {
        porcentaje,
        descuento: resumen.descuento,
        descuentoProductos: resumen.descuentoLineas || 0,
        subtotal: resumen.subtotal,
        adminId: admin.id,
        adminNombre: admin.usuario
    });

    return true;
}

// limite_credito = 0 significa "sin limite configurado" (asi nace todo
// cliente nuevo) -- el tope solo aplica una vez que el dueño le pone un
// numero de verdad. Mismo saldo que ya se calcula en GET
// /creditos/clientes (ventas suman, abonos restan), pero aqui adentro
// de la misma transaccion (el cliente ya esta bloqueado con FOR UPDATE)
// para que no haya una carrera entre leer el saldo y aplicar el cargo.
async function excederiaLimiteCredito(client, negocioId, clienteId, montoCargo, limiteCredito) {
    if (!limiteCredito || limiteCredito <= 0) return null;

    const fila = await client.query(
        `
        SELECT COALESCE(SUM(
            CASE WHEN tipo = 'venta' THEN monto WHEN tipo = 'abono' THEN -monto ELSE 0 END
        ), 0) AS saldo
        FROM public.movimientos_credito
        WHERE negocio_id = $1 AND cliente_id = $2
        `,
        [negocioId, clienteId]
    );

    const saldoActual = Number(fila.rows[0].saldo);
    const saldoNuevo = saldoActual + montoCargo;

    if (saldoNuevo <= limiteCredito) return null;

    return { saldoActual, saldoNuevo, disponible: Math.max(0, limiteCredito - saldoActual) };
}

// Mismo patron que exigirPinAdminSiAplica: un cajero no puede simplemente
// mandar a un cliente por encima de su limite -- necesita el visto bueno
// de un administrador. Antes de esto el limite_credito se guardaba y se
// mostraba pero nunca se revisaba en ningun lado.
async function exigirPinAdminSiExcedeLimite(client, res, negocioId, clienteId, montoCargo, limiteCredito, adminPin, empleadoIdCajero) {
    const exceso = await excederiaLimiteCredito(client, negocioId, clienteId, montoCargo, limiteCredito);

    if (!exceso) return true;

    const admin = await validarPinAdministrador(client, negocioId, adminPin);

    if (!admin) {
        res.status(400).json({
            ok: false,
            error: `Este cargo deja al cliente en $${exceso.saldoNuevo.toFixed(2)}, por encima de su limite de $${Number(limiteCredito).toFixed(2)}. Necesita el PIN de un administrador.`,
            excedeLimiteCredito: true,
            saldoActual: exceso.saldoActual,
            saldoNuevo: exceso.saldoNuevo,
            limiteCredito: Number(limiteCredito),
            disponible: exceso.disponible
        });
        return false;
    }

    await registrarBitacora(client, negocioId, empleadoIdCajero, "limite_credito_autorizado", {
        clienteId,
        montoCargo,
        saldoActual: exceso.saldoActual,
        saldoNuevo: exceso.saldoNuevo,
        limiteCredito: Number(limiteCredito),
        adminId: admin.id,
        adminNombre: admin.usuario
    });

    return true;
}

const DIAS_SEMANA_HORARIO = ["domingo", "lunes", "martes", "miercoles", "jueves", "viernes", "sabado"];

// Hora/dia de la tienda, no del proceso del servidor -- si el servidor
// corre en otro huso horario (comun en hosting en la nube, suele ser
// UTC), comparar contra su hora local daria resultados incorrectos.
// Intl.DateTimeFormat con timeZone explicito calcula bien sin importar
// en que huso corra el proceso, sin tocar nada mas de como la app
// maneja fechas.
const DIAS_SEMANA_EN = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];

function ahoraNegocioMX() {
    const partes = new Intl.DateTimeFormat("en-US", {
        timeZone: "America/Mexico_City",
        weekday: "long", hour: "2-digit", minute: "2-digit", hourCycle: "h23"
    }).formatToParts(new Date());

    const mapa = {};
    for (const parte of partes) mapa[parte.type] = parte.value;

    const diaIndice = DIAS_SEMANA_EN.indexOf(String(mapa.weekday || "").toLowerCase());

    return { dia: DIAS_SEMANA_HORARIO[diaIndice] || null, hora: `${mapa.hour}:${mapa.minute}` };
}

// horario_laboral es null (sin horario configurado) o un objeto por
// dia de la semana -- cada dia null (no trabaja) o {inicio, fin}
// "HH:MM". Regresa la hora de fin del turno de hoy si ya paso, o null
// si el empleado no tiene horario, no trabaja hoy, o su turno de hoy
// todavia no termina.
function horarioVencidoHoy(horarioLaboral, ahora) {
    if (!horarioLaboral) return null;

    const deHoy = horarioLaboral[ahora.dia];
    if (!deHoy || !deHoy.fin) return null;

    return ahora.hora >= deHoy.fin ? deHoy.fin : null;
}

// Mismo patron que exigirPinAdminSiAplica/exigirPinAdminSiExcedeLimite:
// si el horario del empleado para hoy ya vencio Y todavia tiene un
// turno de caja abierto, no puede seguir vendiendo sin que un
// administrador lo autorice -- el aviso de "cierra caja" que ya existe
// hoy es solo un recordatorio que se puede ignorar, esto lo hace
// cumplir de verdad. Sin empleadoId (negocio sin "usuarios del
// sistema", o venta sin cajero identificado) no hay nada que revisar.
async function exigirCajaDeHoy(client, res, negocioId) {
    const vieja = await cajaDeAyerSinAutorizar(client, negocioId);
    if (!vieja) return true;

    res.status(400).json({
        ok: false,
        error: `La caja esta abierta desde el ${vieja.desde}. Cuenta el dinero y cierrala antes de cobrar, o pide a un administrador que autorice con su PIN.`,
        requiereCajaDeHoy: true,
        desde: vieja.desde
    });
    return false;
}

async function exigirTurnoDentroDeHorario(client, res, negocioId, empleadoId, adminPin) {
    if (!empleadoId) return true;

    const empleadoFila = await client.query(
        `SELECT horario_laboral FROM public.empleados WHERE id = $1 AND negocio_id = $2 AND activo = true`,
        [empleadoId, negocioId]
    );

    if (!empleadoFila.rows.length) return true;

    const ahora = ahoraNegocioMX();
    const finVencido = horarioVencidoHoy(empleadoFila.rows[0].horario_laboral, ahora);

    if (!finVencido) return true;

    // 15 minutos de gracia despues de la hora de salida, y un turno extendido con el PIN del propio empleado sigue valido.
    if (!turnoExtension.pasoLaGracia(finVencido, ahora.hora)) return true;
    if (await turnoExtension.extensionVigente(client, negocioId, empleadoId)) return true;

    const turno = await turnoActivoVenta(client, negocioId, empleadoId);
    if (!turno) return true;

    const admin = await validarPinAdministrador(client, negocioId, adminPin);

    if (!admin) {
        res.status(400).json({
            ok: false,
            error: `Tu turno termino a las ${finVencido}. Si sigues trabajando, extiende tu turno con tu PIN; si no, cierra tu caja o pide el PIN de un administrador.`,
            puedeExtenderTurno: true,
            requiereCerrarTurno: true,
            horarioFin: finVencido
        });
        return false;
    }

    await registrarBitacora(client, negocioId, empleadoId, "turno_vencido_autorizado", {
        horarioFin: finVencido,
        turnoId: turno.id,
        adminId: admin.id,
        adminNombre: admin.usuario
    });

    return true;
}

// Venta de alcohol fuera del horario que el negocio configuro (alcohol-server.js): pide el PIN de un administrador. Con la funcion
// apagada, o si algo falla al revisar, la venta sigue como siempre.
async function exigirAlcoholEnHorario(client, res, negocioId, productos, adminPin, empleadoId) {
    try {
        return await require("./alcohol-server").exigir({
            pool, client, res, negocioId, productos, adminPin, empleadoId,
            validarPin: validarPinAdministrador,
            bitacora: registrarBitacora
        });
    } catch (error) {
        console.warn("[alcohol] revision omitida:", error.message);
        return true;
    }
}

// Busca una venta ya registrada con esta idempotencyKey -- si el
// cajero reintenta despues de que la red se cayo justo cuando el
// servidor ya habia guardado la venta, regresa el resultado original
// en vez de cobrar/descontar stock una segunda vez.
async function buscarVentaPorIdempotencyKey(client, negocioId, idempotencyKey) {
    if (!idempotencyKey) return null;

    const fila = await client.query(
        `SELECT id, folio, folio_numero, fecha, venta_id, total, codigo_publico FROM public.historial_ventas WHERE negocio_id = $1 AND idempotency_key = $2`,
        [negocioId, idempotencyKey]
    );

    return fila.rows[0] || null;
}

app.post("/ventas", requerirAccesoNegocio, requerirPermiso(PERMISOS.HACER_VENTAS), async (req, res) => {

    const {
        descuentoTipo,
        descuentoValor,
        clienteId,
        productos,
        metodoPago,
        pagos,
        recibido,
        cambio,
        cajeroUsuario,
        cajeroNombre,
        clienteNombre,
        idempotencyKey,
        adminPin,
        requiereFactura,
        codigoPublico
    } = req.body;
    const pagosVenta = pagos || {};
    const pagoEfectivo = Number(pagosVenta.efectivo || 0);
    const pagoTarjeta = Number(pagosVenta.tarjeta || 0);
    const pagoTransferencia = Number(pagosVenta.transferencia || 0);
    const pagoCredito = Number(pagosVenta.credito || 0);
    const pagoMonedero = Math.max(0, Number(pagosVenta.monedero || 0)) || 0;

    if (!Array.isArray(productos) || productos.length === 0) {
        res.status(400).json({ ok: false, error: "La venta no tiene productos." });
        return;
    }

    const resumen = calcularResumenVentaServidor(productos, descuentoTipo, descuentoValor);
    const { subtotal, descuento, total } = resumen;

    // Bug real encontrado en una auditoria de UX: no habia ningun piso
    // de monto, asi que un carrito con precio en 0 (o un descuento que
    // lo deja en 0) registraba una "venta" completa de $0.00 -- se
    // vieron 4 en el historial del negocio de demostracion. Una venta
    // sin dinero real no aporta nada a Reportes/Caja y solo ensucia el
    // historial.
    if (total <= 0) {
        res.status(400).json({ ok: false, error: "El total de la venta debe ser mayor a $0.00." });
        return;
    }

    // Revision de cobro (auditoria de Vender y cobrar): antes el servidor aceptaba una cantidad negativa que restaba dinero del total,
    // pagos que no cubrian la venta y ventas a credito sin cliente. Solo se rechaza lo que es claramente un error: una venta sin
    // desglose de pagos (clientes viejos o sin conexion) se acepta como siempre.
    if (productos.some(p => p && p.cantidad !== undefined && p.cantidad !== null && !(Number(p.cantidad) > 0))) {
        res.status(400).json({ ok: false, error: "Hay un producto con cantidad invalida en la venta." });
        return;
    }

    const sumaPagos = pagoEfectivo + pagoTarjeta + pagoTransferencia + pagoCredito + pagoMonedero;

    if (sumaPagos > 0 && sumaPagos + 0.01 < total) {
        res.status(400).json({ ok: false, error: "Los pagos no cubren el total de la venta." });
        return;
    }

    if ((pagoCredito > 0 || metodoPago === "credito") && !Number(clienteId)) {
        res.status(400).json({ ok: false, error: "Para vender a credito elige primero al cliente." });
        return;
    }

    let negocioVenta;

    try {
        negocioVenta = await negocioActual(req);
    } catch (error) {
        responderError(res, error);
        return;
    }

    if (!(await exigirLicenciaActiva(res, negocioVenta, "una venta"))) return;

    // Alerta (no bloquea): un producto vendido por debajo de su precio mas bajo registrado queda marcado en la venta
    // (precioBajoBase) para poder revisarlo. Servicios, articulos rapidos y recargas no tienen precio en la base y no se revisan.
    try {
        const ids = [...new Set(productos.map(p => Number(p?.id)).filter(id => Number.isInteger(id) && id > 0))];

        if (ids.length) {
            const base = await pool.query(
                `SELECT id, NULLIF(LEAST(
                        COALESCE(NULLIF(precio, 0), 1e12), COALESCE(NULLIF(precio_publico, 0), 1e12), COALESCE(NULLIF(precio_distribuidor, 0), 1e12),
                        COALESCE((SELECT MIN(NULLIF((e->>'precio')::numeric, 0)) FROM jsonb_array_elements(COALESCE(precios_por_cantidad, '[]'::jsonb)) e), 1e12)
                    ), 1e12) AS minimo
                 FROM public.productos WHERE negocio_id = $1 AND id = ANY($2)`,
                [negocioVenta.id, ids]
            );
            const minimos = new Map(base.rows.map(f => [Number(f.id), f.minimo == null ? null : Number(f.minimo)]));

            productos.forEach(p => {
                const minimo = minimos.get(Number(p?.id));
                if (minimo != null && Number(p.precio) + 0.005 < minimo) p.precioBajoBase = minimo;
            });
        }
    } catch (error) {
        console.warn("No se pudo revisar el precio de la venta:", error.message);
    }

    const client = await pool.connect();

    try {
        const negocio = negocioVenta;

        await asegurarColumnasHistorialVentas(client);
        await client.query("BEGIN");

        const existente = await buscarVentaPorIdempotencyKey(client, negocio.id, idempotencyKey);

        if (existente) {
            await client.query("ROLLBACK");
            res.json({
                success: true,
                folio: existente.folio,
                folioNumero: existente.folio_numero,
                ventaId: existente.venta_id,
                historialId: existente.id,
                fecha: existente.fecha,
                codigoPublico: existente.codigo_publico,
                repetida: true
            });
            return;
        }

        const empleadoIdVenta = Number(req.headers["x-empleado-id"]) || null;

        if (!(await exigirPinAdminSiAplica(client, res, negocio.id, resumen, adminPin, empleadoIdVenta))) {
            await client.query("ROLLBACK");
            return;
        }

        if (!(await exigirCajaDeHoy(client, res, negocio.id))) {
            await client.query("ROLLBACK");
            return;
        }

        if (!(await exigirTurnoDentroDeHorario(client, res, negocio.id, empleadoIdVenta, adminPin))) {
            await client.query("ROLLBACK");
            return;
        }

        if (!(await exigirAlcoholEnHorario(client, res, negocio.id, productos, adminPin, empleadoIdVenta))) {
            await client.query("ROLLBACK");
            return;
        }

        const turno = await turnoActivoVenta(client, negocio.id, empleadoIdVenta);

        // Bug real: una venta sin turno de caja abierto se guardaba con
        // turno_id NULL y quedaba huerfana -- resumenTurno() solo cuenta
        // ventas por rango de fecha desde turno.abierto_at, asi que esa
        // venta nunca aparecia en ningun corte de caja, aunque el dinero
        // si se haya cobrado. Igual que "Registrar movimiento" ya exige
        // turno abierto, ahora vender tambien lo exige.
        if (!turno) {
            await client.query("ROLLBACK");
            res.status(400).json({
                ok: false,
                error: "Abre un turno de caja antes de registrar ventas.",
                requiereAbrirTurno: true
            });
            return;
        }

        const folioVenta = await siguienteFolioVenta(client, negocio.id);
        const ventaCreada = await client.query(
            `
            INSERT INTO public.ventas(negocio_id, total, folio, folio_numero, turno_id, estado)
            VALUES($1, $2, $3, $4, $5, 'completada')
            RETURNING id, fecha, folio
            `,
            [negocio.id, total, folioVenta.folio, folioVenta.numero, turno?.id || null]
        );

        let historialCreado;
        const parametrosHistorial = [
            negocio.id,
            ventaCreada.rows[0]?.id || null,
            folioVenta.folio,
            folioVenta.numero,
            turno?.id || null,
            total,
            subtotal,
            descuento,
            resumen.descuentoTipo,
            resumen.descuentoValor,
            clienteId ? Number(clienteId) : null,
            clienteNombre || null,
            cajeroUsuario || null,
            cajeroNombre || turno?.usuario || null,
            JSON.stringify(productos || []),
            metodoPago || "efectivo",
            pagoEfectivo,
            pagoTarjeta,
            pagoTransferencia,
            pagoCredito,
            Number(recibido || 0),
            Number(cambio || 0),
            JSON.stringify(pagosVenta),
            idempotencyKey || null,
            Boolean(requiereFactura),
            codigoPublico || null
        ];
        const sqlInsertHistorial = `
                INSERT INTO public.historial_ventas
                    (negocio_id, venta_id, folio, folio_numero, turno_id, total, subtotal, descuento, descuento_tipo, descuento_valor, cliente_id, cliente_nombre, cajero_usuario, cajero_nombre, productos, metodo_pago, pago_efectivo, pago_tarjeta, pago_transferencia, pago_credito, pago_recibido, cambio, pagos_json, estado, idempotency_key, requiere_factura, codigo_publico)
                VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15::jsonb,$16,$17,$18,$19,$20,$21,$22,$23::jsonb,'completada',$24,$25,$26)
                RETURNING id, fecha, folio, codigo_publico
                `;

        await client.query("SAVEPOINT antes_insertar_historial");

        try {
            historialCreado = await client.query(sqlInsertHistorial, parametrosHistorial);
        } catch (error) {
            // Colision de codigo_publico: a diferencia de idempotencyKey
            // (que significa "peticion duplicada"), esto es una venta
            // legitima y unica que por azar saco un codigo ya usado en
            // otra venta. La venta debe seguir adelante -- solo sin
            // codigo -- nunca ROLLBACK de toda la transaccion aqui, ya
            // se inserto la fila hermana en public.ventas momentos
            // antes. ROLLBACK TO SAVEPOINT (no un ROLLBACK completo) es
            // obligatorio: en Postgres, una sentencia que falla dentro
            // de una transaccion la deja "abortada" -- cualquier query
            // nueva en el mismo client truena con "current transaction
            // is aborted" hasta que se deshaga el error con un
            // SAVEPOINT o se cierre la transaccion entera.
            if (error.code === "23505" && error.constraint === "idx_historial_ventas_codigo_publico") {
                await client.query("ROLLBACK TO SAVEPOINT antes_insertar_historial");
                parametrosHistorial[25] = null;
                historialCreado = await client.query(sqlInsertHistorial, parametrosHistorial);
            } else if (error.code === "23505" && idempotencyKey) {
                // Carrera real: dos peticiones con la misma idempotencyKey
                // llegaron casi al mismo tiempo y ambas pasaron el chequeo
                // de arriba antes de que la primera terminara de insertar.
                // El indice unico (negocio_id, idempotency_key) es el que
                // de verdad lo evita -- aqui solo se responde con gracia en
                // vez de tronar con un error 500.
                await client.query("ROLLBACK");
                const yaExiste = await buscarVentaPorIdempotencyKey(pool, negocio.id, idempotencyKey);
                if (yaExiste) {
                    res.json({
                        success: true,
                        folio: yaExiste.folio,
                        folioNumero: yaExiste.folio_numero,
                        ventaId: yaExiste.venta_id,
                        historialId: yaExiste.id,
                        fecha: yaExiste.fecha,
                        codigoPublico: yaExiste.codigo_publico,
                        repetida: true
                    });
                    return;
                }
                throw error;
            } else {
                throw error;
            }
        }

        for (const producto of productos || []) {
            await descontarStockVentaProducto(client, negocio.id, producto);
        }

        // Monedero electronico (apagado por defecto): gasta y/o gana saldo del cliente dentro de la misma transaccion.
        let monederoVenta = null;
        if ((clienteId || pagoMonedero > 0) && await monedero.asegurarTabla(pool).then(() => true, () => false)) {
            try {
                monederoVenta = await monedero.aplicarEnVenta(client, {
                    negocioId: negocio.id,
                    clienteId: clienteId ? Number(clienteId) : null,
                    historialId: historialCreado.rows[0]?.id || null,
                    total,
                    pagoMonedero,
                    pagoCredito
                });
            } catch (errorMonedero) {
                if (!errorMonedero.esDeMonedero) throw errorMonedero;
                await client.query("ROLLBACK");
                res.status(400).json({ ok: false, error: errorMonedero.message });
                return;
            }
        }

        await client.query("COMMIT");

        res.json({
            success: true,
            folio: folioVenta.folio,
            folioNumero: folioVenta.numero,
            ventaId: ventaCreada.rows[0]?.id || null,
            historialId: historialCreado.rows[0]?.id || null,
            fecha: historialCreado.rows[0]?.fecha || ventaCreada.rows[0]?.fecha || null,
            codigoPublico: historialCreado.rows[0]?.codigo_publico || null,
            monedero: monederoVenta
        });

        // Pedido explicito del dueño: un aviso por CADA venta de
        // mostrador, no solo pedidos de Nexo Market (que ya avisaban
        // desde antes, ver public-site-server.js). Fire-and-forget
        // despues de responder -- un push que tarda o falla nunca debe
        // bloquear ni tumbar una venta ya cobrada.
        enviarPushADuenoDelNegocio(pool, negocio.id, {
            titulo: "Venta registrada",
            cuerpo: `$${total.toFixed(2)} -- Folio ${folioVenta.folio}${cajeroNombre ? ` -- ${cajeroNombre}` : ""}`,
            url: "/",
            pantalla: "ventas",
            historialId: historialCreado.rows[0]?.id || null
        }).catch(error => console.warn("No se pudo enviar push de venta:", error.message));

    } catch (error) {
        await client.query("ROLLBACK").catch(() => {});
        responderError(res, error);
    } finally {
        client.release();
    }
});

async function obtenerDetalleVenta(client, negocioId, filtro, valor) {
    await asegurarColumnasHistorialVentas(client);

    const columna = filtro === "folio" ? "h.folio" : "h.id";
    const resultado = await client.query(
        `
        SELECT
            h.*,
            COALESCE(h.cliente_nombre, c.nombre, 'Publico general') AS cliente_nombre_resuelto,
            c.telefono AS cliente_telefono,
            t.usuario AS turno_usuario,
            v.id AS venta_id_resuelto
        FROM public.historial_ventas h
        LEFT JOIN public.clientes_credito c
            ON c.id = h.cliente_id
            AND c.negocio_id = h.negocio_id
        LEFT JOIN public.turnos_caja t
            ON t.id = h.turno_id
            AND t.negocio_id = h.negocio_id
        LEFT JOIN public.ventas v
            ON v.id = h.venta_id
            AND v.negocio_id = h.negocio_id
        WHERE h.negocio_id = $1
        AND ${columna} = $2
        LIMIT 1
        `,
        [negocioId, valor]
    );

    if (!resultado.rows.length) return null;

    const venta = resultado.rows[0];
    const comprobantes = await client.query(
        `
        SELECT *
        FROM public.comprobantes_venta
        WHERE negocio_id = $1
        AND historial_id = $2
        ORDER BY created_at DESC
        `,
        [negocioId, venta.id]
    );

    const bitacora = await client.query(
        `
        SELECT *
        FROM public.bitacora_comprobantes
        WHERE negocio_id = $1
        AND historial_id = $2
        ORDER BY created_at DESC
        `,
        [negocioId, venta.id]
    );

    const cambios = await client.query(
        `
        SELECT *
        FROM public.cambios_producto
        WHERE negocio_id = $1
        AND historial_id = $2
        ORDER BY created_at DESC
        `,
        [negocioId, venta.id]
    );

    await asegurarCambiosVenta(client);
    const cambiosLote = await client.query(
        `SELECT * FROM public.cambios_venta WHERE negocio_id = $1 AND historial_id = $2 ORDER BY created_at DESC`,
        [negocioId, venta.id]
    );

    const productosVenta = Array.isArray(venta.productos) ? venta.productos : [];
    const idsProductos = [...new Set(
        productosVenta.map(item => Number(item?.id)).filter(id => Number.isInteger(id))
    )];

    let garantiaPorId = new Map();
    if (idsProductos.length > 0) {
        const garantias = await client.query(
            `
            SELECT id, tiene_garantia, garantia_detalle, admite_cambios, stock, stock_minimo
            FROM public.productos
            WHERE negocio_id = $1
            AND id = ANY($2)
            `,
            [negocioId, idsProductos]
        );
        garantiaPorId = new Map(garantias.rows.map(row => [row.id, row]));
    }

    const productosConGarantia = productosVenta.map(item => {
        const garantia = garantiaPorId.get(Number(item?.id));
        return {
            ...item,
            tieneGarantia: garantia?.tiene_garantia === true,
            garantiaDetalle: garantia?.garantia_detalle || "",
            admiteCambios: garantia?.admite_cambios !== false,
            stockActual: garantia ? Number(garantia.stock) : null,
            stockMinimo: garantia ? Number(garantia.stock_minimo) : null
        };
    });

    return {
        ...venta,
        productos: productosConGarantia,
        cliente_nombre: venta.cliente_nombre_resuelto || venta.cliente_nombre || "Publico general",
        venta_id: venta.venta_id || venta.venta_id_resuelto,
        comprobantes: comprobantes.rows,
        bitacora: bitacora.rows,
        cambios: cambios.rows,
        cambiosLote: cambiosLote.rows
    };
}

// Busqueda ligera para el celular (/dueno): "Buscar venta" por folio, cliente
// o dia. /historial devuelve TODAS las ventas del negocio sin paginar, no
// sirve para buscar desde un telefono. Debe registrarse antes de
// /ventas/:id, o Express toma "buscar" como si fuera un id.
app.get("/ventas/buscar", requerirAccesoNegocio, async (req, res) => {
    try {
        const negocio = await negocioActual(req);
        await asegurarColumnasHistorialVentas(pool);

        const texto = String(req.query.q || "").trim().slice(0, 60);
        const dia = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.dia || "")) ? String(req.query.dia) : null;
        const limite = Math.min(Math.max(Number(req.query.limite) || 30, 1), 100);

        const condiciones = ["negocio_id = $1"];
        const parametros = [negocio.id];

        if (texto) {
            parametros.push(`%${texto}%`);
            condiciones.push(`(folio ILIKE $${parametros.length} OR COALESCE(cliente_nombre, '') ILIKE $${parametros.length})`);
        }

        if (dia) {
            parametros.push(dia);
            condiciones.push(`fecha::date = $${parametros.length}::date`);
        }

        parametros.push(limite);

        const resultado = await pool.query(
            `
            SELECT id, folio, fecha, total, metodo_pago, estado, cliente_nombre, codigo_publico
            FROM public.historial_ventas
            WHERE ${condiciones.join(" AND ")}
            ORDER BY fecha DESC, id DESC
            LIMIT $${parametros.length}
            `,
            parametros
        );

        res.json({ ok: true, ventas: resultado.rows });
    } catch (error) {
        responderError(res, error);
    }
});

app.get("/ventas/:id", requerirAccesoNegocio, async (req, res) => {
    try {
        const negocio = await negocioActual(req);
        const venta = await obtenerDetalleVenta(pool, negocio.id, "id", Number(req.params.id));

        if (!venta) {
            res.status(404).json({ ok: false, error: "Venta no encontrada" });
            return;
        }

        res.json({ ok: true, venta });
    } catch (error) {
        responderError(res, error);
    }
});

app.get("/ventas/folio/:folio", requerirAccesoNegocio, async (req, res) => {
    try {
        const negocio = await negocioActual(req);
        const venta = await obtenerDetalleVenta(pool, negocio.id, "folio", String(req.params.folio || ""));

        if (!venta) {
            res.status(404).json({ ok: false, error: "Venta no encontrada" });
            return;
        }

        res.json({ ok: true, venta });
    } catch (error) {
        responderError(res, error);
    }
});

// Cambia un producto de una venta ya hecha por otro -- regresa el
// stock del producto devuelto, descuenta el del nuevo, y deja un
// registro de auditoria (cambios_producto) con la diferencia de
// precio. El ticket (historial_ventas.productos/total) se actualiza
// para reflejar la composicion final de la venta -- decision tomada
// con el usuario, para que "Buscar ticket" siempre muestre el estado
// actual, no el original congelado.
app.post("/ventas/:id/cambios", requerirAccesoNegocio, async (req, res) => {
    const client = await pool.connect();

    try {
        const negocio = await negocioActual(req);
        const historialId = Number(req.params.id);

        const {
            productoDevueltoId,
            cantidadDevuelta,
            productoNuevoId,
            cantidadNueva,
            usuarioNombre,
            adminPin
        } = req.body;

        const idDevuelto = Number(productoDevueltoId);
        const cantDevuelta = Number(cantidadDevuelta);

        // productoNuevoId/cantidadNueva son opcionales: sin ellos es una
        // devolucion sin reemplazo (el cliente ya no se lleva nada a
        // cambio, solo se le regresa el dinero o se le reduce el cargo a
        // credito) en vez de un cambio de un producto por otro.
        const haySustituto = productoNuevoId !== undefined && productoNuevoId !== null;
        const idNuevo = haySustituto ? Number(productoNuevoId) : null;
        const cantNueva = haySustituto ? Number(cantidadNueva) : null;

        if (!Number.isInteger(idDevuelto) || !(cantDevuelta > 0) || (haySustituto && !(Number.isInteger(idNuevo) && cantNueva > 0))) {
            res.status(400).json({ ok: false, error: "Datos de cambio incompletos" });
            return;
        }

        await client.query("BEGIN");

        const ventaRow = await client.query(
            `SELECT id, folio, total, productos FROM public.historial_ventas WHERE id = $1 AND negocio_id = $2`,
            [historialId, negocio.id]
        );

        if (!ventaRow.rows.length) {
            await client.query("ROLLBACK");
            res.status(404).json({ ok: false, error: "Venta no encontrada" });
            return;
        }

        const venta = ventaRow.rows[0];

        // Si esta venta es una compra a credito (ligada via historial_id),
        // cambiar el producto tambien cambia lo que el cliente debe --
        // se exige el PIN de un administrador antes de tocar nada, mismo
        // criterio ya usado en el ajuste de importe de nota.
        const creditoLigado = await client.query(
            `SELECT id, cliente_id, monto FROM public.movimientos_credito WHERE historial_id = $1 FOR UPDATE`,
            [historialId]
        );

        if (creditoLigado.rows.length) {
            const admin = await validarPinAdministrador(client, negocio.id, adminPin);
            if (!admin) {
                await client.query("ROLLBACK");
                res.status(400).json({ ok: false, error: "PIN de administrador invalido para editar esta compra" });
                return;
            }

            await registrarBitacora(client, negocio.id, Number(req.headers["x-empleado-id"]) || null, "compra_credito_editada", {
                historialId,
                folio: venta.folio,
                idDevuelto,
                idNuevo,
                adminId: admin.id,
                adminNombre: admin.usuario
            });
        }

        const productosVenta = Array.isArray(venta.productos) ? venta.productos : [];
        const lineaDevuelta = productosVenta.find(item => Number(item?.id) === idDevuelto);

        if (!lineaDevuelta) {
            await client.query("ROLLBACK");
            res.status(400).json({ ok: false, error: "Ese producto no forma parte de esta venta" });
            return;
        }

        const devuelto = await client.query(
            `SELECT id, nombre, stock, admite_cambios FROM public.productos WHERE id = $1 AND negocio_id = $2 FOR UPDATE`,
            [idDevuelto, negocio.id]
        );

        if (!devuelto.rows.length) {
            await client.query("ROLLBACK");
            res.status(404).json({ ok: false, error: "Producto devuelto no encontrado" });
            return;
        }

        if (devuelto.rows[0].admite_cambios === false) {
            await client.query("ROLLBACK");
            res.status(400).json({ ok: false, error: "Este producto no admite cambios" });
            return;
        }

        // Sin sustituto (soloQuitar): nunca se busca ni se descuenta stock
        // de "producto nuevo" -- no existe.
        let nuevo = { rows: [] };
        if (haySustituto) {
            nuevo = await client.query(
                `SELECT id, nombre, stock, precio FROM public.productos WHERE id = $1 AND negocio_id = $2 FOR UPDATE`,
                [idNuevo, negocio.id]
            );

            if (!nuevo.rows.length) {
                await client.query("ROLLBACK");
                res.status(404).json({ ok: false, error: "Producto nuevo no encontrado" });
                return;
            }

            if (Number(nuevo.rows[0].stock) < cantNueva) {
                await client.query("ROLLBACK");
                res.status(400).json({ ok: false, error: "No hay suficiente stock del producto nuevo" });
                return;
            }
        }

        const precioDevuelto = Number(lineaDevuelta.precio || 0);
        const precioNuevo = haySustituto ? Number(nuevo.rows[0].precio || 0) : 0;
        const diferencia = Number((((haySustituto ? precioNuevo * cantNueva : 0)) - (precioDevuelto * cantDevuelta)).toFixed(2));

        await moverStockDecimal(client, negocio.id, idDevuelto, cantDevuelta);

        if (haySustituto) {
            await moverStockDecimal(client, negocio.id, idNuevo, -cantNueva);
        }

        const restanteDevuelto = Number(lineaDevuelta.cantidad || 0) - cantDevuelta;
        let productosActualizados = productosVenta.filter(item => Number(item?.id) !== idDevuelto);

        if (restanteDevuelto > 0) {
            productosActualizados.push({
                ...lineaDevuelta,
                cantidad: restanteDevuelto,
                importe: Number((precioDevuelto * restanteDevuelto).toFixed(2))
            });
        }

        if (haySustituto) {
            const lineaNuevaExistente = productosActualizados.find(item => Number(item?.id) === idNuevo);

            if (lineaNuevaExistente) {
                lineaNuevaExistente.cantidad = Number(lineaNuevaExistente.cantidad || 0) + cantNueva;
                lineaNuevaExistente.importe = Number((precioNuevo * lineaNuevaExistente.cantidad).toFixed(2));
            } else {
                productosActualizados.push({
                    id: idNuevo,
                    nombre: nuevo.rows[0].nombre,
                    cantidad: cantNueva,
                    precio: precioNuevo,
                    importe: Number((precioNuevo * cantNueva).toFixed(2)),
                    unidadVenta: lineaDevuelta.unidadVenta || "pieza"
                });
            }
        }

        await client.query(
            `UPDATE public.historial_ventas SET productos = $1, total = total + $2 WHERE id = $3`,
            [JSON.stringify(productosActualizados), diferencia, historialId]
        );

        if (creditoLigado.rows.length) {
            const credito = creditoLigado.rows[0];
            await client.query(
                `UPDATE public.movimientos_credito SET monto = monto + $1 WHERE id = $2`,
                [diferencia, credito.id]
            );
            await marcarVentasLiquidadasCliente(client, negocio.id, credito.cliente_id);
        }

        const cambioInsertado = await client.query(
            `
            INSERT INTO public.cambios_producto
            (negocio_id, historial_id, folio, producto_devuelto_id, producto_devuelto_nombre, cantidad_devuelta, precio_devuelto, producto_nuevo_id, producto_nuevo_nombre, cantidad_nueva, precio_nuevo, diferencia, usuario_nombre)
            VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
            RETURNING *
            `,
            [
                negocio.id,
                historialId,
                venta.folio,
                idDevuelto,
                devuelto.rows[0].nombre,
                cantDevuelta,
                precioDevuelto,
                idNuevo,
                haySustituto ? nuevo.rows[0].nombre : null,
                haySustituto ? cantNueva : null,
                haySustituto ? precioNuevo : null,
                diferencia,
                usuarioNombre || ""
            ]
        );

        await client.query("COMMIT");

        res.json({ ok: true, cambio: cambioInsertado.rows[0], diferencia, folio: venta.folio });
    } catch (error) {
        await client.query("ROLLBACK");
        responderError(res, error);
    } finally {
        client.release();
    }
});

// Cambio / devolucion de VARIOS productos en un solo paso (pantalla "Cambios y devoluciones").
// A diferencia de /cambios (uno por uno): todo ocurre en una transaccion, se queda un solo
// registro (cambios_venta) y la diferencia de dinero entra o sale de la CAJA DE HOY
// (movimientos_caja del turno abierto), no del turno en que se hizo la venta original.
// En ventas a credito no se mueve caja: la diferencia se suma o resta a la deuda (PIN de admin).
const METODOS_CAMBIO = ["efectivo", "tarjeta", "transferencia"];

let cambiosVentaListo = false;

async function asegurarCambiosVenta(client) {
    if (cambiosVentaListo) return;
    await client.query(`
        CREATE TABLE IF NOT EXISTS public.cambios_venta (
            id SERIAL PRIMARY KEY,
            negocio_id INTEGER NOT NULL REFERENCES public.negocios(id) ON DELETE CASCADE,
            historial_id INTEGER NOT NULL REFERENCES public.historial_ventas(id) ON DELETE CASCADE,
            folio TEXT NOT NULL,
            devueltos JSONB NOT NULL DEFAULT '[]',
            nuevos JSONB NOT NULL DEFAULT '[]',
            diferencia NUMERIC(12,2) NOT NULL DEFAULT 0,
            metodo_pago TEXT NOT NULL DEFAULT 'efectivo',
            turno_id INTEGER,
            usuario_nombre TEXT NOT NULL DEFAULT '',
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
    `);
    await client.query(`CREATE INDEX IF NOT EXISTS idx_cambios_venta_historial ON public.cambios_venta (historial_id, created_at DESC)`);
    cambiosVentaListo = true;
}

function juntarLineasCambio(lista) {
    const porId = new Map();
    for (const item of Array.isArray(lista) ? lista : []) {
        const id = Number(item?.productoId);
        const cantidad = Number(item?.cantidad);
        if (!Number.isInteger(id) || !(cantidad > 0)) return null;
        porId.set(id, (porId.get(id) || 0) + cantidad);
    }
    return [...porId.entries()].map(([id, cantidad]) => ({ id, cantidad })).sort((a, b) => a.id - b.id);
}

app.post("/ventas/:id/cambio-lote", requerirAccesoNegocio, async (req, res) => {
    const client = await pool.connect();

    try {
        const negocio = await negocioActual(req);
        const historialId = Number(req.params.id);
        const { usuarioNombre, adminPin } = req.body;
        const metodo = String(req.body.metodoPago || "efectivo").toLowerCase();
        const devueltos = juntarLineasCambio(req.body.devueltos);
        const nuevos = juntarLineasCambio(req.body.nuevos || []);

        if (!Number.isInteger(historialId) || !devueltos || !devueltos.length || !nuevos) {
            res.status(400).json({ ok: false, error: "Elige al menos un producto que regresa y revisa las cantidades" });
            return;
        }

        if (!METODOS_CAMBIO.includes(metodo)) {
            res.status(400).json({ ok: false, error: "Metodo de pago no valido" });
            return;
        }

        if (nuevos.some(n => devueltos.some(d => d.id === n.id))) {
            res.status(400).json({ ok: false, error: "No puedes cambiar un producto por el mismo" });
            return;
        }

        await asegurarCambiosVenta(client);
        await client.query("BEGIN");

        const ventaRow = await client.query(
            `SELECT id, folio, total, productos, estado FROM public.historial_ventas WHERE id = $1 AND negocio_id = $2 FOR UPDATE`,
            [historialId, negocio.id]
        );

        if (!ventaRow.rows.length) {
            await client.query("ROLLBACK");
            res.status(404).json({ ok: false, error: "Venta no encontrada" });
            return;
        }

        const venta = ventaRow.rows[0];

        if (venta.estado === "cancelada") {
            await client.query("ROLLBACK");
            res.status(400).json({ ok: false, error: "Esta venta esta cancelada, ya no se puede cambiar" });
            return;
        }

        const creditoLigado = await client.query(
            `SELECT id, cliente_id FROM public.movimientos_credito WHERE historial_id = $1 FOR UPDATE`,
            [historialId]
        );
        const esCredito = creditoLigado.rows.length > 0;
        let admin = null;

        if (esCredito) {
            admin = await validarPinAdministrador(client, negocio.id, adminPin);
            if (!admin) {
                await client.query("ROLLBACK");
                res.status(400).json({ ok: false, error: "PIN de administrador invalido para editar esta compra" });
                return;
            }
        }

        const productosVenta = Array.isArray(venta.productos) ? venta.productos : [];
        const idsLock = [...new Set([...devueltos.map(d => d.id), ...nuevos.map(n => n.id)])].sort((a, b) => a - b);
        const filas = await client.query(
            `SELECT id, nombre, stock, stock_resto, precio, unidad_venta, admite_cambios FROM public.productos WHERE negocio_id = $1 AND id = ANY($2) ORDER BY id FOR UPDATE`,
            [negocio.id, idsLock]
        );
        const porId = new Map(filas.rows.map(f => [Number(f.id), f]));

        let totalDevuelto = 0;
        let totalNuevo = 0;
        const detalleDevueltos = [];
        const detalleNuevos = [];

        for (const d of devueltos) {
            const linea = productosVenta.find(item => Number(item?.id) === d.id);
            const fila = porId.get(d.id);
            if (!linea || !fila) {
                await client.query("ROLLBACK");
                res.status(400).json({ ok: false, error: "Uno de los productos no forma parte de esta venta" });
                return;
            }
            if (fila.admite_cambios === false) {
                await client.query("ROLLBACK");
                res.status(400).json({ ok: false, error: `"${fila.nombre}" no admite cambios` });
                return;
            }
            if (d.cantidad > Number(linea.cantidad || 0) + 0.0005) {
                await client.query("ROLLBACK");
                res.status(400).json({ ok: false, error: `Solo se vendieron ${Number(linea.cantidad)} de "${fila.nombre}"` });
                return;
            }
            const precio = Number(linea.precio || 0);
            totalDevuelto += precio * d.cantidad;
            detalleDevueltos.push({ id: d.id, nombre: fila.nombre, cantidad: d.cantidad, precio, modoVenta: linea.modoVenta === "pieza" ? "pieza" : "bolsa", unidadVenta: linea.unidadVenta || fila.unidad_venta || "pieza" });
        }

        for (const n of nuevos) {
            const fila = porId.get(n.id);
            if (!fila) {
                await client.query("ROLLBACK");
                res.status(404).json({ ok: false, error: "Un producto nuevo no se encontro" });
                return;
            }
            const existencia = Number(fila.stock) + Number(fila.stock_resto || 0);
            if (existencia + 0.0005 < n.cantidad) {
                await client.query("ROLLBACK");
                res.status(400).json({ ok: false, error: `No hay suficiente stock de "${fila.nombre}" (quedan ${Number(existencia.toFixed(3))} ${fila.unidad_venta || "pieza"})` });
                return;
            }
            const precio = Number(fila.precio || 0);
            totalNuevo += precio * n.cantidad;
            detalleNuevos.push({ id: n.id, nombre: fila.nombre, cantidad: n.cantidad, precio, unidadVenta: fila.unidad_venta || "pieza" });
        }

        const diferencia = Number((totalNuevo - totalDevuelto).toFixed(2));

        // Con dinero de por medio (no credito) la caja de hoy tiene que estar abierta.
        let turno = null;
        if (!esCredito && diferencia !== 0) {
            turno = await turnoActivoVenta(client, negocio.id, Number(req.headers["x-empleado-id"]) || null);
            if (!turno) {
                await client.query("ROLLBACK");
                res.status(400).json({ ok: false, error: "Abre tu caja de hoy antes de cobrar o devolver dinero de un cambio." });
                return;
            }
        }

        // Igual que cancelar/vender: una linea vendida por pieza suelta regresa a las piezas sueltas, no a las bolsas.
        for (const d of detalleDevueltos) await restaurarStockVentaProducto(client, negocio.id, { id: d.id, cantidad: d.cantidad, modoVenta: d.modoVenta });
        for (const n of detalleNuevos) await descontarStockVentaProducto(client, negocio.id, { id: n.id, cantidad: n.cantidad, modoVenta: "bolsa" });

        let productosActualizados = productosVenta.map(item => ({ ...item }));

        for (const d of detalleDevueltos) {
            const linea = productosActualizados.find(item => Number(item?.id) === d.id);
            const resto = Number((Number(linea.cantidad || 0) - d.cantidad).toFixed(3));
            if (resto > 0.0005) {
                linea.cantidad = resto;
                linea.importe = Number((Number(linea.precio || 0) * resto).toFixed(2));
            } else {
                productosActualizados = productosActualizados.filter(item => item !== linea);
            }
        }

        for (const n of detalleNuevos) {
            const existente = productosActualizados.find(item => Number(item?.id) === n.id);
            if (existente) {
                existente.cantidad = Number(existente.cantidad || 0) + n.cantidad;
                existente.importe = Number((n.precio * existente.cantidad).toFixed(2));
            } else {
                productosActualizados.push({
                    id: n.id,
                    nombre: n.nombre,
                    cantidad: n.cantidad,
                    precio: n.precio,
                    importe: Number((n.precio * n.cantidad).toFixed(2)),
                    unidadVenta: n.unidadVenta,
                    modoVenta: "bolsa"
                });
            }
        }

        await client.query(
            `UPDATE public.historial_ventas SET productos = $1, total = total + $2 WHERE id = $3`,
            [JSON.stringify(productosActualizados), diferencia, historialId]
        );

        if (esCredito) {
            const credito = creditoLigado.rows[0];
            await client.query(`UPDATE public.movimientos_credito SET monto = monto + $1 WHERE id = $2`, [diferencia, credito.id]);
            await marcarVentasLiquidadasCliente(client, negocio.id, credito.cliente_id);
            await registrarBitacora(client, negocio.id, Number(req.headers["x-empleado-id"]) || null, "compra_credito_editada", {
                historialId, folio: venta.folio, adminId: admin.id, adminNombre: admin.usuario, diferencia
            });
        } else if (turno && diferencia !== 0) {
            await client.query(
                `INSERT INTO public.movimientos_caja (negocio_id, turno_id, tipo, concepto, monto, metodo, referencia)
                 VALUES ($1,$2,$3,$4,$5,$6,$7)`,
                [
                    negocio.id,
                    turno.id,
                    diferencia > 0 ? "entrada" : "salida",
                    `${diferencia > 0 ? "Diferencia cobrada" : "Devolucion de dinero"} por cambio del ticket ${venta.folio}`,
                    Math.abs(diferencia),
                    metodo,
                    venta.folio
                ]
            );
        }

        const registro = await client.query(
            `INSERT INTO public.cambios_venta (negocio_id, historial_id, folio, devueltos, nuevos, diferencia, metodo_pago, turno_id, usuario_nombre)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
            [negocio.id, historialId, venta.folio, JSON.stringify(detalleDevueltos), JSON.stringify(detalleNuevos), diferencia, esCredito ? "credito" : metodo, turno?.id || null, usuarioNombre || ""]
        );

        await client.query("COMMIT");

        res.json({ ok: true, cambio: registro.rows[0], diferencia, folio: venta.folio, aCaja: Boolean(turno && diferencia !== 0), aCredito: esCredito });
    } catch (error) {
        await client.query("ROLLBACK").catch(() => {});
        responderError(res, error);
    } finally {
        client.release();
    }
});

// Cancela una venta completa: regresa el stock de cada linea, deja la
// venta marcada 'cancelada' (nunca se borra la fila ni se toca su
// idempotency_key -- un reintento tardio de sincronizacion offline de
// la venta original podria recrearla y volver a descontar stock si se
// borrara) y, si era a credito, retira el cargo del saldo del cliente.
// PIN de administrador siempre obligatorio (a diferencia de "Cambiar
// producto", que solo lo exige si hay credito de por medio) -- cancelar
// una venta en efectivo tambien revierte dinero real.
app.post("/ventas/:id/cancelar", requerirAccesoNegocio, async (req, res) => {
    const client = await pool.connect();

    try {
        const negocio = await negocioActual(req);
        const historialId = Number(req.params.id);
        const { motivo, adminPin } = req.body;

        const motivoLimpio = String(motivo || "").trim();
        if (!motivoLimpio) {
            res.status(400).json({ ok: false, error: "Captura el motivo de la cancelacion" });
            return;
        }

        await client.query("BEGIN");

        const ventaRow = await client.query(
            `SELECT * FROM public.historial_ventas WHERE id = $1 AND negocio_id = $2 FOR UPDATE`,
            [historialId, negocio.id]
        );

        if (!ventaRow.rows.length) {
            await client.query("ROLLBACK");
            res.status(404).json({ ok: false, error: "Venta no encontrada" });
            return;
        }

        const venta = ventaRow.rows[0];

        if (venta.estado === "cancelada") {
            await client.query("ROLLBACK");
            res.status(400).json({ ok: false, error: "Esta venta ya esta cancelada" });
            return;
        }

        const creditoLigado = await client.query(
            `SELECT id, cliente_id FROM public.movimientos_credito WHERE historial_id = $1 FOR UPDATE`,
            [historialId]
        );

        const admin = await validarPinAdministrador(client, negocio.id, adminPin);
        if (!admin) {
            await client.query("ROLLBACK");
            res.status(400).json({ ok: false, error: "PIN de administrador invalido para cancelar esta venta" });
            return;
        }

        const productosVenta = Array.isArray(venta.productos) ? venta.productos : [];
        await restaurarInventarioPorProductos(client, negocio.id, productosVenta);

        await client.query(
            `UPDATE public.historial_ventas SET estado = 'cancelada' WHERE id = $1`,
            [historialId]
        );

        if (venta.venta_id) {
            await client.query(
                `UPDATE public.ventas SET estado = 'cancelada' WHERE id = $1 AND negocio_id = $2`,
                [venta.venta_id, negocio.id]
            );
        }

        const eraCredito = creditoLigado.rows.length > 0;

        if (eraCredito) {
            const clienteId = creditoLigado.rows[0].cliente_id;
            await client.query(
                `DELETE FROM public.movimientos_credito WHERE historial_id = $1`,
                [historialId]
            );
            await marcarVentasLiquidadasCliente(client, negocio.id, clienteId);
        }

        // Monedero: lo gastado en esta venta se regresa y lo ganado se quita.
        if (await monedero.asegurarTabla(pool).then(() => true, () => false)) {
            await monedero.revertirVenta(client, negocio.id, historialId);
        }

        const empleadoId = Number(req.headers["x-empleado-id"]) || null;
        await registrarBitacora(client, negocio.id, empleadoId, "venta_cancelada", {
            historialId,
            folio: venta.folio,
            total: venta.total,
            motivo: motivoLimpio,
            eraCredito,
            adminId: admin.id,
            adminNombre: admin.usuario
        });

        await client.query("COMMIT");

        res.json({ ok: true, folio: venta.folio });
    } catch (error) {
        await client.query("ROLLBACK");
        responderError(res, error);
    } finally {
        client.release();
    }
});

// Cambiar la forma de pago de una venta ya cobrada (se equivoco al elegir: cobro con tarjeta y se anoto como efectivo).
// Solo entre efectivo, tarjeta y transferencia, con la venta pagada por UN solo metodo, y solo mientras el turno de
// caja de esa venta siga abierto (si ya hubo corte, las cifras cerradas no se tocan). Pide motivo y PIN de administrador
// y deja la bitacora con lo que habia antes. No se permite en ventas a credito, mixtas, con monedero o ya facturadas.
const METODOS_CAMBIABLES = ["efectivo", "tarjeta", "transferencia"];

app.post("/ventas/:id/cambiar-metodo-pago", requerirAccesoNegocio, async (req, res) => {
    const client = await pool.connect();

    try {
        const negocio = await negocioActual(req);
        const historialId = Number(req.params.id);
        const nuevoMetodo = String(req.body.metodoPago || "").toLowerCase();
        const motivo = String(req.body.motivo || "").trim();

        if (!METODOS_CAMBIABLES.includes(nuevoMetodo)) {
            res.status(400).json({ ok: false, error: "Elige efectivo, tarjeta o transferencia." });
            return;
        }

        if (!motivo) {
            res.status(400).json({ ok: false, error: "Captura el motivo del cambio." });
            return;
        }

        await client.query("BEGIN");

        const ventaRow = await client.query(
            `SELECT * FROM public.historial_ventas WHERE id = $1 AND negocio_id = $2 FOR UPDATE`,
            [historialId, negocio.id]
        );

        if (!ventaRow.rows.length) {
            await client.query("ROLLBACK");
            res.status(404).json({ ok: false, error: "Venta no encontrada" });
            return;
        }

        const venta = ventaRow.rows[0];
        const rechazar = async mensaje => {
            await client.query("ROLLBACK");
            res.status(400).json({ ok: false, error: mensaje });
        };

        if (venta.estado !== "completada") return rechazar("Solo se puede cambiar la forma de pago de una venta cobrada.");

        const pagos = {
            efectivo: Number(venta.pago_efectivo || 0),
            tarjeta: Number(venta.pago_tarjeta || 0),
            transferencia: Number(venta.pago_transferencia || 0),
            credito: Number(venta.pago_credito || 0)
        };
        const monederoUsado = Number((venta.pagos_json || {}).monedero || 0);
        const creditoLigado = await client.query(`SELECT 1 FROM public.movimientos_credito WHERE historial_id = $1 LIMIT 1`, [historialId]);

        if (pagos.credito > 0 || creditoLigado.rows.length || venta.metodo_pago === "credito") {
            return rechazar("Una venta a credito no se puede cambiar aqui. Cancela la venta y cobrala de nuevo.");
        }
        if (monederoUsado > 0) return rechazar("Esta venta uso el monedero. Cancela la venta y cobrala de nuevo.");

        const usados = ["efectivo", "tarjeta", "transferencia"].filter(m => pagos[m] > 0);
        if (usados.length > 1) return rechazar("Esta venta se pago con varios metodos. Cancela la venta y cobrala de nuevo.");

        const metodoActual = usados[0] || String(venta.metodo_pago || "efectivo").toLowerCase();
        if (metodoActual === nuevoMetodo) return rechazar("La venta ya esta registrada con ese metodo de pago.");

        if (!venta.turno_id) return rechazar("Esta venta no pertenece a un turno de caja, no se puede cambiar.");

        const turno = await client.query(`SELECT estado FROM public.turnos_caja WHERE id = $1 AND negocio_id = $2`, [venta.turno_id, negocio.id]);
        if (!turno.rows.length || turno.rows[0].estado !== "abierto") {
            return rechazar("El turno de caja de esta venta ya tiene corte. Ya no se puede cambiar su forma de pago.");
        }

        const hayTablaFacturas = (await client.query("SELECT to_regclass('public.facturas_cfdi') AS t")).rows[0].t;
        const factura = hayTablaFacturas
            ? await client.query(
                `SELECT 1 FROM public.facturas_cfdi WHERE historial_venta_id = $1 AND negocio_id = $2 AND estado <> 'cancelada' LIMIT 1`,
                [historialId, negocio.id]
            )
            : { rows: [] };
        if (factura.rows.length) return rechazar("Esta venta ya tiene una factura. Cancela la factura primero.");

        const admin = await validarPinAdministrador(client, negocio.id, req.body.adminPin);
        if (!admin) return rechazar("PIN de administrador invalido para cambiar la forma de pago");

        const total = Number(venta.total || 0);
        await client.query(
            `UPDATE public.historial_ventas
             SET metodo_pago = $2, pago_efectivo = $3, pago_tarjeta = $4, pago_transferencia = $5, pago_credito = 0,
                 pago_recibido = $6, cambio = 0, pagos_json = $7::jsonb
             WHERE id = $1`,
            [
                historialId,
                nuevoMetodo,
                nuevoMetodo === "efectivo" ? total : 0,
                nuevoMetodo === "tarjeta" ? total : 0,
                nuevoMetodo === "transferencia" ? total : 0,
                total,
                JSON.stringify({ [nuevoMetodo]: total })
            ]
        );

        const empleadoId = Number(req.headers["x-empleado-id"]) || null;
        await registrarBitacora(client, negocio.id, empleadoId, "venta_metodo_pago_cambiado", {
            historialId,
            folio: venta.folio,
            total,
            metodoAnterior: metodoActual,
            metodoNuevo: nuevoMetodo,
            recibidoAnterior: Number(venta.pago_recibido || 0),
            cambioAnterior: Number(venta.cambio || 0),
            motivo,
            adminId: admin.id,
            adminNombre: admin.usuario
        });

        await client.query("COMMIT");

        res.json({ ok: true, folio: venta.folio, metodoAnterior: metodoActual, metodoNuevo: nuevoMetodo });
    } catch (error) {
        await client.query("ROLLBACK").catch(() => {});
        responderError(res, error);
    } finally {
        client.release();
    }
});

app.post("/ventas/:id/comprobantes", requerirAccesoNegocio, async (req, res) => {
    const client = await pool.connect();

    try {
        const negocio = await negocioActual(req);
        const historialId = Number(req.params.id);
        const {
            tipo,
            clienteNombre,
            obra,
            observaciones,
            totalMostrado,
            motivoAjuste,
            adminPin,
            usuarioAutoriza,
            creadoPor
        } = req.body || {};

        await asegurarColumnasHistorialVentas(client);
        await client.query("BEGIN");

        const venta = await obtenerDetalleVenta(client, negocio.id, "id", historialId);
        if (!venta) {
            throw new Error("Venta no encontrada");
        }

        const original = Number(venta.total || 0);
        const mostrado = Number.isFinite(Number(totalMostrado))
            ? Number(totalMostrado)
            : original;
        const requiereAutorizacion = Math.abs(mostrado - original) >= 0.01;
        let admin = null;

        if (requiereAutorizacion) {
            admin = await validarPinAdministrador(client, negocio.id, adminPin);
            if (!admin) {
                throw new Error("PIN de administrador invalido para ajustar la nota");
            }
            if (!String(motivoAjuste || "").trim()) {
                throw new Error("Captura el motivo del ajuste");
            }

            await registrarBitacora(client, negocio.id, Number(req.headers["x-empleado-id"]) || null, "nota_venta_ajustada", {
                historialId,
                folio: venta.folio,
                totalOriginal: original,
                totalMostrado: mostrado,
                motivo: String(motivoAjuste).trim(),
                adminId: admin.id,
                adminNombre: admin.usuario
            });
        }

        const comprobante = await client.query(
            `
            INSERT INTO public.comprobantes_venta
                (negocio_id, venta_id, historial_id, folio, tipo, cliente_nombre, obra, observaciones, subtotal_original, total_original, total_mostrado, motivo_ajuste, autorizado_por, creado_por)
            VALUES
                ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
            RETURNING *
            `,
            [
                negocio.id,
                venta.venta_id || null,
                venta.id,
                venta.folio || `V-${String(venta.id).padStart(6, "0")}`,
                tipo || "nota",
                limpiarTexto(clienteNombre || venta.cliente_nombre || "Publico general", 180),
                limpiarTexto(obra, 180) || null,
                limpiarTexto(observaciones, 500) || null,
                Number(venta.subtotal || venta.total || 0),
                original,
                mostrado,
                requiereAutorizacion ? limpiarTexto(motivoAjuste, 500) : null,
                admin?.usuario || limpiarTexto(usuarioAutoriza, 120) || null,
                limpiarTexto(creadoPor, 120) || null
            ]
        );

        let bitacora = null;
        if (requiereAutorizacion) {
            const bit = await client.query(
                `
                INSERT INTO public.bitacora_comprobantes
                    (negocio_id, comprobante_id, historial_id, folio, usuario_autorizo, total_original, total_mostrado, motivo)
                VALUES
                    ($1,$2,$3,$4,$5,$6,$7,$8)
                RETURNING *
                `,
                [
                    negocio.id,
                    comprobante.rows[0].id,
                    venta.id,
                    venta.folio || comprobante.rows[0].folio,
                    admin?.usuario || limpiarTexto(usuarioAutoriza, 120) || "Administrador",
                    original,
                    mostrado,
                    limpiarTexto(motivoAjuste, 500)
                ]
            );
            bitacora = bit.rows[0];
        }

        await client.query("COMMIT");

        res.status(201).json({
            ok: true,
            comprobante: comprobante.rows[0],
            bitacora
        });
    } catch (error) {
        await client.query("ROLLBACK").catch(() => {});
        responderError(res, error);
    } finally {
        client.release();
    }
});

app.get("/creditos", requerirAccesoNegocio, requerirPermiso(PERMISOS.VER_CREDITO), async (req, res) => {
    try {
        const negocio = await negocioActual(req);
        const clientes = await pool.query(`
            SELECT
                c.id,
                c.nombre,
                c.telefono,
                c.limite_credito,
                c.fecha_vencimiento,
                c.nivel_precio_preferido,
                c.created_at,
                COALESCE(
                    SUM(
                        CASE
                            WHEN m.tipo = 'venta' THEN m.monto
                            WHEN m.tipo = 'abono' THEN -m.monto
                            ELSE 0
                        END
                    ),
                    0
                ) AS saldo,
                MAX(m.fecha) AS ultimo_movimiento
            FROM public.clientes_credito c
            LEFT JOIN public.movimientos_credito m
                ON m.cliente_id = c.id
                AND m.negocio_id = c.negocio_id
            WHERE c.activo = true
            AND c.negocio_id = $1
            AND c.es_visitante_sitio = false
            GROUP BY c.id
            ORDER BY saldo DESC, c.nombre ASC
        `, [negocio.id]);

        const total = clientes.rows.reduce(
            (suma, cliente) =>
                suma + Number(cliente.saldo),
            0
        );

        const movimientosTodos = await pool.query(`
            SELECT cliente_id, tipo, monto, fecha, fecha_vencimiento
            FROM public.movimientos_credito
            WHERE negocio_id = $1
            ORDER BY cliente_id, fecha ASC, id ASC
        `, [negocio.id]);

        const movimientosPorCliente = new Map();
        for (const mov of movimientosTodos.rows) {
            if (!movimientosPorCliente.has(mov.cliente_id)) {
                movimientosPorCliente.set(mov.cliente_id, []);
            }
            movimientosPorCliente.get(mov.cliente_id).push(mov);
        }

        const filasConAntiguedad = clientes.rows.map(cliente => {
            const aging = calcularAntiguedadCredito(movimientosPorCliente.get(cliente.id) || []);
            return {
                ...cliente,
                vencido: aging.vencido,
                totalVencido: aging.totalVencido,
                diasVencidoMax: aging.diasVencidoMax
            };
        });

        const vencidos = filasConAntiguedad.filter(cliente => cliente.vencido);

        const pagosMes = await pool.query(`
            SELECT COALESCE(SUM(m.monto), 0) AS total
            FROM public.movimientos_credito m
            WHERE m.negocio_id = $1
            AND m.tipo = 'abono'
            AND date_trunc('month', m.fecha) = date_trunc('month', CURRENT_DATE)
        `, [negocio.id]);

        res.json({
            clientes: filasConAntiguedad,
            total,
            clientesConAdeudo:
                filasConAntiguedad.filter(
                    cliente => Number(cliente.saldo) > 0
                ).length,
            clientesVencidos: vencidos.length,
            totalVencido: vencidos.reduce((suma, cliente) => suma + cliente.totalVencido, 0),
            pagosEsteMes: Number(pagosMes.rows[0].total)
        });
    } catch (error) {
        responderError(res, error);
    }
});

app.get("/creditos/clientes/:id", requerirAccesoNegocio, requerirPermiso(PERMISOS.VER_CREDITO), async (req, res) => {
    const { id } = req.params;

    try {
        const negocio = await negocioActual(req);
        const cliente = await pool.query(`
            SELECT
                c.id, c.negocio_id, c.nombre, c.telefono, c.limite_credito, c.activo,
                c.created_at, c.fecha_vencimiento, c.nivel_precio_preferido,
                c.dias_credito, c.acuerdo_vigente_id, c.suspendido,
                (c.codigo_acceso_hash IS NOT NULL) AS "codigoAccesoActivo",
                COALESCE(
                    SUM(
                        CASE
                            WHEN m.tipo = 'venta' THEN m.monto
                            WHEN m.tipo = 'abono' THEN -m.monto
                            ELSE 0
                        END
                    ),
                    0
                ) AS saldo
            FROM public.clientes_credito c
            LEFT JOIN public.movimientos_credito m
                ON m.cliente_id = c.id
                AND m.negocio_id = c.negocio_id
            WHERE c.id = $1
            AND c.negocio_id = $2
            GROUP BY c.id
        `, [id, negocio.id]);

        if (cliente.rows.length === 0) {
            res.status(404).json({
                error: "Cliente no encontrado"
            });
            return;
        }

        const movimientos = await pool.query(`
            SELECT *
            FROM public.movimientos_credito
            WHERE cliente_id = $1
            AND negocio_id = $2
            ORDER BY fecha ASC, id ASC
        `, [id, negocio.id]);

        const aging = calcularAntiguedadCredito(movimientos.rows);
        const historialComercial = calcularHistorialComercial(movimientos.rows, cliente.rows[0].created_at);

        // Tri-estado del Acuerdo de Credito (ver acuerdo-credito.js):
        // sin ninguna fila en acuerdos_credito = cliente de antes de
        // esta capa, sigue funcionando pero sin acuerdo digital. Con
        // una fila pendiente_aceptacion = recien dado de alta o con un
        // cambio de condiciones esperando que el cliente decida.
        const acuerdos = await pool.query(
            `SELECT id, version, estado, limite_credito, dias_credito, token_aceptacion_hash, token_aceptacion_expira_at, token_aceptacion_usado_at
             FROM public.acuerdos_credito WHERE cliente_credito_id = $1 ORDER BY version DESC`,
            [id]
        );
        const acuerdoPendiente = acuerdos.rows.find(a => a.estado === "pendiente_aceptacion") || null;
        const tieneAlgunAcuerdo = acuerdos.rows.length > 0;
        const acuerdoExigido = await acuerdoCredito.exigirAceptacionAcuerdo(pool, negocio.id);

        res.json({
            cliente: {
                ...cliente.rows[0],
                vencido: aging.vencido,
                totalVencido: aging.totalVencido
            },
            movimientos: movimientos.rows,
            aging,
            historialComercial,
            acuerdo: {
                tieneAlgunAcuerdo,
                exigido: acuerdoExigido,
                pendiente: acuerdoPendiente ? {
                    id: acuerdoPendiente.id,
                    version: acuerdoPendiente.version,
                    limiteCredito: Number(acuerdoPendiente.limite_credito),
                    diasCredito: acuerdoPendiente.dias_credito,
                    tieneTokenVigente: Boolean(acuerdoPendiente.token_aceptacion_hash) && !acuerdoPendiente.token_aceptacion_usado_at && new Date(acuerdoPendiente.token_aceptacion_expira_at) > new Date()
                } : null
            }
        });
    } catch (error) {
        responderError(res, error);
    }
});

// El PDF vive congelado en acuerdos_credito.pdf_bytes desde que el
// cliente acepto (§6i) -- esta ruta solo lo sirve tal cual, nunca lo
// vuelve a generar. Si el vigente es de antes de esta funcion (o de
// un cliente que nunca acepto, §6g), simplemente no hay nada que
// mandar.
app.get("/creditos/clientes/:id/acuerdo/pdf", requerirAccesoNegocio, requerirPermiso(PERMISOS.VER_CREDITO), async (req, res) => {
    const { id } = req.params;
    try {
        const negocio = await negocioActual(req);
        const fila = await pool.query(
            `SELECT a.pdf_bytes, a.version FROM public.clientes_credito c
             JOIN public.acuerdos_credito a ON a.id = c.acuerdo_vigente_id
             WHERE c.id = $1 AND c.negocio_id = $2`,
            [id, negocio.id]
        );
        if (!fila.rows.length || !fila.rows[0].pdf_bytes) {
            res.status(404).json({ error: "Este cliente no tiene un PDF de acuerdo disponible." });
            return;
        }
        res.set("Content-Type", "application/pdf");
        res.set("Content-Disposition", `inline; filename="acuerdo-credito-v${fila.rows[0].version}.pdf"`);
        res.send(fila.rows[0].pdf_bytes);
    } catch (error) {
        responderError(res, error);
    }
});

// Portal de cliente final (Fase 6 del sitio web por negocio): el
// dueno genera un codigo de acceso y se lo comparte el mismo al
// cliente (de palabra, WhatsApp, impreso) -- nunca se envia por
// correo/SMS desde aqui. El codigo solo se regresa una vez, en texto
// plano, en la respuesta de esta ruta; nunca se puede volver a
// consultar despues.
app.post("/creditos/clientes/:id/codigo-acceso", requerirAccesoNegocio, async (req, res) => {
    const { id } = req.params;

    try {
        const negocio = await negocioActual(req);
        const cliente = await pool.query(
            `SELECT id, telefono FROM public.clientes_credito WHERE id = $1 AND negocio_id = $2`,
            [id, negocio.id]
        );

        if (cliente.rows.length === 0) {
            res.status(404).json({ error: "Cliente no encontrado" });
            return;
        }

        const telefono = (cliente.rows[0].telefono || "").trim();
        if (!telefono) {
            res.status(400).json({ error: "El cliente necesita telefono registrado para activar su portal" });
            return;
        }

        const duplicado = await pool.query(
            `SELECT id FROM public.clientes_credito
             WHERE negocio_id = $1 AND telefono = $2 AND id <> $3
             AND activo = true AND codigo_acceso_hash IS NOT NULL`,
            [negocio.id, telefono, id]
        );
        if (duplicado.rows.length > 0) {
            res.status(400).json({ error: "Ya existe otro cliente activo con este mismo telefono y portal activado -- corrige el telefono duplicado antes de continuar" });
            return;
        }

        const codigo = generarCodigoAccesoCliente();
        const codigoHash = hashPassword(codigo);

        await pool.query(
            `UPDATE public.clientes_credito
             SET codigo_acceso_hash = $1, codigo_acceso_generado_at = NOW()
             WHERE id = $2 AND negocio_id = $3`,
            [codigoHash, id, negocio.id]
        );
        await pool.query(
            `UPDATE public.sesiones_cliente_credito SET revocado_at = NOW()
             WHERE cliente_id = $1 AND revocado_at IS NULL`,
            [id]
        );

        res.json({ ok: true, codigo });
    } catch (error) {
        responderError(res, error);
    }
});

app.post("/creditos/clientes/:id/codigo-acceso/revocar", requerirAccesoNegocio, async (req, res) => {
    const { id } = req.params;

    try {
        const negocio = await negocioActual(req);
        const resultado = await pool.query(
            `UPDATE public.clientes_credito
             SET codigo_acceso_hash = NULL, codigo_acceso_generado_at = NULL
             WHERE id = $1 AND negocio_id = $2
             RETURNING id`,
            [id, negocio.id]
        );

        if (resultado.rows.length === 0) {
            res.status(404).json({ error: "Cliente no encontrado" });
            return;
        }

        await pool.query(
            `UPDATE public.sesiones_cliente_credito SET revocado_at = NOW()
             WHERE cliente_id = $1 AND revocado_at IS NULL`,
            [id]
        );

        res.json({ ok: true });
    } catch (error) {
        responderError(res, error);
    }
});

// Clientes de credito de antes de esta capa (§6g del diseno) nunca
// tuvieron un acuerdo digital -- este boton lo genera con sus
// condiciones ACTUALES, fechado hoy. No inventa un acuerdo retroactivo:
// es la version 1, generada ahora.
app.post("/creditos/clientes/:id/acuerdo", requerirAccesoNegocio, requerirPermiso(PERMISOS.GESTIONAR_CREDITO), async (req, res) => {
    const { id } = req.params;
    const empleadoIdCajero = Number(req.headers["x-empleado-id"]) || null;
    const client = await pool.connect();
    try {
        const negocio = await negocioActual(req);
        await client.query("BEGIN");

        const clienteFila = await client.query(
            `SELECT id, limite_credito, dias_credito FROM public.clientes_credito WHERE id = $1 AND negocio_id = $2 FOR UPDATE`,
            [id, negocio.id]
        );
        if (!clienteFila.rows.length) {
            await client.query("ROLLBACK");
            res.status(404).json({ error: "Cliente no encontrado" });
            return;
        }

        const yaExiste = await client.query(`SELECT id FROM public.acuerdos_credito WHERE cliente_credito_id = $1 LIMIT 1`, [id]);
        if (yaExiste.rows.length) {
            await client.query("ROLLBACK");
            res.status(409).json({ error: "Este cliente ya tiene un acuerdo -- usa 'Reenviar enlace' si necesita aceptarlo de nuevo." });
            return;
        }

        const cliente = clienteFila.rows[0];
        const { acuerdo, tokenPlano } = await acuerdoCredito.crearVersionAcuerdo(client, {
            negocioId: negocio.id,
            clienteCreditoId: id,
            limiteCredito: cliente.limite_credito,
            diasCredito: cliente.dias_credito || acuerdoCredito.PLAZO_CREDITO_DEFECTO_DIAS,
            origen: "alta_pos",
            generadoPor: { tipo: "empleado", id: empleadoIdCajero, nombre: req.body?.empleadoNombre || null },
            generarToken: true
        });

        await acuerdoCredito.registrarBitacoraCredito(client, negocio.id, empleadoIdCajero, "acuerdo_credito_generado", {
            clienteId: Number(id), version: acuerdo.version, origen: "alta_pos", retroactivo: true
        });

        await client.query("COMMIT");
        res.json({ ok: true, acuerdo: { id: acuerdo.id, version: acuerdo.version, estado: acuerdo.estado }, tokenAceptacion: tokenPlano });
    } catch (error) {
        await client.query("ROLLBACK").catch(() => {});
        responderError(res, error);
    } finally {
        client.release();
    }
});

// El enlace de un acuerdo pendiente caduca (ventana corta, §6f) -- esto
// le da uno nuevo sin tocar la version ni el texto ya congelado.
app.post("/creditos/clientes/:id/acuerdo/reenviar", requerirAccesoNegocio, requerirPermiso(PERMISOS.GESTIONAR_CREDITO), async (req, res) => {
    const { id } = req.params;
    const client = await pool.connect();
    try {
        const negocio = await negocioActual(req);
        await client.query("BEGIN");

        const pendiente = await client.query(
            `SELECT id FROM public.acuerdos_credito WHERE cliente_credito_id = $1 AND negocio_id = $2 AND estado = 'pendiente_aceptacion' ORDER BY version DESC LIMIT 1`,
            [id, negocio.id]
        );
        if (!pendiente.rows.length) {
            await client.query("ROLLBACK");
            res.status(404).json({ error: "Este cliente no tiene ningun acuerdo pendiente de aceptacion" });
            return;
        }

        const { tokenPlano } = await acuerdoCredito.regenerarTokenAcuerdo(client, pendiente.rows[0].id);
        await client.query("COMMIT");
        res.json({ ok: true, tokenAceptacion: tokenPlano });
    } catch (error) {
        await client.query("ROLLBACK").catch(() => {});
        responderError(res, error);
    } finally {
        client.release();
    }
});

// Aceptacion presencial (§6f): el cliente no trae celular o prefiere
// resolverlo ahi mismo -- se muestra el acuerdo en la pantalla/tableta
// compartida del negocio y acepta directo, sin enlace/QR. personaId
// siempre null, igual que enlace_token: la prueba de identidad aqui es
// que el empleado esta viendolo en persona, no una sesion de cuenta
// Nexo -- nunca se debe confundir con sesion_persona en un reporte.
app.post("/creditos/clientes/:id/acuerdo/aceptar-presencial", requerirAccesoNegocio, requerirPermiso(PERMISOS.GESTIONAR_CREDITO), async (req, res) => {
    const { id } = req.params;
    const empleadoIdCajero = Number(req.headers["x-empleado-id"]) || null;
    const client = await pool.connect();
    try {
        const negocio = await negocioActual(req);
        await client.query("BEGIN");

        const pendiente = await client.query(
            `SELECT * FROM public.acuerdos_credito WHERE cliente_credito_id = $1 AND negocio_id = $2 AND estado = 'pendiente_aceptacion' ORDER BY version DESC LIMIT 1 FOR UPDATE`,
            [id, negocio.id]
        );
        if (!pendiente.rows.length) {
            await client.query("ROLLBACK");
            res.status(404).json({ error: "Este cliente no tiene ningun acuerdo pendiente de aceptacion" });
            return;
        }
        const acuerdo = pendiente.rows[0];

        await acuerdoCredito.confirmarAceptacion(client, {
            acuerdo,
            personaId: null,
            ip: req.ip,
            userAgent: req.headers["user-agent"] || null,
            metodo: "presencial_pos"
        });

        await acuerdoCredito.registrarBitacoraCredito(client, negocio.id, empleadoIdCajero, "acuerdo_credito_aceptado", {
            clienteId: Number(id), version: acuerdo.version, metodo: "presencial_pos"
        });

        await client.query("COMMIT");
        res.json({ ok: true });
    } catch (error) {
        await client.query("ROLLBACK").catch(() => {});
        responderError(res, error);
    } finally {
        client.release();
    }
});

// Suspender/reactivar (§6j): distinto de activo=false (baja definitiva)
// y distinto de limite_credito=0 (que ya significa "sin tope" en este
// sistema, no "sin credito") -- una pausa temporal y reversible.
app.post("/creditos/clientes/:id/suspender", requerirAccesoNegocio, requerirPermiso(PERMISOS.GESTIONAR_CREDITO), async (req, res) => {
    const { id } = req.params;
    const empleadoIdCajero = Number(req.headers["x-empleado-id"]) || null;
    try {
        const negocio = await negocioActual(req);
        const resultado = await pool.query(
            `UPDATE public.clientes_credito SET suspendido = true WHERE id = $1 AND negocio_id = $2 RETURNING id`,
            [id, negocio.id]
        );
        if (!resultado.rows.length) { res.status(404).json({ error: "Cliente no encontrado" }); return; }
        await acuerdoCredito.registrarBitacoraCredito(pool, negocio.id, empleadoIdCajero, "credito_suspendido", { clienteId: Number(id), motivo: req.body?.motivo || null });
        res.json({ ok: true });
    } catch (error) {
        responderError(res, error);
    }
});

app.post("/creditos/clientes/:id/reactivar", requerirAccesoNegocio, requerirPermiso(PERMISOS.GESTIONAR_CREDITO), async (req, res) => {
    const { id } = req.params;
    const empleadoIdCajero = Number(req.headers["x-empleado-id"]) || null;
    try {
        const negocio = await negocioActual(req);
        const resultado = await pool.query(
            `UPDATE public.clientes_credito SET suspendido = false WHERE id = $1 AND negocio_id = $2 RETURNING id`,
            [id, negocio.id]
        );
        if (!resultado.rows.length) { res.status(404).json({ error: "Cliente no encontrado" }); return; }
        await acuerdoCredito.registrarBitacoraCredito(pool, negocio.id, empleadoIdCajero, "credito_reactivado", { clienteId: Number(id) });
        res.json({ ok: true });
    } catch (error) {
        responderError(res, error);
    }
});

app.post("/creditos/clientes", requerirAccesoNegocio, requerirPermiso(PERMISOS.GESTIONAR_CREDITO), async (req, res) => {
    const {
        nombre,
        telefono,
        limiteCredito,
        fechaVencimiento,
        nivelPrecioPreferido,
        diasCredito
    } = req.body;

    if (!nombre) {
        res.status(400).json({
            error: "Nombre requerido"
        });
        return;
    }

    // Alta directa en el POS: el negocio esta viendo al cliente en
    // persona, no requiere que tenga cuenta Nexo. Aun asi, la cuenta
    // nace en PENDIENTE_DE_ACEPTACION -- el mismo tri-estado que una
    // solicitud aprobada en Market -- porque no queremos una cuenta de
    // credito operable sin que el cliente supiera y aceptara sus
    // condiciones. Se le genera de una vez un enlace/QR de un solo uso
    // (metodo enlace_token) y, si dio telefono, el codigo del portal-
    // cliente se activa automaticamente en el mismo paso.
    const empleadoIdCajero = Number(req.headers["x-empleado-id"]) || null;
    const client = await pool.connect();
    try {
        const negocio = await negocioActual(req);
        await client.query("BEGIN");

        const resultado = await client.query(`
            INSERT INTO public.clientes_credito
            (
                negocio_id,
                nombre,
                telefono,
                limite_credito,
                dias_credito,
                fecha_vencimiento,
                nivel_precio_preferido
            )
            VALUES ($1, $2, $3, $4, $5, $6, $7)
            RETURNING *
        `, [
            negocio.id,
            nombre,
            telefono || null,
            limiteCredito || 0,
            Number(diasCredito) > 0 ? Number(diasCredito) : acuerdoCredito.PLAZO_CREDITO_DEFECTO_DIAS,
            fechaVencimiento || null,
            nivelPrecioPreferido || null
        ]);
        const clienteCreado = resultado.rows[0];

        // Solo se genera el acuerdo (y su QR) si el negocio decidio exigir
        // que el cliente lo acepte -- si no, el cliente nace listo para
        // comprar a credito y el POS nunca muestra el paso del QR.
        const exigirAceptacion = await acuerdoCredito.exigirAceptacionAcuerdo(client, negocio.id);
        let acuerdo = null;
        let tokenPlano = null;

        if (exigirAceptacion) {
            ({ acuerdo, tokenPlano } = await acuerdoCredito.crearVersionAcuerdo(client, {
                negocioId: negocio.id,
                clienteCreditoId: clienteCreado.id,
                limiteCredito: clienteCreado.limite_credito,
                diasCredito: clienteCreado.dias_credito,
                origen: "alta_pos",
                generadoPor: { tipo: "empleado", id: empleadoIdCajero, nombre: req.body?.empleadoNombre || null },
                generarToken: true
            }));
        }

        let codigoPortal = null;
        if (telefono) {
            const codigo = generarCodigoAccesoCliente();
            await client.query(
                `UPDATE public.clientes_credito SET codigo_acceso_hash = $1, codigo_acceso_generado_at = NOW() WHERE id = $2`,
                [hashPassword(codigo), clienteCreado.id]
            );
            codigoPortal = codigo;
        }

        if (acuerdo) {
            await acuerdoCredito.registrarBitacoraCredito(client, negocio.id, empleadoIdCajero, "acuerdo_credito_generado", {
                clienteId: clienteCreado.id,
                version: acuerdo.version,
                limiteCredito: clienteCreado.limite_credito,
                diasCredito: clienteCreado.dias_credito,
                origen: "alta_pos"
            });
        }

        await client.query("COMMIT");

        res.json({
            success: true,
            cliente: clienteCreado,
            acuerdo: acuerdo ? { id: acuerdo.id, version: acuerdo.version, estado: acuerdo.estado } : null,
            tokenAceptacion: tokenPlano,
            codigoPortal
        });
    } catch (error) {
        await client.query("ROLLBACK").catch(() => {});
        responderError(res, error);
    } finally {
        client.release();
    }
});

// Nombre/telefono/nivel de precio se cambian aqui mismo, directo --
// son datos administrativos, no condiciones del acuerdo. Limite y
// plazo son distintos: nunca se sobrescriben a ciegas, porque eso
// saltaria por completo el versionado del Acuerdo de Credito. La regla
// (decision de producto, no legal -- ver el diseno): bajar el limite o
// acortar el plazo se aplica de inmediato (el negocio protegiendose a
// si mismo); subir cualquiera de los dos genera una version nueva que
// el cliente debe aceptar antes de que aplique.
app.put("/creditos/clientes/:id", requerirAccesoNegocio, requerirPermiso(PERMISOS.GESTIONAR_CREDITO), async (req, res) => {
    const { id } = req.params;

    const {
        nombre,
        telefono,
        limiteCredito,
        fechaVencimiento,
        nivelPrecioPreferido,
        diasCredito,
        motivo
    } = req.body;

    if (!nombre) {
        res.status(400).json({
            error: "El nombre es obligatorio"
        });
        return;
    }

    const empleadoIdCajero = Number(req.headers["x-empleado-id"]) || null;
    const client = await pool.connect();
    try {
        const negocio = await negocioActual(req);
        await client.query("BEGIN");

        const actualFila = await client.query(
            `SELECT limite_credito, dias_credito FROM public.clientes_credito WHERE id = $1 AND negocio_id = $2 FOR UPDATE`,
            [id, negocio.id]
        );
        if (!actualFila.rows.length) {
            await client.query("ROLLBACK");
            res.status(404).json({ error: "Cliente no encontrado" });
            return;
        }
        const actual = actualFila.rows[0];

        await client.query(`
            UPDATE public.clientes_credito
            SET nombre = $1, telefono = $2, fecha_vencimiento = $3, nivel_precio_preferido = $4
            WHERE id = $5 AND negocio_id = $6
        `, [nombre, telefono || "", fechaVencimiento || null, nivelPrecioPreferido || null, id, negocio.id]);

        let acuerdoGenerado = null;
        const nuevoLimite = limiteCredito !== undefined ? Number(limiteCredito) : Number(actual.limite_credito);
        const nuevoPlazo = diasCredito !== undefined ? Number(diasCredito) : Number(actual.dias_credito);
        const cambioTerminos = nuevoLimite !== Number(actual.limite_credito) || nuevoPlazo !== Number(actual.dias_credito);

        if (cambioTerminos) {
            const esAumento = nuevoLimite > Number(actual.limite_credito) || nuevoPlazo > Number(actual.dias_credito);

            // El nuevo limite/plazo solo se aplica al cliente cuando el
            // acuerdo queda aceptado (crearVersionAcuerdo lo escribe al
            // autoAceptar) -- si el negocio no exige aceptacion, un
            // aumento tambien se aplica de inmediato en vez de quedarse
            // esperando un QR que nadie va a escanear.
            const requiereAceptacion = esAumento && await acuerdoCredito.exigirAceptacionAcuerdo(client, negocio.id);

            const { acuerdo, tokenPlano } = await acuerdoCredito.crearVersionAcuerdo(client, {
                negocioId: negocio.id,
                clienteCreditoId: id,
                limiteCredito: nuevoLimite,
                diasCredito: nuevoPlazo,
                origen: nuevoLimite !== Number(actual.limite_credito) ? "cambio_limite" : "cambio_plazo",
                generadoPor: { tipo: "empleado", id: empleadoIdCajero, nombre: req.body?.empleadoNombre || null },
                autoAceptar: !requiereAceptacion,
                generarToken: requiereAceptacion
            });
            acuerdoGenerado = { ...acuerdo, tokenPlano };

            await acuerdoCredito.registrarBitacoraCredito(client, negocio.id, empleadoIdCajero,
                nuevoLimite !== Number(actual.limite_credito) ? "limite_credito_modificado" : "plazo_credito_modificado", {
                clienteId: Number(id),
                valorAnterior: nuevoLimite !== Number(actual.limite_credito) ? Number(actual.limite_credito) : Number(actual.dias_credito),
                valorNuevo: nuevoLimite !== Number(actual.limite_credito) ? nuevoLimite : nuevoPlazo,
                motivo: motivo || null,
                requirioAceptacion: requiereAceptacion
            });
        }

        await client.query("COMMIT");

        const clienteFinal = await pool.query(`SELECT * FROM public.clientes_credito WHERE id = $1`, [id]);

        res.json({
            cliente: clienteFinal.rows[0],
            acuerdo: acuerdoGenerado ? { id: acuerdoGenerado.id, version: acuerdoGenerado.version, estado: acuerdoGenerado.estado, requiereAceptacion: acuerdoGenerado.estado === "pendiente_aceptacion" } : null,
            tokenAceptacion: acuerdoGenerado?.tokenPlano || null
        });
    } catch (error) {
        await client.query("ROLLBACK").catch(() => {});
        responderError(res, error);
    } finally {
        client.release();
    }
});

app.delete("/creditos/clientes/:id", requerirAccesoNegocio, requerirPermiso(PERMISOS.GESTIONAR_CREDITO), async (req, res) => {
    const { id } = req.params;

    try {
        const negocio = await negocioActual(req);
        const resultado = await pool.query(`
            UPDATE public.clientes_credito
            SET activo = false
            WHERE id = $1
            AND negocio_id = $2
            RETURNING id
        `, [id, negocio.id]);

        if (resultado.rows.length === 0) {
            res.status(404).json({
                error: "Cliente no encontrado"
            });
            return;
        }

        res.json({
            success: true
        });
    } catch (error) {
        responderError(res, error);
    }
});

app.get("/proveedores", requerirAccesoNegocio, async (req, res) => {
    try {
        const negocio = await negocioActual(req);
        const activo = String(req.query.estado || "activo") !== "baja";
        // Fase 6 del plan "Catalogo Maestro Nexo": prefiere el FK real
        // (proveedor_id) cuando existe -- inmune a typos/mayusculas --
        // y cae al match de texto de siempre solo para productos que
        // todavia no se resolvieron (backfill pendiente o en conflicto).
        const resultado = await pool.query(`
            SELECT
                pr.*,
                COUNT(p.id) AS productos
            FROM public.proveedores pr
            LEFT JOIN public.productos p
                ON p.negocio_id = pr.negocio_id
                AND (
                    p.proveedor_id = pr.id
                    OR (p.proveedor_id IS NULL AND LOWER(COALESCE(p.proveedor, '')) = LOWER(pr.nombre))
                )
            WHERE pr.activo = $2
            AND pr.negocio_id = $1
            GROUP BY pr.id
            ORDER BY pr.nombre ASC
        `, [negocio.id, activo]);

        res.json({
            proveedores: resultado.rows
        });
    } catch (error) {
        responderError(res, error);
    }
});

// Dias de credito del proveedor (para sugerir la fecha limite de pago): entero de 0 a 365, o vacio.
function diasCreditoProveedor(valor) {
    if (valor === undefined || valor === null || valor === "") return null;
    const dias = Number(valor);
    return Number.isInteger(dias) && dias >= 0 && dias <= 365 ? dias : null;
}

app.post("/proveedores", requerirAccesoNegocio, async (req, res) => {
    const {
        nombre,
        contacto,
        telefono,
        correo,
        notas
    } = req.body;

    // Un nombre en blanco ("   ") pasaba como valido; y los espacios de sobra hacian "Bimbo" y "Bimbo " dos proveedores distintos.
    const nombreLimpio = String(nombre || "").replace(/\s+/g, " ").trim();

    if (!nombreLimpio) {
        res.status(400).json({
            error: "El nombre es obligatorio"
        });
        return;
    }

    try {
        const negocio = await negocioActual(req);

        // Un proveedor con el mismo nombre (sin importar mayusculas ni acentos) ya activo: no se crea otro, se avisa cual es.
        const repetido = await pool.query(`
            SELECT id, nombre FROM public.proveedores
            WHERE negocio_id = $1 AND activo = true
            AND LOWER(TRANSLATE(TRIM(nombre), 'áéíóúÁÉÍÓÚñÑ', 'aeiouaeiounn')) = LOWER(TRANSLATE($2, 'áéíóúÁÉÍÓÚñÑ', 'aeiouaeiounn'))
            LIMIT 1
        `, [negocio.id, nombreLimpio]);

        if (repetido.rows.length) {
            res.status(409).json({
                error: `Ya tienes un proveedor llamado "${repetido.rows[0].nombre}".`,
                existente: repetido.rows[0]
            });
            return;
        }

        const resultado = await pool.query(`
            INSERT INTO public.proveedores
            (
                negocio_id,
                nombre,
                contacto,
                telefono,
                correo,
                notas,
                dias_credito
            )
            VALUES ($1, $2, $3, $4, $5, $6, $7)
            RETURNING *
        `, [
            negocio.id,
            nombreLimpio,
            contacto || "",
            telefono || "",
            correo || "",
            notas || "",
            diasCreditoProveedor(req.body.diasCredito)
        ]);

        res.json({
            proveedor: resultado.rows[0]
        });
    } catch (error) {
        responderError(res, error);
    }
});

app.put("/proveedores/:id", requerirAccesoNegocio, async (req, res) => {
    const { id } = req.params;

    const {
        nombre,
        contacto,
        telefono,
        correo,
        notas
    } = req.body;

    const nombreLimpio = String(nombre || "").replace(/\s+/g, " ").trim();

    if (!nombreLimpio) {
        res.status(400).json({
            error: "El nombre es obligatorio"
        });
        return;
    }

    try {
        const negocio = await negocioActual(req);
        const resultado = await pool.query(`
            UPDATE public.proveedores
            SET
                nombre = $1,
                contacto = $2,
                telefono = $3,
                correo = $4,
                notas = $5,
                dias_credito = CASE WHEN $8::boolean THEN $9::integer ELSE dias_credito END,
                no_da_factura = CASE WHEN $10::boolean THEN $11::boolean ELSE no_da_factura END
            WHERE id = $6
            AND negocio_id = $7
            RETURNING *
        `, [
            nombreLimpio,
            contacto || "",
            telefono || "",
            correo || "",
            notas || "",
            id,
            negocio.id,
            req.body.diasCredito !== undefined,
            diasCreditoProveedor(req.body.diasCredito),
            // Solo cambia si el formulario lo manda (funcion "Llegada sin factura" encendida); si no, se conserva.
            req.body.noDaFactura !== undefined,
            req.body.noDaFactura === true || req.body.noDaFactura === "1" || req.body.noDaFactura === "true"
        ]);

        if (resultado.rows.length === 0) {
            res.status(404).json({
                error: "Proveedor no encontrado"
            });
            return;
        }

        res.json({
            proveedor: resultado.rows[0]
        });
    } catch (error) {
        responderError(res, error);
    }
});

app.delete("/proveedores/:id", requerirAccesoNegocio, async (req, res) => {
    const { id } = req.params;

    try {
        const negocio = await negocioActual(req);
        const resultado = await pool.query(`
            UPDATE public.proveedores
            SET activo = false
            WHERE id = $1
            AND negocio_id = $2
            RETURNING id
        `, [id, negocio.id]);

        if (resultado.rows.length === 0) {
            res.status(404).json({
                error: "Proveedor no encontrado"
            });
            return;
        }

        res.json({
            success: true
        });
    } catch (error) {
        responderError(res, error);
    }
});

app.put("/proveedores/:id/activar", requerirAccesoNegocio, async (req, res) => {
    const { id } = req.params;

    try {
        const negocio = await negocioActual(req);
        const resultado = await pool.query(`
            UPDATE public.proveedores
            SET activo = true
            WHERE id = $1
            AND negocio_id = $2
            RETURNING id
        `, [id, negocio.id]);

        if (resultado.rows.length === 0) {
            res.status(404).json({
                error: "Proveedor no encontrado"
            });
            return;
        }

        res.json({
            success: true
        });
    } catch (error) {
        responderError(res, error);
    }
});

async function marcarVentasLiquidadasCliente(client, negocioId, clienteId) {
    // Tras un abono (o un cambio de producto que reduce lo que se debe),
    // vuelve a correr el motor de antiguedad FIFO y marca liquidado_at
    // en las ventas ligadas a folio (historial_id) que ya quedaron
    // saldadas del todo -- eso es lo que hace que Reportes empiece a
    // contarlas. Monotono: nunca se le quita liquidado_at a una venta
    // que ya lo tenia.
    const movimientos = await client.query(
        `
        SELECT id, tipo, monto, fecha, fecha_vencimiento, historial_id
        FROM public.movimientos_credito
        WHERE negocio_id = $1 AND cliente_id = $2
        `,
        [negocioId, clienteId]
    );

    const aging = calcularAntiguedadCredito(movimientos.rows);
    const pendientesIds = new Set(aging.ventasPendientes.map(v => Number(v.id)));

    const idsALiquidar = movimientos.rows
        .filter(m => m.tipo === "venta" && m.historial_id && !pendientesIds.has(Number(m.id)))
        .map(m => m.id);

    if (idsALiquidar.length > 0) {
        await client.query(
            `
            UPDATE public.movimientos_credito
            SET liquidado_at = NOW()
            WHERE id = ANY($1::int[])
            AND liquidado_at IS NULL
            `,
            [idsALiquidar]
        );
    }
}

const METODOS_PAGO_ABONO_VALIDOS = new Set(["efectivo", "tarjeta", "transferencia"]);

app.post("/creditos/clientes/:id/abonos", requerirAccesoNegocio, requerirPermiso(PERMISOS.REGISTRAR_ABONOS_CREDITO), async (req, res) => {
    const { id } = req.params;

    const {
        monto,
        concepto
    } = req.body;

    const metodoPago = METODOS_PAGO_ABONO_VALIDOS.has(req.body?.metodoPago) ? req.body.metodoPago : "efectivo";

    // Un monto con letras llegaba a la base y volvia como un 500 con texto tecnico; uno menor a un centavo rompia una regla de la tabla.
    if (!monto || !Number.isFinite(Number(monto)) || Number(monto) < 0.01) {
        res.status(400).json({
            error: "Monto invalido"
        });
        return;
    }

    const client = await pool.connect();

    try {
        const negocio = await negocioActual(req);
        await asegurarColumnasMovimientosCredito(client);
        await client.query("BEGIN");

        // El cliente se bloquea mientras se registra el abono: dos abonos casi al mismo tiempo no pueden pasarse de lo que debe.
        const clienteAbono = await client.query(
            `SELECT id FROM public.clientes_credito WHERE id = $1 AND negocio_id = $2 FOR UPDATE`,
            [Number(id) || 0, negocio.id]
        );

        if (!clienteAbono.rows.length) {
            await client.query("ROLLBACK");
            res.status(404).json({ error: "Cliente de credito no encontrado" });
            return;
        }

        const deudaActual = Number((await client.query(
            `SELECT COALESCE(SUM(CASE WHEN tipo = 'venta' THEN monto WHEN tipo = 'abono' THEN -monto ELSE 0 END), 0) AS saldo
             FROM public.movimientos_credito WHERE negocio_id = $1 AND cliente_id = $2`,
            [negocio.id, Number(id)]
        )).rows[0].saldo);

        // Un abono mayor a lo que debe casi siempre es un dedazo ($500 en vez de $50) y dejaba al cliente con saldo negativo.
        if (Number(monto) > deudaActual + 0.009) {
            await client.query("ROLLBACK");
            res.status(400).json({
                error: deudaActual > 0
                    ? `El abono ($${Number(monto).toFixed(2)}) es mayor a lo que debe el cliente ($${deudaActual.toFixed(2)}).`
                    : "Este cliente no debe nada."
            });
            return;
        }

        const turnoAbono = await turnoActivoVenta(client, negocio.id, Number(req.headers["x-empleado-id"]) || null);

        const resultado = await client.query(`
            INSERT INTO public.movimientos_credito
            (
                negocio_id,
                cliente_id,
                tipo,
                referencia,
                concepto,
                monto,
                metodo_pago,
                turno_id
            )
            SELECT $1, c.id, 'abono', $2, $3, $4, $6, $7
            FROM public.clientes_credito c
            WHERE c.id = $5
            AND c.negocio_id = $1
            RETURNING *
        `, [
            negocio.id,
            `AB-${Date.now()}`,
            concepto || "Abono",
            monto,
            id,
            metodoPago,
            turnoAbono ? turnoAbono.id : null
        ]);

        if (!resultado.rows.length) {
            throw new Error("Cliente de credito no encontrado");
        }

        await marcarVentasLiquidadasCliente(client, negocio.id, Number(id));

        // Mismo calculo de saldo que ya usa GET /creditos/clientes/:id --
        // se vuelve a correr aqui, dentro de la misma transaccion,
        // justo despues de insertar este abono, para saber si la cuenta
        // acaba de quedar en $0 y el cliente ofrecerle imprimir un
        // ticket de "cuenta saldada".
        const saldoFila = await client.query(`
            SELECT COALESCE(SUM(
                CASE WHEN tipo = 'venta' THEN monto WHEN tipo = 'abono' THEN -monto ELSE 0 END
            ), 0) AS saldo
            FROM public.movimientos_credito
            WHERE negocio_id = $1 AND cliente_id = $2
        `, [negocio.id, id]);

        const saldo = Number(saldoFila.rows[0].saldo);
        const cuentaLiquidada = saldo <= 0;

        await client.query("COMMIT");

        res.json({
            success: true,
            movimiento: resultado.rows[0],
            saldo,
            cuentaLiquidada
        });

        enviarPushADuenoDelNegocio(pool, negocio.id, {
            titulo: "Abono de credito recibido",
            cuerpo: `$${Number(monto).toFixed(2)} -- ${concepto || "Abono"}`,
            url: "/",
            pantalla: "credito"
        }).catch(error => console.warn("No se pudo enviar push de abono:", error.message));
    } catch (error) {
        await client.query("ROLLBACK").catch(() => {});
        responderError(res, error);
    } finally {
        client.release();
    }
});

app.post("/creditos/clientes/:id/cargos", requerirAccesoNegocio, requerirPermiso(PERMISOS.HACER_VENTAS), requerirPermiso(PERMISOS.VER_CREDITO), async (req, res) => {
    const { id } = req.params;

    const {
        monto,
        subtotal,
        descuento,
        descuentoTipo,
        descuentoValor,
        concepto,
        productos,
        idempotencyKey,
        adminPin,
        requiereFactura,
        codigoPublico
    } = req.body;

    // Dos casos reales y distintos: un cargo con productos (viene del
    // carrito de Vender, en mostrador o en /dueno) recalcula el total
    // desde los productos igual que /ventas -- mismo hueco de
    // confianza, misma solucion. Un "cargo manual" (pantalla de
    // Creditos, "Registrar cargo", sin productos) es un monto que la
    // persona escribe a mano a proposito -- ahi no hay nada contra que
    // recalcularlo, se queda como esta hoy.
    const productosLista = Array.isArray(productos) ? productos : [];

    let montoNum;
    let subtotalFinal;
    let descuentoFinal;
    let descuentoTipoFinal;
    let descuentoValorFinal;

    if (productosLista.length > 0) {
        const resumen = calcularResumenVentaServidor(productosLista, descuentoTipo, descuentoValor);
        montoNum = resumen.total;
        subtotalFinal = resumen.subtotal;
        descuentoFinal = resumen.descuento;
        descuentoTipoFinal = resumen.descuentoTipo;
        descuentoValorFinal = resumen.descuentoValor;
    } else {
        montoNum = Number(monto || 0);
        subtotalFinal = Number(subtotal ?? monto ?? 0);
        descuentoFinal = Number(descuento || 0);
        descuentoTipoFinal = descuentoTipo || "ninguno";
        descuentoValorFinal = Number(descuentoValor || 0);
    }

    if (!montoNum || montoNum <= 0) {
        res.status(400).json({
            error: "Monto invalido"
        });
        return;
    }

    let negocio;
    try {
        negocio = await negocioActual(req);
    } catch (error) {
        responderError(res, error);
        return;
    }

    if (!(await exigirLicenciaActiva(res, negocio, "un cargo a credito"))) return;

    // Cada compra a credito nueva gana un folio real en historial_ventas
    // (metodo_pago='credito') -- eso es lo que le permite despues usar
    // "Buscar ticket" y "Cambiar producto" igual que una venta de
    // contado. movimientos_credito.historial_id queda ligado a esa
    // fila para poder rastrear cuando se liquida por completo.
    const client = await pool.connect();

    try {
        await asegurarColumnasHistorialVentas(client);
        await asegurarColumnasMovimientosCredito(client);
        await client.query("BEGIN");

        const clienteFila = await client.query(
            `
            SELECT id, nombre, limite_credito, dias_credito, acuerdo_vigente_id, suspendido
            FROM public.clientes_credito
            WHERE id = $1 AND negocio_id = $2
            FOR UPDATE
            `,
            [id, negocio.id]
        );

        if (!clienteFila.rows.length) {
            throw new Error("Cliente de credito no encontrado");
        }

        const cliente = clienteFila.rows[0];

        if (!cliente.acuerdo_vigente_id && await acuerdoCredito.exigirAceptacionAcuerdo(client, negocio.id)) {
            await client.query("ROLLBACK");
            res.status(409).json({ error: "Este cliente todavia no acepta sus condiciones de credito -- no se le puede vender a credito hasta que acepte." });
            return;
        }

        if (cliente.suspendido) {
            await client.query("ROLLBACK");
            res.status(409).json({ error: "El credito de este cliente esta suspendido temporalmente." });
            return;
        }

        const existente = await buscarVentaPorIdempotencyKey(client, negocio.id, idempotencyKey);

        if (existente) {
            await client.query("ROLLBACK");
            res.json({
                success: true,
                folio: existente.folio,
                historialId: existente.id,
                codigoPublico: existente.codigo_publico,
                repetida: true
            });
            return;
        }

        const empleadoIdCajero = Number(req.headers["x-empleado-id"]) || null;

        if (!(await exigirPinAdminSiAplica(client, res, negocio.id, { subtotal: subtotalFinal, descuento: descuentoFinal, descuentoLineas: calcularResumenVentaServidor(productosLista).descuentoLineas }, adminPin, empleadoIdCajero))) {
            await client.query("ROLLBACK");
            return;
        }

        if (!(await exigirPinAdminSiExcedeLimite(client, res, negocio.id, cliente.id, montoNum, cliente.limite_credito, adminPin, empleadoIdCajero))) {
            await client.query("ROLLBACK");
            return;
        }

        if (!(await exigirCajaDeHoy(client, res, negocio.id))) {
            await client.query("ROLLBACK");
            return;
        }

        if (!(await exigirTurnoDentroDeHorario(client, res, negocio.id, empleadoIdCajero, adminPin))) {
            await client.query("ROLLBACK");
            return;
        }

        if (!(await exigirAlcoholEnHorario(client, res, negocio.id, productos, adminPin, empleadoIdCajero))) {
            await client.query("ROLLBACK");
            return;
        }

        const folioVenta = await siguienteFolioVenta(client, negocio.id);

        let historialCreado;
        const parametrosHistorialCredito = [
            negocio.id,
            folioVenta.folio,
            folioVenta.numero,
            montoNum,
            subtotalFinal,
            descuentoFinal,
            descuentoTipoFinal,
            descuentoValorFinal,
            cliente.id,
            cliente.nombre,
            JSON.stringify(productosLista),
            idempotencyKey || null,
            Boolean(requiereFactura),
            codigoPublico || null
        ];
        const sqlInsertHistorialCredito = `
                INSERT INTO public.historial_ventas
                    (negocio_id, folio, folio_numero, total, subtotal, descuento, descuento_tipo, descuento_valor, cliente_id, cliente_nombre, productos, metodo_pago, pago_credito, estado, idempotency_key, requiere_factura, codigo_publico)
                VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, 'credito', $4, 'completada', $12, $13, $14)
                RETURNING id, fecha, folio, codigo_publico
                `;

        await client.query("SAVEPOINT antes_insertar_historial");

        try {
            historialCreado = await client.query(sqlInsertHistorialCredito, parametrosHistorialCredito);
        } catch (error) {
            // Mismo tratamiento que /ventas: una colision de
            // codigo_publico es una venta a credito legitima con un
            // codigo repetido por azar -- sigue adelante sin codigo,
            // nunca ROLLBACK completo. ROLLBACK TO SAVEPOINT es
            // obligatorio (no basta con reintentar el INSERT): Postgres
            // deja la transaccion "abortada" despues de un error, y
            // cualquier query nueva en el mismo client truena hasta
            // deshacer el error con el savepoint.
            if (error.code === "23505" && error.constraint === "idx_historial_ventas_codigo_publico") {
                await client.query("ROLLBACK TO SAVEPOINT antes_insertar_historial");
                parametrosHistorialCredito[13] = null;
                historialCreado = await client.query(sqlInsertHistorialCredito, parametrosHistorialCredito);
            } else if (error.code === "23505" && idempotencyKey) {
                await client.query("ROLLBACK");
                const yaExiste = await buscarVentaPorIdempotencyKey(pool, negocio.id, idempotencyKey);
                if (yaExiste) {
                    res.json({ success: true, folio: yaExiste.folio, historialId: yaExiste.id, codigoPublico: yaExiste.codigo_publico, repetida: true });
                    return;
                }
                throw error;
            } else {
                throw error;
            }
        }

        const resultado = await client.query(
            `
            INSERT INTO public.movimientos_credito
            (
                negocio_id,
                cliente_id,
                tipo,
                referencia,
                concepto,
                monto,
                subtotal,
                descuento,
                descuento_tipo,
                descuento_valor,
                productos,
                fecha_vencimiento,
                historial_id
            )
            VALUES ($1, $2, 'venta', $3, $4, $5, $6, $7, $8, $9, $10::jsonb, NOW() + ($12 || ' days')::interval, $11)
            RETURNING *
            `,
            [
                negocio.id,
                cliente.id,
                `CR-${Date.now()}`,
                concepto || "Venta a credito",
                montoNum,
                subtotalFinal,
                descuentoFinal,
                descuentoTipoFinal,
                descuentoValorFinal,
                JSON.stringify(productosLista),
                historialCreado.rows[0].id,
                cliente.dias_credito || 15
            ]
        );

        for (const producto of productosLista) {
            await descontarStockVentaProducto(client, negocio.id, producto);
        }

        await client.query("COMMIT");

        res.json({
            success: true,
            movimiento: resultado.rows[0],
            folio: folioVenta.folio,
            historialId: historialCreado.rows[0].id,
            codigoPublico: historialCreado.rows[0].codigo_publico
        });

        enviarPushADuenoDelNegocio(pool, negocio.id, {
            titulo: "Venta a credito registrada",
            cuerpo: `$${montoNum.toFixed(2)} -- ${cliente.nombre} -- Folio ${folioVenta.folio}`,
            url: "/",
            pantalla: "credito"
        }).catch(error => console.warn("No se pudo enviar push de cargo a credito:", error.message));
    } catch (error) {
        await client.query("ROLLBACK").catch(() => {});
        responderError(res, error);
    } finally {
        client.release();
    }
});

app.get("/dashboard", requerirAccesoNegocio, async (req, res) => {

    try {
        const negocio = await negocioActual(req);

        const totalVentas =
        await pool.query(`
            SELECT
            COALESCE(SUM(total),0)
            AS total
            FROM public.historial_ventas
            WHERE negocio_id = $1
        `, [negocio.id]);

        const cantidadVentas =
        await pool.query(`
            SELECT COUNT(*)
            AS cantidad
            FROM public.historial_ventas
            WHERE negocio_id = $1
        `, [negocio.id]);

        const productos =
        await pool.query(`
            SELECT COUNT(*)
            AS productos
            FROM public.productos
            WHERE negocio_id = $1
        `, [negocio.id]);

        res.json({
            totalVentas:
            totalVentas.rows[0].total,

            cantidadVentas:
            cantidadVentas.rows[0].cantidad,

            productos:
            productos.rows[0].productos
        });

    } catch (error) {

        res.status(500).json({
            error: "Error dashboard"
        });
    }
});

app.get("/historial", requerirAccesoNegocio, async (req, res) => {
    const negocio = await negocioActual(req);
    await asegurarColumnasHistorialVentas();

    const historial =
    await pool.query(`
        SELECT *
        FROM public.historial_ventas
        WHERE negocio_id = $1
        ORDER BY fecha DESC
    `, [negocio.id]);

    res.json(historial.rows);
});

app.get("/grafica-ventas", requerirAccesoNegocio, async (req, res) => {
    const negocio = await negocioActual(req);

    const resultado =
    await pool.query(`
        SELECT
        TO_CHAR(fecha,'DD/MM') AS dia,
        total
        FROM public.historial_ventas
        WHERE negocio_id = $1
        ORDER BY fecha ASC
    `, [negocio.id]);

    res.json(resultado.rows);
});

app.get("/reportes/ventas", requerirAccesoNegocio, requerirPermiso(PERMISOS.VER_REPORTES), async (req, res) => {
    try {
        const negocio = await negocioActual(req);
        await asegurarColumnasHistorialVentas();
        const periodo =
            String(req.query.periodo || "mes");
        const desde =
            req.query.desde ? new Date(String(req.query.desde)) : null;
        const hasta =
            req.query.hasta ? new Date(String(req.query.hasta)) : null;
        const usarRango =
            desde && !Number.isNaN(desde.getTime()) &&
            hasta && !Number.isNaN(hasta.getTime());

        // Una compra a credito ligada (historial_id) solo cuenta aqui una
        // vez que ya se liquido por completo -- mientras tenga saldo
        // pendiente, no se cuenta como "venta" en Reportes (decision
        // confirmada con el usuario). Tambien excluye ventas canceladas
        // (ver "Cancelar venta") -- se agrega aqui porque filtroFecha y
        // filtroFechaAnterior ya interpolan esta misma constante, asi
        // que un solo cambio cubre las 9 consultas de este endpoint.
        // Las ventas se guardan en hora UTC y el negocio vive en hora de Mexico: sin esta conversion el "dia" terminaba a las 6 pm y las horas salian corridas.
        const FECHA_MX = "((historial_ventas.fecha AT TIME ZONE 'UTC') AT TIME ZONE 'America/Mexico_City')";
        const AHORA_MX = "(NOW() AT TIME ZONE 'America/Mexico_City')";

        const FILTRO_CREDITO_LIQUIDADO = `
            AND estado = 'completada'
            AND NOT EXISTS (
                SELECT 1 FROM public.movimientos_credito mc
                WHERE mc.historial_id = historial_ventas.id
                AND mc.liquidado_at IS NULL
            )
        `;

        const filtroFecha =
            (usarRango
                ? `AND ${FECHA_MX}::date BETWEEN $2::date AND $3::date`
                : periodo === "dia"
                    ? `AND ${FECHA_MX} >= date_trunc('day', ${AHORA_MX})`
                    : periodo === "semana"
                        ? `AND ${FECHA_MX} >= date_trunc('week', ${AHORA_MX})`
                        : periodo === "anio"
                            ? `AND ${FECHA_MX} >= date_trunc('year', ${AHORA_MX})`
                            : `AND ${FECHA_MX} >= date_trunc('month', ${AHORA_MX})`
            ) + FILTRO_CREDITO_LIQUIDADO;

        const params =
            usarRango
                ? [negocio.id, desde.toISOString().slice(0, 10), hasta.toISOString().slice(0, 10)]
                : [negocio.id];

        let filtroFechaAnterior;
        let paramsAnterior;

        if (usarRango) {
            const duracionDias = Math.max(1, Math.round((hasta.getTime() - desde.getTime()) / 86400000) + 1);
            const anteriorHasta = new Date(desde.getTime() - 86400000);
            const anteriorDesde = new Date(anteriorHasta.getTime() - (duracionDias - 1) * 86400000);
            filtroFechaAnterior = `AND ${FECHA_MX}::date BETWEEN $2::date AND $3::date`;
            paramsAnterior = [negocio.id, anteriorDesde.toISOString().slice(0, 10), anteriorHasta.toISOString().slice(0, 10)];
        } else if (periodo === "dia") {
            filtroFechaAnterior = `AND ${FECHA_MX} >= date_trunc('day', ${AHORA_MX}) - INTERVAL '1 day' AND ${FECHA_MX} < date_trunc('day', ${AHORA_MX})`;
            paramsAnterior = [negocio.id];
        } else if (periodo === "semana") {
            filtroFechaAnterior = `AND ${FECHA_MX} >= date_trunc('week', ${AHORA_MX}) - INTERVAL '7 days' AND ${FECHA_MX} < date_trunc('week', ${AHORA_MX})`;
            paramsAnterior = [negocio.id];
        } else if (periodo === "anio") {
            filtroFechaAnterior = `AND ${FECHA_MX} >= date_trunc('year', ${AHORA_MX}) - INTERVAL '1 year' AND ${FECHA_MX} < date_trunc('year', ${AHORA_MX})`;
            paramsAnterior = [negocio.id];
        } else {
            filtroFechaAnterior = `AND ${FECHA_MX} >= date_trunc('month', ${AHORA_MX}) - INTERVAL '1 month' AND ${FECHA_MX} < date_trunc('month', ${AHORA_MX})`;
            paramsAnterior = [negocio.id];
        }

        filtroFechaAnterior += FILTRO_CREDITO_LIQUIDADO;

        // Las 8 consultas de este bloque (mas la revision de plan) son
        // independientes entre si -- ninguna depende del resultado de
        // otra, solo comparten los mismos parametros ya calculados
        // arriba. Antes se esperaban una por una con await secuencial,
        // lo que sumaba la latencia de cada viaje de ida y vuelta a la
        // base de datos (llegando a tardar mas de 10 segundos en la
        // practica); en paralelo con Promise.all tardan lo mismo que la
        // mas lenta de todas, no la suma de todas.
        const [
            resumen,
            porDia,
            metodosPago,
            porHora,
            productosVendidos,
            ultimas,
            productosVendidosTotal,
            ventasPorCategoria,
            comparativas
        ] = await Promise.all([
            pool.query(`
                SELECT
                    COALESCE(SUM(total), 0) AS total,
                    COUNT(*) AS transacciones,
                    COALESCE(AVG(total), 0) AS ticket_promedio,
                    COALESCE(MAX(total), 0) AS venta_mayor,
                    COALESCE(SUM(descuento), 0) AS descuento_total
                FROM public.historial_ventas
                WHERE negocio_id = $1
                ${filtroFecha}
            `, params),
            pool.query(`
                SELECT
                    TO_CHAR(${FECHA_MX}, 'DD/MM') AS dia,
                    COALESCE(SUM(total), 0) AS total,
                    COUNT(*) AS transacciones
                FROM public.historial_ventas
                WHERE negocio_id = $1
                ${filtroFecha}
                GROUP BY TO_CHAR(${FECHA_MX}, 'DD/MM'), DATE(${FECHA_MX})
                ORDER BY DATE(${FECHA_MX}) ASC
                LIMIT 30
            `, params),
            pool.query(`
                SELECT metodo_pago, COALESCE(SUM(total), 0) AS total, COUNT(*) AS transacciones
                FROM public.historial_ventas
                WHERE negocio_id = $1
                ${filtroFecha}
                GROUP BY metodo_pago
                ORDER BY total DESC
            `, params),
            pool.query(`
                SELECT TO_CHAR(date_trunc('hour', ${FECHA_MX}), 'HH24:00') AS hora,
                       COALESCE(SUM(total), 0) AS total,
                       COUNT(*) AS transacciones
                FROM public.historial_ventas
                WHERE negocio_id = $1
                ${filtroFecha}
                GROUP BY date_trunc('hour', ${FECHA_MX})
                ORDER BY date_trunc('hour', ${FECHA_MX})
            `, params),
            pool.query(`
                SELECT
                    item->>'nombre' AS nombre,
                    COALESCE(SUM((item->>'cantidad')::numeric), 0) AS cantidad,
                    COALESCE(SUM((item->>'importe')::numeric), 0) AS total
                FROM public.historial_ventas,
                     LATERAL jsonb_array_elements(productos) AS item
                WHERE negocio_id = $1
                ${filtroFecha}
                GROUP BY item->>'nombre'
                ORDER BY total DESC
                LIMIT 10
            `, params),
            pool.query(`
                SELECT *
                FROM public.historial_ventas
                WHERE negocio_id = $1
                ${filtroFecha}
                ORDER BY fecha DESC
                LIMIT 12
            `, params),
            pool.query(`
                SELECT COALESCE(SUM((item->>'cantidad')::numeric), 0) AS cantidad
                FROM public.historial_ventas,
                     LATERAL jsonb_array_elements(productos) AS item
                WHERE negocio_id = $1
                ${filtroFecha}
            `, params),
            pool.query(`
                SELECT
                    COALESCE(NULLIF(p.categoria, ''), 'Sin categoria') AS categoria,
                    COALESCE(SUM((item->>'importe')::numeric), 0) AS total
                FROM public.historial_ventas
                CROSS JOIN LATERAL jsonb_array_elements(productos) AS item
                LEFT JOIN public.productos p
                    ON p.id = NULLIF(item->>'id', '')::integer
                    AND p.negocio_id = historial_ventas.negocio_id
                WHERE historial_ventas.negocio_id = $1
                ${filtroFecha}
                GROUP BY 1
                ORDER BY total DESC
                LIMIT 8
            `, params),
            // "reportes.comparativas" es uno de los diferenciadores reales
            // Basico vs Plus -- en vez de bloquear toda la ruta (los demas
            // bloques son basicos, incluidos en todos los planes), se omite
            // solo el bloque de comparacion contra el periodo anterior.
            funcionDelPlan(negocio.id, "reportes.comparativas")
        ]);

        let resumenAnterior = null;
        if (comparativas.incluido) {
            const [resumenAnteriorFila, productosVendidosTotalAnterior] = await Promise.all([
                pool.query(`
                    SELECT
                        COALESCE(SUM(total), 0) AS total,
                        COUNT(*) AS transacciones,
                        COALESCE(AVG(total), 0) AS ticket_promedio
                    FROM public.historial_ventas
                    WHERE negocio_id = $1
                    ${filtroFechaAnterior}
                `, paramsAnterior),
                pool.query(`
                    SELECT COALESCE(SUM((item->>'cantidad')::numeric), 0) AS cantidad
                    FROM public.historial_ventas,
                         LATERAL jsonb_array_elements(productos) AS item
                    WHERE negocio_id = $1
                    ${filtroFechaAnterior}
                `, paramsAnterior)
            ]);

            resumenAnterior = {
                ...resumenAnteriorFila.rows[0],
                productos_vendidos: productosVendidosTotalAnterior.rows[0]?.cantidad || 0
            };
        }

        res.json({
            resumen: {
                ...resumen.rows[0],
                productos_vendidos: productosVendidosTotal.rows[0]?.cantidad || 0
            },
            resumenAnterior,
            porDia: porDia.rows,
            metodosPago: metodosPago.rows,
            porHora: porHora.rows,
            productosVendidos: productosVendidos.rows,
            ventasPorCategoria: ventasPorCategoria.rows,
            ultimas: ultimas.rows
        });
    } catch (error) {
        responderError(res, error);
    }
});

async function inicializarCreditos() {
    await pool.query(`
        CREATE TABLE IF NOT EXISTS public.negocios (
            id SERIAL PRIMARY KEY,
            slug TEXT NOT NULL UNIQUE,
            nombre TEXT NOT NULL,
            giro TEXT NOT NULL DEFAULT 'ferreteria',
            estado TEXT NOT NULL DEFAULT 'activo',
            plan TEXT NOT NULL DEFAULT 'demo',
            telefono TEXT,
            correo TEXT,
            direccion TEXT,
            app_version TEXT,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
    `);

    await pool.query(
        `
        INSERT INTO public.negocios (slug, nombre, giro, estado, plan)
        VALUES ($1, $2, 'ferreteria', 'activo', 'demo')
        ON CONFLICT (slug) DO NOTHING
        `,
        [DEFAULT_NEGOCIO_SLUG, DEFAULT_NEGOCIO_NOMBRE]
    );

    await pool.query(`
        CREATE TABLE IF NOT EXISTS public.licencias (
            id SERIAL PRIMARY KEY,
            negocio_id INTEGER NOT NULL REFERENCES public.negocios(id) ON DELETE CASCADE,
            estado TEXT NOT NULL DEFAULT 'activa',
            plan TEXT NOT NULL DEFAULT 'demo',
            fecha_inicio TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            fecha_vencimiento TIMESTAMPTZ,
            gracia_dias INTEGER NOT NULL DEFAULT 15,
            ultimo_pago_at TIMESTAMPTZ,
            notas TEXT,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            UNIQUE (negocio_id)
        )
    `);

    await pool.query(`
        ALTER TABLE public.licencias
        ADD COLUMN IF NOT EXISTS monto_mensual NUMERIC(12,2) NOT NULL DEFAULT 0
    `);

    await pool.query(`
        ALTER TABLE public.licencias
        ADD COLUMN IF NOT EXISTS license_key TEXT
    `);

    await pool.query(`
        ALTER TABLE public.licencias
        ADD COLUMN IF NOT EXISTS activated_at TIMESTAMPTZ
    `);

    await pool.query(`
        CREATE UNIQUE INDEX IF NOT EXISTS idx_licencias_license_key_unique
        ON public.licencias (license_key)
        WHERE license_key IS NOT NULL
    `);

    await pool.query(`
        UPDATE public.licencias
        SET license_key = 'NXP-' || upper(substr(md5(negocio_id::text || '-' || id::text || '-' || created_at::text), 1, 6)) || '-' ||
                          upper(substr(md5(id::text || '-' || negocio_id::text), 1, 6)) || '-' ||
                          upper(substr(md5(created_at::text || '-' || id::text), 1, 6))
        WHERE license_key IS NULL
    `);

    await pool.query(`
        CREATE TABLE IF NOT EXISTS public.dispositivos (
            id SERIAL PRIMARY KEY,
            negocio_id INTEGER NOT NULL REFERENCES public.negocios(id) ON DELETE CASCADE,
            device_id TEXT NOT NULL,
            nombre_equipo TEXT,
            plataforma TEXT NOT NULL DEFAULT 'windows',
            app_version TEXT,
            estado TEXT NOT NULL DEFAULT 'activo',
            ultimo_checkin_at TIMESTAMPTZ,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            UNIQUE (negocio_id, device_id)
        )
    `);

    await pool.query(`
        ALTER TABLE public.dispositivos
        ADD COLUMN IF NOT EXISTS sync_pendientes INTEGER NOT NULL DEFAULT 0
    `);

    await pool.query(`
        ALTER TABLE public.dispositivos
        ADD COLUMN IF NOT EXISTS sync_errores INTEGER NOT NULL DEFAULT 0
    `);

    await pool.query(`
        ALTER TABLE public.dispositivos
        ADD COLUMN IF NOT EXISTS sync_ultimo_error TEXT
    `);

    await pool.query(`
        ALTER TABLE public.dispositivos
        ADD COLUMN IF NOT EXISTS local_stats JSONB NOT NULL DEFAULT '{}'::jsonb
    `);

    await pool.query(`
        ALTER TABLE public.dispositivos
        ADD COLUMN IF NOT EXISTS os_version TEXT
    `);

    await pool.query(`
        ALTER TABLE public.dispositivos
        ADD COLUMN IF NOT EXISTS arch TEXT
    `);

    await pool.query(`
        ALTER TABLE public.dispositivos
        ADD COLUMN IF NOT EXISTS installed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    `);

    await pool.query(`
        ALTER TABLE public.dispositivos
        ADD COLUMN IF NOT EXISTS last_sync_at TIMESTAMPTZ
    `);

    await pool.query(`
        ALTER TABLE public.dispositivos
        ADD COLUMN IF NOT EXISTS update_latest_version TEXT
    `);

    await pool.query(`
        ALTER TABLE public.dispositivos
        ADD COLUMN IF NOT EXISTS update_available BOOLEAN NOT NULL DEFAULT false
    `);

    await pool.query(`
        CREATE TABLE IF NOT EXISTS public.sync_eventos (
            id BIGSERIAL PRIMARY KEY,
            negocio_id INTEGER NOT NULL REFERENCES public.negocios(id) ON DELETE CASCADE,
            device_id TEXT NOT NULL,
            event_id TEXT NOT NULL,
            tipo TEXT NOT NULL,
            entidad TEXT,
            entidad_id TEXT,
            payload JSONB NOT NULL DEFAULT '{}'::jsonb,
            estado TEXT NOT NULL DEFAULT 'recibido',
            recibido_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            aplicado_at TIMESTAMPTZ,
            error TEXT,
            UNIQUE (negocio_id, event_id)
        )
    `);

    await pool.query(`
        CREATE INDEX IF NOT EXISTS idx_sync_eventos_negocio_recibido
        ON public.sync_eventos (negocio_id, recibido_at DESC)
    `);

    await pool.query(`
        CREATE INDEX IF NOT EXISTS idx_sync_eventos_negocio_device
        ON public.sync_eventos (negocio_id, device_id)
    `);

    await pool.query(`
        CREATE TABLE IF NOT EXISTS public.app_versiones (
            id SERIAL PRIMARY KEY,
            version TEXT NOT NULL,
            canal TEXT NOT NULL DEFAULT 'stable',
            plataforma TEXT NOT NULL DEFAULT 'windows',
            url_descarga TEXT,
            notas TEXT,
            obligatoria BOOLEAN NOT NULL DEFAULT false,
            publicada BOOLEAN NOT NULL DEFAULT false,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            UNIQUE (version, canal, plataforma)
        )
    `);

    await pool.query(`
        ALTER TABLE public.app_versiones
        ADD COLUMN IF NOT EXISTS archivo TEXT
    `);

    await pool.query(`
        ALTER TABLE public.app_versiones
        ADD COLUMN IF NOT EXISTS sha512 TEXT
    `);

    await pool.query(`
        ALTER TABLE public.app_versiones
        ADD COLUMN IF NOT EXISTS tamano_bytes BIGINT
    `);

    await pool.query(
        `
        INSERT INTO public.app_versiones
            (version, canal, plataforma, url_descarga, archivo, notas, obligatoria, publicada)
        VALUES
            ($1, 'stable', 'windows', 'https://github.com/rgus234/ferreteria-pos/releases/download/v' || $1 || '/NexoPOS_Setup_' || $1 || '.exe', 'NexoPOS_Setup_' || $1 || '.exe', 'Version base estable para primer cliente', false, true)
        ON CONFLICT (version, canal, plataforma)
        DO UPDATE SET
            url_descarga = COALESCE(public.app_versiones.url_descarga, EXCLUDED.url_descarga),
            archivo = COALESCE(public.app_versiones.archivo, EXCLUDED.archivo),
            publicada = true
        `,
        [config.appVersion]
    );

    // Version anterior a esta sesion apuntaba a /downloads/ (servido desde public/,
    // que nunca llega a produccion porque el instalador supera el limite de Git).
    // Se corrige para que apunte al release real en GitHub.
    await pool.query(
        `
        UPDATE public.app_versiones
        SET url_descarga = 'https://github.com/rgus234/ferreteria-pos/releases/download/v' || version || '/' || archivo
        WHERE url_descarga LIKE '/downloads/%'
        AND archivo IS NOT NULL
        `
    );

    await pool.query(`
        CREATE TABLE IF NOT EXISTS public.productos (
            id SERIAL PRIMARY KEY,
            nombre TEXT NOT NULL,
            precio NUMERIC(12,2) NOT NULL DEFAULT 0,
            stock NUMERIC(12,3) NOT NULL DEFAULT 0,
            codigo TEXT NOT NULL DEFAULT '',
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
    `);

    await pool.query(`
        ALTER TABLE public.productos
        ADD COLUMN IF NOT EXISTS negocio_id INTEGER REFERENCES public.negocios(id)
    `);

    await pool.query(
        `
        UPDATE public.productos
        SET negocio_id = (SELECT id FROM public.negocios WHERE slug = $1)
        WHERE negocio_id IS NULL
        `,
        [DEFAULT_NEGOCIO_SLUG]
    );

    await pool.query(`
        CREATE TABLE IF NOT EXISTS public.ventas (
            id SERIAL PRIMARY KEY,
            total NUMERIC(12,2) NOT NULL DEFAULT 0,
            fecha TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
    `);

    await pool.query(`
        ALTER TABLE public.ventas
        ADD COLUMN IF NOT EXISTS negocio_id INTEGER REFERENCES public.negocios(id)
    `);

    await pool.query(
        `
        UPDATE public.ventas
        SET negocio_id = (SELECT id FROM public.negocios WHERE slug = $1)
        WHERE negocio_id IS NULL
        `,
        [DEFAULT_NEGOCIO_SLUG]
    );

    await pool.query(`
        CREATE TABLE IF NOT EXISTS public.historial_ventas (
            id SERIAL PRIMARY KEY,
            total NUMERIC(12,2) NOT NULL DEFAULT 0,
            fecha TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
    `);

    await pool.query(`
        ALTER TABLE public.historial_ventas
        ADD COLUMN IF NOT EXISTS negocio_id INTEGER REFERENCES public.negocios(id)
    `);

    await pool.query(
        `
        UPDATE public.historial_ventas
        SET negocio_id = (SELECT id FROM public.negocios WHERE slug = $1)
        WHERE negocio_id IS NULL
        `,
        [DEFAULT_NEGOCIO_SLUG]
    );

    await pool.query(`
        CREATE TABLE IF NOT EXISTS public.usuarios (
            id SERIAL PRIMARY KEY,
            usuario TEXT NOT NULL,
            password TEXT NOT NULL,
            rol TEXT NOT NULL DEFAULT 'Administrador',
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
    `);

    await pool.query(`
        ALTER TABLE public.usuarios
        ADD COLUMN IF NOT EXISTS negocio_id INTEGER REFERENCES public.negocios(id)
    `);

    await pool.query(
        `
        INSERT INTO public.usuarios (negocio_id, usuario, password_hash, rol)
        SELECT id, 'admin', $2, 'Administrador'
        FROM public.negocios
        WHERE slug = $1
        AND NOT EXISTS (
            SELECT 1
            FROM public.usuarios
            WHERE negocio_id = public.negocios.id
            AND usuario = 'admin'
        )
        `,
        [DEFAULT_NEGOCIO_SLUG, hashPassword("1234")]
    );

    await pool.query(
        `
        UPDATE public.usuarios
        SET negocio_id = (SELECT id FROM public.negocios WHERE slug = $1)
        WHERE negocio_id IS NULL
        `,
        [DEFAULT_NEGOCIO_SLUG]
    );

    await pool.query(`
        DO $$
        DECLARE
            constraint_name TEXT;
        BEGIN
            FOR constraint_name IN
                SELECT con.conname
                FROM pg_constraint con
                JOIN pg_class rel ON rel.oid = con.conrelid
                JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
                WHERE nsp.nspname = 'public'
                AND rel.relname = 'usuarios'
                AND con.contype = 'u'
                AND (
                    SELECT array_agg(att.attname ORDER BY att.attnum)
                    FROM unnest(con.conkey) key(attnum)
                    JOIN pg_attribute att
                    ON att.attrelid = rel.oid
                    AND att.attnum = key.attnum
                )::text[] = ARRAY['usuario']::text[]
            LOOP
                EXECUTE format(
                    'ALTER TABLE public.usuarios DROP CONSTRAINT IF EXISTS %I',
                    constraint_name
                );
            END LOOP;
        END $$;
    `);

    await pool.query(`
        CREATE UNIQUE INDEX IF NOT EXISTS idx_usuarios_negocio_usuario_unique
        ON public.usuarios (negocio_id, usuario)
    `);

    await pool.query(`
        ALTER TABLE public.productos
        ADD COLUMN IF NOT EXISTS proveedor TEXT
    `);

    await pool.query(`
        ALTER TABLE public.productos
        ADD COLUMN IF NOT EXISTS ubicacion TEXT
    `);

    await pool.query(`
        ALTER TABLE public.productos
        ADD COLUMN IF NOT EXISTS categoria TEXT
    `);

    await pool.query(`
        ALTER TABLE public.productos
        ADD COLUMN IF NOT EXISTS subcategoria TEXT
    `);

    await pool.query(`
        ALTER TABLE public.productos
        ADD COLUMN IF NOT EXISTS marca TEXT
    `);

    await pool.query(`
        ALTER TABLE public.productos
        ADD COLUMN IF NOT EXISTS descripcion TEXT
    `);

    await pool.query(`
        ALTER TABLE public.productos
        ADD COLUMN IF NOT EXISTS unidad_venta TEXT NOT NULL DEFAULT 'pieza'
    `);

    await pool.query(`
        ALTER TABLE public.productos
        ADD COLUMN IF NOT EXISTS precio_distribuidor NUMERIC(12,2)
    `);

    await pool.query(`
        ALTER TABLE public.productos
        ADD COLUMN IF NOT EXISTS precio_mayoreo NUMERIC(12,2)
    `);

    await pool.query(`
        ALTER TABLE public.productos
        ADD COLUMN IF NOT EXISTS precio_publico NUMERIC(12,2)
    `);

    // Mayoreo: el tercer precio de venta. precio_mayoreo es el medio mayoreo y precio_distribuidor lo que le cuesta a la tienda.
    await pool.query(`
        ALTER TABLE public.productos
        ADD COLUMN IF NOT EXISTS precio_mayor NUMERIC(12,2)
    `);

    await pool.query(`
        ALTER TABLE public.productos
        ADD COLUMN IF NOT EXISTS stock_minimo NUMERIC(12,2) NOT NULL DEFAULT 3
    `);

    await pool.query(`
        ALTER TABLE public.productos
        ADD COLUMN IF NOT EXISTS alta_rotacion TEXT
    `);

    await pool.query(`
        ALTER TABLE public.productos
        ADD COLUMN IF NOT EXISTS tipo_producto TEXT NOT NULL DEFAULT 'catalogo'
    `);

    await pool.query(`
        ALTER TABLE public.productos
        ADD COLUMN IF NOT EXISTS presentacion_compra TEXT
    `);

    await pool.query(`
        ALTER TABLE public.productos
        ADD COLUMN IF NOT EXISTS factor_conversion NUMERIC(12,3)
    `);

    await pool.query(`
        ALTER TABLE public.productos
        ADD COLUMN IF NOT EXISTS bascula_digital TEXT NOT NULL DEFAULT 'no'
    `);

    await pool.query(`
        CREATE TABLE IF NOT EXISTS public.producto_codigos (
            id SERIAL PRIMARY KEY,
            negocio_id INTEGER REFERENCES public.negocios(id),
            producto_id INTEGER NOT NULL
                REFERENCES public.productos(id)
                ON DELETE CASCADE,
            codigo TEXT NOT NULL,
            tipo TEXT NOT NULL DEFAULT 'alterno',
            proveedor TEXT,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            UNIQUE(producto_id, codigo, tipo)
        )
    `);

    await pool.query(`
        ALTER TABLE public.producto_codigos
        ADD COLUMN IF NOT EXISTS negocio_id INTEGER REFERENCES public.negocios(id)
    `);

    await pool.query(`
        UPDATE public.producto_codigos pc
        SET negocio_id = p.negocio_id
        FROM public.productos p
        WHERE pc.producto_id = p.id
        AND pc.negocio_id IS NULL
    `);

    await pool.query(`
        INSERT INTO public.producto_codigos
        (
            negocio_id,
            producto_id,
            codigo,
            tipo,
            proveedor
        )
        SELECT
            negocio_id,
            id,
            regexp_replace(COALESCE(codigo, ''), '[^a-zA-Z0-9]', '', 'g'),
            'barra',
            proveedor
        FROM public.productos
        WHERE regexp_replace(COALESCE(codigo, ''), '[^a-zA-Z0-9]', '', 'g') <> ''
          AND COALESCE(codigo, '') !~* '^\\d{3,4}S?-(\\.250|\\.500|1|4|19)$'
        ON CONFLICT DO NOTHING
    `);

    await pool.query(`
        CREATE TABLE IF NOT EXISTS public.reglas_precios_proveedor (
            id SERIAL PRIMARY KEY,
            negocio_id INTEGER NOT NULL REFERENCES public.negocios(id),
            proveedor TEXT NOT NULL,
            margen_general NUMERIC(6,2),
            redondeo TEXT NOT NULL DEFAULT 'ninguno',
            margenes_categoria JSONB NOT NULL DEFAULT '{}'::jsonb,
            margenes_producto JSONB NOT NULL DEFAULT '{}'::jsonb,
            actualizado_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            UNIQUE(negocio_id, proveedor)
        )
    `);

    await pool.query(`
        CREATE TABLE IF NOT EXISTS public.clientes_credito (
            id SERIAL PRIMARY KEY,
            negocio_id INTEGER REFERENCES public.negocios(id),
            nombre TEXT NOT NULL,
            telefono TEXT,
            limite_credito NUMERIC(12,2) NOT NULL DEFAULT 0,
            activo BOOLEAN NOT NULL DEFAULT true,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
    `);

    await pool.query(`
        ALTER TABLE public.clientes_credito
        ADD COLUMN IF NOT EXISTS negocio_id INTEGER REFERENCES public.negocios(id)
    `);

    await pool.query(
        `
        UPDATE public.clientes_credito
        SET negocio_id = (SELECT id FROM public.negocios WHERE slug = $1)
        WHERE negocio_id IS NULL
        `,
        [DEFAULT_NEGOCIO_SLUG]
    );

    await pool.query(`
        ALTER TABLE public.clientes_credito
        ADD COLUMN IF NOT EXISTS fecha_vencimiento DATE
    `);

    await pool.query(`
        CREATE TABLE IF NOT EXISTS public.movimientos_credito (
            id SERIAL PRIMARY KEY,
            negocio_id INTEGER REFERENCES public.negocios(id),
            cliente_id INTEGER NOT NULL
                REFERENCES public.clientes_credito(id)
                ON DELETE CASCADE,
            tipo TEXT NOT NULL
                CHECK (tipo IN ('venta', 'abono')),
            referencia TEXT,
            concepto TEXT NOT NULL DEFAULT '',
            monto NUMERIC(12,2) NOT NULL
                CHECK (monto > 0),
            fecha TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
    `);

    await pool.query(`
        ALTER TABLE public.movimientos_credito
        ADD COLUMN IF NOT EXISTS negocio_id INTEGER REFERENCES public.negocios(id)
    `);

    await pool.query(`
        UPDATE public.movimientos_credito m
        SET negocio_id = c.negocio_id
        FROM public.clientes_credito c
        WHERE m.cliente_id = c.id
        AND m.negocio_id IS NULL
    `);

    await pool.query(`
        ALTER TABLE public.movimientos_credito
        ADD COLUMN IF NOT EXISTS productos JSONB NOT NULL DEFAULT '[]'::jsonb
    `);

    await asegurarColumnasMovimientosCredito();

    await pool.query(`
        CREATE TABLE IF NOT EXISTS public.proveedores (
            id SERIAL PRIMARY KEY,
            negocio_id INTEGER REFERENCES public.negocios(id),
            nombre TEXT NOT NULL,
            contacto TEXT,
            telefono TEXT,
            correo TEXT,
            notas TEXT,
            activo BOOLEAN NOT NULL DEFAULT true,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
    `);

    await pool.query(`
        ALTER TABLE public.proveedores
        ADD COLUMN IF NOT EXISTS negocio_id INTEGER REFERENCES public.negocios(id)
    `);

    await pool.query(
        `
        UPDATE public.proveedores
        SET negocio_id = (SELECT id FROM public.negocios WHERE slug = $1)
        WHERE negocio_id IS NULL
        `,
        [DEFAULT_NEGOCIO_SLUG]
    );
}
cargarModulosPOS({
    app,
    pool,
    normalizarCodigo,
    requerirAccesoNegocio,
    requerirSesionCuenta,
    firmarTokenImagen,
});

async function migrarPasswordsUsuariosPlano() {
    const pendientes = await pool.query(
        `
        SELECT id, password
        FROM public.usuarios
        WHERE password_hash IS NULL
        AND password IS NOT NULL
        `
    );

    for (const fila of pendientes.rows) {
        await pool.query(
            `
            UPDATE public.usuarios
            SET password_hash = $1
            WHERE id = $2
            `,
            [hashPassword(fila.password), fila.id]
        );
    }

    if (pendientes.rows.length > 0) {
        console.log(`Migradas ${pendientes.rows.length} contrasenas a hash`);
    }
}

inicializarCreditos()
    .then(() => migrarPasswordsUsuariosPlano())
    .then(() => {
        app.listen(PORT, () => {
            console.log(
                `Servidor corriendo en puerto ${PORT}`
            );
        });
    })
    .catch(error => {
        console.log(
            "Error inicializando creditos:",
            error
        );
        process.exit(1);
    });
