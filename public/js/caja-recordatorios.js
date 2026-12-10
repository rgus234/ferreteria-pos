/* Recordatorios de caja -- avisa si nadie ha abierto turno al entrar
   al sistema, y avisa antes de irse si ya paso la hora de cierre
   habitual del negocio y el turno sigue abierto. Reusa el mismo
   endpoint que ya usa la pantalla de Caja (/caja/turno-activo) y el
   toast no bloqueante ya existente (mostrarToastPOS). Un aviso por
   dia por equipo -- no se repite cada vez que se recarga la pagina. */

const CAJA_RECORDATORIO_APERTURA_KEY = "cajaRecordatorioAperturaFecha";
const CAJA_RECORDATORIO_CIERRE_KEY = "cajaRecordatorioCierreFecha";
const CAJA_RECORDATORIO_INTERVALO_MS = 5 * 60 * 1000;

let cajaRecordatorioCierreIniciado = false;

// Nexo Mostrador (p. ej. La Rinconada) no maneja caja: no se muestra ningun aviso de abrir, cerrar o turno.
function cajaNoAplicaPOS() {
 return typeof window.funcionBeta === "function" && window.funcionBeta("solo_mostrador");
}

function fechaHoyPOS() {
 return new Date().toISOString().slice(0, 10);
}

async function hayTurnoAbiertoCajaPOS() {
 try {
  const respuesta = await fetch("/caja/turno-activo");
  const datos = await respuesta.json();
  return Boolean(datos?.turno);
 } catch (error) {
  return null;
 }
}

// Al entrar: si la caja viene de un dia anterior, se avisa (una vez al dia por persona). No bloquea las ventas.
async function revisarCajaOlvidadaPOS() {
 if (cajaNoAplicaPOS()) return;
 const llave = `cajaOlvidadaAvisoFecha_${(typeof usuarioActual !== "undefined" && usuarioActual?.id) || "equipo"}`;
 if (localStorage.getItem(llave) === fechaHoyPOS()) return;

 let aviso = null;
 try {
  aviso = (await (await fetch("/caja/turno-activo")).json())?.aviso;
 } catch (error) {
  return;
 }
 if (!aviso) return;

 localStorage.setItem(llave, fechaHoyPOS());

 mostrarToastPOS(`Tu caja quedó abierta desde el ${aviso.desde}. Ciérrala antes de empezar.`, {
  titulo: "Caja sin cerrar",
  tipo: "alerta",
  autoDismiss: false,
  accion: {
   texto: "Cerrar esa caja",
   onClick: async () => {
    if (typeof mostrarCajaPOS === "function") await mostrarCajaPOS();
    if (typeof abrirModalCerrarTurnoCaja === "function") abrirModalCerrarTurnoCaja();
   }
  }
 });
}

async function revisarAperturaCajaPOS() {
 if (cajaNoAplicaPOS()) return;
 revisarCajaOlvidadaPOS();
 if (typeof avisarCajaDeOtroPOS === "function") avisarCajaDeOtroPOS();

 if (localStorage.getItem(CAJA_RECORDATORIO_APERTURA_KEY) === fechaHoyPOS()) return;

 const hayTurno = await hayTurnoAbiertoCajaPOS();
 if (hayTurno !== false || cajaNoAplicaPOS()) return;

 localStorage.setItem(CAJA_RECORDATORIO_APERTURA_KEY, fechaHoyPOS());

 mostrarToastPOS("Todavia no has abierto la caja hoy.", {
  titulo: "Caja cerrada",
  tipo: "alerta",
  accion: {
   texto: "Abrir caja ahora",
   onClick: () => {
    if (typeof mostrarCajaPOS === "function") mostrarCajaPOS();
   }
  }
 });
}

async function revisarCierreCajaPOS() {
 if (cajaNoAplicaPOS()) return;
 const horaCierre = estadoLicenciaNexoPOS?.horaCierre;
 if (!horaCierre) return;

 if (localStorage.getItem(CAJA_RECORDATORIO_CIERRE_KEY) === fechaHoyPOS()) return;

 const ahora = new Date();
 const [horas, minutos] = horaCierre.split(":").map(Number);
 const limite = new Date(ahora);
 limite.setHours(horas, minutos, 0, 0);

 if (ahora < limite) return;

 const hayTurno = await hayTurnoAbiertoCajaPOS();
 if (!hayTurno) return;

 localStorage.setItem(CAJA_RECORDATORIO_CIERRE_KEY, fechaHoyPOS());

 mostrarToastPOS("Ya paso tu hora de cierre habitual y la caja sigue abierta.", {
  titulo: "No olvides cerrar la caja",
  tipo: "alerta",
  autoDismiss: false,
  accion: {
   texto: "Cerrar caja ahora",
   onClick: async () => {
    if (typeof mostrarCajaPOS === "function") await mostrarCajaPOS();
    if (typeof abrirModalCerrarTurnoCaja === "function") abrirModalCerrarTurnoCaja();
   }
  }
 });
}

const DIAS_SEMANA_HORARIO_POS = ["domingo", "lunes", "martes", "miercoles", "jueves", "viernes", "sabado"];

// Horario laboral por empleado (usuarioActual.horarioLaboral, ya
// sincronizado con el servidor via empleadosCache()) -- a diferencia
// de revisarCierreCajaPOS (una sola hora para todo el negocio), esto
// es por empleado y por dia de la semana. El servidor ya bloquea la
// venta de verdad si el turno vencio y sigue con caja abierta (ver
// exigirTurnoDentroDeHorario) -- este aviso es solo para que se entere
// antes de intentar cobrar, mismo componente que el resto de avisos de
// caja (mostrarToastPOS, no bloqueante en si mismo).
async function revisarHorarioLaboralPOS() {
 if (cajaNoAplicaPOS()) return;
 const horario = usuarioActual?.horarioLaboral;
 if (!horario) return;

 const hoy = DIAS_SEMANA_HORARIO_POS[new Date().getDay()];
 const deHoy = horario[hoy];
 if (!deHoy?.fin) return;

 const ahora = new Date();
 const horaActual = `${String(ahora.getHours()).padStart(2, "0")}:${String(ahora.getMinutes()).padStart(2, "0")}`;
 if (horaActual < deHoy.fin) return;

 const llaveAviso = `cajaRecordatorioHorarioFecha_${usuarioActual.id}`;
 if (localStorage.getItem(llaveAviso) === fechaHoyPOS()) return;

 const hayTurno = await hayTurnoAbiertoCajaPOS();
 if (!hayTurno) return;

 localStorage.setItem(llaveAviso, fechaHoyPOS());

 mostrarToastPOS(`Tu turno termino a las ${deHoy.fin} y la caja sigue abierta. Cierrala para seguir vendiendo -- si no, se te va a pedir el PIN de un administrador en la siguiente venta.`, {
  titulo: "Turno terminado",
  tipo: "alerta",
  autoDismiss: false,
  accion: {
   texto: "Cerrar caja ahora",
   onClick: async () => {
    if (typeof mostrarCajaPOS === "function") await mostrarCajaPOS();
    if (typeof abrirModalCerrarTurnoCaja === "function") abrirModalCerrarTurnoCaja();
   }
  }
 });
}

function iniciarRecordatorioCierreCajaPOS() {
 if (cajaRecordatorioCierreIniciado) return;
 cajaRecordatorioCierreIniciado = true;

 revisarCierreCajaPOS();
 revisarHorarioLaboralPOS();
 setInterval(revisarCierreCajaPOS, CAJA_RECORDATORIO_INTERVALO_MS);
 setInterval(revisarHorarioLaboralPOS, CAJA_RECORDATORIO_INTERVALO_MS);
}
