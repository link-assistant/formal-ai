#define _GNU_SOURCE
#include <dlfcn.h>
#include <execinfo.h>
#include <pthread.h>
#include <signal.h>
#include <stdio.h>
#include <stdlib.h>
#include <sys/syscall.h>
#include <time.h>
#include <unistd.h>

/* Sample the CPU-bound Rust test worker in a retained, unmodified binary. */
static void sample(int signal_number) {
    (void)signal_number;
    void *frames[36];
    int count = backtrace(frames, 36);
    for (int index = 0; index < count; index++) {
        Dl_info information;
        if (dladdr(frames[index], &information)) {
            dprintf(STDERR_FILENO, "%s + 0x%lx\n", information.dli_fname,
                    (unsigned long)((char *)frames[index] - (char *)information.dli_fbase));
        }
    }
}

struct launch {
    void *(*run)(void *);
    void *argument;
};

static void *with_sampler(void *pointer) {
    struct launch start = *(struct launch *)pointer;
    free(pointer);
    struct sigaction action = { .sa_handler = sample };
    sigemptyset(&action.sa_mask);
    sigaction(SIGPROF, &action, NULL);
    struct sigevent event = {
        .sigev_notify = SIGEV_THREAD_ID,
        .sigev_signo = SIGPROF,
        ._sigev_un._tid = (int)syscall(SYS_gettid),
    };
    timer_t timer;
    int sampling = timer_create(CLOCK_THREAD_CPUTIME_ID, &event, &timer) == 0;
    if (sampling) {
        struct itimerspec interval = { .it_value = { .tv_sec = 3 }, .it_interval = { .tv_sec = 5 } };
        timer_settime(timer, 0, &interval, NULL);
    }
    void *result = start.run(start.argument);
    if (sampling) timer_delete(timer);
    return result;
}

int pthread_create(pthread_t *thread, const pthread_attr_t *attributes,
                   void *(*run)(void *), void *argument) {
    int (*create)(pthread_t *, const pthread_attr_t *, void *(*)(void *), void *) =
        dlsym(RTLD_NEXT, "pthread_create");
    struct launch *start = malloc(sizeof(*start));
    if (!start) return create(thread, attributes, run, argument);
    *start = (struct launch){ .run = run, .argument = argument };
    int result = create(thread, attributes, with_sampler, start);
    if (result != 0) free(start);
    return result;
}
