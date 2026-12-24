# 打包 .eext（ZIP，正斜杠条目），默认同时输出到 dist/ 与 release/，并校验包内文件哈希与源文件一致。
# 用法：powershell（或 pwsh） -ExecutionPolicy Bypass -File extension/pack.ps1 [-NoRelease] [-RemoveOldInRelease]
param(
  [switch]$NoRelease,
  [switch]$RemoveOldInRelease
)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$repo = Split-Path -Parent $root
$json = Get-Content (Join-Path $root 'extension.json') -Raw -Encoding UTF8 | ConvertFrom-Json
$outDir = Join-Path $repo 'dist'
New-Item -ItemType Directory -Path $outDir -Force | Out-Null
$out = Join-Path $outDir ("lceda-preflight-" + $json.version + ".eext")
if (Test-Path -LiteralPath $out) { Remove-Item -LiteralPath $out -Force }

$srcFiles = Get-ChildItem -LiteralPath $root -Recurse -File | Where-Object {
  $_.Name -ne 'pack.ps1' -and $_.Name -ne '.DS_Store' -and $_.Extension -ne '.pyc'
}
$zip = [System.IO.Compression.ZipFile]::Open($out, 'Create')
try {
  foreach ($f in $srcFiles) {
    $rel = $f.FullName.Substring($root.Length + 1).Replace('\', '/')
    $entry = $zip.CreateEntry($rel, [System.IO.Compression.CompressionLevel]::Optimal)
    $stream = $entry.Open()
    try {
      $bytes = [System.IO.File]::ReadAllBytes($f.FullName)
      $stream.Write($bytes, 0, $bytes.Length)
    } finally {
      $stream.Close()
    }
  }
} finally {
  $zip.Dispose()
}

# 校验 zip 条目数与哈希与源文件 100% 一致
$checkZip = [System.IO.Compression.ZipFile]::OpenRead($out)
try {
  if ($checkZip.Entries.Count -ne $srcFiles.Count) {
    throw "打包条目数不一致：zip 内 $($checkZip.Entries.Count) 项，源目录 $($srcFiles.Count) 项"
  }
  foreach ($f in $srcFiles) {
    $rel = $f.FullName.Substring($root.Length + 1).Replace('\', '/')
    $entry = $checkZip.Entries | Where-Object { $_.FullName -eq $rel } | Select-Object -First 1
    if ($null -eq $entry) { throw "zip 缺少条目：$rel" }
    $ms = New-Object System.IO.MemoryStream
    $es = $entry.Open()
    try { $es.CopyTo($ms) } finally { $es.Close() }
    $entryBytes = $ms.ToArray()
    $srcHash = (Get-FileHash -Algorithm SHA256 -LiteralPath $f.FullName).Hash
    $sha = [System.Security.Cryptography.SHA256]::Create()
    try { $zipHash = ([BitConverter]::ToString($sha.ComputeHash($entryBytes))).Replace('-', '') } finally { $sha.Dispose() }
    if ($srcHash -ne $zipHash) { throw "zip 内文件哈希与源文件不一致：$rel" }
  }
} finally {
  $checkZip.Dispose()
}

Write-Output ("PACKED " + $out + " " + (Get-Item -LiteralPath $out).Length + " bytes, " + $srcFiles.Count + " files verified")

if (-not $NoRelease) {
  $releaseDir = Join-Path $repo 'release'
  New-Item -ItemType Directory -Path $releaseDir -Force | Out-Null
  if ($RemoveOldInRelease) {
    Get-ChildItem -LiteralPath $releaseDir -Filter 'lceda-preflight-*.eext' -File | Where-Object { $_.Name -ne (Split-Path -Leaf $out) } | ForEach-Object {
      Remove-Item -LiteralPath $_.FullName -Force
      Write-Output ("REMOVED OLD " + $_.FullName)
    }
  }
  $relOut = Join-Path $releaseDir (Split-Path -Leaf $out)
  Copy-Item -LiteralPath $out -Destination $relOut -Force
  Write-Output ("RELEASE " + $relOut)
}
