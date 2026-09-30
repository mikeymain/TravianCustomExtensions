<#
.SYNOPSIS
	Builds a Chrome Web Store upload zip for one extension.

.DESCRIPTION
	Copies extensions/<Name> to a staging folder, drops files the store does
	not need (dot-files, notes, tests, .map), verifies the manifest, and zips
	the result to dist/<name>-<version>.zip.

	The zip must contain manifest.json at its ROOT — not inside a folder.
	This script guarantees that; zipping the folder itself in Explorer does not.

.EXAMPLE
	pwsh scripts/package-extension.ps1 -Name TravianQoL
#>
param(
	[Parameter(Mandatory = $true)]
	[string]$Name
)

$ErrorActionPreference = 'Stop'

$repo = Split-Path -Parent $PSScriptRoot
$source = Join-Path $repo "extensions/$Name"
if (-not (Test-Path $source)) { throw "No such extension: $source" }

$manifestPath = Join-Path $source 'manifest.json'
$manifest = Get-Content $manifestPath -Raw | ConvertFrom-Json
$version = $manifest.version

# --- Checks the store runs anyway, cheaper to fail here ---
if ($manifest.manifest_version -ne 3) { throw "manifest_version must be 3 (found $($manifest.manifest_version))" }
if ($manifest.description.Length -gt 132) { throw "description is $($manifest.description.Length) chars; the store caps it at 132" }
if (-not $manifest.icons.'128') { throw 'manifest needs a 128x128 icon' }

$dist = Join-Path $repo 'dist'
$stage = Join-Path $dist "_stage_$Name"
$zip = Join-Path $dist "$($Name.ToLower())-$version.zip"

New-Item -ItemType Directory -Force -Path $dist | Out-Null
if (Test-Path $stage) { Remove-Item $stage -Recurse -Force }
Copy-Item $source $stage -Recurse

# Development leftovers the store should never see. A rejected review costs
# days, so strip rather than trust the source tree to be clean.
$drop = @('.*', '*.md', '*.map', '*.zip', '*.py', 'tests', 'node_modules', '_backups')
foreach ($pattern in $drop) {
	Get-ChildItem $stage -Filter $pattern -Recurse -Force -ErrorAction SilentlyContinue |
		Remove-Item -Recurse -Force -ErrorAction SilentlyContinue
}

if (Test-Path $zip) { Remove-Item $zip -Force }

# Written entry-by-entry rather than with Compress-Archive: on Windows
# PowerShell 5.1 that cmdlet writes entry names with backslashes, which the ZIP
# spec forbids (4.4.17.1 requires forward slashes) and which the store's
# unpacker can read as one long filename instead of a directory tree. Entry
# names are also relative to $stage, so manifest.json lands at the zip root.
Add-Type -AssemblyName System.IO.Compression.FileSystem
$archive = [System.IO.Compression.ZipFile]::Open($zip, 'Create')
try {
	$prefix = (Resolve-Path $stage).Path.TrimEnd('\') + '\'
	foreach ($file in Get-ChildItem $stage -Recurse -File) {
		$entryName = $file.FullName.Substring($prefix.Length).Replace('\', '/')
		[void][System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile(
			$archive, $file.FullName, $entryName, 'Optimal')
	}
} finally {
	$archive.Dispose()
}

Remove-Item $stage -Recurse -Force

$size = [math]::Round((Get-Item $zip).Length / 1KB, 1)
Write-Host "Packaged $Name $version -> $zip ($size KB)"
