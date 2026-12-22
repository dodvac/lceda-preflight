# 打包 .eext（ZIP，正斜杠条目），用法：powershell -File extension/pack.ps1
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$repo = Split-Path -Parent $root
$json = Get-Content (Join-Path $root 'extension.json') -Raw -Encoding UTF8 | ConvertFrom-Json
$outDir = Join-Path $repo 'dist'
New-Item -ItemType Directory -Path $outDir -Force | Out-Null
$out = Join-Path $outDir ("lceda-preflight-" + $json.version + ".eext")
if (Test-Path $out) { Remove-Item -LiteralPath $out -Force }
$zip = [System.IO.Compression.ZipFile]::Open($out, 'Create')
Get-ChildItem $root -Recurse -File | Where-Object { $_.Name -ne 'pack.ps1' } | ForEach-Object {
  $rel = $_.FullName.Substring($root.Length + 1).Replace('\', '/')
  $entry = $zip.CreateEntry($rel)
  $stream = $entry.Open()
  $bytes = [System.IO.File]::ReadAllBytes($_.FullName)
  $stream.Write($bytes, 0, $bytes.Length)
  $stream.Close()
}
$zip.Dispose()
$releaseDir = Join-Path $repo 'release'
New-Item -ItemType Directory -Path $releaseDir -Force | Out-Null
Copy-Item -LiteralPath $out -Destination (Join-Path $releaseDir (Split-Path -Leaf $out)) -Force
Write-Output ("PACKED " + $out + " " + (Get-Item $out).Length + " bytes")
Write-Output ("RELEASE " + (Join-Path $releaseDir (Split-Path -Leaf $out)))
