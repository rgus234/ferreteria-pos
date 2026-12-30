// Funciones nuevas (beta) por negocio: interruptores que prenden o apagan cosas nuevas de la computadora SIN tocar a los demas negocios.
// Todo nace APAGADO: un negocio no ve ningun cambio hasta que su dueño (o tu desde aqui) lo enciende.
//   mapa_tienda       Mapa de la tienda en la computadora: lugares, ¿Donde esta?, Resurtir y Conteos por revisar
//   recibir_por_marca Recibir por marca (con factura del correo) en la computadora
//   inicio_pendientes Pendientes tocables en el Inicio de la computadora (stock critico, fiado/creditos, facturas por recibir)
//   diseno_nuevo      Diseño mas limpio (menos cajas) en la computadora
//   menu_simplificado Menu corto (Productos, Compras, Clientes, Ventas...) con tarjetas en lugar de ~40 entradas sueltas
//   envases           Envases retornables (abarrotes): importe del envase por producto y "Trae envase" en la venta
//   alcohol           Venta de alcohol (abarrotes): horario en que no se vende (PIN de administrador para saltarlo) y aviso de mayoria de edad
//   armado            Armar productos (granel a bolsitas, con merma y deshacer) y extras rapidos en la venta ("+ salsa $2")
//   bascula           Vender por importe ("quiero $50") y bascula digital con barra de color en la ventana de peso (abarrotes y ferreteria)
//   gafi_captura      Pantalla "Gafi: codigos y fotos" (solo administrador): busca un producto de la lista de Gafi, guarda su codigo de barras y su foto
//   recargas          Pantalla "Recargas" (tiempo aire): compañia, numero, monto y listo. Hoy en modo demostracion hasta conectar al proveedor
//   solo_mostrador    "Solo lo necesario" = Nexo Mostrador (negocios chicos como La Rinconada): el menu se queda en Inicio sencillo, Mostrador de precios, Mi mercancia (escanear y poner precio), Recargas, Proveedores y Se esta acabando
//   vendedor_market   Vender en Market (negocios con tienda fisica que solo quieren vender en linea): menu corto con Inicio de pasos, Mi mercancia, Pedidos de Market, Mi tienda en linea y Configuracion. JAMAS se enciende solo
//   mostrador         Mostrador de precios: pantalla completa para un monitor junto a la caja (escaneas, ves foto y precio en grande, y vas sumando una cuenta). No cobra ni mueve inventario
//   pedidos_unico     Pedidos (abarrotes): una sola puerta con Crear pedido (por marca), Sugerir pedido y Pedidos hechos
//   agenda_pagos      Agenda de pagos a proveedores: lo que se recibe "a deber" queda como cuenta por pagar con su fecha limite (sugerida con los dias de credito del proveedor) y se ve en una agenda
//   catalogo_por_proveedor  En Agregar producto, el proveedor elegido (Diprofer, Gafi, Truper) manda: la busqueda se queda en SU catalogo
//
// La columna se crea sola la primera vez (ADD COLUMN IF NOT EXISTS): no hace falta correr nada a mano y si algo falla, todo queda apagado.
const { responderError } = require("./error-utils");

const FUNCIONES = {
    mapa_tienda: "Mapa de la tienda",
    recibir_por_marca: "Recibir por marca",
    recepcion_unica: "Recibir mercancía en un solo lugar",
    paquetes_granel: "Productos sueltos",
    escaneo_continuo: "Escaneo continuo al recibir",
    inicio_pendientes: "Pendientes en el Inicio",
    diseno_nuevo: "Diseño nuevo",
    menu_simplificado: "Menú simplificado",
    envases: "Envases retornables",
    alcohol: "Venta de alcohol",
    bascula: "Báscula y venta por importe",
    armado: "Armar productos y extras",
    catalogo_por_proveedor: "Catálogo por proveedor",
    gafi_captura: "Gafi: códigos y fotos",
    recargas: "Recargas",
    mostrador: "Mostrador de precios",
    solo_mostrador: "Nexo Mostrador: mostrador, mercancía y recargas",
    conteo_existencias: "Llevar conteo de existencias (con Nexo Mostrador)",
    vendedor_market: "Vender en Market: panel sencillo para vender en línea sin punto de venta",
    pedidos_unico: "Pedidos: crear, sugerir y hechos",
    agenda_pagos: "Agenda de pagos a proveedores",
    llegada_sin_factura: "Llegada sin factura",
    catalogo_productos: "Catálogo de productos en PDF",
    precios_lote: "Actualizar precios por lote",
    unir_proveedores: "Unir proveedores repetidos",
    minimos_ventas: "Minimos y maximos con tus ventas",
    proveedores_nuevo: "Proveedores: diseño nuevo",
    autofactura: "Autofactura: el cliente factura su ticket",
    recibir_facil: "Recibir mercancía paso a paso",
    cobro_sin_venta: "Cobro sin venta (pasar dinero por la terminal sin que cuente como venta)"
};

let columnaLista = false;

async function asegurarColumna(pool) {
    if (columnaLista) return;
    await pool.query(`ALTER TABLE public.negocios ADD COLUMN IF NOT EXISTS funciones_beta JSONB NOT NULL DEFAULT '{}'::jsonb`);
    columnaLista = true;
}

// Un negocio con "_todas": true (solo se pone a mano en la base, p. ej. la cuenta de demostracion) recibe TODAS las funciones nuevas,
// tambien las que se agreguen despues, sin tener que encenderlas; lo que su dueño apague a proposito (false) se respeta.
// Estas NO se encienden solas con "_todas": cambian lo que imprime el ticket y lo que ve el cliente, asi que el negocio las prende a proposito.
const SOLO_EXPLICITAS = ["autofactura", "solo_mostrador", "vendedor_market", "conteo_existencias", "recibir_facil", "cobro_sin_venta"]; // solo_mostrador recorta el menu: JAMAS se enciende solo

// Ferreterias (decision del dueño del producto, 2026-12-08): sin interruptores, todo lo nuevo aparece solo.
// Recargas se queda como estaba (sigue en demostracion); solo_mostrador, vendedor_market y autofactura nunca se encienden solas.
const DE_FERRETERIA = { _todas: true, recibir_facil: true, recargas: false };
const esFerreteria = giro => /^ferreter/i.test(String(giro || "").trim());

function limpiar(valor) {
    const salida = {};
    const todas = Boolean(valor && valor._todas === true);
    Object.keys(FUNCIONES).forEach(clave => { salida[clave] = valor ? (todas && !SOLO_EXPLICITAS.includes(clave) ? valor[clave] !== false : valor[clave] === true) : false; });
    return salida;
}

module.exports = (app, pool, requerirAccesoNegocio) => {
    const negocioId = req => req.negocioDispositivo?.negocio_id ?? req.negocioAutenticado?.negocio_id;

    app.get("/funciones-beta", requerirAccesoNegocio, async (req, res) => {
        try {
            await asegurarColumna(pool);
            const fila = (await pool.query(`SELECT funciones_beta, giro FROM public.negocios WHERE id = $1`, [negocioId(req)])).rows[0];
            let valor = fila?.funciones_beta;
            // Nexo Mostrador y Vender en Market tienen su propio menu corto: a esos no se les prende nada.
            const ferreteria = esFerreteria(fila?.giro) && !valor?.solo_mostrador && !valor?.vendedor_market;

            // Una ferreteria recien creada queda igual que las demas (se guarda para que el resto del servidor lea lo mismo).
            if (ferreteria && valor?._todas !== true) {
                valor = (await pool.query(`UPDATE public.negocios SET funciones_beta = $2::jsonb || COALESCE(funciones_beta, '{}'::jsonb) WHERE id = $1 RETURNING funciones_beta`, [negocioId(req), JSON.stringify(DE_FERRETERIA)])).rows[0]?.funciones_beta;
            }

            res.json({ ok: true, funciones: limpiar(valor), nombres: FUNCIONES, sinInterruptores: ferreteria });
        } catch (error) {
            // Sin la columna (o sin permiso de la base): todo apagado, nunca un error que estorbe al negocio.
            res.json({ ok: true, funciones: limpiar({}), nombres: FUNCIONES });
        }
    });

    // Las puede encender o apagar cualquier persona del negocio (dueño o empleado), por decision del dueño del producto.
    app.put("/funciones-beta", requerirAccesoNegocio, async (req, res) => {
        try {
            const clave = String(req.body?.clave || "");

            if (!FUNCIONES[clave]) { res.status(400).json({ ok: false, error: "Esa función no existe." }); return; }

            await asegurarColumna(pool);
            const fila = (await pool.query(
                `UPDATE public.negocios SET funciones_beta = jsonb_set(COALESCE(funciones_beta, '{}'::jsonb), ARRAY[$2]::text[], to_jsonb($3::boolean)), updated_at = NOW()
                 WHERE id = $1 RETURNING funciones_beta`,
                [negocioId(req), clave, req.body?.activo === true]
            )).rows[0];

            res.json({ ok: true, funciones: limpiar(fila?.funciones_beta) });
        } catch (error) {
            responderError(res, error);
        }
    });
};

module.exports.FUNCIONES = FUNCIONES;
