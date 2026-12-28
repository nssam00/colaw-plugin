Set-StrictMode -Version Latest

$script:ForbiddenBrowserNames = @(
    'chrome',
    'msedge',
    'firefox',
    'brave',
    'opera',
    'whale',
    'iexplore',
    'ego-browser'
)

$script:TrustedColawHosts = @(
    'colaw.co.kr',
    'www.colaw.co.kr'
)

$script:ApprovalButtonNames = @(
    'Allow',
    'Allow once',
    'Always allow',
    'Approve',
    '허용',
    '한 번 허용',
    '항상 허용',
    '승인',
    '관리자 액세스 없이 계속'
)

$script:BrowserNavButtonPattern = '(?i)^(back|forward|reload|refresh|go back|go forward|stop|뒤로|앞으로|새로\s*고침|다시\s*로드|중지)$'
$script:AddressBarLabelPattern = '(?i)(주소|address|url|location|검색\s*또는\s*주소|search\s*or\s*enter)'
$script:ChatGptAddressBarExactNamePattern = '^(검색어 또는 URL 입력|Search or enter URL|Address and search bar|페이지 URL)$'
$script:NonAddressInputPattern = '(?i)(ProseMirror|프롬프트|무엇이든|ask\s*anything|message|reply|composer)'
$script:SessionExpiredTextPattern = '(세션이\s*만료|세션\s*만료|로그인\s*시간이\s*만료|로그인\s*세션이\s*종료|자동\s*로그아웃|장시간\s*(미사용|이용하지)|다시\s*로그인\s*(해\s*주세요|해주세요|하시기|하셔야))'

function Test-TrustedColawHttpsUri {
    param(
        [AllowNull()]
        [string]$UriText
    )

    if ([string]::IsNullOrWhiteSpace($UriText)) {
        return [pscustomobject]@{ Valid = $false; Host = ''; ReasonCode = 'EMPTY_URI' }
    }

    $trimmed = $UriText.Trim()
    if ($trimmed -match '[\s\x00-\x1F\x7F\\@]') {
        return [pscustomobject]@{ Valid = $false; Host = ''; ReasonCode = 'INVALID_URI_CHARS' }
    }

    if ($trimmed -notmatch '^https://') {
        return [pscustomobject]@{ Valid = $false; Host = ''; ReasonCode = 'NON_HTTPS_SCHEME' }
    }

    if ($trimmed -match '^https://[^/?#]+:\d+') {
        return [pscustomobject]@{ Valid = $false; Host = ''; ReasonCode = 'EXPLICIT_PORT_DENIED' }
    }

    $parsed = $null
    $ok = [System.Uri]::TryCreate($trimmed, [System.UriKind]::Absolute, [ref]$parsed)
    if ((-not $ok) -or ($null -eq $parsed)) {
        return [pscustomobject]@{ Valid = $false; Host = ''; ReasonCode = 'URI_PARSE_FAILED' }
    }

    if ($parsed.Scheme -ne 'https') {
        return [pscustomobject]@{ Valid = $false; Host = ''; ReasonCode = 'NON_HTTPS_SCHEME' }
    }

    if (-not [string]::IsNullOrEmpty($parsed.UserInfo)) {
        return [pscustomobject]@{ Valid = $false; Host = ''; ReasonCode = 'USERINFO_DENIED' }
    }

    if (-not $parsed.IsDefaultPort) {
        return [pscustomobject]@{ Valid = $false; Host = ''; ReasonCode = 'NON_DEFAULT_PORT' }
    }

    $hostLower = $parsed.Host.ToLowerInvariant()
    if (-not ($script:TrustedColawHosts -contains $hostLower)) {
        return [pscustomobject]@{ Valid = $false; Host = $hostLower; ReasonCode = 'UNTRUSTED_HOST' }
    }

    return [pscustomobject]@{ Valid = $true; Host = $hostLower; ReasonCode = 'OK' }
}

function Test-TrustedColawAddressBarText {
    param(
        [AllowNull()]
        [string]$AddressText,
        [AllowNull()]
        [string]$DocumentHost,
        [Parameter(Mandatory = $true)]
        [ValidateSet('claude', 'chatgpt')]
        [string]$App
    )

    if ([string]::IsNullOrWhiteSpace($DocumentHost)) {
        return [pscustomobject]@{ Valid = $false; Host = ''; ReasonCode = 'DOCUMENT_HOST_EMPTY' }
    }

    $docHostLower = $DocumentHost.Trim().ToLowerInvariant()
    if (-not ($script:TrustedColawHosts -contains $docHostLower)) {
        return [pscustomobject]@{ Valid = $false; Host = ''; ReasonCode = 'DOCUMENT_HOST_UNTRUSTED' }
    }

    if ([string]::IsNullOrWhiteSpace($AddressText)) {
        return [pscustomobject]@{ Valid = $false; Host = ''; ReasonCode = 'ADDRESS_BAR_EMPTY' }
    }

    $raw = $AddressText.Trim()
    if ($raw -match '[\s\x00-\x1F\x7F\\@]') {
        return [pscustomobject]@{ Valid = $false; Host = ''; ReasonCode = 'ADDRESS_BAR_INVALID_CHARS' }
    }

    $candidateUri = $raw
    if ($raw -match '^[A-Za-z][A-Za-z0-9+.-]*://') {
        if ($raw -notmatch '^https://') {
            return [pscustomobject]@{ Valid = $false; Host = ''; ReasonCode = 'ADDRESS_BAR_NON_HTTPS' }
        }
    }
    elseif ($raw.Contains(':')) {
        return [pscustomobject]@{ Valid = $false; Host = ''; ReasonCode = 'ADDRESS_BAR_SCHEME_OR_PORT_DENIED' }
    }
    else {
        if ($App -eq 'claude') {
            return [pscustomobject]@{ Valid = $false; Host = ''; ReasonCode = 'MISSING_HTTPS_SCHEME' }
        }
        $candidateUri = "https://$raw"
    }

    $check = Test-TrustedColawHttpsUri -UriText $candidateUri
    if (-not $check.Valid) {
        return [pscustomobject]@{ Valid = $false; Host = $check.Host; ReasonCode = $check.ReasonCode }
    }

    if ($check.Host -ne $docHostLower) {
        return [pscustomobject]@{ Valid = $false; Host = $check.Host; ReasonCode = 'ADDRESS_BAR_HOST_MISMATCH' }
    }

    return [pscustomobject]@{ Valid = $true; Host = $check.Host; ReasonCode = 'OK' }
}

function Test-GenuineAppBinary {
    param(
        [Parameter(Mandatory = $true)]
        [ValidateSet('claude', 'chatgpt')]
        [string]$App,
        [AllowNull()]
        [string]$ProcessName,
        [AllowNull()]
        [string]$ExecutablePath,
        [AllowNull()]
        [string]$SignatureStatus,
        [AllowNull()]
        [string]$SignerSubject
    )

    if ([string]::IsNullOrWhiteSpace($ProcessName)) {
        return [pscustomobject]@{ Valid = $false; ReasonCode = 'EMPTY_PROCESS_NAME' }
    }

    $procLower = $ProcessName.Trim().ToLowerInvariant()
    if ($script:ForbiddenBrowserNames -contains $procLower) {
        return [pscustomobject]@{ Valid = $false; ReasonCode = 'FORBIDDEN_BROWSER_PROCESS' }
    }

    if ([string]::IsNullOrWhiteSpace($ExecutablePath)) {
        return [pscustomobject]@{ Valid = $false; ReasonCode = 'EMPTY_EXECUTABLE_PATH' }
    }

    $pathNorm = $ExecutablePath.Trim()
    if ($pathNorm -match '\\(Temp|Downloads|Recycle\.Bin)\\') {
        return [pscustomobject]@{ Valid = $false; ReasonCode = 'UNTRUSTED_PATH_LOCATION' }
    }

    if ($SignatureStatus -ne 'Valid') {
        return [pscustomobject]@{ Valid = $false; ReasonCode = 'INVALID_SIGNATURE' }
    }

    if ([string]::IsNullOrWhiteSpace($SignerSubject)) {
        return [pscustomobject]@{ Valid = $false; ReasonCode = 'EMPTY_SIGNER' }
    }

    if ($App -eq 'claude') {
        if ($procLower -ne 'claude') {
            return [pscustomobject]@{ Valid = $false; ReasonCode = 'PROCESS_NAME_MISMATCH' }
        }
        if ($SignerSubject -notmatch '\bAnthropic\b') {
            return [pscustomobject]@{ Valid = $false; ReasonCode = 'SIGNER_MISMATCH' }
        }
        if ($pathNorm -notmatch '\\Claude\.exe$') {
            return [pscustomobject]@{ Valid = $false; ReasonCode = 'BINARY_NAME_MISMATCH' }
        }
        if (($pathNorm -match '\\WindowsApps\\') -and ($pathNorm -notmatch '\\WindowsApps\\Claude_[^\\]+\\app\\Claude\.exe$')) {
            return [pscustomobject]@{ Valid = $false; ReasonCode = 'PACKAGE_PATH_MISMATCH' }
        }
        return [pscustomobject]@{ Valid = $true; ReasonCode = 'OK' }
    }

    if ($procLower -ne 'chatgpt') {
        return [pscustomobject]@{ Valid = $false; ReasonCode = 'PROCESS_NAME_MISMATCH' }
    }
    if ($SignerSubject -notmatch '\bOpenAI\b') {
        return [pscustomobject]@{ Valid = $false; ReasonCode = 'SIGNER_MISMATCH' }
    }
    if ($pathNorm -notmatch '\\ChatGPT\.exe$') {
        return [pscustomobject]@{ Valid = $false; ReasonCode = 'BINARY_NAME_MISMATCH' }
    }
    if (($pathNorm -match '\\WindowsApps\\') -and ($pathNorm -notmatch '\\WindowsApps\\OpenAI\.(Codex|ChatGPT)_[^\\]+\\app\\ChatGPT\.exe$')) {
        return [pscustomobject]@{ Valid = $false; ReasonCode = 'PACKAGE_PATH_MISMATCH' }
    }
    return [pscustomobject]@{ Valid = $true; ReasonCode = 'OK' }
}

function Test-ExplicitSelectionEvidence {
    param(
        [bool]$IsSelected = $false,
        [AllowNull()]
        [string]$ToggleState = '',
        [AllowNull()]
        [string]$AriaProperties = ''
    )

    if ($IsSelected) { return $true }
    if ($ToggleState -eq 'On') { return $true }
    if (-not [string]::IsNullOrWhiteSpace($AriaProperties)) {
        $hasPositive = ($AriaProperties -match '(?i)(selected=true|pressed=true|checked=true|current=page)')
        $hasNegative = ($AriaProperties -match '(?i)(selected=false|pressed=false)')
        if ($hasPositive -and (-not $hasNegative)) { return $true }
    }
    return $false
}

function Test-ClaudeCodeTabCandidate {
    param(
        [AllowNull()]
        [string]$Name,
        [AllowNull()]
        [string]$ControlType,
        [bool]$IsEnabled = $false,
        [bool]$IsOffscreen = $true,
        [bool]$InsideWebDocument = $true,
        [bool]$IsSelected = $false,
        [AllowNull()]
        [string]$ToggleState = '',
        [AllowNull()]
        [string]$AriaProperties = ''
    )

    if ($InsideWebDocument) {
        return [pscustomobject]@{ Valid = $false; IsConflict = $false; ReasonCode = 'INSIDE_WEB_DOCUMENT' }
    }
    if (-not $IsEnabled) {
        return [pscustomobject]@{ Valid = $false; IsConflict = $false; ReasonCode = 'CONTROL_DISABLED' }
    }
    if ($IsOffscreen) {
        return [pscustomobject]@{ Valid = $false; IsConflict = $false; ReasonCode = 'CONTROL_OFFSCREEN' }
    }
    if (@('TabItem', 'RadioButton', 'Button') -notcontains $ControlType) {
        return [pscustomobject]@{ Valid = $false; IsConflict = $false; ReasonCode = 'UNSUPPORTED_CONTROL_TYPE' }
    }

    $nm = ([string]$Name).Trim()
    $explicitlySelected = Test-ExplicitSelectionEvidence -IsSelected $IsSelected -ToggleState $ToggleState -AriaProperties $AriaProperties

    if ($nm -match '^(Chat|채팅|Cowork|코워크)$') {
        if ($explicitlySelected) {
            return [pscustomobject]@{ Valid = $false; IsConflict = $true; ReasonCode = 'CONFLICTING_TAB_SELECTED' }
        }
        return [pscustomobject]@{ Valid = $false; IsConflict = $false; ReasonCode = 'OTHER_TAB_UNSELECTED' }
    }

    if ($nm -notmatch '^(Code|코드)$') {
        return [pscustomobject]@{ Valid = $false; IsConflict = $false; ReasonCode = 'NAME_MISMATCH' }
    }
    if (-not $explicitlySelected) {
        return [pscustomobject]@{ Valid = $false; IsConflict = $false; ReasonCode = 'SELECTION_EVIDENCE_MISSING' }
    }
    return [pscustomobject]@{ Valid = $true; IsConflict = $false; ReasonCode = 'OK' }
}

function Test-ChatGptCodexModeCandidate {
    param(
        [AllowNull()]
        [string]$Name,
        [AllowNull()]
        [string]$ControlType,
        [bool]$IsEnabled = $false,
        [bool]$IsOffscreen = $true,
        [bool]$InsideWebDocument = $true,
        [bool]$IsSelected = $false,
        [AllowNull()]
        [string]$ToggleState = '',
        [AllowNull()]
        [string]$AriaProperties = ''
    )

    if ($InsideWebDocument) {
        return [pscustomobject]@{ Valid = $false; IsConflict = $false; ReasonCode = 'INSIDE_WEB_DOCUMENT' }
    }
    if (-not $IsEnabled) {
        return [pscustomobject]@{ Valid = $false; IsConflict = $false; ReasonCode = 'CONTROL_DISABLED' }
    }
    if ($IsOffscreen) {
        return [pscustomobject]@{ Valid = $false; IsConflict = $false; ReasonCode = 'CONTROL_OFFSCREEN' }
    }
    if (@('TabItem', 'RadioButton', 'Button') -notcontains $ControlType) {
        return [pscustomobject]@{ Valid = $false; IsConflict = $false; ReasonCode = 'UNSUPPORTED_CONTROL_TYPE' }
    }

    $nm = ([string]$Name).Trim()

    # Mode switcher label with explicit active mode readout
    if ($nm -match '(?i)(현재\s*모드\s*:|current\s*mode\s*:)') {
        $isCodexMode = ($nm -match '(?i)(현재\s*모드\s*:\s*Codex\b|current\s*mode\s*:\s*Codex\b)')
        $hasOtherMode = ($nm -match '(?i)(현재\s*모드\s*:\s*(Chat|GPT|Work|Agent|채팅|일반)\b|current\s*mode\s*:\s*(Chat|GPT|Work|Agent)\b)')
        if ($isCodexMode -and (-not $hasOtherMode)) {
            return [pscustomobject]@{ Valid = $true; IsConflict = $false; ReasonCode = 'OK' }
        }
        return [pscustomobject]@{ Valid = $false; IsConflict = $true; ReasonCode = 'NON_CODEX_MODE_ACTIVE' }
    }

    # Exact Codex tab/mode button requires explicit selected state
    if ($nm -match '^(?i)Codex$') {
        $explicitlySelected = Test-ExplicitSelectionEvidence -IsSelected $IsSelected -ToggleState $ToggleState -AriaProperties $AriaProperties
        if (-not $explicitlySelected) {
            return [pscustomobject]@{ Valid = $false; IsConflict = $false; ReasonCode = 'SELECTION_EVIDENCE_MISSING' }
        }
        return [pscustomobject]@{ Valid = $true; IsConflict = $false; ReasonCode = 'OK' }
    }

    return [pscustomobject]@{ Valid = $false; IsConflict = $false; ReasonCode = 'NAME_MISMATCH' }
}

function Resolve-AppModeSelection {
    param(
        [Parameter(Mandatory = $true)]
        [ValidateSet('claude', 'chatgpt')]
        [string]$App,
        [AllowNull()]
        [object[]]$Candidates
    )

    $items = @()
    if ($null -ne $Candidates) {
        $items = @($Candidates)
    }

    $matchCount = 0
    $conflictCount = 0

    foreach ($c in $items) {
        if ($null -eq $c) { continue }
        $isSel = if ($null -ne $c.PSObject.Properties['IsSelected']) { [bool]$c.IsSelected } else { $false }
        $tog = if ($null -ne $c.PSObject.Properties['ToggleState']) { [string]$c.ToggleState } else { '' }
        $aria = if ($null -ne $c.PSObject.Properties['AriaProperties']) { [string]$c.AriaProperties } else { '' }
        if ($App -eq 'claude') {
            $r = Test-ClaudeCodeTabCandidate `
                -Name ([string]$c.Name) `
                -ControlType ([string]$c.ControlType) `
                -IsEnabled ([bool]$c.IsEnabled) `
                -IsOffscreen ([bool]$c.IsOffscreen) `
                -InsideWebDocument ([bool]$c.InsideWebDocument) `
                -IsSelected $isSel `
                -ToggleState $tog `
                -AriaProperties $aria
        }
        else {
            $r = Test-ChatGptCodexModeCandidate `
                -Name ([string]$c.Name) `
                -ControlType ([string]$c.ControlType) `
                -IsEnabled ([bool]$c.IsEnabled) `
                -IsOffscreen ([bool]$c.IsOffscreen) `
                -InsideWebDocument ([bool]$c.InsideWebDocument) `
                -IsSelected $isSel `
                -ToggleState $tog `
                -AriaProperties $aria
        }
        if ($r.Valid) { $matchCount++ }
        if ($r.IsConflict) { $conflictCount++ }
    }

    if ($conflictCount -gt 0) {
        return [pscustomobject]@{ Ok = $false; ReasonCode = 'MODE_CONFLICT'; MatchCount = $matchCount; ConflictCount = $conflictCount }
    }
    if ($matchCount -eq 0) {
        return [pscustomobject]@{ Ok = $false; ReasonCode = 'TAB_NOT_SELECTED'; MatchCount = 0; ConflictCount = 0 }
    }
    if ($matchCount -gt 1) {
        return [pscustomobject]@{ Ok = $false; ReasonCode = 'AMBIGUOUS_MODE_SELECTION'; MatchCount = $matchCount; ConflictCount = 0 }
    }
    return [pscustomobject]@{ Ok = $true; ReasonCode = 'OK'; MatchCount = 1; ConflictCount = 0 }
}

function Test-ClaudeShellDocumentMode {
    param(
        [AllowNull()]
        [string]$DocumentName,
        [AllowNull()]
        [string]$DocumentUri,
        [AllowNull()]
        [string]$AutomationId,
        [int]$AncestorDocDepth = 0,
        [bool]$IsEnabled = $false,
        [bool]$IsOffscreen = $true
    )

    if ($AncestorDocDepth -ne 0) {
        return [pscustomobject]@{ Valid = $false; ReasonCode = 'NESTED_DOCUMENT_DENIED' }
    }
    if ((-not $IsEnabled) -or $IsOffscreen) {
        return [pscustomobject]@{ Valid = $false; ReasonCode = 'CONTROL_NOT_READY' }
    }
    if (([string]$AutomationId) -ne 'RootWebArea') {
        return [pscustomobject]@{ Valid = $false; ReasonCode = 'NOT_ROOT_WEB_AREA' }
    }
    if ([string]::IsNullOrWhiteSpace($DocumentUri)) {
        return [pscustomobject]@{ Valid = $false; ReasonCode = 'INVALID_SHELL_URI' }
    }
    $rawUri = $DocumentUri.Trim()
    if ($rawUri -match '[\s\x00-\x1F\x7F\\@]') {
        return [pscustomobject]@{ Valid = $false; ReasonCode = 'INVALID_SHELL_URI' }
    }
    $parsed = $null
    if (-not [Uri]::TryCreate($rawUri, [UriKind]::Absolute, [ref]$parsed)) {
        return [pscustomobject]@{ Valid = $false; ReasonCode = 'INVALID_SHELL_URI' }
    }
    if (($parsed.Scheme.ToLowerInvariant() -ne 'https') -or
        ($parsed.Host.ToLowerInvariant() -ne 'claude.ai') -or
        (-not [string]::IsNullOrEmpty($parsed.UserInfo)) -or
        (-not $parsed.IsDefaultPort)) {
        return [pscustomobject]@{ Valid = $false; ReasonCode = 'INVALID_SHELL_URI' }
    }

    $nm = ([string]$DocumentName).Trim()
    if (($nm -notmatch '(^|\s-\s)Claude Code$') -or ($nm -match '\s-\sClaude$')) {
        return [pscustomobject]@{ Valid = $false; ReasonCode = 'NOT_CLAUDE_CODE_SHELL' }
    }
    return [pscustomobject]@{ Valid = $true; ReasonCode = 'OK' }
}

function Test-IsColawNotifyPopupUri {
    param(
        [AllowNull()]
        [string]$UriText
    )

    $check = Test-TrustedColawHttpsUri -UriText $UriText
    if (-not $check.Valid) {
        return $false
    }

    $parsed = $null
    if ((-not [System.Uri]::TryCreate($UriText.Trim(), [System.UriKind]::Absolute, [ref]$parsed)) -or ($null -eq $parsed)) {
        return $false
    }

    return ($parsed.AbsolutePath -match '(?i)^/adminManage/colawNotifyMessagePopup$')
}

function Test-ColawSessionExpiredSignal {
    param(
        [AllowNull()]
        [string]$DocumentUri = '',
        [AllowNull()]
        [string]$DocumentText = '',
        [bool]$DuplicateVisible = $false,
        [bool]$AuthMenuDetected = $false,
        [bool]$PwdPresent = $false
    )

    if ($DuplicateVisible) {
        return $false
    }

    if (-not [string]::IsNullOrWhiteSpace($DocumentUri)) {
        $check = Test-TrustedColawHttpsUri -UriText $DocumentUri
        if ($check.Valid) {
            $parsed = $null
            if ([System.Uri]::TryCreate($DocumentUri.Trim(), [System.UriKind]::Absolute, [ref]$parsed) -and ($null -ne $parsed)) {
                if ($parsed.AbsolutePath -match '(?i)^(/myPage)?/pleaseLoginAgain$') {
                    return $true
                }
            }
        }
    }

    if ((-not [string]::IsNullOrEmpty($DocumentText)) -and (-not $AuthMenuDetected)) {
        if ($DocumentText -match $script:SessionExpiredTextPattern) {
            return $true
        }
    }

    return $false
}

function Test-ColawAuthenticatedText {
    param(
        [AllowNull()]
        [string]$DocumentText
    )

    if ([string]::IsNullOrEmpty($DocumentText)) {
        return $false
    }
    $loginRequired = ($DocumentText -match '로그인\s*후\s*이용하실\s*수\s*있습니다')
    $expiredBanner = ($DocumentText -match $script:SessionExpiredTextPattern)
    if ($loginRequired -or $expiredBanner) {
        return $false
    }
    if ($DocumentText -match '(빠른비용|사건관리|로그아웃|마이페이지|고객관리)') {
        return $true
    }
    if ($DocumentText -match '(비용계산하기|단독비용내역서|공과금합계)') {
        return $true
    }
    if ($DocumentText -match '(사건목록|고객목록|빠른비용내역|세금계산서발행|현금영수증발행|영수증발행)') {
        return $true
    }
    return $false
}

function Test-AddressBarControlCandidate {
    param(
        [ValidateSet('claude', 'chatgpt')]
        [string]$App = 'claude',
        [AllowNull()]
        [string]$ControlType,
        [AllowNull()]
        [string]$Name,
        [AllowNull()]
        [string]$AutomationId,
        [AllowNull()]
        [string]$ClassName,
        [bool]$IsEnabled = $false,
        [bool]$IsOffscreen = $true,
        [bool]$IsPassword = $true,
        [bool]$InsideWebDocument = $true,
        [bool]$HasToolbarOutsideDoc = $false,
        [bool]$ToolbarHasBrowserNav = $false,
        [bool]$SupportsValuePattern = $false,
        [AllowNull()]
        [object]$Rect = $null,
        [AllowNull()]
        [object]$DocRect = $null
    )

    if ($IsPassword) {
        return [pscustomobject]@{ Valid = $false; ReasonCode = 'PASSWORD_CONTROL_DENIED' }
    }
    if (-not $IsEnabled) {
        return [pscustomobject]@{ Valid = $false; ReasonCode = 'CONTROL_DISABLED' }
    }
    if ($IsOffscreen) {
        return [pscustomobject]@{ Valid = $false; ReasonCode = 'CONTROL_OFFSCREEN' }
    }
    if ($InsideWebDocument) {
        return [pscustomobject]@{ Valid = $false; ReasonCode = 'INSIDE_WEB_DOCUMENT' }
    }
    if (-not $HasToolbarOutsideDoc) {
        if ($App -ne 'chatgpt') {
            return [pscustomobject]@{ Valid = $false; ReasonCode = 'NOT_IN_CHROME_TOOLBAR' }
        }
        if ($ControlType -ne 'ComboBox') {
            return [pscustomobject]@{ Valid = $false; ReasonCode = 'EDIT_OUTSIDE_TOOLBAR_DENIED' }
        }
        $exactName = ([string]$Name).Trim()
        if ($exactName -notmatch $script:ChatGptAddressBarExactNamePattern) {
            return [pscustomobject]@{ Valid = $false; ReasonCode = 'CHATGPT_ADDRESS_BAR_LABEL_MISMATCH' }
        }
    }
    if (-not $SupportsValuePattern) {
        return [pscustomobject]@{ Valid = $false; ReasonCode = 'VALUE_PATTERN_MISSING' }
    }

    $metaText = "$([string]$Name) $([string]$AutomationId) $([string]$ClassName)"
    if ($metaText -match $script:NonAddressInputPattern) {
        return [pscustomobject]@{ Valid = $false; ReasonCode = 'NON_ADDRESS_INPUT_EXCLUDED' }
    }

    $labelMatches = (("$([string]$Name) $([string]$AutomationId)") -match $script:AddressBarLabelPattern)
    if ($ControlType -eq 'ComboBox') {
        if ((-not $ToolbarHasBrowserNav) -and (-not $labelMatches)) {
            return [pscustomobject]@{ Valid = $false; ReasonCode = 'TOOLBAR_UNVERIFIED' }
        }
    }
    elseif ($ControlType -eq 'Edit') {
        if (-not $labelMatches) {
            return [pscustomobject]@{ Valid = $false; ReasonCode = 'EDIT_NOT_LABELED_ADDRESS_BAR' }
        }
    }
    else {
        return [pscustomobject]@{ Valid = $false; ReasonCode = 'UNSUPPORTED_CONTROL_TYPE' }
    }

    if (($null -eq $Rect) -or ($null -eq $DocRect)) {
        return [pscustomobject]@{ Valid = $false; ReasonCode = 'GEOMETRY_MISSING' }
    }

    $rLeft = [double]$Rect.Left
    $rTop = [double]$Rect.Top
    $rRight = [double]$Rect.Right
    $rBottom = [double]$Rect.Bottom
    $rWidth = [double]$Rect.Width
    $rHeight = [double]$Rect.Height

    $dLeft = [double]$DocRect.Left
    $dTop = [double]$DocRect.Top
    $dRight = [double]$DocRect.Right

    if (($rWidth -lt 80) -or ($rHeight -le 0) -or ($rHeight -gt 72)) {
        return [pscustomobject]@{ Valid = $false; ReasonCode = 'INVALID_ADDRESS_BAR_SIZE' }
    }
    if (($rBottom -gt ($dTop + 24)) -or ($rTop -lt ($dTop - 120))) {
        return [pscustomobject]@{ Valid = $false; ReasonCode = 'NOT_ABOVE_DOCUMENT_PANEL' }
    }
    if (($rRight -le $dLeft) -or ($rLeft -ge $dRight) -or ($rLeft -lt ($dLeft - 80)) -or ($rRight -gt ($dRight + 80))) {
        return [pscustomobject]@{ Valid = $false; ReasonCode = 'HORIZONTAL_PANEL_MISMATCH' }
    }

    return [pscustomobject]@{ Valid = $true; ReasonCode = 'OK' }
}

function Test-DocumentPanelGeometry {
    param(
        [AllowNull()]
        [object]$DocRect = $null,
        [AllowNull()]
        [object]$WindowRect = $null,
        [AllowNull()]
        [object]$IdRect = $null,
        [AllowNull()]
        [object]$PwdRect = $null,
        [AllowNull()]
        [object]$BtnRect = $null
    )

    if ($null -eq $DocRect) {
        return [pscustomobject]@{ DocumentVisible = $false; PanelConnected = $false; ControlsInViewport = $false; ReasonCode = 'DOCUMENT_RECT_MISSING' }
    }

    $dL = [double]$DocRect.Left
    $dT = [double]$DocRect.Top
    $dR = [double]$DocRect.Right
    $dB = [double]$DocRect.Bottom
    $dW = [double]$DocRect.Width
    $dH = [double]$DocRect.Height

    $docVisible = (($dW -ge 200) -and ($dH -ge 200))
    if (-not $docVisible) {
        return [pscustomobject]@{ DocumentVisible = $false; PanelConnected = $false; ControlsInViewport = $false; ReasonCode = 'DOCUMENT_NOT_VISIBLE' }
    }

    $panelConnected = $false
    if ($null -ne $WindowRect) {
        $wL = [double]$WindowRect.Left
        $wT = [double]$WindowRect.Top
        $wR = [double]$WindowRect.Right
        $wB = [double]$WindowRect.Bottom
        $panelConnected = (($dL -ge ($wL - 4)) -and ($dT -ge ($wT - 4)) -and ($dR -le ($wR + 4)) -and ($dB -le ($wB + 4)))
    }
    if (-not $panelConnected) {
        return [pscustomobject]@{ DocumentVisible = $true; PanelConnected = $false; ControlsInViewport = $false; ReasonCode = 'PANEL_DISCONNECTED' }
    }

    $controlsInView = $true
    foreach ($ctrlRect in @($IdRect, $PwdRect, $BtnRect)) {
        if ($null -eq $ctrlRect) {
            $controlsInView = $false
            break
        }
        $cW = [double]$ctrlRect.Width
        $cH = [double]$ctrlRect.Height
        $cL = [double]$ctrlRect.Left
        $cT = [double]$ctrlRect.Top
        $cR = [double]$ctrlRect.Right
        $cB = [double]$ctrlRect.Bottom
        if (($cW -le 0) -or ($cH -le 0) -or ($cL -lt ($dL - 2)) -or ($cT -lt ($dT - 2)) -or ($cR -gt ($dR + 2)) -or ($cB -gt ($dB + 2))) {
            $controlsInView = $false
            break
        }
    }

    $reason = if ($controlsInView) { 'OK' } else { 'CONTROLS_OUTSIDE_VIEWPORT' }
    return [pscustomobject]@{
        DocumentVisible    = $true
        PanelConnected     = $true
        ControlsInViewport = $controlsInView
        ReasonCode         = $reason
    }
}

function Test-ColawRuntimeRecheck {
    param(
        [Parameter(Mandatory = $true)]
        [hashtable]$Snapshot,
        [Parameter(Mandatory = $true)]
        [ValidateSet('pre_fill', 'pre_submit')]
        [string]$Phase
    )

    $failStatus = if ($Phase -eq 'pre_fill') { 'PRE_FILL_RECHECK_FAILED' } else { 'PRE_SUBMIT_RECHECK_FAILED' }
    $orderedChecks = @(
        @{ Key = 'WindowForeground';           Code = 'FOREGROUND_CHANGED' },
        @{ Key = 'NoApprovalPrompt';           Code = 'APPROVAL_PROMPT_APPEARED' },
        @{ Key = 'DocumentUriValid';           Code = 'DOCUMENT_URI_INVALID' },
        @{ Key = 'DocumentHostUnchanged';      Code = 'DOCUMENT_HOST_CHANGED' },
        @{ Key = 'AddressBarSameElement';      Code = 'ADDRESS_BAR_ELEMENT_CHANGED' },
        @{ Key = 'AddressBarOutsideDocument';  Code = 'ADDRESS_BAR_INSIDE_DOCUMENT' },
        @{ Key = 'AddressBarHostUnchanged';    Code = 'ADDRESS_BAR_HOST_CHANGED' },
        @{ Key = 'TargetControlsSameElements'; Code = 'TARGET_CONTROLS_CHANGED' },
        @{ Key = 'TargetControlsReady';        Code = 'TARGET_CONTROLS_NOT_READY' }
    )

    foreach ($item in $orderedChecks) {
        if (-not (Get-SnapshotFlag -Snapshot $Snapshot -Key $item.Key)) {
            return [pscustomobject]@{
                Ok         = $false
                Status     = $failStatus
                ReasonCode = $item.Code
            }
        }
    }

    return [pscustomobject]@{
        Ok         = $true
        Status     = 'OK'
        ReasonCode = 'OK'
    }
}

function Resolve-ColawCredentialSelection {
    param(
        [AllowNull()]
        [object[]]$Entries,
        [AllowNull()]
        [string]$ConfigAccount
    )

    $items = @()
    if ($null -ne $Entries) {
        $items = @($Entries)
    }

    $count = $items.Count
    if ($count -eq 0) {
        return [pscustomobject]@{
            Ok             = $false
            Status         = 'NO_CREDENTIAL'
            SelectedIndex  = -1
            CandidateCount = 0
        }
    }

    $hasConfig = -not [string]::IsNullOrWhiteSpace($ConfigAccount)
    $selectedIndex = -1

    if ($hasConfig) {
        $matching = New-Object System.Collections.Generic.List[int]
        for ($i = 0; $i -lt $count; $i++) {
            $e = $items[$i]
            if (($null -ne $e) -and [bool]$e.MatchesConfigAccount) {
                $matching.Add($i) | Out-Null
            }
        }
        if ($matching.Count -eq 0) {
            return [pscustomobject]@{
                Ok             = $false
                Status         = 'CREDENTIAL_CONFIG_MISMATCH'
                SelectedIndex  = -1
                CandidateCount = $count
            }
        }
        if ($matching.Count -gt 1) {
            return [pscustomobject]@{
                Ok             = $false
                Status         = 'AMBIGUOUS_CREDENTIALS'
                SelectedIndex  = -1
                CandidateCount = $count
            }
        }
        $selectedIndex = [int]$matching[0]
    }
    else {
        if ($count -gt 1) {
            return [pscustomobject]@{
                Ok             = $false
                Status         = 'AMBIGUOUS_CREDENTIALS'
                SelectedIndex  = -1
                CandidateCount = $count
            }
        }
        $selectedIndex = 0
    }

    $chosen = $items[$selectedIndex]
    if ((-not [bool]$chosen.HasUserName) -or (-not [bool]$chosen.HasPassword)) {
        return [pscustomobject]@{
            Ok             = $false
            Status         = 'EMPTY_CREDENTIAL'
            SelectedIndex  = -1
            CandidateCount = $count
        }
    }

    return [pscustomobject]@{
        Ok             = $true
        Status         = 'SINGLE_MATCH'
        SelectedIndex  = $selectedIndex
        CandidateCount = $count
    }
}

function Get-SnapshotFlag {
    param(
        [Parameter(Mandatory = $true)]
        [hashtable]$Snapshot,
        [Parameter(Mandatory = $true)]
        [string]$Key,
        [bool]$Default = $false
    )

    if ($Snapshot.ContainsKey($Key)) {
        return [bool]$Snapshot[$Key]
    }
    return $Default
}

function Get-SnapshotInt {
    param(
        [Parameter(Mandatory = $true)]
        [hashtable]$Snapshot,
        [Parameter(Mandatory = $true)]
        [string]$Key,
        [int]$Default = 0
    )

    if ($Snapshot.ContainsKey($Key)) {
        return [int]$Snapshot[$Key]
    }
    return $Default
}

function Test-ColawLoginPreconditions {
    param(
        [Parameter(Mandatory = $true)]
        [hashtable]$Snapshot
    )

    $addrCount = if ($Snapshot.ContainsKey('AddressBarCandidateCount')) {
        [int]$Snapshot['AddressBarCandidateCount']
    }
    elseif (Get-SnapshotFlag -Snapshot $Snapshot -Key 'AddressBarFound') {
        1
    }
    else {
        0
    }

    $checks = [ordered]@{
        desktopUnlocked           = (-not (Get-SnapshotFlag -Snapshot $Snapshot -Key 'DesktopLocked'))
        appRunning                = (Get-SnapshotFlag -Snapshot $Snapshot -Key 'AppRunning')
        genuineAppProcess         = (Get-SnapshotFlag -Snapshot $Snapshot -Key 'GenuineAppProcess')
        windowForeground          = (Get-SnapshotFlag -Snapshot $Snapshot -Key 'WindowForeground')
        tabSelected               = (Get-SnapshotFlag -Snapshot $Snapshot -Key 'TabSelected')
        noApprovalPrompt          = (-not (Get-SnapshotFlag -Snapshot $Snapshot -Key 'ApprovalPromptDetected'))
        singleColawDocument       = ((Get-SnapshotInt -Snapshot $Snapshot -Key 'ColawDocumentCount') -eq 1)
        documentVisible           = (Get-SnapshotFlag -Snapshot $Snapshot -Key 'DocumentVisible')
        panelConnected            = (Get-SnapshotFlag -Snapshot $Snapshot -Key 'PanelConnected')
        documentUriValid          = (Get-SnapshotFlag -Snapshot $Snapshot -Key 'DocumentUriValid')
        addressBarUnique          = ($addrCount -eq 1)
        addressBarFound           = (Get-SnapshotFlag -Snapshot $Snapshot -Key 'AddressBarFound')
        addressBarOutsideDocument = (Get-SnapshotFlag -Snapshot $Snapshot -Key 'AddressBarOutsideDocument')
        addressBarMatchesDocument = (Get-SnapshotFlag -Snapshot $Snapshot -Key 'AddressBarMatchesDocument')
        noVisibleCaptcha          = (-not (Get-SnapshotFlag -Snapshot $Snapshot -Key 'CaptchaVisible'))
        noPreOtp                  = (-not (Get-SnapshotFlag -Snapshot $Snapshot -Key 'OtpVisible'))
        noDuplicateSession        = (-not (Get-SnapshotFlag -Snapshot $Snapshot -Key 'DuplicateSessionVisible'))
        noSessionExpired          = (-not (Get-SnapshotFlag -Snapshot $Snapshot -Key 'SessionExpired'))
        noPreAlert                = (-not (Get-SnapshotFlag -Snapshot $Snapshot -Key 'PreAlertVisible'))
        controlsInViewport        = (Get-SnapshotFlag -Snapshot $Snapshot -Key 'ControlsInDocumentViewport')
        idUnique                  = ((Get-SnapshotInt -Snapshot $Snapshot -Key 'IdCount') -eq 1)
        pwdUnique                 = ((Get-SnapshotInt -Snapshot $Snapshot -Key 'PwdCount') -eq 1)
        singlePasswordInputInDoc  = ((Get-SnapshotInt -Snapshot $Snapshot -Key 'TotalPasswordFieldCount') -eq 1)
        loginButtonUnique         = ((Get-SnapshotInt -Snapshot $Snapshot -Key 'LoginButtonCount') -eq 1)
        fieldsSameDocument        = (Get-SnapshotFlag -Snapshot $Snapshot -Key 'FieldsSameDocument')
        idNotPassword             = (Get-SnapshotFlag -Snapshot $Snapshot -Key 'IdNotPassword')
        pwdIsPassword             = (Get-SnapshotFlag -Snapshot $Snapshot -Key 'PwdIsPassword')
        idEnabledVisibleWritable  = ((Get-SnapshotFlag -Snapshot $Snapshot -Key 'IdEnabled') -and (Get-SnapshotFlag -Snapshot $Snapshot -Key 'IdVisible') -and (Get-SnapshotFlag -Snapshot $Snapshot -Key 'IdWritable'))
        pwdEnabledVisibleWritable = ((Get-SnapshotFlag -Snapshot $Snapshot -Key 'PwdEnabled') -and (Get-SnapshotFlag -Snapshot $Snapshot -Key 'PwdVisible') -and (Get-SnapshotFlag -Snapshot $Snapshot -Key 'PwdWritable'))
        btnEnabledVisibleInvoke   = ((Get-SnapshotFlag -Snapshot $Snapshot -Key 'ButtonEnabled') -and (Get-SnapshotFlag -Snapshot $Snapshot -Key 'ButtonVisible') -and (Get-SnapshotFlag -Snapshot $Snapshot -Key 'ButtonInvokable'))
    }

    $failed = New-Object System.Collections.Generic.List[string]
    foreach ($k in $checks.Keys) {
        if (-not [bool]$checks[$k]) {
            $failed.Add([string]$k) | Out-Null
        }
    }

    $reason = 'OK'
    $status = 'READY'

    if (Get-SnapshotFlag -Snapshot $Snapshot -Key 'DesktopLocked') {
        $status = 'DESKTOP_LOCKED'; $reason = 'DESKTOP_LOCKED'
    }
    elseif (-not (Get-SnapshotFlag -Snapshot $Snapshot -Key 'AppRunning')) {
        $status = 'APP_NOT_RUNNING'; $reason = 'APP_NOT_RUNNING'
    }
    elseif (-not (Get-SnapshotFlag -Snapshot $Snapshot -Key 'GenuineAppProcess')) {
        $status = 'UNTRUSTED_APP_PROCESS'; $reason = 'UNTRUSTED_APP_PROCESS'
    }
    elseif (-not (Get-SnapshotFlag -Snapshot $Snapshot -Key 'WindowForeground')) {
        $status = 'WINDOW_NOT_FOREGROUND'; $reason = 'WINDOW_NOT_FOREGROUND'
    }
    elseif (-not (Get-SnapshotFlag -Snapshot $Snapshot -Key 'TabSelected')) {
        $status = 'TAB_NOT_SELECTED'; $reason = 'TAB_NOT_SELECTED'
    }
    elseif (Get-SnapshotFlag -Snapshot $Snapshot -Key 'ApprovalPromptDetected') {
        $status = 'APPROVAL_PROMPT_DETECTED'; $reason = 'APPROVAL_PROMPT_DETECTED'
    }
    elseif ((Get-SnapshotInt -Snapshot $Snapshot -Key 'ColawDocumentCount') -gt 1) {
        $status = 'PRECHECK_FAILED'; $reason = 'AMBIGUOUS_DOCUMENT'
    }
    elseif ((Get-SnapshotInt -Snapshot $Snapshot -Key 'ColawDocumentCount') -lt 1) {
        $status = 'PRECHECK_FAILED'; $reason = 'DOCUMENT_NOT_FOUND'
    }
    elseif (-not (Get-SnapshotFlag -Snapshot $Snapshot -Key 'DocumentVisible')) {
        $status = 'PRECHECK_FAILED'; $reason = 'DOCUMENT_NOT_VISIBLE'
    }
    elseif (-not (Get-SnapshotFlag -Snapshot $Snapshot -Key 'PanelConnected')) {
        $status = 'PRECHECK_FAILED'; $reason = 'PANEL_DISCONNECTED'
    }
    elseif (-not (Get-SnapshotFlag -Snapshot $Snapshot -Key 'DocumentUriValid')) {
        $status = 'PRECHECK_FAILED'; $reason = 'UNTRUSTED_DOCUMENT_URI'
    }
    elseif ($addrCount -gt 1) {
        $status = 'PRECHECK_FAILED'; $reason = 'AMBIGUOUS_ADDRESS_BAR'
    }
    elseif (-not (Get-SnapshotFlag -Snapshot $Snapshot -Key 'AddressBarFound')) {
        $status = 'PRECHECK_FAILED'; $reason = 'ADDRESS_BAR_NOT_FOUND'
    }
    elseif (-not (Get-SnapshotFlag -Snapshot $Snapshot -Key 'AddressBarOutsideDocument')) {
        $status = 'PRECHECK_FAILED'; $reason = 'ADDRESS_BAR_INSIDE_DOCUMENT'
    }
    elseif (-not (Get-SnapshotFlag -Snapshot $Snapshot -Key 'AddressBarMatchesDocument')) {
        $status = 'PRECHECK_FAILED'; $reason = 'ADDRESS_BAR_MISMATCH'
    }
    elseif (Get-SnapshotFlag -Snapshot $Snapshot -Key 'CaptchaVisible') {
        $status = 'NEED_HUMAN_CAPTCHA'; $reason = 'CAPTCHA_VISIBLE'
    }
    elseif (Get-SnapshotFlag -Snapshot $Snapshot -Key 'OtpVisible') {
        $status = 'NEED_HUMAN_OTP'; $reason = 'PRE_OTP_VISIBLE'
    }
    elseif (Get-SnapshotFlag -Snapshot $Snapshot -Key 'DuplicateSessionVisible') {
        $status = 'DUPLICATE_SESSION'; $reason = 'DUPLICATE_SESSION_DETECTED'
    }
    elseif (Get-SnapshotFlag -Snapshot $Snapshot -Key 'SessionExpired') {
        $status = 'SESSION_EXPIRED'; $reason = 'SESSION_EXPIRED'
    }
    elseif (Get-SnapshotFlag -Snapshot $Snapshot -Key 'PreAlertVisible') {
        $status = 'PRECHECK_FAILED'; $reason = 'PRE_ALERT_DETECTED'
    }
    elseif (Get-SnapshotFlag -Snapshot $Snapshot -Key 'AlreadyLoggedIn') {
        $status = 'ALREADY_LOGGED_IN'; $reason = 'ALREADY_LOGGED_IN'
    }
    elseif (-not (Get-SnapshotFlag -Snapshot $Snapshot -Key 'ControlsInDocumentViewport')) {
        $status = 'PRECHECK_FAILED'; $reason = 'CONTROLS_OUTSIDE_VIEWPORT'
    }
    elseif ($failed.Count -gt 0) {
        $status = 'PRECHECK_FAILED'; $reason = 'FORM_FIELD_INVALID'
    }

    $passedCount = $checks.Count - $failed.Count
    return [pscustomobject]@{
        Ok           = ($status -eq 'READY')
        Status       = $status
        ReasonCode   = $reason
        Checks       = $checks
        FailedChecks = $failed.ToArray()
        CheckCount   = $checks.Count
        PassedCount  = $passedCount
    }
}

function Resolve-ColawPostSubmitState {
    param(
        [Parameter(Mandatory = $true)]
        [hashtable]$Snapshot
    )

    if ((Get-SnapshotFlag -Snapshot $Snapshot -Key 'AlertDialogDetected') -or (Get-SnapshotFlag -Snapshot $Snapshot -Key 'RejectedKeywordsFound')) {
        return [pscustomobject]@{ Status = 'REJECTED'; ReasonCode = 'LOGIN_REJECTED_OR_LOCKED' }
    }
    if (Get-SnapshotFlag -Snapshot $Snapshot -Key 'OtpVisible') {
        return [pscustomobject]@{ Status = 'NEED_HUMAN_OTP'; ReasonCode = 'OTP_MODAL_VISIBLE' }
    }
    if (Get-SnapshotFlag -Snapshot $Snapshot -Key 'CaptchaVisible') {
        return [pscustomobject]@{ Status = 'NEED_HUMAN_CAPTCHA'; ReasonCode = 'CAPTCHA_VISIBLE' }
    }
    if (Get-SnapshotFlag -Snapshot $Snapshot -Key 'DuplicateSessionVisible') {
        return [pscustomobject]@{ Status = 'DUPLICATE_SESSION'; ReasonCode = 'DUPLICATE_SESSION_DETECTED' }
    }
    if (Get-SnapshotFlag -Snapshot $Snapshot -Key 'SessionExpired') {
        return [pscustomobject]@{ Status = 'SESSION_EXPIRED'; ReasonCode = 'SESSION_EXPIRED' }
    }
    if ((-not (Get-SnapshotFlag -Snapshot $Snapshot -Key 'PwdPresent')) -and
        (-not (Get-SnapshotFlag -Snapshot $Snapshot -Key 'SessionExpired')) -and
        (Get-SnapshotFlag -Snapshot $Snapshot -Key 'AuthMenuDetected')) {
        return [pscustomobject]@{ Status = 'AUTHENTICATED'; ReasonCode = 'AUTH_MENU_VISIBLE' }
    }
    return [pscustomobject]@{ Status = 'UNKNOWN_POST_LOGIN'; ReasonCode = 'STATE_UNCONFIRMED' }
}

function Resolve-ColawSessionState {
    param(
        [Parameter(Mandatory = $true)]
        [string]$Status,
        [AllowNull()]
        [hashtable]$Snapshot = $null
    )

    switch ($Status) {
        'ALREADY_LOGGED_IN'  { return 'AUTHENTICATED' }
        'AUTHENTICATED'      { return 'AUTHENTICATED' }
        'SESSION_EXPIRED'    { return 'EXPIRED' }
        'DUPLICATE_SESSION'  { return 'DUPLICATE_SESSION' }
        'NEED_HUMAN_OTP'     { return 'NEED_HUMAN_OTP' }
        'NEED_HUMAN_CAPTCHA' { return 'NEED_HUMAN_CAPTCHA' }
        'CHECK_NEEDS_LOGIN'  { return 'UNAUTHENTICATED' }
        'READY'              { return 'UNAUTHENTICATED' }
    }

    if ($null -ne $Snapshot) {
        $addrCount = if ($Snapshot.ContainsKey('AddressBarCandidateCount')) {
            [int]$Snapshot['AddressBarCandidateCount']
        }
        elseif (Get-SnapshotFlag -Snapshot $Snapshot -Key 'AddressBarFound') {
            1
        }
        else {
            0
        }

        $trustedGate = (
            (-not (Get-SnapshotFlag -Snapshot $Snapshot -Key 'DesktopLocked')) -and
            (Get-SnapshotFlag -Snapshot $Snapshot -Key 'AppRunning') -and
            (Get-SnapshotFlag -Snapshot $Snapshot -Key 'GenuineAppProcess') -and
            (Get-SnapshotFlag -Snapshot $Snapshot -Key 'WindowForeground') -and
            (Get-SnapshotFlag -Snapshot $Snapshot -Key 'TabSelected') -and
            (-not (Get-SnapshotFlag -Snapshot $Snapshot -Key 'ApprovalPromptDetected')) -and
            ((Get-SnapshotInt -Snapshot $Snapshot -Key 'ColawDocumentCount') -eq 1) -and
            (Get-SnapshotFlag -Snapshot $Snapshot -Key 'DocumentVisible') -and
            (Get-SnapshotFlag -Snapshot $Snapshot -Key 'PanelConnected') -and
            (Get-SnapshotFlag -Snapshot $Snapshot -Key 'DocumentUriValid') -and
            ($addrCount -eq 1) -and
            (Get-SnapshotFlag -Snapshot $Snapshot -Key 'AddressBarFound') -and
            (Get-SnapshotFlag -Snapshot $Snapshot -Key 'AddressBarOutsideDocument') -and
            (Get-SnapshotFlag -Snapshot $Snapshot -Key 'AddressBarMatchesDocument')
        )
        if ($trustedGate) {
            if (Get-SnapshotFlag -Snapshot $Snapshot -Key 'DuplicateSessionVisible') {
                return 'DUPLICATE_SESSION'
            }
            if (Get-SnapshotFlag -Snapshot $Snapshot -Key 'SessionExpired') {
                return 'EXPIRED'
            }
            if (Get-SnapshotFlag -Snapshot $Snapshot -Key 'OtpVisible') {
                return 'NEED_HUMAN_OTP'
            }
            if (Get-SnapshotFlag -Snapshot $Snapshot -Key 'CaptchaVisible') {
                return 'NEED_HUMAN_CAPTCHA'
            }
            if (Get-SnapshotFlag -Snapshot $Snapshot -Key 'PreAlertVisible') {
                return 'UNKNOWN'
            }
            if (Get-SnapshotFlag -Snapshot $Snapshot -Key 'AlreadyLoggedIn') {
                return 'AUTHENTICATED'
            }
            if (((Get-SnapshotInt -Snapshot $Snapshot -Key 'PwdCount') -gt 0) -or
                ((Get-SnapshotInt -Snapshot $Snapshot -Key 'TotalPasswordFieldCount') -gt 0) -or
                (Get-SnapshotFlag -Snapshot $Snapshot -Key 'LoginRequiredBanner')) {
                return 'UNAUTHENTICATED'
            }
        }
    }

    return 'UNKNOWN'
}

function Get-ColawLoginExitCode {
    param(
        [Parameter(Mandatory = $true)]
        [string]$Status
    )

    switch ($Status) {
        'ALREADY_LOGGED_IN'          { return 0 }
        'AUTHENTICATED'              { return 0 }
        'CHECK_NEEDS_LOGIN'          { return 0 }
        'DRY_RUN_READY'              { return 0 }
        'INVALID_ARGUMENT'           { return 2 }
        'EXPLICIT_REQUEST_REQUIRED'  { return 2 }
        'PRECHECK_FAILED'            { return 10 }
        'PRE_FILL_RECHECK_FAILED'    { return 10 }
        'PRE_SUBMIT_RECHECK_FAILED'  { return 10 }
        'APP_NOT_RUNNING'            { return 10 }
        'UNTRUSTED_APP_PROCESS'      { return 10 }
        'WINDOW_NOT_FOREGROUND'      { return 10 }
        'TAB_NOT_SELECTED'           { return 10 }
        'DESKTOP_LOCKED'             { return 10 }
        'APPROVAL_PROMPT_DETECTED'   { return 12 }
        'NO_CREDENTIAL'              { return 15 }
        'CREDENTIAL_CONFIG_MISMATCH' { return 15 }
        'AMBIGUOUS_CREDENTIALS'      { return 15 }
        'EMPTY_CREDENTIAL'           { return 15 }
        'NEED_HUMAN_OTP'             { return 20 }
        'REJECTED'                   { return 21 }
        'NEED_HUMAN_CAPTCHA'         { return 22 }
        'DUPLICATE_SESSION'          { return 23 }
        'UNKNOWN_POST_LOGIN'         { return 24 }
        'SESSION_EXPIRED'            { return 25 }
        default                      { return 10 }
    }
}

function New-ColawLoginResult {
    param(
        [Parameter(Mandatory = $true)]
        [string]$Status,
        [Parameter(Mandatory = $true)]
        [string]$ReasonCode,
        [Parameter(Mandatory = $true)]
        [ValidateSet('claude', 'chatgpt')]
        [string]$App,
        [Parameter(Mandatory = $true)]
        [ValidateSet('check', 'login')]
        [string]$Mode,
        [bool]$Submitted = $false,
        [AllowNull()]
        [object]$Checks = $null,
        [AllowNull()]
        [string]$NextAction = '',
        [AllowNull()]
        [string]$SessionState = ''
    )

    $exitCode = Get-ColawLoginExitCode -Status $Status
    $allowedStates = @(
        'AUTHENTICATED',
        'UNAUTHENTICATED',
        'EXPIRED',
        'DUPLICATE_SESSION',
        'NEED_HUMAN_OTP',
        'NEED_HUMAN_CAPTCHA',
        'UNKNOWN'
    )
    $resolvedSessionState = if ([string]::IsNullOrWhiteSpace($SessionState)) {
        Resolve-ColawSessionState -Status $Status
    }
    elseif ($allowedStates -contains $SessionState) {
        $SessionState
    }
    else {
        'UNKNOWN'
    }

    $safeChecks = $null
    if ($null -ne $Checks) {
        $safeChecks = [ordered]@{}
        foreach ($key in $Checks.Keys) {
            if ($key -match '^[A-Za-z0-9_]+$') {
                $val = $Checks[$key]
                if (($val -is [bool]) -or ($val -is [int]) -or ($val -is [long])) {
                    $safeChecks[$key] = $val
                }
            }
        }
    }

    return [pscustomobject]@{
        schemaVersion = '1.0'
        status        = $Status
        reasonCode    = $ReasonCode
        sessionState  = $resolvedSessionState
        app           = $App
        mode          = $Mode
        submitted     = $Submitted
        exitCode      = $exitCode
        checks        = $safeChecks
        nextAction    = $NextAction
        timestampUtc  = [DateTime]::UtcNow.ToString('o')
    }
}

function Initialize-ColawLoginRuntime {
    Add-Type -AssemblyName UIAutomationClient -ErrorAction Stop
    Add-Type -AssemblyName UIAutomationTypes -ErrorAction Stop

    if (-not ('ColawLoginNative' -as [type])) {
        Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;

public static class ColawLoginNative
{
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    public struct CREDENTIAL
    {
        public int Flags;
        public int Type;
        public string TargetName;
        public string Comment;
        public System.Runtime.InteropServices.ComTypes.FILETIME LastWritten;
        public int CredentialBlobSize;
        public IntPtr CredentialBlob;
        public int Persist;
        public int AttributeCount;
        public IntPtr Attributes;
        public string TargetAlias;
        public string UserName;
    }

    [DllImport("user32.dll")]
    public static extern IntPtr GetForegroundWindow();

    [DllImport("user32.dll")]
    public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

    [DllImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    public static extern bool IsIconic(IntPtr hWnd);

    [DllImport("user32.dll")]
    [return: MarshalAs(UnmanagedType.Bool)]
    public static extern bool IsWindowVisible(IntPtr hWnd);

    [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern bool CredEnumerateW(string filter, int flags, out int count, out IntPtr pCredentials);

    [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern bool CredReadW(string target, int type, int flags, out IntPtr pCredential);

    [DllImport("advapi32.dll")]
    private static extern void CredFree(IntPtr buffer);

    private const int CRED_TYPE_GENERIC = 1;

    public static string[] ListColawTargetNames()
    {
        int count = 0;
        IntPtr pArray = IntPtr.Zero;
        if (!CredEnumerateW("colaw-login:*", 0, out count, out pArray) || count <= 0 || pArray == IntPtr.Zero)
        {
            return new string[0];
        }
        try
        {
            var result = new List<string>();
            for (int i = 0; i < count; i++)
            {
                IntPtr pCred = Marshal.ReadIntPtr(pArray, i * IntPtr.Size);
                if (pCred == IntPtr.Zero) continue;
                var cred = (CREDENTIAL)Marshal.PtrToStructure(pCred, typeof(CREDENTIAL));
                if (cred.Type == CRED_TYPE_GENERIC && !string.IsNullOrEmpty(cred.TargetName))
                {
                    result.Add(cred.TargetName);
                }
            }
            return result.ToArray();
        }
        finally
        {
            CredFree(pArray);
        }
    }

    public static void GetCredentialFlags(string targetName, out bool hasUser, out bool hasSecret, out string userName)
    {
        hasUser = false;
        hasSecret = false;
        userName = "";
        IntPtr pCred = IntPtr.Zero;
        if (!CredReadW(targetName, CRED_TYPE_GENERIC, 0, out pCred) || pCred == IntPtr.Zero)
        {
            return;
        }
        try
        {
            var cred = (CREDENTIAL)Marshal.PtrToStructure(pCred, typeof(CREDENTIAL));
            userName = cred.UserName ?? "";
            hasUser = !string.IsNullOrWhiteSpace(userName);
            hasSecret = cred.CredentialBlobSize > 0;
        }
        finally
        {
            CredFree(pCred);
        }
    }

    public static string ReadCredentialSecret(string targetName)
    {
        IntPtr pCred = IntPtr.Zero;
        if (!CredReadW(targetName, CRED_TYPE_GENERIC, 0, out pCred) || pCred == IntPtr.Zero)
        {
            return null;
        }
        try
        {
            var cred = (CREDENTIAL)Marshal.PtrToStructure(pCred, typeof(CREDENTIAL));
            if (cred.CredentialBlobSize <= 0 || cred.CredentialBlob == IntPtr.Zero)
            {
                return "";
            }
            return Marshal.PtrToStringUni(cred.CredentialBlob, cred.CredentialBlobSize / 2);
        }
        finally
        {
            CredFree(pCred);
        }
    }
}
'@ -ErrorAction Stop
    }
}

function Get-ColawConfigAccount {
    $cfgPath = Join-Path $env:USERPROFILE '.config\orbit\colaw\config.json'
    if (-not (Test-Path -LiteralPath $cfgPath)) {
        return ''
    }
    try {
        $raw = Get-Content -LiteralPath $cfgPath -Raw -Encoding UTF8
        $obj = $raw | ConvertFrom-Json
        if (($null -ne $obj) -and ($null -ne $obj.PSObject.Properties['account'])) {
            return [string]$obj.account
        }
    }
    catch {
        return ''
    }
    return ''
}

function Get-ColawCredentialInventory {
    $configAccount = Get-ColawConfigAccount
    $targets = [ColawLoginNative]::ListColawTargetNames()
    $metaList = New-Object System.Collections.Generic.List[object]

    foreach ($t in $targets) {
        [bool]$hasUser = $false
        [bool]$hasSecret = $false
        [string]$userVal = ''
        [ColawLoginNative]::GetCredentialFlags($t, [ref]$hasUser, [ref]$hasSecret, [ref]$userVal)
        $matchesCfg = $false
        if (-not [string]::IsNullOrWhiteSpace($configAccount)) {
            $expectedTarget = "colaw-login:$configAccount"
            $matchesCfg = (($t -ieq $expectedTarget) -or ($userVal -ieq $configAccount))
        }
        $metaList.Add([pscustomobject]@{
            HasUserName          = $hasUser
            HasPassword          = $hasSecret
            MatchesConfigAccount = $matchesCfg
        }) | Out-Null
        $userVal = $null
    }

    $selection = Resolve-ColawCredentialSelection -Entries $metaList.ToArray() -ConfigAccount $configAccount
    return [pscustomobject]@{
        Selection = $selection
        Targets   = $targets
    }
}

function Get-ElementRuntimeIdKey {
    param(
        [AllowNull()]
        [System.Windows.Automation.AutomationElement]$Element
    )

    if ($null -eq $Element) { return '' }
    try {
        $rid = $Element.GetRuntimeId()
        if ($null -eq $rid) { return '' }
        return ($rid -join '.')
    }
    catch {
        return ''
    }
}

function Test-IsAppShellDocument {
    param(
        [AllowNull()]
        [string]$DocumentUri,
        [int]$AncestorDocDepth = 0
    )

    if ($AncestorDocDepth -gt 0) {
        return $false
    }
    if ([string]::IsNullOrWhiteSpace($DocumentUri)) {
        return $true
    }
    $u = $DocumentUri.Trim()
    if ($u -match '^app://') {
        return $true
    }
    if ($u -match '^https://(claude\.ai|chatgpt\.com)(/|$)') {
        return $true
    }
    return $false
}

function Get-EmbeddedWebDocumentRuntimeIds {
    param(
        [Parameter(Mandatory = $true)]
        [System.Windows.Automation.AutomationElement]$WindowElement
    )

    $docCond = New-Object System.Windows.Automation.PropertyCondition(
        [System.Windows.Automation.AutomationElement]::ControlTypeProperty,
        [System.Windows.Automation.ControlType]::Document
    )
    $docs = $WindowElement.FindAll([System.Windows.Automation.TreeScope]::Descendants, $docCond)
    $allDocMap = @{}
    foreach ($d in $docs) {
        $dk = Get-ElementRuntimeIdKey -Element $d
        if (-not [string]::IsNullOrEmpty($dk)) {
            $allDocMap[$dk] = $true
        }
    }

    $walker = [System.Windows.Automation.TreeWalker]::RawViewWalker
    $keys = New-Object System.Collections.Generic.HashSet[string]
    $shellDocs = New-Object System.Collections.Generic.List[object]
    foreach ($d in $docs) {
        $k = Get-ElementRuntimeIdKey -Element $d
        if ([string]::IsNullOrEmpty($k)) { continue }

        $ancDepth = 0
        $cur = $null
        try { $cur = $walker.GetParent($d) } catch { $cur = $null }
        for ($i = 0; $i -lt 48; $i++) {
            if ($null -eq $cur) { break }
            $ck = Get-ElementRuntimeIdKey -Element $cur
            if ((-not [string]::IsNullOrEmpty($ck)) -and $allDocMap.ContainsKey($ck)) {
                $ancDepth++
            }
            try { $cur = $walker.GetParent($cur) } catch { break }
        }

        $uriVal = ''
        $vp = $null
        try {
            if ($d.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern, [ref]$vp)) {
                $uriVal = [string]$vp.Current.Value
            }
        }
        catch {
            $uriVal = ''
        }

        if (Test-IsAppShellDocument -DocumentUri $uriVal -AncestorDocDepth $ancDepth) {
            if ($ancDepth -eq 0) {
                $shellDocs.Add([pscustomobject]@{
                    Element          = $d
                    Uri              = $uriVal
                    AncestorDocDepth = $ancDepth
                }) | Out-Null
            }
        }
        else {
            [void]$keys.Add($k)
        }
    }
    return [pscustomobject]@{
        Documents      = $docs
        Keys           = $keys
        ShellDocuments = $shellDocs.ToArray()
    }
}

function Test-ElementInsideAnyDocument {
    param(
        [Parameter(Mandatory = $true)]
        [System.Windows.Automation.AutomationElement]$Element,
        [Parameter(Mandatory = $true)]
        [AllowEmptyCollection()]
        [System.Collections.Generic.HashSet[string]]$DocumentKeys
    )

    $walker = [System.Windows.Automation.TreeWalker]::RawViewWalker
    $cur = $Element
    for ($depth = 0; $depth -lt 48; $depth++) {
        if ($null -eq $cur) { return $false }
        $k = Get-ElementRuntimeIdKey -Element $cur
        if ((-not [string]::IsNullOrEmpty($k)) -and $DocumentKeys.Contains($k)) {
            return $true
        }
        try {
            $cur = $walker.GetParent($cur)
        }
        catch {
            return $false
        }
    }
    return $false
}

function Test-ElementInsideDocument {
    param(
        [Parameter(Mandatory = $true)]
        [System.Windows.Automation.AutomationElement]$Element,
        [Parameter(Mandatory = $true)]
        [int[]]$DocumentRuntimeId
    )

    $walker = [System.Windows.Automation.TreeWalker]::RawViewWalker
    $cur = $Element
    $docKey = ($DocumentRuntimeId -join '.')
    for ($depth = 0; $depth -lt 48; $depth++) {
        if ($null -eq $cur) { return $false }
        $rid = $cur.GetRuntimeId()
        if (($null -ne $rid) -and (($rid -join '.') -eq $docKey)) {
            return $true
        }
        try {
            $cur = $walker.GetParent($cur)
        }
        catch {
            return $false
        }
    }
    return $false
}

function Test-ElementVisibleAndEnabled {
    param(
        [Parameter(Mandatory = $true)]
        [System.Windows.Automation.AutomationElement]$Element
    )

    $enabled = [bool]$Element.Current.IsEnabled
    $offscreen = [bool]$Element.Current.IsOffscreen
    $rect = $Element.Current.BoundingRectangle
    $hasSize = ($rect.Width -gt 0) -and ($rect.Height -gt 0)
    return ($enabled -and (-not $offscreen) -and $hasSize)
}

function Invoke-ScrollIntoView {
    param(
        [Parameter(Mandatory = $true)]
        [System.Windows.Automation.AutomationElement]$Element
    )

    try {
        $pat = $null
        if ($Element.TryGetCurrentPattern([System.Windows.Automation.ScrollItemPattern]::Pattern, [ref]$pat)) {
            $pat.ScrollIntoView()
            Start-Sleep -Milliseconds 150
        }
    }
    catch {
        # Best effort only; visibility is strictly re-checked afterward.
    }
}

function Test-ValuePatternWritable {
    param(
        [Parameter(Mandatory = $true)]
        [System.Windows.Automation.AutomationElement]$Element
    )

    try {
        $pat = $null
        if ($Element.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern, [ref]$pat)) {
            return (-not [bool]$pat.Current.IsReadOnly)
        }
    }
    catch {
        return $false
    }
    return $false
}

function Test-InvokePatternSupported {
    param(
        [Parameter(Mandatory = $true)]
        [System.Windows.Automation.AutomationElement]$Element
    )

    try {
        $pat = $null
        return [bool]$Element.TryGetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern, [ref]$pat)
    }
    catch {
        return $false
    }
}

function Get-ElementSelectionMetadata {
    param(
        [Parameter(Mandatory = $true)]
        [System.Windows.Automation.AutomationElement]$Element
    )

    $isSelected = $false
    $toggleState = ''
    $ariaProps = ''

    try {
        $selPat = $null
        if ($Element.TryGetCurrentPattern([System.Windows.Automation.SelectionItemPattern]::Pattern, [ref]$selPat)) {
            $isSelected = [bool]$selPat.Current.IsSelected
        }
    }
    catch { $isSelected = $false }

    try {
        $togPat = $null
        if ($Element.TryGetCurrentPattern([System.Windows.Automation.TogglePattern]::Pattern, [ref]$togPat)) {
            $toggleState = [string]$togPat.Current.ToggleState
        }
    }
    catch { $toggleState = '' }

    try {
        $ariaObj = $Element.GetCurrentPropertyValue([System.Windows.Automation.AutomationElement]::AriaPropertiesProperty, $true)
        if ($ariaObj -ne [System.Windows.Automation.AutomationElement]::NotSupported) {
            $ariaProps = [string]$ariaObj
        }
    }
    catch { $ariaProps = '' }

    return [pscustomobject]@{
        IsSelected     = $isSelected
        ToggleState    = $toggleState
        AriaProperties = $ariaProps
    }
}

function Get-DocumentBodyText {
    param(
        [Parameter(Mandatory = $true)]
        [System.Windows.Automation.AutomationElement]$Document
    )

    try {
        $pat = $null
        if ($Document.TryGetCurrentPattern([System.Windows.Automation.TextPattern]::Pattern, [ref]$pat)) {
            return [string]$pat.DocumentRange.GetText(65536)
        }
    }
    catch {
        return ''
    }
    return ''
}

function Test-ApprovalPromptInWindow {
    param(
        [Parameter(Mandatory = $true)]
        [System.Windows.Automation.AutomationElement]$WindowElement,
        [Parameter(Mandatory = $true)]
        [AllowEmptyCollection()]
        [System.Collections.Generic.HashSet[string]]$WebDocumentKeys
    )

    $btnCond = New-Object System.Windows.Automation.PropertyCondition(
        [System.Windows.Automation.AutomationElement]::ControlTypeProperty,
        [System.Windows.Automation.ControlType]::Button
    )
    $btns = $WindowElement.FindAll([System.Windows.Automation.TreeScope]::Descendants, $btnCond)
    foreach ($b in $btns) {
        if ([bool]$b.Current.IsOffscreen) { continue }
        $nm = ([string]$b.Current.Name).Trim()
        if ($script:ApprovalButtonNames -contains $nm) {
            if (-not (Test-ElementInsideAnyDocument -Element $b -DocumentKeys $WebDocumentKeys)) {
                return $true
            }
        }
    }
    return $false
}

function Find-TrustedAddressBarOutsideDoc {
    param(
        [Parameter(Mandatory = $true)]
        [System.Windows.Automation.AutomationElement]$WindowElement,
        [Parameter(Mandatory = $true)]
        [System.Windows.Automation.AutomationElement]$DocumentElement,
        [Parameter(Mandatory = $true)]
        [AllowEmptyCollection()]
        [System.Collections.Generic.HashSet[string]]$WebDocumentKeys,
        [Parameter(Mandatory = $true)]
        [string]$DocumentHost,
        [Parameter(Mandatory = $true)]
        [ValidateSet('claude', 'chatgpt')]
        [string]$App
    )

    $docRect = $DocumentElement.Current.BoundingRectangle
    $tbCond = New-Object System.Windows.Automation.PropertyCondition(
        [System.Windows.Automation.AutomationElement]::ControlTypeProperty,
        [System.Windows.Automation.ControlType]::ToolBar
    )
    $cbCond = New-Object System.Windows.Automation.PropertyCondition(
        [System.Windows.Automation.AutomationElement]::ControlTypeProperty,
        [System.Windows.Automation.ControlType]::ComboBox
    )
    $edCond = New-Object System.Windows.Automation.PropertyCondition(
        [System.Windows.Automation.AutomationElement]::ControlTypeProperty,
        [System.Windows.Automation.ControlType]::Edit
    )
    $btnCond = New-Object System.Windows.Automation.PropertyCondition(
        [System.Windows.Automation.AutomationElement]::ControlTypeProperty,
        [System.Windows.Automation.ControlType]::Button
    )
    $inputOrCond = New-Object System.Windows.Automation.OrCondition($cbCond, $edCond)

    # Phase 1: structural filtering ONLY — never read arbitrary Edit/ComboBox values.
    $toolbars = $WindowElement.FindAll([System.Windows.Automation.TreeScope]::Descendants, $tbCond)
    $structuralCandidates = New-Object System.Collections.Generic.List[object]
    $seenKeys = New-Object System.Collections.Generic.HashSet[string]

    foreach ($tb in $toolbars) {
        if ([bool]$tb.Current.IsOffscreen) { continue }
        if (Test-ElementInsideAnyDocument -Element $tb -DocumentKeys $WebDocumentKeys) { continue }

        $tbBtns = $tb.FindAll([System.Windows.Automation.TreeScope]::Descendants, $btnCond)
        $hasNav = $false
        foreach ($btn in $tbBtns) {
            if ([bool]$btn.Current.IsOffscreen) { continue }
            $bName = ([string]$btn.Current.Name).Trim()
            if ($bName -match $script:BrowserNavButtonPattern) {
                $hasNav = $true
                break
            }
        }

        $inputs = $tb.FindAll([System.Windows.Automation.TreeScope]::Descendants, $inputOrCond)
        foreach ($inp in $inputs) {
            $k = Get-ElementRuntimeIdKey -Element $inp
            if ((-not [string]::IsNullOrEmpty($k)) -and $seenKeys.Contains($k)) { continue }

            $ctName = $inp.Current.ControlType.ProgrammaticName -replace '^ControlType\.', ''
            $supportsVp = $false
            $vpTmp = $null
            try {
                $supportsVp = [bool]$inp.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern, [ref]$vpTmp)
            }
            catch {
                $supportsVp = $false
            }
            $insideAny = Test-ElementInsideAnyDocument -Element $inp -DocumentKeys $WebDocumentKeys

            $candCheck = Test-AddressBarControlCandidate `
                -App $App `
                -ControlType $ctName `
                -Name ([string]$inp.Current.Name) `
                -AutomationId ([string]$inp.Current.AutomationId) `
                -ClassName ([string]$inp.Current.ClassName) `
                -IsEnabled ([bool]$inp.Current.IsEnabled) `
                -IsOffscreen ([bool]$inp.Current.IsOffscreen) `
                -IsPassword ([bool]$inp.Current.IsPassword) `
                -InsideWebDocument $insideAny `
                -HasToolbarOutsideDoc $true `
                -ToolbarHasBrowserNav $hasNav `
                -SupportsValuePattern $supportsVp `
                -Rect $inp.Current.BoundingRectangle `
                -DocRect $docRect

            if ($candCheck.Valid) {
                if (-not [string]::IsNullOrEmpty($k)) { [void]$seenKeys.Add($k) }
                $structuralCandidates.Add($inp) | Out-Null
            }
        }
    }

    if ($App -eq 'chatgpt') {
        $allComboBoxes = $WindowElement.FindAll([System.Windows.Automation.TreeScope]::Descendants, $cbCond)
        foreach ($cb in $allComboBoxes) {
            if ([bool]$cb.Current.IsOffscreen) { continue }
            $k = Get-ElementRuntimeIdKey -Element $cb
            if ((-not [string]::IsNullOrEmpty($k)) -and $seenKeys.Contains($k)) { continue }

            $insideAny = Test-ElementInsideAnyDocument -Element $cb -DocumentKeys $WebDocumentKeys
            if ($insideAny) { continue }

            $supportsVp = $false
            $vpTmp = $null
            try {
                $supportsVp = [bool]$cb.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern, [ref]$vpTmp)
            }
            catch {
                $supportsVp = $false
            }

            $candCheck = Test-AddressBarControlCandidate `
                -App 'chatgpt' `
                -ControlType 'ComboBox' `
                -Name ([string]$cb.Current.Name) `
                -AutomationId ([string]$cb.Current.AutomationId) `
                -ClassName ([string]$cb.Current.ClassName) `
                -IsEnabled ([bool]$cb.Current.IsEnabled) `
                -IsOffscreen ([bool]$cb.Current.IsOffscreen) `
                -IsPassword ([bool]$cb.Current.IsPassword) `
                -InsideWebDocument $false `
                -HasToolbarOutsideDoc $false `
                -ToolbarHasBrowserNav $false `
                -SupportsValuePattern $supportsVp `
                -Rect $cb.Current.BoundingRectangle `
                -DocRect $docRect

            if ($candCheck.Valid) {
                if (-not [string]::IsNullOrEmpty($k)) { [void]$seenKeys.Add($k) }
                $structuralCandidates.Add($cb) | Out-Null
            }
        }
    }

    # Phase 2: require exactly 1 structural candidate before reading ValuePattern.Current.Value.
    if ($structuralCandidates.Count -ne 1) {
        return [pscustomobject]@{
            Found           = ($structuralCandidates.Count -gt 0)
            CandidateCount  = $structuralCandidates.Count
            OutsideDocument = ($structuralCandidates.Count -gt 0)
            MatchesDocument = $false
            Element         = $null
            RuntimeIdKey    = ''
        }
    }

    $addrEl = $structuralCandidates[0]
    $vp = $null
    if (-not $addrEl.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern, [ref]$vp)) {
        return [pscustomobject]@{
            Found           = $true
            CandidateCount  = 1
            OutsideDocument = $true
            MatchesDocument = $false
            Element         = $null
            RuntimeIdKey    = ''
        }
    }

    $addrText = [string]$vp.Current.Value
    $addrCheck = Test-TrustedColawAddressBarText -AddressText $addrText -DocumentHost $DocumentHost -App $App
    return [pscustomobject]@{
        Found           = $true
        CandidateCount  = 1
        OutsideDocument = $true
        MatchesDocument = [bool]$addrCheck.Valid
        Element         = $addrEl
        RuntimeIdKey    = (Get-ElementRuntimeIdKey -Element $addrEl)
    }
}

function Get-ColawDocumentSignals {
    param(
        [Parameter(Mandatory = $true)]
        [System.Windows.Automation.AutomationElement]$DocumentElement,
        [AllowNull()]
        [string]$DocumentUri = ''
    )

    $docText = Get-DocumentBodyText -Document $DocumentElement
    $editCond = New-Object System.Windows.Automation.PropertyCondition(
        [System.Windows.Automation.AutomationElement]::ControlTypeProperty,
        [System.Windows.Automation.ControlType]::Edit
    )
    $btnCond = New-Object System.Windows.Automation.PropertyCondition(
        [System.Windows.Automation.AutomationElement]::ControlTypeProperty,
        [System.Windows.Automation.ControlType]::Button
    )
    $edits = $DocumentElement.FindAll([System.Windows.Automation.TreeScope]::Descendants, $editCond)
    $btns = $DocumentElement.FindAll([System.Windows.Automation.TreeScope]::Descendants, $btnCond)

    $idEls = New-Object System.Collections.Generic.List[object]
    $pwdEls = New-Object System.Collections.Generic.List[object]
    $allPwdCount = 0
    $captchaVisible = $false

    foreach ($e in $edits) {
        $aid = [string]$e.Current.AutomationId
        $isPwd = [bool]$e.Current.IsPassword
        if ($isPwd) { $allPwdCount++ }
        if ($aid -eq 'id') { $idEls.Add($e) | Out-Null }
        if ($aid -eq 'pwd') { $pwdEls.Add($e) | Out-Null }
        if ($aid -eq 'colawCaptchaAnswer') {
            $r = $e.Current.BoundingRectangle
            if ((-not [bool]$e.Current.IsOffscreen) -and ($r.Width -gt 0) -and ($r.Height -gt 0)) {
                $captchaVisible = $true
            }
        }
    }

    $loginBtnEls = New-Object System.Collections.Generic.List[object]
    $otpBtnFound = $false
    foreach ($b in $btns) {
        $aid = [string]$b.Current.AutomationId
        $cls = [string]$b.Current.ClassName
        $name = ([string]$b.Current.Name).Trim()
        if (($aid -eq 'loginBtn') -or (($cls -match 'btn-primary') -and ($name -match '^(LOGIN|로그인)$'))) {
            $loginBtnEls.Add($b) | Out-Null
        }
        if (($aid -eq 'auth_btn') -or ($aid -eq 'cancel_btn')) {
            $otpBtnFound = $true
        }
    }

    $pwdPresent = (($pwdEls.Count -gt 0) -or ($allPwdCount -gt 0))
    $loginRequiredBanner = ($docText -match '로그인\s*후\s*이용하실\s*수\s*있습니다')
    $otpVisible = ($docText -match '인증번호') -or $otpBtnFound
    $dupVisible = ($docText -match '(중복\s*로그인|중복\s*접속|다른\s*기기에서\s*로그인|기존\s*세션)')
    $rejectedFound = ($docText -match '(비밀번호가\s*일치하지|아이디\s*또는\s*비밀번호|로그인에\s*실패|계정이\s*잠겼|이용이\s*제한|일치하는\s*회원|존재하지\s*않는\s*아이디|비밀번호\s*오류|비밀번호를\s*확인)')
    $authMenuDetected = Test-ColawAuthenticatedText -DocumentText $docText
    $sessionExpired = Test-ColawSessionExpiredSignal -DocumentUri $DocumentUri -DocumentText $docText -DuplicateVisible $dupVisible -AuthMenuDetected $authMenuDetected -PwdPresent $pwdPresent
    $alertDialogDetected = $false
    try {
        $dlgCond = New-Object System.Windows.Automation.PropertyCondition(
            [System.Windows.Automation.AutomationElement]::ControlTypeProperty,
            [System.Windows.Automation.ControlType]::Window
        )
        $childWins = $DocumentElement.FindAll([System.Windows.Automation.TreeScope]::Descendants, $dlgCond)
        if (($null -ne $childWins) -and ($childWins.Count -gt 0)) {
            foreach ($cw in $childWins) {
                $cwName = [string]$cw.Current.Name
                if ($cwName -match '(거절|실패|오류|잠겼|일치하지|제한)') {
                    $alertDialogDetected = $true
                    break
                }
            }
        }
    }
    catch {
        $alertDialogDetected = $false
    }

    return [pscustomobject]@{
        IdElements          = $idEls.ToArray()
        PwdElements         = $pwdEls.ToArray()
        TotalPasswordCount  = $allPwdCount
        LoginButtonElements = $loginBtnEls.ToArray()
        PwdPresent          = $pwdPresent
        LoginRequiredBanner = $loginRequiredBanner
        CaptchaVisible      = $captchaVisible
        OtpVisible          = $otpVisible
        DuplicateVisible    = $dupVisible
        SessionExpired      = $sessionExpired
        RejectedFound       = $rejectedFound
        AuthMenuDetected    = $authMenuDetected
        AlertDialogDetected = $alertDialogDetected
    }
}

function Get-ColawLoginContextSnapshot {
    param(
        [Parameter(Mandatory = $true)]
        [ValidateSet('claude', 'chatgpt')]
        [string]$App,
        [switch]$AllowScroll,
        [switch]$IncludeHandles
    )

    Initialize-ColawLoginRuntime

    $snap = @{
        DesktopLocked             = $false
        AppRunning                = $false
        GenuineAppProcess         = $false
        WindowForeground          = $false
        TabSelected               = $false
        ApprovalPromptDetected    = $false
        AlreadyLoggedIn           = $false
        ColawDocumentCount        = 0
        DocumentVisible           = $false
        PanelConnected            = $false
        DocumentUriValid          = $false
        AddressBarCandidateCount  = 0
        AddressBarFound           = $false
        AddressBarOutsideDocument = $false
        AddressBarMatchesDocument = $false
        CaptchaVisible            = $false
        OtpVisible                = $false
        DuplicateSessionVisible   = $false
        SessionExpired            = $false
        LoginRequiredBanner       = $false
        PreAlertVisible           = $false
        ControlsInDocumentViewport = $false
        IdCount                   = 0
        PwdCount                  = 0
        TotalPasswordFieldCount   = 0
        LoginButtonCount          = 0
        FieldsSameDocument        = $false
        IdNotPassword             = $false
        PwdIsPassword             = $false
        IdEnabled                 = $false
        IdVisible                 = $false
        IdWritable                = $false
        PwdEnabled                = $false
        PwdVisible                = $false
        PwdWritable               = $false
        ButtonEnabled             = $false
        ButtonVisible             = $false
        ButtonInvokable           = $false
    }

    $handles = [pscustomobject]@{
        WindowHandle     = [IntPtr]::Zero
        WindowElement    = $null
        ProcessId        = 0
        Document         = $null
        DocumentHost     = ''
        AddressBar       = $null
        AddressBarRidKey = ''
        IdElement        = $null
        IdRidKey         = ''
        PwdElement       = $null
        PwdRidKey        = ''
        LoginButton      = $null
        ButtonRidKey     = ''
    }

    $logonUi = @(Get-Process -Name 'LogonUI' -ErrorAction SilentlyContinue)
    if ($logonUi.Count -gt 0) {
        $snap.DesktopLocked = $true
        return [pscustomobject]@{ Snapshot = $snap; Handles = $handles }
    }

    $procName = if ($App -eq 'claude') { 'Claude' } else { 'ChatGPT' }
    $procs = @(Get-Process -Name $procName -ErrorAction SilentlyContinue)
    if ($procs.Count -eq 0) {
        return [pscustomobject]@{ Snapshot = $snap; Handles = $handles }
    }
    $snap.AppRunning = $true

    $targetProc = $null
    foreach ($p in $procs) {
        if ($p.MainWindowHandle -ne [IntPtr]::Zero) {
            $visible = [ColawLoginNative]::IsWindowVisible($p.MainWindowHandle)
            $iconic = [ColawLoginNative]::IsIconic($p.MainWindowHandle)
            if ($visible -or $iconic) {
                $targetProc = $p
                break
            }
        }
    }
    if ($null -eq $targetProc) {
        return [pscustomobject]@{ Snapshot = $snap; Handles = $handles }
    }

    $exePath = ''
    try { $exePath = [string]$targetProc.Path } catch { $exePath = '' }
    $sigStatus = ''
    $signerSubject = ''
    if (-not [string]::IsNullOrWhiteSpace($exePath)) {
        try {
            $sig = Get-AuthenticodeSignature -LiteralPath $exePath
            $sigStatus = [string]$sig.Status
            if ($null -ne $sig.SignerCertificate) {
                $signerSubject = [string]$sig.SignerCertificate.Subject
            }
        }
        catch {
            $sigStatus = 'Error'
        }
    }

    $binCheck = Test-GenuineAppBinary -App $App -ProcessName $targetProc.ProcessName -ExecutablePath $exePath -SignatureStatus $sigStatus -SignerSubject $signerSubject
    $snap.GenuineAppProcess = [bool]$binCheck.Valid
    if (-not $binCheck.Valid) {
        return [pscustomobject]@{ Snapshot = $snap; Handles = $handles }
    }

    $handles.WindowHandle = $targetProc.MainWindowHandle
    $handles.ProcessId = [int]$targetProc.Id

    $fgHwnd = [ColawLoginNative]::GetForegroundWindow()
    $snap.WindowForeground = ($fgHwnd -eq $targetProc.MainWindowHandle)

    $winElem = [System.Windows.Automation.AutomationElement]::FromHandle($targetProc.MainWindowHandle)
    if ($null -eq $winElem) {
        return [pscustomobject]@{ Snapshot = $snap; Handles = $handles }
    }
    $handles.WindowElement = $winElem

    $webDocs = Get-EmbeddedWebDocumentRuntimeIds -WindowElement $winElem

    # Verify selected tab/mode strictly from app chrome controls outside any web Document.
    $btnCond = New-Object System.Windows.Automation.PropertyCondition(
        [System.Windows.Automation.AutomationElement]::ControlTypeProperty,
        [System.Windows.Automation.ControlType]::Button
    )
    $tabCond = New-Object System.Windows.Automation.PropertyCondition(
        [System.Windows.Automation.AutomationElement]::ControlTypeProperty,
        [System.Windows.Automation.ControlType]::TabItem
    )
    $radioCond = New-Object System.Windows.Automation.PropertyCondition(
        [System.Windows.Automation.AutomationElement]::ControlTypeProperty,
        [System.Windows.Automation.ControlType]::RadioButton
    )
    $chromeOr = New-Object System.Windows.Automation.OrCondition(@($btnCond, $tabCond, $radioCond))
    $controls = $winElem.FindAll([System.Windows.Automation.TreeScope]::Descendants, $chromeOr)

    $modeCandidates = New-Object System.Collections.Generic.List[object]
    $approvalFound = $false

    foreach ($c in $controls) {
        if ([bool]$c.Current.IsOffscreen) { continue }
        $insideWeb = Test-ElementInsideAnyDocument -Element $c -DocumentKeys $webDocs.Keys
        if ($insideWeb) { continue }

        $nm = ([string]$c.Current.Name).Trim()
        if ($script:ApprovalButtonNames -contains $nm) {
            $approvalFound = $true
        }

        $isRelevant = $false
        if ($App -eq 'claude') {
            $isRelevant = ($nm -match '^(Code|코드|Chat|채팅|Cowork|코워크)$')
        }
        else {
            $isRelevant = ($nm -match '(?i)(Codex|현재\s*모드\s*:|current\s*mode\s*:)')
        }

        if ($isRelevant) {
            $selMeta = Get-ElementSelectionMetadata -Element $c
            $ctName = $c.Current.ControlType.ProgrammaticName -replace '^ControlType\.', ''
            $modeCandidates.Add([pscustomobject]@{
                Name              = $nm
                ControlType       = $ctName
                IsEnabled         = [bool]$c.Current.IsEnabled
                IsOffscreen       = [bool]$c.Current.IsOffscreen
                InsideWebDocument = $false
                IsSelected        = $selMeta.IsSelected
                ToggleState       = $selMeta.ToggleState
                AriaProperties    = $selMeta.AriaProperties
            }) | Out-Null
        }
    }

    $modeResult = Resolve-AppModeSelection -App $App -Candidates $modeCandidates.ToArray()
    $tabSelected = [bool]$modeResult.Ok
    if ((-not $tabSelected) -and ($App -eq 'claude') -and ($modeCandidates.Count -eq 0)) {
        if ($webDocs.ShellDocuments.Count -eq 1) {
            $sh = $webDocs.ShellDocuments[0]
            $shCheck = Test-ClaudeShellDocumentMode `
                -DocumentName ([string]$sh.Element.Current.Name) `
                -DocumentUri ([string]$sh.Uri) `
                -AutomationId ([string]$sh.Element.Current.AutomationId) `
                -AncestorDocDepth ([int]$sh.AncestorDocDepth) `
                -IsEnabled ([bool]$sh.Element.Current.IsEnabled) `
                -IsOffscreen ([bool]$sh.Element.Current.IsOffscreen)
            $tabSelected = [bool]$shCheck.Valid
        }
    }
    $snap.TabSelected = $tabSelected
    $snap.ApprovalPromptDetected = $approvalFound

    # Locate active visible colaw.co.kr Document elements inside the app window.
    $colawDocs = New-Object System.Collections.Generic.List[object]
    $colawUris = New-Object System.Collections.Generic.List[object]
    $colawRawUris = New-Object System.Collections.Generic.List[string]
    $pwdCondScan = New-Object System.Windows.Automation.PropertyCondition(
        [System.Windows.Automation.AutomationElement]::IsPasswordProperty,
        $true
    )

    foreach ($d in $webDocs.Documents) {
        $vp = $null
        if (-not $d.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern, [ref]$vp)) { continue }
        $uriVal = [string]$vp.Current.Value
        if ($uriVal -match 'colaw\.co\.kr') {
            if (Test-IsColawNotifyPopupUri -UriText $uriVal) {
                $popupPwd = $null
                try { $popupPwd = $d.FindFirst([System.Windows.Automation.TreeScope]::Descendants, $pwdCondScan) } catch { $popupPwd = $null }
                if ($null -eq $popupPwd) {
                    continue
                }
            }
            $colawDocs.Add($d) | Out-Null
            $colawUris.Add((Test-TrustedColawHttpsUri -UriText $uriVal)) | Out-Null
            $colawRawUris.Add($uriVal) | Out-Null
        }
    }

    $snap.ColawDocumentCount = $colawDocs.Count
    if ($colawDocs.Count -ne 1) {
        return [pscustomobject]@{ Snapshot = $snap; Handles = $handles }
    }

    $doc = $colawDocs[0]
    $uriCheck = $colawUris[0]
    $docUriVal = [string]$colawRawUris[0]
    $handles.Document = $doc
    $handles.DocumentHost = $uriCheck.Host

    $docRect = $doc.Current.BoundingRectangle
    $winRect = $winElem.Current.BoundingRectangle
    $docGeom = Test-DocumentPanelGeometry -DocRect $docRect -WindowRect $winRect
    $snap.DocumentVisible = ((-not [bool]$doc.Current.IsOffscreen) -and [bool]$docGeom.DocumentVisible)
    $snap.PanelConnected = [bool]$docGeom.PanelConnected
    $snap.DocumentUriValid = [bool]$uriCheck.Valid
    if ((-not $snap.DocumentVisible) -or (-not $snap.PanelConnected) -or (-not $uriCheck.Valid)) {
        return [pscustomobject]@{ Snapshot = $snap; Handles = $handles }
    }

    $addrCheck = Find-TrustedAddressBarOutsideDoc `
        -WindowElement $winElem `
        -DocumentElement $doc `
        -WebDocumentKeys $webDocs.Keys `
        -DocumentHost $uriCheck.Host `
        -App $App
    $snap.AddressBarCandidateCount = [int]$addrCheck.CandidateCount
    $snap.AddressBarFound = [bool]$addrCheck.Found
    $snap.AddressBarOutsideDocument = [bool]$addrCheck.OutsideDocument
    $snap.AddressBarMatchesDocument = [bool]$addrCheck.MatchesDocument
    $handles.AddressBar = $addrCheck.Element
    $handles.AddressBarRidKey = $addrCheck.RuntimeIdKey

    $signals = Get-ColawDocumentSignals -DocumentElement $doc -DocumentUri $docUriVal
    $snap.IdCount = $signals.IdElements.Count
    $snap.PwdCount = $signals.PwdElements.Count
    $snap.TotalPasswordFieldCount = $signals.TotalPasswordCount
    $snap.LoginButtonCount = $signals.LoginButtonElements.Count
    $snap.CaptchaVisible = [bool]$signals.CaptchaVisible
    $snap.OtpVisible = [bool]$signals.OtpVisible
    $snap.DuplicateSessionVisible = [bool]$signals.DuplicateVisible
    $snap.SessionExpired = [bool]$signals.SessionExpired
    $snap.LoginRequiredBanner = [bool]$signals.LoginRequiredBanner
    $snap.PreAlertVisible = [bool]$signals.RejectedFound

    $addrTrusted = (
        ($snap.AddressBarCandidateCount -eq 1) -and
        [bool]$snap.AddressBarFound -and
        [bool]$snap.AddressBarOutsideDocument -and
        [bool]$snap.AddressBarMatchesDocument
    )
    if ($addrTrusted -and
        (-not $signals.PwdPresent) -and
        (-not $snap.CaptchaVisible) -and
        (-not $snap.OtpVisible) -and
        (-not $snap.DuplicateSessionVisible) -and
        (-not $snap.SessionExpired) -and
        (-not $snap.PreAlertVisible) -and
        (-not $snap.LoginRequiredBanner) -and
        $signals.AuthMenuDetected) {
        $snap.AlreadyLoggedIn = $true
        return [pscustomobject]@{ Snapshot = $snap; Handles = $handles }
    }

    if (($signals.IdElements.Count -eq 1) -and ($signals.PwdElements.Count -eq 1) -and ($signals.LoginButtonElements.Count -eq 1)) {
        $idEl = $signals.IdElements[0]
        $pwdEl = $signals.PwdElements[0]
        $btnEl = $signals.LoginButtonElements[0]
        $docRid = $doc.GetRuntimeId()

        $sameDoc = (Test-ElementInsideDocument -Element $idEl -DocumentRuntimeId $docRid) -and
                   (Test-ElementInsideDocument -Element $pwdEl -DocumentRuntimeId $docRid) -and
                   (Test-ElementInsideDocument -Element $btnEl -DocumentRuntimeId $docRid)
        $snap.FieldsSameDocument = $sameDoc
        $snap.IdNotPassword = (-not [bool]$idEl.Current.IsPassword)
        $snap.PwdIsPassword = [bool]$pwdEl.Current.IsPassword

        if ($AllowScroll) {
            if ([bool]$idEl.Current.IsOffscreen) { Invoke-ScrollIntoView -Element $idEl }
            if ([bool]$pwdEl.Current.IsOffscreen) { Invoke-ScrollIntoView -Element $pwdEl }
            if ([bool]$btnEl.Current.IsOffscreen) { Invoke-ScrollIntoView -Element $btnEl }
        }

        $fullGeom = Test-DocumentPanelGeometry `
            -DocRect $doc.Current.BoundingRectangle `
            -WindowRect $winElem.Current.BoundingRectangle `
            -IdRect $idEl.Current.BoundingRectangle `
            -PwdRect $pwdEl.Current.BoundingRectangle `
            -BtnRect $btnEl.Current.BoundingRectangle
        $snap.ControlsInDocumentViewport = [bool]$fullGeom.ControlsInViewport

        $snap.IdEnabled = [bool]$idEl.Current.IsEnabled
        $snap.IdVisible = (Test-ElementVisibleAndEnabled -Element $idEl)
        $snap.IdWritable = (Test-ValuePatternWritable -Element $idEl)
        $snap.PwdEnabled = [bool]$pwdEl.Current.IsEnabled
        $snap.PwdVisible = (Test-ElementVisibleAndEnabled -Element $pwdEl)
        $snap.PwdWritable = (Test-ValuePatternWritable -Element $pwdEl)
        $snap.ButtonEnabled = [bool]$btnEl.Current.IsEnabled
        $snap.ButtonVisible = (Test-ElementVisibleAndEnabled -Element $btnEl)
        $snap.ButtonInvokable = (Test-InvokePatternSupported -Element $btnEl)

        if ($IncludeHandles) {
            $handles.IdElement = $idEl
            $handles.IdRidKey = (Get-ElementRuntimeIdKey -Element $idEl)
            $handles.PwdElement = $pwdEl
            $handles.PwdRidKey = (Get-ElementRuntimeIdKey -Element $pwdEl)
            $handles.LoginButton = $btnEl
            $handles.ButtonRidKey = (Get-ElementRuntimeIdKey -Element $btnEl)
        }
    }

    return [pscustomobject]@{ Snapshot = $snap; Handles = $handles }
}

function Invoke-LiveColawRecheck {
    param(
        [Parameter(Mandatory = $true)]
        [ValidateSet('claude', 'chatgpt')]
        [string]$App,
        [Parameter(Mandatory = $true)]
        [ValidateSet('pre_fill', 'pre_submit')]
        [string]$Phase,
        [Parameter(Mandatory = $true)]
        [pscustomobject]$Handles
    )

    $reSnap = @{
        WindowForeground           = $false
        NoApprovalPrompt           = $false
        DocumentUriValid           = $false
        DocumentHostUnchanged      = $false
        AddressBarSameElement      = $false
        AddressBarOutsideDocument  = $false
        AddressBarHostUnchanged    = $false
        TargetControlsSameElements = $false
        TargetControlsReady        = $false
    }

    try {
        $fgNow = [ColawLoginNative]::GetForegroundWindow()
        $reSnap.WindowForeground = ($fgNow -eq $Handles.WindowHandle)

        $webDocs = Get-EmbeddedWebDocumentRuntimeIds -WindowElement $Handles.WindowElement
        $reSnap.NoApprovalPrompt = (-not (Test-ApprovalPromptInWindow -WindowElement $Handles.WindowElement -WebDocumentKeys $webDocs.Keys))

        $docVp = $null
        if ($Handles.Document.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern, [ref]$docVp)) {
            $uriNow = Test-TrustedColawHttpsUri -UriText ([string]$docVp.Current.Value)
            $reSnap.DocumentUriValid = [bool]$uriNow.Valid
            $reSnap.DocumentHostUnchanged = ($uriNow.Valid -and ($uriNow.Host -eq $Handles.DocumentHost))
        }

        if ($null -ne $Handles.AddressBar) {
            $addrRidNow = Get-ElementRuntimeIdKey -Element $Handles.AddressBar
            $reSnap.AddressBarSameElement = ((-not [string]::IsNullOrEmpty($Handles.AddressBarRidKey)) -and ($addrRidNow -eq $Handles.AddressBarRidKey))
            $reSnap.AddressBarOutsideDocument = (-not (Test-ElementInsideAnyDocument -Element $Handles.AddressBar -DocumentKeys $webDocs.Keys))
            $addrVp = $null
            if ($Handles.AddressBar.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern, [ref]$addrVp)) {
                $addrCheckNow = Test-TrustedColawAddressBarText -AddressText ([string]$addrVp.Current.Value) -DocumentHost $Handles.DocumentHost -App $App
                $reSnap.AddressBarHostUnchanged = [bool]$addrCheckNow.Valid
            }
        }

        if ($Phase -eq 'pre_fill') {
            $idRidNow = Get-ElementRuntimeIdKey -Element $Handles.IdElement
            $pwdRidNow = Get-ElementRuntimeIdKey -Element $Handles.PwdElement
            $btnRidNow = Get-ElementRuntimeIdKey -Element $Handles.LoginButton
            $reSnap.TargetControlsSameElements = (
                ($idRidNow -eq $Handles.IdRidKey) -and
                ($pwdRidNow -eq $Handles.PwdRidKey) -and
                ($btnRidNow -eq $Handles.ButtonRidKey)
            )
            $reSnap.TargetControlsReady = (
                (Test-ElementVisibleAndEnabled -Element $Handles.IdElement) -and
                (Test-ValuePatternWritable -Element $Handles.IdElement) -and
                (-not [bool]$Handles.IdElement.Current.IsPassword) -and
                (Test-ElementVisibleAndEnabled -Element $Handles.PwdElement) -and
                (Test-ValuePatternWritable -Element $Handles.PwdElement) -and
                ([bool]$Handles.PwdElement.Current.IsPassword) -and
                (Test-ElementVisibleAndEnabled -Element $Handles.LoginButton) -and
                (Test-InvokePatternSupported -Element $Handles.LoginButton)
            )
        }
        else {
            $btnRidNow = Get-ElementRuntimeIdKey -Element $Handles.LoginButton
            $reSnap.TargetControlsSameElements = ($btnRidNow -eq $Handles.ButtonRidKey)
            $reSnap.TargetControlsReady = (
                (Test-ElementVisibleAndEnabled -Element $Handles.LoginButton) -and
                (Test-InvokePatternSupported -Element $Handles.LoginButton)
            )
        }
    }
    catch {
        # Leave failing flags false so recheck halts safely.
    }

    return Test-ColawRuntimeRecheck -Snapshot $reSnap -Phase $Phase
}

function Invoke-ColawSingleUiaLogin {
    param(
        [Parameter(Mandatory = $true)]
        [ValidateSet('claude', 'chatgpt')]
        [string]$App,
        [int]$PostSubmitWaitSec = 10
    )

    $ctx = Get-ColawLoginContextSnapshot -App $App -AllowScroll -IncludeHandles
    $pre = Test-ColawLoginPreconditions -Snapshot $ctx.Snapshot

    if ($pre.Status -eq 'ALREADY_LOGGED_IN') {
        return New-ColawLoginResult -Status 'ALREADY_LOGGED_IN' -ReasonCode 'ALREADY_LOGGED_IN' -App $App -Mode 'login' -Submitted $false -Checks $pre.Checks -NextAction 'Skip login and reuse the active colaw session.'
    }
    if (-not $pre.Ok) {
        return New-ColawLoginResult -Status $pre.Status -ReasonCode $pre.ReasonCode -App $App -Mode 'login' -Submitted $false -Checks $pre.Checks -NextAction 'Resolve precheck condition manually; do not retry automatically.'
    }

    $inv = Get-ColawCredentialInventory
    if (-not $inv.Selection.Ok) {
        return New-ColawLoginResult -Status $inv.Selection.Status -ReasonCode $inv.Selection.Status -App $App -Mode 'login' -Submitted $false -Checks $pre.Checks -NextAction 'Configure a single Windows Credential Manager entry (colaw-login:<account>) and config.json if multiple exist.'
    }

    # Recheck 1: right before reading credentials and filling #id/#pwd.
    $reFill = Invoke-LiveColawRecheck -App $App -Phase 'pre_fill' -Handles $ctx.Handles
    if (-not $reFill.Ok) {
        return New-ColawLoginResult -Status $reFill.Status -ReasonCode $reFill.ReasonCode -App $App -Mode 'login' -Submitted $false -Checks $pre.Checks -NextAction 'Target state changed before filling credentials; aborted without reading secret.'
    }

    $targetName = [string]$inv.Targets[$inv.Selection.SelectedIndex]
    [bool]$hasUser = $false
    [bool]$hasSecret = $false
    [string]$localUser = ''
    [string]$localSecret = ''
    $submitted = $false

    try {
        [ColawLoginNative]::GetCredentialFlags($targetName, [ref]$hasUser, [ref]$hasSecret, [ref]$localUser)
        $localSecret = [ColawLoginNative]::ReadCredentialSecret($targetName)
        if ([string]::IsNullOrWhiteSpace($localUser) -or [string]::IsNullOrEmpty($localSecret)) {
            return New-ColawLoginResult -Status 'EMPTY_CREDENTIAL' -ReasonCode 'EMPTY_CREDENTIAL' -App $App -Mode 'login' -Submitted $false -Checks $pre.Checks -NextAction 'Re-save the colaw-login credential entry.'
        }

        $idVp = $null
        $pwdVp = $null
        $btnIp = $null
        if ((-not $ctx.Handles.IdElement.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern, [ref]$idVp)) -or
            (-not $ctx.Handles.PwdElement.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern, [ref]$pwdVp)) -or
            (-not $ctx.Handles.LoginButton.TryGetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern, [ref]$btnIp))) {
            return New-ColawLoginResult -Status 'PRECHECK_FAILED' -ReasonCode 'PATTERN_UNAVAILABLE' -App $App -Mode 'login' -Submitted $false -Checks $pre.Checks -NextAction 'Refresh the login panel and verify form fields.'
        }

        $idVp.SetValue($localUser)
        $pwdVp.SetValue($localSecret)
        $localUser = $null
        $localSecret = $null
        $targetName = $null
        [System.GC]::Collect()

        # Recheck 2: right before clicking LOGIN (single submit).
        $reSubmit = Invoke-LiveColawRecheck -App $App -Phase 'pre_submit' -Handles $ctx.Handles
        if (-not $reSubmit.Ok) {
            return New-ColawLoginResult -Status $reSubmit.Status -ReasonCode $reSubmit.ReasonCode -App $App -Mode 'login' -Submitted $false -Checks $pre.Checks -NextAction 'Target state changed before submit; aborted without clicking LOGIN.'
        }

        $btnIp.Invoke()
        $submitted = $true
    }
    finally {
        $localUser = $null
        $localSecret = $null
        $targetName = $null
        [System.GC]::Collect()
    }

    if (-not $submitted) {
        return New-ColawLoginResult -Status 'PRECHECK_FAILED' -ReasonCode 'SUBMIT_NOT_EXECUTED' -App $App -Mode 'login' -Submitted $false -Checks $pre.Checks -NextAction 'Check window state before trying again.'
    }

    $deadline = [DateTime]::UtcNow.AddSeconds([Math]::Max(2, [Math]::Min($PostSubmitWaitSec, 30)))
    $finalOutcome = [pscustomobject]@{ Status = 'UNKNOWN_POST_LOGIN'; ReasonCode = 'STATE_UNCONFIRMED' }
    $pollDoc = $ctx.Handles.Document
    $docCondPoll = New-Object System.Windows.Automation.PropertyCondition(
        [System.Windows.Automation.AutomationElement]::ControlTypeProperty,
        [System.Windows.Automation.ControlType]::Document
    )
    while ([DateTime]::UtcNow -lt $deadline) {
        Start-Sleep -Milliseconds 500
        try {
            $pollDocUri = ''
            try {
                $pollVp = $null
                if ($pollDoc.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern, [ref]$pollVp)) {
                    $pollDocUri = [string]$pollVp.Current.Value
                }
            }
            catch {
                $pollDocUri = ''
            }
            $sigAfter = Get-ColawDocumentSignals -DocumentElement $pollDoc -DocumentUri $pollDocUri
            $postSnap = @{
                AlertDialogDetected     = [bool]$sigAfter.AlertDialogDetected
                RejectedKeywordsFound   = [bool]$sigAfter.RejectedFound
                OtpVisible              = [bool]$sigAfter.OtpVisible
                CaptchaVisible          = [bool]$sigAfter.CaptchaVisible
                DuplicateSessionVisible = [bool]$sigAfter.DuplicateVisible
                SessionExpired          = [bool]$sigAfter.SessionExpired
                PwdPresent              = [bool]$sigAfter.PwdPresent
                AuthMenuDetected        = [bool]$sigAfter.AuthMenuDetected
            }
            $outcome = Resolve-ColawPostSubmitState -Snapshot $postSnap
            if ($outcome.Status -ne 'UNKNOWN_POST_LOGIN') {
                $finalOutcome = $outcome
                break
            }
        }
        catch {
            # Document handle can go stale during post-login navigation; refresh from the same window.
            try {
                if ($null -ne $ctx.Handles.WindowElement) {
                    $pollDocs = $ctx.Handles.WindowElement.FindAll([System.Windows.Automation.TreeScope]::Descendants, $docCondPoll)
                    foreach ($pd in $pollDocs) {
                        $pvp = $null
                        if (-not $pd.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern, [ref]$pvp)) { continue }
                        $puri = [string]$pvp.Current.Value
                        $pcheck = Test-TrustedColawHttpsUri -UriText $puri
                        if ($pcheck.Valid -and (-not (Test-IsColawNotifyPopupUri -UriText $puri))) {
                            $pollDoc = $pd
                            break
                        }
                    }
                }
            }
            catch {
                # Continue polling until deadline.
            }
        }
    }

    $next = switch ($finalOutcome.Status) {
        'AUTHENTICATED'      { 'Resume requested colaw task in the authenticated tab.' }
        'NEED_HUMAN_OTP'     { 'Keep this window open; user completes OTP, then reuse the authenticated tab.' }
        'NEED_HUMAN_CAPTCHA' { 'Do not retry; user completes captcha and logs in manually.' }
        'DUPLICATE_SESSION'  { 'Do not retry; let user decide on duplicate session handling.' }
        'SESSION_EXPIRED'    { 'Session expired; do not retry automatically. Ask user before explicit login.' }
        'REJECTED'           { 'Do not retry; ask user to verify credentials.' }
        default              { 'Do not retry; inspect the browser window manually.' }
    }

    return New-ColawLoginResult -Status $finalOutcome.Status -ReasonCode $finalOutcome.ReasonCode -App $App -Mode 'login' -Submitted $true -Checks $pre.Checks -NextAction $next
}

Export-ModuleMember -Function @(
    'Test-TrustedColawHttpsUri',
    'Test-TrustedColawAddressBarText',
    'Test-GenuineAppBinary',
    'Test-ClaudeCodeTabCandidate',
    'Test-ClaudeShellDocumentMode',
    'Test-IsColawNotifyPopupUri',
    'Test-ColawSessionExpiredSignal',
    'Test-ColawAuthenticatedText',
    'Test-ChatGptCodexModeCandidate',
    'Resolve-AppModeSelection',
    'Test-AddressBarControlCandidate',
    'Test-DocumentPanelGeometry',
    'Test-IsAppShellDocument',
    'Test-ColawRuntimeRecheck',
    'Resolve-ColawCredentialSelection',
    'Test-ColawLoginPreconditions',
    'Resolve-ColawSessionState',
    'Resolve-ColawPostSubmitState',
    'Get-ColawLoginExitCode',
    'New-ColawLoginResult',
    'Initialize-ColawLoginRuntime',
    'Get-ColawLoginContextSnapshot',
    'Invoke-ColawSingleUiaLogin'
)
