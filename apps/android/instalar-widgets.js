// Pone los widgets y atajos en el proyecto Android de Bubblewrap (por defecto, la carpeta del usuario).
// Si "bubblewrap update" regenera el proyecto, se vuelve a correr:  node apps/android/instalar-widgets.js
const fs = require("fs");
const path = require("path");
const PROYECTO = process.argv[2] || require("os").homedir();
const VERSION = 7;
const URL_BASE = "https://app.nexoposoficial.com/dueno?atajo=";
const main = path.join(PROYECTO, "app/src/main");

const escribir = (rel, texto) => {
    const destino = path.join(main, rel);
    fs.mkdirSync(path.dirname(destino), { recursive: true });
    fs.writeFileSync(destino, texto);
};

// ---- iconos (trazos blancos o azules) ----
const TRAZOS = {
    recarga: "M9,2h6a3,3 0 0 1 3,3v14a3,3 0 0 1 -3,3H9a3,3 0 0 1 -3,-3V5a3,3 0 0 1 3,-3z M13,7l-3,5h4l-3,5",
    cobrar: "M4,6h16a2,2 0 0 1 2,2v9a2,2 0 0 1 -2,2H4a2,2 0 0 1 -2,-2V8a2,2 0 0 1 2,-2z M12,9.5a3,3 0 1 0 0.01,0z",
    escanear: "M3,7V4h4 M17,4h4v3 M21,17v3h-4 M7,20H3v-3 M7,8v8 M11,8v8 M14,8v8 M17,8v8"
};
const trazo = (d, color) => `<path android:pathData="${d}" android:strokeColor="${color}" android:strokeWidth="2" android:strokeLineCap="round" android:strokeLineJoin="round" android:fillColor="#00000000"/>`;
const vector = (dp, cuerpo, lienzo = 24) => `<vector xmlns:android="http://schemas.android.com/apk/res/android" android:width="${dp}dp" android:height="${dp}dp" android:viewportWidth="${lienzo}" android:viewportHeight="${lienzo}">\n${cuerpo}\n</vector>\n`;

for (const [nombre, d] of Object.entries(TRAZOS)) {
    escribir(`res/drawable/ico_${nombre}_blanco.xml`, vector(32, trazo(d, "#FFFFFFFF")));
    escribir(`res/drawable/ico_${nombre}_azul.xml`, vector(32, trazo(d, "#FF1F62C4")));
    // Icono del atajo: circulo azul con el dibujo blanco al centro.
    escribir(`res/drawable/atajo_${nombre}.xml`, vector(48, `<path android:fillColor="#FF1F62C4" android:pathData="M24,0a24,24 0 1 0 0.01,0z"/>\n<group android:translateX="12" android:translateY="12">${trazo(d, "#FFFFFFFF")}</group>`, 48));
}

const forma = (color, radio) => `<shape xmlns:android="http://schemas.android.com/apk/res/android" android:shape="rectangle"><solid android:color="${color}"/><corners android:radius="${radio}dp"/></shape>\n`;
escribir("res/drawable/widget_fondo.xml", forma("#FFFFFFFF", 24));
escribir("res/drawable/widget_azul.xml", forma("#FF1F62C4", 18));
escribir("res/drawable/widget_claro.xml", forma("#FFEEF3FC", 18));

// ---- diseños ----
const boton = (id, fondo, icono, texto, color, margen) => `    <LinearLayout android:id="@+id/${id}" android:layout_width="0dp" android:layout_height="match_parent" android:layout_weight="1"${margen ? ' android:layout_marginStart="8dp"' : ""}
        android:background="@drawable/${fondo}" android:gravity="center" android:orientation="vertical" android:contentDescription="${texto}">
        <ImageView android:layout_width="28dp" android:layout_height="28dp" android:src="@drawable/${icono}" />
        <TextView android:layout_width="wrap_content" android:layout_height="wrap_content" android:layout_marginTop="4dp" android:text="${texto}" android:textColor="${color}" android:textSize="13sp" android:textStyle="bold" />
    </LinearLayout>`;

escribir("res/layout/widget_atajos.xml", `<?xml version="1.0" encoding="utf-8"?>
<LinearLayout xmlns:android="http://schemas.android.com/apk/res/android" android:layout_width="match_parent" android:layout_height="match_parent"
    android:background="@drawable/widget_fondo" android:orientation="horizontal" android:padding="10dp">
${boton("boton_recarga", "widget_azul", "ico_recarga_blanco", "Recarga", "#FFFFFFFF")}
${boton("boton_cobrar", "widget_claro", "ico_cobrar_azul", "Cobrar", "#FF101828", true)}
${boton("boton_escanear", "widget_claro", "ico_escanear_azul", "Escanear", "#FF101828", true)}
</LinearLayout>
`);

escribir("res/layout/widget_recarga.xml", `<?xml version="1.0" encoding="utf-8"?>
<FrameLayout xmlns:android="http://schemas.android.com/apk/res/android" android:layout_width="match_parent" android:layout_height="match_parent"
    android:background="@drawable/widget_fondo" android:padding="10dp">
    <LinearLayout android:id="@+id/boton_recarga" android:layout_width="match_parent" android:layout_height="match_parent"
        android:background="@drawable/widget_azul" android:gravity="center" android:orientation="vertical" android:contentDescription="Hacer recarga">
        <ImageView android:layout_width="44dp" android:layout_height="44dp" android:src="@drawable/ico_recarga_blanco" />
        <TextView android:layout_width="wrap_content" android:layout_height="wrap_content" android:layout_marginTop="6dp" android:gravity="center" android:text="Hacer recarga" android:textColor="#FFFFFFFF" android:textSize="14sp" android:textStyle="bold" />
    </LinearLayout>
</FrameLayout>
`);

const info = (layout, ancho, alto, celdasAncho, celdasAlto, descripcion) => `<?xml version="1.0" encoding="utf-8"?>
<appwidget-provider xmlns:android="http://schemas.android.com/apk/res/android"
    android:minWidth="${ancho}dp" android:minHeight="${alto}dp" android:targetCellWidth="${celdasAncho}" android:targetCellHeight="${celdasAlto}"
    android:resizeMode="horizontal|vertical" android:updatePeriodMillis="0" android:widgetCategory="home_screen"
    android:initialLayout="@layout/${layout}" android:previewLayout="@layout/${layout}" android:description="@string/${descripcion}" />
`;
escribir("res/xml/widget_atajos_info.xml", info("widget_atajos", 250, 80, 4, 1, "widget_atajos_descripcion"));
escribir("res/xml/widget_recarga_info.xml", info("widget_recarga", 110, 110, 2, 2, "widget_recarga_descripcion"));
escribir("res/values/widgets.xml", `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <string name="widget_atajos_nombre">Nexo: recarga, cobrar y escanear</string>
    <string name="widget_recarga_nombre">Nexo: solo recargas</string>
    <string name="widget_atajos_descripcion">Tres botones para entrar directo.</string>
    <string name="widget_recarga_descripcion">Un botón grande para hacer una recarga.</string>
</resources>
`);

// ---- codigo ----
const java = "java/com/nexoposoficial/app/twa/";
escribir(java + "BotonesWidget.java", `package com.nexoposoficial.app.twa;

import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.widget.RemoteViews;

/** Cada boton de un widget abre la app en su pantalla (/dueno?atajo=...). */
final class BotonesWidget {
    static void enlazar(Context contexto, RemoteViews vista, int boton, String atajo) {
        Intent intencion = new Intent(Intent.ACTION_VIEW, Uri.parse("${URL_BASE}" + atajo));
        intencion.setClass(contexto, LauncherActivity.class);
        intencion.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        vista.setOnClickPendingIntent(boton, PendingIntent.getActivity(contexto, atajo.hashCode(), intencion,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE));
    }
}
`);
const proveedor = (clase, layout, atajos) => `package com.nexoposoficial.app.twa;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.widget.RemoteViews;

public class ${clase} extends AppWidgetProvider {
    @Override
    public void onUpdate(Context contexto, AppWidgetManager administrador, int[] ids) {
        for (int id : ids) {
            RemoteViews vista = new RemoteViews(contexto.getPackageName(), R.layout.${layout});
${atajos.map(a => `            BotonesWidget.enlazar(contexto, vista, R.id.boton_${a}, "${a}");`).join("\n")}
            administrador.updateAppWidget(id, vista);
        }
    }
}
`;
escribir(java + "AtajosWidget.java", proveedor("AtajosWidget", "widget_atajos", ["recarga", "cobrar", "escanear"]));
escribir(java + "RecargaWidget.java", proveedor("RecargaWidget", "widget_recarga", ["recarga"]));

// ---- manifiesto, version y atajos ----
function editar(archivo, buscar, poner, yaEsta) {
    const t = fs.readFileSync(archivo, "utf8");
    if (yaEsta && yaEsta.test(t)) return;
    if (!buscar.test(t)) throw new Error(`No encontré dónde editar ${archivo}: ${buscar}`);
    fs.writeFileSync(archivo, t.replace(buscar, poner));
}

const receptor = (clase, nombre, info) => `        <receiver android:name="${clase}" android:label="@string/${nombre}" android:exported="false">
            <intent-filter>
                <action android:name="android.appwidget.action.APPWIDGET_UPDATE" />
            </intent-filter>
            <meta-data android:name="android.appwidget.provider" android:resource="@xml/${info}" />
        </receiver>
`;
editar(path.join(main, "AndroidManifest.xml"), /[ \t]*<\/application>/,
    m => receptor("AtajosWidget", "widget_atajos_nombre", "widget_atajos_info") + receptor("RecargaWidget", "widget_recarga_nombre", "widget_recarga_info") + m,
    /AtajosWidget/);

const atajos = [["recarga", "Hacer recarga", "Recarga"], ["cobrar", "Cobrar una venta", "Cobrar"], ["escanear", "Escanear producto", "Escanear"]]
    .map(([id, name, short_name]) => ({ id, name, short_name }));
const gradle = path.join(PROYECTO, "app/build.gradle");
editar(gradle, /shortcuts: \[\],/, `shortcuts: [\n${atajos.map(a => `        [name: '${a.name}', short_name: '${a.short_name}', url: '${URL_BASE}${a.id}', icon: 'atajo_${a.id}'],`).join("\n")}\n    ],`, /atajo_recarga/);
editar(gradle, /versionCode \d+/, `versionCode ${VERSION}`);
editar(gradle, /versionName "\d+"/, `versionName "${VERSION}"`);
// Play (proteccion automatica) exige Android 7 o mas nuevo.
editar(gradle, /minSdkVersion \d+/, "minSdkVersion 24");

const twaRuta = path.join(PROYECTO, "twa-manifest.json");
const twa = JSON.parse(fs.readFileSync(twaRuta, "utf8"));
twa.appVersionCode = VERSION;
twa.minSdkVersion = 24;
twa.appVersionName = twa.appVersion = String(VERSION);
fs.writeFileSync(twaRuta, JSON.stringify(twa, null, 2));
console.log("Widgets y atajos puestos; versión " + VERSION);
