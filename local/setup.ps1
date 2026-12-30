$ErrorActionPreference = "Stop"
# Lokal taqdimotchi serverini o‘rnatadi. Hammasi shu papka ichiga tushadi (~1,5 GB).
$here = $PSScriptRoot
$env:UV_CACHE_DIR = "$here\cache\uv"
$env:UV_PYTHON_INSTALL_DIR = "$here\cache\python"
$env:PIP_CACHE_DIR = "$here\cache\pip"
$uv = "$here\tools\bin\uv.exe"
function Assert-Ok { if ($LASTEXITCODE -ne 0) { throw "O‘rnatish to‘xtadi (kod $LASTEXITCODE)." } }

if (-not (Test-Path $uv)) {
  if (-not (Get-Command python -ErrorAction SilentlyContinue)) {
    throw "Python topilmadi. https://www.python.org/downloads/ dan o‘rnating va qayta ishga tushiring."
  }
  python -m pip install --disable-pip-version-check --target "$here\tools" uv==0.14.0; Assert-Ok
}
& $uv venv --allow-existing --python 3.11 "$here\.venv"; Assert-Ok
$python = "$here\.venv\Scripts\python.exe"
& $uv pip install --python $python -r "$here\requirements.txt"; Assert-Ok
# videokarta uchun: oddiy onnxruntime o‘rniga DirectML varianti
& $uv pip uninstall --python $python onnxruntime onnxruntime-directml; Assert-Ok
& $uv pip install --python $python "onnxruntime-directml==1.24.4"; Assert-Ok
Write-Host "O‘rnatildi. Endi boshlash.bat ni ishga tushiring."
