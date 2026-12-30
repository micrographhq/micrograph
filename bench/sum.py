import json
import statistics
import sys

for line in sys.stdin:
    run = json.loads(line)
    times = list(run['med'].values())
    memory = 'peak RSS' if 'memoryMiB' in run else 'legacy RSS delta'
    print(f"{run['name']:18} mean {statistics.mean(times):6.1f} median {statistics.median(times):6.1f} "
          f"max {max(times):6.1f} ms {memory} {run['rss']:.1f} MiB wasm {run.get('wasm')}")
