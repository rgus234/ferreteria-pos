// Saldo prepagado de recargas por negocio ("cupo"). Sirve para que el dueño de Nexo (la cuenta de Taecel es suya) venda su saldo a otros negocios
// mientras ellos no tienen su propia cuenta de Taecel: el negocio paga por adelantado, el dueño le abona aqui, y cada recarga le resta.
//   - Un negocio SIN fila en recargas_cupo vende sin limite (es de la cuenta duena, como hasta ahora).
//   - Un negocio CON fila solo puede vender mientras le alcance el saldo; lo que se descuenta es el monto menos su descuento (descuento_pct).
//   - Si la recarga falla, el saldo se devuelve una sola vez.
// El dinero real vive en Taecel; esta tabla solo lleva la cuenta de lo que cada negocio ya pago.

let listo = false;

const redondear = n => Math.round(n * 100) / 100;

async function asegurarTablas(pool) {
    if (listo) return;

    await pool.query(`
        CREATE TABLE IF NOT EXISTS public.recargas_cupo (
            negocio_id INTEGER PRIMARY KEY,
            saldo NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (saldo >= 0),
            descuento_pct NUMERIC(5, 2) NOT NULL DEFAULT 0 CHECK (descuento_pct >= 0 AND descuento_pct <= 20),
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
    `);
    await pool.query(`
        CREATE TABLE IF NOT EXISTS public.recargas_cupo_mov (
            id SERIAL PRIMARY KEY,
            negocio_id INTEGER NOT NULL,
            tipo TEXT NOT NULL,
            monto NUMERIC(12, 2) NOT NULL,
            saldo_despues NUMERIC(12, 2) NOT NULL,
            nota TEXT,
            transaccion_id INTEGER,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
    `);
    // Comision que el dueño le regala en saldo extra cada vez que le pasa saldo (se recuerda por negocio).
    await pool.query(`ALTER TABLE public.recargas_cupo ADD COLUMN IF NOT EXISTS comision_pct NUMERIC(5, 2) NOT NULL DEFAULT 0`);
    await pool.query(`CREATE INDEX IF NOT EXISTS recargas_cupo_mov_negocio_idx ON public.recargas_cupo_mov (negocio_id, created_at DESC)`);
    listo = true;
}

async function obtener(pool, negocioId) {
    await asegurarTablas(pool);
    const fila = (await pool.query(`SELECT negocio_id, saldo, descuento_pct FROM public.recargas_cupo WHERE negocio_id = $1`, [negocioId])).rows[0];
    return fila ? { negocioId: fila.negocio_id, saldo: Number(fila.saldo), descuentoPct: Number(fila.descuento_pct) } : null;
}

// Lo que cuesta una recarga a un negocio con cupo: el monto menos su descuento. Un servicio o tarjeta cuesta el monto mas su cargo, sin descuento.
function costo(cupo, { monto, cargo = 0, esRecarga }) {
    return esRecarga ? redondear(monto * (1 - cupo.descuentoPct / 100)) : redondear(monto + cargo);
}

// Descuenta de golpe y solo si alcanza (una sola sentencia: dos recargas a la vez no pueden gastar el mismo saldo). Regresa null si no alcanza.
async function reservar(pool, negocioId, importe, nota) {
    const fila = (await pool.query(
        `UPDATE public.recargas_cupo SET saldo = saldo - $2, updated_at = NOW() WHERE negocio_id = $1 AND saldo >= $2 RETURNING saldo`,
        [negocioId, importe]
    )).rows[0];

    if (!fila) return null;

    return { saldoDespues: Number(fila.saldo), importe, nota };
}

// Regresa lo reservado cuando la operacion ni siquiera llego a registrarse (no deja movimiento: nunca se anoto el consumo).
async function liberar(pool, negocioId, importe) {
    await pool.query(`UPDATE public.recargas_cupo SET saldo = saldo + $2, updated_at = NOW() WHERE negocio_id = $1`, [negocioId, importe]);
}

async function anotar(pool, negocioId, tipo, monto, saldoDespues, nota, transaccionId) {
    await pool.query(
        `INSERT INTO public.recargas_cupo_mov (negocio_id, tipo, monto, saldo_despues, nota, transaccion_id) VALUES ($1, $2, $3, $4, $5, $6)`,
        [negocioId, tipo, monto, saldoDespues, nota || null, transaccionId || null]
    );
}

// Devuelve lo cobrado por una transaccion que no se completo. Marca la transaccion para que no se devuelva dos veces.
async function devolver(pool, transaccion) {
    if (!transaccion || transaccion.cupo_cobrado == null) return false;

    const marcada = (await pool.query(
        `UPDATE public.recargas_transacciones SET cupo_devuelto = TRUE WHERE id = $1 AND cupo_cobrado IS NOT NULL AND cupo_devuelto = FALSE RETURNING cupo_cobrado`,
        [transaccion.id]
    )).rows[0];

    if (!marcada) return false;

    const importe = Number(marcada.cupo_cobrado);
    const fila = (await pool.query(`UPDATE public.recargas_cupo SET saldo = saldo + $2, updated_at = NOW() WHERE negocio_id = $1 RETURNING saldo`, [transaccion.negocio_id, importe])).rows[0];

    if (fila) await anotar(pool, transaccion.negocio_id, "devolucion", importe, Number(fila.saldo), "Recarga no completada", transaccion.id);

    return true;
}

// El dueño de Nexo abona lo que el negocio le pago (monto > 0) o corrige (monto < 0). Crea la cuenta la primera vez. descuentoPct es opcional.
async function abonar(pool, { negocioId, monto, descuentoPct, comisionPct, nota }) {
    await asegurarTablas(pool);

    const importe = redondear(Number(monto) || 0);
    const descuento = descuentoPct == null || descuentoPct === "" ? null : Number(descuentoPct);

    if (descuento != null && (!Number.isFinite(descuento) || descuento < 0 || descuento > 20)) throw Object.assign(new Error("El descuento va de 0% a 20%."), { httpStatus: 400 });
    const comision = comisionPct == null || comisionPct === "" ? null : Number(comisionPct);
    if (comision != null && (!Number.isFinite(comision) || comision < 0 || comision > 20)) throw Object.assign(new Error("La comisión va de 0% a 20%."), { httpStatus: 400 });
    if (Math.abs(importe) > 100000) throw Object.assign(new Error("El monto es demasiado grande."), { httpStatus: 400 });
    if (importe === 0 && descuento == null && comision == null) throw Object.assign(new Error("Pon un monto o un descuento."), { httpStatus: 400 });

    await pool.query(`INSERT INTO public.recargas_cupo (negocio_id, saldo, descuento_pct) VALUES ($1, 0, COALESCE($2, 0)) ON CONFLICT (negocio_id) DO NOTHING`, [negocioId, descuento]);

    const guardada = (await pool.query(`UPDATE public.recargas_cupo SET comision_pct = COALESCE($2, comision_pct) WHERE negocio_id = $1 RETURNING comision_pct`, [negocioId, comision])).rows[0];
    const pct = Number(guardada?.comision_pct) || 0;
    // El extra solo va cuando se le pasa saldo; al quitarle no se regala nada.
    const extra = importe > 0 ? redondear(importe * pct / 100) : 0;

    const fila = (await pool.query(
        `UPDATE public.recargas_cupo SET saldo = saldo + $2, descuento_pct = COALESCE($3, descuento_pct), updated_at = NOW()
          WHERE negocio_id = $1 AND saldo + $2 >= 0 RETURNING saldo, descuento_pct`,
        [negocioId, redondear(importe + extra), descuento]
    )).rows[0];

    if (!fila) throw Object.assign(new Error("Ese ajuste dejaría el saldo en negativo."), { httpStatus: 400 });

    // Dos renglones: lo que pago (abono) y lo que se le regalo (comision), para que "ha pagado" y la ganancia salgan bien.
    if (importe !== 0) await anotar(pool, negocioId, importe > 0 ? "abono" : "ajuste", importe, redondear(Number(fila.saldo) - extra), nota);
    if (extra > 0) await anotar(pool, negocioId, "comision", extra, Number(fila.saldo), `Comisión ${pct}%`);

    return { saldo: Number(fila.saldo), descuentoPct: Number(fila.descuento_pct), comisionPct: pct, extra };
}

async function listar(pool) {
    await asegurarTablas(pool);

    return (await pool.query(
        `SELECT c.negocio_id, n.nombre, c.saldo, c.descuento_pct, c.comision_pct, c.updated_at,
                COALESCE((SELECT SUM(m.monto) FROM public.recargas_cupo_mov m WHERE m.negocio_id = c.negocio_id AND m.tipo = 'abono'), 0) AS abonado_total
           FROM public.recargas_cupo c LEFT JOIN public.negocios n ON n.id = c.negocio_id
          ORDER BY c.updated_at DESC LIMIT 200`
    )).rows.map(f => ({ negocioId: f.negocio_id, nombre: f.nombre, saldo: Number(f.saldo), descuentoPct: Number(f.descuento_pct), comisionPct: Number(f.comision_pct), abonadoTotal: Number(f.abonado_total), actualizado: f.updated_at }));
}

async function movimientos(pool, negocioId, limite = 30) {
    await asegurarTablas(pool);

    return (await pool.query(
        `SELECT tipo, monto, saldo_despues, nota, transaccion_id, created_at FROM public.recargas_cupo_mov WHERE negocio_id = $1 ORDER BY id DESC LIMIT $2`,
        [negocioId, limite]
    )).rows.map(f => ({ tipo: f.tipo, monto: Number(f.monto), saldoDespues: Number(f.saldo_despues), nota: f.nota || "", transaccionId: f.transaccion_id, t: new Date(f.created_at).getTime() }));
}

module.exports = { asegurarTablas, obtener, costo, reservar, liberar, anotar, devolver, abonar, listar, movimientos };
