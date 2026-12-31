$ErrorActionPreference = 'Stop'
$repo = (& git rev-parse --show-toplevel)
$realGit = (Get-Command git -CommandType Application).Source
$work = Join-Path ([IO.Path]::GetTempPath()) ('nochevieja-package-test-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $work | Out-Null
$oldIndex = $env:GIT_INDEX_FILE
$oldPath = $env:PATH
$oldConfigCount = $env:GIT_CONFIG_COUNT
$oldConfigKey = $env:GIT_CONFIG_KEY_0
$oldConfigValue = $env:GIT_CONFIG_VALUE_0
try {
    # A disposable index and tree exercise packaging without making a commit or changing the user's index.
    $env:GIT_INDEX_FILE = Join-Path $work 'index'
    & $realGit -C $repo read-tree HEAD
    if ($LASTEXITCODE -ne 0) { throw 'No se pudo preparar el índice temporal.' }
    & $realGit -C $repo add -- backend/Dockerfile backend/package.json backend/package-lock.json backend/.dockerignore frontend/.dockerignore deployment/apply-release.sh
    if ($LASTEXITCODE -ne 0) { throw 'No se pudo preparar el árbol de prueba.' }
    $tree = (& $realGit -C $repo write-tree)
    if ($LASTEXITCODE -ne 0 -or $tree -notmatch '^[0-9a-f]{40}$') { throw 'No se pudo preparar el árbol de prueba.' }
    # Reproduce Windows Git's autocrlf=true environment and confirm the test
    # would detect the original bug before invoking the fixed packager.
    $env:GIT_CONFIG_COUNT = '1'
    $env:GIT_CONFIG_KEY_0 = 'core.autocrlf'
    $env:GIT_CONFIG_VALUE_0 = 'true'
    $baseline = Join-Path $work 'autocrlf-true.tar'
    & $realGit -C $repo -c core.autocrlf=true archive --format=tar "--output=$baseline" $tree -- deployment/apply-release.sh
    if ($LASTEXITCODE -ne 0) { throw 'No se pudo crear el tar de referencia.' }
    $baselineDir = Join-Path $work 'baseline'
    New-Item -ItemType Directory -Path $baselineDir | Out-Null
    & tar -xf $baseline -C $baselineDir deployment/apply-release.sh
    if ($LASTEXITCODE -ne 0) { throw 'No se pudo examinar el tar de referencia.' }
    if (-not ([IO.File]::ReadAllBytes((Join-Path $baselineDir 'deployment/apply-release.sh')) -contains [byte]13)) {
        throw 'El tar de referencia no reproduce autocrlf=true; la prueba no es concluyente.'
    }
    $env:NOCHEVIEJA_TEST_TREE = $tree
    $env:NOCHEVIEJA_REAL_GIT = $realGit
    $mockDir = Join-Path $work 'bin'
    New-Item -ItemType Directory -Path $mockDir | Out-Null
    Copy-Item -LiteralPath (Join-Path $repo 'deployment/tests/git.cmd') -Destination (Join-Path $mockDir 'git.cmd')
    $env:PATH = "$mockDir;$oldPath"
    & powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $repo 'deployment/package-release.ps1') -Revision HEAD -OutputDirectory $work
    if ($LASTEXITCODE -ne 0) { throw 'Falló el empaquetador.' }
    $archive = Join-Path $work "nochevieja-$tree.tar"
    $listing = @(& tar -tf $archive)
    if ($LASTEXITCODE -ne 0) { throw 'No se pudo inspeccionar el tar.' }
    if ('REVISION.txt' -notin $listing -or 'deployment/apply-release.sh' -notin $listing -or 'backend/.dockerignore' -notin $listing -or 'frontend/.dockerignore' -notin $listing) { throw 'Faltan archivos de release.' }
    if ($listing | Where-Object { $_ -match '(?i)(^|/)(uploads|certs|\.env[^/]*|node_modules|mongo_data)(/|$)|backup|\.pem$|\.key$' }) { throw 'El tar contiene datos excluidos.' }
    $marker = (& tar -xOf $archive REVISION.txt).Trim()
    if ($marker -ne $tree) { throw 'La revisión embebida no coincide.' }
    $extracted = Join-Path $work 'extraido'
    New-Item -ItemType Directory -Path $extracted | Out-Null
    & tar -xf $archive -C $extracted deployment/apply-release.sh
    if ($LASTEXITCODE -ne 0) { throw 'No se pudo examinar el script del paquete.' }
    $scriptPath = Join-Path $extracted 'deployment/apply-release.sh'
    if ([IO.File]::ReadAllBytes($scriptPath) -contains [byte]13) { throw 'El script del paquete contiene CRLF.' }
    $actualBlob = (& $realGit -C $repo hash-object --no-filters $scriptPath)
    $expectedBlob = (& $realGit -C $repo rev-parse "$tree`:deployment/apply-release.sh")
    if ($actualBlob -ne $expectedBlob) { throw 'El script del tar no coincide con los bytes del árbol Git.' }
    Write-Output "PASS: autocrlf=true reproducido; tar LF idéntico al blob, sin datos ni secretos; fixture: $work"
} finally {
    $env:PATH = $oldPath
    $env:GIT_INDEX_FILE = $oldIndex
    $env:GIT_CONFIG_COUNT = $oldConfigCount
    $env:GIT_CONFIG_KEY_0 = $oldConfigKey
    $env:GIT_CONFIG_VALUE_0 = $oldConfigValue
}
