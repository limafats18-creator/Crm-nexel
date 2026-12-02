# Coloca as ferramentas portáteis do NEXEL no PATH da sessão atual.
#
# As ferramentas vivem em `%LOCALAPPDATA%\nexel\tools` (Node, Git,
# PostgreSQL), fora do repositório — o Git versiona só o código. Mas isso
# significa que, num terminal novo, `node`, `npm` e `git` não existem:
# o `setup-tools.ps1` instala, mas não registra.
#
# Este script resolve isso sem tocar na configuração permanente do
# Windows: ele só altera o PATH do terminal atual.
#
# Uso (no terminal, a partir da raiz do projeto):
#
#   . .\scripts\env.ps1
#
# O ponto inicial é obrigatório: sem ele, o PowerShell roda o script num
# escopo filho e o PATH se perde ao final.
#
# Para tornar permanente, veja a seção "PATH permanente" em
# docs/08-ambiente-de-desenvolvimento.md.

$ErrorActionPreference = 'Stop'

$root = Join-Path $env:LOCALAPPDATA 'nexel\tools'

if (-not (Test-Path $root)) {
    Write-Warning "Ferramentas nao encontradas em $root. Rode scripts\setup-tools.ps1 primeiro."
    return
}

# Node: o diretorio da pasta tem a versao no nome (node-v26.14.0-win-x64),
# entao resolvemos por glob em vez de fixar a versao.
$nodeDir = Get-ChildItem (Join-Path $root 'node') -Directory -ErrorAction SilentlyContinue |
    Where-Object { Test-Path (Join-Path $_.FullName 'node.exe') } |
    Sort-Object Name -Descending |
    Select-Object -First 1

$paths = @()

if ($nodeDir) { $paths += $nodeDir.FullName }

# Git: `cmd` traz o executavel; `mingw64\bin` traz o Git Credential
# Manager, sem o qual `git push` nao consegue se autenticar.
$gitCmd = Join-Path $root 'git\cmd'
$gcmBin = Join-Path $root 'git\mingw64\bin'
if (Test-Path $gitCmd) { $paths += $gitCmd }
if (Test-Path $gcmBin) { $paths += $gcmBin }

# PostgreSQL: `pg_ctl` e `psql`.
$pgBin = Join-Path $root 'pg\pgsql\bin'
if (Test-Path $pgBin) { $paths += $pgBin }

$current = $env:PATH -split ';' | Where-Object { $_ -ne '' }
$added = @()
foreach ($p in $paths) {
    if ($current -notcontains $p) {
        $env:PATH = "$env:PATH;$p"
        $added += $p
    }
}

if ($added.Count -eq 0) {
    Write-Output 'PATH ja contem as ferramentas do NEXEL.'
} else {
    Write-Output 'PATH atualizado para esta sessao:'
    $added | ForEach-Object { Write-Output "  + $_" }
}

# Confere o que importa de verdade: os tres comandos do dia a dia.
foreach ($cmd in 'node', 'npm', 'git') {
    $found = Get-Command $cmd -ErrorAction SilentlyContinue
    if ($found) {
        Write-Output ("  {0,-5} {1}" -f $cmd, $found.Source)
    } else {
        Write-Warning "  $cmd continua indisponivel"
    }
}
