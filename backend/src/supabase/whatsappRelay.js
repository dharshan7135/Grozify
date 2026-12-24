const path = require('path');
const fs = require('fs');
const QRCode = require('qrcode');

const AUTH_DIR = path.resolve(__dirname, '../../.whatsapp-auth');
const DEFAULT_OWNER_PHONE = process.env.OWNER_PHONE || '917373382999';

let sock = null;
let connectingPromise = null;
let connected = false;
let qrDataUrl = null;
let pairingCode = null;
let lastError = null;

function normalizeWaDigits(rawPhone) {
  const digits = String(rawPhone || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.length === 10) return `91${digits}`;
  return digits;
}

function isAuthRegistered() {
  try {
    const credsPath = path.join(AUTH_DIR, 'creds.json');
    if (!fs.existsSync(credsPath)) return false;
    const raw = JSON.parse(fs.readFileSync(credsPath, 'utf8'));
    return Boolean(raw?.registered);
  } catch {
    return false;
  }
}

async function clearAuthIfUnregistered() {
  try {
    if (isAuthRegistered()) return false;
    fs.rmSync(AUTH_DIR, { recursive: true, force: true });
    return true;
  } catch {
    return false;
  }
}

async function ensureSocket(forceFresh = false) {
  if (!forceFresh && sock && connected) return sock;
  if (!forceFresh && connectingPromise) return connectingPromise;

  if (forceFresh && sock) {
    try {
      sock.end(undefined);
    } catch {
      // ignore
    }
    sock = null;
    connected = false;
    qrDataUrl = null;
  }

  connectingPromise = (async () => {
    try {
      fs.mkdirSync(AUTH_DIR, { recursive: true });
      const baileys = await import('@whiskeysockets/baileys');
      const makeWASocket = baileys.default || baileys.makeWASocket;
      const {
        useMultiFileAuthState,
        fetchLatestBaileysVersion,
        fetchLatestWaWebVersion,
        DisconnectReason,
        Browsers,
      } = baileys;

      const { state, saveCreds } = await useMultiFileAuthState(AUTH_DIR);
      let version = [2, 3000, 1027934701];
      try {
        const vRes = typeof fetchLatestWaWebVersion === 'function'
          ? await fetchLatestWaWebVersion({})
          : await fetchLatestBaileysVersion();
        if (Array.isArray(vRes?.version)) version = vRes.version;
      } catch {
        // use modern fallback
      }

      const silentLogger = {
        level: 'silent',
        trace() {},
        debug() {},
        info() {},
        warn() {},
        error() {},
        fatal() {},
        child() { return this; },
      };

      const nextSock = makeWASocket({
        version,
        auth: state,
        logger: silentLogger,
        markOnlineOnConnect: false,
        syncFullHistory: false,
        shouldSyncHistoryMessage: () => false,
        connectTimeoutMs: 20000,
        defaultQueryTimeoutMs: 20000,
        browser: Browsers?.ubuntu ? Browsers.ubuntu('Chrome') : ['Ubuntu', 'Chrome', '22.04'],
      });

      sock = nextSock;
      lastError = null;

      nextSock.ev.on('creds.update', async () => {
        if (sock && sock !== nextSock) return;
        await saveCreds();
      });
      nextSock.ev.on('connection.update', async (update) => {
        if (sock && sock !== nextSock) return;
        const { connection, lastDisconnect, qr } = update;
        if (qr) {
          try {
            qrDataUrl = await QRCode.toDataURL(qr);
          } catch {
            qrDataUrl = null;
          }
        }
        if (connection === 'open') {
          connected = true;
          qrDataUrl = null;
          pairingCode = null;
          lastError = null;
        } else if (connection === 'close') {
          connected = false;
          const code = lastDisconnect?.error?.output?.statusCode;
          const errMsg = lastDisconnect?.error?.message || '';
          if (errMsg && code !== DisconnectReason?.restartRequired && code !== 515) {
            lastError = `${errMsg}${code ? ` (${code})` : ''}`;
          }
          if (code === 401 || code === DisconnectReason?.loggedOut) {
            fs.rmSync(AUTH_DIR, { recursive: true, force: true });
          } else if (code === 405) {
            await clearAuthIfUnregistered();
          }
          const shouldReconnect = code !== DisconnectReason?.loggedOut && code !== 401;
          sock = null;
          connectingPromise = null;
          if (shouldReconnect) {
            const delay = code === DisconnectReason?.restartRequired || code === 515 ? 400 : 2500;
            setTimeout(() => {
              ensureSocket().catch(() => {});
            }, delay);
          }
        }
      });

      return nextSock;
    } catch (err) {
      lastError = err?.message || 'Failed to initialize WhatsApp relay';
      sock = null;
      throw err;
    } finally {
      connectingPromise = null;
    }
  })();

  return connectingPromise;
}

async function getWhatsAppStatus() {
  if (!sock && !connectingPromise) {
    ensureSocket().catch(() => {});
  }
  return {
    connected,
    registered: isAuthRegistered(),
    qrDataUrl,
    pairingCode,
    ownerPhone: normalizeWaDigits(DEFAULT_OWNER_PHONE),
    lastError,
  };
}

async function requestPairingCode(rawPhone = DEFAULT_OWNER_PHONE) {
  const digits = normalizeWaDigits(rawPhone || DEFAULT_OWNER_PHONE);
  if (!digits) {
    return { ok: false, error: 'Valid phone number is required.' };
  }
  try {
    if (connected) {
      return { ok: true, connected: true, pairingCode: null };
    }
    // Always start a clean unregistered socket for pairing-code handshake
    await clearAuthIfUnregistered();
    const activeSock = await ensureSocket(true);

    // Wait for socket to reach connecting/QR state (up to 8s)
    for (let i = 0; i < 16; i += 1) {
      if (connected) return { ok: true, connected: true, pairingCode: null };
      if (qrDataUrl) break;
      await new Promise((r) => setTimeout(r, 500));
    }

    if (!sock || connected) {
      if (connected) return { ok: true, connected: true, pairingCode: null };
      return { ok: false, error: lastError || 'WhatsApp socket closed before pairing' };
    }

    if (typeof activeSock.requestPairingCode === 'function') {
      const code = await activeSock.requestPairingCode(digits);
      pairingCode = code;
      return { ok: true, connected: false, pairingCode: code, ownerPhone: digits };
    }
    return { ok: false, error: 'Pairing code not supported on this socket.' };
  } catch (err) {
    lastError = err?.message || 'Pairing failed';
    return { ok: false, error: lastError };
  }
}

async function sendWhatsAppMessage(rawPhone, text) {
  const digits = normalizeWaDigits(rawPhone);
  if (!digits || !text) {
    return { sent: false, reason: 'Missing phone or message' };
  }
  await ensureSocket().catch(() => null);
  if (!connected && isAuthRegistered()) {
    for (let i = 0; i < 14; i += 1) {
      if (connected && sock) break;
      await new Promise((r) => setTimeout(r, 500));
    }
  }
  if (!sock || !connected) {
    return { sent: false, reason: 'WhatsApp not linked yet (link +91 7373382999 in Supplier Management)' };
  }
  const jid = `${digits}@s.whatsapp.net`;
  await sock.sendMessage(jid, { text });
  return { sent: true, to: digits };
}

// Auto-connect on startup if already paired previously
if (fs.existsSync(path.join(AUTH_DIR, 'creds.json'))) {
  ensureSocket().catch(() => {});
}

async function resetWhatsAppSession() {
  try {
    if (sock) {
      try {
        sock.end(undefined);
      } catch {
        // ignore
      }
    }
    sock = null;
    connectingPromise = null;
    connected = false;
    qrDataUrl = null;
    pairingCode = null;
    lastError = null;
    fs.rmSync(AUTH_DIR, { recursive: true, force: true });
    await ensureSocket(true);
    return getWhatsAppStatus();
  } catch (err) {
    lastError = err?.message || 'Reset failed';
    return getWhatsAppStatus();
  }
}

module.exports = {
  getWhatsAppStatus,
  requestPairingCode,
  sendWhatsAppMessage,
  resetWhatsAppSession,
};
