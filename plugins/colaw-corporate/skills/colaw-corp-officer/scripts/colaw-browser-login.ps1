param(
    [Parameter(Mandatory = $true)]
    [ValidateSet('claude', 'chatgpt')]
    [string]$App,

    [ValidateSet('check', 'login')]
    [string]$Mode = 'check',

    [switch]$ConfirmExplicitUserRequest,

    [switch]$DryRun,

    [ValidateRange(2, 30)]
    [int]$PostSubmitWaitSec = 10
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

try {
    [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding($false)
}
catch {
    # Ignore console encoding error in non-interactive hosts.
}

$modulePath = Join-Path $PSScriptRoot 'ColawBrowserLogin.psm1'
Import-Module -Name $modulePath -Force -ErrorAction Stop

function Write-ColawLoginJson {
    param(
        [Parameter(Mandatory = $true)]
        [pscustomobject]$Result
    )

    $json = $Result | ConvertTo-Json -Depth 6 -Compress
    Write-Output $json
    exit ([int]$Result.exitCode)
}

try {
    if ($DryRun) {
        $dryRes = New-ColawLoginResult -Status 'DRY_RUN_READY' -ReasonCode 'DRY_RUN' -App $App -Mode $Mode -Submitted $false -NextAction 'No UIA or credential action performed.'
        Write-ColawLoginJson -Result $dryRes
    }

    if (($Mode -eq 'login') -and (-not $ConfirmExplicitUserRequest)) {
        $denyRes = New-ColawLoginResult -Status 'EXPLICIT_REQUEST_REQUIRED' -ReasonCode 'MISSING_CONFIRM_FLAG' -App $App -Mode $Mode -Submitted $false -NextAction 'Pass -ConfirmExplicitUserRequest only when the user explicitly asked to log in.'
        Write-ColawLoginJson -Result $denyRes
    }

    if ($Mode -eq 'check') {
        $ctx = Get-ColawLoginContextSnapshot -App $App
        $pre = Test-ColawLoginPreconditions -Snapshot $ctx.Snapshot
        $sessionState = Resolve-ColawSessionState -Status $pre.Status -Snapshot $ctx.Snapshot
        if ($pre.Status -eq 'ALREADY_LOGGED_IN') {
            $okRes = New-ColawLoginResult -Status 'ALREADY_LOGGED_IN' -ReasonCode 'ALREADY_LOGGED_IN' -App $App -Mode 'check' -Submitted $false -Checks $pre.Checks -SessionState $sessionState -NextAction 'Session active; skip login and reuse existing tab.'
            Write-ColawLoginJson -Result $okRes
        }
        if ($pre.Ok) {
            $needRes = New-ColawLoginResult -Status 'CHECK_NEEDS_LOGIN' -ReasonCode 'READY_FOR_EXPLICIT_LOGIN' -App $App -Mode 'check' -Submitted $false -Checks $pre.Checks -SessionState $sessionState -NextAction 'Ask user before running -Mode login -ConfirmExplicitUserRequest.'
            Write-ColawLoginJson -Result $needRes
        }
        $nextMsg = switch ($pre.Status) {
            'SESSION_EXPIRED'    { 'Session expired; do not auto-login. Ask user before explicit login.' }
            'DUPLICATE_SESSION'  { 'Duplicate session detected; stop and ask user before taking any action.' }
            'NEED_HUMAN_OTP'     { 'OTP modal visible; keep this window open and hand off to user.' }
            'NEED_HUMAN_CAPTCHA' { 'Captcha visible; do not retry. User logs in manually.' }
            default              { 'Resolve precheck condition before attempting login.' }
        }
        $failRes = New-ColawLoginResult -Status $pre.Status -ReasonCode $pre.ReasonCode -App $App -Mode 'check' -Submitted $false -Checks $pre.Checks -SessionState $sessionState -NextAction $nextMsg
        Write-ColawLoginJson -Result $failRes
    }

    $loginRes = Invoke-ColawSingleUiaLogin -App $App -PostSubmitWaitSec $PostSubmitWaitSec
    Write-ColawLoginJson -Result $loginRes
}
catch {
    $errType = $_.Exception.GetType().Name
    $errRes = New-ColawLoginResult -Status 'PRECHECK_FAILED' -ReasonCode "RUNTIME_ERROR_$errType" -App $App -Mode $Mode -Submitted $false -NextAction 'Do not retry automatically; inspect Windows environment and prerequisites.'
    Write-ColawLoginJson -Result $errRes
}
