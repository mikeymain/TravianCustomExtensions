$json = [Console]::In.ReadToEnd() | ConvertFrom-Json
$f = if ($json.tool_input.file_path) { $json.tool_input.file_path } else { $json.tool_response.filePath }
if (-not $f) { exit 0 }
$ext = [System.IO.Path]::GetExtension($f).TrimStart('.')
if ($ext -match '^(js|ts|jsx|tsx|css|html|json)$') {
    npx prettier --write $f
}
