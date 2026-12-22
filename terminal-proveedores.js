// Marcas de terminal con las que Nexo puede cobrar. Cada una trae las mismas cuatro operaciones, asi el cobro
// (cobro-terminal-server.js) no sabe de que marca es la terminal:
//   crear({ token, monto, referencia, terminalId })  -> { id }   manda el cobro a la terminal
//   ver(token, id)                                   -> estado de Nexo: esperando | aprobado | rechazado | cancelado | vencido
//   cancelar(token, id)                              -> pide cancelar el cobro pendiente
//   simular(token, id, resultado)                    -> solo pruebas: "aprobado" o "rechazado"
// Para agregar una marca (Clip, Openpay...) se agrega su adaptador aqui y se le da un nombre en `proveedores`.

const mp = require("./mercado-pago");

const mercadopago = {
    nombre: "Mercado Pago",
    crear: async ({ token, monto, referencia, terminalId }) => ({ id: (await mp.crearOrden(token, { monto, referencia, terminalId })).id }),
    ver: async (token, id) => mp.estadoNexo((await mp.verOrden(token, id)).status),
    cancelar: (token, id) => mp.cancelarOrden(token, id),
    simular: (token, id, resultado) => mp.simularOrden(token, id, resultado),
    // Mercado Pago no deja repetir la referencia: cada intento lleva la suya.
    referenciaUnica: true
};

const proveedores = { mercadopago };
const DEFECTO = "mercadopago";

const proveedor = clave => proveedores[clave || DEFECTO] || null;

module.exports = { proveedor, proveedores, DEFECTO };
