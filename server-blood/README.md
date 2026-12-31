# Micrograph image server in Blood

An experiment: one program, all in Blood, with no C or OpenSSL, that resizes images from a folder or an S3 bucket by address.

**Do not put it on the internet by itself.** Blood calls its TLS and cryptography early pre-alpha and unaudited, and this server uses both, also for signed addresses. Use the [Node server](../packages/server-node/README.md) for anything that matters.

## Build and run

On Linux with [the pinned Blood compiler](../workspace.blood) and Node, from the repository root:

```sh
sh server-blood/build.sh
out/micrograph-server-blood --public --root ./images
curl 'http://127.0.0.1:8080/img/photo.jpg?width=800&format=webp' -o small.webp
```

For signed addresses, set `SIGNING_KEY` to at least 32 bytes and leave out `--public`. `signedUrls` from `@micrograph/core/sign` makes them. For HTTPS, add `--tls-cert chain.pem --tls-key key.pem`. `--help` lists the rest.

### S3 and R2

```sh
export AWS_ACCESS_KEY_ID=... AWS_SECRET_ACCESS_KEY=...
out/micrograph-server-blood --public --s3-bucket images --s3-region us-east-1
out/micrograph-server-blood --public --s3-bucket images --s3-region auto --s3-endpoint https://ACCOUNT_ID.r2.cloudflarestorage.com
```

`--s3-prefix` serves only names that start with it, and `--s3-path-style` puts the bucket in the path. The key needs only to read objects. For a store with a private certificate, set `SSL_CERT_FILE` to it.

## How it works

One thread talks to clients. It hands each image request to a pool of workers, which check the signature, read the original and resize it. A request that waits 10 seconds for a worker gets 503. The engine is called directly, so a finished image is never copied out of a shared library.

The server workspace includes network and TLS dependencies. The build copies the engine into that workspace so the standalone engine stays dependency-free.

## Limits

- No disk cache.
- S3 credentials come only from `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` and `AWS_SESSION_TOKEN`, read once at the start. Profiles and roles are not looked up, so temporary credentials stop working when they expire.
- Redirects from S3 are not followed, so `--s3-region` must be the bucket's own. A worker waits while its original downloads, for 15 seconds at most.
- S3 reading was tested with a signature-checking server on the same computer, not with live S3 or R2.
- HTTPS is TLS 1.3 and HTTP/1.1 only. The certificate is read once, so restart the server to renew it. Prefer an ECDSA certificate: handshakes with an RSA one take much more processor time, all on the network thread.
- `--max-age` is in seconds, and `--host` takes an IPv4 address.
- Addresses with an escaped slash (`%2F`) get 400.
- The image folder must be trusted: someone who can swap its folders for links while a request runs could reach other files.
- A trap in Blood code, such as an unexpected overflow, ends the whole program. Run it under something that restarts it.

## Test

```sh
node server-blood/check.mjs
```

This needs Node and `openssl`. It checks images against the Wasm engine, and options, signatures, files, HTTPS, reading from an S3 store and shutdown.
