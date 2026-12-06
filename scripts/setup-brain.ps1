<#
  脳データを brain\ に配置するスクリプト

  方法A: 今までのプロジェクトからコピー（おすすめ・速い）
    powershell -ExecutionPolicy Bypass -File scripts\setup-brain.ps1 -From "C:\path\to\old-project\brain"

  方法B: satorunet/hae（MIT License）から直接ダウンロード（約30MB）
    powershell -ExecutionPolicy Bypass -File scripts\setup-brain.ps1 -Download
#>
param(
    [string]$From = "",
    [switch]$Download
)

$ErrorActionPreference = "Stop"
$Root  = Split-Path -Parent $PSScriptRoot
$Brain = Join-Path $Root "brain"
$Data  = Join-Path $Brain "data"
New-Item -ItemType Directory -Force -Path $Data | Out-Null

# 配置するファイル（相対パス）
$Files = @(
    "flybrain.js",
    "flybrain.wasm",
    "data\mb783.json",
    "data\flywire783.fbg.gz"
)
# あれば便利（Phase 3 でコンパートメント構造を使うときに使う）
$Optional = @("data\mbcompart783.json")

if ($From -ne "") {
    foreach ($f in $Files + $Optional) {
        $src = Join-Path $From $f
        if (-not (Test-Path $src)) {
            # 古いプロジェクトでは data\ が無い配置もあるので、ファイル名だけでも探す
            $src = Join-Path $From (Split-Path -Leaf $f)
        }
        if (Test-Path $src) {
            Copy-Item $src (Join-Path $Brain $f) -Force
            Write-Host "copied  $f"
        } elseif ($Optional -contains $f) {
            Write-Host "skip    $f (optional)"
        } else {
            throw "見つかりません: $f  （-From には flybrain.js がある brain フォルダを指定してください）"
        }
    }
}
elseif ($Download) {
    $Base = "https://raw.githubusercontent.com/satorunet/hae/main/flybrain"
    foreach ($f in $Files + $Optional) {
        $url = "$Base/" + ($f -replace "\\", "/")
        $dst = Join-Path $Brain $f
        Write-Host "download $url"
        Invoke-WebRequest -Uri $url -OutFile $dst -UseBasicParsing
    }
}
else {
    Write-Host "使い方:"
    Write-Host "  -From <古いプロジェクトの brain フォルダ>   または   -Download"
    exit 1
}

Write-Host ""
Write-Host "完了。次に  node eval\check-brain.mjs  で動作確認してください。"
