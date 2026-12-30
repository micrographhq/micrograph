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

Select Cloudflare and pick a sample to measure fresh processing. Select CDN with the same
settings to request that public R2 variant via /img/. Use Request again after the cache write
finishes. A hit skips the engine and original lookup. Locations share results through Workers Cache.
The demo query bypasses browser storage while sharing the ordinary result cache. Private files
and browser-only samples cannot be sent through CDN mode. Use the custom domain for cache tests.
