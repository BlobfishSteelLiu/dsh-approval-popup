param(
    [Parameter(Mandatory = $true)][string]$Path,
    [int]$Volume = 100
)
$temp = $null
try {
    if (-not (Test-Path -LiteralPath $Path)) { exit 2 }
    if ($Volume -lt 0) { $Volume = 0 }
    if ($Volume -gt 100) { $Volume = 100 }
    Add-Type -AssemblyName System

    $playPath = $Path
    $bytes = [IO.File]::ReadAllBytes($Path)
        if ($bytes.Length -gt 44) {
            $dataOffset = -1
            $dataLength = 0
            $at = 12
            while ($at + 8 -le $bytes.Length) {
                $id = [Text.Encoding]::ASCII.GetString($bytes, $at, 4)
                $size = [BitConverter]::ToInt32($bytes, $at + 4)
                if ($id -eq 'data') {
                    $dataOffset = $at + 8
                    $dataLength = [Math]::Min($size, $bytes.Length - $dataOffset)
                    break
                }
                $at += 8 + $size + ($size % 2)
            }
            if ($dataOffset -ge 0 -and $dataLength -gt 1) {
                $scale = ($Volume / 100.0) * 0.1
                $copy = [byte[]]$bytes.Clone()
                $end = [Math]::Min($dataOffset + $dataLength, $copy.Length) - 1
                for ($i = $dataOffset; $i -lt $end; $i += 2) {
                    $sample = [BitConverter]::ToInt16($copy, $i)
                    $value = [int][Math]::Round($sample * $scale)
                    if ($value -gt 32767) { $value = 32767 }
                    if ($value -lt -32768) { $value = -32768 }
                    $pair = [BitConverter]::GetBytes([int16]$value)
                    $copy[$i] = $pair[0]
                    $copy[$i + 1] = $pair[1]
                }
                $temp = Join-Path $env:TEMP ('dsh-sound-' + [guid]::NewGuid().ToString('N') + '.wav')
                [IO.File]::WriteAllBytes($temp, $copy)
                $playPath = $temp
            }
        }

    $player = New-Object System.Media.SoundPlayer($playPath)
    $player.PlaySync()
    $player.Dispose()
    exit 0
}
catch {
    exit 1
}
finally {
    if ($null -ne $temp) {
        try { Remove-Item -LiteralPath $temp -Force -ErrorAction SilentlyContinue } catch {}
    }
}
