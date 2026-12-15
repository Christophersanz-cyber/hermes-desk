# Read-only report of Elevation HFC Pending: counts, and groups of messages that look like duplicates. Moves, deletes and edits nothing.
$ErrorActionPreference = 'Stop'
try { $outlook = [Runtime.InteropServices.Marshal]::GetActiveObject('Outlook.Application') } catch { Write-Output 'OUTLOOK_NOT_RUNNING'; exit 2 }
$ns = $outlook.GetNamespace('MAPI')
$store = $null; foreach ($s in $ns.Stores) { if ($s.DisplayName -eq 'christophersanz@elevationhfc.com') { $store = $s } }
function Norm([string]$s) { return ($s.ToLower() -replace '[^a-z0-9]','') }
$f = $store.GetRootFolder()
foreach ($part in 'Inbox','Elevation HFC Pending') { $n = Norm $part; $next = $null; foreach ($c in $f.Folders) { if ((Norm $c.Name) -eq $n) { $next = $c } }; $f = $next }
Write-Output ("PENDING_ITEMS={0}  unread={1}" -f $f.Items.Count, $f.UnReadItemCount)
$rows = New-Object System.Collections.ArrayList
foreach ($it in @($f.Items)) {
  try {
    $mid = ''; try { $mid = [string]$it.PropertyAccessor.GetProperty('http://schemas.microsoft.com/mapi/proptag/0x1035001F') } catch {}
    $addr = ''; try { $addr = [string]$it.SenderEmailAddress } catch {}
    [void]$rows.Add([pscustomobject]@{ Subject=[string]$it.Subject; From=[string]$it.SenderName; Addr=$addr; Received=[datetime]$it.ReceivedTime; Unread=[bool]$it.UnRead; Cls=[string]$it.MessageClass; Mid=$mid.Trim().ToLower(); Id=[string]$it.EntryID })
  } catch {}
}
Write-Output ("READ_ROWS={0}" -f $rows.Count)
$groups = $rows | Group-Object { if ($_.Mid) { 'M:' + $_.Mid } else { 'S:' + (Norm ($_.Subject -replace '^(\s*(re|fw|fwd)\s*:\s*)+','')) + '|' + $_.Addr.ToLower() + '|' + $_.Received.ToString('yyyyMMddHHmm') } } | Where-Object { $_.Count -gt 1 }
Write-Output ("DUPLICATE_GROUPS={0}  extra_copies={1}" -f @($groups).Count, (@($groups) | ForEach-Object { $_.Count - 1 } | Measure-Object -Sum).Sum)
foreach ($g in $groups) {
  Write-Output ("GROUP x{0}: {1}" -f $g.Count, $g.Group[0].Subject)
  foreach ($r in $g.Group | Sort-Object Received) { Write-Output ("   {0:yyyy-MM-dd HH:mm:ss}  from={1}  unread={2}  class={3}  id=...{4}" -f $r.Received,$r.From,$r.Unread,$r.Cls,$r.Id.Substring([Math]::Max(0,$r.Id.Length-8))) }
}
Write-Output 'MYFL_IN_PENDING'
foreach ($r in ($rows | Where-Object { ($_.Addr + $_.From + $_.Subject) -match '(?i)myflwindows|bogdanchik|SFWD|florida windows' } | Sort-Object Received)) { Write-Output ("   {0:yyyy-MM-dd HH:mm:ss}  {1}  from={2}  unread={3}  class={4}" -f $r.Received,$r.Subject,$r.From,$r.Unread,$r.Cls) }
Write-Output 'RECENT_14_DAYS_COUNT_BY_DAY'
$rows | Where-Object { $_.Received -gt (Get-Date).AddDays(-14) } | Group-Object { $_.Received.ToString('yyyy-MM-dd') } | Sort-Object Name | ForEach-Object { Write-Output ("   {0}: {1}" -f $_.Name,$_.Count) }
