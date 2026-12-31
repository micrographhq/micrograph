// Minimal native front end for the Blood C ABI. Slices are (pointer, u64 length).
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

extern int32_t thumb_pixels(const uint8_t *, uint64_t, uint32_t, uint32_t, uint32_t, double, double, double, double);
// Twelve numbers for each output, then the lengths of the files written one after the other.
extern int32_t thumb_make(const uint8_t *, uint64_t, const double *, uint64_t, uint32_t *, uint64_t, uint8_t *, uint64_t);

static void fail(const char *message) {
    fprintf(stderr, "micrograph: %s\n", message);
    exit(EXIT_FAILURE);
}

static uint32_t number(const char *text, long maximum) {
    char *end;
    long n = strtol(text, &end, 10);
    if (*end || n < 1 || n > maximum) fail("invalid size or quality");
    return (uint32_t)n;
}

static int parse_sizes(char *list, uint32_t sizes[8]) {
    int count = 0;
    for (;;) {
        if (count == 8) fail("at most eight sizes");
        char *comma = strchr(list, ',');
        if (comma) *comma = 0;
        uint32_t size = number(list, 4096);
        for (int i = 0; i < count; i++) if (sizes[i] == size) fail("duplicate size");
        sizes[count++] = size;
        if (!comma) return count;
        list = comma + 1;
    }
}

static void save(const char *path, const uint8_t *bytes, size_t length) {
    FILE *dest = fopen(path, "wbx");
    if (!dest) fail("cannot create output (existing files are preserved)");
    if (fwrite(bytes, 1, length, dest) != length || fclose(dest)) fail("cannot write output");
}

int main(int argc, char **argv) {
    if (argc < 3) fail("input [output.jpg|output.webp|output.png] [--size N | --sizes N,N,...] [--quality 1..100]");
    int implicit = !strcmp(argv[2], "--sizes");
    int first = implicit ? 2 : 3;
    uint32_t sizes[8] = {800}, quality = 80;
    int count = 1, series = 0, specified = 0;
    for (int i = first; i < argc; i++) {
        const char *option = argv[i];
        if (++i >= argc) fail("missing option value");
        if (!strcmp(option, "--quality")) quality = number(argv[i], 100);
        else if (!specified && !strcmp(option, "--size")) {
            sizes[0] = number(argv[i], 4096);
            specified = 1;
        } else if (!specified && !strcmp(option, "--sizes")) {
            count = parse_sizes(argv[i], sizes);
            series = specified = 1;
        } else fail("unknown or conflicting option");
    }
    const char *path = implicit ? argv[1] : argv[2];
    const char *ext = strrchr(path, '.');
    const char *slash = strrchr(path, '/');
    if (!ext || (slash && ext < slash)) ext = path + strlen(path);
    const char *suffix = implicit ? ".jpg" : ext;
    if (strcmp(suffix, ".png") && strcmp(suffix, ".webp") && strcmp(suffix, ".jpg") && strcmp(suffix, ".jpeg"))
        fail("output must end in .jpg, .jpeg, .webp or .png");
    int format = !strcmp(suffix, ".png") ? 2 : !strcmp(suffix, ".webp");
    size_t prefix = (size_t)(ext - path);
    char *name = malloc(prefix + 16);
    if (!name) fail("out of memory");
    memcpy(name, path, prefix);
    FILE *in = fopen(argv[1], "rb");
    if (!in || fseek(in, 0, SEEK_END)) fail("cannot open input");
    long length = ftell(in);
    if (length <= 0 || length > INT32_MAX || fseek(in, 0, SEEK_SET)) fail("invalid input size");
    uint8_t *bytes = malloc((size_t)length);
    if (!bytes || fread(bytes, 1, length, in) != (size_t)length) fail("cannot read input");
    fclose(in);

    double requests[8][12];
    uint32_t lengths[8];
    size_t cap = length < 4194304 ? length : 4194304; // room for a colour profile
    if (bytes[0] == 0x89) cap += 1048576;
    for (int i = 0; i < count; i++) {
        int32_t pixels = thumb_pixels(bytes, length, sizes[i], sizes[i], 0, 0, 0, 1, 1);
        if (pixels <= 0) fail("cannot read image dimensions");
        cap += (size_t)pixels * (format == 2 ? 5 : 3) + 65536;
        double request[12] = {sizes[i], sizes[i], 0, 0.5, 0.5, quality, 100, format, 0, 0, 1, 1};
        memcpy(requests[i], request, sizeof request);
    }
    uint8_t *out = malloc(cap);
    if (!out) fail("out of memory");
    if (thumb_make(bytes, length, requests[0], (uint64_t)count * 12, lengths, count, out, cap)) fail("resize failed");
    size_t offset = 0;
    for (int i = 0; i < count; i++) {
        if (lengths[i] > cap - offset) fail("invalid output length");
        if (series) snprintf(name + prefix, 16, "-%u%s", sizes[i], suffix);
        save(series ? name : path, out + offset, lengths[i]);
        offset += lengths[i];
    }
    free(out);
    free(bytes);
    free(name);
    return 0;
}
