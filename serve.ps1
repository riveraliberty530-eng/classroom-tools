# Tiny local web server for ClassKit (no install needed; uses built-in Windows PowerShell).
# Serving from http://localhost lets the browser remember the microphone permission.
param([int]$Port = 8765, [switch]$NoOpen)

$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$mime = @{
  '.html' = 'text/html; charset=utf-8'; '.css' = 'text/css; charset=utf-8'; '.js' = 'text/javascript; charset=utf-8'
  '.svg' = 'image/svg+xml'; '.png' = 'image/png'; '.jpg' = 'image/jpeg'; '.ico' = 'image/x-icon'
  '.json' = 'application/json'; '.webmanifest' = 'application/manifest+json'; '.mp3' = 'audio/mpeg'; '.woff2' = 'font/woff2'
}

$listener = New-Object System.Net.HttpListener
# Try a few ports in case one is busy.
for ($i = 0; $i -lt 10; $i++) {
  try {
    $listener = New-Object System.Net.HttpListener
    $listener.Prefixes.Add("http://localhost:$Port/")
    $listener.Start()
    break
  } catch {
    $Port++
  }
}
if (-not $listener.IsListening) { Write-Host 'Could not start the server.'; Read-Host 'Press Enter to close'; exit 1 }

$url = "http://localhost:$Port/index.html"
Write-Host ''
Write-Host "  ClassKit is running at $url"
Write-Host '  Keep this window open while using the tools. Close it to stop.'
Write-Host ''
if (-not $NoOpen) { Start-Process $url }

while ($listener.IsListening) {
  $ctx = $listener.GetContext()
  $res = $ctx.Response
  try {
    $path = [Uri]::UnescapeDataString($ctx.Request.Url.AbsolutePath.TrimStart('/'))
    if ($path -eq '' -or $path.EndsWith('/')) { $path += 'index.html' }
    $full = [IO.Path]::GetFullPath((Join-Path $root $path))
    # Refuse anything outside the project folder.
    if (-not $full.StartsWith($root, [StringComparison]::OrdinalIgnoreCase) -or -not (Test-Path $full -PathType Leaf)) {
      $res.StatusCode = 404
      $bytes = [Text.Encoding]::UTF8.GetBytes('Not found')
    } else {
      $ext = [IO.Path]::GetExtension($full).ToLower()
      $res.ContentType = if ($mime.ContainsKey($ext)) { $mime[$ext] } else { 'application/octet-stream' }
      $res.Headers.Add('Cache-Control', 'no-cache')
      $bytes = [IO.File]::ReadAllBytes($full)
    }
    $res.OutputStream.Write($bytes, 0, $bytes.Length)
  } catch {
    $res.StatusCode = 500
  } finally {
    $res.Close()
  }
}
