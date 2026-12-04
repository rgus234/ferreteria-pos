// Cajas que se quedaron abiertas de un dia para otro (caso real: un turno abierto 70 dias, "1685 horas").
// Los dias se cuentan por calendario de Mexico: abierta ayer = 1 dia, aunque hayan pasado pocas horas.
// No se cierran solas: el programa no sabe cuanto dinero hay en el cajon.
const { enviarPushADuenoDelNegocio, VAPID_CONFIGURADO } = require("./push-server");

const ZONA = "America/Mexico_City";
const INTERVALO_REVISION_MS = 60 * 60 * 1000;
const HORA_MINIMA_AVISO = 7;

const fechaMexico = fecha => new Intl.DateTimeFormat("en-CA", { timeZone: ZONA, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(fecha));
const diasAbierta = (abiertoAt, ahora = new Date()) => Math.max(0, Math.round((Date.parse(fechaMexico(ahora)) - Date.parse(fechaMexico(abiertoAt))) / 86400000));
const fechaLarga = fecha => new Intl.DateTimeFormat("es-MX", { timeZone: ZONA, weekday: "long", day: "numeric", month: "long" }).format(new Date(fecha)).replace(",", "");

// null si la caja es de hoy; si no, desde cuando y las ventas de HOY (las tarjetas de Caja suman todo el turno).
async function avisoCajaOlvidada(client, turno) {
    const dias = turno ? diasAbierta(turno.abierto_at) : 0;
    if (!dias) return null;

    const hoy = (await client.query(
        `SELECT COALESCE(SUM(total), 0) AS total, COUNT(*)::int AS n FROM public.historial_ventas
          WHERE negocio_id = $1 AND turno_id = $2 AND estado = 'completada'
            AND ((fecha AT TIME ZONE 'UTC') AT TIME ZONE '${ZONA}')::date = (NOW() AT TIME ZONE '${ZONA}')::date`,
        [turno.negocio_id, turno.id]
    )).rows[0];

    return { dias, desde: fechaLarga(turno.abierto_at), usuario: turno.usuario || "", ventasHoy: Number(hoy.total), transaccionesHoy: hoy.n };
}

let tablaLista = false;

// Un solo aviso al celular del dueno por cada caja olvidada (juntando las de un mismo negocio).
async function revisarCajasOlvidadas(pool, { enviar = enviarPushADuenoDelNegocio, negocioId = null, ahora = new Date() } = {}) {
    const hora = Number(new Intl.DateTimeFormat("en-GB", { timeZone: ZONA, hour: "2-digit", hour12: false }).format(ahora));
    if (hora < HORA_MINIMA_AVISO) return 0;

    if (!tablaLista) {
        await pool.query(`CREATE TABLE IF NOT EXISTS public.avisos_caja_olvidada (turno_id INTEGER PRIMARY KEY, enviado_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`);
        tablaLista = true;
    }

    const abiertas = (await pool.query(
        `SELECT t.id, t.negocio_id, t.usuario, t.abierto_at FROM public.turnos_caja t
          WHERE t.estado = 'abierto' AND ($1::integer IS NULL OR t.negocio_id = $1)
            AND (t.abierto_at AT TIME ZONE '${ZONA}')::date < ($2::timestamptz AT TIME ZONE '${ZONA}')::date
            AND NOT EXISTS (SELECT 1 FROM public.avisos_caja_olvidada a WHERE a.turno_id = t.id)
          ORDER BY t.negocio_id, t.abierto_at`,
        [negocioId, ahora]
    )).rows;

    const porNegocio = new Map();
    for (const turno of abiertas) {
        // Se marca antes de mandar: si dos procesos revisan a la vez, solo uno avisa.
        const marcado = await pool.query("INSERT INTO public.avisos_caja_olvidada (turno_id) VALUES ($1) ON CONFLICT DO NOTHING RETURNING turno_id", [turno.id]);
        if (!marcado.rows.length) continue;
        porNegocio.set(turno.negocio_id, [...(porNegocio.get(turno.negocio_id) || []), turno]);
    }

    for (const [id, turnos] of porNegocio) {
        const detalle = turnos.map(t => `${t.usuario || "Sin nombre"}, desde el ${fechaLarga(t.abierto_at)}`).join("; ");
        await Promise.resolve(enviar(pool, id, {
            titulo: turnos.length === 1 ? "Una caja se quedo abierta" : `${turnos.length} cajas se quedaron abiertas`,
            cuerpo: `${detalle}. Cuenta el dinero y cierrala.`,
            url: "/dueno?ir=caja"
        })).catch(error => console.warn("[caja-olvidada] No se pudo avisar:", error.message));
    }

    return porNegocio.size;
}

function instalar(app, pool) {
    // Sin llaves de notificaciones (equipo local, copia aislada) no se revisa: marcaria avisos que nunca se mandaron.
    if (!VAPID_CONFIGURADO) return;

    const correr = () => revisarCajasOlvidadas(pool).catch(error => console.log("[caja-olvidada] Error revisando cajas:", error.message));
    correr();
    setInterval(correr, INTERVALO_REVISION_MS).unref();
}

module.exports = instalar;
Object.assign(module.exports, { diasAbierta, fechaLarga, avisoCajaOlvidada, revisarCajasOlvidadas });
