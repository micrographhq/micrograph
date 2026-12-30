// In-process benchmark binding for the same native C ABI used by the CLI.
#include <node_api.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>

extern int32_t thumb_pixels(const uint8_t *, uint64_t, uint32_t, uint32_t, uint32_t, double, double, double, double);
extern int32_t thumb_make(const uint8_t *, uint64_t, const double *, uint64_t, uint32_t *, uint64_t, uint8_t *, uint64_t);

static napi_value fail(napi_env env, const char *message) {
    napi_throw_error(env, NULL, message);
    return NULL;
}

// Engines from before this binding changed their input. bench/quick.mjs builds those with COPY_INPUT.
#ifdef COPY_INPUT
static const bool changes_input = true;
#else
static const bool changes_input = false;
#endif

static napi_value thumbnail(napi_env env, napi_callback_info info) {
    napi_value args[6], result;
    size_t argc = 6, length;
    void *input;
    uint32_t width, height = 4096, quality = 80, format = 0;
    bool cover = false;
    if (napi_get_cb_info(env, info, &argc, args, NULL, NULL) != napi_ok || argc < 2 ||
        napi_get_buffer_info(env, args[0], &input, &length) != napi_ok ||
        napi_get_value_uint32(env, args[1], &width) != napi_ok ||
        (argc > 2 && napi_get_value_uint32(env, args[2], &height) != napi_ok) ||
        (argc > 3 && napi_get_value_uint32(env, args[3], &quality) != napi_ok) ||
        (argc > 4 && napi_get_value_bool(env, args[4], &cover) != napi_ok) ||
        (argc > 5 && napi_get_value_uint32(env, args[5], &format) != napi_ok) ||
        width < 1 || width > 4096 || height < 1 || height > 4096 || quality < 1 || quality > 100 || format > 2)
        return fail(env, "expected a Buffer, width, optional height, quality, cover and format");

    int32_t pixels = thumb_pixels(input, length, width, height, cover, 0, 0, 1, 1);
    if (pixels <= 0) return fail(env, "cannot read image dimensions");
    size_t cap = (size_t)pixels * (format == 2 ? 5 : 3) + 65536 + (length < 4194304 ? length : 4194304);
    // The bytes belong to the caller.
    uint8_t *copy = NULL, *out = malloc(cap);
    if (out && changes_input) {
        copy = malloc(length);
        if (copy) memcpy(copy, input, length);
    }
    if (!out || (changes_input && !copy)) {
        free(out);
        return fail(env, "out of memory");
    }
    double request[12] = {width, height, cover, 0.5, 0.5, quality, 100, format, 0, 0, 1, 1};
    uint32_t written;
    int32_t status = thumb_make(copy ? copy : input, length, request, 12, &written, 1, out, cap);
    free(copy);
    if (status || written > cap) {
        free(out);
        return fail(env, "native JPEG resize failed");
    }
    napi_status copied = napi_create_buffer_copy(env, written, out, NULL, &result);
    free(out);
    if (copied != napi_ok) return fail(env, "cannot return output");
    return result;
}

NAPI_MODULE_INIT() {
    napi_value resize;
    if (napi_create_function(env, "thumbnail", NAPI_AUTO_LENGTH, thumbnail, NULL, &resize) != napi_ok ||
        napi_set_named_property(env, exports, "thumbnail", resize) != napi_ok)
        return fail(env, "cannot initialize native benchmark binding");
    return exports;
}
