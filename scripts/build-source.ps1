param([string]$OutFile = (Join-Path $PSScriptRoot '..\..\backend-api-source.zip'))
$ErrorActionPreference = 'Stop'
$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
$archivePath = [System.IO.Path]::GetFullPath($OutFile)
$stream = [System.IO.File]::Open($archivePath, [System.IO.FileMode]::Create)
$archive = [System.IO.Compression.ZipArchive]::new($stream, [System.IO.Compression.ZipArchiveMode]::Create, $false)
try {
  Get-ChildItem -LiteralPath $repoRoot -Force -File -Recurse | Where-Object {
    $_.FullName -notmatch '\\(node_modules|\.git|\.local)\\' -and
    ($_.Name -notlike '.env*' -or $_.Name -eq '.env.example') -and $_.Extension -ne '.zip'
  } | ForEach-Object {
    $relative = $_.FullName.Substring($repoRoot.Length + 1).Replace('\','/')
    [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive, $_.FullName, $relative, [System.IO.Compression.CompressionLevel]::Optimal) | Out-Null
  }
} finally { $archive.Dispose() }
Write-Host "Created $archivePath"
