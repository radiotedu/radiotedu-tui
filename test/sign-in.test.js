const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'radiotedu-sign-in-test-'));
process.env.APPDATA = tempRoot;
process.env.XDG_CONFIG_HOME = tempRoot;
process.env.HOME = tempRoot;

const {cleanEmail, isEmail, friendlyError} = require('../src/typed-input');
const api = require('../src/api');
const {loadAuth, saveAuth, clearAuth} = require('../src/store');
const {runTui} = require('../src/tui');

test.after(() => fs.rmSync(tempRoot, {recursive: true, force: true}));
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const reply = (status, body) => ({ok: status < 400, status, text: async () => JSON.stringify(body), json: async () => body});

test('pasted e-mail addresses are cleaned', () => {
  assert.equal(cleanEmail('  K\u0130M.Jale-x_1@TEDU.edu.tr\u200b '), 'kim.jale-x_1@tedu.edu.tr');
  assert.equal(cleanEmail('mailto:a@b.com'), 'a@b.com');
  assert.equal(isEmail('a@b'), false);
  assert.match(friendlyError(new TypeError('fetch failed')), /ulaşılamadı/);
  assert.equal(friendlyError(new Error('Başka bir şey')), 'Başka bir şey');
});

test('a wrong password or a dropped connection keeps the saved session', async () => {
  saveAuth({access_token: 'old', refresh_token: 'old-refresh', user: null});
  const calls = [];
  global.fetch = async (url, options) => { calls.push({url, options}); return reply(401, {error: 'Invalid credentials'}); };
  await assert.rejects(api.login('a@b.com', 'x'), {message: 'Invalid credentials', status: 401});
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://radiotedu.com/jukebox/api/v1/auth/login');
  assert.equal(calls[0].options.headers.Authorization, undefined);
  assert.equal(loadAuth().access_token, 'old');

  global.fetch = async url => { if (url.includes('/auth/refresh')) throw new TypeError('fetch failed'); return reply(401, {error: 'Invalid or expired token'}); };
  await assert.rejects(api.me());
  assert.equal(loadAuth().access_token, 'old');
});

test('password sessions are renewed by the service that issued them', async () => {
  saveAuth({access_token: 'old', refresh_token: 'legacy', user: null});
  const urls = [];
  global.fetch = async (url, options) => {
    urls.push(url);
    if (url.includes('/social/api/v1/auth/refresh')) return reply(401, {error: 'Invalid refresh token'});
    if (url.includes('/jukebox/api/v1/auth/refresh')) return reply(200, {data: {access_token: 'new', refresh_token: 'new-refresh'}});
    return options.headers.Authorization === 'Bearer new' ? reply(200, {data: {id: '1'}}) : reply(401, {error: 'Invalid or expired token'});
  };
  assert.equal((await api.me()).id, '1');
  assert.equal(loadAuth().refresh_token, 'new-refresh');

  global.fetch = async () => reply(401, {error: 'Invalid refresh token'});
  await assert.rejects(api.me());
  assert.equal(loadAuth(), null);
});

test('logout revokes the session on the server', async () => {
  saveAuth({access_token: 'a', refresh_token: 'r', user: null});
  const sent = [];
  global.fetch = async (url, options) => { sent.push([url, JSON.parse(options.body)]); return reply(200, {data: {}}); };
  await api.logout();
  assert.deepEqual(sent, ['social', 'jukebox'].map(name => [`https://radiotedu.com/${name}/api/v1/auth/logout`, {refresh_token: 'r'}]));
  assert.equal(loadAuth(), null);
});

async function openTui(options, steps) {
  const write = process.stdout.write;
  let screen = '';
  // The test runner reports through the same stream, as buffers.
  process.stdout.write = (text, ...rest) => { if (typeof text !== 'string') return write.call(process.stdout, text, ...rest); screen = text; return true; };
  const type = async text => { process.stdin.emit('data', Buffer.from(text)); await wait(20); };
  let quits = 0;
  const done = runTui({stations: [{id: 'radio', name: 'RadioTEDU', qualities: ['normal']}], onPlay: async () => {}, onVolume: () => 80, onPause: async () => false, onLogout: async () => null, onAccount: async () => null, onQuit: () => { quits += 1; }, ...options});
  try {
    await steps(type, () => screen);
    await type('\u0003');
    await done;
  } finally {
    process.stdout.write = write;
    process.stdin.pause();
  }
  assert.equal(quits, 1);
}

test('sign-in form accepts every typed character and one attempt at a time', async () => {
  const attempts = [];
  let finish;
  await openTui({onLoginCreds: (email, password) => { attempts.push([email, password]); return new Promise((resolve, reject) => { finish = {resolve, reject}; }); }}, async (type, screen) => {
    await type('l'); await type('2');
    await type(' J.Kaya-k_j+1@tedu\n');
    assert.match(screen(), /e-postayı tam yaz/);
    await type('.edu.tr'); await type('\r');
    await type('\x1b[3~');
    await type('kj-_+= Şğ');
    await type('\r'); await type('\r');
    assert.deepEqual(attempts, [['j.kaya-k_j+1@tedu.edu.tr', 'kj-_+= Şğ']]);
    finish.reject(new Error('Invalid credentials')); await wait(20);
    assert.match(screen(), /E-posta ya da şifre yanlış/);
    await type('\r');
    assert.equal(attempts.length, 2);
    await type('\x1b');
    finish.reject(new Error('Invalid credentials')); await wait(20);
  });
});

test('browser approval survives a network drop and R asks for a new code', async () => {
  const polls = [() => { throw new TypeError('fetch failed'); }, () => ({status: 'denied'}), () => ({status: 'approved', user: {label: 'Jale'}})];
  let starts = 0;
  await openTui({
    onLoginDeviceStart: async () => ({deviceToken: 't', userCode: `KOD${++starts}-AAAA`, verificationUrl: 'https://radiotedu.com/device', expiresIn: 600, interval: 0.03}),
    onLoginDevicePoll: async () => polls.shift()(),
  }, async (type, screen) => {
    await type('l'); await type('1'); await wait(150);
    assert.match(screen(), /reddedildi/);
    await type('r');
    assert.equal(starts, 2);
    await wait(150);
    assert.doesNotMatch(screen(), /WEB İLE GİRİŞ/);
  });
});
