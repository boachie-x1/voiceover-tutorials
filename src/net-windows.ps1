# Network facts for the phone recorder (read-only): each connected network's category
# (Public / Private / Domain), whether the firewall is on for each profile, and the inbound
# firewall rules that name this Node.js program. Prints one JSON object.
param([string]$Node)
$ErrorActionPreference = 'SilentlyContinue'
$profiles = @(Get-NetConnectionProfile | ForEach-Object {
  [pscustomobject]@{ alias = [string]$_.InterfaceAlias; name = [string]$_.Name; category = [string]$_.NetworkCategory }
})
$firewall = @(Get-NetFirewallProfile | ForEach-Object {
  [pscustomobject]@{ profile = [string]$_.Name; enabled = [string]$_.Enabled; inbound = [string]$_.DefaultInboundAction }
})
$rules = @()
if ($Node) {
  $rules = @(Get-NetFirewallApplicationFilter -Program $Node | Get-NetFirewallRule |
    Where-Object { $_.Direction -eq 'Inbound' -and $_.Enabled -eq 'True' } | ForEach-Object {
      [pscustomobject]@{ name = [string]$_.DisplayName; action = [string]$_.Action; profile = [string]$_.Profile }
    })
}
[pscustomobject]@{ profiles = $profiles; firewall = $firewall; rules = $rules } | ConvertTo-Json -Depth 4 -Compress
