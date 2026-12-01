/* Checks web/backup.js: that its scrypt is scrypt, and that a backup only
 * opens for the right password and only as the file it was saved as.
 *
 * scrypt is written out by hand there, since browsers do not have it, so it is
 * checked against node's own -- the one implementation here that nobody on
 * this project wrote -- at small costs and at the real one.
 */
const nodeCrypto = require('crypto');
/* The page uses the browser's Web Crypto; node 18 has the same thing, but
   only gives it to scripts as require('crypto').webcrypto. */
if (!globalThis.crypto) globalThis.crypto = nodeCrypto.webcrypto;
const bk = require('../web/backup.js');

let fails = 0;
const check = (ok, what) => { if (!ok) { console.log('  FAIL: ' + what); fails++; } };
const hex = b => Buffer.from(b).toString('hex');

(async () => {
  console.log('1. scrypt agrees with node\'s');
  for (const [pass, salt, N, r, p] of [
    ['password', 'NaCl', 1024, 8, 16],                  /* RFC 7914's second vector */
    ['pleaseletmein', 'SodiumChloride', 16384, 8, 1],   /* ...and its third */
    ['x', 'y', 16, 1, 1],
    ['coração', 'sal', 64, 2, 3],                       /* not ASCII */
  ]) {
    const mine = await bk.scrypt(Buffer.from(pass), Buffer.from(salt), N, r, p, 64);
    const theirs = nodeCrypto.scryptSync(pass, salt, 64, { N, r, p, maxmem: 256 * 1024 * 1024 });
    check(hex(mine) === hex(theirs), `${pass}/${salt} N=${N} r=${r} p=${p}`);
  }
  /* RFC 7914, section 12, written out so this does not only trust node */
  const rfc = await bk.scrypt(Buffer.from('password'), Buffer.from('NaCl'), 1024, 8, 16, 64);
  check(hex(rfc).startsWith('fdbabe1c9d3472007856e7190d01e9fe7c6ad7cbc8237830e77376634b373162'),
        'RFC 7914 vector 2');

  console.log('2. at the real cost, too');
  const t0 = Date.now();
  const real = await bk.scrypt(Buffer.from('test1234'), Buffer.from('0123456789abcdef'),
                               bk.SCRYPT.N, bk.SCRYPT.r, bk.SCRYPT.p, 32);
  const ms = Date.now() - t0;
  check(hex(real) === hex(nodeCrypto.scryptSync('test1234', '0123456789abcdef', 32,
          { ...bk.SCRYPT, maxmem: 256 * 1024 * 1024 })), 'BIP38 parameters');
  console.log(`   (${ms} ms, here)`);

  const image = new Uint8Array(512).map((_, i) => (i * 37 + 11) & 0xFF);
  const meta = { serial: '7DD5DC7E', firmware: 6, saved: '2026-10-08' };

  console.log('3. a backup opens with its password, and only with it');
  const file = await bk.makeBackup(image, 'correct horse', meta);
  check(bk.readBackupHeader(file).encrypted, 'it says it is encrypted');
  check(!file.includes(Buffer.from(image.slice(0, 32)).toString('base64').slice(0, 20)),
        'and the image is not in it in the clear');
  check(hex(await bk.openBackup(file, 'correct horse')) === hex(image), 'round trip');
  let msg = null;
  try { await bk.openBackup(file, 'correct horsE'); } catch (e) { msg = e.message; }
  check(msg === 'backup-wrong-password', `wrong password: ${msg}`);

  console.log('4. the header cannot be swapped onto other contents');
  const f = JSON.parse(file);
  f.serial = 'DEADBEEF';
  msg = null;
  try { await bk.openBackup(JSON.stringify(f), 'correct horse'); } catch (e) { msg = e.message; }
  check(msg === 'backup-wrong-password', `a changed serial must not open: ${msg}`);

  console.log('5. a board with no password saves the image as it is');
  const plain = await bk.makeBackup(image, null, meta);
  check(!bk.readBackupHeader(plain).encrypted, 'it says it is not encrypted');
  check(hex(await bk.openBackup(plain, null)) === hex(image), 'and it comes back');

  console.log('6. what is not a backup, or not one this page understands');
  for (const [text, want] of [
    ['not json', 'backup-not-one'],
    ['{"format":"something-else"}', 'backup-not-one'],
    [JSON.stringify({ ...JSON.parse(plain), map: 2 }), 'backup-other-map'],
    [JSON.stringify({ ...JSON.parse(file), kdf: { ...JSON.parse(file).kdf, N: 1 << 24 } }),
     'backup-not-one'],                                 /* a cost meant to hang the page */
    [JSON.stringify({ ...JSON.parse(file), kdf: { ...JSON.parse(file).kdf, N: 32768 } }),
     'backup-not-one'],                                 /* dearer than the page makes */
    [JSON.stringify({ ...JSON.parse(file), kdf: { ...JSON.parse(file).kdf, N: 2.5 } }),
     'backup-not-one'],                                 /* not a whole number */
    [JSON.stringify({ ...JSON.parse(file), kdf: { ...JSON.parse(file).kdf, r: 1.5 } }),
     'backup-not-one'],
    ['null', 'backup-not-one'],
    [JSON.stringify({ ...JSON.parse(file), cipher: undefined }), 'backup-not-one'],
    [JSON.stringify({ ...JSON.parse(file), image: '%%%not base64' }), 'backup-not-one'],
    [JSON.stringify({ ...JSON.parse(plain), image: undefined }), 'backup-not-one'],
  ]) {
    msg = null;
    try { await bk.openBackup(text, 'correct horse'); } catch (e) { msg = e.message; }
    check(msg === want, `${text.slice(0, 30)}...: ${msg}`);
  }

  console.log('7. a DigiMacro backup says nothing of boards, as before KeeTap');
  check(!('board' in JSON.parse(file)) && !('board' in JSON.parse(plain)),
        'a DigiMacro backup names a board');
  check(bk.readBackupHeader(file).board === 'digimacro', 'and reads as DigiMacro\'s');
  const dm = await bk.makeBackup(image, null, { ...meta, board: 'digimacro' });
  check(dm === plain, 'saying digimacro changes the file');

  console.log('8. a KeeTap backup: its 960 bytes, and its board, bound in');
  const tk = new Uint8Array(bk.BACKUP_BOARDS.tapkey).map((_, i) => (i * 13 + 5) & 0xFF);
  check(tk.length === 960, `KeeTap's image is ${tk.length} bytes`);
  const tkMeta = { serial: '', firmware: 17, saved: '2026-11-19', board: 'tapkey' };
  const tkFile = await bk.makeBackup(tk, 'correct horse', tkMeta);
  check(bk.readBackupHeader(tkFile).board === 'tapkey', 'it does not say KeeTap');
  check(hex(await bk.openBackup(tkFile, 'correct horse')) === hex(tk), 'encrypted round trip');
  const tkPlain = await bk.makeBackup(tk, null, tkMeta);
  check(hex(await bk.openBackup(tkPlain, null)) === hex(tk), 'plain round trip');
  /* the board is in the additional data: a KeeTap file cannot be passed off
     as DigiMacro's, or the other way round */
  const strip = JSON.parse(tkFile); delete strip.board;
  msg = null;
  try { await bk.openBackup(JSON.stringify(strip), 'correct horse'); } catch (e) { msg = e.message; }
  check(msg === 'backup-wrong-password', `KeeTap's file without its board: ${msg}`);
  msg = null;
  try { await bk.openBackup(JSON.stringify({ ...JSON.parse(file), board: 'tapkey' }), 'correct horse'); }
  catch (e) { msg = e.message; }
  check(msg === 'backup-wrong-password', `DigiMacro's file called KeeTap's: ${msg}`);
  /* in the clear, the size gives it away */
  for (const [text, want] of [
    [JSON.stringify({ ...JSON.parse(tkPlain), board: undefined }), 'backup-not-one'],
    [JSON.stringify({ ...JSON.parse(plain), board: 'tapkey' }), 'backup-not-one'],
    [JSON.stringify({ ...JSON.parse(plain), board: 'toaster' }), 'backup-other-map'],
  ]) {
    msg = null;
    try { await bk.openBackup(text, null); } catch (e) { msg = e.message; }
    check(msg === want, `${text.slice(-40)}: ${msg}`);
  }

  console.log('9. a DigiMacro image onto a KeeTap: the table, the settings moved, the rest kept');
  const dmImg = new Uint8Array(512).map((_, i) => (i * 7 + 3) & 0xFF);
  const own = new Uint8Array(32).map((_, i) => 0xA0 + i);
  const conv = bk.digimacroToTapkey(dmImg, own);
  check(conv.length === 0x3C0, `the KeeTap image is ${conv.length} bytes`);
  check(hex(conv.slice(0, 0x1E0)) === hex(dmImg.slice(0, 0x1E0)), 'the table at 0, as it was');
  check(conv.slice(0x1E0, 0x380).every(b => b === 0xFF), 'the rest of the table empty');
  check(hex(conv.slice(0x380, 0x3A0)) === hex(dmImg.slice(0x1E0, 0x200)),
        'the settings at 0x380, each at its offset');
  check(hex(conv.slice(0x3A0)) === hex(own), "the KeeTap's signer bytes and trim kept");
  for (const [a, b] of [[new Uint8Array(511), own], [dmImg, new Uint8Array(31)]]) {
    msg = null;
    try { bk.digimacroToTapkey(a, b); } catch (e) { msg = e.message; }
    check(msg === 'backup-not-one', `the wrong sizes refused: ${msg}`);
  }

  console.log('10. a KeeTap image onto a DigiMacro: the table converted, the serial its own');
  {
    const tb = require('../web/table.js');
    tb.setBoard('tapkey');
    const tkImg = new Uint8Array(0x3C0).fill(0xFF);
    tkImg.set(tb.encodeTable([{ code: '.', text: 'a{tone A4:5}b' }, { code: '-', text: '{sign 1}c' }]));
    const sets = new Uint8Array(32).map((_, i) => 0x40 + i);
    sets[0x13] = tb.header('-');                        /* the power-on macro: one that goes */
    tkImg.set(sets, 0x380);
    tkImg.set(new Uint8Array(32).fill(0x77), 0x3A0);    /* KeeTap's own: not DigiMacro's */
    const mine = Uint8Array.from([1, 2, 3, 4]);
    const r = bk.tapkeyToDigimacro(tkImg, mine, tb.tableToDigimacro, tb.header);
    tb.setBoard('digimacro');
    check(r.image.length === 512, `DigiMacro's image is ${r.image.length} bytes`);
    check(hex(r.image.slice(0x1E0, 0x1E4)) === '01020304', "the DigiMacro's own serial");
    check(hex(r.image.slice(0x1E4, 0x1F3)) === hex(sets.slice(4, 0x13)), 'the settings, each at its offset');
    check(r.image[0x1F3] === 0xFF, 'a power-on macro that went: none');
    check(hex(r.image.slice(0x1F4)) === hex(sets.slice(0x14)), 'the password where the core checks it');
    const rows = tb.decodeTable(r.image);
    check(rows.length === 1 && rows[0].text === 'ab', `the table: ${JSON.stringify(rows)}`);
    check(r.dropped.join() === '-' && r.toned.join() === '.', `what changed: ${r.dropped} / ${r.toned}`);
    check(r.image.slice(rows.length ? 4 : 0, 0x1E0).includes(0xFF), 'ends inside 0x1E0');
  }

  console.log(fails ? '\nSOME CHECKS FAILED' : '\nall checks passed');
  process.exit(fails ? 1 : 0);
})();
