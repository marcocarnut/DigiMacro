/* digimacro-host's exchange with a board, against a fake one: the client's
 * own code, compiled with ioctl() redirected here. The fake answers PROVE
 * and KEYAUTH as firmware 16 does (DigiMacro.ino, "secrets"), or as a copy
 * of the board that has its serial number and not its check value, or as
 * firmware 15, which knows neither.
 *
 *   cc -I../tools/hostauth -o hostclient hostclient.c && ./hostclient
 */
#include <stdio.h>
#include <string.h>
#include <sys/ioctl.h>

static int fake_ioctl(int fd, unsigned long req, ...);
#define ioctl fake_ioctl
#define main client_main
#include "../tools/hostauth/digimacro-host.c"
#undef main
#undef ioctl

#include <stdarg.h>

static enum { REAL, COPY, OLD } kind;
static unsigned char check[8], board_key[16], last[1 + VND_LEN];
static int keyauths;                    /* KEYAUTHs the fake was sent */
static int fw = 18, lastn;              /* its firmware, and KEYAUTH's count */
static unsigned char lasttime[4];
static struct timespec keyauth_at;      /* when the fake took KEYAUTH */

static int fake_ioctl(int fd, unsigned long req, ...)
{
    va_list ap;
    va_start(ap, req);
    unsigned char *buf = va_arg(ap, unsigned char *);
    va_end(ap);
    (void)fd;
    if (req == HIDIOCSFEATURE(1 + VND_LEN)) {
        memcpy(last, buf, sizeof last);
        if (last[1] == KEYAUTH) { keyauths++; lastn = last[4]; memcpy(lasttime, last + 21, 4);
                                 clock_gettime(CLOCK_REALTIME, &keyauth_at); }
        return 1 + VND_LEN;
    }
    if (req != HIDIOCGFEATURE(1 + VND_LEN)) return -1;
    unsigned char *a = buf + 1;        /* answers come back with the ID, as
                                           Linux gives them */
    memcpy(buf, last, sizeof last);
    if (last[1] == INFO) { a[INFO_APP] = fw; return 1 + VND_LEN; }
    if (kind == OLD || (last[1] != PROVE && last[1] != KEYAUTH)) {
        a[0] = 0xEE;
    } else if (last[1] == PROVE) {
        unsigned char k[16];
        for (int i = 0; i < 16; i++) k[i] = kind == REAL ? check[i & 7] : 0x5A;
        xtea(a + 4, k);
    } else {
        unsigned char b[8] = { 0 };
        xtea(b, a + 4);
        if (lastn == 20) { /* the key is first; the time is not its business */ }
        if (memcmp(b, check, 8)) a[0] = 0xEE;
        memset(a + 4, 0, 32);           /* wiped */
    }
    return 1 + VND_LEN;
}

static int fails;
static void ok(int c, const char *what) { if (!c) { printf("  FAIL: %s\n", what); fails++; } }

int main(void)
{
    port p = { 3 };
    unsigned char wrong[16];

    for (int i = 0; i < 16; i++) board_key[i] = 0xA0 + i;
    memcpy(wrong, board_key, 16);
    wrong[0] ^= 1;
    memset(check, 0, 8);
    xtea(check, board_key);

    printf("1. the real board proves itself, and is given the key\n");
    kind = REAL; keyauths = 0;
    ok(give_key(&p, board_key) == TRUSTED, "it holds the key");
    ok(keyauths == 1, "KEYAUTH sent once, after PROVE");
    ok(lastn == 20, "with the time, to firmware 18");
    {
        uint32_t t = lasttime[0] | lasttime[1] << 8 | lasttime[2] << 16 | (uint32_t)lasttime[3] << 24;
        uint32_t now = (uint32_t)time(NULL) + 1;  /* time() reads a coarse
                                           clock, a few ms behind at the turn */
        ok(t <= now && now - t < 10, "and the time is this computer's");
        ok(t == (uint32_t)keyauth_at.tv_sec && keyauth_at.tv_nsec < 20000000L,
           "sent as that second began: the board's count into it starts at 0");
    }
    {
        struct timespec a, b;           /* the wait: up to the next second */
        clock_gettime(CLOCK_REALTIME, &a);
        uint32_t s = next_second();
        clock_gettime(CLOCK_REALTIME, &b);
        ok(s == (uint32_t)a.tv_sec + 1 && s == (uint32_t)b.tv_sec && b.tv_nsec < 20000000L,
           "next_second() wakes as the next second begins, and gives it");
    }

    printf("1b. firmware 17 is sent the key alone\n");
    fw = 17; keyauths = 0;
    ok(give_key(&p, board_key) == TRUSTED && lastn == 16, "16 bytes, as it expects");
    fw = 18;

    printf("2. a copy with the serial number is not\n");
    kind = COPY; keyauths = 0;
    ok(give_key(&p, board_key) == IMPOSTOR, "PROVE answered wrongly");
    ok(keyauths == 0, "and the key never left");

    printf("3. firmware 15 refuses PROVE, and is not sent the key\n");
    kind = OLD; keyauths = 0;
    ok(give_key(&p, board_key) == TOO_OLD, "too old");
    ok(keyauths == 0, "and the key never left");

    printf("4. a key that is not the board's: refused at PROVE already\n");
    kind = REAL; keyauths = 0;
    ok(give_key(&p, wrong) == IMPOSTOR && keyauths == 0,
       "its check value is another, so the board's answer cannot match");

    printf("5. the key file\n");
    FILE *f = fopen("/tmp/digimacro-hostclient.key", "w");
    fprintf(f, "# a comment\n1234ABCD 0011223344556677\n"
               "7DD5DC7E a0a1a2a3a4a5a6a7a8a9aaabacadaeaf\nbad line\n");
    fclose(f);
    chmod("/tmp/digimacro-hostclient.key", 0600);
    ok(load_keys("/tmp/digimacro-hostclient.key") == 1, "one 32-digit key, the v2 one skipped");
    ok(key_for("7dd5dc7e") && !memcmp(key_for("7dd5dc7e")->key, board_key, 16),
       "found by serial, any case");
    ok(!key_for("1234ABCD"), "no v2 host key loaded");
    remove("/tmp/digimacro-hostclient.key");

    printf("6. TapKey: known by its name; its own line, or the TAPKEY line it proves\n");
    ok(digits_of("2344C474639351A07729", "postcogito.org TapKey")
       && !strcmp(digits_of("2344C474639351A07729", "postcogito.org TapKey"),
                  "2344C474639351A07729"), "a TapKey's serial is its digits");
    ok(!digits_of("2344C474639351A07729", "someone else's keyboard"), "not anybody's");
    ok(!digits_of("", "postcogito.org TapKey"), "nor a TapKey without a serial");
    ok(digits_of("2344C474639351A07729", "postcogito.org KeeTap")
       && !strcmp(digits_of("2344C474639351A07729", "postcogito.org KeeTap"),
                  "2344C474639351A07729"), "a KeeTap (the renamed core) by its name too");
    ok(is_keetap("postcogito.org KeeTap") && is_keetap("postcogito.org TapKey")
       && !is_keetap("digimacro.postcogito.org DigiMacro"), "KeeTap by either name, not DigiMacro");
    ok(is_board_id(0x1209, 0x4B54) && is_board_id(0x16C0, 0x27DB)
       && !is_board_id(0x1209, 0x4B55) && !is_board_id(0x16C0, 0x05DF),
       "the USB IDs: 1209:4b54 and 16c0:27db, nothing else");
    f = fopen("/tmp/digimacro-hostclient.key", "w");
    fprintf(f, "TAPKEY a1a1a2a3a4a5a6a7a8a9aaabacadaeaf\n"     /* another board's */
               "tapkey a0a1a2a3a4a5a6a7a8a9aaabacadaeaf\n"     /* this one's */
               "7DD5DC7E 00000000000000000000000000000000\n");
    fclose(f);
    chmod("/tmp/digimacro-hostclient.key", 0600);
    nkeys = 0;
    ok(load_keys("/tmp/digimacro-hostclient.key") == 3, "three lines");
    remove("/tmp/digimacro-hostclient.key");
    struct key *used;
    kind = REAL; keyauths = 0;
    ok(serve(&p, "2344C474639351A07729", 1, &used) == TRUSTED && used == &keys[1]
       && keyauths == 1, "the TAPKEY line it proves, and only that one sent");
    keyauths = 0;
    ok(serve(&p, "2344C474639351A07729", 0, &used) == NO_KEY && keyauths == 0,
       "TAPKEY lines are for TapKeys only");
    kind = COPY; keyauths = 0;
    ok(serve(&p, "2344C474639351A07729", 1, &used) == IMPOSTOR && keyauths == 0,
       "a copy proves none of them, and is sent none");
    kind = REAL; keyauths = 0;
    strcpy(keys[2].serial, "2344C474639351A07729");     /* its own line: */
    memcpy(keys[2].key, wrong, 16);                     /* only that one */
    ok(serve(&p, "2344c474639351a07729", 1, &used) == IMPOSTOR && used == &keys[2]
       && keyauths == 0, "a board with its own line is not tried with TAPKEY lines");

    printf(fails ? "\nSOME CHECKS FAILED\n" : "\nall checks passed\n");
    return fails != 0;
}
