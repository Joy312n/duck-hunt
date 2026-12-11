const os = require('os');
const fs = require('fs');
const path = require('path');
const selfsigned = require('selfsigned');

/**
 * Returns true if an IPv4 address belongs to RFC 1918 private LAN ranges.
 */
function isPrivateIPv4(ip) {
  if (ip.startsWith('192.168.')) return true;
  if (ip.startsWith('10.')) return true;
  const parts = ip.split('.').map(Number);
  if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
  return false;
}

/**
 * Scores network interfaces so physical Wi-Fi / Ethernet adapters sort first
 * and virtual adapters (WSL, Docker, Hyper-V, VPN) sort last.
 */
function scoreInterface(name, address) {
  let score = 0;
  const lower = name.toLowerCase();

  if (isPrivateIPv4(address)) score += 50;
  if (address.startsWith('192.168.')) score += 20;

  if (/wi-?fi|wlan|wireless|airport|en0|eth0/.test(lower)) score += 30;
  if (/ethernet|lan/.test(lower)) score += 15;

  if (/vethernet|wsl|docker|vmware|virtualbox|vbox|hyper-v|tun|tap|vpn|loopback|tailscale|zerotier/.test(lower)) {
    score -= 100;
  }

  return score;
}

/**
 * Discovers all non-internal IPv4 addresses sorted by likelihood of being the LAN Wi-Fi IP.
 */
function getLocalNetworkAddresses() {
  const interfaces = os.networkInterfaces();
  const candidates = [];

  for (const [name, entries] of Object.entries(interfaces)) {
    if (!entries) continue;
    for (const entry of entries) {
      if (entry.family === 'IPv4' && !entry.internal) {
        candidates.push({
          name,
          address: entry.address,
          score: scoreInterface(name, entry.address),
        });
      }
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  return candidates;
}

/**
 * Generates (and caches in server/.certs) a self-signed TLS certificate
 * including SAN entries for localhost and all detected local LAN IPv4 addresses.
 * Required so iOS Safari & modern Android Chrome allow DeviceOrientationEvent over LAN.
 */
function getOrCreateSelfSignedCert(addresses = []) {
  const certDir = path.join(__dirname, '.certs');
  const keyPath = path.join(certDir, 'key.pem');
  const certPath = path.join(certDir, 'cert.pem');
  const metaPath = path.join(certDir, 'sans.json');

  const ipList = [...new Set(['127.0.0.1', ...addresses.map((a) => a.address)])].sort();
  const sanSignature = JSON.stringify(ipList);

  try {
    if (
      fs.existsSync(keyPath) &&
      fs.existsSync(certPath) &&
      fs.existsSync(metaPath) &&
      fs.readFileSync(metaPath, 'utf8') === sanSignature
    ) {
      return {
        key: fs.readFileSync(keyPath, 'utf8'),
        cert: fs.readFileSync(certPath, 'utf8'),
      };
    }
  } catch {
    // Regenerate if cache is unreadable
  }

  const altNames = [
    { type: 2, value: 'localhost' },
    ...ipList.map((ip) => ({ type: 7, ip })),
  ];

  const pems = selfsigned.generate(
    [{ name: 'commonName', value: 'Wireless Duck Hunt Local' }],
    {
      days: 365,
      keySize: 2048,
      algorithm: 'sha256',
      extensions: [
        { name: 'basicConstraints', cA: true },
        {
          name: 'keyUsage',
          keyCertSign: true,
          digitalSignature: true,
          keyEncipherment: true,
        },
        {
          name: 'extKeyUsage',
          serverAuth: true,
        },
        {
          name: 'subjectAltName',
          altNames,
        },
      ],
    }
  );

  try {
    fs.mkdirSync(certDir, { recursive: true });
    fs.writeFileSync(keyPath, pems.private, 'utf8');
    fs.writeFileSync(certPath, pems.cert, 'utf8');
    fs.writeFileSync(metaPath, sanSignature, 'utf8');
  } catch {
    // Non-fatal if filesystem is read-only
  }

  return {
    key: pems.private,
    cert: pems.cert,
  };
}

module.exports = {
  getLocalNetworkAddresses,
  getOrCreateSelfSignedCert,
};
