/* Un campo numerico que trae "0" dejaba el cursor antes del cero: al teclear 5 quedaba "50". Al entrar al campo,
   el cero queda seleccionado y lo que se teclee lo reemplaza. Vale para todos los campos, tambien los que se crean despues. */
(function () {
 if (window.__seleccionarCero) return;
 window.__seleccionarCero = true;

 const esCero = campo => campo && campo.tagName === "INPUT" && campo.type === "number" && campo.value !== "" && Number(campo.value) === 0 && !campo.readOnly;
 const seleccionar = campo => { if (esCero(campo)) { try { campo.select(); } catch (error) { /* algun navegador no deja seleccionar */ } } };

 // El clic coloca el cursor despues del foco: por eso se repite en el siguiente instante y al soltar el boton.
 document.addEventListener("focusin", evento => { seleccionar(evento.target); setTimeout(() => { if (document.activeElement === evento.target) seleccionar(evento.target); }, 0); }, true);
 document.addEventListener("mouseup", evento => { if (esCero(evento.target)) { evento.preventDefault(); seleccionar(evento.target); } }, true);
})();
