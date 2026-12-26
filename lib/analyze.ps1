# Semantic risk analysis for one PowerShell command (the single analyzer used
# for every command language after translation).
#
# Input:  {"command":"..."} read from the file named by DSH_ANALYZE_INPUT.
# Output: {"highRisk":bool,"verdict":"safe"|"high"|"unknown","reasons":[...],"categories":[...]}
# written to the file named by DSH_ANALYZE_OUTPUT.
#
# Verdict rules (fail-safe):
#   high    - a known dangerous operation was recognised (category attached)
#   safe    - EVERY command in the script is on the read-only whitelist and no
#             unknown method call or output redirection is present
#   unknown - anything else (unclassified command, dynamic invocation, parse
#             error, unsupported construct). Hosts treat unknown as high risk.
$ErrorActionPreference = 'Stop'

function Write-Result([string]$json) {
    [System.IO.File]::WriteAllText($env:DSH_ANALYZE_OUTPUT, $json, (New-Object System.Text.UTF8Encoding($false)))
}

try {
    $payload = Get-Content -Raw -LiteralPath $env:DSH_ANALYZE_INPUT -Encoding UTF8 | ConvertFrom-Json
    $command = [string]$payload.command
    if ([string]::IsNullOrWhiteSpace($command)) {
        Write-Result '{"highRisk":false,"verdict":"safe","reasons":[],"categories":[]}'
        exit 0
    }

    $aliases = @{
        'ri' = 'remove-item'; 'rm' = 'remove-item'; 'del' = 'remove-item';
        'erase' = 'remove-item'; 'rmdir' = 'remove-item'; 'rd' = 'remove-item';
        'ni' = 'new-item'; 'si' = 'set-item'; 'ac' = 'add-content';
        'gc' = 'get-content'; 'cat' = 'get-content'; 'type' = 'get-content';
        'gci' = 'get-childitem'; 'dir' = 'get-childitem'; 'ls' = 'get-childitem';
        'cp' = 'copy-item'; 'copy' = 'copy-item'; 'cpi' = 'copy-item';
        'mv' = 'move-item'; 'move' = 'move-item'; 'mi' = 'move-item';
        'ren' = 'rename-item'; 'rni' = 'rename-item';
        'iex' = 'invoke-expression';
        'iwr' = 'invoke-webrequest'; 'irm' = 'invoke-restmethod';
        'echo' = 'write-output'; 'write' = 'write-output';
        'pwd' = 'get-location'; 'cd' = 'set-location'; 'sl' = 'set-location'; 'chdir' = 'set-location';
        'gi' = 'get-item'; 'gp' = 'get-itemproperty'; 'gsv' = 'get-service'; 'gps' = 'get-process';
        'ps' = 'get-process'; 'kill' = 'stop-process'; 'spps' = 'stop-process';
        'sls' = 'select-string'; 'select' = 'select-object'; 'sort' = 'sort-object';
        'measure' = 'measure-object'; 'group' = 'group-object'; 'compare' = 'compare-object';
        'ft' = 'format-table'; 'fl' = 'format-list'; 'fw' = 'format-wide';
        'where' = 'where-object'; 'foreach' = 'foreach-object'; '%' = 'foreach-object'; '?' = 'where-object';
        'tee' = 'tee-object'; 'ogv' = 'out-gridview'
    }
    $destructive = @(
        'remove-item', 'clear-content', 'remove-itemproperty', 'remove-psdrive',
        'format-volume', 'clear-disk', 'initialize-disk', 'remove-partition', 'remove-disk'
    )
    $modifying = @(
        'new-item', 'set-item', 'new-itemproperty', 'set-itemproperty',
        'set-content', 'add-content', 'out-file', 'rename-item', 'move-item', 'copy-item'
    )
    $permissions = @(
        'takeown', 'takeown.exe', 'icacls', 'icacls.exe', 'set-acl', 'set-executionpolicy',
        'stop-service', 'set-service', 'remove-service', 'new-service', 'attrib', 'attrib.exe'
    )
    $safe = @(
        'get-childitem', 'get-content', 'get-item', 'get-itemproperty', 'get-location',
        'set-location', 'push-location', 'pop-location', 'get-process', 'get-service',
        'get-date', 'get-command', 'get-help', 'get-member', 'get-acl', 'get-filehash',
        'get-executionpolicy', 'get-module', 'get-variable', 'get-psdrive', 'get-volume',
        'get-host', 'get-history', 'test-path', 'resolve-path', 'split-path', 'join-path',
        'convert-path', 'select-object', 'where-object', 'foreach-object', 'sort-object',
        'measure-object', 'group-object', 'select-string', 'compare-object', 'format-table',
        'format-list', 'format-wide', 'out-string', 'out-host', 'out-null', 'out-default',
        'write-output', 'write-host', 'write-verbose', 'write-debug', 'write-warning',
        'write-error', 'write-information', 'convertto-json', 'convertfrom-json',
        'convertto-csv', 'convertfrom-csv', 'convertto-xml', 'start-sleep', 'get-random',
        'get-unique'
    )
    $safeMembers = @(
        'tostring', 'tolower', 'tolowerinvariant', 'toupper', 'toupperinvariant', 'trim',
        'trimstart', 'trimend', 'split', 'replace', 'substring', 'indexof', 'lastindexof',
        'contains', 'startswith', 'endswith', 'padleft', 'padright', 'join', 'format',
        'gettype', 'equals', 'gethashcode', 'tochararray', 'toint32', 'parse', 'tryparse',
        'isnullorempty', 'isnullorwhitespace', 'concat', 'add', 'addrange', 'containskey',
        'trygetvalue', 'append', 'appendline', 'getenumerator', 'movenext', 'toarray',
        'tolist', 'compareto', 'getvalueordefault', 'keys', 'values'
    )
    $riskMembers = @(
        'delete', 'deletesubkey', 'deletesubkeytree', 'deletevalue', 'remove', 'setvalue',
        'writealltext', 'writeallbytes', 'move', 'copy', 'suspend', 'resume', 'suspendthread',
        'resumethread', 'ntsuspendprocess', 'zwsuspendprocess', 'createsubkey', 'setenvironmentvariable',
        'kill', 'start', 'create'
    )

    $tokens = $null
    $errors = $null
    $ast = [System.Management.Automation.Language.Parser]::ParseInput($command, [ref]$tokens, [ref]$errors)
    $commands = @($ast.FindAll({ param($node) $node -is [System.Management.Automation.Language.CommandAst] }, $true))

    $reasons = New-Object System.Collections.Generic.List[string]
    $categories = New-Object System.Collections.Generic.HashSet[string]
    $unknownReasons = New-Object System.Collections.Generic.List[string]
    $risk = $false
    $unknown = $false

    function Add-Risk([string]$category, [string]$reason) {
        $script:risk = $true
        if (-not $reasons.Contains($reason)) { $reasons.Add($reason) }
        if (-not [string]::IsNullOrWhiteSpace($category)) { [void]$categories.Add($category) }
    }
    function Add-Unknown([string]$reason) {
        $script:unknown = $true
        if (-not $unknownReasons.Contains($reason)) { $unknownReasons.Add($reason) }
    }
    function Get-LeafName([string]$name) {
        if ([string]::IsNullOrWhiteSpace($name)) { return '' }
        $leaf = $name
        $index = [Math]::Max($leaf.LastIndexOf('\'), $leaf.LastIndexOf('/'))
        if ($index -ge 0) { $leaf = $leaf.Substring($index + 1) }
        $key = $leaf.ToLowerInvariant()
        if ($aliases.ContainsKey($key)) { return [string]$aliases[$key] }
        return $key
    }

    $parseErrors = @($errors)
    if ($parseErrors.Count -gt 0) {
        Add-Unknown ("PowerShell parse error: " + [string]$parseErrors[0].Message)
    }

    foreach ($cmd in $commands) {
        $name = $cmd.GetCommandName()
        if ([string]::IsNullOrWhiteSpace($name)) {
            Add-Unknown 'dynamic command invocation (expression command)'
            continue
        }
        $key = Get-LeafName ([string]$name)
        $argText = (@($cmd.CommandElements | Select-Object -Skip 1 | ForEach-Object { $_.Extent.Text }) -join ' ')
        $registry = $argText -match '(?i)(HKLM|HKCU|HKCR|HKU|HKCC):|Registry::'
        $systemPath = $argText -match '(?i)([A-Z]:\\(Windows|Program Files|ProgramData)|%windir%|\$env:(windir|SystemRoot)|System32|\\Windows\\)'

        if ($destructive -contains $key) {
            Add-Risk ($(if ($key -match 'disk|partition|volume') { 'disk' } else { 'delete' })) $key
            continue
        }
        if ($key -in @('reg', 'reg.exe', 'regedit', 'regedit.exe')) {
            if ($argText -match '(?i)\b(query|export)\b') { Add-Unknown "registry read via $key" }
            else { Add-Risk 'registry' $key }
            continue
        }
        if ($key -in @('sc', 'sc.exe') -and $argText -match '(?i)\b(delete|config|create|stop|start)\b') {
            Add-Risk 'permissions' $key
            continue
        }
        if ($key -in @('bcdedit', 'bcdedit.exe', 'diskpart', 'diskpart.exe', 'format', 'format.com', 'shutdown', 'shutdown.exe')) {
            Add-Risk 'disk' $key
            continue
        }
        if ($key -eq 'cipher' -and $argText -match '(?i)/w') {
            Add-Risk 'disk' 'cipher /w'
            continue
        }
        if ($permissions -contains $key) {
            Add-Risk 'permissions' $key
            continue
        }
        if ($key -in @('suspend-process', 'suspend-service', 'pssuspend', 'pssuspend64', 'pssuspend.exe', 'pssuspend64.exe')) {
            Add-Risk 'process' "suspends a process/service: $key"
            continue
        }
        if ($key -in @('stop-process', 'taskkill', 'taskkill.exe')) {
            Add-Risk 'process' "terminates a process: $key"
            continue
        }
        if ($key -in @('invoke-expression', 'invoke-command')) {
            Add-Risk 'dynamic' $key
            continue
        }
        if ($key -in @('curl', 'curl.exe', 'wget', 'wget.exe')) {
            if ($argText -match '(?i)([''"]?--data|[''"]?-d\b|[''"]?--form|[''"]?-f\b|[''"]?--upload-file|[''"]?-t\b|[''"]?--post-data)') {
                Add-Risk 'outbound' "$key uploads data"
            } else {
                Add-Unknown "network request via $key"
            }
            continue
        }
        if ($key -in @('invoke-webrequest', 'invoke-restmethod')) {
            if ($argText -match '(?i)(-method[''"]?\s+[''"]?(post|put|patch|delete)|-body|-infile)') {
                Add-Risk 'outbound' "$key sends request data"
            } else {
                Add-Unknown "network request via $key"
            }
            continue
        }
        if ($key -in @('start-bitstransfer', 'send-mailmessage', 'scp', 'scp.exe', 'sftp', 'sftp.exe', 'rsync', 'ssh', 'ssh.exe', 'nc', 'ncat', 'ftp', 'ftp.exe', 'telnet', 'telnet.exe')) {
            Add-Risk 'outbound' "$key transfers data or opens a remote connection"
            continue
        }
        if ($key -eq 'git') {
            $elements = @($cmd.CommandElements)
            $sub = if ($elements.Count -gt 1) { ([string]$elements[1].Extent.Text).Trim("'`"").ToLowerInvariant() } else { '' }
            if ($sub -eq 'push') { Add-Risk 'outbound' 'git push publishes to a remote'; continue }
            if ($sub -eq 'clean' -and $argText -match '(?i)(^|[\s''"])-[a-z]*f') { Add-Risk 'delete' 'git clean -f removes untracked files'; continue }
            if ($sub -in @('status', 'log', 'diff') -and $argText -notmatch '(?i)(--output|--ext-diff|--no-index)') {
                # read-only git subcommand (no side-effecting options)
                continue
            }
            Add-Unknown "git $sub"
            continue
        }
        if ($key -eq 'gh') {
            $elements = @($cmd.CommandElements)
            $sub = if ($elements.Count -gt 1) { ([string]$elements[1].Extent.Text).Trim("'`"").ToLowerInvariant() } else { '' }
            if ($sub -in @('release', 'api', 'gist', 'repo', 'pr')) { Add-Risk 'outbound' "gh $sub can publish data to GitHub"; continue }
            Add-Unknown "gh $sub"
            continue
        }
        if ($key -in @('robocopy', 'robocopy.exe')) {
            if ($argText -match '(?i)/(mir|purge)\b') { Add-Risk 'delete' 'robocopy mirror removes files'; continue }
            Add-Unknown 'robocopy'
            continue
        }
        if ($key -in @('cmd', 'cmd.exe', 'powershell', 'powershell.exe', 'pwsh', 'pwsh.exe', 'bash', 'bash.exe', 'sh', 'zsh', 'wsl', 'wsl.exe')) {
            Add-Unknown "nested interpreter: $key"
            continue
        }
        if ($modifying -contains $key) {
            if ($registry) { Add-Risk 'registry' "$key -> registry target"; continue }
            if ($systemPath) { Add-Risk 'systemFiles' "$key -> protected target"; continue }
            Add-Unknown "modifies data: $key"
            continue
        }
        if ($safe -contains $key) {
            if ($key -eq 'foreach-object' -and $argText -match '(?i)-(membername|m)\b') {
                Add-Unknown 'foreach-object -MemberName invokes an arbitrary member'
                continue
            }
            if ($key -in @('get-content', 'select-string') -and $argText -match '(?i)-(outfile|out|destination)\b') {
                Add-Unknown "$key writes output"
                continue
            }
            continue
        }
        Add-Unknown "unclassified command: $key"
    }

    # .NET method calls do not appear as CommandAst nodes. Known destructive or
    # process-suspending methods are flagged; unknown methods fail closed.
    $members = @($ast.FindAll({ param($node) $node -is [System.Management.Automation.Language.InvokeMemberExpressionAst] }, $true))
    foreach ($member in $members) {
        $memberName = ([string]$member.Member.Value).ToLowerInvariant()
        if ($riskMembers -contains $memberName) {
            if ($memberName -match 'suspend|resume') {
                Add-Risk 'process' "method $memberName"
            } elseif ($memberName -match 'delete|remove') {
                Add-Risk 'delete' "method $memberName"
            } elseif ($memberName -match 'setvalue|subkey') {
                Add-Risk 'registry' "method $memberName"
            } elseif ($memberName -match 'kill|start') {
                Add-Risk 'process' "method $memberName"
            } else {
                Add-Risk 'systemFiles' "method $memberName"
            }
            continue
        }
        if ($safeMembers -contains $memberName) { continue }
        Add-Unknown "unclassified .NET member call: $memberName"
    }

    # Output redirection to a file writes data even when every command is on
    # the safe whitelist.
    $redirections = @($ast.FindAll({ param($node) $node -is [System.Management.Automation.Language.FileRedirectionAst] }, $true))
    foreach ($redirect in $redirections) {
        try {
            if ($null -ne $redirect.Location) {
                $target = ([string]$redirect.Location.Extent.Text).Trim()
                if ($target -ne '' -and $target -ne '$null') {
                    Add-Unknown "file output redirection: $target"
                }
            }
        } catch {}
    }

    if ($risk -and $categories.Count -eq 0) { [void]$categories.Add('dynamic') }

    $verdict = 'safe'
    $allReasons = @()
    $allCategories = @()
    if ($risk) {
        $verdict = 'high'
        $allReasons = @($reasons)
        $allCategories = @($categories)
    }
    elseif ($unknown) {
        $verdict = 'unknown'
        $allReasons = @($unknownReasons)
        $allCategories = @('dynamic')
    }
    $result = @{
        highRisk = ($verdict -ne 'safe')
        verdict = $verdict
        reasons = $allReasons
        categories = $allCategories
    }
    Write-Result ($result | ConvertTo-Json -Depth 4 -Compress)
}
catch {
    try {
        Write-Result (@{ highRisk = $true; verdict = 'unknown'; reasons = @('analyzer failed'); categories = @('dynamic') } | ConvertTo-Json -Compress)
    } catch {}
}
