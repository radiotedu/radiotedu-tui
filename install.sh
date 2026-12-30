#!/usr/bin/env bash
set -euo pipefail
# RadioTEDU Terminal — https://github.com/radiotedu/radiotedu-tui
if ! command -v node >/dev/null 2>&1 || ! command -v npm >/dev/null 2>&1; then
  printf '%s\n' 'Node.js and npm are required. Install the current LTS release from https://nodejs.org, then run this installer again.'
  exit 1
fi
if ! node -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 18 ? 0 : 1)'; then
  printf '%s\n' 'RadioTEDU requires Node.js 18 or newer. Please install the current LTS release.'
  exit 1
fi
terminal_commit="$(node --input-type=module <<'NODE' || true
try {
  const response = await fetch('https://api.github.com/repos/radiotedu/radiotedu-tui/commits/main', {
    headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'RadioTEDU-Installer/1.0' },
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) process.exit(0);
  const data = await response.json();
  if (/^[a-f0-9]{40}$/.test(data.sha || '')) console.log(data.sha);
} catch {}
NODE
)"
if [ -n "$terminal_commit" ]; then
  terminal_package_url="https://codeload.github.com/radiotedu/radiotedu-tui/tar.gz/$terminal_commit"
  printf 'Installing RadioTEDU Terminal from GitHub commit %.12s...\n' "$terminal_commit"
else
  terminal_package_url='https://github.com/radiotedu/radiotedu-tui/archive/refs/heads/main.tar.gz'
  printf '%s\n' 'Installing RadioTEDU Terminal from GitHub main branch...'
fi
terminal_args=(install --global --ignore-scripts "$terminal_package_url")
terminal_global_root="$(npm root --global)"
if [ -f "$terminal_global_root/radiotedu-tui/package.json" ] || [ -f "$terminal_global_root/radiotedu/package.json" ]; then
  # Migrate only the command aliases shared by the two official RadioTEDU packages.
  terminal_args+=(--force)
  printf '%s\n' 'Updating the existing RadioTEDU aliases. Saved account settings are preserved.'
fi
if ! npm "${terminal_args[@]}"; then
  printf '%s\n' 'Installation failed. Previous application and account settings were not deleted.' 'If npm reports a permissions error, configure a user-owned global npm directory or use a Node.js version manager.'
  exit 1
fi
terminal_prefix="$(npm prefix --global)"
terminal_command="$terminal_prefix/bin/radiotedu"
if [ ! -x "$terminal_command" ]; then
  printf '%s\n' 'The expected launch command was not found. Check npm prefix --global.'
  exit 1
fi
"$terminal_command" --version
printf '%s\n' 'Ready. Type radiotedu to open the player.'
if ! command -v radiotedu >/dev/null 2>&1; then
  printf 'Add %s/bin to your PATH, then open a new terminal.\n' "$terminal_prefix"
fi
if ! command -v mpv >/dev/null 2>&1 && ! command -v ffplay >/dev/null 2>&1; then
  printf '%s\n' 'Audio needs mpv or ffplay.' 'macOS with Homebrew: brew install mpv' 'Ubuntu / Debian: sudo apt install mpv'
fi
printf '%s\n' 'Optional account pairing: radiotedu login'
