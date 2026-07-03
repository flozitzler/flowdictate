# FlowDictate setup (Windows x64) — downloads whisper.cpp binaries and the model.
$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

New-Item -ItemType Directory -Force -Path vendor\bin | Out-Null
New-Item -ItemType Directory -Force -Path models | Out-Null

if (!(Test-Path "vendor\bin\whisper-cli.exe")) {
    Write-Host "-> Downloading whisper.cpp binaries..."
    $zip = "$env:TEMP\whisper-win.zip"
    Invoke-WebRequest -Uri "https://github.com/ggml-org/whisper.cpp/releases/download/v1.9.1/whisper-blas-bin-x64.zip" -OutFile $zip
    Expand-Archive $zip -DestinationPath "$env:TEMP\whisper-win" -Force
    Copy-Item "$env:TEMP\whisper-win\Release\*" vendor\bin\ -Force
}

if (!(Test-Path "models\ggml-small.bin")) {
    Write-Host "-> Downloading whisper model (ggml-small, ~465 MB)..."
    Invoke-WebRequest -Uri "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small.bin" -OutFile "models\ggml-small.bin"
}

Write-Host ""
Write-Host "OK - Setup complete. Run:  npm install ; npm start"
