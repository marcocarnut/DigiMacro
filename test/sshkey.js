/* The page's sshKey() (web/index.html): KeeTap's public keys as OpenSSH lines
   and fingerprints, P-384 (app 24 on, x || y of 96 bytes) and P-256 (apps
   21-23, 64 bytes), checked against ssh-keygen: keys it made, their lines
   rebuilt from x || y alone, and its own -l on what the page gives. */
const fs = require('fs'), path = require('path'), os = require('os'), vm = require('vm');
const { execFileSync } = require('child_process');

let fails = 0;
const check = (ok, what) => { if (!ok) { console.log('  FAIL: ' + what); fails++; } };

const page = fs.readFileSync(path.join(__dirname, '../web/index.html'), 'utf8');
const m = page.match(/\nasync function sshKey\([\s\S]*?\n}\n/);
if (!m) { console.log('  FAIL: no sshKey() in index.html'); process.exit(1); }
const ctx = { crypto: require('crypto').webcrypto, btoa, Uint8Array };
vm.runInNewContext(m[0] + ';this.sshKey = sshKey;', ctx);

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sshkey-'));
const sshString = (b, at) => { const n = b.readUInt32BE(at); return [b.subarray(at + 4, at + 4 + n), at + 4 + n]; };

(async () => {
  try {
    for (const [bits, type, len] of [[384, 'ecdsa-sha2-nistp384', 96], [256, 'ecdsa-sha2-nistp256', 64]]) {
      for (let k = 0; k < 3; k++) {
        const f = path.join(dir, `k${bits}_${k}`);
        execFileSync('ssh-keygen', ['-q', '-t', 'ecdsa', '-b', String(bits), '-N', '', '-C', 'x', '-f', f]);
        const [t0, b64] = fs.readFileSync(f + '.pub', 'utf8').trim().split(' ');
        check(t0 === type, `ssh-keygen made a ${type}`);
        const blob = Buffer.from(b64, 'base64');
        let at = 0, s;
        [s, at] = sshString(blob, at);          /* the type */
        [s, at] = sshString(blob, at);          /* the curve */
        [s, at] = sshString(blob, at);          /* 04 || x || y */
        check(s[0] === 4 && s.length === len + 1, `${type}: an uncompressed point`);
        const key = await ctx.sshKey(Array.from(s.subarray(1)), k);
        check(key.line === `${type} ${b64} keetap-${k}`, `${type}: the line, rebuilt from x || y`);
        const want = execFileSync('ssh-keygen', ['-l', '-E', 'sha256', '-f', f + '.pub'], { encoding: 'utf8' });
        check(want.split(' ')[1] === key.fp, `${type}: the fingerprint, ${key.fp}`);
        fs.writeFileSync(f + '.page', key.line + '\n');
        const l = execFileSync('ssh-keygen', ['-l', '-f', f + '.page'], { encoding: 'utf8' }).trim();
        check(l === `${bits} ${key.fp} keetap-${k} (ECDSA)`, `ssh-keygen -l on the page's line: ${l}`);
      }
    }
  } catch (e) {
    check(false, e.message);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  console.log(fails ? `${fails} failed` : 'all checks passed');
  process.exit(fails ? 1 : 0);
})();
