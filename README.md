# DigiMacro

**English** · [Português](README.pt-BR.md)

A morse-activated macro keyboard/mouse on an ATtiny85 Digispark,
configured from a web page:

- https://digimacro.postcogito.org

Presents itself to the host PC or smartphone as a USB keyboard/mouse combo.
By tapping on a touch pad in morse code, it types one of 62 possible sequences
of keystrokes and mouse movements you pre-program via the accompanying web page (requires Chrome or Edge
on a computer, or Chrome on Android: not Safari, and not an iPhone or iPad).

It can also be triggered by a NEC-protocol compatible remote control if you
add an infrared sensor (TSOP4838 or similar).

It can also automatically type on power-up (that was actually the original
use case, many years ago: having an LG TV start its built-in browser
automatically when turned on.)

And it can type the six-digit code an authenticator app shows, from a clock
it keeps in step with the computer's.

<p align="center">
  <img src="docs/digimacro.jpg" width="420"
       alt="A Digispark with a bare wire soldered to P0 and an IR receiver wired to P2">
</p>

*The whole thing: a Digispark, a bare wire on P0 bent round the edge of the
board as the touch pad, and — optional — a TSOP4838 IR receiver with its
output wired to P2.*

> ### ⚠️ Storing passwords or secrets? Read [HARDENED_MODE.md](HARDENED_MODE.md) first — all of it.
>
> Over the years I had people use this to automate typing passwords into
> all kinds of systems. I always warned them that it was a bad idea, but,
> since it didn't stop anybody, I decided to make it an officially supported
> feature and do the best I could to mitigate the obvious security problems.
> If that's what you want to do, read the above document in its entirety and
> do all it says. Even so, I accept no responsibility if your password/secrets
> ever leak.
>
> **At the very least, set a password.** A board without one takes new
> firmware from anyone in the six seconds after it is plugged in, and
> firmware that types out every macro takes seconds to write.

## What you need

- **A Digispark** (ATtiny85) or a clone, as it comes: the page puts DigiMacro
  on it through the Micronucleus bootloader it ships with, which DigiMacro
  then replaces.
  Or any ATtiny85 board and an ISP programmer. The
  [Franzininho](https://franzininho.com.br/), a Brazilian Digispark, works
  as it is, with its pin header's P0 pin as the pad.
- **A touch pad on P0.** Any small piece of metal will do — a bare wire, a
  coin, a square of copper tape, or even the pin header that sometimes already
  comes soldered to the board — and no other parts are needed. The firmware
  the page installs reads a bare pad only; the C reference app can be built
  for a pushbutton from P0 to ground (`make reference BUTTON=1`), or for a
  pad read through a bleed resistor of about 1 MΩ (`make reference RC=1`).
- **The board's LED on P1**, which is where the Digispark has it. A clone with
  its LED on P0 needs `PIN_LED` changed in `app/asm/digimacro.S`, since P0 is
  the pad.
- **An optional IR receiver on P2:** a TSOP4838 or any of its kind, with
  its output on P2, lets a remote control that speaks NEC — most cheap ones
  do — start macros. Nothing else is needed, and a board without one is no
  different.
- **Chrome or Edge on a computer, or Chrome on Android:** WebHID — and
  WebUSB, to reach Micronucleus when a board is set up — are not in Firefox
  or Safari, and every browser on an iPhone or iPad is Safari underneath.
  Chrome on Android has WebUSB but no WebHID, so there the page reaches the
  board through WebUSB alone, over a USB OTG adapter (*It never stops being
  a keyboard*, below). A board set up long ago may have a core without the
  interface that needs: update its core once from a computer (*A board on an
  older core*, below), and Android reaches it from then on. Tested on Linux, on
  Windows 10 in a virtual machine and on Android, setting a board up
  included; macOS should work the same way in Chrome or Edge, needing
  nothing installed, but nobody has tried it yet. Android puts its own on-screen keyboard away while the board
  is plugged in, since the board is a keyboard, so the page brings one: ⌨ at
  the top, on by default on a touch screen. The board itself types into
  anything that takes a USB keyboard, phones included; only setting it up
  needs the page.
- **To install it,** nothing but the page: the released firmware is committed
  in `web/firmware/`.
- **To build it,** `make`, `python3` and avr-gcc, on Linux. The Makefile looks
  for the avr-gcc the Arduino AVR core installs under `~/.arduino15`; `make
  AVR=/path/to/bin/` points it elsewhere. The tests also need `gcc`, `g++` and
  `node`.

<p align="center">
  <img src="docs/franzininho.jpg" width="300"
       alt="A Franzininho DIY board: an ATtiny85 in a socket, a USB plug and a pin header">
</p>

*A [Franzininho](https://franzininho.com.br/) DIY. Touching P0 on its pin
header is all the pad it needs.*

## Getting started

1. **On Linux, let the browser reach the board.** Every hidraw and USB device
   is root-only until a udev rule says otherwise:
   ```
   sudo cp web/60-digimacro.rules /etc/udev/rules.d/
   sudo udevadm control --reload
   ```
   On Windows, Micronucleus needs a driver once, for setting a board up: run
   [Zadig](https://zadig.akeo.ie/) while the board sits in its bootloader, the
   first few seconds after plugging it in, and install WinUSB for it (the
   page says so if Windows refuses it). Configuring a board that is already
   set up needs nothing installed, on Windows or anywhere else: the page
   talks to it over HID, or over WebUSB on Android, and neither wants a
   driver. macOS and Android need nothing even for setting a board up.
2. **Open the app.** Point your browser to:

   https://digimacro.postcogito.org/

   Or serve it yourself. WebHID needs a secure context, and `localhost`
   counts:

   ```
   cd web && python3 -m http.server 8000
   ```

   Then open `http://localhost:8000/`. Any https host serving
   `web/` works the same way.
3. **Put DigiMacro on the board.** A Digispark as it comes, unplugged: press **Set
   up a new board**, plug the board in while the browser's list is open, and
   pick it as soon as it shows up, as *Digispark* or *Micronucleus*. After
   that the board comes back as DigiMacro but with no firmware yet, and the
   page offers to install it — see *Setting a board up* below. With a
   programmer instead: see *With a programmer*.
4. **Connect.** Pick the board, then **hold the pad for four seconds**. The
   page reads everything the board holds by itself, and sets the board's
   clock; if the board has a password, type it and press Unlock.
5. **Write some macros**, press **Write to the board**, and tap a code into a
   text editor.

## Tapping

A press shorter than a quarter of a second is a dot, and a longer one is a
dash. 700 ms of silence ends the code. A code is one to five symbols, so 62
codes exist. Holding the pad for four seconds taps nothing; it opens the
window during which the app may read and write the table, for half a minute.

Touching the pad stops whatever is playing. The pad is read between
keystrokes — a touch reading is a quarter of a millisecond against a
keystroke's twenty — and during pauses, so even a macro that jumps to itself,
which runs for ever by design, stops when touched. That press is not also
counted as a symbol, and holding it on opens the window, so a runaway is
stopped and repaired with one gesture. The one loop that touch cannot stop is
one that never types or pauses at all. The firmware bounds that by counting
jumps, and the app refuses to write one.

### What the LED says

| LED | means |
|---|---|
| off | idle, and also while you tap a code, so it does not spell the code out for anyone watching |
| on, steady | a macro is typing or pausing; touch the pad to stop it |
| three quick blinks | the code matched nothing |
| slow blink, once a second | the window is open: the app may read and write the table for half a minute |
| a short blip every two seconds | soft lock: too many wrong codes, so every tap is ignored until the wait is over |
| fast flicker, eight times a second | hard lock: every tap is ignored until the password is given in the app |

The window's blink wins over both locks, so you can see the hold took while
the board is locked.

## The app

`web/index.html` shows one thing at a time:

- **Nothing connected:** only Connect.
- **Connected:** the hold, and the password if the board has one, typed before
  or after the hold, as you like.
- **In:** everything the board holds, already read.

**Write to the board**, at the right of the status line, is enabled only when
what is on screen differs from what the board holds, compared as the bytes
that would be written. Every other action reports on a line under its own
button. The window lasts half a minute and editing takes longer, so when it
has lapsed an action asks for the hold again, waits for it, and gives the
password again by itself. The page keeps the password only while the board
stays plugged in.

The sections are **Macros**, with the keyboard layout picker beside the
heading; **Keys**, a palette that inserts anything below at the cursor;
**Startup**; **Secrets**; **Password**; **Lockout**; **Backup**; and **Back to a
plain Digispark**. The
table's headings are links: **Code** explains codes and has a Morse table to
pick memorable ones from, and **Types** is the reference for what a macro
can hold. The app
speaks English and Brazilian Portuguese, picked from the browser and changed
at the top right.

### Writing macros

A macro is text, with braces for what text cannot say:

```
 hello{Enter}                 anything is typed as itself
 \n  \t  \\  {{               newline, tab, backslash, a literal {
 {Ctrl+c}  {Alt+Tab}  {F5}    modifiers, and keys that are not characters
 {Gui}  {Win}  {Cmd}          a modifier alone: Windows' Start, a TV's home
 {pause 1.5}                  wait, in seconds
 x{11}                        eleven of them, as in a regular expression
 (ab){3}                      ...of a whole group rather than one thing
 {goto .-}                    carry on with another macro, and never come back
 {secret}  {secret!}          the rest is encrypted, and needs this computer's key
 {totp JBSW Y3DP EHPK 3PXP}   the six digits an authenticator app shows now
 {IR 00 45}                   where the remote's button 00 45 starts typing
 {40,90}  {40*1.75,90*1.75}   the mouse pointer, in percent of the screen
 {click}  {right-click}       ...and its buttons; {hold}, {release} and the
                              right-hand ones are there too
 {clear}                      forget the lockout's wrong codes
 {tone E6:22 R:3 F6:22}       TapKey only: a tune on its beeper (below)
```

The board is also a mouse, for TVs and apps that a keyboard cannot fully
drive. A mouse only ever says "move this far", so the board keeps track of
where it put the pointer, and anything else that moves it — your hand, a TV
remote — leaves it wrong: `{0,0}` drives the pointer hard into the top-left
corner, wherever it was, so a macro that starts there is always right. The
distance a move covers is up to the computer, which speeds up fast moves and
scales for the display. On a TV or a phone `{x,y}` lands close to where it
says; elsewhere, `*a` multiplies a move's speed by a, from 0.75 to 3.75 in
quarters, and is tuned by trial — on one 2880×1800 laptop,
`{40*1.75,90*1.75}` lands at about 47%, 81%. It applies to that move only.

`{11}` means eleven in all, as a quantifier does in a regular expression, and a
count counts whatever precedes it: one keystroke, one accented letter, or a
bracketed group. A parenthesis is only a parenthesis unless a count follows
the closing one.

`{tone ...}` is for TapKey boards (below), which have a beeper: a note is
its letter, a `#` or `b`, and its octave — `C4` is middle C, `A4` 440 Hz —
`R` is a rest, and `:22` how long, in hundredths of a second, 1 to 255. A bare
number sets the length of the notes after it that say none, 25 to start:
`{tone 15 C5 E5 G5 C6:45}`. The page refuses one on a DigiMacro board.

The editor encodes as you type, so a mistake is reported beside the macro
that has it, and the byte budget — 480 in all, 896 on TapKey — is always on
screen. Nothing
is written until every macro is valid.

**Accented characters are the host's business, not the board's.** The board
sends key presses, so what appears depends on the keyboard layout of the
computer it is plugged into. Pick that layout beside the Macros heading — US,
US International or Brazil's ABNT2 — and `coração` is accepted and expanded
into the accent and then the letter (on ABNT2, `ç` is a key of its own). Leave
it at plain US, where there is no way to type one, and the editor says so
rather than typing something else.

### One-time codes

`{totp SECRET}` types the six digits an authenticator app would show at that
moment for the same secret: the base32 text a site gives when it sets up
two-factor login, the one behind its QR code. Case, spaces and `=` padding
do not matter. It goes anywhere in a macro, so `{totp …}{Enter}` types the
code and sends it.

The page does not store the secret as it was typed. It works out the two
HMAC-SHA1 midstates the secret leads to — RFC 2104's precomputation, which
is all the board needs to make a code — and writes those: 40 bytes, 42 of
the table's 480 with the escape in front. They cannot be turned back into
the secret, so a `{totp}` read back from the board shows as `{totp @…}`, 80
hex digits, which writes back as it came, and the page says so beside the
macro. To change one, type the new secret in its place.

Anyone who reads the EEPROM can make codes from those 40 bytes as well as
the secret itself, so a code worth guarding goes inside a secret
(*Secrets*, below):

```
 {secret!}{totp JBSW Y3DP EHPK 3PXP}{Enter}
```

There the midstates are encrypted with the rest, and only this computer's
key gets a code out of the board.

A code needs the time, and the board's clock is lost whenever it is
unplugged (*The clock*, below). The page sets it on the way in, after the
hold and the password, and `digimacro-host` sets it with the key. Until one
of them has, a `{totp}` types `000000` and stops the macro there, so a
`{Enter}` after it is not pressed.

The page refuses to write a `{totp}` to a board on firmware 17, the last
of the C app, which does not know it: update the board first (*Updating the
firmware*).

### The remote

With an IR receiver on P2, a button on a remote starts typing just after its
`{IR}`, wherever in a macro that is, and goes on to the end of that macro.
Tapped by its code, the same macro types straight through the `{IR}`, which
does nothing. A macro can hold several, so one macro can be a menu of
starting points.

A macro that only the remote should reach gets a code from `IR1` to `IR30`
instead of dots and dashes. No tapping makes those codes, so no tap and no
guess ever types it; a `{goto IR1}` still can.

To find a button's two bytes, press **remote button** in the key pad. A
dialog opens and the board types the next button it sees, within ten seconds,
into a box there; the page turns it into `{IR 04 08}`, with a button to copy
it, ready to paste where that button's typing should start. The box reads keys
by position, so it is not fooled by a keyboard layout that puts other
characters on the digits. That needs neither the hold nor the password: all it
can do is type one button as hex.

Buttons that are not in the table do nothing at all, and never count toward
the lockout: rooms are full of other people's remotes. A locked board ignores
the remote, as it ignores taps, and a secret needs the key wherever the
remote starts. Holding a button plays its macro once. The receiver is
optional, and a board without one is no different.

A remote that **remote button** never hears is one the decoder cannot read:
`make irspike` (*Building*) shows what the receiver gets from it. That is how an
LG TV's remote turned out to be NEC after all, with a leader the receiver
had cut short; the decoder takes it now.

### Startup

One macro can type itself when the board is plugged in. It is stored as the
code rather than a position in the table, so reordering the macros cannot
point it somewhere else, and a code that is no longer there types nothing.
It is a setting rather than a macro, so it has a Save of its own; it waits
while the table has a macro still to write that it would name, and writing a
table that drops the startup macro's code clears it.

It waits for the host to have somewhere to put the keystrokes, which is not
the same as being plugged in. The host reads the descriptors early and
attaches a keyboard to its input stack some time later, and a macro that
started in between would lose however much of itself fitted in the gap. So
the board waits for the host to send it a lock-light report — the host
talking *to* the keyboard, which it only does once there is one — and gives
up waiting after a second and a half in case a host never does.

## Security

What follows is layered, optional, and absent on an erased chip: a board that
types eleven right-arrows at a television should not ask anybody for
anything. Without a password none of it protects the EEPROM from someone with
the board and a laptop, since the board takes new firmware from anyone in the
seconds after a replug. With one, an update needs it too; a programmer still
reads the chip unless it is hardened. [HARDENED_MODE.md](HARDENED_MODE.md)
sets out what each layer stops and what it does not.

### The hold

Reaching the table needs the four-second hold, which no web page or program
can do for itself. On a board with no password, it is the only thing between
a hostile page and the macros.

### The password

A *second* gate on the table, and the only gate on the firmware. The window
says somebody is at the board; the password says they are the right
somebody, which a thief holding the board is not. It does not gate *playing*
a macro: a device that wants a password before it will type is a device
nobody would carry.

The board's core checks it, not the firmware, because it guards updates even
when there is no firmware to ask — after an update cut off half way, say,
when the EEPROM still holds every secret. Setting, changing and removing it
are the firmware's.

A wrong answer costs a second, and with the lockout on it counts as a wrong
code — with firmware running. With only the core, after an update cut off,
it has no lockout to count against, and the second is all that limits
guessing: one more reason for twelve characters. That is all: the password is never refused for being locked, because it
is what lifts a hard lock, and a limit on it is the one lock that can shut the
owner out too. Its defence against guessing is its own length, up to twelve
characters. The comparison runs to the end whatever happens, so its timing
says nothing about how much of the answer was right. The unlock lasts as long
as the window and lives in RAM, so unplugging the board locks it again. With
only the core running, there is no window: the core ends the unlock itself
after about seven seconds without a page of firmware arriving, so a board
left half updated does not stay open.

### The lockout

It needs the password, since giving the password is the only way to lift a
hard lock. Two stages, so that the owner can fumble a code without needing
the app:

- **Soft lock.** After a set number of wrong codes, the board ignores every
  tap, right or wrong, for a set time: a minute by default, up to forty.
- **Hard lock.** After a set number of soft locks, it ignores taps until the
  password is given in the app. The power-on macro stops too, or a thief
  would only have to plug the board in again.

Only the password clears the counts. A code that works does not: anyone who
knew a single code — and anyone who has watched you use the board does —
could otherwise guess up to the lock, play it, and go on guessing for ever.
So someone guessing gets at most *wrong codes × soft locks* tries before the
board stops listening, which at 1 and 3 is three, out of 62 codes. The app
works out those odds for the settings you choose.

The price is that your own slips add up too, until you next give the
password. If you would rather they did not, put `{clear}` in a macro: it
clears both counts, as the password does. Give it a long code that nobody
sees you tap, since whoever learns it can clear the lockout as often as you
can — and keep it out of the power-on macro, which anybody can play by
plugging the board in.

Everything is kept in EEPROM, so unplugging the board gets nobody anywhere.
The board's clock does not survive being unplugged, so nothing tells it how
long it was out, and a soft lock
found at power-up starts its whole wait again. A wrong code is counted
*before* the three blinks that report it, so pulling the plug as soon as the
blinks start saves nothing. A code that plays writes nothing, so ordinary use
causes no EEPROM wear.

### Secrets

A USB device has no idea which computer it is plugged into, so a board that
types a password types it for whoever holds it, and anyone who reads its
EEPROM reads the password. For a computer whose software you control, there
is an answer to both: what follows `{secret}` in a macro is kept on the board
encrypted, and the key is not kept on the board at all. A small client on the
computer sends it, and for a while afterwards secrets play. Plugged into any
other computer, or stolen, the board holds only scrambled bytes.

```
 user{Tab}{secret}hunter2{Enter}
```

Anybody's tap types the user name and the Tab; the rest needs the key.

```
 {secret}    the rest is encrypted; without the key, stop here quietly
 {secret!}   ...and without it, stop as if the code were not in the table at all
```

`{secret!}` is the one that matters against a guesser. Refused, it looks
exactly like a code that is not there — three blinks, and a wrong code for the
lockout — so on the wrong computer a guarded code cannot be told from an
empty one. That holds only if nothing shows before it, which the app warns
about. The LED stays dark until a macro types or pauses, for the same reason:
a flash on the way in would give the code away. `{secret}` may go anywhere,
for a macro that types a user name and then stops short of the password. A
refused macro does not count as a code that worked, so tapping a guarded code
on the wrong computer does not clear a guesser's misses.

A secret runs to the end of its macro, 255 keystrokes at most, and holds
anything a macro can: pauses, repeats, modifiers, a `{totp}`, a `{goto}` —
which carries on in the other macro as that macro is, in the clear unless it
has a secret of its own. Only `{IR}` cannot go inside one: the remote has to
find it without the key.

**The key** is sixteen random bytes, made in the app's Secrets section and
downloaded as a file named after the board's serial number. The board keeps
only a check value, which is how it tells the right key from a wrong one, and
from which the key cannot be worked out. The page keeps the key while it is
open, to encrypt secrets as it writes them and to show them as text; in a
later session, **Load the key file** does the same. Without it, a secret
shows as `{secret 9a0f…}`, which can still be moved to another code or
position, but not read or changed. **Keep the file**: without it nobody, you
included, can read the secrets again — only make a new key and type them in
again.

**How long the key is held:** 60 seconds after it is sent, by default, and
each send starts the time again — which is why `digimacro-host -e 30`, below,
keeps it held for as long as it runs. The Secrets section sets it from 10
seconds to 2,400 (forty minutes), in steps of ten. The board forgets the key
sooner when it is unplugged or restarts, and whenever anything is written to
it, the table included. A key that runs out part way through a macro stops
it there.

**A copied board** could take the key: a board made to look like yours, with
your serial number, plugged in where the client runs. So before sending the
key, the client sends the board eight random bytes and checks that it
answers them encrypted under the check value, which only your board holds.
A copy could only know it by reading your board's EEPROM, which a password
and hardened mode stop ([HARDENED_MODE.md](HARDENED_MODE.md)).

The client is `tools/hostauth`, one C file with no library, for Linux and
Windows. Both are ready-built on the
[releases page](https://github.com/marcocarnut/DigiMacro/releases):
`digimacro-host-linux-x86_64`, statically linked so it runs on any
distribution, and `digimacro-host.exe`. On Linux it needs the same udev rule
as the app. Built from source:

```
make -C tools/hostauth install            # into ~/.local/bin
mkdir -p ~/.config/digimacro
cat ~/Downloads/digimacro-*.key >> ~/.config/digimacro/host.key
chmod 600 ~/.config/digimacro/host.key
digimacro-host                            # once
digimacro-host -e 30                      # every 30 seconds, for as long as it runs
digimacro-host -E 30                      # the same, in the background
```

`-E` is `-e` that gives the terminal back: it reads the keys, leaves the
session in a process of its own with nowhere to write, and prints that
process's pid, which is what to `kill` to stop it. `digimacro-host -E 30` is
what to put in the desktop's autostart, to have the key held while you are
logged in.

For Windows, take `digimacro-host.exe` from the releases page, or let
`make -C tools/hostauth windows` cross-compile it with MinGW-w64
(`gcc-mingw-w64-x86-64` on Debian and Ubuntu). It is a single file needing nothing installed beside it, and it reads
its keys from `%APPDATA%\digimacro\host.key`:

```
mkdir "%APPDATA%\digimacro"
type digimacro-*.key >> "%APPDATA%\digimacro\host.key"
digimacro-host.exe -e 30
```

On Windows `-E` starts the client again, detached, with no console window,
and prints its process id, to stop it with Task Manager or `taskkill /pid`.
To keep it running while you are logged in, put a shortcut to
`digimacro-host.exe -E 30` in the Startup folder (`shell:startup`).

Run with `-e` or `-E` from your session, and stopped when the screen locks,
the key is held "while I am logged in". The client finds every board plugged
in by its serial number, so one key file serves several boards, and says for
each whether it now holds the key, refused it, or failed to prove itself — a
copy, or a key that is not that board's. `-k` names another key file; on
Linux the default honours `$XDG_CONFIG_HOME`.

With the key the client sends the time, as a second begins, and the board
takes it only if the key is right: a board on a computer that runs the
client has its clock set, for `{totp}`, without the page ever being opened.
It is set again each time the client runs, which matters after the computer
has slept: that leaves the clock off by up to a minute a night (*The
clock*). So for `{totp}`, keep the client running with `-e` or `-E`, or, if
you would rather not, run it once from a keyboard shortcut just before you
type a code.

Sending the key, and the proof before it, need neither the hold nor the
password, because nobody is at the board — like INFO, and reading the flash,
which holds nothing secret. So they can do nothing else: they open no window,
unlock nothing and read nothing, the time sent with a wrong key is thrown
away with it — the page's way of setting the clock needs the hold and the
password — and a wrong key does **not** count against
the lockout. If it did, any program on any computer could hard-lock the board
without anyone touching it. A wrong key costs a second instead, on a clock of
its own.

**`{host}` and `{host!}`**, which older firmware had, are gone: a `{secret}`
at the start of a macro does everything they did, and encrypts what follows
besides. One left in a table is refused every time, quietly or as an empty
code, as it asked. The page marks each one and offers **Turn {host} into
{secret}**; then **Make a key** and write the table, and replace the board's
line in the key file on each computer with the new one.

The secrets' design record — the format and the measurements — was retired
once everything in it was built, and `git show 295ba67:PLAN-v3.md` has it.

### Backups

**Backup** saves the board's whole EEPROM to a file — macros, startup,
lockout, the secrets' check value, password and serial number — and
**Restore** puts it back, so a board erased by a programmer comes back as
itself, Chrome's permission and key files included. The password goes in last, or the board would lock
itself half way through its own restore, and the lockout's wrong-code and
soft-lock counts start again. Then the board restarts itself — leaves the bus and comes back, as if
replugged — because the serial number is only sent when the board is plugged
in, and a restored one is easy to forget about. To Chrome a new serial is a
new device, so the page asks you to press Connect and pick the board again.

On a board with a password, the file is encrypted with it: scrypt with BIP38's
parameters derives the key, and AES-256-GCM encrypts the image and says
plainly when the password is wrong. Browsers have no scrypt, so `web/backup.js`
writes it out, and a test checks it against node's own and RFC 7914's
vectors. A copied file can be guessed at offline, with no hold and no
one-second wait, so a password under eight characters gets a warning first;
a board with no password backs up in the clear, after a warning too. Restore
takes the whole image, whatever board it came from, so restoring one board's
backup onto another gives the second the first's identity.

### Every board has a serial number

Four random bytes, made once by the firmware's first start on a chip that has
never had one and kept in EEPROM, rendered as eight hex digits after
`postcogito.org:`; the core reads them each time the host asks. Until the
firmware has made one — a new board with only the core on it — the serial is
`FFFFFFFF`, and Chrome sees a new device once more when it changes. The prefix is
obdev's rule for `16c0:27db`, the shared ID for keyboards told apart by serial
number: the serial must begin with a domain the author owns, so that devices
from different people on the same ID cannot be confused. Chrome remembers a WebHID permission
only for a device that has a serial number, so without one every replug would
mean picking the board out of the chooser again. Making it per board rather
than per model means two boards get their own grants, and their own keys.

The randomness comes from the watchdog oscillator's jitter against the CPU
clock: two independent RC oscillators, so the low bits of a timer sampled at
each watchdog timeout are unpredictable. It takes about a second, once in a
board's life.

## Updating the firmware

The status line shows the board's firmware version, followed by **(latest)**,
or by **(update…)** when the page carries something newer — *(update
available)* until the hold has let the page in; that opens a dialog with the
update in it. Press **Update the firmware** with the window
open, or hold the pad when it asks: the page writes the new firmware over the
same connection, a page of flash at a time, and the board restarts into it a
few seconds later and asks for the hold again. No bootloader, no second
picker, no driver. The macros, the password, the lockout, the secrets' check
value and the serial number all live in EEPROM, which an update leaves alone.
A board on firmware 17, the last of the C app, updates to 19 this way and
keeps its table.

- **Six seconds.** While firmware runs, the core takes the first page of an
  update only in the six seconds after the board was plugged in, as
  Micronucleus did — or after the firmware opens that window again, which
  the page asks it to do behind the hold and the password. With a password
  set, the core wants it as well, either way.
- **Cut off half way**, by a cable pulled or a page closed, the board has no
  firmware to run: the core erased the old one's header first, so it never
  runs half of one. It comes back as DigiMacro with only its core, and the
  page says **DigiMacro is not running on this board** and offers to install
  it again — behind the password, if the board has one, and nothing else.
  Left plugged in with the page closed, the board ends its unlock by itself
  after about seven seconds.
- **Firmware that stops answering** for two seconds is reset by the
  watchdog — and firmware that crashes, jumping back to the start — and the
  core does not start it again: the page shows the same view. Unplugging the
  board and plugging it back in gives it another try.
- **Another tab or program talking to the board** at the same time does no
  harm: the page only trusts an answer to its own question, and checks every
  page it writes by reading it back.

### A board on an older core

The firmware needs core 5, which starts it at `0x0F80` (core API 2). An
older core starts it at `0x1000` (API 1), 128 bytes too late for the
firmware to fit. A board with one shows **(a new core, and firmware 19…)**
in the status line, and the dialog offers **Update the core**. It goes in
two steps, each behind the hold and the password as any update is:

1. The page installs the **core updater** as it would firmware, through the
   old core (`app/coreupdate.S`, `make coreupdate`). It carries the new core
   in its own image, and the old core checks its CRC before running any of
   it. Started, it writes the new core in place of the old in half a second,
   before USB connects, erases its own header, and restarts the board.
2. The board comes back as DigiMacro with only its core — the new one — and
   the page offers the firmware, as it does after a cut-off update.

The EEPROM is not touched: the macros, the password, the secrets' check value
and the serial number come through. An upload of the updater cut off half way
is any update cut off half way: the old core is still there, and the page
offers the update again. Power lost during the half second the core is being
written is another matter: the board then needs a programmer, as with any
upload through Micronucleus. **Back to a plain Digispark** works on the old
core too; it uses the uninstaller built for that core's layout.

### Setting a board up

**Set up a new board**, beside Connect, puts DigiMacro on a Digispark as it comes.
Press it with the board unplugged, plug the board in while the browser's list
is open, and pick it as soon as it shows up: Micronucleus waits only a few
seconds, and a 1.x board left past them stays on the bus but no longer answers
until it is plugged in again. The page writes the core through it. The board
then comes back as DigiMacro with only its core — serial `FFFFFFFF` until the
firmware makes one — and **Connect** leads to the install. The firmware goes
on over Micronucleus itself, and at its first page the core takes back the
reset vector Micronucleus had pointed at itself, so Micronucleus is never run
again. A power cut in those few milliseconds needs a programmer to put right,
the same risk as any upload through Micronucleus; it happens once in a board's
life.

Micronucleus is reached over WebUSB: Linux needs its line in
`web/60-digimacro.rules`, and Windows needs [Zadig](https://zadig.akeo.ie/)
once, run while the board is in Micronucleus, to install WinUSB for it.

### Back to a plain Digispark

**Back to a plain Digispark**, at the bottom of the page, takes DigiMacro off
and puts Micronucleus 2.6 back, so the Arduino IDE and other tools can
program the board again. It goes on as an update does — the hold, and the
password if there is one — as an uninstaller that carries Micronucleus in its
own image (`app/uninstall.c`). Started by the core, it erases the EEPROM
first, so no program put on the board afterwards finds the macros, the
password, the secrets or the serial number; then it points the reset vector
at Micronucleus, which waits for a program with no time limit. Save a backup
first if you may want any of it back. **Set up a new board** brings DigiMacro
back.

The fuses and the lock bits stay as they were: only a programmer writes
them. On a hardened board the page says so afterwards, and points to the way
back in [HARDENED_MODE.md](HARDENED_MODE.md#changing-things-afterwards); the
board works as a Digispark meanwhile.

### With a programmer

`web/firmware/digimacro-v2-full.hex` is the core and the firmware in one
image, with the fuses a DigiMacro board wants:

```
avrdude -c <programmer> -p t85 -e -U flash:w:web/firmware/digimacro-v2-full.hex:i \
        -U lfuse:w:0xe1:m -U hfuse:w:0xdd:m -U efuse:w:0xfe:m
```

Low `0xE1` is the Digispark's clock (`0xF1` works as well); high `0xDD` turns
on brown-out detection, which a chip that writes its own flash wants;
extended `0xFE` keeps SELFPRGEN, without which the board cannot update itself.
The erase takes the EEPROM with it: back up first. Hardening goes further:
[HARDENED_MODE.md](HARDENED_MODE.md).

### A board that kept its bootloader

DigiMacro once ran beside Micronucleus rather than in its place. The page
still moves such a board: connect it, and the status line opens the firmware
dialog. The board restarts into its bootloader and the browser asks you to
pick it — a second picker, plain vendor class over WebUSB — then it takes the
core and comes back asking for the firmware. Its macros, password and serial
number come along: the EEPROM map is the same.

- **Pick it within a few seconds.** The bootloader waits about six and then
  goes back to the old firmware, so the click that starts the move has to
  find the window already open. If it is not, that click asks for the hold,
  and the next click does the move.
- **If the page says the board cannot restart into its bootloader,** write
  the core by hand: `micronucleus --run web/firmware/digimacro-v2-core.hex`,
  then plug the board in, and the page installs the firmware.
- **One built without a bootloader**, for hardened mode, says **(hardened)**
  instead, or **(not fully hardened…)** with a list of what is missing; only
  a programmer moves it (*With a programmer*).

The uploader is [DigiISP](https://digiisp.postcogito.org)'s, ported to plain
JavaScript in `web/micronucleus.js`.

### Releasing

A new firmware reaches the page through `make release`, which copies the
build — the assembly app as it ships, with no build options — into
`web/firmware/` with a json naming its version and the core it is for:
`digimacro-v2.hex` for updates, `digimacro-v2-core.hex` for setting a
board up, `digimacro-v2-full.hex` for a programmer, `digimacro-uninstall.hex`
for **Back to a plain Digispark**, and for boards on an older core
`digimacro-coreupdate.hex` and `digimacro-uninstall-api1.hex`. Commit them,
and the page offers the update to every board running something older whose
core speaks the same API, and the core updater to one whose core is older. The page carries the files itself, so serving it needs
no AVR toolchain.

What gets published goes into `build/release/`: `make site` builds the page
as one file, `index.html`, with its scripts and the firmware inside it, and
`make hosts` builds `digimacro-host-linux-x86_64` (static) and
`digimacro-host.exe`. The page is all the website needs; the two clients go
on the GitHub release.

## How it works

### It never stops being a keyboard

A HID keyboard is not something a browser will talk to: Chrome refuses
protected HID usage pages, keyboards among them. So the board carries a
second top-level collection on a **vendor usage page**, `0xFF00`, which WebHID
does hand over, while the keyboard half carries on being a keyboard. HID
needs no driver anywhere, so Windows needs nothing installed.

It cost two things. The keyboard gave up boot protocol, since two collections
on one interface need report IDs and a boot report may not have one, which
also caps it at three key slots rather than six — nothing that presses one key
at a time notices. And there is no landing page: Chrome offers one for a
WebUSB device, not a HID one.

The mouse is a third collection on the same interface,
report ID 3, so it costs no endpoint: a relative mouse, which is what a TV
takes. It has three buttons; macros use the left and the right.

Chrome on Android has no WebHID at all, and WebUSB will not claim a HID
interface, nor take a request addressed to the device in its stead. So
the core adds a second interface, vendor class and no endpoints, which WebUSB
does claim. The board takes the same feature report sent to it, since the
core looks at the request and not at the interface it was sent to, and the
page (`web/webusb.js`) dresses WebUSB up as WebHID where there is no WebHID.
On Windows, where no driver claims the new interface, Device Manager shows
the board with a yellow mark; the keyboard and the page carry on regardless.

### The core and the firmware

The flash is split at `0x0F80`, two pages below half way. Below it, the
**core**: V-USB and the
descriptors, the feature report, the password check, and the page writer
that takes new firmware and refuses any address below the boundary. It is
never rewritten from USB, so it is kept small and dull, and tested on the
host harder than anything else. Above it, the **firmware**: the pad, morse,
the table, playback, the lockout, the secrets, `{totp}`, the clock and the
window.

The firmware is written in AVR assembly, by hand: `app/asm/digimacro.S`,
4,102 of the 4,224 bytes above the boundary. It began as a translation of
the C app, `DigiMacro.ino`, which was firmware 17 and is kept as the
reference the tests compare the assembly against (*Testing*); the C is
3,956 bytes without `{totp}` or the clock, which the assembly made room for.
The C app is not shipped.

They call each other through two tables of jumps at fixed addresses — the
core's just below the boundary, the firmware's header at it — and agree on
nothing else; `core/layout.h` is the whole contract. The firmware's header
carries a magic, its length, its version and the core API it was built for,
and a CRC follows it: the core runs only firmware that checks out. A core
that splits the flash at `0x1000` speaks API 1; core 5's API 2 is the split
two pages lower, so firmware built for one does not run on the other. Every
interrupt but V-USB's is passed on to the firmware, and the watchdog watches
it.

The assembly relies on more than the C calling convention, and that is in
the contract too: the core never touches `r2`–`r11`, where the firmware
keeps its clock and state, nor a few spare I/O registers, nor the analog
comparator but to switch its interrupt off before writing a page or
restarting; it holds nothing in the saved registers across the firmware's
calls; a handful of its small functions change only `r24`, `r25` and the
flags; and its page buffer may be borrowed as scratch while no page is half
received. A core that broke any of it would break the firmware without a
word, so `tools/checkcore.py` reads the core's disassembly at every build
and fails the build instead.
The design record of the split was retired once everything in it was built,
and `git show 5890dee:PLAN-v2.md` has it.

### The clock

The firmware keeps the time, as seconds since 1970 and milliseconds into the
second, for `{totp}`. It is in RAM, so unplugging the board or a power cut
loses it. The page sets it on the way in, after the hold and the password,
and `digimacro-host` sends it with the key; both wait for a second to begin
before sending, so the board's count into the second starts from zero, not
up to a second behind.

The chip's own oscillator is an RC one, tuned to USB's timing as the board
starts and off by thousands of ppm as it warms or cools: minutes a day. So
the millisecond is not the chip's but the computer's. A low-speed USB device
gets a keep-alive from the computer at the start of every 1 ms frame, and
the firmware watches D− with the analog comparator, against the chip's
voltage reference, to see them. It locks its timer to them, moving each
tick by half its error and the tick's length by a little of that: the board
then counts the computer's crystal. Measured on hardware on two PCs, the
clock ran at about −20 to −33 ppm, a few seconds a day — each PC's crystal
error against true time. Packets on the bus make edges too; only the one
where a keep-alive is due counts.

While the computer sleeps the bus is suspended: there are no frames, and
the clock runs on the last tick length it had, on the chip's oscillator
alone, until the frames come back and it locks again. That is good to about
0.4%: measured, a night's eight hours' sleep cost 47 seconds. More than a
TOTP step, so after a sleep the clock wants setting again. `digimacro-host`
does it every time it runs: with `-e` or `-E` at its next sweep, or run once
from a keyboard shortcut before typing a code (*Secrets*). A replug or the
page sets it too.

The firmware can be trimmed to one computer, without building it again:
`python3 tools/settrim.py IMAGE.hex n OUT.hex` makes the clock gain `n` ppm,
or lose with `n` negative — `n` being the computer's crystal error as
`tools/clockdrift.py` measures it, with its sign turned. A board whose clock
drifts −25 ppm on that computer wants 25. Trimmed by 20 and 28 ppm, the
two boards above stayed within a tenth and a third of a second of true
time over a day. `tools/settrim.py IMAGE.hex` says
what an image's trim is. `IMAGE.hex` is the firmware for updates
(`web/firmware/digimacro-v2.hex`) or the full image for a programmer
(`digimacro-v2-full.hex`); the trim is four bytes just after the
firmware's header, at 0x0FA8, and the tool writes the firmware's checksum
again with them. `make CLOCK_TRIM=n` (*Building*) builds the very same
image. What ships is untrimmed.

The page trims it too, on the way to the board: open it with
`?advanced=true` at the end of its address, and the *Firmware* dialog has
an *Advanced* part. It says how the board's clock is trimmed now, takes
the trim in ppm, and installs the page's firmware with it, whatever
firmware the board runs. Or flash a full image trimmed by
`tools/settrim.py` with a programmer.

`tools/clockdrift.py /dev/hidrawN 600` reads the board's clock every 600
seconds — the read needs no gate, and sets nothing — and prints how far it
has drifted, in ppm, against both this computer's system clock, which NTP
keeps right, and its raw monotonic clock, which NTP never touches.
`tools/probe.py /dev/hidrawN` watches the lock itself, second by second,
on a board running a `make PROBE=1` build.

### The protocol

One 36-byte feature report on the vendor collection, both ways. Set it to ask,
and get it to see the answer:

```
 [0] command   [1] address low   [2] address high   [3] count   [4..35] data
```

Protocol 3. The core answers INFO, PAGE, FREAD and COMMIT, and UNLOCK when
there is no firmware; the firmware answers the rest.

| | |
|---|---|
| `0x40` INFO | always answers: `[1..2]` "DM", `[3]` protocol (3), `[4]` the core's version, `[5..6]` EEPROM size, `[7]` state, `[8..11]` the low, high and extended fuses and the lock byte as the chip reads them, `[12]` the core's state (below), `[13]` the firmware's version, 0 for none, `[14]` the core's API, `[15..18]` where the firmware may go, `[19]` the flash page size. With no firmware running, the firmware's parts — `[5..6]`, and all of `[7]` but the password bits — read 0 |
| `0x42` RESTART | off the bus and back, as if replugged, without a reset: the serial number is read again, so a restored one takes effect. The window closes, the key is forgotten, and the power-on macro does not type; the six seconds for an update do not start again |
| `0x60` READ | address and count in, up to 32 bytes of EEPROM back |
| `0x61` WRITE | address, count and up to 32 bytes in |
| `0x62` UNLOCK | the password, if the board has one |
| `0x63` SETPASS | a new password, or none at all with a count of 0 |
| `0x65` PAGE | half a page of new firmware, 32 bytes at an address; the second half writes it |
| `0x66` FREAD | flash, up to 32 bytes: published firmware, so no gate. Refused while a page waits to be written |
| `0x67` COMMIT | the new firmware checks out: start it |
| `0x68` UPDATE | the firmware opens the update window: six seconds for the first PAGE |
| `0x69` LEARN | the next remote button, within ten seconds, is typed as two hex bytes rather than played |
| `0x6A` KEYAUTH | the key, 16 bytes; or 20, the key and then the time as `0x6C` takes it. Held for the time at `0x1F2` if it matches the check value, and the time taken only then; wiped from the report either way. Needs neither the window nor the password, and does nothing else |
| `0x6B` PROVE | 8 bytes in; back, in their place, XTEA of them under the check value twice over. No gate |
| `0x6C` CLOCK | with a count of 0, the clock, with no gate: `[4..7]` seconds since 1970, `[8..9]` milliseconds into the second, `[10]` 1 if it has been set. With a count of 4 and the seconds at `[4..7]`, sets it, that second taken as beginning now |
| `0xEE` | comes back in place of the command when a request is refused: the window is shut, the password has not been given, the password or key is wrong or came within a second of a wrong one, or the command is not one there is |

INFO, KEYAUTH, PROVE, FREAD, LEARN and reading the clock need no gate. PAGE needs the password if one is set,
and with firmware running, the update window; COMMIT needs only pages taken
and firmware that checks out. UNLOCK needs the window — and with only the
core, nothing at all. Everything else needs the window, and the password if
one is set. INFO's state byte:

| bit | |
|---|---|
| `0x01` | the window is open |
| `0x02` | a password is set |
| `0x04` | ...and has been given, or there is none |
| `0x08` | soft lock |
| `0x10` | hard lock |
| `0x20`, `0x40` | not used |
| `0x80` | the key is held |

and the core's, in `[12]`: `0x01` firmware running, `0x02` taking pages,
`0x04` firmware there but not started — the watchdog reset it, or it
crashed.

READ and WRITE reach the whole EEPROM, reserved bytes included — that is how
the app writes the settings, and why they sit behind both gates. A read past
the end returns `0xFF`, and a write past it stops. Writes go 32 bytes at a
time because an EEPROM byte takes 3.4 ms and the device can answer nothing
else while it writes. They use `eeprom_update_byte`, so a table saved
unchanged costs no wear.

The board has one report for everybody, so another program asking between a
question and its answer would have the answer read as its own. The page asks
again unless the answer echoes its command and address.

Whether the report ID travels in the payload as well as in the request is the
one thing the HID specification leaves to taste. Chrome does not send one
back; the app looks rather than assuming, and the firmware accepts either,
which is safe because no command byte is 2.

### The table

The app rewrites the whole table, so entries are packed rather than slotted:

```
 [hdr][keystroke...][0x00]      repeated, in any order
 [0xFF]                         end of table
```

`hdr` is the code: three bits of symbol-count-minus-one, five bits of symbols,
a dash being a 1 and the first symbol in the highest bit that count uses. No
count above five exists, so `0xFF` ends the table and **a virgin chip reads as
an empty one** — nothing to initialise. Two bytes of overhead per macro, and
480 bytes to divide up however you like.

A keystroke is a HID usage rather than a character, because the app does the
layout mapping:

```
 bit 7     needs Shift
 bits 0-6  HID usage
```

Usages `0x01`–`0x03` are states a keyboard reports, never keys anyone
presses, so those three values are free to be escapes, and so are the same
three with bit 7 set, and `0x80`, Shift with no key at all. Hence the test
for an escape: a byte whose low seven bits are below four. All seven are
taken:

| | |
|---|---|
| `0x01 nn` | pause `nn` tenths of a second |
| `0x02 mm` | latch HID modifier mask `mm` into the next keystroke |
| `0x03 nn` | do the previous keystroke `nn` more times |
| `0x81 hh` | carry on with the macro whose header is `hh-1` |
| `0x81 FE` | `{secret}`: what follows is encrypted (below); `0x81 FF` is `{secret!}` |
| `0x82` | mark: what follows repeats as a group, not as one keystroke |
| `0x83 nn` | the mouse, for `nn` from 3 on: `1xxxxxxx` sets where x goes, 0–127 across, and `01yyyyyy` y, 0–63 down, and moves there — 0 drives into that edge; `001c00bb` presses buttons `bb` (bit 0 left, bit 1 right; none is a release), and `c` lets them up again, a click. Anything below `0x20` sets the next move's speed: bit 4 picks y, and the low four bits are counts a report, 4 if not set, so `{x*a}` is `4a`. `nn` 1 and 2 are `{host}` and `{host!}`, always refused: quietly if 1, as an empty code if 2 |
| `0x81 F7` | `{clear}`: the lockout's counts back to zero. `F7` cannot be a header: `F6` would be seven symbols |
| `0x81 F6` | after `0x02 mm`: the modifiers `mm` pressed with no key, `{Gui}` — which no keystroke byte can say, zero ending the macro. `F5` would be six symbols |
| `0x80 a c x` | where the remote's button `a`/`c` starts this macro: `a` and `c` with bit 7 forced on, `x` = `0x80` plus their own top bits (`a`'s in bit 0, `c`'s in bit 1). Played through, it does nothing |
| `0x80 7F` + 40 | `{totp}`: `7F` has bit 7 clear, so no `{IR}` can start so. Then the HMAC-SHA1 midstates after the key's ipad and opad blocks, each reversed byte for byte, inner first. The forty may hold anything, zeros included: a walk steps over them whole |

No argument may be zero, since a zero byte ends the macro. `0x03` is
run-length coding: "left arrow eleven times" costs three bytes rather than
eleven, and repeating *whatever went before* carries the latched modifiers with
it. `0x82` is what keeps that working once a keystroke stops being a
character: on a dead-key keyboard `ç` is two presses, the accent and then the
letter, so repeating "the previous keystroke" alone would type `çcccc`. A mark
says where the repeated thing began. It takes no argument — its position is
its argument — and marks do not nest.

This is the interface between the firmware and the app, so neither end is
trusted on its own: `web/table.js` is one original, shared by the app and
the tests that play what it encodes through the C reference and, on the
simulated board, through the assembly; another test reads the escape values
out of `DigiMacro.ino` and checks the two agree.

A secret is a jump to a code no macro can have:

```
 [0x81][FE or FF][nonce, 4 bytes][the rest of the macro and its 0x00, encrypted][0x00]
```

The cipher is XTEA in counter mode: byte `j` of the secret is XORed with the
first byte of XTEA under the key of the block (nonce, `j`), both
little-endian 32-bit words. The board only ever encrypts; its XTEA is
`app/xtea.S`'s (214 bytes, which the C reference links), moved off the
registers the assembly keeps its state in. There is no length: the page tries random
nonces until neither nonce nor ciphertext has a zero byte, nothing in them
reads as the remote's escape, and a walk with the usual escape rules lands
exactly on the final `0x00` — so anything that walks the table keeps its
place. The check value is XTEA under the key of
the block (0, 0), which no secret's nonce can be.

### The EEPROM

| | |
|---|---|
| `0x000`–`0x1DF` | the macro table |
| `0x1E0`–`0x1E3` | the serial number |
| `0x1E4`–`0x1EB` | the secrets' check value; all `0xFF` for none |
| `0x1EC` | lockout: wrong codes before a soft lock; 0 or `0xFF` for no lockout |
| `0x1ED` | ...soft locks before a hard lock; 0 or `0xFF` for never |
| `0x1EE` | ...a soft lock's length in tens of seconds, 1–240; anything else is 6 |
| `0x1EF` | ...wrong codes so far |
| `0x1F0` | ...soft locks so far |
| `0x1F1` | ...hard locks lifted with the password, ever |
| `0x1F2` | how long the key is held, in tens of seconds, 1–240; anything else is 6, a minute |
| `0x1F3` | the power-on macro's header; anything impossible as one means none |
| `0x1F4`–`0x1FF` | the password, zero-padded; `0xFF` in the first byte for none |

The three lockout counters are stored inverted, so an erased byte reads as
zero. The reserved block is full: anything more will have to come out of the
table. The clock is not here: it lives in RAM only.

### TapKey

TapKey is this firmware ported to an ATmega32U4 (a DFRobot Beetle), and the
page drives it too. It speaks the same protocol, and its INFO says which it
is: core version 6 in `[4]` (DigiMacro's cores are 5 and below) and `1` in
`[20]`, which DigiMacro leaves 0. What differs:

- **The EEPROM.** The table is `0x000`–`0x37F`, 896 bytes; the 32 bytes of
  settings above are at `0x380`, each at the same offset as DigiMacro's from
  `0x1E0` — except that the serial number's four bytes are unused, the USB
  serial being the chip's own. `0x3A0`–`0x3BF` are TapKey's own settings;
  from `0x3C0` READ gives `0xFF` and WRITE does nothing. The page takes every
  address from the board's profile (`BOARDS` in `web/table.js`), and a
  backup records which kind it came from and goes back onto that kind only.
- **`{tone}`**: `0x81 0xF0 n`, then n pairs of a MIDI note (1–127, or `0x80`
  for a rest) and a length in hundredths of a second. The walk steps over the
  pairs whole. `0x81 0xEF` and `0x81 0xEE` are set aside for TapKey's
  `{sign}` and `{refuse}`.
- **Updates.** The app is `0x0000`–`0x7000` in pages of 128 bytes, each sent
  as four quarters; after the fourth the report reads 0 until the core has
  written and verified the page, and then echoes PAGE at its address (or
  refuses it). The first page goes last, as here. There is no FREAD, no core
  update and no way back to a Digispark: the page offers TapKey's own
  `web/firmware/tapkey.hex` and nothing else to a TapKey, and never that to a
  DigiMacro.

## Building

```
make                            # the core and DigiMacro, into build/v2/
make release                    # ...and into web/firmware/, for the page
make reference                  # the C reference app
make test                       # the core's own tests, and the uninstallers'
```

`make` writes `digimacro-asm.hex`, the firmware for updates, and
`digimacro-asm-full.hex`, the core and the firmware for a programmer. Two
options, neither of which ships:

- `CLOCK_TRIM=n`: the clock gains `n` ppm, or loses with `n` negative, from
  −1000 to 1000 but not −3 to 3; 0, the default, is untrimmed. `n` is a
  computer's crystal error as `tools/clockdrift.py` measures it, with its
  sign turned (*The clock*). `tools/settrim.py` makes the same image from
  one already built.
- `PROBE=1`: the clock's read also carries what the frame lock is doing, for
  `tools/probe.py`. It has no room for the trim, so it is never trimmed.

`make release` refuses both: it is the stock firmware. `make asmweb` puts
this build into a copy of the page, `build/v2/asm-web/`, to serve locally
and install from. The page recommends it only to a board on older firmware
than its json says, but installs it on any: **Update the firmware** stays
open for a board already on the same firmware. To trim its clock, open the
copy with `?advanced=true` (*The clock*).

`make reference` builds the C app, `DigiMacro.ino`, as `digimacro.hex` and
`digimacro-full.hex`. It is what the differential tests compare the
assembly against, and it has build options the shipped firmware does not,
each `=1`, as in `make reference BUTTON=1`:

- `BUTTON`: a pushbutton from P0 to ground instead of a pad.
- `RC`: a pad read through a bleed resistor rather than the chip's pull-up.
- `LEDECHO`: the LED follows the input while tapping. For working on the
  input path only, since it shows a bystander the code.
- `TOUCHDEBUG`: the board types its own pad readings twice a second, the only
  diagnostic channel a device with no serial port has. `web/README.md` says
  how to read them.

The C app has no `{totp}` and no clock.

`make spike` and `make page` build what proved the split between the core
and the firmware before DigiMacro moved onto it — a core that keeps below
Micronucleus, three small apps, and a page that swaps them — into
`build/v2-spike/`.

`make irspike` builds the IR spike, `app/irspike.c`: an app in place of
DigiMacro that types every frame the receiver sees, as microseconds of
carrier and silence, into whatever has the focus. `irspike.hex` goes on
through that spike page's file picker (the board keeps its table), or
`irspike-full.hex` through a programmer; it leaves the window open, so the
page puts DigiMacro back with no hold.

`make uninstall` builds the uninstaller the page installs for **Back to a
plain Digispark**: the app at the boundary, a blank gap, and Micronucleus 2.6
as released (`app/micronucleus/`) at 0x1A00, with the core's CRC over all of
it — once for core 5, at `0x0F80`, and once for an older core, at `0x1000`
(`uninstall1.hex`). `make release` copies them to
`web/firmware/digimacro-uninstall.hex` and `digimacro-uninstall-api1.hex`.

`make coreupdate` builds the core updater, for boards on an older core: an
app at `0x1000` that carries the core just built (*A board on an older
core*). `make simcoreupdate` runs it on a simulated board, from each older
core released, and checks that the new core is in place byte for byte and
enumerates. `make release` copies it to `web/firmware/digimacro-coreupdate.hex`.

`make size` says what each part takes, and `tools/sizemap.py` breaks the
firmware down by subsystem.

## Testing

```
test/run.sh
make difftest
```

`test/run.sh` compiles the C reference, `DigiMacro.ino`, for the host
against stub hardware and exercises the table walk, every escape, the
bounds that keep a malformed table from reaching the reserved bytes, the
morse decoding from the input pin, the password, the lockout and the
secrets, and both ways of reading the pad. Then the mouse, `app/hidusb.c`'s
own code cut out of it and run, the reports added up; the app's macro
language on its own, `{totp}`'s base32 and midstates and the clock's
second included; the two languages against each other; the core laid out
for Micronucleus, with both jumps decoded and followed to where they land;
the page's updates, with the assembly image, against a fake board that
halts, reads back old pages, is interrupted by another program and is
unplugged half way; WebUSB
standing in for WebHID, against another; the page's own keyboard, every key
held to what the board can type; the core itself, compiled for the host
with the firmware's library and asked everything a host can ask, twice —
with the firmware's region to the end of the chip and stopping below
Micronucleus; the uninstallers, built for the chip and run on the host, for
core 5's layout and for the older one; the backups, with scrypt checked
against node's own and a file that opens only for its password; the
published page, one file with the firmware in it; and, across the language
boundary, a table encoded by `web/table.js` played through the C, secrets
sealed by the page among them.

The firmware that ships is assembly, which nothing compiled for the PC can
run, so the rest runs on a simulated ATtiny85 — the real image, enumerated
by a simulated USB host and tapped by a simulated finger — when
`../simavr-softusb` is built beside this repository: the secrets end to end
on the assembly image (`make simtest`, or `make simtest IMAGE=digimacro`
for the C); a hung app, for the core's watchdog; the core updater, from
each older core; a sample of the differential scenarios below; and
`{totp}` end to end, the page's own code making the table and the clock set
both ways a host can, with the digits checked against Python's `hmac`. Last,
`digimacro-host`'s own code against a fake board, a copy of it and an old
one. Nineteen suites, a few seconds and the simulated minutes. Without
`node`, the suites that need it are skipped; without avr-gcc, the
uninstallers'; and without `../simavr-softusb`, the simulated board's.

`make difftest` runs every differential scenario, `test/diff/scenarios.py`,
on the C reference and on the assembly, and fails if the two differ
anywhere: what they type and when, the LED, their answers over USB, the
EEPROM and what is left in RAM. Every C-bound test has its scenario, and
`test/diff/INVENTORY.md` maps one to the other and says what is not
covered, such as the C's build options. `{totp}` and the clock, which the C
does not have, run on the assembly alone and are checked against Python's
`hmac`, RFC 4226's and RFC 6238's vectors among them.

`python3 test/diff/mutate.py -j 4` checks that the scenarios would notice:
it changes one thing at a time in `app/asm/digimacro.S` — a threshold, a
branch, a bound — builds it, and runs the scenarios of that subsystem
against the C. A mutant they do not catch is a test missing. It is slow.

## Layout

| | |
|---|---|
| `app/asm/` | the firmware: `digimacro.S`, in hand-written assembly — touch, morse, the table walk, playback, the lockout, the secrets, `{totp}`, the clock and the protocol's verbs; and `straight.S`, the plain translation of the C it was tuned from, kept for the differential tests |
| `DigiMacro.ino` | the C reference app, firmware 17: what the assembly is tested against |
| `app/` | the C app's library: its header, the calls into the core (`coreapi.S`, which the assembly links too), and `hidusb.c` — the clock, the window, typing, the mouse and the protocol's verbs; `xtea.S`, the cipher; `uninstall.c` and `coreupdate.S`. Also the spike's apps, `spikectl.py` and its page |
| `core/` | the core: V-USB with its configuration, the descriptors, the password check and the page writer; `layout.h`, the contract with the firmware; and its host tests |
| `Makefile` | builds all of it |
| `test/` | host build of the C reference against stub hardware, the web side's tests, and `sim/`, the simulated board's |
| `test/diff/` | the differential tests: the scenarios, their runner, `{totp}` end to end, the mutations, and `INVENTORY.md` |
| `tools/` | `checkcore.py`, the contract checked at every core build; `clockdrift.py` and `probe.py`, the clock against this computer's; `settrim.py`, an image's clock trimmed; `sizemap.py`, flash by subsystem; `site.py`, the page as one file |
| `tools/hostauth/` | the client that sends the key and the time, for Linux and Windows, and `xtea.h`, the C reference the tests share |
| `web/` | `index.html` is the app, `hid.html` a raw protocol page for developers, `table.js` and `i18n.js` what they share, `coreupdate.js` updates the firmware, `micronucleus.js` reaches Micronucleus, `webusb.js` reaches the board without WebHID, `vkbd.js` the on-screen keyboard, `backup.js` the backups, `60-digimacro.rules` the udev rule |
| `web/firmware/` | what the page installs: the firmware, the core and the full image, the uninstallers, and the core updater |
| `docs/` | the photos above |
| `HARDENED_MODE.md` | how to make a board fit to hold secrets, and what that still does not protect |
| `*.pt-BR.md` | this README and HARDENED_MODE.md in Brazilian Portuguese |

The assembly rewrite's progress notes were retired once it shipped, and
`git show b37194a:PROGRESS.md` has them.

## Related

- [DigiISP](https://digiisp.postcogito.org) turns a Digispark into an AVR
  programmer from the browser. It is what hardened mode is set up with, and
  where the Micronucleus uploader and the serial-number trick came from.
- [V-USB](https://www.obdev.at/products/vusb/) is the USB stack, and
  [Micronucleus](https://github.com/micronucleus/micronucleus) the bootloader
  a board is set up through.

## Licence

Copyright © 2026 Marco Carnut. GPLv2, following V-USB; see `LICENSE`.
