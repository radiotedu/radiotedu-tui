# Changelog

Tüm önemli değişiklikler bu dosyada tutulur. Format: [Keep a Changelog](https://keepachangelog.com/en/1.0.0/), sürümleme: SemVer.

## [1.4.6] — 2026-12-30

### Changed
- Varsayılan terminal arayüzü sade 4 sekmeli `src/layout.js` tasarımına geçirildi (`1 Stations`, `2 Audio`, `3 Focus`, `4 Account`).
- Alt oynatıcı çubuğuna çalma sırasında hareket eden minimal canlı waveform eklendi (`▁▂▃▄▅▆▇`).
- `/` arama, `*` favori, `G` favoriler, `Z` uyku zamanlayıcısı, `T` odak sayacı ve `?` yardım rehberi kısayolları ile tam fare desteği (`mouseAction`) etkinleştirildi.
- `choice` penceresindeki eski 3. seçenek (`TEDU / ERP code`) temizlendi; tarayıcı onayı (`device_poll`) penceresine tıklanabilir `[R] New code` düğmesi eklendi.
- Kimlik doğrulama, PKCE, oturum saklama ve API güvenlik davranışı değişmeden korundu.

## [1.4.5] — 2026-12-27

### Fixed
- Giriş ekranında `k`, `j`, `-`, `_`, `+`, `=` karakterleri yazılamıyordu.
- Tarayıcıdan onaylanan oturum, hesap bilgisi başka servisten istendiği için kayboluyordu; hesap istekleri artık her oturumu tanıyan servise gidiyor.
- Yanlış şifre ya da kısa bağlantı kopması kayıtlı oturumu artık silmiyor; onay beklerken kopma girişi bozmuyor.
- E-postadaki boşluk, görünmez karakter ve `İ/ı` temizleniyor; yapıştırılan şifre satır sonuyla birlikte alınmıyor.
- Giriş sürerken ikinci Enter yeni deneme sayılmıyor, Esc uygulamayı çökertmiyor, Ctrl+C her ekranda çıkıyor.
- Çıkış yapınca oturum sunucuda da kapanıyor. Hatalar anlaşılır Türkçe.

### Changed
- Sunucuda kapatılmış olan "8 haneli kodu buraya yaz" girişi kaldırıldı; `--code`, `--pair` ve `--device` tarayıcı onayını başlatır.
- Süresi dolan ya da reddedilen kod için `R` ile yeni kod alınır.

## [1.4.4] — 2026-09-20

### Added
- `bin/`, `lib/` (diagnostics, DSP, SMTC/MPRIS media-controls, Wrapped) `rtai-mobile/terminal` kaynağından taşındı.
- `src/layout.js`, `src/listening.js` (arama, favoriler, uyku zamanlayıcı) eklendi.
- `src/store.js`: `loadPreferences` / `savePreferences` geri eklendi (favori izolasyonu).
- `test/layout.test.js` + `test/listening.test.js` eklendi (29 pass / 1 skip).
- `docs/screenshots/*.svg`: Stations, Visualizer, Account/Study ekran görüntüleri.
- `CONTRIBUTING.md`, `SECURITY.md`, `CHANGELOG.md`, `.gitattributes` eklendi.
- Profesyonel README: ekran görüntüleri, mimari, test matrisi güncellendi.

### Changed
- `package.json`: `files` listesine `lib`, `bin`, `docs/screenshots` eklendi; `check` scripti tüm modülleri kapsar.

## [1.3.11] — rtai-mobile/terminal

- Responsive charcoal/coral TUI, tek kolon istasyon listesi.
- `/` arama, `*`/`G` favoriler, `Z` uyku zamanlayıcı, `?` klavye rehberi, `T` Focus.
- Browser login, email/parola, ERP pairing, server-backed Gold (değişmedi).
