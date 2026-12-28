param([ValidateRange(1, 2100000000)][int]$VersionCode = 4)

$ErrorActionPreference = 'Stop'

$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
$ProjectRoot = Split-Path -Parent $Root
$Mobile = Join-Path $ProjectRoot 'mobile'
$Dist = Join-Path $Mobile 'dist-android'
$Build = Join-Path $Root 'build'
$VersionName = (Get-Content (Join-Path $ProjectRoot 'electron-app\package.json') -Raw | ConvertFrom-Json).version

$AndroidHome = $env:ANDROID_HOME
if (-not $AndroidHome -and $env:ANDROID_SDK_ROOT) { $AndroidHome = $env:ANDROID_SDK_ROOT }
if (-not $AndroidHome -and (Test-Path 'C:\Android')) { $AndroidHome = 'C:\Android' }
if (-not $AndroidHome) { throw 'No se encontró Android SDK. Define ANDROID_HOME.' }

$BuildTools = Join-Path $AndroidHome 'build-tools\35.0.0'
$Platform = Join-Path $AndroidHome 'platforms\android-35\android.jar'
$Aapt2 = Join-Path $BuildTools 'aapt2.exe'
$D8 = Join-Path $BuildTools 'd8.bat'
$ZipAlign = Join-Path $BuildTools 'zipalign.exe'
$ApkSigner = Join-Path $BuildTools 'apksigner.bat'
$JavaHome = $env:JAVA_HOME
if (-not $JavaHome) { throw 'No se encontró JAVA_HOME.' }
$Javac = Join-Path $JavaHome 'bin\javac.exe'
$Jar = Join-Path $JavaHome 'bin\jar.exe'
$KeyTool = Join-Path $JavaHome 'bin\keytool.exe'

foreach ($tool in @($Aapt2, $D8, $ZipAlign, $ApkSigner, $Platform, $Javac, $Jar, $KeyTool)) {
    if (-not (Test-Path $tool)) { throw "Falta una herramienta necesaria: $tool" }
}

Write-Host 'Generando la versión web para Android...'
Push-Location $Mobile
try { & npm.cmd run build:android; if ($LASTEXITCODE -ne 0) { throw 'Falló npm run build:android' } }
finally { Pop-Location }

if (Test-Path $Build) { Remove-Item $Build -Recurse -Force }
$AssetStage = Join-Path $Build 'apk-assets\assets\www'
New-Item -ItemType Directory -Force (Join-Path $Build 'classes'), (Join-Path $Build 'dex'), $AssetStage | Out-Null
Copy-Item (Join-Path $Dist '*') $AssetStage -Recurse -Force

Write-Host 'Compilando recursos...'
& $Aapt2 compile --dir (Join-Path $Root 'app\src\main\res') -o (Join-Path $Build 'res.zip')
if ($LASTEXITCODE -ne 0) { throw 'Falló aapt2 compile' }

Write-Host 'Enlazando APK base...'
& $Aapt2 link -o (Join-Path $Build 'app-unsigned.apk') `
    -I $Platform `
    --manifest (Join-Path $Root 'app\src\main\AndroidManifest.xml') `
    -R (Join-Path $Build 'res.zip') `
    --min-sdk-version 24 `
    --target-sdk-version 34 `
    --version-code $VersionCode `
    --version-name $VersionName `
    --auto-add-overlay
if ($LASTEXITCODE -ne 0) { throw 'Falló aapt2 link' }

Write-Host 'Compilando código Java...'
$JavaFiles = Get-ChildItem (Join-Path $Root 'app\src\main\java') -Recurse -Filter '*.java' | ForEach-Object { $_.FullName }
& $Javac -encoding UTF-8 -source 8 -target 8 -classpath $Platform -d (Join-Path $Build 'classes') $JavaFiles
if ($LASTEXITCODE -ne 0) { throw 'Falló javac' }

Write-Host 'Generando classes.dex...'
& $Jar cf (Join-Path $Build 'classes.jar') -C (Join-Path $Build 'classes') .
if ($LASTEXITCODE -ne 0) { throw 'Falló jar' }
& $D8 --lib $Platform --min-api 24 --output (Join-Path $Build 'dex') (Join-Path $Build 'classes.jar')
if ($LASTEXITCODE -ne 0) { throw 'Falló d8' }

# Se añaden los assets con jar para que las rutas internas usen '/' también en Windows.
& $Jar uf (Join-Path $Build 'app-unsigned.apk') -C (Join-Path $Build 'apk-assets') 'assets/www'
if ($LASTEXITCODE -ne 0) { throw 'No se pudieron añadir los assets al APK' }
& $Jar uf (Join-Path $Build 'app-unsigned.apk') -C (Join-Path $Build 'dex') classes.dex
if ($LASTEXITCODE -ne 0) { throw 'No se pudo añadir classes.dex al APK' }

Write-Host 'Alineando APK...'
& $ZipAlign -f -p 4 (Join-Path $Build 'app-unsigned.apk') (Join-Path $Build 'app-aligned.apk')
if ($LASTEXITCODE -ne 0) { throw 'Falló zipalign' }

$KeystoreDir = Join-Path $Root 'keystore'
$Keystore = Join-Path $KeystoreDir 'misnotas-release.jks'
$KeystoreProps = Join-Path $KeystoreDir 'keystore.properties'
New-Item -ItemType Directory -Force $KeystoreDir | Out-Null
if (-not (Test-Path $Keystore)) {
    Write-Host 'Creando clave de firma local...'
    $StorePass = 'MisNotas-' + ([guid]::NewGuid().ToString('N').Substring(0, 20)) + '!'
    $KeyPass = $StorePass
    & $KeyTool -genkeypair -v -keystore $Keystore -storetype PKCS12 -alias misnotas `
        -keyalg RSA -keysize 2048 -validity 10000 `
        -storepass $StorePass -keypass $KeyPass `
        -dname 'CN=Mis Notas, OU=Personal, O=Mis Notas, L=Madrid, C=ES'
    if ($LASTEXITCODE -ne 0) { throw 'Falló keytool' }
    $props = "storeFile=misnotas-release.jks`nstorePassword=$StorePass`nkeyAlias=misnotas`nkeyPassword=$KeyPass`n"
    [System.IO.File]::WriteAllText($KeystoreProps, $props, (New-Object System.Text.UTF8Encoding($false)))
}
if (-not (Test-Path $KeystoreProps)) { throw 'Falta android/keystore/keystore.properties' }
$Props = @{}
Get-Content $KeystoreProps | ForEach-Object {
    if ($_ -match '^\s*([^#=]+)=(.*)$') { $Props[$matches[1].Trim()] = $matches[2].Trim() }
}
if (-not $Props['storePassword'] -or -not $Props['keyPassword'] -or -not $Props['keyAlias']) {
    throw 'Las credenciales de firma están incompletas.'
}

$Output = Join-Path $Root 'MisNotas.apk'
Write-Host 'Firmando APK...'
& $ApkSigner sign `
    --ks $Keystore `
    --ks-key-alias $Props['keyAlias'] `
    --ks-pass "pass:$($Props['storePassword'])" `
    --key-pass "pass:$($Props['keyPassword'])" `
    --out $Output `
    (Join-Path $Build 'app-aligned.apk')
if ($LASTEXITCODE -ne 0) { throw 'Falló apksigner' }

Write-Host 'Verificando firma...'
& $ApkSigner verify --verbose $Output
if ($LASTEXITCODE -ne 0) { throw 'La verificación de la firma falló' }

Copy-Item $Output (Join-Path $ProjectRoot 'MisNotas.apk') -Force
$size = [math]::Round((Get-Item $Output).Length / 1MB, 2)
Write-Host ''
Write-Host "APK generada: $Output ($size MB)"
Write-Host "Copia en la raíz: $(Join-Path $ProjectRoot 'MisNotas.apk')"
