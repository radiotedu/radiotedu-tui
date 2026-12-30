const {StringDecoder} = require('node:string_decoder');
const {cleanEmail, isEmail, friendlyError} = require('./typed-input');
const {version} = require('../package.json');
const {buildFrame, mouseAction} = require('./layout');
const {moveSelection, initialFavorites, toggleFavorite, cycleSleep, consumeSleep} = require('./listening');
const readline = require('node:readline');

const ESC = '\x1b[';

// Professional Palette (OpenCode slate / Catppuccin / Spotify Studio)
const C = {
  reset: '\x1b[0m',
  bold: '\x1b[1m',
  dim: '\x1b[2m',
  italic: '\x1b[3m',
  // Brand & Accents
  red: '\x1b[38;2;229;9;20m',          // RadioTEDU Signature Crimson
  brightRed: '\x1b[38;2;255;85;85m',
  spotifyGreen: '\x1b[38;2;30;215;96m', // Spotify Studio Emerald
  green: '\x1b[38;2;80;250;123m',
  gold: '\x1b[38;2;241;196;15m',        // Classical & Gold Currency
  amber: '\x1b[38;2;255;184;108m',
  purple: '\x1b[38;2;189;147;249m',     // Jazz Bebop
  cyan: '\x1b[38;2;139;233;253m',       // Lo-Fi & Audio Spectrum
  brightCyan: '\x1b[38;2;0;229;255m',
  orange: '\x1b[38;2;255;121;198m',     // Rock
  yellow: '\x1b[38;2;241;250;140m',     // Energize
  white: '\x1b[38;2;248;248;242m',
  gray: '\x1b[38;2;140;145;160m',
  darkGray: '\x1b[38;2;98;104;128m',
  slateBorder: '\x1b[38;2;68;71;90m',   // OpenCode sleek slate border
  activeBorder: '\x1b[38;2;30;215;96m', // Active focused border
  // Backgrounds
  bgActiveRow: '\x1b[48;2;40;42;54m',
  bgTabActive: '\x1b[48;2;30;215;96m\x1b[38;2;15;15;20;1m',
  bgTabInactive: '\x1b[48;2;40;42;54m\x1b[38;2;180;185;200m',
};

function stationColor(id) {
  switch (String(id || '').toLowerCase()) {
    case 'radio': return C.red;
    case 'classic': return C.gold;
    case 'cazz':
    case 'jazz': return C.purple;
    case 'lofi': return C.cyan;
    case 'energize': return C.yellow;
    case 'rock': return C.amber;
    case 'en': return C.brightCyan;
    case 'fr': return C.orange;
    case 'spark': return C.green;
    default: return C.white;
  }
}

function stationGenre(id) {
  switch (String(id || '').toLowerCase()) {
    case 'radio': return 'Flagship Main';
    case 'classic': return 'Symphonic 24b';
    case 'cazz':
    case 'jazz': return 'Bebop & Soul';
    case 'lofi': return 'Chillhop Beats';
    case 'energize': return 'Workout EDM';
    case 'rock': return 'Classic & Alt';
    case 'en': return 'Campus English';
    case 'fr': return 'Campus French';
    case 'spark': return 'Audience Vote';
    default: return 'Live Broadcast';
  }
}

function stationFormat(station) {
  if (station.qualities.includes('flac')) return 'FLAC 24b';
  if (station.id === 'spark') return 'OGG OPUS';
  if (station.id === 'en' || station.id === 'fr') return 'MP3 192k';
  return 'HE-AACv2';
}

function stripAnsi(str) {
  return String(str || '').replace(/\x1b\[[0-9;]*[a-zA-Z]/g, '');
}

function padVisible(content, targetWidth) {
  const visibleLen = stripAnsi(content).length;
  const pad = Math.max(0, targetWidth - visibleLen);
  return content + ' '.repeat(pad);
}

function truncateVisible(str, maxLen) {
  const plain = stripAnsi(str);
  if (plain.length <= maxLen) return str;
  return plain.slice(0, Math.max(1, maxLen - 1)) + '…';
}

// ---------------------------------------------------------
// Real-Time 32-Band Audio Spectrum Engine with Peak-Hold Decay
// ---------------------------------------------------------
const peakHold = [];
const peakHoldTicks = [];

function generateStudioSpectrum(tick, numBands, maxHeight, isPlaying) {
  const heights = [];

  for (let i = 0; i < numBands; i++) {
    if (!isPlaying) {
      heights.push(0);
      if (peakHold[i] > 0) peakHold[i] = Math.max(0, peakHold[i] - 0.4);
      continue;
    }

    const freqFactor = i / numBands;
    // Multi-octave harmonic simulation:
    // Sub-bass (0..3), Bass (4..8), Mids (9..18), Highs (19..numBands-1)
    const wave1 = Math.sin(tick * 0.38 + i * 0.35) * 0.42;
    const wave2 = Math.cos(tick * 0.22 - i * 0.48) * 0.36;
    const wave3 = Math.sin(tick * 0.65 + i * 0.85) * 0.20;
    const beatPulse = (tick % 8 < 2) ? (0.28 * (1 - freqFactor * 0.65)) : 0;
    const highSparkle = Math.sin(tick * 1.1 + i * 1.4) * 0.16 * freqFactor;
    const raw = 0.35 + wave1 + wave2 + wave3 + beatPulse + highSparkle;
    const normalized = Math.max(0.05, Math.min(1.0, raw));
    const h = Math.round(normalized * maxHeight);
    heights.push(h);

    // Peak-hold update
    if (!peakHold[i] || h >= peakHold[i]) {
      peakHold[i] = h;
      peakHoldTicks[i] = tick;
    } else if (tick - (peakHoldTicks[i] || 0) > 3) {
      // Decay peak downward smoothly
      peakHold[i] = Math.max(h, peakHold[i] - 1);
    }
  }

  // Generate ASCII / Unicode rows from top down to 1
  const rows = [];
  for (let h = maxHeight; h >= 1; h--) {
    let row = '';
    for (let i = 0; i < numBands; i++) {
      const val = heights[i];
      const peak = Math.round(peakHold[i] || 0);

      let col = C.spotifyGreen;
      if (h >= Math.floor(maxHeight * 0.85)) col = C.brightRed;
      else if (h >= Math.floor(maxHeight * 0.60)) col = C.yellow;
      else if (h >= Math.floor(maxHeight * 0.30)) col = C.cyan;

      if (val >= h) {
        row += `${col}█ ${C.reset}`;
      } else if (val === h - 1 && val > 0) {
        row += `${col}▄ ${C.reset}`;
      } else if (peak === h && isPlaying) {
        row += `${C.white}• ${C.reset}`; // Floating peak hold dot
      } else {
        row += '  ';
      }
    }
    rows.push(row);
  }

  return rows;
}

function renderModalLines(modal, totalCols, maxRows) {
  const modalW = Math.min(68, totalCols - 4);
  const padLeft = ' '.repeat(Math.max(0, Math.floor((totalCols - modalW) / 2)));
  const innerW = modalW - 4;
  const boxLines = [];

  const wrapLine = (content) => {
    return padVisible(`${padLeft}${C.gold}│${C.reset} ${padVisible(content, innerW)} ${C.gold}│${C.reset}`, totalCols);
  };

  if (modal.type === 'choice') {
    boxLines.push(padVisible(`${padLeft}${C.gold}╭─ 🔐 RADIOTEDU SIGN IN // HESAP GİRİŞİ ${'─'.repeat(Math.max(0, modalW - 41))}╮${C.reset}`, totalCols));
    boxLines.push(wrapLine(`  ${C.bold}Lütfen oturum açma yöntemini seçin:${C.reset}`));
    boxLines.push(wrapLine(''));
    boxLines.push(wrapLine(`  ${C.spotifyGreen}${C.bold}[1]${C.reset} 🌐 ${C.white}Tarayıcı ile Hızlı Oturum Aç (Otomatik Onay)${C.reset}`));
    boxLines.push(wrapLine(`  ${C.yellow}${C.bold}[2]${C.reset} 📧 ${C.white}RadioTEDU Hesabı (E-Posta & Şifre)${C.reset}`));
    boxLines.push(wrapLine(`      ${C.gray}TEDÜ / ERP hesabı: çıkıp ${C.white}radiotedu login --tedu${C.gray} yaz${C.reset}`));
    boxLines.push(wrapLine(''));
    boxLines.push(wrapLine(`  ${C.darkGray}${'─'.repeat(innerW - 4)}${C.reset}`));
    boxLines.push(wrapLine(`  ${C.gray}Klavyeden ${C.white}[1]${C.gray} veya ${C.white}[2]${C.gray}'ye bas  ·  ${C.white}[Esc]${C.gray} İptal${C.reset}`));
    boxLines.push(padVisible(`${padLeft}${C.gold}╰${'─'.repeat(modalW - 2)}╯${C.reset}`, totalCols));
  } else if (modal.type === 'device_poll') {
    boxLines.push(padVisible(`${padLeft}${C.gold}╭─ 🌐 RADIOTEDU WEB İLE GİRİŞ ${'─'.repeat(Math.max(0, modalW - 32))}╮${C.reset}`, totalCols));
    boxLines.push(wrapLine(`  ${C.gray}1. Tarayıcınızda onay sayfası açıldı:${C.reset}`));
    const urlDisplay = truncateVisible(modal.url || 'https://radiotedu.com/device', innerW - 6);
    boxLines.push(wrapLine(`     ${C.cyan}${urlDisplay}${C.reset}`));
    boxLines.push(wrapLine(''));
    boxLines.push(wrapLine(`  ${C.gray}2. Oturum Onay Kodu:${C.reset}`));
    boxLines.push(wrapLine(`     ${C.spotifyGreen}${C.bold}[ ${modal.userCode || '--------'} ]${C.reset}`));
    boxLines.push(wrapLine(''));
    const statusText = modal.status
      ? (modal.status.includes('Hata') || modal.retry
          ? `${C.brightRed}⚠️ ${modal.status}${C.reset}`
          : `${C.yellow}⏳ ${modal.status}${C.reset}`)
      : `${C.yellow}⏳ Tarayıcıda onay bekleniyor...${C.reset}`;
    boxLines.push(wrapLine(`  ${statusText}`));
    boxLines.push(wrapLine(`  ${C.darkGray}(Sayfada onayladığında terminal kendiliğinden bağlanır)${C.reset}`));
    boxLines.push(wrapLine(''));
    boxLines.push(wrapLine(`  ${C.gray}${C.white}[O]${C.gray} Sayfayı Tekrar Aç  ·  ${C.white}[R]${C.gray} Yeni Kod  ·  ${C.white}[Esc]${C.gray} İptal${C.reset}`));
    boxLines.push(padVisible(`${padLeft}${C.gold}╰${'─'.repeat(modalW - 2)}╯${C.reset}`, totalCols));
  } else if (modal.type === 'creds') {
    boxLines.push(padVisible(`${padLeft}${C.gold}╭─ 📧 RADIOTEDU HESAP GİRİŞİ ${'─'.repeat(Math.max(0, modalW - 30))}╮${C.reset}`, totalCols));
    boxLines.push(wrapLine(`  ${C.gray}RadioTEDU e-posta ve şifrenizi girin:${C.reset}`));
    boxLines.push(wrapLine(''));

    const isEmail = modal.field === 'email';
    const isPass = modal.field === 'password';
    const emailCursor = isEmail ? `${C.spotifyGreen}█${C.reset}` : '';
    const passCursor = isPass ? `${C.spotifyGreen}█${C.reset}` : '';

    const emailBorder = isEmail ? C.spotifyGreen : C.darkGray;
    const passBorder = isPass ? C.spotifyGreen : C.darkGray;

    const emailVal = truncateVisible(modal.email || '', 34) + emailCursor;
    const passVal = '•'.repeat(Math.min(34, (modal.password || '').length)) + passCursor;

    boxLines.push(wrapLine(`  E-Posta : ${emailBorder}[${C.reset} ${padVisible(emailVal, 36)} ${emailBorder}]${C.reset}`));
    boxLines.push(wrapLine(`  Şifre   : ${passBorder}[${C.reset} ${padVisible(passVal, 36)} ${passBorder}]${C.reset}`));
    boxLines.push(wrapLine(''));
    boxLines.push(wrapLine(`  ${C.darkGray}[Tab] Alan Değiştir  ·  [Enter] Giriş Yap  ·  [Esc] İptal${C.reset}`));

    const statusText = modal.status
      ? (modal.status.includes('Hata') ? `${C.brightRed}⚠️ ${modal.status}${C.reset}` : `${C.yellow}⏳ ${modal.status}${C.reset}`)
      : '';
    boxLines.push(wrapLine(`  ${statusText}`));
    boxLines.push(padVisible(`${padLeft}${C.gold}╰${'─'.repeat(modalW - 2)}╯${C.reset}`, totalCols));
  } else if (modal.type === 'audio_engine_missing') {
    boxLines.push(padVisible(`${padLeft}${C.brightRed}╭─ ♪ SES KURULUMU GEREKLİ ${'─'.repeat(Math.max(0, modalW - 32))}╮${C.reset}`, totalCols));
    boxLines.push(wrapLine(`  ${C.bold}Canlı radyoyu dinlemek için tek dokunuşluk ses kurulumu gerekli.${C.reset}`));
    boxLines.push(wrapLine(''));
    boxLines.push(wrapLine(`  ${C.white}Ses bileşeni henüz hazır değil. İnternet açıkken tek tuşla kurulur.${C.reset}`));
    boxLines.push(wrapLine(''));
    boxLines.push(wrapLine(`  ${C.spotifyGreen}${C.bold}[1]${C.reset} ⬇️ ${C.white}Sesi otomatik kur (~6 sn) [Önerilen]${C.reset}`));
    boxLines.push(wrapLine(''));
    boxLines.push(wrapLine(`  ${C.darkGray}${'─'.repeat(innerW - 4)}${C.reset}`));
    boxLines.push(wrapLine(`  ${C.gray}Kurmak için ${C.white}[1]${C.gray} veya ${C.white}[Enter]${C.gray}'a basın  ·  ${C.white}[Esc]${C.gray} İptal${C.reset}`));
    boxLines.push(padVisible(`${padLeft}${C.brightRed}╰${'─'.repeat(modalW - 2)}╯${C.reset}`, totalCols));
  }

  while (boxLines.length < maxRows) {
    boxLines.push(' '.repeat(totalCols));
  }
  return boxLines;
}

let vizTick = 0;

function draw(state) {
  const columns = process.stdout.columns || 100;
  const rows = process.stdout.rows || 30;
  const frame = buildFrame(state, {columns, rows});
  state.lastFrame = frame;
  process.stdout.write(`${ESC}H${frame.lines.join('\n')}${ESC}J${ESC}0m`);
}

function parseInput(buffer) {
  const input = buffer.toString('utf8');
  if (input === '\u0003') return {type: 'key', key: 'q', ctrlC: true};
  if (input === '\x1b') return {type: 'key', key: 'escape'};
  if (input === '\x7f' || input === '\b' || input === '\x08') return {type: 'key', key: 'backspace'};
  if (input === '\x1b[A') return {type: 'key', key: 'up'};
  if (input === '\x1b[B') return {type: 'key', key: 'down'};
  // Shortcuts that are also ordinary text keep the typed character for the sign-in fields.
  if (input === 'k') return {type: 'key', key: 'up', raw: input};
  if (input === 'j') return {type: 'key', key: 'down', raw: input};
  if (input === '\x1b[C') return {type: 'key', key: 'right'};
  if (input === '\x1b[D') return {type: 'key', key: 'left'};
  if (input === '\r' || input === '\n') return {type: 'key', key: 'enter'};
  if (input === ' ') return {type: 'key', key: 'space'};
  if (input === '\t' || input === '\x1b[Z') return {type: 'key', key: 'tab'};
  if (input === '+' || input === '=') return {type: 'key', key: 'volup', raw: input};
  if (input === '-' || input === '_') return {type: 'key', key: 'voldown', raw: input};
  const mouse = input.match(/^\x1b\[<([0-9]+);([0-9]+);([0-9]+)([mM])$/);
  if (mouse) return {type: 'mouse', button: Number(mouse[1]), x: Number(mouse[2]), y: Number(mouse[3]), release: mouse[4] === 'm'};
  if (input.length === 1) return {type: 'key', key: input.toLowerCase(), raw: input};
  return {type: 'key', key: input.toLowerCase(), raw: input};
}

async function runTui({
  stations,
  onPlay,
  onQuality,
  onPause,
  onVolume,
  onSetVolume,
  onStudy,
  onAccount,
  onLogin,
  onLoginCreds,
  onLoginDeviceStart = null,
  onLoginDevicePoll = null,
  onOpenExternal = null,
  onLogout,
  onQuit,
  onTick,
  onEnsureAudio = null,
  initialAccount = null,
  initialQuality = 'normal',
  playerName = null,
  autoPlay = false,
}) {
  return new Promise(resolve => {
    const state = {
      stations,
      selected: 0,
      active: null,
      metadata: null,
      quality: initialQuality,
      codec: 'HE-AAC v2',
      status: '',
      account: initialAccount,
      studyMinutes: null,
      pomodoro: {
        preset: '25/5',
        phase: 'focus',
        focusMinutes: 25,
        breakMinutes: 5,
        secondsLeft: 25 * 60,
        running: false,
        completedFocus: 0,
        completedBreak: 0,
      },
      paused: false,
      streamStartedAt: null,
      streamElapsedBeforePause: 0,
      playerName,
      activeTab: 1,
      volume: 80,
      focusedPanel: 'stations',
      favorites: initialFavorites(stations),
      search: '',
      searching: false,
      favoritesOnly: false,
      sleepMinutes: 0,
      sleepDeadline: null,
      tick: 0,
      lastFrame: null,
      modal: null,
    };

    let inputBuffer = '';
    const decoder = new StringDecoder('utf8');
    let rendering = false;
    const render = () => {
      if (!rendering) {
        rendering = true;
        draw(state);
        rendering = false;
      }
    };
    state.requestRender = render;

    const onResize = () => render();
    process.stdout.on('resize', onResize);

    const cleanup = () => {
      clearInterval(timer);
      process.stdout.removeListener('resize', onResize);
      if (state.modal?.pollTimer) {
        clearInterval(state.modal.pollTimer);
        state.modal.pollTimer = null;
      }
      process.stdin.removeListener('data', dataHandler);
      if (process.stdin.isTTY) process.stdin.setRawMode(false);
      process.stdin.pause();
      process.stdout.write(`${ESC}?25h${ESC}?1000l${ESC}?1006l\n`);
    };

    const pauseInput = () => {
      process.stdin.removeListener('data', dataHandler);
      if (process.stdin.isTTY) process.stdin.setRawMode(false);
      process.stdout.write(`${ESC}?25h${ESC}?1000l${ESC}?1006l${ESC}2J${ESC}H`);
    };

    const resumeInput = () => {
      if (process.stdin.isTTY) process.stdin.setRawMode(true);
      process.stdin.on('data', dataHandler);
      process.stdout.write(`${ESC}?25l${ESC}?1000h${ESC}?1006h`);
    };

    let pomoSubTick = 0;
    // 200ms tick for smooth peak-hold decay, pomodoro countdown and real-time audio animation
    const timer = setInterval(() => {
      let changed = false;
      vizTick++;
      if (state.pomodoro && state.pomodoro.running) {
        pomoSubTick = (pomoSubTick || 0) + 1;
        if (pomoSubTick >= 5) {
          pomoSubTick = 0;
          if (state.pomodoro.secondsLeft > 1) {
            state.pomodoro.secondsLeft--;
            changed = true;
          } else {
            // Completed current phase!
            if (state.pomodoro.phase === 'focus') {
              state.pomodoro.completedFocus++;
              state.pomodoro.phase = 'break';
              state.pomodoro.secondsLeft = state.pomodoro.breakMinutes * 60;
              state.status = `🍅 Focus complete! Time for a ${state.pomodoro.breakMinutes}m break.`;
              if (state.account && Number.isInteger(state.account.gold)) {
                state.account.gold += (state.pomodoro.focusMinutes === 50 ? 20 : 10);
              }
            } else {
              state.pomodoro.completedBreak++;
              state.pomodoro.phase = 'focus';
              state.pomodoro.secondsLeft = state.pomodoro.focusMinutes * 60;
              state.status = `☕ Break finished! Ready for a ${state.pomodoro.focusMinutes}m focus session.`;
            }
            state.pomodoro.running = true;
            changed = true;
          }
        }
      }
      if (state.studyMinutes !== null) {
        state.studyMinutes += 0.2 / 60;
        changed = true;
      }
      if (state.active && !state.paused) {
        state.tick = (state.tick || 0) + 1;
        changed = true;
      }
      if (consumeSleep(state)) {
        Promise.resolve(onPause(state)).then((paused) => {
          state.paused = paused;
          state.status = 'Sleep timer finished.';
          render();
        }).catch(() => {});
        changed = true;
      }
      if (onTick?.(state)) changed = true;
      if (changed) render();
    }, 200);

    const triggerPlay = async (station) => {
      if (!station) return;
      if (state.active?.id === station.id) {
        if (state.paused) {
          state.paused = await onPause(state);
          if (!state.paused) state.streamStartedAt = Date.now();
        }
        return;
      }
      state.streamStartedAt = Date.now();
      state.streamElapsedBeforePause = 0;
      await onPlay(station, state);
      state.paused = false;
    };

    const togglePlayPause = async () => {
      if (!state.active) {
        state.streamStartedAt = Date.now();
        state.streamElapsedBeforePause = 0;
        await onPlay(stations[state.selected], state);
        state.paused = false;
      } else {
        const wasPaused = state.paused;
        state.paused = await onPause(state);
        if (state.paused && !wasPaused) {
          state.streamElapsedBeforePause += (Date.now() - (state.streamStartedAt || Date.now()));
          state.streamStartedAt = null;
        } else if (!state.paused && wasPaused) {
          state.streamStartedAt = Date.now();
        }
      }
    };

    const handle = async (event) => {
      if (!event) return;
      if (event.ctrlC) {
        cleanup();
        onQuit();
        resolve();
        return;
      }

      // MODAL DIALOG INTERACTION
      if (state.modal) {
        if (event.type === 'key') {
          if (state.modal.type === 'audio_engine_missing') {
            if (event.key === '1' || event.key === 'enter') {
              state.modal.status = 'Ses hazırlanıyor, lütfen bekleyin...';
              render();
              try {
                const downloaded = await onEnsureAudio?.(state);
                if (downloaded) {
                  state.playerName = downloaded.replace(/^.*[\\/]/, '');
                  state.modal = null;
                  state.status = 'Ses hazır! Keyifli dinlemeler.';
                  if (state.stations?.[state.selected]) {
                    await onPlay(state.stations[state.selected], state);
                  }
                } else {
                  state.modal.status = 'İndirme tamamlanamadı. İnterneti kontrol edip tekrar deneyin.';
                }
              } catch (err) {
                state.modal.status = `Hata: ${err.message}`;
              }
              render();
              return;
            }
            if (event.key === 'escape' || event.key === 'q') {
              state.modal = null;
              render();
            }
            return;
          }

          if (event.key === 'escape' || ((state.modal.type === 'choice' || state.modal.type === 'help' || state.modal.type === 'wrapped' || state.modal.type === 'diagnostics') && (event.key === 'q' || event.key === '?'))) {
            if (state.modal.pollTimer) {
              clearInterval(state.modal.pollTimer);
              state.modal.pollTimer = null;
            }
            state.modal = null;
            render();
            return;
          }

          const startDeviceFlow = () => {
            state.modal = {
              type: 'device_poll',
              deviceToken: '',
              userCode: '...',
              url: 'https://radiotedu.com/device',
              status: 'Oturum başlatılıyor...',
              pollTimer: null,
            };
            const modal = state.modal;
            const stop = (text) => {
              if (modal.pollTimer) clearInterval(modal.pollTimer);
              modal.pollTimer = null;
              modal.status = text;
              modal.retry = true;
              if (state.modal === modal) render();
            };
            render();

            (async () => {
              try {
                const init = await onLoginDeviceStart?.();
                if (state.modal !== modal) return;
                modal.deviceToken = init?.deviceToken || '';
                modal.userCode = init?.userCode || '--------';
                modal.url = init?.verificationUrl || 'https://radiotedu.com/device';
                modal.status = 'Tarayıcıda onay bekleniyor...';
                render();
                const deadline = Date.now() + (init?.expiresIn || 600) * 1000;
                let polling = false;
                modal.pollTimer = setInterval(async () => {
                  if (state.modal !== modal) { clearInterval(modal.pollTimer); return; }
                  if (polling) return;
                  if (Date.now() > deadline) return stop('Kodun süresi doldu. Yeni kod için R tuşuna bas.');
                  polling = true;
                  try {
                    const pollRes = await onLoginDevicePoll?.(modal.deviceToken);
                    if (pollRes?.status === 'approved') {
                      clearInterval(modal.pollTimer);
                      modal.pollTimer = null;
                      state.account = pollRes.user;
                      if (state.modal === modal) state.modal = null;
                      state.status = `Giriş başarılı · ${pollRes.user?.label || pollRes.user?.display_name || 'RadioTEDU'}`;
                      render();
                    } else if (pollRes?.status === 'denied') {
                      stop('İstek tarayıcıda reddedildi. Yeni kod için R tuşuna bas.');
                    } else if (pollRes?.status === 'expired' || pollRes?.status === 'claimed') {
                      stop('Kod artık geçerli değil. Yeni kod için R tuşuna bas.');
                    }
                  } catch (err) {
                    // Short network drops are ignored; a request the server no longer knows is final.
                    if (err?.status === 400 || err?.status === 404) stop('Kod artık geçerli değil. Yeni kod için R tuşuna bas.');
                  } finally {
                    polling = false;
                  }
                }, (init?.interval || 2) * 1000);
              } catch (err) {
                stop(`Hata: ${friendlyError(err)}`);
              }
            })();
          };

          if (state.modal.type === 'device_poll') {
            if (event.key === 'escape' || event.key === 'q') {
              if (state.modal.pollTimer) {
                clearInterval(state.modal.pollTimer);
                state.modal.pollTimer = null;
              }
              state.modal = null;
              render();
              return;
            }
            if (event.key === 'r') {
              if (state.modal.pollTimer) clearInterval(state.modal.pollTimer);
              startDeviceFlow();
              return;
            }
            if (event.key === 'o') {
              if (state.modal.url) {
                try {
                  Promise.resolve(onOpenExternal?.(state.modal.url)).catch(() => {});
                } catch (e) {}
              }
              return;
            }
            return;
          }

          if (state.modal.type === 'choice') {
            if (event.key === '1') {
              startDeviceFlow();
              return;
            }
            if (event.key === '2') {
              state.modal = {type: 'creds', field: 'email', email: '', password: '', status: ''};
              render();
              return;
            }
            return;
          }

          if (state.modal.type === 'creds') {
            // One attempt at a time: a second Enter would count as another wrong password.
            if (state.modal.busy) return;
            if (event.key === 'tab') {
              state.modal.field = state.modal.field === 'email' ? 'password' : 'email';
              render();
              return;
            }
            if (event.key === 'backspace') {
              state.modal[state.modal.field] = Array.from(state.modal[state.modal.field]).slice(0, -1).join('');
              render();
              return;
            }
            if (event.key === 'enter') {
              const modal = state.modal;
              if (modal.email) modal.email = cleanEmail(modal.email);
              if (modal.email && !isEmail(modal.email)) {
                modal.field = 'email';
                modal.status = 'Hata: e-postayı tam yaz (örn. ad@tedu.edu.tr).';
                render();
                return;
              }
              modal.status = '';
              if (modal.email && state.modal.field === 'email' && !state.modal.password) {
                state.modal.field = 'password';
                render();
                return;
              }
              if (!state.modal.email || !state.modal.password) {
                state.modal.field = state.modal.email ? 'password' : 'email';
                state.modal.status = 'Hata: e-posta ve şifrenin ikisini de yaz.';
                render();
                return;
              }
              modal.busy = true;
              modal.status = 'Giriş yapılıyor, lütfen bekle...';
              render();
              try {
                const acc = await onLoginCreds?.(modal.email, modal.password);
                state.account = acc;
                if (state.modal === modal) state.modal = null;
                state.status = `Giriş başarılı · ${acc.label}`;
              } catch (err) {
                modal.busy = false;
                modal.field = 'password';
                modal.status = `Hata: ${friendlyError(err)}`;
              }
              render();
              return;
            }
            const char = event.raw || (event.key === 'space' ? ' ' : '');
            if (char && Array.from(char).length === 1 && char >= ' ') {
              state.modal[state.modal.field] += char;
              render();
              return;
            }
            return;
          }

        }

        // Mouse clicks on modal
        if (event.type === 'mouse') {
          const hit = state.lastFrame ? mouseAction(state.lastFrame, event) : null;
          if (hit?.key) {
            await handle({type: 'key', key: hit.key});
          }
        }
        return;
      }

      // MOUSE SUPPORT
      if (event.type === 'mouse') {
        const {button} = event;
        if (button === 64) {
          moveSelection(state, -1);
          render();
          return;
        }
        if (button === 65) {
          moveSelection(state, 1);
          render();
          return;
        }
        const hit = state.lastFrame ? mouseAction(state.lastFrame, event) : null;
        if (!hit) return;
        if (hit.station !== undefined) {
          state.selected = hit.station;
          await triggerPlay(stations[state.selected]);
          render();
          return;
        }
        if (hit.key) {
          await handle({type: 'key', key: hit.key});
        }
        return;
      }

      // SEARCH INPUT MODE
      if (state.searching && event.type === 'key') {
        if (event.key === 'escape') {
          state.search = '';
          state.searching = false;
          moveSelection(state, 0);
        } else if (event.key === 'enter') {
          state.searching = false;
          moveSelection(state, 0);
        } else if (event.key === 'backspace') {
          state.search = Array.from(state.search || '').slice(0, -1).join('');
          moveSelection(state, 0);
        } else {
          const char = event.raw || (event.key === 'space' ? ' ' : '');
          if (char && Array.from(char).length === 1 && char >= ' ') {
            state.search = (state.search || '') + char;
            moveSelection(state, 0);
          }
        }
        render();
        return;
      }

      // KEYBOARD SUPPORT
      if (event.type === 'key') {
        switch (event.key) {
          case '1': state.activeTab = 1; render(); break;
          case '2': state.activeTab = 2; render(); break;
          case '3': state.activeTab = 3; render(); break;
          case '4': state.activeTab = 4; render(); break;
          case 'tab':
            state.focusedPanel = state.focusedPanel === 'stations' ? 'main' : 'stations';
            render();
            break;
          case 'up':
            moveSelection(state, -1);
            render();
            break;
          case 'down':
            moveSelection(state, 1);
            render();
            break;
          case '/':
            state.activeTab = 1;
            state.searching = true;
            render();
            break;
          case '*':
            try {
              toggleFavorite(state);
              state.status = 'Favorite updated.';
            } catch (err) {
              state.status = friendlyError(err);
            }
            render();
            break;
          case 'g':
            state.activeTab = 1;
            state.favoritesOnly = !state.favoritesOnly;
            moveSelection(state, 0);
            render();
            break;
          case 'z':
            cycleSleep(state);
            state.status = state.sleepMinutes ? `Sleep timer: ${state.sleepMinutes} min` : 'Sleep timer off.';
            render();
            break;
          case '?':
            state.modal = {type: 'help'};
            render();
            break;
          case 'escape':
            if (state.search) {
              state.search = '';
              moveSelection(state, 0);
              render();
            }
            break;
          case 'enter':
            await triggerPlay(stations[state.selected]);
            render();
            break;
          case 'space':
            await togglePlayPause();
            render();
            break;
          case 'p':
            if (state.activeTab === 3) {
              if (state.pomodoro.preset === '25/5') {
                state.pomodoro.preset = '50/10';
                state.pomodoro.focusMinutes = 50;
                state.pomodoro.breakMinutes = 10;
              } else {
                state.pomodoro.preset = '25/5';
                state.pomodoro.focusMinutes = 25;
                state.pomodoro.breakMinutes = 5;
              }
              state.pomodoro.phase = 'focus';
              state.pomodoro.secondsLeft = state.pomodoro.focusMinutes * 60;
              state.pomodoro.running = false;
              state.status = `Switched preset to ${state.pomodoro.preset}`;
              render();
            } else {
              await togglePlayPause();
              render();
            }
            break;
          case 'b':
            if (state.activeTab === 3) {
              if (state.pomodoro.phase === 'focus') {
                state.pomodoro.phase = 'break';
                state.pomodoro.secondsLeft = state.pomodoro.breakMinutes * 60;
              } else {
                state.pomodoro.phase = 'focus';
                state.pomodoro.secondsLeft = state.pomodoro.focusMinutes * 60;
              }
              state.pomodoro.running = false;
              state.status = `Switched to ${state.pomodoro.phase === 'focus' ? 'Focus' : 'Break'} phase`;
              render();
            }
            break;
          case 'r':
            if (state.activeTab === 3) {
              const total = (state.pomodoro.phase === 'focus' ? state.pomodoro.focusMinutes : state.pomodoro.breakMinutes) * 60;
              state.pomodoro.secondsLeft = total;
              state.pomodoro.running = false;
              state.status = 'Focus timer reset';
              render();
            }
            break;
          case 'f':
            state.quality = onQuality(state);
            render();
            break;
          case 'v':
            state.activeTab = state.activeTab === 2 ? 1 : 2;
            render();
            break;
          case 'volup':
          case '+':
          case '=':
            state.volume = onVolume ? onVolume(5, state) : Math.min(100, state.volume + 5);
            render();
            break;
          case 'voldown':
          case '-':
          case '_':
            state.volume = onVolume ? onVolume(-5, state) : Math.max(0, state.volume - 5);
            render();
            break;
          case 'm':
            state.volume = state.volume > 0 ? (onSetVolume ? onSetVolume(0, state) : 0) : (onSetVolume ? onSetVolume(80, state) : 80);
            render();
            break;
          case 'l':
            state.modal = { type: 'choice' };
            render();
            break;
          case 'x':
            state.account = await onLogout();
            render();
            break;
          case 't':
          case 's':
            if (state.activeTab === 3) {
              state.pomodoro.running = !state.pomodoro.running;
              state.status = state.pomodoro.running ? 'Focus session running' : 'Focus session paused';
            } else {
              state.activeTab = 3;
              state.pomodoro.running = true;
              state.status = 'Focus session active (25/5)';
            }
            render();
            break;
          case 'a':
            state.account = await onAccount();
            render();
            break;
          case 'q':
            cleanup();
            onQuit();
            resolve();
            break;
        }
      }

    };

    const dataHandler = async (chunk) => {
      inputBuffer += decoder.write(chunk);
      while (inputBuffer.length > 0) {
        if (inputBuffer.startsWith('\x1b[<')) {
          const m = inputBuffer.match(/^\x1b\[<[0-9]+;[0-9]+;[0-9]+[mM]/);
          if (m) {
            const event = parseInput(Buffer.from(m[0], 'utf8'));
            inputBuffer = inputBuffer.slice(m[0].length);
            await handle(event);
            continue;
          }
          if (inputBuffer.length < 16) break;
        }
        if (inputBuffer.startsWith('\x1b')) {
          const escSeq = inputBuffer.match(/^\x1b(?:\[[0-9;?]*[A-Za-z~]|O[A-Z]|.)?/);
          if (escSeq) {
            const event = parseInput(Buffer.from(escSeq[0], 'utf8'));
            inputBuffer = inputBuffer.slice(escSeq[0].length);
            await handle(event);
            continue;
          }
        }
        const ch = String.fromCodePoint(inputBuffer.codePointAt(0));
        inputBuffer = inputBuffer.slice(ch.length);
        await handle(parseInput(Buffer.from(ch, 'utf8')));
      }
    };

    if (process.stdin.isTTY) process.stdin.setRawMode(true);
    process.stdin.resume();
    process.stdin.on('data', dataHandler);
    process.stdout.write(`${ESC}?25l${ESC}?1000h${ESC}?1006h`);
    render();

    if (autoPlay && stations.length > 0) {
      setImmediate(async () => {
        try {
          await onPlay(stations[0], state);
          state.paused = false;
          render();
        } catch (err) {
          state.status = `Audio error: ${err.message}`;
          render();
        }
      });
    }
  });
}

module.exports = {runTui, parseInput, generateStudioSpectrum};
