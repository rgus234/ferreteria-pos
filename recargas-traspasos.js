// Traspasos de saldo de Taecel (metodo traspasoPago): mover dinero entre la cuenta de la distribuidora (la de Gustavo) y las cuentas de su red (La Rinconada...).
// Es DINERO REAL, asi que todo esta cerrado con candados:
//   * Solo el administrador (clave o sesion), y solo con TAECEL_MODO=produccion (en pruebas no se mueve nada).
//   * El destino NUNCA se escribe a mano: es la cuenta de un negocio dado de alta en recargas_cuentas, o la cuenta de la distribuidora para recuperar.
//   * Tope por operacion, saldo revisado antes de mandar, un solo traspaso a la vez por cuenta de origen.
//   * Cada intento queda en recargas_traspasos ANTES de mandarse. Un "token" por intento evita que un doble clic o un reintento cobre dos veces,
//     y si Taecel no contesta el traspaso queda "incierto" (no se da por fallido ni se repite solo): se revisa en Taecel (Mi Red) antes de repetir.
//
//   GET  /admin/api/traspasos             -> { modo, cuentaDistribuidora, cuentas: [{ negocioId, nombre, cuentaId }], historial }
//   GET  /admin/api/traspasos/saldos      -> saldo de la distribuidora y de cada cuenta de la red (consulta a Taecel)
//   POST /admin/api/traspasos             -> { token, direccion: "enviar"|"recuperar", negocioId, bolsa: 1|2, monto, nota? }
//
// "enviar": sale de la cuenta de la distribuidora hacia la del negocio. "recuperar": sale de la cuenta del negocio (con sus propias claves, cifradas en el
// servidor) hacia la distribuidora. Los claves nunca llegan a la pantalla.

const { responderError } = require("./error-utils");
const { crearCliente, mensajeDeError, montoDeTexto } = require("./taecel-cliente");
const cuentas = require("./recargas-cuentas");
const { config } = require("./config");

const TOPE_POR_TRASPASO = 10000;
const CUENTA_DISTRIBUIDORA = "383875";
const BOLSAS = { 1: "tiempo aire", 2: "servicios" };

let tablaLista = false;

async function asegurarTabla(pool) {
    if (tablaLista) return;

    await pool.query(`
        CREATE TABLE IF NOT EXISTS public.recargas_traspasos (
            id SERIAL PRIMARY KEY,
            token TEXT NOT NULL UNIQUE,
            direccion TEXT NOT NULL CHECK (direccion IN ('enviar', 'recuperar')),
            negocio_id INTEGER,
            cuenta_origen TEXT NOT NULL,
            cuenta_destino TEXT NOT NULL,
            bolsa INTEGER NOT NULL,
            monto NUMERIC(12, 2) NOT NULL,
            nota TEXT NOT NULL DEFAULT '',
            estado TEXT NOT NULL DEFAULT 'enviando' CHECK (estado IN ('enviando', 'aplicado', 'fallido', 'incierto')),
            folio TEXT,
            taecel_id TEXT,
            saldo_origen NUMERIC(12, 2),
            saldo_destino NUMERIC(12, 2),
            codigo_error INTEGER,
            mensaje TEXT,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
    `);
    tablaLista = true;
}

const dosDecimales = n => Math.round(Number(n) * 100) / 100;

const filaPublica = f => ({
    id: f.id, direccion: f.direccion, negocioId: f.negocio_id, nombre: f.nombre || null, cuentaDestino: f.cuenta_destino, bolsa: f.bolsa, bolsaTexto: BOLSAS[f.bolsa] || "",
    monto: Number(f.monto), nota: f.nota, estado: f.estado, mensaje: f.mensaje || "", saldoOrigen: f.saldo_origen != null ? Number(f.saldo_origen) : null,
    saldoDestino: f.saldo_destino != null ? Number(f.saldo_destino) : null, fecha: f.created_at
});

function saldoDeBolsa(datos, bolsa) {
    const lista = Array.isArray(datos) ? datos : [];
    const fila = lista.find(b => String(b.Bolsa || "").toLowerCase().includes(bolsa === 1 ? "tiempo" : "servicio"));
    return fila ? montoDeTexto(fila.Saldo) : null;
}

function instalar(app, pool, opciones = {}) {
    const entorno = opciones.entorno || process.env;
    const enProduccion = String(entorno.TAECEL_MODO || "pruebas").toLowerCase() === "produccion";
    const hayCredenciales = Boolean(entorno.TAECEL_URL && entorno.TAECEL_KEY && entorno.TAECEL_NIP);
    const cuentaDistribuidora = String(entorno.TAECEL_CUENTA_ID || CUENTA_DISTRIBUIDORA);
    const urlRegistro = entorno.TAECEL_REGISTRO_URL ? { urlRegistro: entorno.TAECEL_REGISTRO_URL } : {};
    const fabricar = opciones.crearCliente || (credenciales => crearCliente({ url: entorno.TAECEL_URL, ...credenciales, ...urlRegistro }));
    const enVuelo = new Set(); // cuentas de origen con un traspaso en camino

    const adminOk = async (req, res) => {
        if (await require("./admin-cuenta").adminAutorizado(pool, req, config.adminKey)) return true;
        res.status(401).json({ ok: false, error: "No autorizado" });
        return false;
    };

    const clienteDistribuidora = () => fabricar({ key: entorno.TAECEL_KEY, nip: entorno.TAECEL_NIP });
    // Los avisos pensados para el administrador (monto mal puesto, saldo insuficiente...) salen tal cual; lo inesperado va al registro de errores.
    const responder = (res, error) => (error.httpStatus ? res.status(error.httpStatus).json({ ok: false, error: error.message }) : responderError(res, error));
    const falla = (estado, error) => { const e = new Error(error); e.httpStatus = estado; return e; };

    app.get("/admin/api/traspasos", async (req, res) => {
        try {
            if (!(await adminOk(req, res))) return;
            await asegurarTabla(pool);

            const historial = (await pool.query(
                `SELECT t.*, n.nombre FROM public.recargas_traspasos t LEFT JOIN public.negocios n ON n.id = t.negocio_id ORDER BY t.id DESC LIMIT 30`
            )).rows.map(filaPublica);

            res.json({
                ok: true, listo: hayCredenciales && enProduccion, motivo: !hayCredenciales ? "Las recargas reales no están configuradas en el servidor." : !enProduccion ? "El servidor está en modo de pruebas: no mueve dinero real." : "",
                cuentaDistribuidora, tope: TOPE_POR_TRASPASO, cuentas: await cuentas.listar(pool), historial
            });
        } catch (error) { responder(res, error); }
    });

    app.get("/admin/api/traspasos/saldos", async (req, res) => {
        try {
            if (!(await adminOk(req, res))) return;
            if (!hayCredenciales) throw falla(409, "Las recargas reales no están configuradas en el servidor.");

            const leer = async credenciales => {
                const r = await fabricar(credenciales).getBalance();
                return r.ok ? { recargas: saldoDeBolsa(r.data, 1), servicios: saldoDeBolsa(r.data, 2) } : { error: mensajeDeError(r.error, r.mensaje) };
            };

            const salida = { distribuidora: { cuentaId: cuentaDistribuidora, ...(await leer({ key: entorno.TAECEL_KEY, nip: entorno.TAECEL_NIP })) }, cuentas: [] };

            for (const c of (await cuentas.listar(pool)).slice(0, 20)) {
                const propias = await cuentas.obtener(pool, c.negocioId, entorno);
                salida.cuentas.push({ negocioId: c.negocioId, nombre: c.nombre, cuentaId: c.cuentaId, ...(propias ? await leer({ key: propias.key, nip: propias.nip }) : { error: "No se pudieron abrir sus claves." }) });
            }

            res.json({ ok: true, ...salida });
        } catch (error) { responder(res, error); }
    });

    app.post("/admin/api/traspasos", async (req, res) => {
        let origen = null;

        try {
            if (!(await adminOk(req, res))) return;
            if (!hayCredenciales) throw falla(409, "Las recargas reales no están configuradas en el servidor.");
            if (!enProduccion) throw falla(409, "El servidor está en modo de pruebas: no se mueve dinero real.");
            await asegurarTabla(pool);

            const cuerpo = req.body || {};
            const token = String(cuerpo.token || "").trim();
            const direccion = cuerpo.direccion === "recuperar" ? "recuperar" : cuerpo.direccion === "enviar" ? "enviar" : "";
            const negocioId = Number(cuerpo.negocioId);
            const bolsa = Number(cuerpo.bolsa);
            const monto = dosDecimales(cuerpo.monto);
            const nota = String(cuerpo.nota || "").replace(/\s+/g, " ").trim().slice(0, 150);

            if (!/^[A-Za-z0-9_-]{16,64}$/.test(token)) throw falla(400, "Falta el código del intento. Recarga la pantalla.");
            if (!direccion) throw falla(400, "Elige si vas a enviar o a recuperar saldo.");
            if (!BOLSAS[bolsa]) throw falla(400, "Elige la bolsa: tiempo aire o servicios.");
            if (!(monto > 0) || !Number.isFinite(monto)) throw falla(400, "Escribe un monto mayor a cero.");
            if (monto > TOPE_POR_TRASPASO) throw falla(400, `El tope por traspaso es de $${TOPE_POR_TRASPASO.toLocaleString("es-MX")}.`);
            if (!Number.isInteger(negocioId) || negocioId < 1) throw falla(400, "Elige la cuenta de la red.");

            // El mismo intento nunca se manda dos veces: devuelve lo que ya paso.
            const previo = (await pool.query(`SELECT t.*, n.nombre FROM public.recargas_traspasos t LEFT JOIN public.negocios n ON n.id = t.negocio_id WHERE t.token = $1`, [token])).rows[0];
            if (previo) { res.json({ ok: previo.estado === "aplicado", repetido: true, error: previo.estado === "aplicado" ? undefined : previo.mensaje, traspaso: filaPublica(previo) }); return; }

            const propia = await cuentas.obtener(pool, negocioId, entorno);
            if (!propia) throw falla(404, "Ese negocio no tiene cuenta propia de Taecel (o no se pudieron abrir sus claves).");

            const cuentaOrigen = direccion === "enviar" ? cuentaDistribuidora : String(propia.cuentaId);
            const cuentaDestino = direccion === "enviar" ? String(propia.cuentaId) : cuentaDistribuidora;
            const cliente = direccion === "enviar" ? clienteDistribuidora() : fabricar({ key: propia.key, nip: propia.nip });

            origen = cuentaOrigen;
            if (enVuelo.has(origen)) throw falla(409, "Ya hay un traspaso en camino desde esa cuenta. Espera a que termine.");
            enVuelo.add(origen);

            // Saldo revisado antes de mandar: si no alcanza (o no se puede saber) no se manda nada.
            const saldo = await cliente.getBalance();
            if (!saldo.ok) throw falla(502, `No se pudo revisar el saldo en Taecel: ${mensajeDeError(saldo.error, saldo.mensaje)}`);
            const disponible = saldoDeBolsa(saldo.data, bolsa);
            if (disponible == null) throw falla(502, "Taecel no dijo cuánto saldo hay en esa bolsa. No se mandó nada.");
            if (disponible < monto) throw falla(400, `Esa cuenta solo tiene $${disponible.toLocaleString("es-MX", { minimumFractionDigits: 2 })} de ${BOLSAS[bolsa]}. No se mandó nada.`);

            // Queda asentado ANTES de mandarlo.
            const nombreNegocio = (await pool.query(`SELECT nombre FROM public.negocios WHERE id = $1`, [negocioId])).rows[0]?.nombre || "";
            const motivo = nota || (direccion === "enviar" ? `Saldo a ${nombreNegocio}` : `Recuperar saldo de ${nombreNegocio}`);
            const fila = (await pool.query(
                `INSERT INTO public.recargas_traspasos (token, direccion, negocio_id, cuenta_origen, cuenta_destino, bolsa, monto, nota) VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
                [token, direccion, negocioId, cuentaOrigen, cuentaDestino, bolsa, monto, motivo]
            )).rows[0];
            const folio = `NX${fila.id}`;
            await pool.query(`UPDATE public.recargas_traspasos SET folio = $2 WHERE id = $1`, [fila.id, folio]);

            // Una sola vez: si no hay respuesta, queda "incierto" y NO se reintenta.
            const r = await cliente.traspasoPago({ tipoBolsa: bolsa, folio, monto: monto.toFixed(2), nota: motivo.length >= 5 ? motivo : `${motivo} (Nexo)`, clienteID: cuentaDestino });
            const datos = r.data && typeof r.data === "object" ? r.data : {};
            let estado;
            let mensaje = "";

            if (r.ok && /aplicado/i.test(String(datos.statusText || "aplicado"))) estado = "aplicado";
            else if (r.red) { estado = "incierto"; mensaje = "No se pudo confirmar con Taecel. NO lo repitas: revisa en Taecel (Mi Red) si el saldo se movió."; }
            else { estado = "fallido"; mensaje = mensajeDeError(r.error, r.mensaje || datos.error); }

            const guardado = (await pool.query(
                `UPDATE public.recargas_traspasos SET estado = $2, mensaje = $3, taecel_id = $4, saldo_origen = $5, saldo_destino = $6, codigo_error = $7, updated_at = NOW() WHERE id = $1
                 RETURNING *`,
                [fila.id, estado, mensaje, datos.ID != null ? String(datos.ID) : null, montoDeTexto(datos.saldo_origen), montoDeTexto(datos.saldo_destino), r.error || null]
            )).rows[0];

            res.status(estado === "fallido" ? 502 : 200).json({ ok: estado === "aplicado", error: mensaje || undefined, traspaso: filaPublica({ ...guardado, nombre: nombreNegocio }) });
        } catch (error) { responder(res, error); } finally {
            if (origen) enVuelo.delete(origen);
        }
    });
}

module.exports = instalar;
module.exports.TOPE_POR_TRASPASO = TOPE_POR_TRASPASO;
