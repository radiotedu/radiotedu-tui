# RadioTEDU Terminal — Windows PowerShell
# Source: https://github.com/radiotedu/radiotedu-tui
$ErrorActionPreference = 'Stop'

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    throw 'Node.js is required. Install the current LTS release from https://nodejs.org or use: winget install OpenJS.NodeJS.LTS'
}
$terminalNodeMajor = [int]((& node --version).TrimStart('v').Split('.')[0])
if ($terminalNodeMajor -lt 18) { throw 'RadioTEDU requires Node.js 18 or newer. Please install the current LTS release.' }
$terminalNpm = Get-Command npm.cmd -ErrorAction SilentlyContinue
if (-not $terminalNpm) { $terminalNpm = Get-Command npm -ErrorAction SilentlyContinue }
if (-not $terminalNpm) { throw 'npm was not found. Reinstall Node.js with npm, then open a new terminal.' }

$terminalCommit = $null
try {
    $terminalCommit = (Invoke-RestMethod -Uri 'https://api.github.com/repos/radiotedu/radiotedu-tui/commits/main' -Headers @{Accept='application/vnd.github+json'; 'User-Agent'='RadioTEDU-Installer/1.0'} -TimeoutSec 20).sha
} catch {
    $terminalCommit = $null
}
if ($terminalCommit -and $terminalCommit -match '^[a-f0-9]{40}$') {
    $terminalPackageUrl = 'https://codeload.github.com/radiotedu/radiotedu-tui/tar.gz/' + $terminalCommit
    Write-Host "Installing RadioTEDU Terminal from GitHub commit $($terminalCommit.Substring(0,12))..."
} else {
    $terminalPackageUrl = 'https://github.com/radiotedu/radiotedu-tui/archive/refs/heads/main.tar.gz'
    Write-Host 'Installing RadioTEDU Terminal from GitHub main branch...'
}

$terminalArgs = @('install', '--global', '--ignore-scripts', $terminalPackageUrl)
$terminalGlobalRoot = (& $terminalNpm.Source root --global | Select-Object -Last 1)
if ($LASTEXITCODE -ne 0) { throw 'Could not determine the npm global package directory.' }
$terminalOtherName = 'radiotedu'
$terminalLegacy = Join-Path $terminalGlobalRoot ($terminalOtherName + '\package.json')
if (Test-Path -LiteralPath $terminalLegacy) {
    $terminalLegacyPackage = Get-Content -LiteralPath $terminalLegacy -Raw | ConvertFrom-Json
    if ($terminalLegacyPackage.name -eq $terminalOtherName) {
        # Both official package names own these two launch commands. Keep user data intact.
        $terminalArgs += '--force'
        Write-Host 'Updating the existing RadioTEDU command aliases. Saved account settings are preserved.'
    }
}
& $terminalNpm.Source @terminalArgs
if ($LASTEXITCODE -ne 0) { throw 'Installation failed. Account settings have not been deleted.' }

$terminalPrefix = (& $terminalNpm.Source prefix --global | Select-Object -Last 1)
$terminalCommand = Join-Path $terminalPrefix 'radiotedu.cmd'
if (-not (Test-Path -LiteralPath $terminalCommand)) { throw 'The package was installed, but its Windows launch command is missing.' }
& $terminalCommand --version
if ($LASTEXITCODE -ne 0) { throw 'The installed command did not pass its version check.' }

if (-not (Get-Command radiotedu -ErrorAction SilentlyContinue)) {
    $terminalUserPath = [string][Environment]::GetEnvironmentVariable('Path', 'User')
    if ($terminalPrefix -notin ($terminalUserPath -split ';')) {
        [Environment]::SetEnvironmentVariable('Path', (($terminalUserPath.TrimEnd(';') + ';' + $terminalPrefix).TrimStart(';')), 'User')
    }
    $env:Path = $env:Path + ';' + $terminalPrefix
}
Write-Host 'Ready. Type radiotedu in CMD or PowerShell to open the player.' -ForegroundColor Green
Write-Host 'If an older terminal does not find it, open a new terminal window.'
if (-not (Get-Command mpv -ErrorAction SilentlyContinue) -and -not (Get-Command ffplay -ErrorAction SilentlyContinue)) {
    Write-Host 'Audio needs mpv or ffplay. The application can offer a player download; you can also install an audio engine yourself.'
}
Write-Host 'Optional account pairing: radiotedu login'
