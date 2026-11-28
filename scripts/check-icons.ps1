Add-Type -AssemblyName System.Drawing

# Verifies the generated icons: real PNGs, correct dimensions, and recognizable
# Qurra artwork on a black noir-and-gold background.
$root = Split-Path -Parent $PSScriptRoot
$outDir = Join-Path $root 'public\icons'

$fail = 0
function Test-Icon {
    param([string]$Name, [int]$ExpectW, [int]$ExpectH, [double]$MinGoldPct = 1.5, [double]$MinNoirPct = 25)

    $path = Join-Path $outDir $Name
    if (-not (Test-Path $path)) { "FAIL $Name missing"; $script:fail++; return }

    $bmp = [System.Drawing.Image]::FromFile($path)
    if ($bmp.RawFormat.Guid -ne [System.Drawing.Imaging.ImageFormat]::Png.Guid) {
        "FAIL $Name is not a PNG"; $script:fail++
    }
    if ($bmp.Width -ne $ExpectW -or $bmp.Height -ne $ExpectH) {
        "FAIL $Name is $($bmp.Width)x$($bmp.Height), expected ${ExpectW}x${ExpectH}"; $script:fail++
    }

    # Classify every pixel: black noir field, white/gold accent, or neither.
    $noir = 0; $gold = 0; $other = 0
    $bmpNew = New-Object System.Drawing.Bitmap($bmp)
    for ($y = 0; $y -lt $bmpNew.Height; $y += 2) {
        for ($x = 0; $x -lt $bmpNew.Width; $x += 2) {
            $c = $bmpNew.GetPixel($x, $y)
            if ($c.R -lt 80 -and $c.G -lt 90 -and $c.B -lt 95 -and $c.G -ge $c.B) { $noir++ }
            # Gold accents in the supplied Qurra logo.
            elseif ($c.R -gt 205 -and $c.G -gt 190 -and $c.B -gt 140 -and ($c.R - $c.B) -ge 12) { $gold++ }
            else { $other++ }
        }
    }
    $bmpNew.Dispose(); $bmp.Dispose()

    $total = $noir + $gold + $other
    $goldPct = [math]::Round(100 * $gold / $total, 2)
    $noirPct = [math]::Round(100 * $noir / $total, 2)

    if ($goldPct -lt $MinGoldPct) { "FAIL $Name has almost no gold mark ($goldPct%)"; $script:fail++ }
    if ($noirPct -lt $MinNoirPct) { "FAIL $Name lacks its noir mark/field ($noirPct%)"; $script:fail++ }

    $ok = if ($goldPct -ge $MinGoldPct -and $noirPct -ge $MinNoirPct) { 'ok  ' } else { 'FAIL' }
    "$ok $Name ${ExpectW}x${ExpectH}  noir=$noirPct%  gold=$goldPct%"
}

Test-Icon 'icon-512.png' 512 512 1.5 25
Test-Icon 'icon-192.png' 192 192 1.5 25
Test-Icon 'og-image.png' 1200 630 0.8 45

if ($fail -eq 0) { "`nICON CHECKS PASSED" } else { "`n$fail ICON CHECK(S) FAILED"; exit 1 }