// Cleaning and wording shared by the full-screen player and the plain commands.
const INVISIBLE = /[\u0000-\u001f\u007f\u00ad\u200b-\u200f\u202a-\u202e\u2060-\u2064\ufeff]/g;

/** Pasted addresses often carry spaces, invisible characters or a Turkish capital İ. */
function cleanEmail(value) {
  return String(value ?? '')
    .normalize('NFKC')
    .replace(INVISIBLE, '')
    .replace(/\s+/g, '')
    .replace(/^mailto:/i, '')
    .replace(/^<+|[>,;]+$/g, '')
    .replace(/[İI]/g, 'i')
    .replace(/ı/g, 'i')
    .toLowerCase();
}

function isEmail(value) {
  return value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

const MESSAGES = [
  [/^Invalid credentials$/i, 'E-posta ya da şifre yanlış. TEDÜ hesabını kullanıyorsan tarayıcı ile girişi seç.'],
  [/^Too many authentication requests/i, 'Çok fazla deneme yapıldı. Birkaç dakika sonra tekrar dene.'],
  [/fetch failed|ENOTFOUND|ECONNREFUSED|ECONNRESET|ETIMEDOUT|EAI_AGAIN|network/i, 'RadioTEDU sunucusuna ulaşılamadı. İnternetini kontrol edip tekrar dene.'],
  [/aborted|timeout/i, 'Sunucu zamanında cevap vermedi. Tekrar dene.'],
  [/^(No refresh token|Session refresh|Invalid refresh|Refresh token|Invalid or expired (refresh )?token|No token provided)/i, 'Oturumunun süresi doldu. Yeniden giriş yap.'],
  [/^Login failed$/i, 'Giriş şu anda yapılamıyor. Biraz sonra tekrar dene.'],
  [/^RadioTEDU API returned 5\d\d$/, 'RadioTEDU sunucusu şu anda cevap veremiyor. Biraz sonra tekrar dene.'],
];

/** Server and network errors in plain Turkish; anything unknown is shown unchanged. */
function friendlyError(error) {
  const message = String(error?.message || error || 'Bilinmeyen hata');
  for (const [pattern, text] of MESSAGES) if (pattern.test(message)) return text;
  return message;
}

module.exports = {cleanEmail, isEmail, friendlyError};
