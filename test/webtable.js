/* Checks web/table.js on its own, and emits a table for the firmware to play.
 *
 *   node webtable.js            the checks
 *   node webtable.js --emit     the table, as hex on stdout
 *
 * The checks here are the ones that need no device: that text survives a trip
 * through bytes and back, and that bad input is refused with something a
 * person can act on. What they cannot answer is whether the firmware agrees
 * about what those bytes mean, which is what --emit and hexplay are for.
 */
const t = require('../web/table.js');

let fails = 0;
const check = (ok, what) => { if (!ok) { console.log('  FAIL: ' + what); fails++; } };

/* Every macro the tests write, in one place: what the firmware plays is
   built from the same list the round trip is checked against. */
const ROWS = [
  { code: 'IR3', text: 'x{IR 00 46}y' },  /* first, so a tap that wrongly
                                             matched it would show */
  { code: '.',   text: 'hello from DigiMacro\\n' },
  { code: '-',   text: 'wait{pause 1.0} ok' },
  { code: '..',  text: 'ab{4}' },      /* four b in all, not five */
  { code: '.-',  text: '{Ctrl+Left}z' },
  { code: '-.',  text: '{Ctrl+Shift+Left}{Shift+Left}{Alt+Tab}{F5}' },
  { code: '--',  text: 'A!Z {{x}} \\t' },
  { code: '...', text: 'coração{Enter}' },      /* needs the dead keys below */
  { code: '..-', text: 'tv{IR 00 45}on{IR 80 c5}!' },  /* and the remote's: see
                                                     run.sh */
  { code: '...-', text: 'z{goto IR3}' },
];

/* The rows include accented text, so the layout has to be the one that can
   type it -- and saying so here keeps --emit deterministic. */
t.setLayout('us-intl');

/* Secrets, for the firmware to open (run.sh): with the key, each must type
   exactly what the same macro typed in the clear does. */
const SECRET_EMIT = [
  { code: '.',  text: 'user\\t{secret}hunter2{Enter}' },
  { code: '-',  text: '{secret!}{Ctrl+a}top (secret){3} {pause 0.5}{goto ..}' },
  { code: '..', text: 'plain{IR 00 45}x' },
  { code: '.-', text: '{secret}' + 'The quick brown fox jumps over the lazy dog. '.repeat(5) },
  { code: '-.', text: 'abc{4}{secret}(xy){3}z{Shift+Left}' },
];
const EMIT_KEY = Uint8Array.from({ length: 16 }, (_, i) => 0xA0 + i);
const hexOf = b => [...b].map(v => v.toString(16).padStart(2, '0')).join(' ');
if (process.argv.includes('--emit-secret') || process.argv.includes('--emit-clear')) {
  const clear = process.argv.includes('--emit-clear');
  let s = 1;
  const random = n => Uint8Array.from({ length: n }, () => (s = (s * 69069 + 1) >>> 0) >>> 24);
  const rows = clear ? SECRET_EMIT.map(r => ({ ...r, text: r.text.replace(/\{secret!?\}/, '') }))
                     : SECRET_EMIT;
  const table = t.encodeTable(rows, clear ? {} : { key: EMIT_KEY });
  if (!clear) {                       /* sealed with that randomness, so that a
                                         failure can be reproduced */
    const seal = plain => t.sealSecret(EMIT_KEY, plain, random);
    table.set(t.packTable(rows.map(r => [r.code, t.encodeMacro(r.text, seal)])));
  }
  const e = new Uint8Array(512).fill(0xFF);
  e.set(table, 0);
  if (!clear) e.set(t.keyCheck(EMIT_KEY), t.CHECK_ADDR);
  process.stdout.write(hexOf(e) + '\n' + (clear ? '' : 'key=' + hexOf(EMIT_KEY).replace(/ /g, '')));
  process.exit(0);
}

if (process.argv.includes('--emit-totp')) {
  /* What the simulated board plays: a plain {totp}, a sealed one, the page's
     own base32 and midstates, RFC 6238's secret */
  const SECRET = 'GEZD GNBV GY3T QOJQ GEZD GNBV GY3T QOJQ';
  let s = 7;
  const random = n => Uint8Array.from({ length: n }, () => (s = (s * 69069 + 1) >>> 0) >>> 24);
  const seal = plain => t.sealSecret(EMIT_KEY, plain, random);
  const rows = [{ code: '.', text: `ab{totp ${SECRET}}c` },
                { code: '-', text: `{secret!}{totp ${SECRET}}d` }];
  const table = t.packTable(rows.map(r => [r.code, t.encodeMacro(r.text, seal)]));
  const e = new Uint8Array(512).fill(0xFF);
  e.set(table, 0);
  e.set(t.keyCheck(EMIT_KEY), t.CHECK_ADDR);
  process.stdout.write(hexOf(e) + '\nkey=' + hexOf(EMIT_KEY).replace(/ /g, ''));
  process.exit(0);
}

if (process.argv.includes('--emit')) {
  process.stdout.write([...t.encodeTable(ROWS)]
    .map(v => v.toString(16).padStart(2, '0')).join(' '));
  process.exit(0);
}

console.log('1. text survives being encoded and decoded');
/* Not every form is its own normal form -- "{Enter}" comes back as "\\n", and
   "{Ctrl++}" as "{Ctrl+Shift+=}", since + IS shift and equals. What must hold
   is that encoding the decoded form gives the same bytes: a table read off a
   board and written back unchanged must not drift. */
for (const text of [...ROWS.map(r => r.text),
     '{Enter}{Tab}{Space}{Backspace}', '{Ctrl++}', '{Gui+r}', 'a{x255}', 'a{255}',
     'x{pause 25.5}y', '{Esc}{Home}{PgDn}{Del}{Menu}', 'a\\\\b\\nc',
     '{{', '{Shift+F12}', '{Win+d}', '{Control+Alt+Delete}']) {
  let bytes, back, again;
  try {
    bytes = t.encodeMacro(text);
    back = t.decodeMacro(bytes);
    again = t.encodeMacro(back);
  } catch (e) {
    check(false, `${JSON.stringify(text)} threw: ${e.message}`);
    continue;
  }
  check(JSON.stringify(bytes) === JSON.stringify(again),
        `${JSON.stringify(text)} -> ${JSON.stringify(back)} is not stable`);
}

console.log('2. a whole table survives it too');
const table = t.encodeTable(ROWS);
const readBack = t.decodeTable(table);
check(readBack.length === ROWS.length,
      `${ROWS.length} macros in, ${readBack.length} out`);
check(JSON.stringify(t.encodeTable(readBack)) === JSON.stringify([...table]) ||
      JSON.stringify([...t.encodeTable(readBack)]) === JSON.stringify([...table]),
      'a table read back and written again must be the same bytes');

console.log('3. the walk stops where the firmware stops');
/* Anything an earlier, longer table left past the terminator is unreachable
   to the firmware, so the editor must not show it either. */
const littered = new Uint8Array(t.TABLE_TOP);
littered.set(table, 0);
littered.set([0x00, 0x0b, 0x00], table.length);      /* a stale entry after it */
check(t.decodeTable(littered).length === ROWS.length,
      'entries past the terminator must stay invisible');
check(t.decodeTable(new Uint8Array(4).fill(0xFF)).length === 0,
      'a virgin chip is an empty table');

console.log('4. a mistake is refused, with a reason');
t.setLayout('us-intl');
for (const [text, want] of [
  ['{',              /no \}/],
  ['{Ctrl+}',        /no key after/],
  ['{Nope+a}',       /not a modifier/],
  ['{Blah}',         /not a key/],
  ['{pause 0}',      /0\.1 to 25\.5/],
  ['{pause 30}',     /0\.1 to 25\.5/],
  ['a{0}',           /1 to 256/],
  ['a{x0}',          /1 to 256/],
  ['a{x300}',        /1 to 256/],
  ['a{257}',         /1 to 256/],
  ['{x3}',           /nothing to repeat/],
  ['\\q',            /means nothing/],
  ['λ',         /no key for/],      /* no layout here can type a lambda */
]) {
  let msg = null;
  try { t.encodeMacro(text); } catch (e) { msg = e.message; }
  check(msg !== null && want.test(msg),
        `${JSON.stringify(text)} should be refused with ${want}, got ` +
        (msg === null ? 'no error at all' : JSON.stringify(msg)));
}

console.log('5. a table that cannot fit is refused');
let msg = null;
try {
  t.encodeTable([{ code: '.', text: 'x'.repeat(t.TABLE_TOP) }]);
} catch (e) { msg = e.message; }
check(msg !== null && /only \d+ fit/.test(msg), `oversize table: ${msg}`);

msg = null;
try { t.encodeTable([{ code: '.', text: 'a' }, { code: '.', text: 'b' }]); }
catch (e) { msg = e.message; }
check(msg !== null && /twice/.test(msg), `a repeated code: ${msg}`);

msg = null;
try { t.encodeTable([{ code: '......', text: 'a' }]); }
catch (e) { msg = e.message; }
check(msg !== null && /not a code/.test(msg), `six symbols: ${msg}`);

console.log('5b. a count counts, and a group says what it counts');
/* {n} reads as a quantifier does in a regular expression: n in all. The
   firmware counts the EXTRA ones, so the two differ by one and the encoder
   is where that is reconciled. */
check(JSON.stringify(t.encodeMacro('a{3}')) === JSON.stringify([0x04, 0x03, 0x02]),
      'a{3} is "a" and two more');
check(JSON.stringify(t.encodeMacro('x{1}')) === JSON.stringify([0x1B]),
      'one of something is just the something');
/* The reason the group exists: an accented letter is two keystrokes, so
   repeating "the previous keystroke" repeats the letter alone. */
check(JSON.stringify(t.encodeMacro('ç{5}')) ===
      JSON.stringify([t.ESC_MARK, 0x34, 0x06, 0x03, 0x04]),
      'ç{5} marks the pair, so the accent repeats with the letter');
check(JSON.stringify(t.encodeMacro('(ab){3}')) ===
      JSON.stringify([t.ESC_MARK, 0x04, 0x05, 0x03, 0x02]), '(ab){3} is a group');
/* A parenthesis is a parenthesis unless a count follows the closing one. */
check(!t.encodeMacro('f(x)').includes(t.ESC_MARK), 'f(x) has no group in it');
check(t.encodeMacro('f(x){2}').includes(t.ESC_MARK), 'f(x){2} does');
msg = null;
try { t.encodeMacro('(a{2}b){3}'); } catch (e) { msg = e.message; }
check(msg !== null && /one mark/.test(msg),
      `a count inside a group must be refused, got ${JSON.stringify(msg)}`);
msg = null;
try { t.encodeMacro('(){2}'); } catch (e) { msg = e.message; }
check(msg !== null && /nothing in it/.test(msg), `an empty group: ${msg}`);

for (const text of ['a{3}', 'ç{5}', '(ab){3}', 'f(x)', 'f(x){2}', 'x{1}',
                    '{Ctrl+c}{3}', '(oi){2}!', '(\\n){3}', 'coração{2}',
                    'a(b){2}c', 'x{256}', '((a){2}){3}', 'f\\(x\\){2}']) {
  const bytes = t.encodeMacro(text);
  const again = t.encodeMacro(t.decodeMacro(bytes));
  check(JSON.stringify(bytes) === JSON.stringify(again),
        `${JSON.stringify(text)} drifts: ${JSON.stringify(t.decodeMacro(bytes))}`);
}

console.log('5c. jumps, and the loop nothing could stop');
check(JSON.stringify(t.encodeMacro('a{goto .}')) ===
      JSON.stringify([0x04, t.ESC_JUMP, 0x01]),
      'the jump carries the header plus one, since a zero would end the macro');
check(t.decodeMacro(t.encodeMacro('{goto -.}')) === '{goto -.}',
      'and reads back as the code it names');

/* Touching the pad stops a macro, so a loop that types or pauses can always be
   got out of and is a feature. A loop that does neither never reaches a point
   where anyone is asked, so the firmware counts jumps instead -- and nobody
   meant to write one. Only what happens BEFORE the jump counts, since nothing
   after a jump ever runs. */
for (const [rows, want] of [
  [[{ code: '.', text: 'a{goto -}' }, { code: '-', text: 'b' }], null],
  [[{ code: '.', text: 'a{pause 1.0}{goto .}' }], null],
  [[{ code: '.', text: 'a{goto .}' }], null],
  [[{ code: '.', text: 'a{goto -}' }, { code: '-', text: 'b{goto .}' }], null],
  [[{ code: '.', text: '{goto -}' }, { code: '-', text: '{goto .}' }], /never type or pause/],
  [[{ code: '.', text: '{goto .}' }], /never type or pause/],
  [[{ code: '.', text: 'a{goto -}{pause 1.0}' }, { code: '-', text: '{goto .}' }], null],
  [[{ code: '.', text: 'a{goto --}' }], /no macro with that code/],
]) {
  let msg = null;
  try { t.encodeTable(rows); } catch (e) { msg = e.message; }
  if (want === null)
    check(msg === null, `${rows[0].text} should be allowed, got ${msg}`);
  else
    check(msg !== null && want.test(msg),
          `${rows[0].text} should be refused with ${want}, got ` +
          (msg === null ? 'nothing' : JSON.stringify(msg)));
}

console.log('5d. v2\'s host check: gone, but readable');
/* Firmware 16 refuses every {host}; one read off an older table still shows,
   so that it can be changed into a {secret} */
msg = null;
try { t.encodeMacro('{host}pw'); } catch (e) { msg = e.message; }
check(msg !== null && /\{secret\}/.test(msg), `{host} is refused, pointing at {secret}: ${msg}`);
msg = null;
try { t.encodeMacro('a{HOST!}'); } catch (e) { msg = e.message; }
check(msg !== null, '{host!} too, any case');
check(t.decodeMacro([0x13, t.ESC_HOST, t.HOST_SILENT, 0x1A]) === 'p{host}w' &&
      t.decodeMacro([t.ESC_HOST, t.HOST_LOUD]) === '{host!}',
      'and both read back as themselves');
check(t.encodeMacro('host').length === 4, 'the word is just a word');

/* The two ends define these separately, so read the firmware's own values
   rather than trust that somebody remembered to change both. */
const ino = require('fs').readFileSync(require('path').join(__dirname, '../DigiMacro.ino'), 'utf8');
const def = name => Number(new RegExp(`#define ${name}\\s+(0x[0-9A-Fa-f]+|\\d+)`).exec(ino)?.[1]);
for (const name of ['ESC_HOST', 'HOST_SILENT', 'HOST_LOUD', 'ESC_JUMP', 'ESC_MARK',
                    'ESC_IR'])
  check(def(name) === t[name], `${name}: the firmware says ${def(name)}, table.js ${t[name]}`);

console.log('5e. the remote');
const ir = text => JSON.stringify(t.encodeMacro(text));
check(ir('{IR 00 45}') === JSON.stringify([t.ESC_IR, 0x80, 0xC5, 0x80]),
      `{IR 00 45}: ${ir('{IR 00 45}')}`);
check(ir('{ir FF 80}') === JSON.stringify([t.ESC_IR, 0xFF, 0x80, 0x83]),
      `{ir FF 80}: high bits in the third byte, any case: ${ir('{ir FF 80}')}`);
check(ir('{IR 7 a}') === ir('{IR 07 0a}'), 'one digit is a byte too');
for (const bad of ['{IR}', '{IR 00}', '{IR 100 00}', '{IR 00 45 01}', '{IR xx 00}',
                   '{IR0045}'])
  { msg = null; try { t.encodeMacro(bad); } catch (e) { msg = e.message; }
    check(msg !== null && /two bytes/.test(msg), `${bad} is refused: ${msg}`); }
check(!t.encodeMacro('{IR 00 45}x').includes(0), 'never a zero, address 0 or not');
for (const text of ['{IR 00 45}', 'a{IR ff ff}b', '{IR 80 c5}{IR 01 7f}',
                    '{IR 80 45}{IR 00 c5}',
                    '{IR 02 03}x{2}'])
  check(t.decodeMacro(t.encodeMacro(text)) === text,
        `${text} reads back as ${t.decodeMacro(t.encodeMacro(text))}`);
/* {IR 02 03} holds 0x82 and 0x83 -- the mark's and the host check's values
   -- so anything that walks a macro byte by byte rather than escape by
   escape finds things that are not there. */
check(t.macroWarnings(t.encodeMacro('{IR 02 02}{secret!}x',
                                    p => t.sealSecret(new Uint8Array(16), p))).length === 0,
      'and nothing shows: a {secret!} after one is still first');
msg = null;
try { t.encodeMacro('(a{IR 02 03}){2}'); } catch (e) { msg = e.message; }
check(msg === null, `nor a mark or a count inside a group: ${msg}`);
msg = null;
try { t.encodeMacro('x{IR 00 45}{2}'); } catch (e) { msg = e.message; }
check(msg !== null, 'a place is not a thing a count can count');
msg = null;
try { t.encodeTable([{ code: '.', text: '{IR 00 45}{goto .}' }]); } catch (e) { msg = e.message; }
check(msg !== null && /never type or pause/.test(msg), 'nor an action');

console.log('5f. IR1 to IR30, the codes no tapping makes');
const tapped = [];
for (let n = 1; n <= t.MAX_SYM; n++)
  for (let b = 0; b < 1 << n; b++) {
    let code = '';
    for (let i = n - 1; i >= 0; i--) code += (b >> i) & 1 ? '-' : '.';
    tapped.push(code);
  }
check(tapped.length === 62, 'sixty-two codes can be tapped');
for (const code of tapped)
  check(t.codeOf(t.header(code)) === code && t.tappable(code), `${code} round trips`);
const tapHdr = new Set(tapped.map(t.header));
for (let k = 1; k <= t.IR_CODES; k++) {
  const h = t.header('IR' + k);
  check(!tapHdr.has(h), `IR${k} is no tapped code's header`);
  check(t.codeOf(h) === 'IR' + k && !t.tappable('IR' + k), `IR${k} round trips`);
  check((h & 0x07) < t.MAX_SYM && h + 1 < 0xFD, `IR${k} is a header a goto can name`);
}
check(t.header('ir7') === t.header('IR7'), 'either case');
for (const bad of ['IR0', 'IR31', 'IR', 'IR 3', 'IR03', 'IR-1']) {
  msg = null;
  try { t.header(bad); } catch (e) { msg = e.message; }
  check(msg !== null && /not a code/.test(msg), `${bad} is refused: ${msg}`);
}
/* Untappable headers the page never writes come back as something it
   refuses, not as the tappable code their low bits spell. */
check(t.codeOf(0x21) === '#21', `0x21 reads as ${t.codeOf(0x21)}`);
msg = null;
try { t.header(t.codeOf(0x21)); } catch (e) { msg = e.message; }
check(msg !== null, 'and is not written back');
check(t.decodeMacro(t.encodeMacro('{goto ir5}')) === '{goto IR5}', 'a goto to one');

console.log('6. accents, on a layout that can type them');
/* The board sends scan codes, so an accent is the host's business: two
   keystrokes on a dead-key layout, and impossible on a plain US one. Getting
   that wrong silently types something else, so it is refused rather than
   guessed at. */
t.setLayout('us');
msg = null;
try { t.encodeMacro('ó'); } catch (e) { msg = e.message; }
check(msg !== null && /dead keys/.test(msg), `accent on plain US: ${msg}`);
check(t.getLayout() === 'us', 'the layout is where it was put');

t.setLayout('us-intl');
const APOS = String.fromCharCode(39);
check(JSON.stringify(t.encodeMacro('ó')) === JSON.stringify([0x34, 0x12]),
      'ó is the acute key and then o');
check(JSON.stringify(t.encodeMacro('ç')) === JSON.stringify([0x34, 0x06]),
      'ç is the acute key and then c');
check(JSON.stringify(t.encodeMacro('ã')) === JSON.stringify([0xB5, 0x04]),
      'ã is the tilde and then a');
/* A bare mark is the mark and a space, which is how a dead-key layout is
   asked for the mark alone. */
check(JSON.stringify(t.encodeMacro(APOS)) === JSON.stringify([0x34, 0x2C]),
      'a literal apostrophe is the key and a space');
/* ...and the mark with nothing that combines after it has its own form, the
   only one that survives being encoded again. */
check(t.decodeMacro([0x34, 0x17]) === '{' + APOS + '}t',
      `apostrophe then t reads back as {${APOS}}t, got ` +
      JSON.stringify(t.decodeMacro([0x34, 0x17])));
/* Pasted text may carry its accents as separate combining marks, which look
   identical and are not. */
check(JSON.stringify(t.encodeMacro('e\u0301')) === JSON.stringify(t.encodeMacro('é')),
      'a decomposed accent must encode as the composed one does');

for (const text of ['coração', 'Olá, você!', 'não{Enter}', '{Ctrl+c}á',
                    APOS, '{' + APOS + '}t', 'Ação', 'até logo']) {
  const bytes = t.encodeMacro(text);
  const again = t.encodeMacro(t.decodeMacro(bytes));
  check(JSON.stringify(bytes) === JSON.stringify(again),
        `${JSON.stringify(text)} drifts: ${JSON.stringify(t.decodeMacro(bytes))}`);
}

/* LEARN's two bytes, read by key position so the layout cannot change them */
check(t.irHeard('04 08') === '{IR 04 08}', 'irHeard reads "04 08"');
check(t.irHeard(' 8E c5 ') === '{IR 8e c5}', 'irHeard: any case, spaces around');
check(t.irHeard('04') === null && t.irHeard('04 0') === null,
      'irHeard waits for both bytes');
check(t.irHeard('04 08 1') === null && t.irHeard('0g 08') === null,
      'irHeard refuses anything else');
check(['Digit0', 'Numpad7', 'KeyA', 'KeyF', 'Space'].map(t.irKeyChar).join('') === '07af ',
      'irKeyChar maps digits, a-f and the space');
check(t.irKeyChar('KeyG') === null && t.irKeyChar('Enter') === null,
      'irKeyChar ignores other keys');

console.log('6b. ABNT2, Brazil\'s');
/* Its accents are keys of their own, ç is a key, and its apostrophe and
   quote are not dead. "/" is the keypad's and "?" is AltGr+W: the board
   cannot send ABNT2's own key for them, usage 0x87. */
t.setLayout('abnt2');
const bytesOf = s => JSON.stringify(t.encodeMacro(s));
const want = (s, b, what) => check(bytesOf(s) === JSON.stringify(b),
                                   `abnt2: ${what}, got ${bytesOf(s)}`);
want('ç', [0x33], 'ç is its own key');
want('Ç', [0xB3], 'Ç is Shift and that key');
want('á', [0x2F, 0x04], 'á is the acute key and then a');
want('à', [0xAF, 0x04], 'à is Shift and the acute key, then a');
want('ã', [0x34, 0x04], 'ã is the tilde key and then a');
want('ô', [0xB4, 0x12], 'ô is Shift and the tilde key, then o');
want('ü', [0xA3, 0x18], 'ü is Shift and 6, then u');
want(APOS + '"', [0x35, 0xB5], 'the apostrophe and the quote are plain keys');
want('~', [0x34, 0x2C], 'a bare tilde is the key and a space');
want('/', [0x54], '/ is the keypad\'s');
want('?', [t.ESC_MOD, 0x40, 0x1A], '? is AltGr+W');
want('º', [t.ESC_MOD, 0x40, 0x32], 'º is AltGr and the key beside Enter');
want(']}\\\\|;:', [0x32, 0xB2, 0x64, 0xE4, 0x38, 0xB8], 'the keys that moved');
want('{Ctrl+ç}', [t.ESC_MOD, 0x01, 0x33], 'ç takes a modifier');
check(t.decodeMacro([t.ESC_MOD, 0x40, 0x1A]) === '?', 'AltGr+W reads back as ?');
check(t.decodeMacro([0x2F, 0x17]) === '{´}t', 'the acute then t reads back as {´}t');
msg = null;
try { t.encodeMacro('ń'); } catch (e) { msg = e.message; }
check(msg !== null && /no key/.test(msg), `ń has no key on ABNT2: ${msg}`);
for (const text of ['Ação, você? Até já!', 'nº 1, 2ª via, 30°C, §3', 'pão{Enter}',
                    '(a/b?){2}', '?{3}', 'lingüiça', '~^´`¨ ' + APOS + '"',
                    '{Ctrl+c}á', 'ÀÉÎÕÜ', 'x{´}t']) {
  const bytes = t.encodeMacro(text);
  const back = t.decodeMacro(bytes);
  check(JSON.stringify(t.encodeMacro(back)) === JSON.stringify(bytes),
        `abnt2: ${JSON.stringify(text)} drifts: ${JSON.stringify(back)}`);
}
/* Every character a layout has a key for reads back as itself */
for (const name of Object.keys(t.LAYOUTS)) {
  t.setLayout(name);
  const l = t.LAYOUTS[name];
  for (const ch of [...Object.keys(l.plain), ...Object.keys(l.shifted),
                    ...Object.keys(l.altgr)]) {
    if (l.dead && ch in l.dead) continue;       /* the mark and a space */
    const back = t.decodeMacro(t.usages(ch));
    check(back === ch || back === { '\n': '\\n', '\t': '\\t', '\b': '\\b',
                                    '\\': '\\\\', '{': '{{' }[ch],
          `${name}: ${JSON.stringify(ch)} reads back as ${JSON.stringify(back)}`);
  }
}
t.setLayout('us-intl');

console.log('6c. the pointer: {x,y} and {click}');
/* {host}'s other arguments: x in 128 steps, y in 64, then a click */
const hexs = s => t.encodeMacro(s).map(v => v.toString(16)).join(' ');
check(hexs('{0,0}') === '83 80 83 40', `the corner: ${hexs('{0,0}')}`);
check(hexs('{100,100}') === '83 ff 83 7f', `the far corner: ${hexs('{100,100}')}`);
check(hexs('{click}') === '83 31', `a click: ${hexs('{click}')}`);
check(hexs('{right-click}{hold}{right-hold}{release}') === '83 32 83 21 83 22 83 20',
      `the other buttons: ${hexs('{right-click}{hold}{right-hold}{release}')}`);
check(t.decodeMacro(t.encodeMacro('{Right-Click}{right-release}')) === '{right-click}{release}',
      'any case; a release lets every button up');
check(t.decodeMacro(t.encodeMacro('{25,75}{click}')) === '{25,75}{click}',
      'a point in whole percents reads back as itself');
let drifts = 0;
for (let x = 0; x <= 100; x += 0.5)
  for (let y = 0; y <= 100; y += 0.5) {
    const b = t.encodeMacro(`{${x},${y}}`);
    if (JSON.stringify(t.encodeMacro(t.decodeMacro(b))) !== JSON.stringify(b)) drifts++;
  }
check(drifts === 0, `${drifts} points drift when read back`);
const unround = [];
for (let p = 0; p <= 100; p += 5)
  if (t.decodeMacro(t.encodeMacro(`{${p},${p}}`)) !== `{${p},${p}}`) unround.push(p);
check(!unround.length, `round percents read back as typed, though y has 64 steps: ${unround}`);
check(hexs('{50,50}{click}{3}') === '83 c0 83 60 82 83 31 3 2',
      `three clicks are a group: ${hexs('{50,50}{click}{3}')}`);
msg = null;
try { t.encodeMacro('{100.5,0}'); } catch (e) { msg = e.message; }
check(msg !== null && /percent/.test(msg), `past the edge: ${msg}`);
check(t.decodeMacro([0x83, 0x01]) === '{host}', '{host} still reads as itself');
/* {x*a,y*b}: the move's counts a report, 4a, ahead of it -- only where not 1 */
check(hexs('{40*2,90*2.75}') === '83 8 83 1b 83 b3 83 79',
      `a scaled move: ${hexs('{40*2,90*2.75}')}`);
check(hexs('{40*1,90}') === hexs('{40,90}'), 'a scale of 1 is no scale');
check(hexs('{40,90 * 3.75}') === '83 1f 83 b3 83 79', `y alone: ${hexs('{40,90 * 3.75}')}`);
for (const s of ['{40*2,90*2.75}{click}', '{40,90*0.75}', '{12*3.5,25}'])
  check(t.decodeMacro(t.encodeMacro(s)) === s, `${s} reads back as itself: ${t.decodeMacro(t.encodeMacro(s))}`);
check(t.decodeMacro(t.encodeMacro('{40*2.1,90}')) === '{40*2,90}', 'a scale goes in quarters');
msg = null;
try { t.encodeMacro('{40/2,90}'); } catch (e) { msg = e.message; }
check(msg !== null, 'the spike\'s slash is not a scale any more');
for (const bad of ['{40*0.5,90}', '{40*4,90}', '{40,90*0}']) {
  msg = null;
  try { t.encodeMacro(bad); } catch (e) { msg = e.message; }
  check(msg !== null && /scale/.test(msg), `${bad}: ${msg}`);
}

console.log('6d. modifiers alone: {Gui}, {Win}, {Cmd}, and Gui still a modifier');
check(hexs('{Gui}') === '2 8 81 f6', `{Gui}: ${hexs('{Gui}')}`);
check(hexs('{win}') === hexs('{Gui}') && hexs('{Cmd}') === hexs('{Gui}'),
      'Win and Cmd are Gui');
check(hexs('{Ctrl+Shift}') === '2 3 81 f6', `{Ctrl+Shift}: ${hexs('{Ctrl+Shift}')}`);
for (const s of ['{Gui}', 'a{Gui}b', '{Ctrl+Shift}', '{Gui}{3}', '{Gui+d}', '{Shift}x'])
  check(t.decodeMacro(t.encodeMacro(s)) === s, `${s} reads back as ${t.decodeMacro(t.encodeMacro(s))}`);
msg = null;
try { t.encodeTable([{ code: '.', text: '{Gui}' }, { code: '..', text: '{Gui}{goto .}' }]); }
catch (e) { msg = e.message; }
check(msg === null, `not a jump: ${msg}`);

console.log('6e. {clear}: the lockout forgotten, by the owner\'s choice');
check(hexs('{clear}') === '81 f7', `{clear}: ${hexs('{clear}')}`);
check(t.decodeMacro(t.encodeMacro('ab{Clear}c')) === 'ab{clear}c', 'reads back, any case');
msg = null;
try { t.encodeTable([{ code: '.-', text: 'a{clear}b' }, { code: '..', text: '{clear}{goto .-}' }]); }
catch (e) { msg = e.message; }
check(msg === null, `not a jump to nowhere, nor a loop: ${msg}`);

console.log('7. secrets');
const hex = b => [...b].map(v => v.toString(16).padStart(2, '0')).join('');
const unhex = h => Uint8Array.from(h.match(/../g).map(x => parseInt(x, 16)));
/* XTEA against the spike's vectors (build/cipher-spike, from the C reference
   checked against the published one): the published vector, then two random */
for (const [k, v, c] of [
  ['00000000000000000000000000000000', '0000000000000000', 'd8d4e9ded91e13f7'],
  ['ccc823e037ddb699c51d38fa71d871b8', 'f5de8fe876283f27', '2ca13c8511c9606e'],
  ['38bbf812743365ccb9a37f8e2f6e037a', 'a2572dc73d7e2a38', '85861e25177007f3']])
  check(hex(t.xtea(unhex(v), unhex(k))) === c, `xtea(${v}, ${k}) gives ${c}`);

/* Deterministic randomness, so a failure can be reproduced */
let seed = 85;
const rnd = n => Uint8Array.from({ length: n }, () =>
  (seed = (seed * 1103515245 + 12345) >>> 0) >>> 24);
const KEY = rnd(16), OTHER = rnd(16);
const sealer = plain => t.sealSecret(KEY, plain, rnd);

check((t.SECRET_QUIET - 1 & 7) >= t.MAX_SYM && (t.SECRET_LOUD - 1 & 7) >= t.MAX_SYM,
      "a secret's marker is a jump to a code no macro can have");
check(def('ESC_JUMP') === t.ESC_JUMP, 'the marker is the firmware\'s jump');

/* Sealing: always walkable, never zero, and back to the same keystrokes */
let sealedOk = 0, opened = 0, tries = 0;
for (let n = 0; n < 300; n++) {
  const plain = [...rnd(1 + (n * 7) % t.SECRET_MAX)].map(v => (v & 0x7F) < 4 ? 0x04 : v);
  const blob = t.sealSecret(KEY, plain, rnd);
  if (t.walkSafe(blob) && !blob.includes(0) && (blob[0] | blob[1] | blob[2] | blob[3]))
    sealedOk++;
  if (JSON.stringify(t.openSecret(KEY, blob)) === JSON.stringify(plain)) opened++;
  if (JSON.stringify(t.openSecret(OTHER, blob)) === JSON.stringify(plain)) tries++;
}
check(t.sealSecret(KEY, new Array(t.SECRET_MAX).fill(4), rnd).length === 4 + t.SECRET_MAX + 1,
      'the longest secret seals');
{ let m = null; try { t.sealSecret(KEY, new Array(t.SECRET_MAX + 1).fill(4), rnd); }
  catch (e) { m = e.message; }
  check(m !== null && /at most 255/.test(m), `one keystroke more does not: ${m}`); }
check(sealedOk === 300, `every sealed secret walks safely (${sealedOk} of 300)`);
check(opened === 300, `every sealed secret opens again (${opened} of 300)`);
check(tries === 0, `another key opens none (${tries} did)`);
/* ...though about one in 256 decrypts to something that ends in a zero:
   which is why a key is checked against the check value, never by trying */

/* The keystream, spelled out from xtea() alone: byte j is byte j&7 of
   XTEA(nonce, j>>3) -- what the firmware will compute, so a sealer that
   agreed only with its own opener would fail here */
{
  const plain = [...'abcdefghijkl'].map(c => c.charCodeAt(0) - 93);  /* a..l */
  const blob = t.sealSecret(KEY, plain, rnd);
  const ks = [...plain, 0].map((v, j) => t.xtea([...blob.slice(0, 4), j, 0, 0, 0], KEY)[0]);
  check(JSON.stringify(blob.slice(4)) ===
        JSON.stringify([...plain, 0].map((v, j) => v ^ ks[j])),
        "the keystream is XTEA(nonce, the byte's place)'s first byte, little-endian");
  check(JSON.stringify([...t.keyCheck(KEY)]) === JSON.stringify([...t.xtea(new Uint8Array(8), KEY)]),
        'the check value is XTEA(0, 0)');
}

/* A nonce of zero would give the check value's block: never used */
let zeros = 2;
const zeroFirst = n => zeros-- > 0 ? new Uint8Array(n) : rnd(n);
check(t.sealSecret(KEY, [0x04], zeroFirst).slice(0, 4).some(v => v),
      'a nonce of zero is drawn again');

/* The walk refuses what would lose its place */
check(!t.walkSafe([0x04, 0x00, 0x04]), 'a zero is not safe');
check(!t.walkSafe([0x04, 0x80, 0x81, 0x81, 0x81]), 'an {IR} is not safe');
check(!t.walkSafe([0x04, 0x01]), 'an escape whose argument is the terminator is not');
check(t.walkSafe([0x01, 0x80, 0x04]), "but 0x80 as an escape's argument is");

/* Text, with and without the key */
const SECRET_ROWS = [
  { code: '.',  text: 'user\\t{secret}hunter2{Enter}' },
  { code: '-',  text: '{secret!}{Ctrl+a}top (secret){3} {pause 0.5}{goto .}' },
  { code: '..', text: 'plain{IR 00 45}' },
];
/* The EEPROM as the page writes it: the table, and the key's check value */
const eeprom = (table, key) => { const e = new Uint8Array(512).fill(0xFF);
  e.set(table, 0); if (key) e.set(t.keyCheck(key), t.CHECK_ADDR); return e; };
const hidusb = require('fs').readFileSync(require('path').join(__dirname, '../app/hidusb.h'), 'utf8');
check(t.CHECK_ADDR === Number(/#define DM_CHECK_ADDR\s+(0x[0-9A-Fa-f]+)/.exec(hidusb)?.[1]),
      'the check value is where the firmware looks for it');
const stTable = t.encodeTable(SECRET_ROWS, { key: KEY });
check(stTable[stTable.length - 1] === 0xFF && stTable.length < t.TABLE_TOP,
      'a table with secrets ends as any table does');
const st = eeprom(stTable, KEY);
check(!hex(st).includes(hex(t.encodeMacro('hunter2'))), 'the secret is not in the table');
const withKey = t.decodeTable(st, KEY);
check(JSON.stringify(withKey.map(r => r.text)) === JSON.stringify(
        ['user\\t{secret}hunter2\\n', '{secret!}{Ctrl+a}top (secret){3} {pause 0.5}{goto .}',
         'plain{IR 00 45}']),
      'with the key, secrets read back as text: ' + JSON.stringify(withKey.map(r => r.text)));
const blind = t.decodeTable(st);
check(/^user\\t\{secret [0-9a-f]+\}$/.test(blind[0].text) && /^\{secret! [0-9a-f]+\}$/.test(blind[1].text),
      'without it, as their hex: ' + JSON.stringify(blind.map(r => r.text)));
/* Without the key, a table can still be rearranged: sealed secrets move */
const moved = eeprom(t.encodeTable([blind[2], { code: '--', text: 'new' }, blind[1], blind[0]],
                                   { check: t.keyCheck(KEY) }), KEY);
const movedBack = t.decodeTable(moved, KEY);
check(movedBack.find(r => r.code === '.').text === withKey[0].text &&
      movedBack.find(r => r.code === '-').text === withKey[1].text,
      'sealed secrets move without the key, and still open');
/* Old walks: the firmware's, by escapes, and the old page's, by zeros, agree */
const heads = (b, esc) => { const out = []; let i = 0;
  while (i < t.TABLE_TOP && (b[i] & 7) < t.MAX_SYM) { out.push(i); i++;
    if (esc) { while (b[i]) i += b[i] === t.ESC_IR ? 4 : (b[i] & 0x7F) < 4 && b[i] !== t.ESC_MARK ? 2 : 1; }
    else while (b[i]) i++;
    i++; } return out.join(); };
check(heads(moved, true) === heads(moved, false) && heads(st, true) === heads(st, false),
      'walking by escapes and by zeros finds the same macros');

/* Refusals */
const throws = (f, re, what) => { let m = null; try { f(); } catch (e) { m = e.message; }
  check(m !== null && re.test(m), `${what}: ${m}`); };
throws(() => t.encodeMacro('a{secret}b'), /needs the key/, 'no key');
throws(() => t.encodeMacro('a{secret}b{secret}c', sealer), /one \{secret\}/, 'two secrets');
throws(() => t.encodeMacro('(a{secret}b){2}', sealer), /inside a group/, 'in a group');
throws(() => t.encodeMacro('{secret}x{IR 00 45}', sealer), /remote/, 'an IR after');
throws(() => t.encodeMacro(blind[0].text + 'x'), /nothing can follow/, 'after a sealed one');
throws(() => t.encodeMacro(blind[0].text.replace(/[0-9a-f]\}$/, '}')), /changed/, 'a cut blob');
throws(() => t.encodeTable([{ code: '.', text: blind[0].text }], { key: OTHER, check: t.keyCheck(KEY) }),
       /not the key/, 'another key, writing');
throws(() => t.decodeTable(st, OTHER), /not the key/, 'another key, reading');
check(t.macroWarnings(t.encodeMacro('x{secret!}y', sealer)).includes('secret-late') &&
      t.macroWarnings(t.encodeMacro('{secret!}y', sealer)).length === 0 &&
      t.macroWarnings(t.encodeMacro('x{secret}y', sealer)).length === 0,
      'something before {secret!} is a warning, before {secret} not');
check(t.macroWarnings(t.encodeMacro('{40,40}{secret!}y', sealer)).includes('secret-late') &&
      t.macroWarnings(t.encodeMacro('{click}{secret!}y', sealer)).includes('secret-late') &&
      t.macroWarnings(t.encodeMacro('{clear}{secret!}y', sealer)).length === 0 &&
      t.macroWarnings(t.encodeMacro('{Gui}{secret!}y', sealer)).includes('secret-late'),
      'the mouse and {Gui} show, as typing does; {clear} does not');
/* What a secret holds is never walked for jumps: its bytes would read as
   gotos to codes that are not there */
let spurious = 0;
for (let n = 0; n < 300; n++)
  try { t.encodeTable([{ code: '.', text: '{secret}' + 'abcdefghij'.slice(0, 1 + n % 10) },
                       { code: '-', text: '{goto .}' }], { key: KEY }); }
  catch (e) { spurious++; }
check(spurious === 0, `a secret's bytes never read as jumps (${spurious} of 300 did)`);

console.log('8. {totp}: base32, midstates, and a blob read back unchanged');
{
  const bytesOfAscii = s => [...s].map(c => c.charCodeAt(0));
  check(JSON.stringify(t.base32('gezd gnbv gy3t qojq gezd gnbv gy3t qojq=='))
        === JSON.stringify(bytesOfAscii('12345678901234567890')), 'base32, any case, spaces, padding');
  const blob = t.totpBlob(bytesOfAscii('12345678901234567890'));
  const hex = [...blob].map(v => v.toString(16).padStart(2, '0')).join('');
  /* made by test/diff/scenarios.py, with Python's arithmetic */
  check(hex === '253068f8c3c195da32c8b8bdace299f58c0cc8cb256810fe0b43c03aeadd5cadfe7be058cdbdbd98',
        `midstates: ${hex}`);
  check(t.totpBlob(new Array(70).fill(1)).length === 40, 'a key longer than a block is hashed first');
  const body = t.encodeMacro(`x{totp ${'gezdgnbv'}}y`);
  check(body[1] === 0x80 && body[2] === t.TOTP_MARK && body.length === 1 + 2 + 40 + 1, 'encoded');
  const shown = t.decodeMacro(body);
  check(/^x\{totp @[0-9a-f]{80}\}y$/.test(shown), `read back as a blob: ${shown.slice(0, 16)}`);
  check(JSON.stringify(t.encodeMacro(shown)) === JSON.stringify(body), 'saved unchanged, the same bytes');
  check(t.macroWarnings(body).includes('totp-opaque'), 'and says the secret is not recoverable');
  /* a table with one in it: unpacked and repacked, past a zero in the blob */
  const zero = [0x00, ...new Array(39).fill(0)];
  const withZero = [0x80, t.TOTP_MARK, ...zero];
  const packed = t.packTable([['.', withZero], ['-', [0x04]]]);
  check(packed.length === 1 + 42 + 1 + 1 + 1 + 1 + 1, 'a blob of zeros packs');
  const un = t.unpackTable(packed);
  check(un.length === 2 && un[1][1][0] === 0x04, 'and is walked past');
  for (const [text, key] of [['{totp}', 'totp-empty'], ['{totp 111}', 'totp-base32'],
                             ['{totp @ab}', 'totp-blob']]) {
    let err = '';
    try { t.encodeMacro(text); } catch (e) { err = e.message; }
    check(err && /totp|secret/.test(err), `${text}: ${key}, not garbage`);
  }
  /* inside a secret, the blob is sealed like anything else */
  const sealed = t.encodeMacro('{secret}{totp gezdgnbv}x', p => t.sealSecret(EMIT_KEY, p));
  check(sealed[0] === 0x81 && sealed[1] === 0xFE, 'a {totp} after {secret} seals');
}

{
  console.log('10. two boards: DigiMacro, and KeeTap on a Beetle');
  const fsx = require('fs'), pathx = require('path');
  const info = (proto, core, board) => {
    const b = new Uint8Array(36); b[0] = 0x40; b[1] = 0x44; b[2] = 0x4D;
    b[3] = proto; b[4] = core; b[20] = board; return b;
  };
  check(t.boardOf(info(3, 5, 0)) === t.BOARDS.digimacro, 'core 5 is not DigiMacro');
  check(t.boardOf(info(3, 4, 1)) === t.BOARDS.tapkey, '[20] = 1 is KeeTap, whatever the core says');
  check(t.boardOf(info(2, 9, 1)) === t.BOARDS.digimacro, 'a v1 board is not DigiMacro');
  check(t.boardOf(info(3, 6, 1)) === t.BOARDS.tapkey, 'core 6, board 1, is not KeeTap');
  check(t.boardOf(info(3, 6, 0)) === t.BOARDS.digimacro, '[20] = 0 is DigiMacro, a newer core too');
  check(t.boardOf(info(3, 7, 2)) === null, 'an unknown board is taken for one');

  /* DigiMacro's profile is what the constants always said */
  const dm = t.BOARDS.digimacro, tk = t.BOARDS.tapkey;
  check(dm.tableTop === t.TABLE_TOP && dm.checkAddr === t.CHECK_ADDR && dm.autoAddr === t.AUTO_ADDR
        && dm.serialAddr === 0x1E0 && dm.lockAddr === 0x1EC && dm.keyWaitAddr === 0x1F2
        && dm.passAddr === 0x1F4 && dm.eeSize === 512, 'DigiMacro\'s addresses moved');
  check(tk.tableTop === 0x380 && tk.checkAddr === 0x384 && tk.lockAddr === 0x38C
        && tk.keyWaitAddr === 0x392 && tk.autoAddr === 0x393 && tk.passAddr === 0x394
        && tk.eeSize === 960, 'KeeTap\'s addresses are not 0x380 on');
  /* ...and KeeTap's own sources, where they are beside this repository */
  const TK = process.env.KEETAP_DIR || pathx.join(__dirname, '../../KeeTap');
  if (fsx.existsSync(pathx.join(TK, 'core/layout.h'))) {
    const src = fsx.readFileSync(pathx.join(TK, 'core/layout.h'), 'utf8')
              + fsx.readFileSync(pathx.join(TK, 'core/core.h'), 'utf8');
    const def = n => Number(new RegExp(`#define\\s+${n}\\s+(0x[0-9A-Fa-f]+|\\d+)`).exec(src)[1]);
    check(def('TK_TABLE_TOP') === tk.tableTop, 'KeeTap\'s TK_TABLE_TOP');
    check(def('TK_SETTINGS') === tk.settings, 'KeeTap\'s TK_SETTINGS');
    check(def('TK_KEY_ADDR') === tk.eeSize, 'KeeTap\'s READ reach');
    check(def('DM_CORE_VERSION') === 6 && def('TK_BOARD_BEETLE') === t.BOARD_TAPKEY,
          'KeeTap\'s INFO');
    check(tk.settings + 0x14 === tk.passAddr && def('DM_PASS_LEN') === tk.passLen,
          'KeeTap\'s password');
    const app = fsx.readFileSync(pathx.join(TK, 'app/keetap.c'), 'utf8');
    check(/#define\s+JUMP_TONE\s+0xF0/.test(app) && t.JUMP_TONE === 0xF0, 'JUMP_TONE');
    check(/#define\s+JUMP_SIGN\s+0xEF/.test(app) && t.JUMP_SIGN === 0xEF, 'JUMP_SIGN');
    check(/#define\s+JUMP_REFUSE\s+0xEE/.test(app) && t.JUMP_REFUSE === 0xEE, 'JUMP_REFUSE');
    /* {sign N} takes the slots of every app: two up to app 23 (P-256), one
       from app 24 (P-384), which a {sign 1} then does nothing on */
    const slots = def('TK_KEY_SLOTS');
    check(slots >= 1 && slots <= t.SIGN_SLOTS && t.SIGN_SLOTS === 2, 'TK_KEY_SLOTS');
  } else {
    console.log('  (../KeeTap is not here: its headers not compared)');
  }

  const errOf = (fn) => { try { fn(); return null; } catch (e) { return e.message; } };

  console.log('11. {tone}: KeeTap\'s only');
  t.setBoard('digimacro');
  check(/KeeTap's beeper/.test(errOf(() => t.encodeMacro('{tone C5}')) || ''),
        'DigiMacro takes a {tone}');
  check(/KeeTap's beeper/.test(errOf(() => t.encodeTable([{ code: '.', text: 'a{tone A4}' }])) || ''),
        'DigiMacro writes a table with a {tone}');
  /* DigiMacro's walk is as it was: 0x81 F0 is a two-byte escape there */
  check(JSON.stringify(t.unpackTable([0x00, 0x81, 0xF0, 0x01, 0x45, 0x00, 0xFF]))
        === JSON.stringify([['.', [0x81, 0xF0, 0x01, 0x45]]]), 'DigiMacro\'s walk changed');

  t.setBoard('tapkey');
  const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
  check(same(t.encodeMacro('{tone E6:22 R:3 F6:22}'), [0x81, 0xF0, 3, 88, 22, 0x80, 3, 89, 22]),
        '{tone E6:22 R:3 F6:22} encodes wrong');
  check(same(t.encodeMacro('{tone A4}'), [0x81, 0xF0, 1, 69, 25]), 'A4 is not 69, 25 by default');
  check(same(t.encodeMacro('{tone 10 C4 Db4 c#4:5 bb3, B3}'),
             [0x81, 0xF0, 5, 60, 10, 61, 10, 61, 5, 58, 10, 59, 10]), 'sharps, flats, a default');
  check(same(t.encodeMacro('{tone C#-1:1 G9:255}'), [0x81, 0xF0, 2, 1, 1, 127, 255]),
        'the range\'s ends');

  /* round trips: what reads back is what was written, as text and as bytes */
  for (const text of ['{tone E6:22 R:3 F6:22}', 'beep{tone 15 C5 E5 G5 C6:45}done',
                      '{tone A4}', '{tone C#-1:1 G9:255}', '({tone C5:10 R:5}x){3}',
                      '{tone 40 A4 A4 R:10 A4 A4:80}x', '{tone A4:40 A4:40 R:10}', 'a{tone R:128 R:129 C#-1:3}{IR 00 45}b']) {
    const bytes = t.encodeMacro(text);
    const back = t.decodeMacro(bytes);
    check(back === text, `${text} reads back as ${back}`);
    check(same(t.encodeMacro(back), bytes), `${text}: its bytes change on the way back`);
  }
  check(t.decodeMacro(t.encodeMacro('{tone 25 Bb3 B3}')) === '{tone A#3 B3}', 'canonical form');
  /* every note and every length, through the table */
  const all = [];
  for (let n = 1; n <= 127; n++) all.push(t.noteName(n) + ':' + (n * 2));
  const allBytes = t.encodeMacro(`{tone ${all.join(' ')}}`);
  check(allBytes[2] === 127 && t.noteNumber('A4') === 69 && t.noteNumber('C4') === 60,
        'MIDI numbers');
  check(same(t.encodeMacro(t.decodeMacro(allBytes)), allBytes), 'all 127 notes round trip');

  /* a tune's pairs may hold anything an escape or an {IR} looks like: the
     walk steps over them whole, as the firmware's does */
  const rows = [
    { code: '.',  text: '{tone C#-1:1 D-1:2 D#-1:3 R:128 R:129 R:130 C#-1:255}' },
    { code: '-',  text: 'x{IR 00 45}y' },
    { code: '..', text: `{tone ${Array(200).fill('R:1').join(' ')}}z` },   /* n = 0xC8 */
    { code: '.-', text: '{tone C5}{goto .-}' },  /* only a tune and a jump: it acts */
  ];
  const table = t.encodeTable(rows);
  const backRows = t.decodeTable(table);
  check(backRows.length === rows.length &&
        backRows.every((r, i) => r.code === rows[i].code &&
                                 same(t.encodeMacro(r.text), t.encodeMacro(rows[i].text))),
        `a table with tunes reads back otherwise: ${JSON.stringify(backRows).slice(0, 200)}`);
  const ir = t.unpackTable(table).find(([c]) => c === '-');
  check(ir && ir[1][1] === 0x80, 'the {IR} after a tune is lost');
  /* the walk steps over a zero in the notes too, as the firmware's does */
  check(JSON.stringify(t.unpackTable([0x00, 0x81, 0xF0, 0x01, 0x45, 0x00, 0x04, 0x00, 0xFF]))
        === JSON.stringify([['.', [0x81, 0xF0, 0x01, 0x45, 0x00, 0x04]]]), 'KeeTap\'s walk');

  for (const [text, key] of [['{tone}', 'needs notes'], ['{tone   }', 'needs notes'],
                             ['{tone 20}', 'needs notes'], ['{tone H4}', 'not a note'],
                             ['{tone C10}', 'not a note'], ['{tone G#9}', 'not a note'],
                             ['{tone C-1}', 'not a note'], ['{tone C4:0}', 'a length'],
                             ['{tone C4:256}', 'a length'], ['{tone 300 C4}', 'a length'],
                             ['{tone C4:x}', 'a length'], ['{tone C4:1.5}', 'a length'],
                             [`{tone ${Array(256).fill('C4').join(' ')}}`, 'at most 255']])
    check(new RegExp(key).test(errOf(() => t.encodeMacro(text)) || ''),
          `${text.slice(0, 30)}: ${errOf(() => t.encodeMacro(text))}`);
  check(errOf(() => t.encodeMacro(`{tone ${Array(255).fill('C4').join(' ')}}`)) === null,
        '255 notes refused');

  console.log('12. KeeTap\'s 896 bytes');
  const big = [{ code: '.', text: 'x'.repeat(700) }];
  check(errOf(() => t.encodeTable(big)) === null, '700 bytes do not fit KeeTap');
  check(/only 896 fit/.test(errOf(() => t.encodeTable([{ code: '.', text: 'x'.repeat(894) }])) || ''),
        'KeeTap takes more than 896');
  t.setBoard('digimacro');
  check(/only 480 fit/.test(errOf(() => t.encodeTable(big)) || ''), 'DigiMacro takes 700 bytes');
  t.setBoard('tapkey');
  /* the walk stops at 0x380, where the settings are */
  const ee = new Uint8Array(960).fill(0xFF);
  ee.set(t.encodeTable(big));
  check(t.decodeTable(ee)[0].text === 'x'.repeat(700), 'a long KeeTap table reads back');

  console.log('13. secrets on KeeTap: a tune in one, and the check value at 0x384');
  {
    const key = Uint8Array.from({ length: 16 }, (_, i) => 0x30 + i);
    let s = 7;
    const random = n => Uint8Array.from({ length: n }, () => (s = (s * 69069 + 1) >>> 0) >>> 24);
    for (let k = 0; k < 40; k++) {
      const plain = t.encodeMacro(`pin{tone 12 C5 E5 G5:${k + 1}}{Enter}`);
      const blob = t.sealSecret(key, plain, random);
      check(t.walkSafe(blob), 'a sealed secret a KeeTap walk loses its place in');
      check(same(t.openSecret(key, blob), plain), 'a secret with a tune does not open');
    }
    const rows = [{ code: '.', text: 'user{secret}{tone A4:10}pw' }, { code: '-', text: 'x' }];
    const tbl = t.encodeTable(rows, { key });
    const ee = new Uint8Array(960).fill(0xFF);
    ee.set(tbl);
    ee.set(t.keyCheck(key), tk.checkAddr);
    check(t.decodeTable(ee, key)[0].text === rows[0].text, 'the secret does not read back');
    const elsewhere = new Uint8Array(960).fill(0xFF);
    elsewhere.set(tbl);
    elsewhere.set(t.keyCheck(key), t.CHECK_ADDR);       /* DigiMacro's place */
    check(/not the key/.test(errOf(() => t.decodeTable(elsewhere, key)) || ''),
          'KeeTap read the check value from DigiMacro\'s place');
  }

  console.log('14. 0x81 EE, EF and F0: nothing else makes them');
  const made = [];
  for (let n = 1; n <= 5; n++)
    for (let b = 0; b < 1 << n; b++) {
      const code = [...Array(n)].map((_, i) => (b >> (n - 1 - i)) & 1 ? '-' : '.').join('');
      made.push(t.encodeMacro(`{goto ${code}}`)[1]);
    }
  for (let n = 1; n <= t.IR_CODES; n++) made.push(t.encodeMacro(`{goto IR${n}}`)[1]);
  made.push(t.JUMP_CLEAR, t.JUMP_ALONE, t.SECRET_QUIET, t.SECRET_LOUD);
  check(!made.some(v => [t.JUMP_TONE, t.JUMP_SIGN, t.JUMP_REFUSE].includes(v)),
        'a jump lands on a code set aside');

  console.log('15. {sign N} and {refuse}: KeeTap\'s only');
  t.setBoard('digimacro');
  for (const text of ['{sign 0}', '{refuse}', 'a{sign 1}b'])
    check(/KeeTap's signer/.test(errOf(() => t.encodeMacro(text)) || ''), `DigiMacro takes ${text}`);
  /* on DigiMacro, 0x81 EF is a two-byte escape, as it was */
  check(JSON.stringify(t.unpackTable([0x00, 0x81, 0xEF, 0x05, 0x00, 0xFF]))
        === JSON.stringify([['.', [0x81, 0xEF, 0x05]]]), 'DigiMacro\'s walk changed');
  t.setBoard('tapkey');
  check(same(t.encodeMacro('{sign 0}'), [0x81, 0xEF, 1]), '{sign 0}');
  check(same(t.encodeMacro('{SIGN 1}'), [0x81, 0xEF, 2]), '{sign 1}');
  check(same(t.encodeMacro('{refuse}'), [0x81, 0xEE]), '{refuse}');
  for (const text of ['{sign 0}{tone E6:22 A6:22}', '{refuse}{tone E4:30}', 'x{sign 1}ok',
                      '{sign 0}{goto -}', 'pin{sign 0}{tone A4}']) {
    const bytes = t.encodeMacro(text);
    const back = t.decodeMacro(bytes);
    check(back === text, `${text} reads back as ${back}`);
    check(same(t.encodeMacro(back), bytes), `${text}: its bytes change on the way back`);
  }
  for (const [text, key] of [['{sign}', 'from 0 to 1'], ['{sign 2}', 'from 0 to 1'],
                             ['{sign -1}', 'from 0 to 1'], ['{sign x}', 'from 0 to 1'],
                             ['{sign 0.5}', 'from 0 to 1'], ['{refuse 0}', 'not a key|key']])
    check(new RegExp(key).test(errOf(() => t.encodeMacro(text)) || ''),
          `${text}: ${errOf(() => t.encodeMacro(text))}`);
  check(errOf(() => t.encodeMacro('{sign 0}{3}')) !== null, 'a count after {sign}');
  /* the slot byte is stepped over: {sign 0}'s 1 is not a keystroke, and a
     table with them reads back */
  {
    const rows = [{ code: '.-', text: '{sign 0}{tone E6:22 A6:22}' },
                  { code: '-.', text: '{refuse}{tone E4:30}' },
                  { code: '..', text: '{sign 1}{goto .-}' }];
    const tbl = t.encodeTable(rows);
    const backRows = t.decodeTable(tbl);
    check(backRows.length === 3 && backRows.every((r, i) => r.text === rows[i].text),
          `a table with {sign} reads back otherwise: ${JSON.stringify(backRows)}`);
    check(JSON.stringify(t.unpackTable([0x00, 0x81, 0xEF, 0x01, 0x05, 0x00, 0xFF]))
          === JSON.stringify([['.', [0x81, 0xEF, 0x01, 0x05]]]), 'KeeTap\'s walk, {sign 0}');
  }
  /* a loop through {sign} ends: it stops when nothing waits */
  check(errOf(() => t.encodeTable([{ code: '.', text: '{sign 0}{goto .}' }])) === null,
        'a loop through {sign} refused as empty');
  check(t.macroWarnings(t.encodeMacro('{sign 0}')).length === 0, '{sign} warned of');
  {
    const key = Uint8Array.from({ length: 16 }, (_, i) => 0x50 + i);
    const rows = [{ code: '.', text: 'x{secret}{sign 1}{tone A4:10}' }];
    const ee = new Uint8Array(960).fill(0xFF);
    ee.set(t.encodeTable(rows, { key }));
    ee.set(t.keyCheck(key), tk.checkAddr);
    check(t.decodeTable(ee, key)[0].text === rows[0].text, 'a {sign} in a secret does not read back');
  }
  t.setBoard('digimacro');
}

{
  console.log('16. a KeeTap table as a DigiMacro\'s: {sign}/{refuse} macros out, {tone} out');
  const tk = t.BOARDS.tapkey;
  t.setBoard('tapkey');
  const key = Uint8Array.from({ length: 16 }, (_, i) => i * 17);
  const rows = [
    { code: '.',   text: 'hi{tone A4:10 E5:5}there' },      /* loses its tone */
    { code: '-',   text: '{sign 0}ok' },                    /* goes */
    { code: '..',  text: '{refuse}no' },                    /* goes */
    { code: '.-',  text: 'a{goto -}' },                     /* goes on into one that went */
    { code: '-.',  text: 'b{goto .-}' },                    /* ...and into that */
    { code: '--',  text: 'x{pause 0.5}{Ctrl+a}y{3}{goto .}' },
    { code: '...', text: '{tone C5:1 }{secret}pw' },        /* a secret, sealed */
  ];
  const ee = new Uint8Array(0x380).fill(0xFF);
  ee.set(t.encodeTable(rows, { key }));
  const sealed = t.decodeTable(ee).find(r => r.code === '...').text;
  const got = t.tableToDigimacro(ee);
  check(JSON.stringify(got.dropped.sort()) === JSON.stringify(['-', '-.', '.-', '..'].sort()),
        `dropped: ${got.dropped}`);
  check(JSON.stringify(got.toned.sort()) === JSON.stringify(['.', '...'].sort()), `toned: ${got.toned}`);
  check(t.getBoard() === tk, 'the board in force comes back');
  t.setBoard('digimacro');
  const back = t.decodeTable(Uint8Array.from([...got.bytes, ...new Array(512 - got.bytes.length).fill(0xFF)]));
  const text = Object.fromEntries(back.map(r => [r.code, r.text]));
  check(Object.keys(text).join() === '.,--,...', `kept: ${Object.keys(text)}`);
  check(text['.'] === 'hithere', `the tone taken out: ${text['.']}`);
  check(text['--'] === 'x{pause 0.5}{Ctrl+a}y{3}{goto .}', `the rest as it was: ${text['--']}`);
  check(text['...'] === sealed.replace(/\{tone[^}]*\}/, ''),
        `the secret over sealed: ${text['...']} / ${sealed}`);
  const dee = new Uint8Array(512).fill(0xFF);
  dee.set(got.bytes);
  dee.set(t.keyCheck(key), t.BOARDS.digimacro.checkAddr);
  check(t.decodeTable(dee, key).find(r => r.code === '...').text === '{secret}pw',
        'and it opens on the DigiMacro with the same key');
  /* too big for DigiMacro's 480 bytes */
  t.setBoard('tapkey');
  const big = new Uint8Array(0x380).fill(0xFF);
  big.set(t.encodeTable([{ code: '.', text: 'x'.repeat(300) }, { code: '-', text: 'y'.repeat(300) }]));
  let msg = null;
  try { t.tableToDigimacro(big); } catch (e) { msg = e.message; }
  check(msg && /480|fit|big/i.test(msg), `too big: ${msg}`);
  t.setBoard('digimacro');

  console.log('17. the USB IDs: 1209:4b54 (pid.codes) and 16c0:27db, nothing else');
  check(t.isBoardId({ vendorId: 0x1209, productId: 0x4b54 }), '1209:4b54 is not a board');
  check(t.isBoardId({ vendorId: 0x16c0, productId: 0x27db }), '16c0:27db is not a board');
  check(!t.isBoardId({ vendorId: 0x1209, productId: 0x4b55 }), 'another 1209 PID is a board');
  check(!t.isBoardId({ vendorId: 0x16c0, productId: 0x05df }), 'another 16c0 PID is a board');
  check(t.BOARD_IDS[0].vendorId === 0x1209, 'the pid.codes ID is not the first offered');
}

(async () => {
  console.log('9. the clock is set as a second begins');
  /* a fake clock: the wait asked for, and a timer that ends it early or late */
  for (const [start, late, want, wait] of [[1700000000123, 0, 1700000001, 877],
                                           [1700000000999, 0, 1700000001, 1],
                                           [1700000000000, 0, 1700000000, 0],
                                           [1700000000500, -4, 1700000001, 500],
                                           [1700000000500, 30, 1700000001, 500]]) {
    let clock = start, asked = -1;
    const got = await t.nextSecond(ms => { asked = ms; clock += ms + late; }, () => clock);
    check(asked === wait && got === want,
          `at ...${start % 10000}, ${late} ms late: waits ${asked} ms (not ${wait}), sends ${got}`);
  }
  /* and for real, on this computer's timers */
  const t0 = Date.now();
  const s = await t.nextSecond(ms => new Promise(r => setTimeout(r, ms)));
  const t1 = Date.now();
  check(t1 - t0 <= 1020 && Math.abs(t1 - s * 1000) < 30,
        `really: ${t1 - t0} ms waited, ${t1 - s * 1000} ms from the second sent`);

  console.log(fails ? '\nSOME CHECKS FAILED' : '\nall checks passed');
  process.exit(fails ? 1 : 0);
})();
