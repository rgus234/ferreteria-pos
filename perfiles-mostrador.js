// Nexo Mostrador (solo_mostrador): los perfiles de "Mi equipo" (celulares) son las mismas personas en la computadora.
// Cada miembro aprobado tiene su "empleado" ligado (equipo_miembro_id) y entra en la computadora con el mismo NIP, sin lista
// de perfiles. pin_hash = 'equipo' significa "usa el NIP del celular"; si el dueño le pone otro en Usuarios, ese manda.
const { verificarPassword } = require("./password-utils");

const DEL_EQUIPO = "equipo";
// Lo mismo que puede hacer desde su celular: ver y meter mercancia. Nada de ventas, reportes ni ajustes del negocio.
const PERMISOS_EQUIPO = { inicio: true, inventario: true, inventarioBajo: true, proveedores: true, puntoVenta: false, reportes: false, clientes: false, catalogo: false, recepcion: false, caja: false, finanzas: false, pedidos: false, ajustes: false, dueno: false, configuracion: false };

let lista = false;
async function asegurar(pool) {
    if (lista) return;
    await pool.query(`ALTER TABLE public.empleados ADD COLUMN IF NOT EXISTS equipo_miembro_id INTEGER`);
    lista = true;
}

async function esMostrador(pool, negocioId) {
    return (await pool.query(`SELECT 1 FROM public.negocios WHERE id = $1 AND funciones_beta->>'solo_mostrador' = 'true'`, [negocioId])).rowCount > 0;
}

// Da de alta a los aprobados que aun no estan en la computadora y apaga a los que ya se dieron de baja en el equipo.
async function sincronizar(pool, negocioId) {
    await asegurar(pool);
    if (!(await esMostrador(pool, negocioId))) return false;
    const hayEquipo = (await pool.query(`SELECT to_regclass('public.equipo_miembros') AS t`)).rows[0].t;
    if (!hayEquipo) return true;
    // Sin un Administrador en la computadora no se pasa a nadie: el dueño se quedaria sin forma de entrar.
    await pool.query(
        `INSERT INTO public.empleados (negocio_id, nombre, rol, pin_hash, color_avatar, permisos, widgets, equipo_miembro_id)
         SELECT m.negocio_id, m.nombre, 'Inventario', $2, '#1f62c4', $3::jsonb, '{}'::jsonb, m.id
         FROM public.equipo_miembros m
         WHERE m.negocio_id = $1 AND m.estado = 'activo' AND NOT m.solo_recargas
           AND EXISTS (SELECT 1 FROM public.empleados a WHERE a.negocio_id = m.negocio_id AND a.activo AND a.rol = 'Administrador')
           AND NOT EXISTS (SELECT 1 FROM public.empleados e WHERE e.negocio_id = m.negocio_id AND e.equipo_miembro_id = m.id)`,
        [negocioId, DEL_EQUIPO, JSON.stringify(PERMISOS_EQUIPO)]
    );
    await pool.query(
        `UPDATE public.empleados e SET activo = false
         WHERE e.negocio_id = $1 AND e.activo AND e.equipo_miembro_id IS NOT NULL
           AND NOT EXISTS (SELECT 1 FROM public.equipo_miembros m WHERE m.id = e.equipo_miembro_id AND m.estado = 'activo')`,
        [negocioId]
    );
    return true;
}

async function nipCorrecto(pool, empleado, nip) {
    if (empleado.pin_hash !== DEL_EQUIPO) return verificarPassword(nip, empleado.pin_hash);
    const { pinCorrecto } = require("./equipo-miembros");
    const m = (await pool.query(`SELECT pin_hash FROM public.equipo_miembros WHERE id = $1 AND negocio_id = $2 AND estado = 'activo'`, [empleado.equipo_miembro_id, empleado.negocio_id])).rows[0];
    return Boolean(m && pinCorrecto(nip, m.pin_hash));
}

// Quienes tienen ese NIP (normalmente uno).
async function porNip(pool, negocioId, nip) {
    const filas = (await pool.query(`SELECT * FROM public.empleados WHERE negocio_id = $1 AND activo = true ORDER BY id`, [negocioId])).rows;
    const hallados = [];
    for (const fila of filas) if (await nipCorrecto(pool, fila, nip)) hallados.push(fila);
    return hallados;
}

// Al registrarse desde el celular: el NIP identifica a la persona en la computadora, asi que no puede repetirse.
async function nipOcupado(pool, negocioId, nip) {
    await asegurar(pool);
    if (!(await esMostrador(pool, negocioId))) return false;
    const { pinCorrecto } = require("./equipo-miembros");
    const miembros = (await pool.query(`SELECT pin_hash FROM public.equipo_miembros WHERE negocio_id = $1 AND estado IN ('pendiente', 'activo') AND NOT solo_recargas`, [negocioId])).rows;
    if (miembros.some(m => pinCorrecto(nip, m.pin_hash))) return true;
    const propios = (await pool.query(`SELECT pin_hash FROM public.empleados WHERE negocio_id = $1 AND activo AND pin_hash <> $2`, [negocioId, DEL_EQUIPO])).rows;
    return propios.some(e => verificarPassword(nip, e.pin_hash));
}

module.exports = { asegurar, sincronizar, nipCorrecto, porNip, nipOcupado };
