# Genera los iconos PNG de la PWA con System.Drawing (Windows).
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

$outDir = Join-Path $PSScriptRoot '..\public\icons'
New-Item -ItemType Directory -Force -Path $outDir | Out-Null

function New-RoundedPath([float]$x, [float]$y, [float]$w, [float]$h, [float]$r) {
  $path = New-Object System.Drawing.Drawing2D.GraphicsPath
  $d = $r * 2
  $path.AddArc($x, $y, $d, $d, 180, 90)
  $path.AddArc($x + $w - $d, $y, $d, $d, 270, 90)
  $path.AddArc($x + $w - $d, $y + $h - $d, $d, $d, 0, 90)
  $path.AddArc($x, $y + $h - $d, $d, $d, 90, 90)
  $path.CloseFigure()
  return $path
}

function New-SparkPath([float]$cx, [float]$cy, [float]$outer, [float]$inner) {
  $path = New-Object System.Drawing.Drawing2D.GraphicsPath
  $points = @(
    [System.Drawing.PointF]::new([float]$cx, [float]($cy - $outer)),
    [System.Drawing.PointF]::new([float]($cx + $inner * 0.34), [float]($cy - $inner * 0.34)),
    [System.Drawing.PointF]::new([float]($cx + $outer), [float]$cy),
    [System.Drawing.PointF]::new([float]($cx + $inner * 0.34), [float]($cy + $inner * 0.34)),
    [System.Drawing.PointF]::new([float]$cx, [float]($cy + $outer)),
    [System.Drawing.PointF]::new([float]($cx - $inner * 0.34), [float]($cy + $inner * 0.34)),
    [System.Drawing.PointF]::new([float]($cx - $outer), [float]$cy),
    [System.Drawing.PointF]::new([float]($cx - $inner * 0.34), [float]($cy - $inner * 0.34))
  )
  $path.AddPolygon($points)
  return $path
}

function New-Icon([int]$size, [string]$file, [bool]$maskable = $false) {
  $bitmap = New-Object System.Drawing.Bitmap($size, $size)
  $g = [System.Drawing.Graphics]::FromImage($bitmap)
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality

  $rect = New-Object System.Drawing.Rectangle(0, 0, $size, $size)
  $bg = New-Object System.Drawing.Drawing2D.LinearGradientBrush(
    $rect,
    [System.Drawing.Color]::FromArgb(255, 17, 23, 36),
    [System.Drawing.Color]::FromArgb(255, 8, 11, 18),
    45
  )
  $g.FillRectangle($bg, $rect)

  $glowPath = New-Object System.Drawing.Drawing2D.GraphicsPath
  $glowPath.AddEllipse(-$size * 0.25, -$size * 0.55, $size * 1.1, $size * 1.1)
  $glow = New-Object System.Drawing.Drawing2D.PathGradientBrush($glowPath)
  $glow.CenterColor = [System.Drawing.Color]::FromArgb(58, 106, 124, 255)
  $glow.SurroundColors = @([System.Drawing.Color]::FromArgb(0, 106, 124, 255))
  $g.FillPath($glow, $glowPath)

  $scale = if ($maskable) { 0.53 } else { 0.64 }
  $tile = $size * $scale
  $x = ($size - $tile) / 2
  $y = ($size - $tile) / 2
  $radius = $tile * 0.29
  $tilePath = New-RoundedPath $x $y $tile $tile $radius
  $tileRect = New-Object System.Drawing.RectangleF($x, $y, $tile, $tile)
  $tileBrush = New-Object System.Drawing.Drawing2D.LinearGradientBrush(
    $tileRect,
    [System.Drawing.Color]::FromArgb(255, 166, 184, 255),
    [System.Drawing.Color]::FromArgb(255, 116, 116, 242),
    135
  )
  $g.FillPath($tileBrush, $tilePath)

  $cx = $size / 2
  $cy = $size / 2
  $outer = $tile * 0.27
  $inner = $tile * 0.18
  $spark = New-SparkPath $cx $cy $outer $inner
  $sparkBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(246, 255, 255, 255))
  $g.FillPath($sparkBrush, $spark)

  $dotSize = $tile * 0.035
  $dotBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(220, 18, 24, 44))
  $g.FillEllipse($dotBrush, [float]($cx - $dotSize / 2), [float]($cy - $dotSize / 2), [float]$dotSize, [float]$dotSize)

  $target = Join-Path $outDir $file
  $bitmap.Save($target, [System.Drawing.Imaging.ImageFormat]::Png)

  $g.Dispose()
  $bitmap.Dispose()
  $bg.Dispose()
  $glow.Dispose()
  $glowPath.Dispose()
  $tilePath.Dispose()
  $tileBrush.Dispose()
  $spark.Dispose()
  $sparkBrush.Dispose()
  $dotBrush.Dispose()
}

New-Icon 192 'icon-192.png'
New-Icon 512 'icon-512.png'
New-Icon 512 'icon-maskable-512.png' $true
New-Icon 180 'apple-touch-icon.png'
New-Icon 32 'favicon-32.png'
Write-Host "Iconos generados en $outDir"
