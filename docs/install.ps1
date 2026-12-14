# cssthema: install or update with Docker Desktop in one line (Windows 10/11, 64-bit).
#
#   irm https://docs.jbogaert.be/cssthema/install.ps1 | iex
#
# What it does:
#   1. checks RAM and free disk space against the minimum requirements;
#   2. offers to install Docker Desktop with winget when it is missing, and checks that Docker
#      is running and has Compose v2;
#   3. downloads compose.yaml from github.com/jbogaert-labs/cssthema (main) into
#      %USERPROFILE%\cssthema;
#   4. writes .env with random secrets (only the current user can read it), only the first time;
#   5. runs `docker compose pull` and `docker compose up -d`, creates a first admin account on
#      a new install and opens the dashboard in the browser.
# Running the same command again updates cssthema. An existing .env is never overwritten.
#
# Optional environment variables (set them first, e.g. $env:HTTP_PORT = "8081"):
#   NONINTERACTIVE=1   no questions: install Docker Desktop without asking when it is missing
#   CSSTHEMA_DIR       install folder (default %USERPROFILE%\cssthema)
#   HTTP_PORT          port on this PC (default 8080; first install only)
#   DEFAULT_LANGUAGE   en or nl (default en; first install only)
#   ADMIN_EMAIL        first admin account (default admin@cssthema)
#   CSSTHEMA_VERSION   image version, e.g. v1.2.3 (default latest; first install only)
#   SKIP_CHECKS=1      continue even when the PC is below the minimum requirements
#
# Nothing is sent anywhere except the downloads from GitHub, GHCR and Docker.
# Works in Windows PowerShell 5.1 and PowerShell 7.

& {
    # Requirements for "Windows with Docker Desktop", the same in both tables of the README and
    # the Install page. cssthema itself needs far less (about 90 MB measured); these are Docker
    # Desktop's own minimum (it runs a Linux VM, WSL 2) and room for its disk image.
    # Below the minimum the script stops, between minimum and recommended it warns.
    $MinRamGB = 4
    $RecRamGB = 8
    $MinDiskGB = 10
    $RecDiskGB = 20
    $MinCompose = [version]'2.20.0'

    $Repo = 'jbogaert-labs/cssthema'
    $ComposeUrl = "https://raw.githubusercontent.com/$Repo/main/compose.yaml"
    $DocsUrl = 'https://docs.jbogaert.be/cssthema/'
    $Dir = if ($env:CSSTHEMA_DIR) { $env:CSSTHEMA_DIR } else { Join-Path $env:USERPROFILE 'cssthema' }
    $HttpPort = if ($env:HTTP_PORT) { $env:HTTP_PORT } else { '8080' }
    $AdminEmail = if ($env:ADMIN_EMAIL) { $env:ADMIN_EMAIL } else { 'admin@cssthema' }
    $Version = if ($env:CSSTHEMA_VERSION) { $env:CSSTHEMA_VERSION } else { 'latest' }
    $Language = if ($env:DEFAULT_LANGUAGE) { $env:DEFAULT_LANGUAGE } else { 'en' }

    function Say([string]$Text) { Write-Host "==> $Text" -ForegroundColor Cyan }
    function Warn([string]$Text) { Write-Host "warning: $Text" -ForegroundColor Yellow }

    function Test-Yes([string]$Question) {
        if ($env:NONINTERACTIVE -eq '1') { return $true }
        $answer = Read-Host "$Question [y/N]"
        return $answer -match '^(y|yes|j|ja)$'
    }

    function Below-Minimum([string]$Text) {
        if ($env:SKIP_CHECKS -eq '1') {
            Warn "$Text (continuing because SKIP_CHECKS=1)"
        } else {
            throw "$Text Set `$env:SKIP_CHECKS = '1' to continue anyway."
        }
    }

    function New-Secret {
        $bytes = New-Object byte[] 32
        $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
        try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
        return -join ($bytes | ForEach-Object { $_.ToString('x2') })
    }

    function Invoke-Docker {
        # Runs docker with the given arguments and stops on an error.
        & docker @args
        if ($LASTEXITCODE -ne 0) { throw "'docker $($args -join ' ')' failed (exit code $LASTEXITCODE)." }
    }

    try {
        # Older Windows PowerShell may not offer TLS 1.2 by default.
        [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12

        # --- 1. PC checks --------------------------------------------------------------------
        $arch = $env:PROCESSOR_ARCHITECTURE
        if ($arch -notin @('AMD64', 'ARM64')) {
            throw "CPU architecture $arch is not supported; cssthema needs a 64-bit PC (amd64 or arm64)."
        }
        $ramGB = [math]::Round((Get-CimInstance Win32_ComputerSystem).TotalPhysicalMemory / 1GB, 1)
        Say "CPU: $arch, $([Environment]::ProcessorCount) logical processor(s); RAM: $ramGB GB"
        # A PC with 4 GB reports a little less (firmware, graphics): allow 10%.
        if ($ramGB -lt $MinRamGB * 0.9) {
            Below-Minimum "cssthema with Docker Desktop needs at least $MinRamGB GB RAM, this PC has $ramGB GB."
        } elseif ($ramGB -lt $RecRamGB * 0.9) {
            Warn "$RecRamGB GB RAM is recommended with Docker Desktop."
        }

        # Docker Desktop keeps images and data under %LOCALAPPDATA% (normally drive C:).
        $dataRoot = [System.IO.Path]::GetPathRoot($env:LOCALAPPDATA)
        $freeGB = [math]::Floor((New-Object System.IO.DriveInfo($dataRoot)).AvailableFreeSpace / 1GB)
        Say "Free disk space on ${dataRoot}: $freeGB GB"
        if ($freeGB -lt $MinDiskGB) {
            Below-Minimum "cssthema needs at least $MinDiskGB GB free disk space, $dataRoot has $freeGB GB."
        } elseif ($freeGB -lt $RecDiskGB) {
            Warn "$RecDiskGB GB free disk space is recommended (snapshots, screenshots, backups)."
        }

        # --- 2. Docker Desktop and Compose v2 ------------------------------------------------
        if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
            Say 'Docker Desktop is not installed.'
            if (-not (Get-Command winget -ErrorAction SilentlyContinue)) {
                throw 'Docker Desktop is needed. Install it from https://docs.docker.com/desktop/setup/install/windows-install/ and run this command again.'
            }
            if (-not (Test-Yes 'Install Docker Desktop now with winget (winget install -e --id Docker.DockerDesktop)?')) {
                throw 'Docker Desktop is needed. Install it and run this command again.'
            }
            & winget install -e --id Docker.DockerDesktop --accept-package-agreements --accept-source-agreements
            if ($LASTEXITCODE -ne 0) { throw "winget could not install Docker Desktop (exit code $LASTEXITCODE)." }
            Write-Host ''
            Write-Host 'Docker Desktop is installed. Next:' -ForegroundColor Green
            Write-Host '  1. Restart Windows if the installer asks for it.'
            Write-Host '  2. Start Docker Desktop from the Start menu and accept its terms; wait until it says "Engine running".'
            Write-Host '  3. Open a new PowerShell window and run the same command again:'
            Write-Host "     irm $($DocsUrl)install.ps1 | iex"
            return
        }

        & docker info *> $null
        if ($LASTEXITCODE -ne 0) {
            throw 'Docker Desktop is installed but not running. Start Docker Desktop from the Start menu, wait until it says "Engine running", then run this command again.'
        }

        $composeText = (& docker compose version --short 2>$null | Out-String).Trim().TrimStart('v')
        if ($LASTEXITCODE -ne 0 -or -not $composeText) {
            throw 'Docker Compose v2 is missing. Update Docker Desktop and run this command again.'
        }
        $composeVersion = [version](($composeText -split '[-+]')[0])
        if ($composeVersion -lt $MinCompose) {
            throw "Docker Compose $composeText is too old; cssthema needs $MinCompose or newer. Update Docker Desktop."
        }
        Say "Docker Compose $composeText"

        # --- 3. compose.yaml -----------------------------------------------------------------
        Say "Installing in $Dir"
        New-Item -ItemType Directory -Force -Path (Join-Path $Dir 'css-files') | Out-Null
        $composeFile = Join-Path $Dir 'compose.yaml'
        $tmp = "$composeFile.download"
        try {
            if ($env:CSSTHEMA_LOCAL_COMPOSE) {
                Copy-Item -LiteralPath $env:CSSTHEMA_LOCAL_COMPOSE -Destination $tmp -Force
            } else {
                Invoke-WebRequest -UseBasicParsing -Uri $ComposeUrl -OutFile $tmp
            }
        } catch {
            throw "could not download $ComposeUrl ($($_.Exception.Message))"
        }
        Move-Item -LiteralPath $tmp -Destination $composeFile -Force

        # --- 4. .env with random secrets (never overwritten) ---------------------------------
        $envFile = Join-Path $Dir '.env'
        $newInstall = -not (Test-Path -LiteralPath $envFile)
        if ($newInstall) {
            Say "Writing $envFile with random secrets"
            $lines = @(
                "# Written by install.ps1 on $((Get-Date).ToUniversalTime().ToString('yyyy-MM-dd')). Settings: $DocsUrl"
                '# This file is never overwritten by install.ps1. After a change: docker compose up -d'
                "PUBLIC_BASE_URL=http://localhost:$HttpPort"
                'DASHBOARD_HOST=localhost'
                'TRUSTED_PROXIES=172.16.0.0/12,10.0.0.0/8,192.168.0.0/16'
                "HTTP_PORT=$HttpPort"
                "POSTGRES_PASSWORD=$(New-Secret)"
                "SECRET_KEY=$(New-Secret)"
                "ENCRYPTION_KEY=$(New-Secret)"
                'AUTH_MODE=lokaal'
                "DEFAULT_LANGUAGE=$Language"
                "CSSTHEMA_VERSION=$Version"
                "COMPOSE_DIR=$Dir"
            )
            # UTF-8 without BOM and with LF line endings, as Docker Compose expects.
            [System.IO.File]::WriteAllText($envFile, (($lines -join "`n") + "`n"), (New-Object System.Text.UTF8Encoding($false)))
            # Only the current user may read the secrets (like chmod 600).
            try {
                $me = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name
                & icacls $envFile /inheritance:r /grant:r "${me}:(F)" | Out-Null
                if ($LASTEXITCODE -ne 0) { throw "icacls exit code $LASTEXITCODE" }
            } catch {
                Warn "could not restrict access to $envFile ($($_.Exception.Message))."
            }
        } else {
            Say "Keeping the existing $envFile"
        }

        # --- 5. Start ------------------------------------------------------------------------
        Push-Location $Dir
        try {
            if ($env:CSSTHEMA_PULL -ne '0') {
                Say 'Pulling images'
                Invoke-Docker compose pull
            }
            Say 'Starting (database migrations run automatically)'
            & docker compose up -d --wait --wait-timeout 300
            if ($LASTEXITCODE -ne 0) {
                throw "cssthema did not become healthy; see: cd `"$Dir`"; docker compose logs"
            }
            if ($newInstall) {
                Say "Creating the first admin account $AdminEmail"
                & docker compose exec -T api cssthema-account nieuw $AdminEmail --rol admin
                if ($LASTEXITCODE -ne 0) {
                    Warn "could not create the account. Try: cd `"$Dir`"; docker compose exec api cssthema-account nieuw $AdminEmail --rol admin"
                }
            }
        } finally {
            Pop-Location
        }

        $port = $HttpPort
        $portLine = Get-Content -LiteralPath $envFile | Where-Object { $_ -match '^HTTP_PORT=' } | Select-Object -First 1
        if ($portLine) { $port = $portLine.Substring(10) }
        $url = "http://localhost:$port/"
        Write-Host ''
        Write-Host 'cssthema is running.' -ForegroundColor Green
        Write-Host "  Dashboard:     $url"
        Write-Host '                 (log in with the account above, then choose your own password and MFA)'
        Write-Host "  Documentation: $DocsUrl"
        Write-Host '  Update:        run the same command again'
        Write-Host "  Settings:      $envFile (then: cd `"$Dir`"; docker compose up -d)"
        Start-Process $url
    } catch {
        Write-Host "cssthema install: $($_.Exception.Message)" -ForegroundColor Red
    }
}
