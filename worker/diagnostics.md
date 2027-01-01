# Reading edge timings

Open the demo details after a request. Edge identifies the current Cloudflare location when available.
Original cache describes the R2 sample lookup. Result cache describes the resized bytes. BYPASS means
a fresh resize. COLD means the request created a Wasm engine, WARM means it reused one. This flag does
not measure Worker startup. Wasm memory is the linear memory allocated after the call, in MiB.

The Worker reports elapsed input loading time in Server-Timing. Browser time to headers minus loading
and any observed upload is shown as a combined interval. Cloudflare freezes clocks during synchronous
computation. Do not interpret the interval as codec time.

After deployment, open Workers & Pages → micrograph → Observability → Logs. Every invocation is recorded.
Compare CPU and wall time for POST sample requests and GET delivery separately. Correlate
invocations by Ray ID from the network inspector. Worker CPU includes validation, copying and encoding.
Use Workers Analytics for overall CPU percentiles. Logs and traces can incur costs. Review retention
and access settings before deploying in environments with sensitive URLs.

## Comparing delivery modes

Cloudflare and CDN both serve public R2 samples through /img/. Cloudflare also accepts
uploads, which always bypass caching. Use Request again to check the result cache.
The demo query bypasses browser storage. A hit skips the engine and original lookup.

Every five minutes the scheduled Worker requests the four thumbnails, previews and default
512 px JPEGs at quality 80. Expiry or eviction can still cause misses. Custom settings warm
on first use. Use the custom domain for cache tests.

## Production comparison on 2027-01-01

[Matched Sydney requests](production-benchmark.csv) compare 66a5bbfc with 6a76dd50.
Each build served three batches of 12 custom sizes and their immediate repeats over
reused connections. Each batch opened with an excluded default request. The URL was
`/img/1.jpg?size=N&quality=85&format=jpeg&demo=1`. All 72 pairs returned HTTP 200
and matching byte counts. Blank fields mean unavailable. Timings are milliseconds.

| Metric | Before | After |
| --- | ---: | ---: |
| Fresh total median | 182.7 | 147.0 |
| Fresh total p90 (nearest rank) | 274.4 | 215.2 |
| Fresh total maximum | 382.1 | 484.9 |
| Fresh time to first byte median | 162.3 | 133.7 |
| Fresh body transfer median | 13.9 | 13.7 |
| Original load median | 4 | 0 |
| Repeat total median | 60.2 | 62.4 |
| Repeat total p90 | 97.8 | 86.9 |

These sequential runs include network variation and different isolate lifetimes. Warm-engine
medians were 174 and 147 ms (30 and 33 samples). Cold medians were 206 and 305 ms
(6 and 3 samples). The slowest new request spent 211 ms reading an edge original.
The intermediate build with local results in front of shared delivery took 207 ms median
on the first 12 fresh requests and 145 ms on a later 12. Those sizes differed by one
pixel from their controls. The final comparison above used identical sizes.

The final build handles custom demo sizes directly at each edge. A new location can
resize again, and concurrent misses can duplicate work. Scheduled defaults, previews,
versioned requests and ordinary CDN URLs still use shared results. Only the four
unversioned public originals qualify for isolate memory (4 MiB each maximum), with
edge and shared lookups on a miss. Encoded response bodies pass through directly
while cache writes run in waitUntil. The encoder produces a complete buffer.

Server-Timing reports lookup (local result), limiter and image (original load).
Shared delivery reports an inclusive delivery interval. Do not add it to its children.
A zero is below clock resolution or no observed wait. Use Worker traces for CPU.
Wall time may include background cache writes and cannot be subtracted directly from TTFB.

A separate quality 86 follow-up captured 11 of 12 Worker traces for sizes 1000–1011.
Median CPU was 56 ms and wall time 65 ms. The cold trace took 132 ms CPU and
181 ms wall time. The other ten used memory originals. Baseline telemetry captured
16 inner Images traces (79 ms median CPU, 88 ms wall). These samples differ in
coverage, quality and invocation scope, so they cannot establish a CPU speedup.

## Sydney original reads and cold engines

[Original read measurements](original-load-benchmark.csv) separate cache lookup from
body consumption. Both are included in image. They measure observed elapsed time,
not pure network transfer or CPU. COLD indicates an engine's first use. It does
not tell us whether the original was already in memory.

Build 126a157a measured 40 fresh JPEGs of sample 1. Tagged requests skipped memory
and alternated between local and shared reads. Local median was 11 ms (3 ms to
find the response and 8 ms to read it), maximum 14 ms. Shared median was 4 ms,
maximum 8 ms. Local median total was 125 ms versus 141 ms shared. The earlier
211 ms had no sub-timings and its cause remains unresolved.

Build 3d8af692 removed the temporary controls. A preview or default demo result
now loads the original in the background once per isolate while fresh. A foreground
local read still pending at 25 ms starts a backup shared request. The first successful
read wins. Both can consume resources. The backup can reach R2 on a shared miss.

For previewbefore and previewafter, each 160 × 120 WebP preview was immediately
followed by a custom JPEG request, one per sample. The custom size changed by
one pixel to avoid cached results. Memory hits rose from 1/4 to 4/4 and median
original load fell from 7.5 to 0 ms. Median total rose from 113 to 188 ms. Only
the latter set included a cold engine. These four pairs cannot establish a total
latency improvement.

The after run used normal caching at quality 83 to ensure fresh results. Of 40
resizes, 38 used memory and two cold engines read originals in 9 and 29 ms
(4 + 5 and 3 + 26). Their totals were 291 and 252 ms. The trace follow-up had
20 warm engines and 11 captured traces with 52 ms median CPU and 60 ms median
wall time. These runs do not establish a reduction in engine startup time.

## Wasm startup and preview priming

[Production measurements](wasm-startup-benchmark.csv) were taken at SYD on 2027-01-01.
The Worker already receives a compiled Wasm module. In five separate local Node
processes, instantiation and setup took about 0.2 ms and the first 1000 px JPEG
took about 65 ms. Growing linear memory to 16 MiB in advance left that first
resize around 65 ms, so production still grows memory on demand.

Temporary build ebd6fd30 compared fresh instances with instances that processed
a 160 px JPEG first. Fourteen alternating rounds used the same 3.4 MB public input
and POST route. All 28 quality 85 outputs at 1000 px were byte-identical.
Median request time was 139.8 ms fresh and 127.2 ms primed. Primed won 8/14 pairs.
The separate 160 px request had a 78 ms median including network and original loading.
A new instance can share compiled code with prior requests. These are not forced
isolate restarts. Blank CPU and wall times indicate missing traces.

Build 46146c80 removed the trial controls. After a preview or default demo request
prefetches a public original, the Worker performs one background 160 px JPEG resize
if the engine is still unused. It uses the existing input, allocates Blood's
working memory through its normal allocator and discards the JPEG. The test sample
used 9.19 MiB after priming and 15.31 MiB after a 1000 px resize, the same final
size as fresh. This costs CPU even if the visitor never requests a custom size.
The first preview invocation recorded 90 ms CPU including background work.

For each deployment we fetched the WebP preview then five uncached quality 88 JPEGs
(1000–1004 px before, 1005–1009 after). The first fell from 275 to 222 ms.
The five-request median fell from 224 to 165 ms. Four engines reported COLD
before and none after. Original source, network and isolate routing varied, so
this small sample does not establish a repeatable cold-isolate speedup. A direct
request with no preceding preview can still pay the full first-execution cost.

## Warm resizes with a fresh output

[Production timings](warm-resize-benchmark.csv) compare the Sydney edge on
46146c80 (speedbase) and 98ff5786 (speednew). The earlier 165.212 ms example
in the startup CSV was size 1007. Its first byte took 155.036 ms and the body
10.176 ms. Cloudflare counted 90 ms CPU and 101 ms wall, including the 4 ms
result lookup and possible background work. The remaining difference between
first byte and wall time is roughly 54 ms. This is not a measurement of network
latency alone. The 41 ms local benchmark ran on different hardware.

The new Worker keeps one reduced progressive JPEG in up to 4 MiB of scratch
space for the public samples. Reuse requires the same immutable source object,
complete planes, matching reduction and the same progressive refinement policy.
The Worker still filters and encodes each new size. A change of original or
incompatible reduction can require another decode. Uploads do not use this cache.
A Decode cache HIT and Result cache MISS mean a new output used existing samples.
A result HIT skips the operation entirely and has no decode header.

The first two runs requested sample 1 at quality 88, from 1010 through 1058 px
before and 1011 through 1059 px after, stepping by two to get fresh outputs.
All results missed. The following numbers exclude two cold engines before and
one after. All timings are milliseconds. Traces covered 10 warm requests per
run. Blank trace fields mean missing telemetry.

| Metric | Before | After |
| --- | ---: | ---: |
| Warm requests under 100 ms | 0/23 | 24/24 |
| Median total | 178.42 | 74.35 |
| p90 total | 215.22 | 81.96 |
| Median first byte | 158.14 | 55.63 |
| Median download | 16.54 | 16.46 |
| Median CPU | 105 | 12 |
| Median Worker wall | 125.5 | 21 |
| Median Wasm memory in MiB | 15.5 | 21.5 |

The speedpaired run used quality 87 and alternated pairs from 981–1000 px
and 1005–1024 px on the same connection. This crosses a refinement threshold
and forces the first of each pair to decode again. Among warm engines, 19/20
decode hits finished under 100 ms (median 67.39 ms) versus 0/19 full decodes
(median 112.33 ms). The remaining cold request took 326.72 ms. All 90 response
bodies matched the previous Wasm engine byte for byte at their respective settings.
These are sequential measurements from one location, not a global latency bound.

## Full progressive JPEG decode on production

[Request measurements](full-decode-benchmark.csv) compare 98ff5786 with 2e9a21c4
at BNE (Brisbane). Each run made 25 sequential GETs over one connection for
`/img/1.jpg?size=N&quality=88&crop=0,0,1,1&format=jpeg&demo=1`. The full-frame
crop takes the ordinary thumbnail path in images.mjs, bypassing decoded planes
entirely. Every result missed and all 75 JPEGs matched the previous engine's
uncropped output byte for byte. The compressed original can still come from memory.
Full decode here means running the existing JPEG decoder on every resize, including
its usual reduced transform for thumbnails. No changes to quality or scan selection.

| Warm engine metric | Before | After | Repeat |
| --- | ---: | ---: | ---: |
| Sizes in pixels, step 2 | 1010–1058 | 1011–1059 | 1060–1108 |
| Warm requests | 24 | 23 | 24 |
| Under 100 ms | 0 | 13 | 12 |
| Median total (ms) | 118.58 | 96.30 | 100.38 |
| p90 total (ms) | 152.28 | 142.05 | 118.44 |
| Median time to first byte (ms) | 108.43 | 88.03 | 91.90 |
| Median download (ms) | 10.85 | 6.86 | 9.38 |
| Warm traces captured | 11 | 10 | 11 |
| Median Worker CPU (ms) | 80 | 54 | 59 |
| Median Worker wall (ms) | 91 | 64 | 71 |

All warm requests count, including connection setup when the first engine was
warm. Cold engine rows remain in the CSV. Blank CPU and wall fields mean the
trace was unavailable. The two post-deploy sets together reached 99.71 ms median
and 137.59 ms p90. Sequential runs can experience different network conditions
and CPU speeds. The repeat used larger outputs, so the first two sets are the
closest comparison. This does not establish a global latency guarantee.

The decoder now uses lookup tables for short codes in large progressive scans,
handles common interleaved 4:2:0 DC scans directly, and specialises the 2×2
inverse transform. The tables are built from the current image and discarded
after the scan. No decoded data from a prior request is needed.

## Full-decode p90 on the Brisbane edge

[All 180 production requests](p90-benchmark.csv) compare 2e9a21c4 with af40f4cc.
Each run used one new curl connection and 60 sequential requests to
`/img/1.jpg?size=N&quality=Q&crop=0,0,1,1&format=jpeg&demo=1`. This full-frame
crop selects the ordinary decoder without decoded-plane reuse. The source was
the same 3.4 MB progressive JPEG throughout. The compressed original remained
eligible for memory and edge hits. Every result missed. Every output matched
the previous engine byte for byte at the corresponding size and quality.

| Warm engine measurements | Before | After | Repeat |
| --- | ---: | ---: | ---: |
| Longest side, step 2 px | 940–1058 | 941–1059 | 940–1058 |
| JPEG quality | 89 | 89 | 90 |
| Under 100 ms | 41/60 | 58/59 | 58/59 |
| Median total (ms) | 96.91 | 65.84 | 70.54 |
| p90 total (ms) | 109.48 | 80.47 | 87.57 |
| p95 total (ms) | 113.99 | 86.02 | 97.83 |
| Median CPU (ms) | 55.5 | 29 | 32 |
| Median Worker wall (ms) | 69 | 36 | 40 |
| Warm traces captured | 14 | 10 | 10 |

Percentiles use nearest rank. Sizes and then quality changed to ensure fresh
outputs. Wall time includes background work. Blank trace cells are unavailable
measurements. No connection setup times were removed. Combined after deployment,
116/118 warm requests completed under 100 ms with p90 83.60 ms. Including both
cold engines (194 and 227 ms), 116/120 finished under 100 ms with p90 84.05 ms.
These sequential measurements cover one edge and one sample. Network variance
and Worker placement also affect the difference between runs.

The decoder processes adjacent reduced blocks in parallel and reads multiple
short JPEG codes per lookup. Long codes, leftover blocks and unsupported layouts
retain the general path. The compressed input is decoded anew on each request.

## Worker CPU and delivery on 1 January 2027

[Request timings](cpu-delivery.csv) use milliseconds and nearest-rank p90.
All requests used curl and the same public progressive JPEG at
`/img/1.jpg?size=N&quality=Q&crop=0,0,1,1&format=jpeg&demo=1`.
The full-frame crop excludes saved planes. The compressed original may be
reused. Each batch used a fresh connection with sequential transfers.

| Full decodes | Before | Separate response bodies | Restored, paired |
| --- | ---: | ---: | ---: |
| Version | 2808b81e | 4f697019 | 2808b81e |
| Edge | BNE | BNE and SYD | SYD |
| Below 100 ms | 216/224 | 105/224 | 101/120 |
| Median total | 70.3 | 101.6 | 84.2 |
| p90 total | 83.7 | 123.9 | 107.2 |
| Warm-only p90 | 82.6 | 121.8 | 104.1 |
| Traced requests | 24 | 36 | 19 |
| Median CPU | 38 | 50 | 30 |
| Median Worker wall | 47 | 61.5 | 38 |
| Median TCP RTT | 16 | 18.5 | 29 |

Before and after used 884–939 and 1060–1115 px at qualities 89 and 90.
The experiment replaced the cloned cache stream with a second response
built from the same bytes. It used enlarge=1 for fresh keys. All 448
results missed and matched local Wasm. The experiment was rolled back.
Placement and delivery varied, so the difference cannot be attributed
to the code alone. The replay labelled control saw 224 hits with p90
134.7 ms. The control2 replay switched to Sydney and only 56 of 224 hit.
Neither replay enters the table.

For a closer comparison, the restored run used four batches at quality
91 with enlarge=1. Batch i started at 939+i px, stepping by four through
1059 px. Six new URLs were followed by the same six in order, five times
per batch. The first 120 distinct results all missed and all 120 repeats
hit. All 240 matched fresh local output. The paired median difference
was 32.4 ms. Hits included the cache lookup, Worker and transfer, with a
51.7 ms median and 63.4 ms p90. Miss p90 by batch was 97.0, 111.5,
92.1 and 103.7 ms.

Of 19 misses taking at least 100 ms, nine had traces, including all
three cold engines. Their median CPU was 42 ms and TCP RTT was 28 ms.
Ten of 101 faster misses had traces, with medians of 28 and 29.5 ms.
Across all slow versus fast misses, median first byte was 94.1 versus
67.8 ms, download 19.4 versus 15.3 ms, and lookup 4 versus 3 ms.
Traces were joined by Ray ID before omitting identifiers. Blank fields
mean no sample. Wall time can include background work. CPU, TCP RTT
and elapsed times overlap and cannot be added to obtain the total.
