$ErrorActionPreference = "Stop"

$repoRoot = Split-Path -Parent $PSScriptRoot
$executable = Join-Path $repoRoot "build\bin\mgate.exe"
$manifest = Join-Path $repoRoot "msix\Package.appxmanifest"
$output = Join-Path $repoRoot "build\bin\mgate.msix"
$kitsBin = Join-Path ${env:ProgramFiles(x86)} "Windows Kits\10\bin"

if (-not (Test-Path -LiteralPath $executable)) {
    throw "Wails executable not found: $executable"
}
if (-not (Test-Path -LiteralPath $kitsBin)) {
    throw "Windows SDK tools not found under: $kitsBin"
}

$makeAppx = Get-ChildItem -LiteralPath $kitsBin -Filter makeappx.exe -Recurse |
    Where-Object { $_.FullName -match "\\x64\\makeappx\.exe$" } |
    Sort-Object FullName -Descending |
    Select-Object -First 1
if (-not $makeAppx) {
    throw "Windows SDK makeappx.exe was not found."
}

$stage = Join-Path $env:TEMP ("mgate-msix-" + [guid]::NewGuid().ToString("N"))
try {
    $assetDir = Join-Path $stage "Assets"
    New-Item -ItemType Directory -Path $assetDir -Force | Out-Null
    Copy-Item -LiteralPath $executable -Destination (Join-Path $stage "mgate.exe")
    Copy-Item -LiteralPath $manifest -Destination (Join-Path $stage "AppxManifest.xml")

    Add-Type -AssemblyName System.Drawing
    $sizes = @{
        "StoreLogo.png" = 50
        "Square150x150Logo.png" = 150
        "Square44x44Logo.png" = 44
        "Wide310x150Logo.png" = 310
    }
    foreach ($entry in $sizes.GetEnumerator()) {
        $width = $entry.Value
        $height = if ($entry.Key -eq "Wide310x150Logo.png") { 150 } else { $width }
        $bitmap = New-Object System.Drawing.Bitmap($width, $height)
        $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
        try {
            $graphics.Clear([System.Drawing.Color]::FromArgb(11, 17, 29))
            $brush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(129, 145, 255))
            $fontSize = [Math]::Max(16, [Math]::Min($width, $height) * 0.53)
            $font = New-Object System.Drawing.Font("Segoe UI", $fontSize, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
            try {
                $textSize = $graphics.MeasureString("m", $font)
                $x = ($width - $textSize.Width) / 2
                $y = ($height - $textSize.Height) / 2 - 1
                $graphics.DrawString("m", $font, $brush, $x, $y)
            }
            finally {
                $font.Dispose()
                $brush.Dispose()
            }
            $bitmap.Save((Join-Path $assetDir $entry.Key), [System.Drawing.Imaging.ImageFormat]::Png)
        }
        finally {
            $graphics.Dispose()
            $bitmap.Dispose()
        }
    }

    & $makeAppx.FullName pack /d $stage /p $output /o
    if ($LASTEXITCODE -ne 0) {
        throw "makeappx failed with exit code $LASTEXITCODE."
    }
    Write-Host "Created unsigned MSIX: $output"
}
finally {
    if (Test-Path -LiteralPath $stage) {
        Remove-Item -LiteralPath $stage -Recurse -Force
    }
}
