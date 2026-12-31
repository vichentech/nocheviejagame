param(
    [string]$Revision = 'HEAD',
    [Parameter(Mandatory = $true)][string]$OutputDirectory
)

$ErrorActionPreference = 'Stop'
if ($Revision -notmatch '^[A-Za-z0-9._/-]+$') { throw 'Revisión Git no válida.' }
$repo = (& git rev-parse --show-toplevel)
if ($LASTEXITCODE -ne 0) { throw 'Ejecuta este script dentro del repositorio.' }
$commit = (& git -C $repo rev-parse --verify "$Revision^{commit}")
if ($LASTEXITCODE -ne 0 -or $commit -notmatch '^[0-9a-f]{40}$') { throw 'No se encontró el commit.' }
$output = (Resolve-Path -LiteralPath $OutputDirectory).Path
$destination = Join-Path $output "nochevieja-$commit.tar"
if (Test-Path -LiteralPath $destination) { throw "El paquete ya existe: $destination" }

# Only these application paths are eligible. In particular backend/uploads and
# nginx/certs are tracked in older commits and must never enter a release.
$roots = @(
    'backend/Dockerfile', 'backend/.dockerignore', 'backend/package.json', 'backend/package-lock.json',
    'backend/server.js', 'backend/explanationAudio.js', 'backend/middleware', 'backend/models',
    'backend/routes', 'backend/scripts/prepare_explanation_audio.js',
    'frontend/Dockerfile', 'frontend/.dockerignore', 'frontend/nginx.conf', 'frontend/package.json',
    'frontend/package-lock.json', 'frontend/index.html', 'frontend/vite.config.js', 'frontend/src', 'frontend/public',
    'deployment/apply-release.sh'
)
$entries = @(& git -C $repo -c core.quotepath=false ls-tree -r $commit -- @roots)
if ($LASTEXITCODE -ne 0) { throw 'No se pudo inspeccionar el commit.' }
$files = @()
foreach ($entry in $entries) {
    if ($entry -notmatch '^(100644|100755) blob [0-9a-f]{40}\t(.+)$') { throw 'El paquete contiene una ruta no regular o no válida.' }
    $file = $Matches[2]
    if ($file -notmatch '^[A-Za-z0-9._/-]+$') { throw "Ruta no compatible con el despliegue: $file" }
    if ($file -match '(^|/)(\.env[^/]*|uploads|node_modules|dist|\.git|certs|mongo_data)(/|$)' -or
        $file -match '(?i)(backup|respaldo|\.pem$|\.key$|\.archive$|\.tar(\.gz)?$)') {
        throw "Ruta privada o de datos excluida del paquete: $file"
    }
    $files += $file
}
$required = @('backend/Dockerfile','backend/package.json','backend/package-lock.json','backend/server.js',
    'frontend/Dockerfile','frontend/package.json','frontend/package-lock.json','frontend/index.html',
    'frontend/src/main.jsx','deployment/apply-release.sh')
foreach ($file in $required) { if ($file -notin $files) { throw "El commit no contiene el archivo requerido: $file" } }

$tmp = Join-Path ([IO.Path]::GetTempPath()) ('nochevieja-release-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $tmp | Out-Null
$archive = Join-Path $tmp 'paquete.tar'
$marker = Join-Path $tmp 'REVISION.txt'
try {
    # Git for Windows can otherwise expand LF to CRLF inside `git archive`.
    & git -C $repo -c core.autocrlf=false archive --format=tar "--output=$archive" $commit -- @files
    if ($LASTEXITCODE -ne 0) { throw 'No se pudo crear el archivo desde Git.' }
    # Validate actual tar bytes, not the worktree or PowerShell text output.
    $tarProgram = (Get-Command tar -CommandType Application).Source
    foreach ($shellFile in @($files | Where-Object { $_ -match '\.sh$' })) {
        $process = [Diagnostics.Process]::new()
        $process.StartInfo.FileName = $tarProgram
        $process.StartInfo.Arguments = '-xOf "{0}" "{1}"' -f $archive, $shellFile
        $process.StartInfo.UseShellExecute = $false
        $process.StartInfo.RedirectStandardOutput = $true
        $process.StartInfo.RedirectStandardError = $true
        $bytes = [IO.MemoryStream]::new()
        try {
            if (-not $process.Start()) { throw "No se pudo comprobar $shellFile en el tar." }
            $process.StandardOutput.BaseStream.CopyTo($bytes)
            $tarError = $process.StandardError.ReadToEnd()
            $process.WaitForExit()
            if ($process.ExitCode -ne 0) { throw "No se pudo leer $shellFile en el tar: $tarError" }
            if ($bytes.ToArray() -contains [byte]13) { throw "El script $shellFile contiene retornos CR; el paquete no es válido para Linux." }
        } finally {
            $bytes.Dispose()
            $process.Dispose()
        }
    }
    [IO.File]::WriteAllText($marker, "$commit`n", [Text.UTF8Encoding]::new($false))
    & tar -rf $archive -C $tmp REVISION.txt
    if ($LASTEXITCODE -ne 0) { throw 'No se pudo añadir la revisión al paquete.' }
    $listing = @(& tar -tf $archive)
    if ($LASTEXITCODE -ne 0 -or 'REVISION.txt' -notin $listing) { throw 'No se pudo verificar el paquete.' }
    [IO.File]::Copy($archive, $destination, $false)
    $hash = (Get-FileHash -LiteralPath $destination -Algorithm SHA256).Hash.ToLowerInvariant()
    Write-Output "Commit: $commit"
    Write-Output "Paquete: $destination"
    Write-Output "SHA-256: $hash"
    Write-Output 'El paquete solo contiene el commit indicado; cambios sin confirmar no están incluidos.'
} finally {
    if (Test-Path -LiteralPath $archive) { Remove-Item -LiteralPath $archive -Force }
    if (Test-Path -LiteralPath $marker) { Remove-Item -LiteralPath $marker -Force }
    if (Test-Path -LiteralPath $tmp) { Remove-Item -LiteralPath $tmp -Force }
}
