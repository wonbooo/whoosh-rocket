# Run on a disposable GitHub-hosted Windows runner only. The installer under
# test is the already-verified release asset. A lower-version bundle made
# from the same code exercises NSIS upgrade logic without downloading old code.
$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or $env:RUNNER_OS -ne 'Windows') {
    throw 'Run only on a disposable GitHub-hosted Windows runner.'
}
$config = Get-Content -LiteralPath 'src-tauri/tauri.conf.json' -Raw -Encoding utf8 | ConvertFrom-Json
$version = $config.version
$installer = (Get-Item -LiteralPath "staged/whoosh-rocket_$($version)_x64-setup.exe").FullName
$destination = Join-Path $env:RUNNER_TEMP 'WhooshSmoke'
$fixture = Join-Path $env:RUNNER_TEMP 'previous.json'
if (Test-Path -LiteralPath $destination) { throw 'Expected a clean install location' }
$registry = "HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\$($config.productName)"
if (Test-Path -LiteralPath $registry) { throw 'Found a previous installation' }

function Install-TestBundle([string] $File, [string] $ExpectedVersion, [bool] $Upgrade) {
    # /D must be the final argument and unquoted, even for paths with spaces.
    $options = if ($Upgrade) { '/S /UPDATE' } else { '/S' }
    $process = Start-Process -FilePath $File -ArgumentList "$options /D=$destination" -PassThru -WindowStyle Hidden -Wait
    if ($process.ExitCode -ne 0) { throw "Installer returned $($process.ExitCode)" }
    $actual = Get-ItemPropertyValue -LiteralPath $registry -Name DisplayVersion
    if ($actual -ne $ExpectedVersion) { throw "Installed $actual, expected $ExpectedVersion" }
    foreach ($fileName in @('whoosh-rocket.exe', 'uninstall.exe', 'voice\server.mjs', 'resources\freellmapi\server-dist\index.js')) {
        if (-not (Test-Path -LiteralPath (Join-Path $destination $fileName) -PathType Leaf)) { throw "Missing $fileName" }
    }
    if (Test-Path -LiteralPath (Join-Path $destination 'nodejs\node.exe')) { throw 'Unexpected Node install' }
}

'{"version":"0.0.0","bundle":{"createUpdaterArtifacts":false}}' | Set-Content -LiteralPath $fixture -Encoding utf8NoBOM
bun run tauri bundle --bundles nsis --no-sign --config $fixture
if ($LASTEXITCODE -ne 0) { throw 'Unable to make upgrade fixture' }
$older = @(Get-ChildItem -File -Path 'src-tauri/target/release/bundle/nsis/*_0.0.0_x64-setup.exe')
if ($older.Count -ne 1) { throw 'Expected a single upgrade fixture' }
Install-TestBundle -File $older[0].FullName -ExpectedVersion '0.0.0' -Upgrade $false
Install-TestBundle -File $installer -ExpectedVersion $version -Upgrade $true
Write-Host "NSIS install and upgrade to $version passed"
