/* Offline Windows counterpart to /usr/bin/cat. Test only. */
#define WIN32_LEAN_AND_MEAN
#include <windows.h>

int main(int argc, char **argv) {
    (void)argv;
    if (argc != 1) return 2;
    HANDLE in = GetStdHandle(STD_INPUT_HANDLE);
    HANDLE out = GetStdHandle(STD_OUTPUT_HANDLE);
    unsigned char data[4096];
    for (;;) {
        DWORD len;
        if (!ReadFile(in, data, sizeof(data), &len, NULL)) {
            return GetLastError() == ERROR_BROKEN_PIPE ? 0 : 3;
        }
        if (!len) return 0;
        for (DWORD off = 0; off < len;) {
            DWORD written;
            if (!WriteFile(out, data + off, len - off, &written, NULL) || !written) return 4;
            off += written;
        }
    }
}
