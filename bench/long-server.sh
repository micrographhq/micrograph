#!/bin/sh
# Runs bench/long-run.mjs as on a server with 2 CPUs and 2 GB, two images at a time: sh bench/long-server.sh sharp [results.json]
# Needs root on Linux, for the memory limit. Set LD_PRELOAD in ALLOCATOR to try another allocator.
set -eu
output=${2:-out/bench/long/results/$1.json}
if [ -d /sys/fs/cgroup/memory ]; then
  group=/sys/fs/cgroup/memory$(sed -n 's/^[0-9]*:memory://p' /proc/self/cgroup)/micrograph-long
  mkdir -p "$group"
  echo 2147483648 > "$group/memory.limit_in_bytes"
else
  group=/sys/fs/cgroup/micrograph-long
  mkdir -p "$group"
  echo 2147483648 > "$group/memory.max"
fi
trap 'rmdir "$group"' EXIT
(sh -c 'echo $PPID' > "$group/cgroup.procs"; LD_PRELOAD=${ALLOCATOR:-} exec taskset -c 0,1 node bench/long-run.mjs "$1" "$output" 2)
