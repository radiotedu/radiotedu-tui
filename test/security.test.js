const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'radiotedu-sec-test-'));
process.env.APPDATA = tempRoot;
process.env.XDG_CONFIG_HOME = tempRoot;
process.env.HOME = tempRoot;

const {
  PORTABLE_FFPLAY_ZIP_SHA256,
  PORTABLE_FFPLAY_EXE_SHA256,
  verifyFileSha256,
  validatePlayerCommand,
  playerArguments,
} = require('../src/player');
const {validateApiBase, validateVerificationUrl} = require('../src/api');
const {readIcecastMetadata} = require('../src/metadata');
const {dataDir, saveAuth, loadAuth, clearAuth} = require('../src/store');

test.after(() => fs.rmSync(tempRoot, {recursive: true, force: true}));

test('verifyFileSha256 verifies exact SHA-256 and rejects mismatches', () => {
  const sample = path.join(tempRoot, 'sample.bin');
  const data = Buffer.from('radiotedu-security-check');
  fs.writeFileSync(sample, data);
  const digest = crypto.createHash('sha256').update(data).digest('hex');

  assert.equal(verifyFileSha256(sample, digest), true);
  assert.equal(verifyFileSha256(sample, '0'.repeat(64)), false);
  assert.equal(verifyFileSha256(sample, 'invalid'), false);
  assert.match(PORTABLE_FFPLAY_ZIP_SHA256, /^[a-f0-9]{64}$/);
  assert.match(PORTABLE_FFPLAY_EXE_SHA256, /^[a-f0-9]{64}$/);
});

test('validatePlayerCommand allows only supported audio player binaries', () => {
  assert.equal(validatePlayerCommand('mpv'), 'mpv');
  const samplePlayer = path.join(tempRoot, 'ffplay.exe');
  assert.equal(validatePlayerCommand(samplePlayer), samplePlayer);
  assert.equal(validatePlayerCommand('/usr/bin/vlc'), '/usr/bin/vlc');
  assert.throws(() => validatePlayerCommand('cmd.exe'), /Unsupported audio player/);
  assert.throws(() => validatePlayerCommand('powershell.exe'), /Unsupported audio player/);
  assert.throws(() => validatePlayerCommand('/bin/sh'), /Unsupported audio player/);
});

test('playerArguments rejects non-HTTP(S) and flag-like stream URLs', () => {
  assert.throws(() => playerArguments('mpv', 'file:///etc/passwd', 'Test'), /http or https/);
  assert.throws(() => playerArguments('mpv', '--eval=evil', 'Test'));
  const args = playerArguments('mpv', 'https://stream.radiotedu.com/radio', 'Main\x1b]0;pwn\x07', 120);
  assert.ok(args.includes('--volume=100'));
  assert.ok(!args.some(a => /[\x00-\x1f]/.test(a)));
});

test('validateApiBase blocks remote cleartext HTTP and allows HTTPS or loopback', () => {
  assert.equal(validateApiBase('https://radiotedu.com/social/api/v1/', 'https://fallback.example'), 'https://radiotedu.com/social/api/v1');
  assert.equal(validateApiBase('http://127.0.0.1:3060/api/v1', 'https://fallback.example'), 'http://127.0.0.1:3060/api/v1');
  assert.equal(validateApiBase('http://localhost:3000/api/v1', 'https://fallback.example'), 'http://localhost:3000/api/v1');
  assert.throws(() => validateApiBase('http://evil.example/api/v1', 'https://fallback.example'), /must use HTTPS/);
  assert.throws(() => validateApiBase('ftp://radiotedu.com/api', 'https://fallback.example'), /must use HTTPS/);
});

test('validateVerificationUrl enforces official host, HTTPS, and /device path', () => {
  assert.equal(
    validateVerificationUrl('https://radiotedu.com/device?code=AB12-CD34'),
    'https://radiotedu.com/device?code=AB12-CD34',
  );
  assert.throws(() => validateVerificationUrl('https://phishing.example/device?code=AB12'), /unexpected host/);
  assert.throws(() => validateVerificationUrl('http://radiotedu.com/device?code=AB12'), /must use HTTPS/);
  assert.throws(() => validateVerificationUrl('https://radiotedu.com/admin'), /unexpected path/);
});

test('readIcecastMetadata ignores oversized icy-metaint headers safely', async () => {
  const prevFetch = global.fetch;
  let readCalled = false;
  global.fetch = async () => ({
    headers: {
      get: (k) => {
        const key = k.toLowerCase();
        if (key === 'icy-name') return 'RadioTEDU';
        if (key === 'icy-metaint') return '999999999';
        return null;
      },
    },
    body: {
      getReader: () => {
        readCalled = true;
        return {read: async () => ({done: true})};
      },
    },
  });
  try {
    const res = await readIcecastMetadata('https://stream.radiotedu.com/radio');
    assert.deepEqual(res, {title: null, station: 'RadioTEDU'});
    assert.equal(readCalled, false);
  } finally {
    global.fetch = prevFetch;
  }
});

test('store atomic write round-trips auth safely without leftover tmp files', () => {
  saveAuth({access_token: 'tok-1', refresh_token: 'ref-1', user: {id: 'u-1'}});
  assert.deepEqual(loadAuth(), {access_token: 'tok-1', refresh_token: 'ref-1', user: {id: 'u-1'}});
  const files = fs.readdirSync(dataDir());
  assert.ok(!files.some(f => f.endsWith('.tmp')));
  clearAuth();
  assert.equal(loadAuth(), null);
});
