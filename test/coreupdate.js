/* web/coreupdate.js against a fake v2 board.
 *
 * The fake follows core/core.c's rules for an update -- half a page per
 * report, the header erased before any other page is written, the commit
 * checking magic, API, length and CRC -- and adds what a real host meets:
 * requests that fail while the board is halted for an erase or a write, and
 * another program's INFO landing between this one's question and its read.
 * The real core's side is core/test; this is the page's.
 */
const fs = require('fs');
const path = require('path');
const { parseIntelHex } = require('../web/micronucleus.js');
const cu = require('../web/coreupdate.js');

let fails = 0;
const check = (ok, what) => { if (!ok) { console.log('  FAIL: ' + what); fails++; } };

/* ---- core/layout.h, read rather than retyped ------------------------ */

const layout = fs.readFileSync(path.join(__dirname, '../core/layout.h'), 'utf8');
const def = name => {
  const m = new RegExp(`#define\\s+${name}\\s+(\\S+)`).exec(layout);
  if (!m) throw new Error(`layout.h has no ${name}`);
  return m[1];
};
const APP_START = Number(def('APP_START'));
const APP_END = Number(def('APP_END'));
const PAGE = Number(def('PAGE'));
const SLOTS = Number(def('APP_VECTORS')) + Number(def('APP_NVECTORS'));
const API = Number(def('CORE_API'));

console.log('1. the page and layout.h agree on the header');
check(cu.CU_MAGIC_AT === 2 * SLOTS,
      `coreupdate.js looks for the magic at ${cu.CU_MAGIC_AT}, layout.h puts it at ${2 * SLOTS}`);

/* ---- an app image, as the build makes one --------------------------- */

const crc16 = (data) => {
  let c = 0xFFFF;
  for (const b of data) { c ^= b; for (let i = 0; i < 8; i++) c = c & 1 ? (c >> 1) ^ 0xA001 : c >> 1; }
  return c;
};

function makeApp(bodyLen, version, seed, api = API) {
  const len = 2 * SLOTS + 6 + bodyLen;
  const bytes = new Uint8Array(len + 2);
  for (let i = 0; i < 2 * SLOTS; i++) bytes[i] = 0xC0 + i;
  const m = 2 * SLOTS;
  bytes[m] = 0x44; bytes[m + 1] = 0x4D;
  bytes[m + 2] = len & 0xFF; bytes[m + 3] = len >> 8;
  bytes[m + 4] = version; bytes[m + 5] = api;
  for (let i = 0; i < bodyLen; i++) bytes[m + 6 + i] = (seed + i * 7) & 0xFF;
  const c = crc16(bytes.subarray(0, len));
  bytes[len] = c & 0xFF; bytes[len + 1] = c >> 8;
  return bytes;
}

/* As Intel HEX, so the page's own parser reads it. */
function toHex(bytes, at) {
  const lines = [];
  for (let i = 0; i < bytes.length; i += 16) {
    const chunk = bytes.subarray(i, i + 16), a = at + i;
    const rec = [chunk.length, a >> 8, a & 0xFF, 0, ...chunk];
    const sum = (-rec.reduce((x, y) => x + y, 0)) & 0xFF;
    lines.push(':' + [...rec, sum].map(v => v.toString(16).padStart(2, '0')).join('').toUpperCase());
  }
  return lines.join('\n') + '\n:00000001FF\n';
}

/* ---- the fake board ------------------------------------------------- */

class FakeBoard {
  constructor({ password = null, app = null, mode = cu.CU_CORE_APP } = {}) {
    this.flash = new Uint8Array(8192).fill(0xFF);
    if (app) this.flash.set(app, APP_START);
    this.mode = app ? mode : 0;
    this.password = password;
    this.unlocked = false;
    this.window = 0;            /* tenths since it opened: the app's count */
    this.vnd = new Uint8Array(36);
    this.halt = 0;              /* requests still to fail: an erase, a write */
    this.lead = 0;              /* requests answered first, before the halt:
                                   the core waits for the host's next keyboard
                                   poll before it erases (core.c, spmSlot()) */
    this.leadEach = 6;          /* how many, per page */
    this.passWait = false;      /* a wrong password: a second of refusals */
    this.gone = 0;              /* requests after a commit before the board
                                   drops off the bus to restart */
    this.badBit = null;         /* a page whose write the flash gets wrong */
    this.pending = null;
    this.clobber = 0;           /* 0..1: how often a foreign INFO cuts in */
    this.committed = false;
    this.writes = 0;
    this.pulled = false;
  }
  info() {
    const v = this.vnd;
    v.fill(0); v[0] = cu.CU.INFO; v[1] = 0x44; v[2] = 0x4D; v[3] = 3; v[4] = 1;
    v[7] = (this.password ? 0x02 : 0) | (!this.password || this.unlocked ? 0x04 : 0);
    v[12] = this.mode;
    v[13] = this.mode & cu.CU_CORE_APP ? this.flash[APP_START + 2 * SLOTS + 4] : 0;
    v[14] = API;
    v[15] = APP_START & 0xFF; v[16] = APP_START >> 8;
    v[17] = APP_END & 0xFF; v[18] = APP_END >> 8; v[19] = PAGE;
  }
  maybeHalted() {
    if (this.pulled) throw new Error('the device is gone');
    if (this.committed && --this.gone < 0) throw new Error('the device is gone');
    if (this.lead > 0) { this.lead--; return; }
    if (this.halt > 0) {
      if (--this.halt === 0) this.finishWrite();
      throw new Error('Failed to write the feature report.');
    }
  }
  finishWrite() {
    const { at, buf } = this.pending;
    /* the header first, unless it is the one being written */
    if (at !== APP_START) this.flash.fill(0xFF, APP_START, APP_START + PAGE);
    this.flash.set(buf, at);
    if (this.badBit === at) this.flash[at + 5] ^= 0x10;
    this.writes++;
    this.vnd[0] = cu.CU.PAGE; this.vnd[1] = at & 0xFF; this.vnd[2] = at >> 8;
    this.pending = null;
  }
  async send(r) {
    this.maybeHalted();
    this.vnd.set(r);
    const cmd = r[0], addr = r[1] | (r[2] << 8), n = Math.min(r[3], 32);
    const app = !!(this.mode & cu.CU_CORE_APP);
    const refuse = () => { this.vnd[0] = cu.CU.REFUSED; };
    switch (cmd) {
    case cu.CU.INFO: this.info(); break;
    case cu.CU.UNLOCK: {
      const want = new Uint8Array(12); if (this.password) want.set(this.password);
      const got = new Uint8Array(12); got.set(r.subarray(4, 4 + n));
      if (this.password && this.passWait) refuse();         /* within the second */
      else if (!this.password || got.every((b, i) => b === want[i])) this.unlocked = true;
      else { this.passWait = true; refuse(); }
      this.vnd.fill(0, 4);
      break;
    }
    case cu.CU.UPDATE:
      if (app) this.window = 0; else refuse();
      break;
    case cu.CU.FREAD:
      if (this.pending) { refuse(); break; }  /* the old page: not yet */
      for (let i = 0; i < n; i++) this.vnd[4 + i] = this.flash[addr + i];
      break;
    case cu.CU.PAGE: {
      const locked = this.password && !this.unlocked;
      if (locked || this.committed || (app && this.window >= 60) || this.pending
          || addr % 32 || addr < APP_START || addr >= APP_END || n !== 32) { refuse(); break; }
      if (addr % PAGE === 0) { this.half = { at: addr, buf: new Uint8Array(PAGE) };
                               this.half.buf.set(r.subarray(4, 36)); }
      else if (!this.half || this.half.at !== addr - 32) { refuse(); break; }
      else {
        this.half.buf.set(r.subarray(4, 36), 32);
        this.pending = this.half; this.half = null;
        this.mode = cu.CU_CORE_UPDATE;   /* app or none, as core.c's update() */
        this.vnd[0] = 0;
        this.lead = this.leadEach;
        this.halt = 3;          /* the header's erase, the page's, the write */
      }
      break;
    }
    case cu.CU.COMMIT: {
      const m = APP_START + 2 * SLOTS, f = this.flash;
      const len = f[m + 2] | (f[m + 3] << 8);
      const ok = this.mode === cu.CU_CORE_UPDATE && !this.pending
               && f[m] === 0x44 && f[m + 1] === 0x4D && f[m + 5] === API
               && len >= 2 * SLOTS + 6 && len <= APP_END - APP_START - 2
               && crc16(f.subarray(APP_START, APP_START + len))
                  === (f[APP_START + len] | (f[APP_START + len + 1] << 8));
      if (ok) { this.committed = true; this.gone = 2; } else refuse();
      break;
    }
    default: refuse();
    }
  }
  async receive() {
    this.maybeHalted();
    if (this.clobber && Math.random() < this.clobber) this.info();  /* another tab */
    return this.vnd.slice();
  }
}

const imgOf = bytes => parseIntelHex(toHex(bytes, APP_START), 8192);
const infoOf = async b => cu.coreInfo(await cu.askOwn(b, cu.CU.INFO));

async function main() {
  console.log('2. a whole update, header last, and committed');
  {
    const b = new FakeBoard({ app: makeApp(300, 10, 1) });
    const app = makeApp(1500, 11, 2);
    let seen = 0;
    await cu.writeApp(b, imgOf(app), await infoOf(b), { onPage: n => { seen = n; } });
    check(b.committed, 'the commit was refused');
    check(b.flash.subarray(APP_START, APP_START + app.length).every((v, i) => v === app[i]),
          'the flash does not hold the new app');
    check(seen === Math.ceil(app.length / PAGE), `${seen} pages reported`);
  }

  console.log('3. another program asking at the same time changes nothing');
  {
    const b = new FakeBoard({ app: makeApp(300, 10, 1) });
    b.clobber = 0.3;
    const app = makeApp(2000, 12, 3);
    await cu.writeApp(b, imgOf(app), await infoOf(b));
    check(b.committed, 'the commit was refused with another program asking');
    check(b.flash.subarray(APP_START, APP_START + app.length).every((v, i) => v === app[i]),
          'and the flash is wrong');
  }

  console.log('4. what the page refuses before it sends anything');
  {
    const b = new FakeBoard({ app: makeApp(300, 10, 1) });
    const info = await infoOf(b);
    const tryOne = async (img) => {
      try { await cu.writeApp(b, img, info); return null; } catch (e) { return e.message; }
    };
    check(/cu-api/.test(await tryOne(imgOf(makeApp(300, 11, 2, API + 1)))),
          'an app for another core API went ahead');
    check(/cu-region/.test(await tryOne(parseIntelHex(toHex(makeApp(300, 11, 2), APP_START + PAGE), 8192))),
          'an app not at the boundary went ahead');
    const noHeader = makeApp(300, 11, 2); noHeader[2 * SLOTS] = 0;
    check(/cu-no-header/.test(await tryOne(imgOf(noHeader))), 'an image with no header went ahead');
    check(b.writes === 0, `${b.writes} pages written by refused images`);
  }

  console.log('5. a password, and the update window');
  {
    const b = new FakeBoard({ app: makeApp(300, 10, 1), password: [0x74, 0x65, 0x73, 0x74] });
    const app = makeApp(500, 11, 2);
    let msg = null;
    try { await cu.writeApp(b, imgOf(app), await infoOf(b)); } catch (e) { msg = e.message; }
    check(/cu-first-refused/.test(msg || ''), `locked, it said: ${msg}`);
    await cu.askOwn(b, cu.CU.UNLOCK, 0, 4, Uint8Array.from([0x74, 0x65, 0x73, 0x74]));
    b.window = 70;              /* six seconds past */
    msg = null;
    try { await cu.writeApp(b, imgOf(app), await infoOf(b)); } catch (e) { msg = e.message; }
    check(/cu-first-refused/.test(msg || ''), `the window shut, it said: ${msg}`);
    await cu.askOwn(b, cu.CU.UPDATE);
    await cu.writeApp(b, imgOf(app), await infoOf(b));
    check(b.committed, 'unlocked and in the window, it was refused');
  }

  console.log('6. cut off half way: no app, and the next update finishes it');
  {
    const b = new FakeBoard({ app: makeApp(300, 10, 1) });
    const app = makeApp(1500, 11, 2);
    let n = 0;
    try {
      await cu.writeApp(b, imgOf(app), await infoOf(b),
                        { pause: async () => { if (++n === 5) b.pulled = true; } });
    } catch (e) { /* the cable */ }
    b.pulled = false;           /* it boots again, and finds no app */
    b.mode = 0; b.pending = b.half = null; b.halt = 0;
    check(b.flash[APP_START + 2 * SLOTS] === 0xFF, 'the header survived a cut-off update');
    const info = await infoOf(b);
    check(info.state === 0 && info.app === 0, 'INFO does not say "no app"');
    await cu.writeApp(b, imgOf(app), info);
    check(b.committed, 'the second update was refused');
  }

  console.log('6a. the same firmware again, and versions that share pages');
  for (const lead of [0, 3, 8, 20]) {
    /* The core answers for a while before it halts -- however long the
       host's next keyboard poll takes -- with the old page still there. */
    const same = makeApp(1500, 10, 5);
    const b = new FakeBoard({ app: same });
    b.leadEach = lead;
    let msg = null;
    try { await cu.writeApp(b, imgOf(same), await infoOf(b)); } catch (e) { msg = e.message; }
    check(b.committed, `the same firmware again, lead ${lead}: ${msg}`);
  }
  {
    const old = makeApp(1500, 10, 5), next = makeApp(1500, 11, 5);
    next[2 * SLOTS + 6 + 400] ^= 1;     /* one page differs, the rest do not */
    const len = 2 * SLOTS + 6 + 1500, c = crc16(next.subarray(0, len));
    next[len] = c & 0xFF; next[len + 1] = c >> 8;
    const b = new FakeBoard({ app: old });
    b.leadEach = 8;
    let msg = null;
    try { await cu.writeApp(b, imgOf(next), await infoOf(b)); } catch (e) { msg = e.message; }
    check(b.committed, `versions sharing pages: ${msg}`);
    check(b.flash.subarray(APP_START, APP_START + next.length).every((v, i) => v === next[i]),
          'and the flash holds the new one');
  }

  console.log('6b. a page the flash did not take is caught, not committed');
  {
    const b = new FakeBoard({ app: makeApp(300, 10, 1) });
    b.badBit = APP_START + 3 * PAGE;
    let msg = null;
    try { await cu.writeApp(b, imgOf(makeApp(1500, 11, 2)), await infoOf(b)); }
    catch (e) { msg = e.message; }
    check(/cu-not-held/.test(msg || ''), `a bad page went by: ${msg}`);
    check(!b.committed, 'and was committed');
  }

  console.log('7. the shipped v2 app, if built, fits the core it is for');
  {
    const FW = process.env.DM_FW || path.join(__dirname, '../web/firmware');  /* run.sh: the asm image's */
    if (fs.existsSync(path.join(FW, 'digimacro-v2.hex'))) {
      const meta = JSON.parse(fs.readFileSync(path.join(FW, 'digimacro-v2.json'), 'utf8'));
      const img = parseIntelHex(fs.readFileSync(path.join(FW, 'digimacro-v2.hex'), 'utf8'), 8192);
      const { version } = cu.appPages(img, { start: APP_START, end: APP_END, page: PAGE, api: API });
      check(version === meta.app, `the hex says app ${version}, the json ${meta.app}`);
      check(meta.api === API, `the json says API ${meta.api}, layout.h ${API}`);
    } else {
      console.log('  (not built yet: make release)');
    }
  }

  console.log('7b. what the page sends a core it moves first goes only on that core');
  {
    /* API 1: the boundary at 0x1000, the cores already out there. The core
       updater and that core's uninstaller go on them, and on nothing else;
       this page's own app goes on them never. */
    const FW = process.env.DM_FW || path.join(__dirname, '../web/firmware');
    const old = { start: 0x1000, end: APP_END, page: PAGE, api: 1 };
    const now = { start: APP_START, end: APP_END, page: PAGE, api: API };
    const read = f => parseIntelHex(fs.readFileSync(path.join(FW, f), 'utf8'), 8192);
    const fits = (f, info) => { try { cu.appPages(read(f), info); return true; }
                                catch (e) { return false; } };
    if (fs.existsSync(path.join(FW, 'digimacro-coreupdate.hex'))) {
      check(fits('digimacro-coreupdate.hex', old), 'the core updater does not fit an API 1 core');
      check(!fits('digimacro-coreupdate.hex', now), 'the core updater fits this core too');
      check(fits('digimacro-uninstall-api1.hex', old), 'the API 1 uninstaller does not fit an API 1 core');
      check(!fits('digimacro-uninstall-api1.hex', now), 'the API 1 uninstaller fits this core too');
      check(fits('digimacro-uninstall.hex', now), 'the uninstaller does not fit this core');
      check(!fits('digimacro-v2.hex', old), 'this app fits an API 1 core');
    } else {
      console.log('  (not built yet: make release)');
    }
  }

  console.log('8. the core, laid out for Micronucleus, starts where the core will put its reset back');
  {
    const FW = path.join(__dirname, '../web/firmware');
    const f = path.join(FW, 'digimacro-v2-core.hex');
    if (fs.existsSync(f)) {
      const { layoutApplication } = require('../web/micronucleus.js');
      const core = parseIntelHex(fs.readFileSync(f, 'utf8'), 8192);
      check(core.end <= 0x1A00 - 6, `the core is ${core.end} bytes: past Micronucleus`);
      check(core.end <= APP_START, `the core runs to 0x${core.end.toString(16)}, past the boundary`);
      const own = core.data[0] | (core.data[1] << 8);       /* rjmp __init */
      const img = layoutApplication(core, 8192, 0x1A00);
      const w = at => img[at] | (img[at + 1] << 8);
      const to = (at, word) => ((((at >> 1) + (word & 0x0FFF) + 1) & 0x0FFF) << 1);
      check(to(0, w(0)) === 0x1A00, 'the reset does not go to Micronucleus');
      check(to(0x1A00 - 4, w(0x1A00 - 4)) === to(0, own),
            "Micronucleus's exit does not land on the core's own start");
    } else {
      console.log('  (not built yet: make release)');
    }
  }

  console.log('9. the clock trim the page writes is the one tools/settrim.py writes');
  {
    const f = path.join(__dirname, '../web/firmware/digimacro-v2.hex');
    if (fs.existsSync(f)) {
      const { execFileSync } = require('child_process');
      const os = require('os');
      const base = parseIntelHex(fs.readFileSync(f, 'utf8'), 8192);
      check(cu.imageTrim(base).ppm === 0, 'the shipped firmware is trimmed');
      check(cu.CU_TRIM_AT === 0xFA8 - APP_START, 'the trim is not at APP_CODE, 0x0FA8');
      const tmp = path.join(os.tmpdir(), `settrim-${process.pid}.hex`);
      for (const ppm of [0, 4, -4, 20, -20, 25, -25, 37, 500, -250, 1000, -1000]) {
        const mine = cu.withTrim(base, ppm);
        execFileSync('python3', [path.join(__dirname, '../tools/settrim.py'), f, String(ppm), tmp],
                     { stdio: 'ignore' });
        const theirs = parseIntelHex(fs.readFileSync(tmp, 'utf8'), 8192);
        let same = mine.end === theirs.end;
        for (let i = 0; i < 8192 && same; i++)
          same = mine.data[i] === theirs.data[i] && mine.used[i] === theirs.used[i];
        check(same, `trim ${ppm}: the page and settrim.py write different images`);
        const got = cu.imageTrim(mine).ppm;
        check(ppm === 0 ? got === 0 : Math.abs(got - ppm) / Math.abs(ppm) < 0.13 && Math.sign(got) === Math.sign(ppm),
              `trim ${ppm} reads back as ${got}`);
      }
      fs.unlinkSync(tmp);
      /* +20: one second in 50 is 999 ticks, 50 s in 49999 ms; -25: one in
         40 is 1001, 40 s in 40001 ms */
      check(cu.trimPpm(cu.trimBytes(20)) === 1e6 / 49999, 'a trim of 20 does not read as 1e6/49999');
      check(cu.trimPpm(cu.trimBytes(-25)) === -1e6 / 40001, 'a trim of -25 does not read as -1e6/40001');
      /* The field shows a board's trim as a whole number: every trim there
         is must write the same bytes again from it */
      let off = [];
      for (let a = -1000; a <= 1000; a++) {
        if (a && Math.abs(a) < 4) continue;
        const b = cu.trimBytes(a), back = cu.trimField(cu.trimPpm(b));
        if (cu.trimBytes(back).some((x, i) => x !== b[i])) off.push(`${a} as ${back}`);
      }
      check(!off.length, `trims shown as a number that writes others: ${off.slice(0, 5).join(', ')}`);
      for (const bad of [3, -3, 1001, -1001, 2.5, NaN])
        check((() => { try { cu.trimBytes(bad); return false; } catch (e) { return true; } })(),
              `a trim of ${bad} ppm is taken`);
      const broken = cu.withTrim(base, 20);
      broken.data[APP_START + 0x100] ^= 1;
      check((() => { try { cu.imageTrim(broken); return false; } catch (e) { return true; } })(),
            'an image whose CRC is wrong is trimmed anyway');
      const old = cu.withTrim(base, 0);
      old.data[APP_START + cu.CU_MAGIC_AT + 4] = 17;
      check((() => { try { cu.withTrim(old, 20); return false; } catch (e) { return true; } })(),
            'firmware 17, which has code there, is trimmed');
    } else {
      console.log('  (not built yet: make release)');
    }
  }

  await tapkey();

  console.log(fails ? `${fails} failed` : 'all checks passed');
  process.exit(fails ? 1 : 0);
}

/* ---- KeeTap ---------------------------------------------------------
 *
 * ../KeeTap/core/core.c's rules: a page in four quarters of 32 bytes, in
 * order; after the fourth the report's [0] reads 0 until the core has written
 * the page, which it then echoes as PAGE at the page's address -- or refused,
 * if the flash did not take it. Any page but the first erases the first.
 * No FREAD. COMMIT checks the magic 'TK', the API and the CRC.
 */
const TK = { START: 0, END: 0x7000, PAGE: 128, MAGIC: 0xB8, API: 1 };

class FakeTapKey {
  constructor({ app = null, password = null } = {}) {
    this.flash = new Uint8Array(0x8000).fill(0xFF);
    if (app) this.flash.set(app, 0);
    this.mode = app ? cu.CU_CORE_APP : 0;
    this.password = password;
    this.unlocked = !password;
    this.window = 0;
    this.vnd = new Uint8Array(36);
    this.fill = 0; this.at = 0; this.buf = new Uint8Array(TK.PAGE);
    this.wanted = false;
    this.busy = 0;              /* reads before the core gets to the write */
    this.busyEach = 5;
    this.badAt = null;
    this.freads = 0;
    this.committed = false;
    this.writes = [];
    this.clobber = 0;
  }
  info() {
    const v = this.vnd;
    v.fill(0); v[0] = 0x40; v[1] = 0x44; v[2] = 0x4D; v[3] = 3; v[4] = 6;
    v[7] = this.password ? (this.unlocked ? 0x06 : 0x02) : 0x04;
    v[12] = this.mode; v[13] = this.mode & cu.CU_CORE_APP ? this.flash[TK.MAGIC + 4] : 0;
    v[14] = TK.API; v[15] = 0; v[16] = 0; v[17] = 0x00; v[18] = 0x70; v[19] = TK.PAGE; v[20] = 1;
  }
  writePage() {
    const a = this.at;
    if (a !== 0) this.flash.fill(0xFF, 0, TK.PAGE);
    this.flash.set(this.buf, a);
    if (this.badAt === a) this.flash[a + 7] ^= 0x20;
    const ok = this.flash.subarray(a, a + TK.PAGE).every((v, i) => v === this.buf[i]);
    this.vnd[0] = ok ? cu.CU.PAGE : cu.CU.REFUSED; this.vnd[1] = a & 0xFF; this.vnd[2] = a >> 8;
    this.wanted = false; this.fill = 0;
    this.writes.push(a);
  }
  async send(r) {
    if (this.committed) throw new Error('the device is gone');
    this.vnd.set(r);
    const cmd = r[0], addr = r[1] | (r[2] << 8), n = r[3];
    const app = !!(this.mode & cu.CU_CORE_APP);
    const refuse = () => { this.vnd[0] = cu.CU.REFUSED; };
    switch (cmd) {
    case cu.CU.INFO: this.info(); break;
    case cu.CU.UPDATE: if (app) this.window = 0; else refuse(); break;
    case cu.CU.FREAD: this.freads++; refuse(); break;
    case cu.CU.PAGE: {
      const q = (addr & (TK.PAGE - 1)) / 32;
      if (!this.unlocked || (app && this.window >= 60) || n !== 32 || addr % 32
          || addr >= TK.END || this.wanted
          || (q && (this.fill !== (1 << q) - 1 || this.at !== (addr & ~(TK.PAGE - 1))))) {
        refuse(); break;
      }
      this.buf.set(r.subarray(4, 36), q * 32);
      this.at = addr & ~(TK.PAGE - 1);
      this.fill = q ? this.fill | 1 << q : 1;
      this.mode = cu.CU_CORE_UPDATE;
      if (q === 3) { this.wanted = true; this.vnd[0] = 0; this.busy = this.busyEach; }
      break;
    }
    case cu.CU.COMMIT: {
      const f = this.flash, m = TK.MAGIC, len = f[m + 2] | f[m + 3] << 8;
      const ok = this.mode === cu.CU_CORE_UPDATE && !this.wanted
               && f[m] === 0x54 && f[m + 1] === 0x4B && f[m + 5] === TK.API
               && crc16(f.subarray(0, len + 2)) === 0;
      if (ok) this.committed = true; else refuse();
      break;
    }
    default: refuse();
    }
  }
  async receive() {
    if (this.wanted && --this.busy < 0) this.writePage();
    if (this.clobber && Math.random() < this.clobber) this.info();  /* another tab */
    return this.vnd.slice();
  }
}

/* A KeeTap app: vectors, the jmps, the header at 0xB8, a body, its CRC */
function makeTapKeyApp(bodyLen, version, seed, api = TK.API) {
  const len = TK.MAGIC + 6 + bodyLen;
  const bytes = new Uint8Array(len + 2);
  for (let i = 0; i < TK.MAGIC; i++) bytes[i] = 0x0C + i;
  bytes[TK.MAGIC] = 0x54; bytes[TK.MAGIC + 1] = 0x4B;
  bytes[TK.MAGIC + 2] = len & 0xFF; bytes[TK.MAGIC + 3] = len >> 8;
  bytes[TK.MAGIC + 4] = version; bytes[TK.MAGIC + 5] = api;
  for (let i = 0; i < bodyLen; i++) bytes[TK.MAGIC + 6 + i] = (seed + i * 11) & 0xFF;
  const c = crc16(bytes.subarray(0, len));
  bytes[len] = c & 0xFF; bytes[len + 1] = c >> 8;
  return bytes;
}
const tkImg = bytes => parseIntelHex(toHex(bytes, 0), 0x8000);

async function tapkey() {
  console.log('10. KeeTap: INFO says the board, and its region');
  {
    const b = new FakeTapKey({ app: makeTapKeyApp(300, 17, 1) });
    const info = await infoOf(b);
    check(info.board === cu.CU_TAPKEY && info.start === 0 && info.end === 0x7000
          && info.page === 128 && info.app === 17 && info.core === 6, JSON.stringify(info));
    const dm = new FakeBoard({ app: makeApp(300, 10, 1) });
    dm.info(); dm.vnd[20] = 1;             /* whatever is left there: core 5 says nothing */
    check(cu.coreInfo(dm.vnd).board === 0, 'a DigiMacro core read as a board');
    check(cu.CU_TK_MAGIC_AT === TK.MAGIC, 'KeeTap\'s magic is not at 0xB8');
  }

  console.log('11. KeeTap: a whole update in quarters, the first page last, no FREAD');
  {
    const b = new FakeTapKey({ app: makeTapKeyApp(300, 16, 1) });
    const app = makeTapKeyApp(3000, 17, 2);
    let seen = 0;
    await cu.writeApp(b, tkImg(app), await infoOf(b), { onPage: n => { seen = n; } });
    check(b.committed, 'the commit was refused');
    check(b.flash.subarray(0, app.length).every((v, i) => v === app[i]), 'the flash is wrong');
    const pages = Math.ceil(app.length / 128);
    check(seen === pages && b.writes.length === pages, `${seen} pages, ${b.writes.length} written`);
    check(b.writes[b.writes.length - 1] === 0 && !b.writes.slice(0, -1).includes(0),
          `page 0 not last: ${b.writes.join(',')}`);
    check(b.freads === 0, `${b.freads} FREADs sent to a KeeTap`);
    const last = 0x80 * (pages - 1);
    check(b.flash.subarray(last + app.length % 128, last + 128).every(v => v === 0xFF),
          'the last page is not padded with 0xFF');
  }

  console.log('12. KeeTap: slow writes, and another program asking');
  for (const busy of [0, 1, 40]) {
    const b = new FakeTapKey({ app: makeTapKeyApp(300, 16, 1) });
    b.busyEach = busy; b.clobber = 0.15;
    const app = makeTapKeyApp(1200, 17, 3);
    let msg = null;
    try { await cu.writeApp(b, tkImg(app), await infoOf(b)); } catch (e) { msg = e.message; }
    check(b.committed, `busy ${busy}: ${msg}`);
  }

  console.log('13. KeeTap: a page that fails its verify, the window, the password');
  {
    const b = new FakeTapKey({ app: makeTapKeyApp(300, 16, 1) });
    b.badAt = 0x100;
    let msg = null;
    try { await cu.writeApp(b, tkImg(makeTapKeyApp(1200, 17, 4)), await infoOf(b)); }
    catch (e) { msg = e.message; }
    check(/cu-not-held/.test(msg || '') && /0x0100/.test(msg), `a bad page: ${msg}`);
    check(!b.committed, 'committed anyway');

    const w = new FakeTapKey({ app: makeTapKeyApp(300, 16, 1) });
    w.window = 70;
    msg = null;
    try { await cu.writeApp(w, tkImg(makeTapKeyApp(500, 17, 4)), await infoOf(w)); }
    catch (e) { msg = e.message; }
    check(/cu-first-refused/.test(msg || ''), `the window shut: ${msg}`);
    await cu.askOwn(w, cu.CU.UPDATE);
    await cu.writeApp(w, tkImg(makeTapKeyApp(500, 17, 4)), await infoOf(w));
    check(w.committed, 'after UPDATE it was refused');

    const p = new FakeTapKey({ app: makeTapKeyApp(300, 16, 1), password: 'x' });
    msg = null;
    try { await cu.writeApp(p, tkImg(makeTapKeyApp(500, 17, 4)), await infoOf(p)); }
    catch (e) { msg = e.message; }
    check(/cu-first-refused/.test(msg || ''), `locked: ${msg}`);
  }

  console.log('14. KeeTap: cut off half way, it has no app, and the next update finishes');
  {
    const b = new FakeTapKey({ app: makeTapKeyApp(300, 16, 1) });
    const app = makeTapKeyApp(2000, 17, 5);
    let n = 0;
    try {
      await cu.writeApp(b, tkImg(app), await infoOf(b),
                        { pause: async () => { if (++n === 4) throw new Error('the cable'); } });
    } catch (e) {}
    check(b.flash.subarray(0, 128).every(v => v === 0xFF), 'the first page survived');
    b.mode = 0;                     /* it boots to the core alone */
    await cu.writeApp(b, tkImg(app), await infoOf(b));
    check(b.committed, 'the second update was refused');
  }

  console.log('15. KeeTap\'s image here: the right board, version and CRC');
  {
    const FW = path.join(__dirname, '../web/firmware');
    const f = path.join(FW, 'keetap.hex');
    const tkInfo = { start: 0, end: 0x7000, page: 128, api: 1, board: cu.CU_TAPKEY };
    const dmInfo = { start: APP_START, end: APP_END, page: PAGE, api: API, board: 0 };
    const meta = JSON.parse(fs.readFileSync(path.join(FW, 'keetap.json'), 'utf8'));
    const text = fs.readFileSync(f, 'utf8');
    const img = parseIntelHex(text, 0x8000);
    const { version } = cu.appPages(img, tkInfo);
    check(version === meta.app && meta.app >= 18 && meta.api === 1, `hex ${version}, json ${meta.app}`);
    const len = img.data[TK.MAGIC + 2] | img.data[TK.MAGIC + 3] << 8;
    check(crc16(img.data.subarray(0, len + 2)) === 0, 'its CRC is not stamped');
    /* KEETAP_DIR: KeeTap's checkout, when it is not ../../KeeTap (a worktree on another branch) */
    const theirs = path.join(process.env.KEETAP_DIR || path.join(__dirname, '../../KeeTap'), 'app/keetap.hex');
    if (fs.existsSync(theirs))
      check(fs.readFileSync(theirs, 'utf8') === text, 'it is not KeeTap\'s app/keetap.hex');
    const refused = (file, size, info) => {
      try { cu.appPages(parseIntelHex(fs.readFileSync(path.join(FW, file), 'utf8'), size), info); }
      catch (e) { return true; }
      return false;
    };
    check(refused('keetap.hex', 0x8000, dmInfo), 'KeeTap\'s app fits a DigiMacro');
    for (const dm of ['digimacro-v2.hex', 'digimacro-uninstall.hex', 'digimacro-coreupdate.hex'])
      if (fs.existsSync(path.join(FW, dm)))
        check(refused(dm, 0x8000, tkInfo), `${dm} fits a KeeTap`);
    /* and the whole image, into the fake */
    const b = new FakeTapKey({ app: makeTapKeyApp(300, 16, 1) });
    await cu.writeApp(b, img, await infoOf(b));
    check(b.committed && b.flash.subarray(0, len + 2).every((v, i) => v === img.data[i]),
          'the shipped image does not go on');
  }
}

main().catch(e => { console.log('  FAIL: ' + e.stack); process.exit(1); });
