param(
    [string]$TokenPath = "",
    [string]$Owner = "ssangrich-droid",
    [string]$Repo = "arena-mini-app",
    [string]$Branch = "main"
)

$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"
if (-not $TokenPath) {
    $TokenPath = Join-Path $env:USERPROFILE "Desktop\github-token.txt.txt"
}

$Root = Split-Path -Parent $PSScriptRoot
$PythonScript = Join-Path $PSScriptRoot "sync_telegram_news.py"
$LogDir = Join-Path $env:TEMP "gigatool"
$LogPath = Join-Path $LogDir "epl_telegram_sync.log"
New-Item -ItemType Directory -Force -Path $LogDir | Out-Null

function Write-Log {
    param([string]$Message)
    $line = "[" + (Get-Date -Format "yyyy-MM-dd HH:mm:ss") + "] " + $Message
    Add-Content -LiteralPath $LogPath -Value $line -Encoding UTF8
}

$ApiBase = "https://api.github.com/repos/$Owner/$Repo"
$Utf8NoBom = New-Object System.Text.UTF8Encoding($false)
$Token = (Get-Content -Raw -LiteralPath $TokenPath).Trim()
if (-not $Token) { throw "GitHub token file is empty" }
$Headers = @{
    Authorization = "Bearer $Token"
    Accept = "application/vnd.github+json"
    "User-Agent" = "MultiTool-EPL-Sync"
}

function Get-GitBlobSha {
    param([byte[]]$Bytes)
    $sha1 = [System.Security.Cryptography.SHA1]::Create()
    try {
        $header = [System.Text.Encoding]::UTF8.GetBytes("blob " + $Bytes.Length + "`0")
        $buffer = New-Object byte[] ($header.Length + $Bytes.Length)
        [Array]::Copy($header, 0, $buffer, 0, $header.Length)
        [Array]::Copy($Bytes, 0, $buffer, $header.Length, $Bytes.Length)
        $hash = $sha1.ComputeHash($buffer)
        return ([BitConverter]::ToString($hash) -replace "-", "").ToLowerInvariant()
    } finally {
        $sha1.Dispose()
    }
}

function Invoke-GitHubApi {
    param(
        [string]$Method,
        [string]$Uri,
        $Body = $null
    )
    if ($null -eq $Body) {
        return Invoke-RestMethod -Method $Method -Uri $Uri -Headers $Headers -TimeoutSec 90
    }
    $json = $Body | ConvertTo-Json -Depth 10 -Compress
    $bytes = $Utf8NoBom.GetBytes($json)
    return Invoke-RestMethod -Method $Method -Uri $Uri -Headers $Headers -ContentType "application/json; charset=utf-8" -Body $bytes -TimeoutSec 90
}

function Get-ContentFile {
    param([string]$Path)
    $uri = "$ApiBase/contents/$Path" + "?ref=" + [uri]::EscapeDataString($Branch)
    $meta = Invoke-GitHubApi -Method Get -Uri $uri
    $bytes = [Convert]::FromBase64String(($meta.content -replace "\s", ""))
    return @{ Meta = $meta; Bytes = $bytes; Text = $Utf8NoBom.GetString($bytes) }
}

function Put-Base64File {
    param(
        [string]$Path,
        [byte[]]$Bytes,
        [string]$Message,
        [string]$Sha = ""
    )
    $body = @{
        message = $Message
        content = [Convert]::ToBase64String($Bytes)
        branch = $Branch
    }
    if ($Sha) { $body.sha = $Sha }
    $uri = "$ApiBase/contents/$Path"
    return Invoke-GitHubApi -Method Put -Uri $uri -Body $body
}

try {
    Write-Log "Sync started"
    if (-not (Test-Path -LiteralPath $PythonScript)) { throw "Python script not found: $PythonScript" }
    $python = (Get-Command python -ErrorAction Stop).Source

    # Always load the latest live data.js so editor changes are preserved.
    $dataInfo = Get-ContentFile -Path "data.js"
    $remoteText = $dataInfo.Text
    $remoteSha = [string]$dataInfo.Meta.sha
    $dataPath = Join-Path $Root "data.js"
    [System.IO.File]::WriteAllText($dataPath, $remoteText, $Utf8NoBom)
    Write-Log ("Remote data.js loaded: sha=" + $remoteSha)

    # Run RSS sync locally.
    $env:PYTHONUTF8 = "1"
    $env:PYTHONIOENCODING = "utf-8"
    try {
        $OutputEncoding = $Utf8NoBom
        [Console]::OutputEncoding = $Utf8NoBom
    } catch { }
    $oldErrorAction = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    $rawOutput = & $python $PythonScript 2>&1
    $exitCode = $LASTEXITCODE
    $ErrorActionPreference = $oldErrorAction
    $outputLines = @()
    foreach ($line in $rawOutput) { $outputLines += $line.ToString() }
    $outText = ($outputLines -join [Environment]::NewLine).Trim()
    if ($outText) {
        Write-Log ("sync output:" + [Environment]::NewLine + $outText)
        Write-Output $outText
    }
    if ($exitCode -ne 0) { throw "sync_telegram_news.py failed with exit code $exitCode" }

    $localText = [System.IO.File]::ReadAllText($dataPath, [System.Text.Encoding]::UTF8)
    if (-not $localText.Trim()) { throw "data.js is empty after sync" }

    try {
        $jsonStart = $localText.IndexOf("{")
        $jsonEnd = $localText.LastIndexOf("}")
        $doc = $localText.Substring($jsonStart, $jsonEnd - $jsonStart + 1) | ConvertFrom-Json
    } catch {
        throw "Cannot parse updated data.js: $($_.Exception.Message)"
    }

    $syncedImages = New-Object "System.Collections.Generic.HashSet[string]" ([StringComparer]::OrdinalIgnoreCase)
    foreach ($item in @($doc.news)) {
        $img = [string]$item.image
        if ($img -match "^images/tg_Eplcf_\d+\.(jpg|jpeg|png|webp)$") {
            [void]$syncedImages.Add($img)
        }
    }
    Write-Log ("Synced image references: " + $syncedImages.Count)

    foreach ($img in $syncedImages) {
        $localFile = Join-Path $Root ($img -replace "/", "\")
        if (-not (Test-Path -LiteralPath $localFile)) { throw "Missing image file: $localFile" }
        if ((Get-Item -LiteralPath $localFile).Length -lt 500) { throw "Image file too small: $localFile" }
    }

    $remoteImageMap = @{}
    try {
        $imageListUri = "$ApiBase/contents/images?ref=" + [uri]::EscapeDataString($Branch)
        $listing = Invoke-GitHubApi -Method Get -Uri $imageListUri
        foreach ($entry in @($listing)) {
            if ($entry.type -eq "file") { $remoteImageMap[[string]$entry.name] = $entry }
        }
    } catch {
        Write-Log ("WARN: cannot list remote images: " + $_.Exception.Message)
    }

    $dataChanged = ($localText.Trim() -ne $remoteText.Trim())
    $uploadedImages = 0
    $deletedImages = 0

    # Upload images first so data.js never references missing files.
    foreach ($img in @($syncedImages | Sort-Object)) {
        $name = Split-Path -Leaf $img
        $localFile = Join-Path $Root ($img -replace "/", "\")
        $bytes = [System.IO.File]::ReadAllBytes($localFile)
        $localSha = Get-GitBlobSha -Bytes $bytes
        $remoteEntry = $remoteImageMap[$name]
        if ($null -eq $remoteEntry) {
            Put-Base64File -Path ("images/" + $name) -Bytes $bytes -Message ("Sync Telegram news image " + $name) | Out-Null
            $uploadedImages++
            Write-Log ("Uploaded new image: " + $name)
        } elseif ([string]$remoteEntry.sha -ne $localSha) {
            Put-Base64File -Path ("images/" + $name) -Bytes $bytes -Sha ([string]$remoteEntry.sha) -Message ("Update Telegram news image " + $name) | Out-Null
            $uploadedImages++
            Write-Log ("Updated image: " + $name)
        }
    }

    if ($dataChanged) {
        $dataBytes = $Utf8NoBom.GetBytes($localText)
        Put-Base64File -Path "data.js" -Bytes $dataBytes -Sha $remoteSha -Message "Sync Telegram news from t.me/Eplcf" | Out-Null
        Write-Log ("Uploaded data.js; updatedAt=" + $doc.updatedAt)
    } else {
        Write-Log "data.js unchanged; no upload"
    }

    # Remove remote synced images that are no longer referenced.
    foreach ($name in @($remoteImageMap.Keys)) {
        if ($name -match "^tg_Eplcf_\d+\.(jpg|jpeg|png|webp)$") {
            $refPath = "images/" + $name
            if (-not $syncedImages.Contains($refPath)) {
                $entry = $remoteImageMap[$name]
                $uri = "$ApiBase/contents/images/" + [uri]::EscapeDataString($name)
                $body = @{
                    message = ("Remove stale Telegram news image " + $name)
                    sha = [string]$entry.sha
                    branch = $Branch
                }
                Invoke-GitHubApi -Method Delete -Uri $uri -Body $body | Out-Null
                $deletedImages++
                Write-Log ("Deleted stale image: " + $name)
            }
        }
    }

    Write-Log ("Sync finished: dataChanged=" + $dataChanged + " imagesUploaded=" + $uploadedImages + " imagesDeleted=" + $deletedImages + " synced=" + $syncedImages.Count)
    exit 0
} catch {
    Write-Log ("ERROR: " + $_.Exception.Message)
    Write-Output ("ERROR: " + $_.Exception.Message)
    exit 1
}
