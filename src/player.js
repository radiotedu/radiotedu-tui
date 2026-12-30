const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const {spawn, spawnSync} = require('node:child_process');

const PORTABLE_FFPLAY_ZIP_SHA256 = 'e82455328037d80c80353240d41f5ed7fa6a32f61f4ec028f83c9401d63552e3';
const PORTABLE_FFPLAY_EXE_SHA256 = '39a9ba4f207fe9eecfb094e632998c29e1da88a5d5d23d0b8b71a357a7c47eb5';
const ALLOWED_PLAYER_BINARIES = new Set(['mpv', 'mpv.com', 'mpv.exe', 'ffplay', 'ffplay.exe', 'vlc', 'vlc.exe']);

function verifyFileSha256(filePath, expectedHex) {
  if (!expectedHex || !/^[a-f0-9]{64}$/i.test(expectedHex)) return false;
  try {
    const hash = crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
    return crypto.timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(expectedHex, 'hex'));
  } catch {
    return false;
  }
}

function validatePlayerCommand(configured) {
  if (configured === undefined || configured === null || configured === '') return null;
  const trimmed = String(configured).trim();
  const base = path.basename(trimmed).toLowerCase();
  if (!ALLOWED_PLAYER_BINARIES.has(base)) {
    throw new Error(`Unsupported audio player binary: ${base}. Allowed: mpv, ffplay, vlc.`);
  }
  return trimmed;
}

function probeArgs(command) {
  const lower = String(command || '').toLowerCase();
  if (lower.includes('ffplay')) return ['-version'];
  if (lower.includes('vlc')) return ['--version'];
  return ['--version'];
}

function getWindowsCandidatePaths() {
  const home = os.homedir();
  const localAppData = process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
  const progFiles = process.env['ProgramFiles'] || 'C:\\Program Files';
  const progFilesX86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
  const progData = process.env.ProgramData || 'C:\\ProgramData';

  const paths = [
    // WinGet Links symlink folder
    path.join(localAppData, 'Microsoft', 'WinGet', 'Links', 'ffplay.exe'),
    path.join(localAppData, 'Microsoft', 'WinGet', 'Links', 'mpv.exe'),
    // Chocolatey
    path.join(progData, 'chocolatey', 'bin', 'ffplay.exe'),
    path.join(progData, 'chocolatey', 'bin', 'mpv.exe'),
    // Scoop
    path.join(home, 'scoop', 'shims', 'ffplay.exe'),
    path.join(home, 'scoop', 'shims', 'mpv.exe'),
    // Standard system installations
    'C:\\ffmpeg\\bin\\ffplay.exe',
    path.join(progFiles, 'ffmpeg', 'bin', 'ffplay.exe'),
    path.join(progFilesX86, 'ffmpeg', 'bin', 'ffplay.exe'),
    path.join(progFiles, 'mpv', 'mpv.exe'),
    path.join(progFilesX86, 'mpv', 'mpv.exe'),
    // VideoLAN VLC
    path.join(progFiles, 'VideoLAN', 'VLC', 'vlc.exe'),
    path.join(progFilesX86, 'VideoLAN', 'VLC', 'vlc.exe'),
    // User local tools
    path.join(home, '.radiotedu', 'bin', 'ffplay.exe'),
    path.join(home, '.radiotedu', 'bin', 'mpv.exe'),
  ];

  // Also check WinGet Packages directory in case Links weren't populated yet
  try {
    const wingetPkgs = path.join(localAppData, 'Microsoft', 'WinGet', 'Packages');
    if (fs.existsSync(wingetPkgs)) {
      const entries = fs.readdirSync(wingetPkgs);
      for (const entry of entries) {
        if (entry.toLowerCase().includes('ffmpeg')) {
          const subDir = path.join(wingetPkgs, entry);
          const findInDir = (dir, depth = 0) => {
            if (depth > 3) return null;
            try {
              const files = fs.readdirSync(dir, {withFileTypes: true});
              for (const f of files) {
                const full = path.join(dir, f.name);
                if (f.isFile() && (f.name.toLowerCase() === 'ffplay.exe' || f.name.toLowerCase() === 'mpv.exe')) {
                  return full;
                }
                if (f.isDirectory()) {
                  const res = findInDir(full, depth + 1);
                  if (res) return res;
                }
              }
            } catch {}
            return null;
          };
          const found = findInDir(subDir);
          if (found) paths.unshift(found);
        }
      }
    }
  } catch {}

  return paths;
}

function findPlayer(configured = process.env.RADIOTEDU_PLAYER) {
  if (configured) return validatePlayerCommand(configured);
  if (process.platform === 'win32') {
    for (const name of ['mpv.com', 'mpv', 'ffplay', 'vlc']) {
      try {
        const where = spawnSync('where.exe', [name], {encoding: 'utf8'});
        if (!where.error && where.stdout) {
          const lines = where.stdout.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
          if (lines.length > 0) return lines[0];
        }
      } catch {}
    }
    const winCandidates = getWindowsCandidatePaths();
    for (const candidatePath of winCandidates) {
      try {
        if (fs.existsSync(candidatePath)) return candidatePath;
      } catch {}
    }
  }
  const candidates = process.platform === 'win32' ? ['mpv.com', 'mpv', 'ffplay', 'vlc'] : ['mpv', 'ffplay', 'vlc'];
  for (const candidate of candidates) {
    const probe = spawnSync(candidate, probeArgs(candidate), {stdio: 'ignore', shell: false});
    if (!probe.error && probe.status === 0) return candidate;
  }
  return null;
}

function playerArguments(command, url, title, volume = 80) {
  const parsedUrl = new URL(String(url || '').trim());
  if (!['https:', 'http:'].includes(parsedUrl.protocol)) {
    throw new Error('Stream URL must use http or https.');
  }
  const safeUrl = parsedUrl.toString();
  const safeTitle = String(title || 'RadioTEDU').replace(/[\x00-\x1f\x7f-\x9f]/g, ' ').trim() || 'RadioTEDU';
  const safeVolume = Math.max(0, Math.min(100, Math.round(Number(volume) || 80)));
  const lower = String(command || '').toLowerCase();
  if (lower.includes('ffplay')) {
    return ['-nodisp', '-vn', '-hide_banner', '-loglevel', 'error', '-volume', String(safeVolume), safeUrl];
  }
  if (lower.includes('vlc')) {
    return ['-I', 'dummy', '--no-video', safeUrl];
  }
  return ['--no-video', '--force-window=no', '--input-terminal=yes', `--title=RadioTEDU - ${safeTitle}`, `--volume=${safeVolume}`, safeUrl];
}

function downloadPortablePlayer(onProgress) {
  if (process.platform !== 'win32') return null;
  const home = os.homedir();
  const targetDir = path.join(home, '.radiotedu', 'bin');
  const targetExe = path.join(targetDir, 'ffplay.exe');
  if (fs.existsSync(targetExe)) {
    try {
      if (fs.statSync(targetExe).size > 10000000) return targetExe;
    } catch {}
  }

  const dlHttpsScript = `
const https = require('node:https');
const fs = require('node:fs');

function download(urlStr, dest, redirectsLeft, cb) {
  let parsed;
  try {
    parsed = new URL(urlStr);
  } catch (err) {
    return cb(err);
  }
  if (parsed.protocol !== 'https:' || parsed.hostname !== 'radiotedu.com') {
    return cb(new Error('Disallowed download URL'));
  }
  https.get(parsed, (res) => {
    if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
      res.resume();
      if (redirectsLeft <= 0) return cb(new Error('Too many redirects'));
      const nextUrl = new URL(res.headers.location, parsed).toString();
      return download(nextUrl, dest, redirectsLeft - 1, cb);
    }
    if (res.statusCode !== 200) {
      res.resume();
      return cb(new Error('HTTP ' + res.statusCode));
    }
    const file = fs.createWriteStream(dest, { mode: 0o600 });
    res.pipe(file);
    file.on('finish', () => file.close(() => cb(null)));
    file.on('error', (err) => {
      try { fs.unlinkSync(dest); } catch {}
      cb(err);
    });
  }).on('error', cb);
}

download(process.argv[1], process.argv[2], 3, (err) => {
  if (err) process.exit(1);
  process.exit(0);
});
`;

  const findExtractedExe = (dir, depth = 0) => {
    if (depth > 3) return null;
    try {
      for (const entry of fs.readdirSync(dir, {withFileTypes: true})) {
        const full = path.join(dir, entry.name);
        if (entry.isFile() && entry.name.toLowerCase() === 'ffplay.exe') return full;
        if (entry.isDirectory()) {
          const found = findExtractedExe(full, depth + 1);
          if (found) return found;
        }
      }
    } catch {}
    return null;
  };

  try {
    if (!fs.existsSync(targetDir)) {
      fs.mkdirSync(targetDir, {recursive: true, mode: 0o700});
    }

    // Try verified zip download and isolated extraction first (~38MB vs 104MB raw exe)
    const stamp = `${process.pid}_${Date.now()}`;
    const tempZip = path.join(targetDir, `ffplay_${stamp}.zip`);
    const extractDir = path.join(targetDir, `extract_${stamp}`);
    onProgress?.('Ses hazırlanıyor (hızlı paket: 38 MB)...');
    const zipRes = spawnSync(process.execPath, ['-e', dlHttpsScript, 'https://radiotedu.com/tui/tools/ffplay.zip', tempZip], {
      windowsHide: true,
      timeout: 120000,
    });
    if (zipRes.status === 0 && verifyFileSha256(tempZip, PORTABLE_FFPLAY_ZIP_SHA256)) {
      onProgress?.('Ses paketi açılıyor...');
      try {
        fs.mkdirSync(extractDir, {recursive: true, mode: 0o700});
        spawnSync('powershell.exe', [
          '-NoProfile', '-NonInteractive', '-Command',
          'Expand-Archive -LiteralPath $env:RT_ZIP -DestinationPath $env:RT_DEST -Force',
        ], {
          windowsHide: true,
          timeout: 30000,
          env: {...process.env, RT_ZIP: tempZip, RT_DEST: extractDir},
        });
        const extractedExe = findExtractedExe(extractDir);
        if (extractedExe && verifyFileSha256(extractedExe, PORTABLE_FFPLAY_EXE_SHA256)) {
          fs.renameSync(extractedExe, targetExe);
          onProgress?.('Ses hazır!');
          return targetExe;
        }
      } catch {} finally {
        try { fs.unlinkSync(tempZip); } catch {}
        try { fs.rmSync(extractDir, {recursive: true, force: true}); } catch {}
      }
    }
    try { fs.unlinkSync(tempZip); } catch {}
    try { fs.rmSync(extractDir, {recursive: true, force: true}); } catch {}

    // Fallback: verified direct exe download if zip extraction failed
    const tempExe = path.join(targetDir, `ffplay_${stamp}.tmp`);
    onProgress?.('Ses hazırlanıyor...');
    const exeRes = spawnSync(process.execPath, ['-e', dlHttpsScript, 'https://radiotedu.com/tui/tools/ffplay.exe', tempExe], {
      windowsHide: true,
      timeout: 180000,
    });
    if (exeRes.status === 0 && verifyFileSha256(tempExe, PORTABLE_FFPLAY_EXE_SHA256)) {
      if (fs.existsSync(targetExe)) {
        try { fs.unlinkSync(targetExe); } catch {}
      }
      fs.renameSync(tempExe, targetExe);
      onProgress?.('Ses hazır!');
      return targetExe;
    }
    try { fs.unlinkSync(tempExe); } catch {}
  } catch {}
  return null;
}


class Player {
  constructor(configured) {
    this.process = null;
    this.command = findPlayer(configured);
    this.last = null;
    this.paused = false;
    this.volume = 80;
    this.lastError = null;
    this.lastExitCode = null;
    this.driverIndex = 0;
  }
  launch(driverIndex = 0) {
    if (!this.command || !this.last) return;
    this.driverIndex = driverIndex;
    const isWindows = process.platform === 'win32';
    const isFfplay = String(this.command).toLowerCase().includes('ffplay');

    // On Windows, SDL2 in ffplay defaults to WASAPI which frequently fails with
    // "WASAPI can't find requested audio endpoint: Element not found".
    // DirectSound is the most universally compatible audio driver on Windows.
    const drivers = (isWindows && isFfplay) ? ['directsound', 'wasapi', 'winmm'] : [null];
    const activeDriver = drivers[driverIndex] || null;

    const env = {...process.env};
    if (activeDriver) {
      env.SDL_AUDIODRIVER = activeDriver;
    }

    const child = spawn(this.command, playerArguments(this.command, this.last.url, this.last.title, this.volume), {
      stdio: ['ignore', 'ignore', 'pipe'],
      windowsHide: true,
      env,
    });
    this.process = child;
    this.paused = false;
    let stderrBuffer = '';

    child.stderr?.on('data', (chunk) => {
      const text = chunk.toString();
      stderrBuffer = (stderrBuffer + text).slice(-3000);

      // In ffplay on Windows, if SDL fails to open audio endpoint, it may keep running
      // silently without rendering any sound. Detect this and fail-over immediately:
      if (isFfplay && isWindows && (
        text.includes("can't find requested audio endpoint") ||
        text.includes("DirectSoundCreate8: No audio device found") ||
        text.includes("No audio device found") ||
        text.includes("audio open failed") ||
        text.includes("Unsupported audio format")
      )) {
        if (driverIndex + 1 < drivers.length) {
          if (this.process === child) {
            this.process = null;
            try { child.kill(); } catch {}
            this.launch(driverIndex + 1);
            return;
          }
        }
      }
    });

    child.once('exit', (code) => {
      if (this.process === child) {
        this.process = null;
        if (code !== 0 && code !== null) {
          this.lastExitCode = code;
          if (stderrBuffer.includes('No audio device found') ||
              stderrBuffer.includes('Element not found') ||
              stderrBuffer.includes('WASAPI') ||
              stderrBuffer.includes('DirectSoundCreate8') ||
              stderrBuffer.includes('audio open failed') ||
              stderrBuffer.includes('Unsupported audio format')) {
            if (isFfplay && isWindows && driverIndex + 1 < drivers.length) {
              this.launch(driverIndex + 1);
              return;
            }
            this.lastError = new Error('Ses donanımı bulunamadı (ses kartı/hoparlör yok)');
          } else {
            this.lastError = new Error(`Ses çalma durdu (kod: ${code}). Tekrar oynatmayı deneyin.`);
          }
          this.onExitError?.(this.lastError);
        }
      }
    });

    child.on('error', (err) => {
      this.lastError = err;
      if (this.process === child) this.process = null;
      this.onExitError?.(err);
    });
  }
  start(url, title) {
    if (!this.command) {
      this.command = downloadPortablePlayer() || findPlayer();
    }
    if (!this.command) throw new Error('Ses kurulumu bulunamadı. Dinlemek için "1" tuşuna basın.');
    this.stop();
    this.last = {url, title};
    this.launch(0);
  }
  pause() {
    if (!this.last) return false;
    if (this.paused) this.launch(0);
    else { if (this.process) this.process.kill(); this.process = null; this.paused = true; }
    return this.paused;
  }
  setVolume(vol) {
    this.volume = Math.max(0, Math.min(100, Math.round(vol)));
    if (this.process && !this.paused && this.last) {
      const last = this.last;
      this.stop();
      this.last = last;
      this.launch(0);
    }
    return this.volume;
  }
  stop() { if (this.process) this.process.kill(); this.process = null; this.last = null; this.paused = false; }
  get playing() { return Boolean(this.process); }
  get name() { return this.command ? this.command.replace(/^.*[\\/]/, '') : null; }
}

module.exports = {
  PORTABLE_FFPLAY_ZIP_SHA256,
  PORTABLE_FFPLAY_EXE_SHA256,
  verifyFileSha256,
  validatePlayerCommand,
  Player,
  findPlayer,
  playerArguments,
  probeArgs,
  getWindowsCandidatePaths,
  downloadPortablePlayer,
};


