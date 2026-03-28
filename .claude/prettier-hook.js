#!/usr/bin/env node
const { execSync } = require('child_process');
let data = '';
process.stdin.on('data', chunk => (data += chunk));
process.stdin.on('end', () => {
  try {
    const input = JSON.parse(data);
    const f = (input.tool_input && input.tool_input.file_path) || (input.tool_response && input.tool_response.filePath);
    if (!f) process.exit(0);
    const ext = f.split('.').pop();
    if (/^(js|ts|jsx|tsx|css|html|json)$/.test(ext)) {
      execSync(`npx prettier --write "${f}"`, { stdio: 'inherit' });
    }
  } catch (e) {
    // silent
  }
});