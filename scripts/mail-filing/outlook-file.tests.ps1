# Tests for the 2026-12-15 filing changes. No Outlook needed: the functions are lifted out of the script by AST.
# Usage: powershell -NoProfile -File outlook-file.tests.ps1 -Script <path to outlook-file.ps1>
param([string]$Script = 'C:\Users\chris\Scripts\hermes-mail\outlook-file.ps1')
$ErrorActionPreference = 'Stop'
$tokens = $null; $errs = $null
$ast = [System.Management.Automation.Language.Parser]::ParseFile($Script, [ref]$tokens, [ref]$errs)
if ($errs -and $errs.Count) { Write-Output ('PARSE_ERRORS: ' + ($errs | ForEach-Object { $_.Message }) -join '; '); exit 1 }
$want = 'Get-Actionable','Test-PersonalWebmail','Test-BulkOrConsumerDomain','Get-ItemKey','Test-SameMessage'
foreach ($f in $ast.FindAll({ param($n) $n -is [System.Management.Automation.Language.FunctionDefinitionAst] -and $want -contains $n.Name }, $true)) { . ([scriptblock]::Create($f.Extent.Text)) }
$PEND = 'elev:Inbox/Elevation HFC Pending'
$fail = 0; $pass = 0
function Check([string]$name, [bool]$ok) { if ($ok) { $script:pass++; Write-Output "PASS  $name" } else { $script:fail++; Write-Output "FAIL  $name" } }

# 1. Rule: My Florida Windows / SFWD -> Pending, unread
foreach ($store in 'live','elev','index') {
  $a = Get-Actionable $store 'greg@myflwindows.com' 'Greg Bogdanchik' 'Re: Follow-Up Questions'
  Check "myflwindows.com sender -> Pending ($store)" ($a -and $a.Dest -eq $PEND -and $a.Read -eq $false)
}
$a = Get-Actionable 'index' 'someone@gmail.com' 'Someone' 'SFWD connect w/Chris and Carlos'
Check 'SFWD in the subject from another sender -> Pending' ($a -and $a.Dest -eq $PEND)
$a = Get-Actionable 'elev' 'assistant@other.com' 'Office' 'Meeting with South Florida Windows and Doors'
Check 'South Florida Windows in the subject -> Pending' ($a -and $a.Dest -eq $PEND)
$a = Get-Actionable 'live' 'greg@myflwindows.com' 'Greg' 'Accepted: SFWD connect w/Chris and Carlos'
Check 'meeting reply from myflwindows.com -> Pending' ($a -and $a.Dest -eq $PEND)
$a = Get-Actionable 'live' 'news@example.com' 'Example News' 'Your weekly digest'
Check 'unrelated mail is not caught by the new rule' (-not ($a -and $a.Why -like 'My Florida Windows*'))
$a = Get-Actionable 'live' 'x@example.com' 'Example' 'We moved the SFWDX launch'
Check 'a word that only contains SFWD is not matched' (-not ($a -and $a.Why -like 'My Florida Windows*'))

# 2. Duplicate detection
$t0 = [datetime]'2026-12-13T14:26:41'
function Key($mid,$time,$cls,$subj,$addr) { @{ Mid=$mid; Time=$time; Cls=$cls; Subj=(([string]$subj).ToLower() -replace '^(\s*(re|fw|fwd)\s*:\s*)+','' -replace '[^a-z0-9]',''); Addr=$addr } }
Check 'same Message-ID is the same message' (Test-SameMessage (Key 'abc@x' $t0 'mail' 'Hello' 'a@b.c') (Key 'abc@x' $t0.AddHours(3) 'mail' 'Other' 'z@z.z'))
Check 'different Message-IDs are different messages' (-not (Test-SameMessage (Key 'abc@x' $t0 'meeting' 'SFWD connect' 'g@m.com') (Key 'def@x' $t0 'meeting' 'SFWD connect' 'g@m.com')))
Check 'no Message-ID: same sender, subject and time (30 s apart) is a duplicate' (Test-SameMessage (Key '' $t0 'meeting' 'SFWD connect w/Chris and Carlos' 'g@m.com') (Key '' $t0.AddSeconds(30) 'meeting' 'SFWD connect w/Chris and Carlos' 'g@m.com'))
Check 'no Message-ID: an update 5 hours later is a new message' (-not (Test-SameMessage (Key '' $t0 'meeting' 'SFWD connect w/Chris and Carlos' 'g@m.com') (Key '' $t0.AddHours(5) 'meeting' 'SFWD connect w/Chris and Carlos' 'g@m.com')))
Check 'no Message-ID: Re: prefix does not hide a duplicate' (Test-SameMessage (Key '' $t0 'mail' 'Re: Follow-Up Questions' 'g@m.com') (Key '' $t0.AddSeconds(5) 'mail' 'Follow-Up Questions' 'g@m.com'))
Check 'a meeting invite and a plain mail are not the same message' (-not (Test-SameMessage (Key '' $t0 'meeting' 'SFWD connect' 'g@m.com') (Key '' $t0 'mail' 'SFWD connect' 'g@m.com')))

# 3. One pass at a time: while another pass holds the mutex, a live run exits at once and touches nothing
$m = New-Object System.Threading.Mutex($false, 'Global\MyBot-OutlookFiling')
$held = $m.WaitOne(0)
$out = & powershell -NoProfile -ExecutionPolicy Bypass -File $Script -Live -MaxMoves 1 2>&1 | Out-String
$code = $LASTEXITCODE
$m.ReleaseMutex() | Out-Null
Check 'second live pass exits with ALREADY_RUNNING' ($held -and $out -match 'ALREADY_RUNNING' -and $code -eq 0)
Check 'second live pass did not reach Outlook' ($out -notmatch 'MODE=|OUTLOOK_NOT_RUNNING')

Write-Output ("RESULT passed={0} failed={1}" -f $pass,$fail)
if ($fail) { exit 1 } else { exit 0 }
