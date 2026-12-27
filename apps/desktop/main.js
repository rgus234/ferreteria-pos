const { app, BrowserWindow, ipcMain, session, shell } = require("electron");
const { autoUpdater } = require("electron-updater");
const fs = require("fs/promises");
const path = require("path");
const crypto = require("crypto");
const os = require("os");
const { execFile } = require("child_process");
const localDb = require("./local-db");
const { comandosDeTicket } = require("./escpos");
const { activarCacheDeAppShell } = require("./offline-shell-cache");

// Los equipos de una ferreteria varian mucho (graficas integradas
// viejas, drivers desactualizados, a veces una maquina virtual para
// soporte remoto) -- el POS es HTML/CSS/JS de negocio, sin video ni
// WebGL, asi que no necesita GPU para nada. Sin esto, si el proceso de
// GPU de Chromium falla varias veces seguidas, Electron cierra la app
// COMPLETA sin ningun aviso ("GPU process isn't usable. Goodbye.") --
// justo el tipo de crash silencioso que un cliente describe como "no
// abre". Debe llamarse antes de app.whenReady().
app.disableHardwareAcceleration();

const DEFAULT_API_URL = "https://app.nexoposoficial.com";
const CONFIG_FILE = "desktop-config.json";

let mainWindow;
let configCache;
let updateTimer;
let checkinTimer;
let modoRespaldoActivo = false;
let reintentoTimer = null;
let updateState = {
  status: "idle",
  updateAvailable: false,
  currentVersion: app.getVersion(),
  latestVersion: null
};

function execFileAsync(file, args, options = {}) {
  return new Promise((resolve, reject) => {
    execFile(file, args, options, (error, stdout, stderr) => {
      if (error) {
        error.stdout = stdout;
        error.stderr = stderr;
        reject(error);
        return;
      }

      resolve({ stdout, stderr });
    });
  });
}

function configPath() {
  return path.join(app.getPath("userData"), CONFIG_FILE);
}

function normalizeSlug(value) {
  return String(value || "ferreteria-olimpico")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80) || "ferreteria-olimpico";
}

function normalizeUrl(value) {
  const raw = String(value || DEFAULT_API_URL).trim();
  const withProtocol = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
  return withProtocol.replace(/\/+$/, "");
}

async function readConfig() {
  if (configCache) return configCache;

  try {
    const content = await fs.readFile(configPath(), "utf8");
    configCache = JSON.parse(content);
  } catch (error) {
    configCache = {};
  }

  if (!configCache.deviceId) {
    configCache.deviceId = crypto.randomUUID();
  }

  configCache.apiBaseUrl = normalizeUrl(configCache.apiBaseUrl);
  configCache.negocioSlug = normalizeSlug(configCache.negocioSlug);
  configCache.deviceName = configCache.deviceName || os.hostname();

  await writeConfig(configCache);
  return configCache;
}

async function writeConfig(nextConfig) {
  const currentConfig = configCache || {};
  const apiBaseUrl =
    nextConfig.apiBaseUrl !== undefined
      ? nextConfig.apiBaseUrl
      : currentConfig.apiBaseUrl;
  const negocioSlug =
    nextConfig.negocioSlug !== undefined
      ? nextConfig.negocioSlug
      : currentConfig.negocioSlug;

  configCache = {
    ...currentConfig,
    ...nextConfig,
    deviceId: nextConfig.deviceId || currentConfig.deviceId || crypto.randomUUID(),
    apiBaseUrl: normalizeUrl(apiBaseUrl),
    negocioSlug: normalizeSlug(negocioSlug),
    deviceName: nextConfig.deviceName || currentConfig.deviceName || os.hostname()
  };

  await fs.mkdir(app.getPath("userData"), { recursive: true });
  await fs.writeFile(configPath(), JSON.stringify(configCache, null, 2));
  localDb.saveSetting("desktopConfig", configCache);
  return configCache;
}

async function apiRequest(endpoint, options = {}) {
  const config = await readConfig();
  const url = `${config.apiBaseUrl}${endpoint}`;
  const headers = {
    "content-type": "application/json",
    // requerirAccesoNegocio (server.js) solo reconoce x-dispositivo-token
    // o Authorization -- x-negocio-slug/x-device-id no los lee para
    // nada. Sin este header, TODA llamada de este archivo (updates,
    // sync, checkin) respondia 401 en silencio desde el refactor de
    // ese middleware; el error se tragaba porque runAutoUpdateCheck()
    // atrapa sus propios fallos. config.dispositivoToken lo guarda
    // saveDeviceLink() (ver nexo:save-device-link) apenas el
    // renderer termina de vincular el equipo.
    "x-dispositivo-token": config.dispositivoToken || "",
    "x-negocio-slug": config.negocioSlug,
    "x-device-id": config.deviceId,
    ...(options.headers || {})
  };

  const response = await fetch(url, {
    ...options,
    headers
  });

  const body = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(body.error || `Error HTTP ${response.status}`);
  }

  return body;
}

function emitUpdateStatus(partial) {
  updateState = {
    ...updateState,
    ...partial,
    currentVersion: app.getVersion(),
    updatedAt: new Date().toISOString()
  };

  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send("nexo:update-status-changed", updateState);
  }

  return updateState;
}

function configureAutoUpdater() {
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.allowPrerelease = false;

  autoUpdater.on("checking-for-update", () => {
    emitUpdateStatus({
      status: "checking",
      message: "Buscando actualizaciones"
    });
  });

  autoUpdater.on("update-available", info => {
    emitUpdateStatus({
      status: "available",
      updateAvailable: true,
      latestVersion: info?.version || null,
      message: "Actualizacion disponible, descargando"
    });
  });

  autoUpdater.on("update-not-available", info => {
    emitUpdateStatus({
      status: "current",
      updateAvailable: false,
      latestVersion: info?.version || app.getVersion(),
      message: "Nexo esta actualizado"
    });
  });

  autoUpdater.on("download-progress", progress => {
    emitUpdateStatus({
      status: "downloading",
      updateAvailable: true,
      downloadPercent: Math.round(progress?.percent || 0),
      message: "Descargando actualizacion"
    });
  });

  autoUpdater.on("update-downloaded", info => {
    emitUpdateStatus({
      status: "downloaded",
      updateAvailable: true,
      latestVersion: info?.version || null,
      message: "Actualizacion descargada, reiniciando"
    });

    // Cuenta este reinicio -- si se repite demasiado seguido (ver
    // detectarCicloDeActualizacionAtorado), el proximo arranque muestra
    // una pantalla clara en vez de repetir el ciclo en silencio.
    registrarReinicioPorActualizacion().catch(() => {});

    // 20s en vez de 5s -- ahora que el cliente si muestra un aviso
    // (public/js/desktop-updates.js) cuando este evento llega, la
    // espera necesita ser lo bastante larga para que un cajero a
    // medio cobrar alcance a verlo y reaccionar, no solo un parpadeo
    // antes de que la app se cierre sola.
    //
    // isSilent=true: con nsis.oneClick=true el instalador ya puede
    // correr sin mostrar ninguna pantalla. Antes isSilent iba en false
    // y con oneClick=false eso abria el asistente clasico (Siguiente/
    // Instalar/Finalizar) tras cerrar la app -- en una caja sin nadie
    // pendiente del monitor ese instalador se quedaba esperando clics
    // para siempre, y la app jamas volvia a abrir la version nueva
    // (asi se quedo atorada Ferreteria Olimpico en 1.0.1 por meses).
    setTimeout(() => {
      autoUpdater.quitAndInstall(true, true);
    }, 20000);
  });

  autoUpdater.on("error", error => {
    emitUpdateStatus({
      status: "error",
      updateAvailable: false,
      error: error.message,
      message: "No se pudo actualizar automaticamente"
    });
  });
}

async function checkForUpdateMetadata() {
  const config = await readConfig();
  const plataforma = "windows";
  const currentVersion = app.getVersion();
  const query = new URLSearchParams({
    canal: "stable",
    plataforma,
    currentVersion
  });

  try {
    const response = await apiRequest(`/updates/latest?${query.toString()}`, {
      method: "GET",
      headers: {
        "x-app-version": currentVersion
      }
    });

    const updateInfo = {
      checkedAt: new Date().toISOString(),
      updateAvailable: Boolean(response.updateAvailable),
      currentVersion,
      latestVersion: response.latest?.version || null,
      latest: response.latest || null
    };

    await writeConfig({
      lastUpdateCheck: updateInfo
    });

    return updateInfo;
  } catch (error) {
    const updateInfo = {
      checkedAt: new Date().toISOString(),
      updateAvailable: false,
      currentVersion,
      latestVersion: config.lastUpdateCheck?.latestVersion || null,
      error: error.message
    };

    await writeConfig({
      lastUpdateCheck: updateInfo
    });

    return updateInfo;
  }
}

async function runAutoUpdateCheck(options = {}) {
  const manual = Boolean(options.manual);
  const metadata = await checkForUpdateMetadata();

  emitUpdateStatus({
    status: app.isPackaged ? "metadata" : "development",
    updateAvailable: Boolean(metadata.updateAvailable),
    latestVersion: metadata.latestVersion,
    latest: metadata.latest,
    message: app.isPackaged
      ? "Metadata de version consultada"
      : "Auto-update real solo corre en la app instalada"
  });

  if (!app.isPackaged) {
    return {
      ok: true,
      packaged: false,
      metadata,
      state: updateState
    };
  }

  try {
    emitUpdateStatus({
      status: "checking",
      message: manual ? "Buscando actualizacion manual" : "Buscando actualizacion"
    });

    const result = await autoUpdater.checkForUpdates();

    return {
      ok: true,
      packaged: true,
      metadata,
      updateInfo: result?.updateInfo || null,
      state: updateState
    };
  } catch (error) {
    emitUpdateStatus({
      status: "error",
      error: error.message,
      message: "No se pudo consultar la actualizacion"
    });

    return {
      ok: false,
      packaged: true,
      metadata,
      error: error.message,
      state: updateState
    };
  }
}

// Reporta al servidor que version/estado tiene este equipo de verdad
// (tabla public.dispositivos) -- se dejo de llamar por completo al
// quitar la pantalla vieja de activacion (commit 6cc75af) y nunca se
// reemplazo, asi que desde entonces ningun cliente reporta su version
// real: el admin no tiene forma de saber si alguien sigue en una
// version vieja. Sin dispositivoToken (equipo recien instalado, aun
// sin vincular) no hay nada que reportar todavia -- se sale en
// silencio, se vuelve a intentar solo en el proximo ciclo.
async function checkInDevice() {
  const config = await readConfig();
  if (!config.dispositivoToken) return { ok: false, sinVincular: true };

  const syncStats = localDb.syncStats();
  const localStats = localDb.localDataStats(config.negocioSlug);

  try {
    const response = await apiRequest("/dispositivos/checkin", {
      method: "POST",
      body: JSON.stringify({
        deviceId: config.deviceId,
        nombreEquipo: config.deviceName,
        plataforma: "windows",
        appVersion: app.getVersion(),
        osVersion: os.release(),
        arch: os.arch(),
        update: {
          latestVersion: updateState.latestVersion,
          updateAvailable: updateState.updateAvailable
        },
        sync: {
          pendiente: syncStats?.pendiente,
          error: syncStats?.error,
          ultimoError: syncStats?.ultimoError
        },
        localStats
      })
    });

    await writeConfig({ lastCheckinAt: new Date().toISOString() });
    return { ok: true, ...response };
  } catch (error) {
    await writeConfig({
      lastCheckinError: error.message,
      lastCheckinErrorAt: new Date().toISOString()
    });
    return { ok: false, error: error.message };
  }
}

async function syncPendingEvents() {
  const config = await readConfig();
  const eventos = localDb.pendingEvents(100, config.negocioSlug);

  if (eventos.length === 0) {
    return {
      ok: true,
      enviados: 0,
      aceptados: [],
      duplicados: [],
      errores: [],
      stats: localDb.syncStats()
    };
  }

  try {
    const response = await apiRequest("/sync/push", {
      method: "POST",
      body: JSON.stringify({
        deviceId: config.deviceId,
        eventos
      })
    });

    const synced = [
      ...(response.aceptados || []),
      ...(response.duplicados || [])
    ];

    localDb.markEventsSynced(synced);
    localDb.applySyncMappings(config.negocioSlug, response.aplicados || []);

    const failed = eventos
      .map(event => event.eventId)
      .filter(eventId => !synced.includes(eventId));

    if (failed.length > 0) {
      localDb.markEventsFailed(failed, "La nube no confirmo el evento");
    }

    return {
      ...response,
      enviados: eventos.length,
      stats: localDb.syncStats()
    };
  } catch (error) {
    localDb.markEventsFailed(
      eventos.map(event => event.eventId),
      error.message
    );

    return {
      ok: false,
      enviados: 0,
      error: error.message,
      stats: localDb.syncStats()
    };
  }
}

async function retryFailedAndSync() {
  const reactivados = localDb.retryFailedEvents();
  const resultado = await syncPendingEvents();

  return {
    ...resultado,
    reactivados,
    stats: localDb.syncStats()
  };
}

async function pullCloudEvents() {
  const response = await apiRequest("/sync/pull", {
    method: "GET"
  });

  localDb.saveInboundEvents(response.eventos || []);

  return {
    ...response,
    recibidos: (response.eventos || []).length
  };
}

async function loadPosWindow() {
  const config = await readConfig();
  await mainWindow.loadURL(`${config.apiBaseUrl}/?desktop=1`);
}

// mainWindow.loadURL() no trae limite de tiempo propio -- con internet
// lento o una conexion que se cuelga a medias (ni exito ni error, ej.
// DNS que tarda mucho, wifi debil), la promesa se puede quedar sin
// resolver ni rechazar para siempre. Sin esto, quien se quede en esa
// situacion ve "Cargando tu negocio..." indefinidamente, sin llegar
// nunca ni al POS ni a la pantalla de "sin conexion" que ya existe
// (bug real reportado por un cliente: instalacion 100% limpia, se
// quedaba pegado ahi). Esta funcion no cancela la carga original --
// Electron ya abandona una navegacion en curso en cuanto se le pide
// cargar otra cosa (mainWindow.loadFile en mostrarPantallaSinConexion),
// mismo comportamiento que un navegador normal -- solo deja de
// esperarla y sigue adelante.
function esperarConLimite(promesa, ms) {
  return new Promise((resolve, reject) => {
    let liquidado = false;
    const timer = setTimeout(() => {
      if (liquidado) return;
      liquidado = true;
      reject(new Error("La carga esta tardando demasiado"));
    }, ms);

    promesa.then(
      valor => { if (!liquidado) { liquidado = true; clearTimeout(timer); resolve(valor); } },
      error => { if (!liquidado) { liquidado = true; clearTimeout(timer); reject(error); } }
    );
  });
}

const TIMEOUT_CARGA_INICIAL_MS = 20000;

// Si el ciclo "descarga actualizacion -> se reinicia sola" se repite
// varias veces seguidas (instalacion duplicada, actualizacion que no
// termina de aplicarse, etc.) el cliente antes solo veia la app
// abrirse y cerrarse sin explicacion, una y otra vez. Estas 3
// funciones lo detectan y rompen el ciclo con una pantalla clara en
// vez de repetirlo en silencio -- ver update-stuck.html.
const UMBRAL_REINICIOS_ATORADOS = 2;
const VENTANA_REINICIOS_ATORADOS_MS = 15 * 60 * 1000;
const ESPERA_SALUD_ANTES_DE_RESETEAR_MS = 2 * 60 * 1000;

async function registrarReinicioPorActualizacion() {
  const config = await readConfig();
  await writeConfig({
    updateRestartCount: Number(config.updateRestartCount || 0) + 1,
    updateRestartAt: new Date().toISOString()
  });
}

async function detectarCicloDeActualizacionAtorado() {
  const config = await readConfig();
  const conteo = Number(config.updateRestartCount || 0);
  if (conteo < UMBRAL_REINICIOS_ATORADOS) return false;

  const ultimoReinicio = config.updateRestartAt ? new Date(config.updateRestartAt).getTime() : 0;
  return (Date.now() - ultimoReinicio) < VENTANA_REINICIOS_ATORADOS_MS;
}

// Se llama solo despues de que loadPosWindow() SI cargo bien -- si el
// proceso sigue vivo (nadie llamo quitAndInstall) pasados los 2
// minutos, la actualizacion realmente funciono y el contador se
// limpia. Si en cambio el proceso muere antes por otro reinicio, este
// timer nunca llega a correr y el contador sigue sumando, que es
// justo la señal que se busca.
function programarResetDeContadorActualizacion() {
  setTimeout(() => {
    writeConfig({ updateRestartCount: 0, updateRestartAt: null }).catch(() => {});
  }, ESPERA_SALUD_ANTES_DE_RESETEAR_MS);
}

async function intentarCargaNormal() {
  try {
    await mainWindow.loadFile(path.join(__dirname, "loading.html"));
  } catch {
    // Un archivo local casi nunca falla -- si pasa, loadPosWindow()/
    // mostrarPantallaSinConexion() de abajo terminan mostrando algo
    // de todos modos.
  }

  try {
    await esperarConLimite(loadPosWindow(), TIMEOUT_CARGA_INICIAL_MS);
    programarResetDeContadorActualizacion();
    checkInDevice().catch(() => {});
  } catch (error) {
    await mostrarPantallaSinConexion(error);
  }
}

async function mostrarPantallaActualizacionAtorada() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  await mainWindow.loadFile(path.join(__dirname, "update-stuck.html"));
  if (!mainWindow.isVisible()) mainWindow.show();
}

function detenerReintento() {
  if (reintentoTimer) {
    clearInterval(reintentoTimer);
    reintentoTimer = null;
  }
}

function programarReintento() {
  if (reintentoTimer) return;

  reintentoTimer = setInterval(async () => {
    try {
      await esperarConLimite(loadPosWindow(), TIMEOUT_CARGA_INICIAL_MS);
      detenerReintento();
      modoRespaldoActivo = false;
    } catch {
      // Sigue sin conexion y sin cache -- se intenta de nuevo en el
      // siguiente ciclo, sin que el cajero tenga que hacer nada.
    }
  }, 5000);
}

// El detalle tecnico del error (si se tiene) se manda como query param a
// offline-fallback.html -- nunca reemplaza el mensaje principal, solo
// ayuda a diagnosticar por soporte cuando alguien reporta "no abre" sin
// mas contexto (antes se perdia por completo, la pantalla no distinguia
// entre "de verdad sin internet" y cualquier otra causa).
async function mostrarPantallaSinConexion(error) {
  if (modoRespaldoActivo) return;
  modoRespaldoActivo = true;

  if (error) {
    console.error("Nexo: fallo la carga inicial -", error.message || error);
  }

  if (mainWindow && !mainWindow.isDestroyed()) {
    await mainWindow.loadFile(path.join(__dirname, "offline-fallback.html"), {
      query: error?.message ? { detalle: String(error.message).slice(0, 200) } : {}
    });
    if (!mainWindow.isVisible()) mainWindow.show();
  }

  programarReintento();
}

async function setupOfflineShellCache() {
  const config = await readConfig();
  const cacheDir = path.join(app.getPath("userData"), "app-shell-cache");
  const hostsPermitidos = new Set([new URL(config.apiBaseUrl).hostname, "cdn.jsdelivr.net"]);

  activarCacheDeAppShell(session.defaultSession, cacheDir, hostsPermitidos);
}

async function getDefaultPrinterName() {
  if (!mainWindow || mainWindow.isDestroyed()) return "";

  const printers =
    await mainWindow.webContents.getPrintersAsync();

  return printers.find(printer => printer.isDefault)?.name || printers[0]?.name || "";
}

// Manda bytes tal cual a la impresora instalada en Windows, sin que el driver los acomode en hojas.
async function enviarRawAImpresora(printerName, datos) {
  const archivo = path.join(app.getPath("temp"), `nexo-impresion-${crypto.randomUUID()}.bin`);
  await fs.writeFile(archivo, datos);

  const script = `
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;

public class RawPrinterHelper {
  [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Ansi)]
  public class DOCINFOA {
    [MarshalAs(UnmanagedType.LPStr)] public string pDocName;
    [MarshalAs(UnmanagedType.LPStr)] public string pOutputFile;
    [MarshalAs(UnmanagedType.LPStr)] public string pDataType;
  }

  [DllImport("winspool.Drv", EntryPoint="OpenPrinterA", SetLastError=true, CharSet=CharSet.Ansi, ExactSpelling=true, CallingConvention=CallingConvention.StdCall)]
  public static extern bool OpenPrinter(string szPrinter, out IntPtr hPrinter, IntPtr pd);

  [DllImport("winspool.Drv", EntryPoint="ClosePrinter", SetLastError=true, ExactSpelling=true, CallingConvention=CallingConvention.StdCall)]
  public static extern bool ClosePrinter(IntPtr hPrinter);

  [DllImport("winspool.Drv", EntryPoint="StartDocPrinterA", SetLastError=true, CharSet=CharSet.Ansi, ExactSpelling=true, CallingConvention=CallingConvention.StdCall)]
  public static extern bool StartDocPrinter(IntPtr hPrinter, Int32 level, [In, MarshalAs(UnmanagedType.LPStruct)] DOCINFOA di);

  [DllImport("winspool.Drv", EntryPoint="EndDocPrinter", SetLastError=true, ExactSpelling=true, CallingConvention=CallingConvention.StdCall)]
  public static extern bool EndDocPrinter(IntPtr hPrinter);

  [DllImport("winspool.Drv", EntryPoint="StartPagePrinter", SetLastError=true, ExactSpelling=true, CallingConvention=CallingConvention.StdCall)]
  public static extern bool StartPagePrinter(IntPtr hPrinter);

  [DllImport("winspool.Drv", EntryPoint="EndPagePrinter", SetLastError=true, ExactSpelling=true, CallingConvention=CallingConvention.StdCall)]
  public static extern bool EndPagePrinter(IntPtr hPrinter);

  [DllImport("winspool.Drv", EntryPoint="WritePrinter", SetLastError=true, ExactSpelling=true, CallingConvention=CallingConvention.StdCall)]
  public static extern bool WritePrinter(IntPtr hPrinter, IntPtr pBytes, Int32 dwCount, out Int32 dwWritten);
}
"@

$printerName = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String("${Buffer.from(printerName, "utf8").toString("base64")}"))
$bytes = [IO.File]::ReadAllBytes([Text.Encoding]::UTF8.GetString([Convert]::FromBase64String("${Buffer.from(archivo, "utf8").toString("base64")}")))
$handle = [IntPtr]::Zero
if (-not [RawPrinterHelper]::OpenPrinter($printerName, [ref]$handle, [IntPtr]::Zero)) { throw "No se pudo abrir la impresora: $printerName" }
$doc = New-Object RawPrinterHelper+DOCINFOA
$doc.pDocName = "Nexo"
$doc.pDataType = "RAW"
$ptr = [Runtime.InteropServices.Marshal]::AllocCoTaskMem($bytes.Length)
try {
  [Runtime.InteropServices.Marshal]::Copy($bytes, 0, $ptr, $bytes.Length)
  [void][RawPrinterHelper]::StartDocPrinter($handle, 1, $doc)
  [void][RawPrinterHelper]::StartPagePrinter($handle)
  $written = 0
  if (-not [RawPrinterHelper]::WritePrinter($handle, $ptr, $bytes.Length, [ref]$written)) { throw "La impresora no recibio el ticket" }
  [void][RawPrinterHelper]::EndPagePrinter($handle)
  [void][RawPrinterHelper]::EndDocPrinter($handle)
} finally {
  [Runtime.InteropServices.Marshal]::FreeCoTaskMem($ptr)
  [void][RawPrinterHelper]::ClosePrinter($handle)
}
`;

  try {
    await execFileAsync("powershell.exe", [
      "-NoProfile",
      "-ExecutionPolicy",
      "Bypass",
      "-EncodedCommand",
      Buffer.from(script, "utf16le").toString("base64")
    ], {
      windowsHide: true,
      timeout: 30000
    });
  } finally {
    await fs.unlink(archivo).catch(() => {});
  }
}

async function openCashDrawerRaw(options = {}) {
  const printerName =
    options.printerName || await getDefaultPrinterName();

  if (!printerName) {
    throw new Error("No hay impresora configurada para abrir el cajon");
  }

  await enviarRawAImpresora(printerName, Buffer.from([
    ...(options.drawer === false ? [] : [27, 112, 0, 25, 250]),
    ...(options.cutPaper ? [29, 86, 66, 0] : [])
  ]));

  return {
    ok: true,
    printerName
  };
}

// Ticket directo (impresoras termicas): todo va en un solo envio, con el corte y el cajon.
async function printTicketDirect(payload = {}) {
  const html = String(payload.html || "");
  if (!html.trim()) throw new Error("Ticket vacio");

  const printerName = payload.printerName || await getDefaultPrinterName();
  if (!printerName) throw new Error("No hay impresora configurada");

  const ticket = await comandosDeTicket(html, payload.anchoMm, { cortar: payload.cutPaper !== false, cajon: false });
  const copias = Math.min(5, Math.max(1, Number(payload.copies) || 1));
  const cajon = payload.openCashDrawer ? [Buffer.from([27, 112, 0, 25, 250])] : [];
  await enviarRawAImpresora(printerName, Buffer.concat([...Array(copias).fill(ticket), ...cajon]));

  return { ok: true, printerName };
}

async function printTicketDesktop(payload = {}) {
  const html =
    String(payload.html || "");

  if (!html.trim()) {
    throw new Error("Ticket vacio");
  }

  const printerName =
    payload.printerName || await getDefaultPrinterName();

  const printWindow = new BrowserWindow({
    show: false,
    width: 420,
    height: 720,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true
    }
  });

  try {
    await printWindow.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);

    await new Promise((resolve, reject) => {
      printWindow.webContents.print({
        silent: Boolean(payload.silent),
        deviceName: printerName || undefined,
        copies: Math.max(1, Number(payload.copies || 1) || 1),
        printBackground: true,
        // Papel del largo del ticket (en micras): sin esto se usa el de la impresora y sale largo o partido.
        ...(Number(payload.anchoMm) > 0 && Number(payload.altoMm) > 0
          ? { pageSize: { width: Math.round(payload.anchoMm * 1000), height: Math.round(payload.altoMm * 1000) } }
          : {}),
        margins: {
          marginType: "none"
        }
      }, (success, failureReason) => {
        if (!success) {
          reject(new Error(failureReason || "No se pudo imprimir"));
          return;
        }

        resolve();
      });
    });

    if (payload.openCashDrawer || payload.cutPaper) {
      await openCashDrawerRaw({
        printerName,
        drawer: Boolean(payload.openCashDrawer),
        cutPaper: Boolean(payload.cutPaper)
      });
    }

    return {
      ok: true,
      printerName
    };
  } finally {
    if (!printWindow.isDestroyed()) {
      printWindow.close();
    }
  }
}

async function createWindow() {
  localDb.initLocalDatabase(app.getPath("userData"));

  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 1024,
    minHeight: 700,
    title: "Nexo",
    show: false,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  mainWindow.once("ready-to-show", () => {
    mainWindow.show();
  });

  // Con "Conectar Gmail" abriendo el navegador normal del equipo (ver
  // nexo:open-external), el dueno completa la conexion FUERA de esta
  // ventana -- sin esto, Recepcion Inteligente se quedaria mostrando
  // "no conectado" hasta que la pantalla se recargara por otra razon.
  // Avisar al renderer cuando la ventana vuelve a tener foco (ej. el
  // dueno regresa de Chrome) es la misma señal que ya usa cualquier
  // pestaña de este navegador para refrescar su estado al volver.
  mainWindow.on("focus", () => {
    mainWindow.webContents.send("nexo:window-focused");
  });

  // Si el documento principal falla al cargar (sin internet y sin nada
  // en la cache de apps-shell-cache todavia, ej. equipo recien
  // instalado) se muestra una pantalla clara en vez de quedar en blanco,
  // y se reintenta solo hasta que la red vuelva. errorCode -3 es
  // ERR_ABORTED, que ocurre seguido por navegaciones canceladas sin ser
  // un fallo real, asi que se ignora.
  mainWindow.webContents.on("did-fail-load", (_event, errorCode, errorDescription, _validatedURL, isMainFrame) => {
    if (!isMainFrame || errorCode === -3) return;
    mostrarPantallaSinConexion(new Error(`${errorDescription || "Error de carga"} (${errorCode})`));
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (!url || url === "about:blank") {
      return {
        action: "allow",
        overrideBrowserWindowOptions: {
          width: 900,
          height: 720,
          autoHideMenuBar: true,
          webPreferences: {
            contextIsolation: true,
            nodeIntegration: false
          }
        }
      };
    }

    shell.openExternal(url);
    return { action: "deny" };
  });

  // Pantalla de carga local (instantanea, no depende de la red) antes
  // de pedir el POS real a app.nexoposoficial.com -- antes de esto,
  // en una conexion lenta la ventana se quedaba oculta (show:false)
  // sin ninguna señal de que la app si estaba abriendo hasta que el
  // sitio completo terminara de cargar. did-fail-load (arriba) sigue
  // cubriendo el caso de que la carga real fracase.
  //
  // Si el equipo ya se reinicio varias veces seguidas por una
  // actualizacion (ver registrarReinicioPorActualizacion), no tiene
  // caso repetir el mismo ciclo una vez mas -- se muestra una pantalla
  // clara en vez de dejar que la app se abra y se cierre sola otra vez.
  if (await detectarCicloDeActualizacionAtorado()) {
    await mostrarPantallaActualizacionAtorada();
  } else {
    await intentarCargaNormal();
  }

  setTimeout(() => {
    runAutoUpdateCheck().catch(() => {});
  }, 15000);
}

function startBackgroundJobs() {
  if (updateTimer) return;

  updateTimer = setInterval(async () => {
    await runAutoUpdateCheck();
  }, 30 * 60 * 1000);

  checkinTimer = setInterval(() => {
    checkInDevice().catch(() => {});
  }, 10 * 60 * 1000);
}

ipcMain.handle("nexo:get-config", async () => readConfig());

// Guarda el token de dispositivo y el negocio vinculado en disco (fuera
// del localStorage del navegador embebido) para que, si ese almacenamiento
// se pierde (perfil de Chromium corrupto, limpieza de disco, etc.), la app
// pueda reconectarse sola en vez de mandar al usuario al asistente de
// "negocio nuevo" -- ver intentarReconexionAutomaticaNegocio() en
// config-auth.js, que depende de que activatedAt quede guardado aqui.
ipcMain.handle("nexo:save-device-link", async (_event, payload = {}) => {
  const dispositivoToken = String(payload.dispositivoToken || "").trim();
  if (!dispositivoToken) {
    throw new Error("dispositivoToken requerido");
  }

  return writeConfig({
    dispositivoToken,
    negocioSlug: payload.negocioSlug || undefined,
    activatedAt: new Date().toISOString()
  });
});

ipcMain.handle("nexo:clear-device-link", async () => {
  return writeConfig({
    dispositivoToken: null,
    activatedAt: null
  });
});

ipcMain.handle("nexo:update-status", async () => ({
  ok: true,
  state: updateState,
  metadata: await checkForUpdateMetadata()
}));

ipcMain.handle("nexo:update-check", async () => runAutoUpdateCheck({ manual: true }));

ipcMain.handle("nexo:update-install", async () => {
  if (!app.isPackaged) {
    return {
      ok: false,
      error: "La instalacion de updates solo funciona en la app empaquetada"
    };
  }

  autoUpdater.quitAndInstall(false, true);
  return { ok: true };
});

// Boton "Reintentar" de update-stuck.html -- limpia el contador de
// reinicios y vuelve a intentar la carga normal sobre la MISMA
// ventana (nunca crear otra con createWindow(), tendria 2 abiertas).
ipcMain.handle("nexo:retry-after-update-loop", async () => {
  await writeConfig({ updateRestartCount: 0, updateRestartAt: null });
  await intentarCargaNormal();
  return { ok: true };
});

ipcMain.handle("nexo:queue-event", async (_event, payload) => {
  if (!payload?.tipo) {
    throw new Error("tipo de evento requerido");
  }

  const eventId =
    payload?.eventId || crypto.randomUUID();

  localDb.enqueueEvent({
    eventId,
    tipo: payload?.tipo,
    entidad: payload?.entidad,
    entidadId: payload?.entidadId,
    payload: payload?.payload || {}
  });

  return {
    ok: true,
    eventId,
    stats: localDb.syncStats()
  };
});

ipcMain.handle("nexo:sync-push", async () => syncPendingEvents());

ipcMain.handle("nexo:sync-retry", async () => retryFailedAndSync());

ipcMain.handle("nexo:sync-pull", async () => pullCloudEvents());

ipcMain.handle("nexo:sync-stats", async () => ({
  ok: true,
  stats: localDb.syncStats()
}));

ipcMain.handle("nexo:local-data-stats", async () => {
  const config = await readConfig();

  return {
    ok: true,
    stats: localDb.localDataStats(config.negocioSlug)
  };
});

ipcMain.handle("nexo:cache-save", async (_event, payload) => {
  const config = await readConfig();

  if (!payload?.cacheKey || !payload?.endpoint) {
    throw new Error("cacheKey y endpoint son requeridos");
  }

  localDb.saveResourceCache({
    negocioSlug: config.negocioSlug,
    cacheKey: payload.cacheKey,
    endpoint: payload.endpoint,
    payload: payload.payload
  });

  localDb.hydrateStructuredCache(
    config.negocioSlug,
    payload.endpoint,
    payload.payload
  );

  return {
    ok: true,
    cacheKey: payload.cacheKey
  };
});

ipcMain.handle("nexo:cache-get", async (_event, payload) => {
  const config = await readConfig();

  if (!payload?.cacheKey) {
    throw new Error("cacheKey requerido");
  }

  const cached =
    localDb.getResourceCache(config.negocioSlug, payload.cacheKey);

  return {
    ok: Boolean(cached),
    cacheKey: payload.cacheKey,
    cached
  };
});

ipcMain.handle("nexo:structured-cache-get", async (_event, payload) => {
  const config = await readConfig();

  if (!payload?.endpoint) {
    throw new Error("endpoint requerido");
  }

  const data =
    localDb.getStructuredResource(config.negocioSlug, payload.endpoint);

  return {
    ok: Boolean(data),
    endpoint: payload.endpoint,
    data
  };
});

ipcMain.handle("nexo:list-printers", async () => {
  if (!mainWindow || mainWindow.isDestroyed()) {
    return {
      ok: false,
      printers: []
    };
  }

  const printers =
    await mainWindow.webContents.getPrintersAsync();

  return {
    ok: true,
    printers: printers.map(printer => ({
      name: printer.name,
      displayName: printer.displayName || printer.name,
      description: printer.description || "",
      status: printer.status || 0,
      isDefault: Boolean(printer.isDefault)
    }))
  };
});

ipcMain.handle("nexo:print-ticket", async (_event, payload) => printTicketDesktop(payload));
ipcMain.handle("nexo:print-ticket-direct", async (_event, payload) => printTicketDirect(payload));

ipcMain.handle("nexo:open-cash-drawer", async (_event, payload = {}) => openCashDrawerRaw(payload));

// Bug real reportado por el dueno: "Conectar Gmail" (Recepcion
// Inteligente) navegaba la ventana PRINCIPAL de Electron directo a
// accounts.google.com con window.location.href -- setWindowOpenHandler
// (arriba) solo intercepta ventanas NUEVAS, nunca una navegacion en la
// misma ventana, asi que ese viaje completo al login de Google corria
// adentro del webview de la app. Cualquier tropiezo de red durante los
// varios saltos de redireccion de Google (los mismos disparan
// did-fail-load con normalidad) activaba mostrarPantallaSinConexion()
// y de ahi el recargo de vuelta a app.nexoposoficial.com, tirando el
// flujo de OAuth a la mitad -- exactamente lo que el dueno describio
// (pantalla de "sin conexion" unos segundos, la app se "reinicia" y
// regresa a Recepcion Inteligente sin haber conectado nada). Un
// reintento inmediato despues de eso ya le mostraba a Google el
// generico "Error 401 (Solicitud incorrecta)" en vez del consentimiento.
// Fix real: la ventana principal nunca navega fuera de Nexo -- el link
// de conectar se abre en el navegador normal del equipo (Chrome/Edge),
// igual que ya hace setWindowOpenHandler con cualquier otro link
// externo. Se valida que sea http(s) por si un renderer comprometido
// intentara abrir otra cosa (file:, un ejecutable, etc.).
ipcMain.handle("nexo:open-external", async (_event, url) => {
  try {
    const analizada = new URL(String(url || ""));
    if (analizada.protocol !== "https:" && analizada.protocol !== "http:") {
      return { ok: false, error: "URL no permitida" };
    }
    await shell.openExternal(analizada.href);
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error.message };
  }
});

// Mandar por WhatsApp desde la app de escritorio: si la app de WhatsApp para Windows esta instalada se abre directo (sin pasar por el
// navegador); si no, se abre WhatsApp Web como siempre. Solo acepta un numero de 10 a 15 digitos y un texto: nunca una URL del renderer.
// (La ventana principal jamas navega a whatsapp://: un protocolo desconocido dispararia did-fail-load y la pantalla de "sin conexion".)
ipcMain.handle("nexo:abrir-whatsapp", async (_event, payload = {}) => {
  try {
    const digitos = String(payload.numero || "").replace(/\D/g, "");
    if (digitos && !/^\d{10,15}$/.test(digitos)) return { ok: false, error: "Numero no valido" };

    const mensaje = String(payload.texto || "").slice(0, 4000);
    let instalada = false;

    try {
      const info = await app.getApplicationInfoForProtocol("whatsapp://");
      instalada = Boolean(info && (info.name || info.path));
    } catch (error) {
      instalada = false;
    }

    const url = instalada
      ? `whatsapp://send?${digitos ? `phone=${digitos}&` : ""}text=${encodeURIComponent(mensaje)}`
      : `https://wa.me/${digitos}${mensaje ? `?text=${encodeURIComponent(mensaje)}` : ""}`;

    await shell.openExternal(url);
    return { ok: true, via: instalada ? "app" : "web" };
  } catch (error) {
    return { ok: false, error: error.message };
  }
});

app.whenReady().then(async () => {
  // Bug real encontrado al verificar el primer arranque: en una
  // instalacion nueva (sin config.json todavia) setupOfflineShellCache()
  // termina llamando localDb.saveSetting() antes de que createWindow()
  // alcanzara a inicializar la base local -- tronaba con "Base local
  // no inicializada" como rechazo de promesa sin capturar, en el
  // arranque mas importante de todos. initLocalDatabase() ya es
  // idempotente (linea "if (db) return db;"), asi que adelantarla
  // aqui es seguro y no afecta la llamada que ya existe dentro de
  // createWindow().
  localDb.initLocalDatabase(app.getPath("userData"));

  configureAutoUpdater();
  await setupOfflineShellCache();
  await createWindow();
  startBackgroundJobs();
});

app.on("window-all-closed", () => {
  if (updateTimer) clearInterval(updateTimer);
  if (checkinTimer) clearInterval(checkinTimer);
  detenerReintento();
  if (process.platform !== "darwin") {
    app.quit();
  }
});

app.on("activate", () => {
  if (BrowserWindow.getAllWindows().length === 0) {
    createWindow();
  }
});
