$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$root = Join-Path $env:LOCALAPPDATA 'nexel\tools'
$dl   = Join-Path $root 'downloads'
New-Item -ItemType Directory -Force -Path $dl | Out-Null

function Get-File($url, $name) {
  $dest = Join-Path $dl $name
  if (Test-Path $dest) { Write-Output "CACHE  $name"; return $dest }
  Write-Output "BAIXAR $name <- $url"
  $sw = [Diagnostics.Stopwatch]::StartNew()
  Invoke-WebRequest -Uri $url -OutFile $dest -UseBasicParsing -TimeoutSec 900
  $mb = [math]::Round((Get-Item $dest).Length / 1MB, 1)
  Write-Output ("OK     {0}  {1} MB  {2}s" -f $name, $mb, [int]$sw.Elapsed.TotalSeconds)
  return $dest
}

function Expand-Zip($zip, $target) {
  if (Test-Path $target) { Write-Output "JA     $target"; return $target }
  New-Item -ItemType Directory -Force -Path $target | Out-Null
  Write-Output "EXTRAIR $zip -> $target"
  Expand-Archive -Path $zip -DestinationPath $target -Force
  return $target
}

# --- Node ---
$nodeZip = Get-File 'https://nodejs.org/dist/v26.14.0/node-v26.14.0-win-x64.zip' 'node.zip'
Expand-Zip $nodeZip (Join-Path $root 'node') | Out-Null

# --- Git (MinGit portatil) ---
$gitZip = Get-File 'https://github.com/git-for-windows/git/releases/download/v2.56.1.windows.2/MinGit-2.56.1.2-64-bit.zip' 'git.zip'
Expand-Zip $gitZip (Join-Path $root 'git') | Out-Null

# --- PostgreSQL 17 (binarios EDB, sem instalador) ---
$pgZip = Get-File 'https://get.enterprisedb.com/postgresql/postgresql-17.12-2-windows-x64-binaries.zip' 'pg.zip'
Expand-Zip $pgZip (Join-Path $root 'pg') | Out-Null

# --- PostgREST ---
$pgrZip = Get-File 'https://github.com/PostgREST/postgrest/releases/download/v16.6/postgrest-v16.6-windows-x86-64.zip' 'postgrest.zip'
Expand-Zip $pgrZip (Join-Path $root 'postgrest') | Out-Null

# --- Go (para compilar o GoTrue) ---
$goZip = Get-File 'https://go.dev/dl/go1.27.4.windows-amd64.zip' 'go.zip'
Expand-Zip $goZip (Join-Path $root 'go') | Out-Null

Write-Output '=== CONTEUDO ==='
Get-ChildItem $root -Directory | ForEach-Object { Write-Output $_.FullName }
Write-Output 'FIM'

Write-Output ''
Write-Output 'As ferramentas ficam fora do repositorio, entao nao entram no PATH'
Write-Output 'do Windows sozinhas. Em cada terminal novo, registre-as com:'
Write-Output ''
Write-Output '    . .\scripts\env.ps1'
Write-Output ''
Write-Output 'Ver docs/08-ambiente-de-desenvolvimento.md para a opcao permanente.'
