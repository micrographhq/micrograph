// The engine for Node, without WebAssembly. Each image gets a thread of its own, and its memory goes back to the system after.
#define _GNU_SOURCE
#include <node_api.h>
#include <errno.h>
#include <fcntl.h>
#include <pthread.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include <sys/mman.h>
#include <sys/stat.h>
#include <unistd.h>
#ifdef __aarch64__
#include <asm/hwcap.h>
#include <sys/auxv.h>
#endif

extern int32_t thumb_inspect(const uint8_t *, size_t, uint32_t *, size_t);
extern int32_t thumb_pixels(const uint8_t *, size_t, uint32_t, uint32_t, uint32_t, double, double, double, double);
extern int32_t thumb_make(const uint8_t *, size_t, const double *, size_t, uint32_t *, size_t, uint8_t *, size_t);

// Beside the engine's own, which are negative too. Errors from the system are its positive numbers.
enum { TOO_MANY_PIXELS = -3, POINT_FIRST = -5, BROKEN = -100 };
enum { PNG = 2, POINT = 4, AUTO = -1 };

// The images being resized for one Node thread, which must wait for them before it can end.
typedef struct {
    pthread_mutex_t lock;
    pthread_cond_t idle;
    int running;
} Work;

typedef struct {
    Work *of;
    napi_threadsafe_function answer;
    napi_deferred promise;
    napi_ref keep; // the caller's bytes, or NULL when this read the file itself
    char *path;
    uint8_t *input, *output;
    size_t length, input_room, output_room;
    double request[12], most_pixels;
    int32_t status;
    uint32_t written;
} Job;

// Straight from the system, because its allocator would keep the memory after it is freed.
static uint8_t *map(size_t length) {
    void *at = mmap(NULL, length, PROT_READ | PROT_WRITE, MAP_PRIVATE | MAP_ANONYMOUS | MAP_NORESERVE, -1, 0);
    return at == MAP_FAILED ? NULL : at;
}

static int32_t read_file(Job *job) {
    int file = open(job->path, O_RDONLY | O_CLOEXEC | O_NONBLOCK);
    if (file < 0) return errno;
    struct stat info;
    int32_t status = fstat(file, &info) ? errno : S_ISREG(info.st_mode) ? 0 : EINVAL;
    if (!status && info.st_size > 0) {
        size_t size = (size_t)info.st_size;
        job->input = map(size);
        job->input_room = size;
        if (!job->input) status = ENOMEM;
        while (!status && job->length < size) {
            ssize_t got = read(file, job->input + job->length, size - job->length);
            if (got > 0) job->length += (size_t)got;
            else if (!got) break; // the file got shorter meanwhile
            else if (errno != EINTR) status = errno;
        }
    }
    close(file);
    return status;
}

static int32_t make(Job *job) {
    double *request = job->request;
    uint32_t info[6] = {0};
    if (!job->length) return -1;
    int32_t status = thumb_inspect(job->input, job->length, info, 6);
    if (status) return status;
    if (!info[0] || !info[1]) return BROKEN; // a trap in the engine returns 0
    if ((double)info[0] * info[1] > job->most_pixels) return TOO_MANY_PIXELS;
    if (request[7] == AUTO) request[7] = info[3] ? PNG : 0;
    int32_t pixels = thumb_pixels(job->input, job->length, (uint32_t)request[0], (uint32_t)request[1], (uint32_t)request[2],
        request[8], request[9], request[10], request[11]);
    if (pixels <= 0) return pixels ? pixels : BROKEN;
    // Only what is written takes memory.
    size_t room = (size_t)pixels * (request[7] == PNG ? 5 : 3) + 65536 + (job->length < 4 << 20 ? job->length : 4 << 20);
    if (job->input[0] == 0x89) room += 1 << 20;
    job->output = map(room);
    if (!job->output) return ENOMEM;
    job->output_room = room;
    status = thumb_make(job->input, job->length, request, 12, &job->written, 1, job->output, room);
    if (status == POINT_FIRST) {
        double format = request[7], point[2];
        request[7] = POINT;
        status = thumb_make(job->input, job->length, request, 12, &job->written, 1, job->output, room);
        if (status || job->written != sizeof point) return status ? status : BROKEN;
        memcpy(point, job->output, sizeof point);
        request[3] = point[0], request[4] = point[1], request[7] = format;
        job->written = 0;
        status = thumb_make(job->input, job->length, request, 12, &job->written, 1, job->output, room);
    }
    return status ? status : job->written && job->written <= room ? 0 : BROKEN;
}

static void discard(Job *job) {
    if (job->output) munmap(job->output, job->output_room);
    free(job->path);
    free(job);
}

// Hands a job to `finish`, which frees it, perhaps before this returns.
static void settle(Job *job) {
    napi_threadsafe_function answer = job->answer;
    if (napi_call_threadsafe_function(answer, job, napi_tsfn_blocking) == napi_ok) napi_release_threadsafe_function(answer, napi_tsfn_release);
    else discard(job); // the Node thread is ending, and `answer` is no longer ours
}

static void count(Work *of, int change) {
    pthread_mutex_lock(&of->lock);
    of->running += change;
    if (!of->running) pthread_cond_broadcast(&of->idle);
    pthread_mutex_unlock(&of->lock);
}

static void wait_for_work(void *data) {
    Work *of = data;
    pthread_mutex_lock(&of->lock);
    while (of->running) pthread_cond_wait(&of->idle, &of->lock);
    pthread_mutex_unlock(&of->lock); // `of` is never freed, as the last thread may still be in `count`
}

static void *work(void *data) {
    Job *job = data;
    if (job->path) job->status = read_file(job);
    if (!job->status) job->status = make(job);
    if (job->path && job->input) munmap(job->input, job->input_room);
    count(job->of, -1);
    settle(job);
    return NULL;
}

// Back on Node's thread, or with no `env` when it is shutting down.
static void finish(napi_env env, napi_value callback, void *context, void *data) {
    (void)callback, (void)context;
    Job *job = data;
    if (env) {
        static const char *const names[] = {"status", "format", "image"};
        napi_value values[3], result;
        napi_create_int32(env, job->status, &values[0]);
        napi_create_int32(env, (int32_t)job->request[7], &values[1]);
        if (job->status || napi_create_buffer_copy(env, job->written, job->output, NULL, &values[2]) != napi_ok) napi_get_null(env, &values[2]);
        napi_create_object(env, &result);
        for (int i = 0; i < 3; i++) napi_set_named_property(env, result, names[i], values[i]);
        napi_resolve_deferred(env, job->promise, result);
        if (job->keep) napi_delete_reference(env, job->keep);
    }
    discard(job);
}

static napi_value fail(napi_env env, const char *message) {
    napi_throw_error(env, NULL, message);
    return NULL;
}

// resize(path or bytes, request, mostPixels): a promise of { status, format, image }. The request is thumb_make's twelve
// numbers, with a format of -1 for a PNG if the image can be transparent, or a JPEG. Leave the bytes alone until it settles.
static napi_value resize(napi_env env, napi_callback_info info) {
    size_t argc = 3, twelve = 0, size = 0;
    napi_value args[3], promise, name;
    napi_typedarray_type type;
    void *numbers = NULL, *bytes = NULL;
    pthread_t thread;
    pthread_attr_t settings;
    Job *job = calloc(1, sizeof *job);
    if (!job) return fail(env, "out of memory");
    if (napi_get_cb_info(env, info, &argc, args, NULL, (void **)&job->of) != napi_ok || argc != 3 ||
        napi_get_typedarray_info(env, args[1], &type, &twelve, &numbers, NULL, NULL) != napi_ok || type != napi_float64_array || twelve != 12 ||
        napi_get_value_double(env, args[2], &job->most_pixels) != napi_ok) goto invalid;
    memcpy(job->request, numbers, sizeof job->request);
    if (napi_get_value_string_utf8(env, args[0], NULL, 0, &size) == napi_ok) {
        job->path = malloc(size + 1);
        if (!job->path || napi_get_value_string_utf8(env, args[0], job->path, size + 1, NULL) != napi_ok) goto invalid;
    } else {
        if (napi_get_typedarray_info(env, args[0], &type, &job->length, &bytes, NULL, NULL) != napi_ok || type != napi_uint8_array ||
            napi_create_reference(env, args[0], 1, &job->keep) != napi_ok) goto invalid;
        job->input = bytes;
    }
    if (napi_create_string_utf8(env, "micrograph", NAPI_AUTO_LENGTH, &name) != napi_ok ||
        napi_create_threadsafe_function(env, NULL, NULL, name, 0, 1, NULL, NULL, NULL, finish, &job->answer) != napi_ok) goto invalid;
    if (napi_create_promise(env, &job->promise, &promise) != napi_ok) {
        napi_release_threadsafe_function(job->answer, napi_tsfn_abort);
        goto invalid;
    }
    pthread_attr_init(&settings);
    pthread_attr_setdetachstate(&settings, PTHREAD_CREATE_DETACHED);
    pthread_attr_setstacksize(&settings, 8 << 20);
    count(job->of, 1);
    int failed = pthread_create(&thread, &settings, work, job);
    pthread_attr_destroy(&settings);
    if (!failed) return promise;
    // No thread to spare, so `finish` says so.
    count(job->of, -1);
    job->status = failed;
    settle(job);
    return promise;
invalid:
    if (job->keep) napi_delete_reference(env, job->keep);
    free(job->path);
    free(job);
    return fail(env, "expected a path or bytes, twelve numbers and a limit");
}

// Whether this processor has the instructions that the engine is built for.
static bool is_supported(void) {
#if defined(__x86_64__)
    return __builtin_cpu_supports("x86-64-v3") && __builtin_cpu_supports("pclmul");
#elif defined(__aarch64__)
    const unsigned long needed = HWCAP_ATOMICS | HWCAP_PMULL | HWCAP_ASIMDRDM | HWCAP_ASIMDDP;
    return (getauxval(AT_HWCAP) & needed) == needed;
#else
    return false;
#endif
}

NAPI_MODULE_INIT() {
    napi_value function;
    if (!is_supported()) return fail(env, "this processor lacks instructions that the native engine needs");
    Work *of = calloc(1, sizeof *of);
    if (!of) return fail(env, "out of memory");
    pthread_mutex_init(&of->lock, NULL);
    pthread_cond_init(&of->idle, NULL);
    if (napi_create_function(env, "resize", NAPI_AUTO_LENGTH, resize, of, &function) != napi_ok ||
        napi_add_env_cleanup_hook(env, wait_for_work, of) != napi_ok ||
        napi_set_named_property(env, exports, "resize", function) != napi_ok) return fail(env, "cannot start the native engine");
    return exports;
}
