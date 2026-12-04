// "Un solo cajon" (funciones_beta.caja_compartida): el negocio tiene UNA caja abierta a la vez, sea de quien sea.
// En el cambio de turno se ENTREGA: se cierra la del que sale (con lo contado) y se abre la del que entra, con su PIN.
// Sin la funcion, cada empleado sigue con su propia caja como siempre.
const { verificarPassword } = require("./password-utils");
const { diasAbierta, fechaLarga } = require("./caja-olvidada");

const ZONA = "America/Mexico_City";

async function cajaCompartida(client, negocioId) {
    const r = await client.query(
        `SELECT 1 FROM public.negocios n WHERE id = $1 AND to_jsonb(n) -> 'funciones_beta' ->> 'caja_compartida' = 'true'`,
        [negocioId]
    );
    return r.rows.length > 0;
}

// De quien es la caja que hay que buscar: en un cajon compartido, la del negocio.
const duenoDeCaja = async (client, negocioId, empleadoId) => (empleadoId && await cajaCompartida(client, negocioId) ? null : empleadoId);

const intentos = new Map();
const MAXIMO_INTENTOS = 6;
const VENTANA_MS = 5 * 60 * 1000;

// Devuelve el empleado si su PIN es correcto. Frena los intentos repetidos.
async function empleadoConPin(client, negocioId, empleadoId, pin) {
    const clave = `${negocioId}:${empleadoId}`;
    const previo = intentos.get(clave);
    if (previo && previo.n >= MAXIMO_INTENTOS && Date.now() - previo.desde < VENTANA_MS) return { bloqueado: true };

    const fila = (await client.query("SELECT id, nombre, pin_hash FROM public.empleados WHERE id = $1 AND negocio_id = $2 AND activo = true", [empleadoId, negocioId])).rows[0];
    if (fila && String(pin || "") && verificarPassword(String(pin), fila.pin_hash)) {
        intentos.delete(clave);
        return { empleado: fila };
    }

    intentos.set(clave, previo && Date.now() - previo.desde < VENTANA_MS ? { n: previo.n + 1, desde: previo.desde } : { n: 1, desde: Date.now() });
    return {};
}

// Las cajas de hoy (abiertas o cerradas hoy), para ver manana y tarde juntas.
async function cajasDeHoy(client, negocioId, resumenTurno) {
    const turnos = (await client.query(
        `SELECT * FROM public.turnos_caja
          WHERE negocio_id = $1
            AND (estado = 'abierto' OR (cerrado_at AT TIME ZONE '${ZONA}')::date = (NOW() AT TIME ZONE '${ZONA}')::date)
          ORDER BY abierto_at`,
        [negocioId]
    )).rows;

    const filas = [];
    for (const t of turnos) {
        const abierta = t.estado === "abierto";
        filas.push({
            id: t.id, usuario: t.usuario || "Sin nombre", abierta, abiertoAt: t.abierto_at, cerradoAt: t.cerrado_at,
            ventas: abierta ? (await resumenTurno(t, client)).ventas : Number(t.ventas_calculadas),
            diferencia: abierta ? null : Number(t.diferencia)
        });
    }
    return filas;
}

// Candado (solo con un cajon): no se vende sobre una caja de un dia anterior hasta contarla y cerrarla,
// salvo que un administrador lo autorice con su PIN (vale por ese dia).
async function cajaDeAyerSinAutorizar(client, negocioId) {
    if (!(await cajaCompartida(client, negocioId))) return null;

    const turno = (await client.query("SELECT id, usuario, abierto_at FROM public.turnos_caja WHERE negocio_id = $1 AND estado = 'abierto' ORDER BY abierto_at DESC LIMIT 1", [negocioId])).rows[0];
    if (!turno || !diasAbierta(turno.abierto_at)) return null;

    const autorizada = await client.query(
        `SELECT 1 FROM public.bitacora_acciones
          WHERE negocio_id = $1 AND accion = 'caja_vieja_autorizada' AND detalle ->> 'turnoId' = $2
            AND (created_at AT TIME ZONE '${ZONA}')::date = (NOW() AT TIME ZONE '${ZONA}')::date LIMIT 1`,
        [negocioId, String(turno.id)]
    );
    if (autorizada.rows.length) return null;

    return { turnoId: turno.id, usuario: turno.usuario || "", desde: fechaLarga(turno.abierto_at) };
}

module.exports = { cajaDeAyerSinAutorizar, cajaCompartida, duenoDeCaja, empleadoConPin, cajasDeHoy };
