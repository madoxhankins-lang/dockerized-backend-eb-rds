param([string]$OutFile = (Join-Path $PSScriptRoot '..\..\backend-api-deploy.zip'))
$ErrorActionPreference = 'Stop'
$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$archivePath = [System.IO.Path]::GetFullPath($OutFile)
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
$stream = [System.IO.File]::Open($archivePath, [System.IO.FileMode]::Create)
$archive = [System.IO.Compression.ZipArchive]::new($stream, [System.IO.Compression.ZipArchiveMode]::Create, $false)
try {
  # Explicit allowlist excludes .env, node_modules, local PostgreSQL compose, and deployment scripts.
  $files = @('app.js','package.json','package-lock.json','Dockerfile','.dockerignore')
  foreach ($dir in @('src','certs','.ebextensions')) {
    $files += Get-ChildItem -LiteralPath (Join-Path $repoRoot $dir) -File -Recurse | ForEach-Object { $_.FullName.Substring($repoRoot.Length + 1) }
  }
  foreach ($relative in $files) {
    [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive, (Join-Path $repoRoot $relative), $relative.Replace('\','/'), [System.IO.Compression.CompressionLevel]::Optimal) | Out-Null
  }
} finally { $archive.Dispose() }
Write-Host "Created $archivePath"
