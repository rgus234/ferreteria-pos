// Recargas de tiempo aire: puente entre la pantalla de Nexo y Taecel (ver taecel-cliente.js y la documentacion del servicio web).
//
// El key y el nip de Taecel viven SOLO aqui, en variables de entorno del servidor (TAECEL_URL, TAECEL_KEY, TAECEL_NIP). Nunca llegan a la pantalla.
// La cuenta de Taecel es de UNA persona: por eso solo los negocios listados en TAECEL_NEGOCIOS (ids, separados por coma) pueden gastar de su saldo.
// Sin configuracion (o para cualquier otro negocio) la pantalla sigue en modo demostracion y no se mueve dinero.
//
//   GET  /recargas/modo        -> "demostracion" | "pruebas" | "produccion"
//   GET  /recargas/saldo       -> saldo de la bolsa de tiempo aire
//   GET  /recargas/productos   -> compañias y montos disponibles (se consulta una vez al dia)
//   POST /recargas/recargar    -> { token, operadora, numero, monto }; espera el resultado final (hasta 60 s)
//   GET  /recargas/historial   -> ultimas recargas del negocio
//   GET  /recargas/:id         -> si quedo pendiente, vuelve a preguntar a Taecel
//
// Una recarga exitosa genera cargo y no se puede reversar: el "token" de cada intento evita que un doble clic o un reintento de red cobre dos veces,
// y requestTXN jamas se reenvia por su cuenta.

const { responderError } = require("./error-utils");
const control = require("./recargas-control");
const { PERMISOS, requerirPermiso } = require("./rbac");
const { crearCliente, esperarResultado, consultarVenta, mensajeDeError, montoDeTexto } = require("./taecel-cliente");
const cupo = require("./recargas-cupo");
const cuentas = require("./recargas-cuentas");
const crypto = require("crypto");
const { config } = require("./config");

// Clave de administrador de siempre o sesion del administrador (correo + contrasena).
function claveAdminValida(req, pool) {
    return require("./admin-cuenta").adminAutorizado(pool, req, config.adminKey);
}

const MONTO_MINIMO = 10;
const MONTO_MAXIMO = 500;
const CACHE_SALDO_MS = 20 * 1000;
const CACHE_PRODUCTOS_MS = 24 * 60 * 60 * 1000;
const ESPERA_ENTRE_CONSULTAS_MS = 10000;

// Fecha (YYYY-MM-DD) en la hora de Taecel/Mexico, que es la que usa getSales.
const fechaMexico = fecha => new Date(fecha || Date.now()).toLocaleDateString("en-CA", { timeZone: "America/Mexico_City" });

// Ids de compañia de Taecel (los de getProducts, ejemplo de respuesta de Taecel 2026-11-06). Cualquier otra compañia de tiempo aire se manda como "c<id>".
const CARRIER_IDS = { telcel: "1", movistar: "2", att: "5", unefon: "4", bait: "239", virgin: "11", weex: "93" };
const BOLSA_TIEMPO_AIRE = "1";
const BOLSA_SERVICIOS = "2"; // pago de servicios y tarjetas de regalo (GiftCards): otro saldo, otras reglas
const MONTO_MAXIMO_SERVICIO = 50000;
// Marcas que no dejan que un mismo celular reciba mas de $2,000 al dia (ids de Taecel: Amazon, Netflix, Google Play, Uber).
const TARJETAS_CON_LIMITE = ["166", "87", "211", "147"];
const LIMITE_DIARIO_TARJETA = 2000;

let tablaLista = false;
let tablaAdminLista = false;

async function asegurarTablaAdmin(pool) {
    if (tablaAdminLista) return;
    await pool.query(`
        CREATE TABLE IF NOT EXISTS public.recargas_admin (
            id SERIAL PRIMARY KEY,
            token TEXT NOT NULL UNIQUE,
            operadora TEXT NOT NULL,
            numero TEXT NOT NULL,
            monto NUMERIC(10, 2) NOT NULL,
            producto TEXT NOT NULL,
            trans_id TEXT,
            folio TEXT,
            estado TEXT NOT NULL DEFAULT 'enviando',
            comision NUMERIC(10, 2),
            saldo_final NUMERIC(12, 2),
            codigo_error INTEGER,
            mensaje TEXT,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
    `);
    tablaAdminLista = true;
}

async function asegurarTabla(pool) {
    if (tablaLista) return;

    await pool.query(`
        CREATE TABLE IF NOT EXISTS public.recargas_transacciones (
            id SERIAL PRIMARY KEY,
            negocio_id INTEGER NOT NULL REFERENCES public.negocios(id) ON DELETE CASCADE,
            token TEXT NOT NULL,
            operadora TEXT NOT NULL,
            numero TEXT NOT NULL,
            monto NUMERIC(10, 2) NOT NULL,
            producto TEXT NOT NULL,
            trans_id TEXT,
            folio TEXT,
            estado TEXT NOT NULL DEFAULT 'enviando',
            comision NUMERIC(10, 2),
            saldo_final NUMERIC(12, 2),
            codigo_error INTEGER,
            mensaje TEXT,
            usuario_nombre TEXT,
            ultima_consulta TIMESTAMPTZ,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            UNIQUE (negocio_id, token)
        )
    `);
    // Pago de servicios y tarjetas de regalo comparten la tabla: tipo, cargo por servicio y el codigo (pin) de las tarjetas.
    await pool.query(`ALTER TABLE public.recargas_transacciones ADD COLUMN IF NOT EXISTS tipo TEXT NOT NULL DEFAULT 'recarga'`);
    await pool.query(`ALTER TABLE public.recargas_transacciones ADD COLUMN IF NOT EXISTS cargo NUMERIC(10, 2)`);
    await pool.query(`ALTER TABLE public.recargas_transacciones ADD COLUMN IF NOT EXISTS pin TEXT`);
    // Negocios con saldo prepagado (recargas-cupo.js): lo que se les descuento por esta operacion y si ya se les devolvio.
    await pool.query(`ALTER TABLE public.recargas_transacciones ADD COLUMN IF NOT EXISTS cupo_cobrado NUMERIC(10, 2)`);
    await pool.query(`ALTER TABLE public.recargas_transacciones ADD COLUMN IF NOT EXISTS cupo_devuelto BOOLEAN NOT NULL DEFAULT FALSE`);
    await cupo.asegurarTablas(pool);
    await pool.query(`CREATE INDEX IF NOT EXISTS recargas_transacciones_negocio_idx ON public.recargas_transacciones (negocio_id, created_at DESC)`);
    tablaLista = true;
}

// getProducts regresa { bolsas, comisionTipo, carriersTipo, formatoCampos, carriers, productos, categorias }. De ahi solo se usa lo de TIEMPO AIRE (la bolsa de
// pago de servicios es otra). Cada producto trae Codigo (TEL050), Monto ("50.00"), Carrier, CarrierID, Vigencia y Descripcion; cada carrier trae su comision.
function normalizarCatalogo(data) {
    const raiz = Array.isArray(data) ? Object.assign({}, ...data.filter(x => x && typeof x === "object" && !Array.isArray(x))) : (data || {});
    const listaProductos = Array.isArray(raiz.productos) ? raiz.productos : [];
    const listaCarriers = Array.isArray(raiz.carriers) ? raiz.carriers : [];

    const productos = listaProductos
        .map(p => ({
            codigo: String(p.Codigo ?? p.codigo ?? "").trim(),
            carrierId: String(p.CarrierID ?? p.carrierId ?? ""),
            carrier: String(p.Carrier ?? p.carrier ?? "").trim(),
            bolsaId: String(p.BolsaID ?? p.bolsaId ?? ""),
            monto: montoDeTexto(p.Monto ?? p.monto),
            vigencia: String(p.Vigencia ?? "").trim(),
            descripcion: String(p.Descripcion ?? "").replace(/\s+/g, " ").trim()
        }))
        .filter(p => p.codigo && p.monto != null && p.bolsaId === BOLSA_TIEMPO_AIRE);

    const carriers = listaCarriers
        .filter(c => String(c.BolsaID ?? "") === BOLSA_TIEMPO_AIRE)
        .map(c => ({ id: String(c.ID), nombre: String(c.Nombre || "").trim(), tipo: String(c.Tipo ?? "0"), comision: Number(c.Comision?.ComisionCliente) || 0 }));

    return { productos, carriers };
}

// De la bolsa de PAGO DE SERVICIOS salen dos cosas: servicios (CFE, Telmex, agua... monto libre, referencia de la cuenta) y tarjetas de regalo (GiftCards:
// Google Play, Netflix, Amazon, Xbox... montos fijos; Taecel regresa el codigo de la tarjeta en el campo "pin").
function normalizarServicios(data) {
    const raiz = Array.isArray(data) ? Object.assign({}, ...data.filter(x => x && typeof x === "object" && !Array.isArray(x))) : (data || {});
    const listaProductos = Array.isArray(raiz.productos) ? raiz.productos : [];
    const listaCarriers = Array.isArray(raiz.carriers) ? raiz.carriers : [];

    return listaCarriers
        .filter(c => String(c.BolsaID ?? "") === BOLSA_SERVICIOS)
        .map(c => {
            const campo = (Array.isArray(c.Campos) ? c.Campos : []).find(x => String(x.Campo || "") === "referencia") || {};
            const productos = listaProductos
                .filter(p => String(p.CarrierID ?? "") === String(c.ID) && String(p.BolsaID ?? "") === BOLSA_SERVICIOS && String(p.Codigo || "").trim())
                .map(p => ({ codigo: String(p.Codigo).trim(), monto: montoDeTexto(p.Monto) || 0, nombre: String(p.Nombre || "").trim() }))
                .sort((a, b) => a.monto - b.monto);

            return {
                id: String(c.ID),
                nombre: String(c.Nombre || "").trim(),
                logo: String(c.Logotipo || ""),
                categoria: /gift/i.test(String(c.Categoria || "")) ? "GiftCards" : "Servicios",
                libre: String(c.Tipo ?? "0") === "1",
                cargo: Number(c.Comision?.CargoTrans) || 0,
                campo: { nombre: String(campo.Nombre || "Referencia").trim(), min: Number(campo.Min) || 1, max: Number(campo.Max) || 30, alfanumerico: String(campo.Formato ?? "1") === "2" },
                productos
            };
        })
        .filter(s => s.nombre && s.productos.length);
}

function carrierDe(operadora) {
    return CARRIER_IDS[operadora] || (/^c\d+$/.test(operadora) ? operadora.slice(1) : null);
}

// El codigo sale SIEMPRE del catalogo de Taecel: compañia + monto exactos. Sin catalogo no se manda nada (no se adivinan codigos con dinero de por medio).
function codigoDeProducto(productos, operadora, monto) {
    const carrierId = carrierDe(operadora);
    const coincide = carrierId ? productos.find(p => p.carrierId === carrierId && p.bolsaId === BOLSA_TIEMPO_AIRE && p.monto === monto) : null;
    return coincide ? coincide.codigo : null;
}

function filaPublica(f) {
    return { id: f.id, operadora: f.operadora, numero: f.numero, monto: Number(f.monto), comision: f.cupo_cobrado != null ? Math.max(0, Math.round((Number(f.monto) - Number(f.cupo_cobrado)) * 100) / 100) : f.comision != null ? Number(f.comision) : 0, estado: f.estado, folio: f.folio || "", mensaje: f.mensaje || "", t: new Date(f.created_at).getTime(), tipo: f.tipo || "recarga", cargo: f.cargo != null ? Number(f.cargo) : 0, pin: f.pin || "" };
}

// Importe que trae el codigo de barras de CFE (01 + servicio 12 + fecha limite 6 + importe 9 + control). 0 = no es ese codigo.
function importeDelRecibo(referencia) {
    return Number(/^01\d{18}(\d{9})\d$/.exec(String(referencia || ""))?.[1] || 0);
}

// Un mismo recibo no se paga dos veces. Con codigo de barras de CFE el recibo es exacto: numero de servicio + fecha limite. Sin codigo (solo numero)
// no hay como saber de que recibo es: se toma como el mismo si es el mismo numero y el mismo importe dentro de 25 dias (el siguiente recibo llega despues).
const DIAS_MISMO_RECIBO = 25;

function partesDelRecibo(referencia, esCFE) {
    const m = esCFE ? /^01(\d{12})(\d{6})\d{10}$/.exec(String(referencia || "")) : null;
    return m ? { numero: m[1], limite: m[2] } : { numero: String(referencia || ""), limite: "" };
}

// previas: pagos de ese servicio (de CFE: de cualquiera de sus dos formas). Regresa el pago que ya cubrio este recibo, o null.
function pagoRepetido(previas, { referencia, monto, esCFE, ahora = Date.now() }) {
    const nuevo = partesDelRecibo(referencia, esCFE);
    return previas.find(p => {
        const antes = partesDelRecibo(p.numero, esCFE);
        const edad = ahora - new Date(p.created_at).getTime();
        if (antes.numero !== nuevo.numero) return false;
        // Sin respuesta de Taecel no se sabe si se pago: se detiene un dia para que se revise.
        if (p.estado === "verificar" && edad > 86400000) return false;
        if (antes.limite && nuevo.limite) return antes.limite === nuevo.limite;
        return Number(p.monto) === monto && edad < DIAS_MISMO_RECIBO * 86400000;
    }) || null;
}

function instalar(app, pool, requerirAccesoNegocio, opciones = {}) {
    const entorno = opciones.entorno || process.env;
    const negociosPermitidos = new Set(String(entorno.TAECEL_NEGOCIOS || "").split(",").map(x => Number(x.trim())).filter(Boolean));
    const modoReal = String(entorno.TAECEL_MODO || "pruebas").toLowerCase() === "produccion" ? "produccion" : "pruebas";
    const hayCredenciales = Boolean(entorno.TAECEL_URL && entorno.TAECEL_KEY && entorno.TAECEL_NIP);
    const urlRegistro = entorno.TAECEL_REGISTRO_URL ? { urlRegistro: entorno.TAECEL_REGISTRO_URL } : {};
    const fabricarCliente = opciones.crearCliente || (() => crearCliente({ url: entorno.TAECEL_URL, key: entorno.TAECEL_KEY, nip: entorno.TAECEL_NIP, ...urlRegistro }));
    const esperar = opciones.esperarResultado || esperarResultado;

    let cliente = null;
    const obtenerCliente = () => { if (!cliente) cliente = fabricarCliente(); return cliente; };

    const cachesSaldo = new Map(); // saldo de Taecel por negocio (cada negocio con cuenta propia tiene el suyo)
    const clientesPropios = new Map();
    const registrando = new Set();
    let cacheCatalogo = { t: 0, productos: [], carriers: [], servicios: [] };
    const enVuelo = new Set(); // negocio:numero: un mismo numero no recibe dos recargas a la vez

    function negocioId(req) {
        const id = req.negocioDispositivo?.negocio_id ?? req.negocioAutenticado?.negocio_id;

        if (!id) {
            const error = new Error("Este equipo no esta vinculado a ningun negocio");
            error.httpStatus = 401;
            throw error;
        }

        return id;
    }

    // Misma regla que las demas funciones por negocio: _todas la enciende salvo que se haya apagado a proposito.
    async function funcionEncendida(idNegocio) {
        const fila = (await pool.query(`SELECT funciones_beta FROM public.negocios WHERE id = $1`, [idNegocio])).rows[0];
        const f = fila?.funciones_beta || {};
        return f.recargas === true || (f._todas === true && f.recargas !== false);
    }

    // Un negocio con cuenta propia de Taecel habla con Taecel con SUS claves; nunca cae a las del distribuidor.
    async function clienteDe(idNegocio) {
        if (!(await cuentas.existe(pool, idNegocio))) return obtenerCliente();

        const propia = await cuentas.obtener(pool, idNegocio, entorno);

        if (!propia) throw new Error("No se pudieron abrir las claves de Taecel de este negocio.");

        const previo = clientesPropios.get(idNegocio);
        if (previo && previo.key === propia.key) return previo.cliente;

        const cliente = (opciones.crearClienteDe || crearCliente)({ url: entorno.TAECEL_URL, key: propia.key, nip: propia.nip, ...urlRegistro });
        clientesPropios.set(idNegocio, { key: propia.key, cliente });

        return cliente;
    }

    async function modoDe(idNegocio) {
        if (entorno.TAECEL_URL && await cuentas.existe(pool, idNegocio)) return (await funcionEncendida(idNegocio)) ? modoReal : "demostracion";

        if (!hayCredenciales || !negociosPermitidos.has(Number(idNegocio))) return "demostracion";
        return (await funcionEncendida(idNegocio)) ? modoReal : "demostracion";
    }

    async function exigirReal(req, res) {
        const id = negocioId(req);
        const modo = await modoDe(id);

        if (modo === "demostracion") { res.status(409).json({ ok: false, error: "Las recargas reales no estan activas para este negocio.", modo }); return null; }

        return { id, modo, propia: await cuentas.existe(pool, id) };
    }

    async function catalogo(cli) {
        if (Date.now() - cacheCatalogo.t < CACHE_PRODUCTOS_MS && cacheCatalogo.productos.length) return cacheCatalogo;

        const r = await cli.getProducts();

        if (r.ok) cacheCatalogo = { t: Date.now(), ...normalizarCatalogo(r.data), servicios: normalizarServicios(r.data) };

        return cacheCatalogo;
    }

    const permiso = requerirPermiso(PERMISOS.HACER_VENTAS);

    control.rutas(app, pool, requerirAccesoNegocio, { permiso, negocioId, modoDe, asegurarTransacciones: asegurarTabla });

    // Cuenta de Taecel propia de un negocio (clave de administrador): se da de alta con RegistroCuenta y las claves quedan cifradas, sin salir del servidor.
    const limpio = (valor, largo) => String(valor || "").replace(/\s+/g, " ").trim().slice(0, largo);

    app.get("/admin/api/recargas-cuentas", async (req, res) => {
        try {
            if (!(await claveAdminValida(req, pool))) { res.status(401).json({ ok: false, error: "No autorizado" }); return; }
            res.json({ ok: true, cuentas: await cuentas.listar(pool) });
        } catch (error) { responderError(res, error); }
    });

    // Da de alta la cuenta de Taecel de un negocio (la usan el administrador y el propio dueño desde su punto de venta). Regresa { estado, cuerpo } para responder tal cual.
    async function crearCuenta(id, { nombre, apellidos, correo, telefono }) {
        nombre = limpio(nombre, 100);
        apellidos = limpio(apellidos, 100);
        correo = limpio(correo, 120).toLowerCase();
        telefono = String(telefono || "").replace(/\D/g, "").slice(-10);

        if (!hayCredenciales) return { estado: 409, cuerpo: { ok: false, error: "Las recargas todavía no están disponibles." } };
        if (!Number.isInteger(id) || id < 1) return { estado: 400, cuerpo: { ok: false, error: "Falta el número del negocio." } };
        if (nombre.length < 5) return { estado: 400, cuerpo: { ok: false, error: "Escribe el nombre completo del titular (al menos 5 letras)." } };
        if (apellidos.length < 5) return { estado: 400, cuerpo: { ok: false, error: "Escribe los apellidos del titular (al menos 5 letras)." } };
        if (!/^\S+@\S+\.\S+$/.test(correo)) return { estado: 400, cuerpo: { ok: false, error: "Escribe un correo válido." } };
        if (telefono.length !== 10) return { estado: 400, cuerpo: { ok: false, error: "El teléfono lleva 10 dígitos." } };

        const negocio = (await pool.query(`SELECT nombre FROM public.negocios WHERE id = $1`, [id])).rows[0];
        if (!negocio) return { estado: 404, cuerpo: { ok: false, error: "Ese negocio no existe." } };
        if (await cuentas.existe(pool, id)) return { estado: 409, cuerpo: { ok: false, error: "Ese negocio ya tiene su cuenta de Taecel." } };
        if (registrando.has(id)) return { estado: 409, cuerpo: { ok: false, error: "Ya se está creando la cuenta de ese negocio." } };

        registrando.add(id);

        try {
            const nomComercial = limpio(negocio.nombre, 150);
            const r = await obtenerCliente().registrarCuenta({ nombre, apellidos, correo, telefono, ...(nomComercial.length >= 5 ? { nomComercial } : {}), forzarActivacion: "1" });

            if (!r.ok) return { estado: 502, cuerpo: { ok: false, error: r.red ? "No se pudo confirmar con Taecel. Espera unos minutos y avisa antes de repetir." : mensajeDeError(r.error, r.mensaje) } };

            const d = r.data || {};

            if (!d.cuentaID || !d.ws?.key || !d.ws?.nip) return { estado: 502, cuerpo: { ok: false, error: `Taecel creó la cuenta${d.cuentaID ? " " + d.cuentaID : ""} pero no devolvió sus claves. Avísale a Taecel.` } };

            try {
                await cuentas.guardar(pool, { negocioId: id, cuentaId: d.cuentaID, usuarioId: d.usuarioID, referenciaPagos: d.ReferenciaPagos, reportarCompraUrl: d.ReportarCompraURL, titular: `${nombre} ${apellidos}`, correo, key: d.ws.key, nip: d.ws.nip }, entorno);
            } catch (errorAlGuardar) {
                console.error(errorAlGuardar);
                return { estado: 500, cuerpo: { ok: false, error: `La cuenta ${d.cuentaID} se creó en Taecel pero no se pudo guardar. NO la repitas: avisa a Nexo.` } };
            }

            await pool.query(`UPDATE public.negocios SET funciones_beta = COALESCE(funciones_beta, '{}'::jsonb) || '{"recargas": true}'::jsonb WHERE id = $1`, [id]);

            return { estado: 200, cuerpo: { ok: true, nombre: negocio.nombre, cuentaId: String(d.cuentaID), referenciaPagos: d.ReferenciaPagos || "", correo } };
        } finally {
            registrando.delete(id);
        }
    }

    app.post("/admin/api/recargas-cuentas/activar", async (req, res) => {
        try {
            if (!(await claveAdminValida(req, pool))) { res.status(401).json({ ok: false, error: "No autorizado" }); return; }
            const r = await crearCuenta(Number(req.body?.negocioId), req.body || {});
            res.status(r.estado).json(r.cuerpo);
        } catch (error) { responderError(res, error); }
    });

    // ---- El dueño lo hace solo desde su punto de venta ----
    const soloDueno = requerirPermiso(PERMISOS.ADMINISTRAR_USUARIOS);
    const MAX_CUENTAS_POR_DIA = Number(entorno.TAECEL_MAX_CUENTAS_DIA) || 15;

    // Una cuenta de Taecel cuelga de la red del distribuidor: solo negocios con licencia viva, y con tope diario para que nadie llene la red de cuentas de relleno.
    async function puedeActivar(id) {
        if (!hayCredenciales || negociosPermitidos.has(Number(id)) || await cuentas.existe(pool, id)) return false;

        const licencia = (await pool.query(`SELECT estado FROM public.licencias WHERE negocio_id = $1 ORDER BY id DESC LIMIT 1`, [id])).rows[0];
        if (!licencia || ["vencida", "cancelada", "suspendida"].includes(String(licencia.estado || "").toLowerCase())) return false;

        return (await cuentas.creadasHoy(pool)) < MAX_CUENTAS_POR_DIA;
    }

    app.get("/recargas/activar-datos", requerirAccesoNegocio, soloDueno, async (req, res) => {
        try {
            const id = negocioId(req);
            const n = (await pool.query(`SELECT nombre, COALESCE(correo_negocio, correo) AS correo, telefono FROM public.negocios WHERE id = $1`, [id])).rows[0] || {};
            res.json({ ok: true, puedeActivar: await puedeActivar(id), negocio: n.nombre || "", correo: n.correo || "", telefono: n.telefono || "" });
        } catch (error) { responderError(res, error); }
    });

    app.post("/recargas/activar", requerirAccesoNegocio, soloDueno, async (req, res) => {
        try {
            const id = negocioId(req);

            if (!(await puedeActivar(id))) { res.status(409).json({ ok: false, error: "Las recargas propias no están disponibles para este negocio por ahora." }); return; }

            const r = await crearCuenta(id, req.body || {});
            res.status(r.estado).json(r.estado === 200 ? { ok: true, referenciaPagos: r.cuerpo.referenciaPagos, referenciaServicios: cuentas.referenciaServicios(r.cuerpo.referenciaPagos), correo: r.cuerpo.correo, deposito: cuentas.deposito(entorno) } : r.cuerpo);
        } catch (error) { responderError(res, error); }
    });

    // Como depositar para tener saldo: la referencia es de SU cuenta y el deposito se aplica solo.
    app.get("/recargas/mi-cuenta", requerirAccesoNegocio, soloDueno, async (req, res) => {
        try {
            const fila = (await pool.query(`SELECT referencia_pagos, reportar_compra_url FROM public.recargas_cuentas WHERE negocio_id = $1`, [negocioId(req)])).rows[0];
            if (!fila) { res.status(404).json({ ok: false, error: "Este negocio no tiene cuenta propia de Taecel." }); return; }
            res.json({ ok: true, referenciaPagos: fila.referencia_pagos || "", referenciaServicios: cuentas.referenciaServicios(fila.referencia_pagos), reportarUrl: fila.reportar_compra_url || "", deposito: cuentas.deposito(entorno) });
        } catch (error) { responderError(res, error); }
    });

    // Como depositar a la cuenta del dueño de Nexo (la distribuidora), para hacerlo desde el admin en el celular.
    app.get("/admin/api/mis-recargas/deposito", async (req, res) => {
        try {
            if (!(await claveAdminValida(req, pool))) { res.status(401).json({ ok: false, error: "No autorizado" }); return; }
            const referencia = entorno.TAECEL_REFERENCIA || "88838752";
            res.json({ ok: true, referenciaPagos: referencia, referenciaServicios: cuentas.referenciaServicios(referencia), deposito: cuentas.deposito(entorno) });
        } catch (error) { responderError(res, error); }
    });

    // Saldo prepagado por negocio (clave de administrador): el dueño de Nexo abona lo que el negocio le pago. Ver recargas-cupo.js.
    app.get("/admin/api/recargas-cupo", async (req, res) => {
        try {
            if (!(await claveAdminValida(req, pool))) { res.status(401).json({ ok: false, error: "No autorizado" }); return; }
            const id = Number(req.query.negocioId);
            res.json({ ok: true, negocios: await cupo.listar(pool), ...(Number.isInteger(id) && id > 0 ? { movimientos: await cupo.movimientos(pool, id) } : {}) });
        } catch (error) { responderError(res, error); }
    });

    app.post("/admin/api/recargas-cupo/abonar", async (req, res) => {
        try {
            if (!(await claveAdminValida(req, pool))) { res.status(401).json({ ok: false, error: "No autorizado" }); return; }
            const idNegocio = Number(req.body?.negocioId);
            if (!Number.isInteger(idNegocio) || idNegocio < 1) { res.status(400).json({ ok: false, error: "Falta el número del negocio." }); return; }
            const existe = (await pool.query(`SELECT nombre FROM public.negocios WHERE id = $1`, [idNegocio])).rows[0];
            if (!existe) { res.status(404).json({ ok: false, error: "Ese negocio no existe." }); return; }
            // Con cuenta propia vende con el saldo de SU cuenta y este apunte no le sirve: solo se deja restar, para deshacer lo anotado antes.
            if (!(Number(req.body?.monto) < 0) && await cuentas.existe(pool, idNegocio)) { res.status(409).json({ ok: false, error: `${existe.nombre} tiene su propia cuenta de Taecel: el saldo se le pasa en Taecel, en Mi Red, con "Traspasos y Retiros".` }); return; }
            const r = await cupo.abonar(pool, { negocioId: idNegocio, monto: req.body?.monto, descuentoPct: req.body?.descuentoPct, comisionPct: req.body?.comisionPct, nota: String(req.body?.nota || "").slice(0, 120) });
            res.json({ ok: true, nombre: existe.nombre, ...r });
        } catch (error) { if (error.httpStatus === 400) { res.status(400).json({ ok: false, error: error.message }); return; } responderError(res, error); }
    });

    // El empleado en su celular no ve la ganancia.
    const paraQuien = (req, publica) => req.equipoMiembro ? { ...publica, comision: 0 } : publica;

    app.get("/recargas/modo", requerirAccesoNegocio, async (req, res) => {
        try {
            const id = negocioId(req);
            res.json({ ok: true, modo: await modoDe(id), cuentaPropia: await cuentas.existe(pool, id), puedeActivar: await puedeActivar(id) });
        } catch (error) {
            res.json({ ok: true, modo: "demostracion" });
        }
    });

    app.get("/recargas/saldo", requerirAccesoNegocio, permiso, async (req, res) => {
        try {
            const real = await exigirReal(req, res);
            if (!real) return;

            const cli = await clienteDe(real.id);

            // Un negocio con saldo prepagado ve SU saldo, nunca el de la cuenta de Taecel (que es del dueño de Nexo).
            const propio = real.propia ? null : await cupo.obtener(pool, real.id);

            if (propio) { res.json({ ok: true, modo: real.modo, saldoRecargas: propio.saldo, saldoServicios: 0, cupo: true }); return; }

            let cacheSaldo = cachesSaldo.get(real.id) || { t: 0, datos: null };

            if (Date.now() - cacheSaldo.t > CACHE_SALDO_MS || !cacheSaldo.datos) {
                const r = await cli.getBalance();

                if (!r.ok) { res.status(502).json({ ok: false, error: mensajeDeError(r.error, r.mensaje) }); return; }

                const bolsas = Array.isArray(r.data) ? r.data : [];
                const buscar = nombre => bolsas.find(b => String(b.Bolsa || "").toLowerCase().includes(nombre));
                cacheSaldo = { t: Date.now(), datos: { saldoRecargas: montoDeTexto(buscar("tiempo")?.Saldo), saldoServicios: montoDeTexto(buscar("servicio")?.Saldo) } };
                cachesSaldo.set(real.id, cacheSaldo);
            }

            res.json({ ok: true, modo: real.modo, ...cacheSaldo.datos, ...(real.propia ? { cupo: true, cuentaPropia: true, universal: true } : {}) });
        } catch (error) {
            responderError(res, error);
        }
    });

    app.get("/recargas/productos", requerirAccesoNegocio, permiso, async (req, res) => {
        try {
            const real = await exigirReal(req, res);
            if (!real) return;

            const cli = await clienteDe(real.id);

            const { productos, carriers, servicios } = await catalogo(cli);
            res.json({ ok: true, productos, carriers, servicios: servicios || [] });
        } catch (error) {
            responderError(res, error);
        }
    });

    app.get("/recargas/historial", requerirAccesoNegocio, permiso, async (req, res) => {
        try {
            await asegurarTabla(pool);
            const id = negocioId(req);
            const filas = req.equipoMiembro && (req.equipoMiembro.soloRecargas || await control.activo(pool, id))
                ? await pool.query(`SELECT t.* FROM public.recargas_transacciones t JOIN public.recargas_control c ON c.transaccion_id = t.id
                      WHERE t.negocio_id = $1 AND c.miembro_id = $2 AND (t.created_at AT TIME ZONE 'America/Mexico_City')::date = (NOW() AT TIME ZONE 'America/Mexico_City')::date
                      ORDER BY t.created_at DESC LIMIT 60`, [id, req.equipoMiembro.id])
                : await pool.query(`SELECT * FROM public.recargas_transacciones WHERE negocio_id = $1 ORDER BY created_at DESC LIMIT 60`, [id]);
            res.json({ ok: true, recargas: filas.rows.map(f => paraQuien(req, filaPublica(f))) });
        } catch (error) {
            responderError(res, error);
        }
    });

    app.post("/recargas/recargar", requerirAccesoNegocio, permiso, async (req, res) => {
        let llave = null;

        try {
            const real = await exigirReal(req, res);
            if (!real) return;

            const cli = await clienteDe(real.id);

            await asegurarTabla(pool);

            const token = String(req.body?.token || "").trim().slice(0, 64);
            const operadora = String(req.body?.operadora || "").toLowerCase();
            const numero = String(req.body?.numero || "").replace(/\D/g, "");
            const monto = Number(req.body?.monto);

            if (!/^[A-Za-z0-9_-]{8,64}$/.test(token)) { res.status(400).json({ ok: false, error: "Falta el identificador de la recarga." }); return; }
            if (!carrierDe(operadora)) { res.status(400).json({ ok: false, error: "Elige la compañía." }); return; }
            if (numero.length !== 10) { res.status(400).json({ ok: false, error: "El número lleva 10 dígitos." }); return; }
            if (!Number.isInteger(monto) || monto < MONTO_MINIMO || monto > MONTO_MAXIMO) { res.status(400).json({ ok: false, error: `El monto va de $${MONTO_MINIMO} a $${MONTO_MAXIMO}.` }); return; }

            // Un reintento con el mismo token NO vuelve a cobrar: regresa lo que ya paso.
            const previa = (await pool.query(`SELECT * FROM public.recargas_transacciones WHERE negocio_id = $1 AND token = $2`, [real.id, token])).rows[0];
            if (previa) { res.json({ ok: previa.estado === "exitosa", repetida: true, recarga: filaPublica(previa), error: previa.estado === "exitosa" ? undefined : previa.mensaje || "Esa recarga ya se intentó." }); return; }

            llave = `${real.id}:${numero}`;
            if (enVuelo.has(llave)) { llave = null; res.status(409).json({ ok: false, error: "Ya hay una recarga en proceso para ese número." }); return; }
            enVuelo.add(llave);

            const { productos: lista } = await catalogo(cli).catch(() => ({ productos: [] }));
            const producto = codigoDeProducto(lista, operadora, monto);

            if (!producto) { res.status(400).json({ ok: false, error: "Ese monto no está disponible para esa compañía." }); return; }

            const propio = real.propia ? null : await cupo.obtener(pool, real.id);
            const cobro = propio ? await cupo.reservar(pool, real.id, cupo.costo(propio, { monto, esRecarga: true })) : null;

            if (propio && !cobro) { res.status(402).json({ ok: false, error: `No tienes saldo de recargas suficiente (te quedan $${propio.saldo.toFixed(2)}). Pídele saldo a tu distribuidor.`, saldo: propio.saldo }); return; }

            let firma = null;
            let fila;

            try {
                if (req.equipoMiembro?.soloRecargas || await control.activo(pool, real.id)) {
                    firma = await control.usarPase(pool, real.id, req.body?.pase, numero, monto);
                    if (!firma) { if (cobro) await cupo.liberar(pool, real.id, cobro.importe); res.status(403).json({ ok: false, error: "Elige quién hace la recarga y pon tu NIP." }); return; }
                }

                const usuario = firma?.quien || req.negocioAutenticado?.usuario_nombre || null;
                fila = (await pool.query(
                    `INSERT INTO public.recargas_transacciones (negocio_id, token, operadora, numero, monto, producto, usuario_nombre, cupo_cobrado) VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
                    [real.id, token, operadora, numero, monto, producto, usuario, cobro ? cobro.importe : null]
                )).rows[0];
            } catch (errorAlCobrar) {
                if (cobro) await cupo.liberar(pool, real.id, cobro.importe).catch(() => {});
                throw errorAlCobrar;
            }

            if (cobro) await cupo.anotar(pool, real.id, "consumo", -cobro.importe, cobro.saldoDespues, `Recarga ${operadora} ${numero.slice(-4)}`, fila.id);
            if (firma) await control.ligarTransaccion(pool, firma.id, fila.id);

            const desde = Date.now();
            const envio = await cli.requestTXN({ producto, referencia: numero });

            if (!envio.ok) {
                // Sin respuesta de Taecel NO se sabe si proceso la recarga: no se reenvia y se pide verificar antes de repetir.
                const incierto = Boolean(envio.red);
                const mensaje = incierto ? "No se pudo confirmar con Taecel. Revisa el reporte de ventas antes de repetir esta recarga." : mensajeDeError(envio.error, envio.mensaje);
                const actualizada = (await pool.query(`UPDATE public.recargas_transacciones SET estado = $2, codigo_error = $3, mensaje = $4, updated_at = NOW() WHERE id = $1 RETURNING *`, [fila.id, incierto ? "verificar" : "fallida", envio.error || null, mensaje])).rows[0];
                if (!incierto) await cupo.devolver(pool, actualizada);
                res.json({ ok: false, error: mensaje, recarga: filaPublica(actualizada) });
                return;
            }

            const transID = String(envio.data?.transID || "");
            await pool.query(`UPDATE public.recargas_transacciones SET trans_id = $2, estado = 'enviada', updated_at = NOW() WHERE id = $1`, [fila.id, transID]);

            const fechaTaecel = /^\d{4}-\d{2}-\d{2}/.test(String(envio.data?.fecha || "")) ? String(envio.data.fecha).slice(0, 10) : fechaMexico();
            const resultado = await esperar(cli, transID, { desde, fecha: fechaTaecel });
            const d = resultado.datos || {};
            const estado = resultado.estado === "exitosa" ? "exitosa" : resultado.estado === "fallida" ? "fallida" : "pendiente";
            const mensaje = estado === "fallida" ? resultado.mensaje : estado === "pendiente" ? "Taecel aún no confirma esta recarga. Se sigue consultando." : "";

            const actualizada = (await pool.query(
                `UPDATE public.recargas_transacciones
                 SET estado = $2, folio = $3, comision = $4, saldo_final = $5, codigo_error = $6, mensaje = $7, ultima_consulta = NOW(), updated_at = NOW()
                 WHERE id = $1 RETURNING *`,
                [fila.id, estado, d.Folio || null, montoDeTexto(d.Comision ?? d["Comisión"]), montoDeTexto(d["Saldo Final"]), resultado.error || null, mensaje || null]
            )).rows[0];

            if (estado === "fallida") await cupo.devolver(pool, actualizada);

            cachesSaldo.delete(real.id);
            if (estado === "exitosa") control.avisarSaldoBajo(pool, real.id, cobro ? cobro.saldoDespues : actualizada.saldo_final).catch(() => {});
            res.json({ ok: estado === "exitosa", pendiente: estado === "pendiente", error: estado === "exitosa" ? undefined : mensaje, recarga: paraQuien(req, filaPublica(actualizada)) });
        } catch (error) {
            responderError(res, error);
        } finally {
            if (llave) enVuelo.delete(llave);
        }
    });

    // Pago de un servicio (CFE, Telmex, agua...) o compra de una tarjeta de regalo. Mismas reglas de seguridad que las recargas: token anti doble cobro,
    // una sola operacion a la vez por referencia, y el codigo del producto sale SIEMPRE del catalogo de Taecel.
    app.post("/recargas/pagar", requerirAccesoNegocio, permiso, async (req, res) => {
        let llave = null;

        try {
            const real = await exigirReal(req, res);
            if (!real) return;

            const cli = await clienteDe(real.id);

            await asegurarTabla(pool);

            const token = String(req.body?.token || "").trim().slice(0, 64);
            const carrierId = String(req.body?.carrierId || "").trim();
            const codigoPedido = String(req.body?.producto || "").trim();
            const montoPedido = Number(req.body?.monto);

            if (!/^[A-Za-z0-9_-]{8,64}$/.test(token)) { res.status(400).json({ ok: false, error: "Falta el identificador del pago." }); return; }

            const { servicios: lista } = await catalogo(cli).catch(() => ({ servicios: [] }));
            const servicio = (lista || []).find(s => s.id === carrierId);

            if (!servicio) { res.status(400).json({ ok: false, error: "Ese servicio no está disponible." }); return; }

            const referencia = servicio.campo.alfanumerico ? String(req.body?.referencia || "").replace(/[^A-Za-z0-9]/g, "").toUpperCase() : String(req.body?.referencia || "").replace(/\D/g, "");

            if (referencia.length < servicio.campo.min || referencia.length > servicio.campo.max) {
                const largo = servicio.campo.min === servicio.campo.max ? `${servicio.campo.min}` : `${servicio.campo.min} a ${servicio.campo.max}`;
                res.status(400).json({ ok: false, error: `${servicio.campo.nombre} lleva ${largo} ${servicio.campo.alfanumerico ? "caracteres" : "dígitos"}.` });
                return;
            }

            let producto;
            let monto;

            if (servicio.libre) {
                producto = servicio.productos[0];
                monto = Math.round(montoPedido * 100) / 100;

                if (!Number.isFinite(montoPedido) || Math.abs(montoPedido * 100 - Math.round(montoPedido * 100)) > 1e-6) { res.status(400).json({ ok: false, error: "El monto lleva máximo 2 decimales." }); return; }
                if (monto < 1 || monto > MONTO_MAXIMO_SERVICIO) { res.status(400).json({ ok: false, error: `El monto va de $1 a ${MONTO_MAXIMO_SERVICIO.toLocaleString("es-MX")}.` }); return; }

                // Con el codigo de barras de CFE no se puede cobrar otra cantidad que la del recibo.
                const delRecibo = /^CFE/i.test(servicio.nombre) ? importeDelRecibo(referencia) : 0;
                if (delRecibo && monto !== delRecibo) { res.status(400).json({ ok: false, error: `El recibo es de $${delRecibo}. Corrige el monto.` }); return; }
            } else {
                producto = servicio.productos.find(p => p.codigo === codigoPedido);

                if (!producto) { res.status(400).json({ ok: false, error: "Ese monto no está disponible para esta tarjeta." }); return; }

                monto = producto.monto;
            }

            const previa = (await pool.query(`SELECT * FROM public.recargas_transacciones WHERE negocio_id = $1 AND token = $2`, [real.id, token])).rows[0];
            if (previa) { res.json({ ok: previa.estado === "exitosa", repetida: true, recarga: filaPublica(previa), error: previa.estado === "exitosa" ? undefined : previa.mensaje || "Ese pago ya se intentó." }); return; }

            // Amazon, Netflix, Google Play y Uber: la marca bloquea la venta si un mismo celular recibe mas de $2,000 en un dia (aviso de Taecel, 2026-11-20).
            if (servicio.categoria === "GiftCards" && TARJETAS_CON_LIMITE.includes(servicio.id)) {
                const ya = Number((await pool.query(
                    `SELECT COALESCE(SUM(monto), 0) AS total FROM public.recargas_transacciones
                      WHERE negocio_id = $1 AND tipo = 'giftcard' AND numero = $2 AND operadora = $3 AND estado IN ('exitosa', 'pendiente', 'enviada')
                        AND (created_at AT TIME ZONE 'America/Mexico_City')::date = (NOW() AT TIME ZONE 'America/Mexico_City')::date`,
                    [real.id, referencia, `c${servicio.id}`]
                )).rows[0].total);

                if (ya + monto > LIMITE_DIARIO_TARJETA) {
                    res.status(400).json({ ok: false, error: `Ese celular ya recibió $${ya.toLocaleString("es-MX")} hoy en ${servicio.nombre}. Las marcas no dejan pasar de $${LIMITE_DIARIO_TARJETA.toLocaleString("es-MX")} al día por número: usa el celular del cliente.` });
                    return;
                }
            }

            llave = `${real.id}:${servicio.id}:${referencia}`;
            if (enVuelo.has(llave)) { llave = null; res.status(409).json({ ok: false, error: "Ya hay un pago en proceso para esa referencia." }); return; }
            enVuelo.add(llave);

            const tipo = servicio.categoria === "GiftCards" ? "giftcard" : "servicio";

            if (tipo === "servicio") {
                const esCFE = /^CFE/i.test(servicio.nombre);
                // CFE tiene dos formas de pago (codigo de barras y numero de servicio): se revisan las dos.
                const ids = (esCFE ? lista.filter(s => /^CFE/i.test(s.nombre)) : [servicio]).map(s => `c${s.id}`);
                const previas = (await pool.query(
                    `SELECT numero, monto, estado, folio, created_at FROM public.recargas_transacciones
                      WHERE negocio_id = $1 AND tipo = 'servicio' AND operadora = ANY($2) AND estado IN ('exitosa', 'pendiente', 'enviada', 'verificar')
                        AND created_at > NOW() - INTERVAL '120 days' ORDER BY created_at DESC`,
                    [real.id, ids]
                )).rows;
                const ya = pagoRepetido(previas, { referencia, monto, esCFE });

                if (ya) {
                    const cuando = new Date(ya.created_at).toLocaleString("es-MX", { timeZone: "America/Mexico_City", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
                    const detalle = ya.estado === "exitosa" ? `Ya se pagó el ${cuando}${ya.folio ? `, folio ${ya.folio}` : ""}.` : `Hay un pago del ${cuando} sin confirmar: revísalo en el historial.`;
                    res.status(409).json({ ok: false, error: `Este recibo no se cobra otra vez. ${detalle}` });
                    return;
                }
            }
            const propio = real.propia ? null : await cupo.obtener(pool, real.id);
            const cobro = propio ? await cupo.reservar(pool, real.id, cupo.costo(propio, { monto, cargo: servicio.cargo || 0, esRecarga: false })) : null;

            if (propio && !cobro) { res.status(402).json({ ok: false, error: `No tienes saldo suficiente para este pago (te quedan $${propio.saldo.toFixed(2)}). Pídele saldo a tu distribuidor.`, saldo: propio.saldo }); return; }

            let firma = null;
            let fila;

            try {
                if (req.equipoMiembro?.soloRecargas || await control.activo(pool, real.id)) {
                    firma = await control.usarPase(pool, real.id, req.body?.pase, referencia, monto);
                    if (!firma) { if (cobro) await cupo.liberar(pool, real.id, cobro.importe); res.status(403).json({ ok: false, error: "Elige quién hace el pago y pon tu NIP." }); return; }
                }

                const usuario = firma?.quien || req.negocioAutenticado?.usuario_nombre || null;
                fila = (await pool.query(
                    `INSERT INTO public.recargas_transacciones (negocio_id, token, operadora, numero, monto, producto, usuario_nombre, tipo, cargo, cupo_cobrado) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING *`,
                    [real.id, token, `c${servicio.id}`, referencia, monto, producto.codigo, usuario, tipo, servicio.cargo || 0, cobro ? cobro.importe : null]
                )).rows[0];
            } catch (errorAlCobrar) {
                if (cobro) await cupo.liberar(pool, real.id, cobro.importe).catch(() => {});
                throw errorAlCobrar;
            }

            if (cobro) await cupo.anotar(pool, real.id, "consumo", -cobro.importe, cobro.saldoDespues, `Pago ${servicio.nombre || servicio.id}`, fila.id);
            if (firma) await control.ligarTransaccion(pool, firma.id, fila.id);

            const desde = Date.now();
            const envio = await cli.requestTXN({ producto: producto.codigo, referencia, ...(servicio.libre ? { monto } : {}) });

            if (!envio.ok) {
                const incierto = Boolean(envio.red);
                const mensaje = incierto ? "No se pudo confirmar con Taecel. Revisa el reporte de ventas antes de repetir este pago." : mensajeDeError(envio.error, envio.mensaje);
                const actualizada = (await pool.query(`UPDATE public.recargas_transacciones SET estado = $2, codigo_error = $3, mensaje = $4, updated_at = NOW() WHERE id = $1 RETURNING *`, [fila.id, incierto ? "verificar" : "fallida", envio.error || null, mensaje])).rows[0];
                if (!incierto) await cupo.devolver(pool, actualizada);
                res.json({ ok: false, error: mensaje, recarga: filaPublica(actualizada) });
                return;
            }

            const transID = String(envio.data?.transID || "");
            await pool.query(`UPDATE public.recargas_transacciones SET trans_id = $2, estado = 'enviada', updated_at = NOW() WHERE id = $1`, [fila.id, transID]);

            const fechaTaecel = /^\d{4}-\d{2}-\d{2}/.test(String(envio.data?.fecha || "")) ? String(envio.data.fecha).slice(0, 10) : fechaMexico();
            const resultado = await esperar(cli, transID, { desde, fecha: fechaTaecel });
            const d = resultado.datos || {};
            const estado = resultado.estado === "exitosa" ? "exitosa" : resultado.estado === "fallida" ? "fallida" : "pendiente";
            const mensaje = estado === "fallida" ? resultado.mensaje : estado === "pendiente" ? "Taecel aún no confirma este pago. Se sigue consultando." : "";

            const actualizada = (await pool.query(
                `UPDATE public.recargas_transacciones
                 SET estado = $2, folio = $3, comision = $4, saldo_final = $5, codigo_error = $6, mensaje = $7, cargo = COALESCE($8, cargo), pin = $9, ultima_consulta = NOW(), updated_at = NOW()
                 WHERE id = $1 RETURNING *`,
                [fila.id, estado, d.Folio || null, montoDeTexto(d.Comision ?? d["Comisión"]), montoDeTexto(d["Saldo Final"]), resultado.error || null, mensaje || null, montoDeTexto(d.Cargo), String(d.pin || "").trim() || null]
            )).rows[0];

            if (estado === "fallida") await cupo.devolver(pool, actualizada);

            cachesSaldo.delete(real.id);
            res.json({ ok: estado === "exitosa", pendiente: estado === "pendiente", error: estado === "exitosa" ? undefined : mensaje, recarga: paraQuien(req, filaPublica(actualizada)) });
        } catch (error) {
            responderError(res, error);
        } finally {
            if (llave) enVuelo.delete(llave);
        }
    });

    // Una recarga que quedo pendiente: se le vuelve a preguntar a Taecel por getSales (nunca por statusTXN: ya se acabo su tiempo), no mas de una vez cada 10 s.
    // ---- Recargas del administrador de Nexo: venden con el saldo de Taecel de la distribuidora, sin pasar por ningun negocio ----
    const adminOk = async (req, res) => {
        if (await claveAdminValida(req, pool)) return true;
        res.status(401).json({ ok: false, error: "No autorizado" });
        return false;
    };
    const clienteAdmin = () => {
        if (!hayCredenciales) { const e = new Error("Las recargas reales no estan configuradas en el servidor."); e.httpStatus = 409; throw e; }
        return obtenerCliente();
    };
    const filaAdmin = f => ({ id: f.id, operadora: f.operadora, numero: f.numero, monto: Number(f.monto), comision: f.comision != null ? Number(f.comision) : 0, estado: f.estado, folio: f.folio || "", mensaje: f.mensaje || "", t: new Date(f.created_at).getTime() });

    // Mi dinero: lo que hay en Taecel, lo que ya repartiste a negocios, lo que queda libre y la ganancia (lo que Taecel te da menos lo que descuentas).
    app.get("/admin/api/mis-recargas/resumen", async (req, res) => {
        try {
            if (!(await adminOk(req, res))) return;
            await asegurarTabla(pool);
            await asegurarTablaAdmin(pool);

            let taecel = { disponible: hayCredenciales, saldoRecargas: null, saldoServicios: null, error: null };

            if (hayCredenciales) {
                const r = await obtenerCliente().getBalance();
                if (r.ok) {
                    const bolsas = Array.isArray(r.data) ? r.data : [];
                    const buscar = nombre => bolsas.find(b => String(b.Bolsa || "").toLowerCase().includes(nombre));
                    taecel.saldoRecargas = montoDeTexto(buscar("tiempo")?.Saldo);
                    taecel.saldoServicios = montoDeTexto(buscar("servicio")?.Saldo);
                } else taecel.error = mensajeDeError(r.error, r.mensaje);
            }

            await cupo.asegurarTablas(pool);
            const repartido = Number((await pool.query(`SELECT COALESCE(SUM(saldo), 0) AS t FROM public.recargas_cupo`)).rows[0].t);
            const mx = "(created_at AT TIME ZONE 'America/Mexico_City')";
            // Ganancia estimada = comision de Taecel - lo que se le dio al negocio (monto - lo que pago). En ventas del admin es toda la comision.
            const g = (await pool.query(`
                SELECT
                  COALESCE(SUM(g) FILTER (WHERE ${mx}::date = (NOW() AT TIME ZONE 'America/Mexico_City')::date), 0) AS hoy,
                  COALESCE(SUM(g) FILTER (WHERE date_trunc('month', ${mx}) = date_trunc('month', NOW() AT TIME ZONE 'America/Mexico_City')), 0) AS mes,
                  COALESCE(SUM(g), 0) AS total
                FROM (
                  SELECT created_at, comision - (monto - cupo_cobrado) AS g FROM public.recargas_transacciones
                   WHERE estado = 'exitosa' AND tipo = 'recarga' AND cupo_cobrado IS NOT NULL AND comision IS NOT NULL
                  UNION ALL
                  SELECT created_at, comision AS g FROM public.recargas_admin WHERE estado = 'exitosa' AND comision IS NOT NULL
                  UNION ALL
                  SELECT created_at, -monto AS g FROM public.recargas_cupo_mov WHERE tipo = 'comision'
                ) x`)).rows[0];

            res.json({
                ok: true, taecel, repartido,
                libre: taecel.saldoRecargas != null ? Math.round((taecel.saldoRecargas - repartido) * 100) / 100 : null,
                ganancia: { hoy: Number(g.hoy), mes: Number(g.mes), total: Number(g.total) }
            });
        } catch (error) { responderError(res, error); }
    });

    app.get("/admin/api/mis-recargas/productos", async (req, res) => {
        try {
            if (!(await adminOk(req, res))) return;
            const { productos, carriers } = await catalogo(clienteAdmin());
            res.json({ ok: true, productos, carriers });
        } catch (error) { if (error.httpStatus === 409) { res.status(409).json({ ok: false, error: error.message }); return; } responderError(res, error); }
    });

    app.get("/admin/api/mis-recargas/historial", async (req, res) => {
        try {
            if (!(await adminOk(req, res))) return;
            await asegurarTablaAdmin(pool);

            // Una recarga que Taecel tardo en confirmar se vuelve a consultar aqui (como en los negocios): asi pasa a exitosa/fallida y cuenta en Mi dinero.
            const dudosas = (await pool.query(`SELECT * FROM public.recargas_admin WHERE estado IN ('pendiente', 'enviada') AND trans_id IS NOT NULL AND created_at > NOW() - INTERVAL '3 days' ORDER BY created_at DESC LIMIT 10`)).rows;

            if (dudosas.length && hayCredenciales) {
                const cli = obtenerCliente();

                for (const f of dudosas) {
                    const r = await consultarVenta(cli, f.trans_id, fechaMexico(f.created_at)).catch(() => ({ estado: "desconocido", datos: null }));
                    if (r.estado !== "exitosa" && r.estado !== "fallida") continue;
                    const d = r.datos || {};
                    await pool.query(
                        `UPDATE public.recargas_admin SET estado = $2, folio = $3, comision = $4, saldo_final = $5, codigo_error = $6, mensaje = $7, updated_at = NOW() WHERE id = $1`,
                        [f.id, r.estado, d.Folio || null, montoDeTexto(d.Comision ?? d["Comisión"]), montoDeTexto(d["Saldo Final"]), r.error || null, r.estado === "fallida" ? r.mensaje || null : null]
                    );
                }
            }

            res.json({ ok: true, recargas: (await pool.query(`SELECT * FROM public.recargas_admin ORDER BY created_at DESC LIMIT 40`)).rows.map(filaAdmin) });
        } catch (error) { responderError(res, error); }
    });

    app.post("/admin/api/mis-recargas/recargar", async (req, res) => {
        let llave = null;

        try {
            if (!(await adminOk(req, res))) return;
            const cli = clienteAdmin();
            await asegurarTablaAdmin(pool);

            const token = String(req.body?.token || "").trim().slice(0, 64);
            const operadora = String(req.body?.operadora || "").toLowerCase();
            const numero = String(req.body?.numero || "").replace(/\D/g, "");
            const monto = Number(req.body?.monto);

            if (!/^[A-Za-z0-9_-]{8,64}$/.test(token)) { res.status(400).json({ ok: false, error: "Falta el identificador de la recarga." }); return; }
            if (!carrierDe(operadora)) { res.status(400).json({ ok: false, error: "Elige la compañía." }); return; }
            if (numero.length !== 10) { res.status(400).json({ ok: false, error: "El número lleva 10 dígitos." }); return; }
            if (!Number.isInteger(monto) || monto < MONTO_MINIMO || monto > MONTO_MAXIMO) { res.status(400).json({ ok: false, error: `El monto va de $${MONTO_MINIMO} a $${MONTO_MAXIMO}.` }); return; }

            // Un reintento con el mismo token NO vuelve a cobrar.
            const previa = (await pool.query(`SELECT * FROM public.recargas_admin WHERE token = $1`, [token])).rows[0];
            if (previa) { res.json({ ok: previa.estado === "exitosa", repetida: true, recarga: filaAdmin(previa), error: previa.estado === "exitosa" ? undefined : previa.mensaje || "Esa recarga no se completó." }); return; }

            llave = `admin:${numero}`;
            if (enVuelo.has(llave)) { llave = null; res.status(409).json({ ok: false, error: "Ya hay una recarga en proceso para ese número." }); return; }
            enVuelo.add(llave);

            const { productos: lista } = await catalogo(cli).catch(() => ({ productos: [] }));
            const producto = codigoDeProducto(lista, operadora, monto);
            if (!producto) { res.status(400).json({ ok: false, error: "Ese monto no está disponible para esa compañía." }); return; }

            const fila = (await pool.query(`INSERT INTO public.recargas_admin (token, operadora, numero, monto, producto) VALUES ($1, $2, $3, $4, $5) RETURNING *`, [token, operadora, numero, monto, producto])).rows[0];

            const desde = Date.now();
            const envio = await cli.requestTXN({ producto, referencia: numero });

            if (!envio.ok) {
                // Sin respuesta de Taecel NO se sabe si proceso: no se reenvia y se pide verificar antes de repetir.
                const incierto = Boolean(envio.red);
                const mensaje = incierto ? "No se pudo confirmar con Taecel. Revisa el reporte de ventas antes de repetir esta recarga." : mensajeDeError(envio.error, envio.mensaje);
                const act = (await pool.query(`UPDATE public.recargas_admin SET estado = $2, codigo_error = $3, mensaje = $4, updated_at = NOW() WHERE id = $1 RETURNING *`, [fila.id, incierto ? "pendiente" : "fallida", envio.error || null, mensaje])).rows[0];
                res.json({ ok: false, error: mensaje, recarga: filaAdmin(act) });
                return;
            }

            const transID = String(envio.data?.transID || "");
            await pool.query(`UPDATE public.recargas_admin SET trans_id = $2, estado = 'enviada', updated_at = NOW() WHERE id = $1`, [fila.id, transID]);

            const fechaTaecel = /^\d{4}-\d{2}-\d{2}/.test(String(envio.data?.fecha || "")) ? String(envio.data.fecha).slice(0, 10) : fechaMexico();
            const resultado = await esperar(cli, transID, { desde, fecha: fechaTaecel });
            const d = resultado.datos || {};
            const estado = resultado.estado === "exitosa" ? "exitosa" : resultado.estado === "fallida" ? "fallida" : "pendiente";
            const mensaje = estado === "fallida" ? resultado.mensaje : estado === "pendiente" ? "Taecel aún no confirma esta recarga. Revisa el historial en un momento." : "";

            const act = (await pool.query(
                `UPDATE public.recargas_admin SET estado = $2, folio = $3, comision = $4, saldo_final = $5, codigo_error = $6, mensaje = $7, updated_at = NOW() WHERE id = $1 RETURNING *`,
                [fila.id, estado, d.Folio || null, montoDeTexto(d.Comision ?? d["Comisión"]), montoDeTexto(d["Saldo Final"]), resultado.error || null, mensaje || null]
            )).rows[0];

            res.json({ ok: estado === "exitosa", pendiente: estado === "pendiente", error: estado === "exitosa" ? undefined : mensaje, recarga: filaAdmin(act) });
        } catch (error) {
            if (error.httpStatus === 409) { res.status(409).json({ ok: false, error: error.message }); return; }
            responderError(res, error);
        } finally {
            if (llave) enVuelo.delete(llave);
        }
    });

    require("./recargas-titular-server")(app, pool, [requerirAccesoNegocio, permiso], negocioId);

    app.get("/recargas/:id", requerirAccesoNegocio, permiso, async (req, res) => {
        try {
            const real = await exigirReal(req, res);
            if (!real) return;

            const cli = await clienteDe(real.id);

            await asegurarTabla(pool);
            const fila = (await pool.query(`SELECT * FROM public.recargas_transacciones WHERE id = $1 AND negocio_id = $2`, [Number(req.params.id), real.id])).rows[0];

            if (!fila) { res.status(404).json({ ok: false, error: "No se encontró esa recarga." }); return; }

            const reciente = fila.ultima_consulta && Date.now() - new Date(fila.ultima_consulta).getTime() < ESPERA_ENTRE_CONSULTAS_MS;

            if (fila.estado !== "pendiente" || !fila.trans_id || reciente) { res.json({ ok: true, recarga: filaPublica(fila) }); return; }

            const r = await consultarVenta(cli, fila.trans_id, fechaMexico(fila.created_at)).catch(() => ({ estado: "desconocido", datos: null }));

            if (r.estado === "exitosa" || r.estado === "fallida") {
                const d = r.datos || {};
                const actualizada = (await pool.query(
                    `UPDATE public.recargas_transacciones SET estado = $2, folio = $3, comision = $4, saldo_final = $5, codigo_error = $6, mensaje = $7, pin = COALESCE($8, pin), ultima_consulta = NOW(), updated_at = NOW() WHERE id = $1 RETURNING *`,
                    [fila.id, r.estado, d.Folio || null, montoDeTexto(d.Comision ?? d["Comisión"]), montoDeTexto(d["Saldo Final"]), r.error || null, r.mensaje || null, String(d.pin || "").trim() || null]
                )).rows[0];
                if (r.estado === "fallida") await cupo.devolver(pool, actualizada);
                cachesSaldo.delete(real.id);
                res.json({ ok: true, recarga: filaPublica(actualizada) });
                return;
            }

            await pool.query(`UPDATE public.recargas_transacciones SET ultima_consulta = NOW() WHERE id = $1`, [fila.id]);
            res.json({ ok: true, recarga: filaPublica(fila) });
        } catch (error) {
            responderError(res, error);
        }
    });
}

module.exports = instalar;
module.exports.normalizarCatalogo = normalizarCatalogo;
module.exports.normalizarServicios = normalizarServicios;
module.exports.codigoDeProducto = codigoDeProducto;
module.exports.MONTO_MINIMO = MONTO_MINIMO;
module.exports.importeDelRecibo = importeDelRecibo;
module.exports.pagoRepetido = pagoRepetido;
module.exports.MONTO_MAXIMO = MONTO_MAXIMO;
