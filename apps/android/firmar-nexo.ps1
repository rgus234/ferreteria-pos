# Firma la version nueva para Play. La contraseña la escribes tu cuando la pida; no se guarda en ningun lado.
$jdk = "D:\.bubblewrap\jdk\jdk-17.0.11+9\bin"
$entrada = "$env:USERPROFILE\app\build\outputs\bundle\release\app-release.aab"
$salida = "D:\Descargas\NexoPOS-v6.aab"
& "$jdk\jarsigner.exe" -keystore "$env:USERPROFILE\android.keystore" -sigalg SHA256withRSA -digestalg SHA-256 -signedjar $salida $entrada nexopos
if ($LASTEXITCODE -ne 0) { Write-Host "No se firmó. Revisa la contraseña." -ForegroundColor Red; exit 1 }

# La firma debe ser la misma que la de la version que ya esta en Play.
function Get-Huella($archivo) { (& "$jdk\keytool.exe" -printcert -jarfile $archivo | Select-String "SHA256:" | Select-Object -First 1).ToString().Trim() }
if ((Get-Huella $salida) -eq (Get-Huella "$env:USERPROFILE\app-release-bundle.aab")) {
    Write-Host "Listo y con la misma firma de siempre: $salida" -ForegroundColor Green
} else {
    Write-Host "Se firmó, pero la firma NO coincide con la anterior. No la subas todavía." -ForegroundColor Yellow
}
