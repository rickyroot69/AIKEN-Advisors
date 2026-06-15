Add-Type -AssemblyName System.Drawing

$src = "C:\Users\arsm6\Desktop\AIKEN-Invierte\aiken-logo.png"
$srcImg = [System.Drawing.Image]::FromFile($src)

$sizes = 192, 512
foreach ($size in $sizes) {
    $bmp = New-Object System.Drawing.Bitmap($size, $size)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
    $g.DrawImage($srcImg, 0, 0, $size, $size)
    $g.Dispose()
    $out = "C:\Users\arsm6\Desktop\AIKEN-Invierte\icon-$size.png"
    $bmp.Save($out, [System.Drawing.Imaging.ImageFormat]::Png)
    $bmp.Dispose()
    "Creado: $out"
}
$srcImg.Dispose()
