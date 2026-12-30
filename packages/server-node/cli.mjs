#!/usr/bin/env node
import { readFile } from 'node:fs/promises';
import http from 'node:http';
import https from 'node:https';
import { parseArgs } from 'node:util';
import { createImageServer } from './index.mjs';

const HELP = `Usage: micrograph-server (--root <folder> | --s3-bucket <name>) [options]

Set SIGNING_KEY to at least 32 random bytes, so that only addresses signed with it work, or pass --public.

  --root <folder>        Images in a folder
  --s3-bucket <name>     Images in an S3 or R2 bucket
  --s3-region <name>     The bucket's region, 'auto' for R2. Default AWS_REGION
  --s3-endpoint <url>    For a store other than Amazon's
  --s3-prefix <prefix>   Where names start in the bucket, such as originals/
  --s3-path-style        Put the bucket in the path, as MinIO needs
  --public               Let anyone ask for any size
  --cache <folder>       Keep results in this folder, which must be outside --root
  --cache-size <MB>      How much to keep. Default 1024
  --widths <list>        The only sizes to make, such as 400,800,1600
  --max-age <seconds>    How long browsers keep a result. Default 86400
  --path <path>          Where addresses start. Default /img
  --threads <number>     How many images to resize at once. Default one for each core
  --engine <name>        native, wasm or auto, which is native where that works. Default auto
  --host <address>       Default 127.0.0.1. Use 0.0.0.0 in a container
  --port <number>        Default PORT, or 8080
  --tls-cert <file>      Serve HTTPS with this certificate chain
  --tls-key <file>       and this private key`;

const text = { type: 'string' }, flag = { type: 'boolean' };

try {
  await main();
} catch (error) {
  console.error(error.message);
  process.exit(1);
}

async function main() {
  const { values: args } = parseArgs({ options: {
    root: text, 's3-bucket': text, 's3-region': text, 's3-endpoint': text, 's3-prefix': text, 's3-path-style': flag,
    public: flag, cache: text, 'cache-size': text, widths: text, 'max-age': text, path: text, threads: text, engine: text,
    host: text, port: text, 'tls-cert': text, 'tls-key': text, help: flag,
  } });
  if (args.help) return console.log(HELP);
  if (!args.root === !args['s3-bucket']) throw new Error('Pass either --root or --s3-bucket. See --help.');
  if (!args['s3-bucket'] && Object.keys(args).some(name => name.startsWith('s3-'))) throw new Error('The --s3 options need --s3-bucket.');
  if (!args['tls-cert'] !== !args['tls-key']) throw new Error('Pass both --tls-cert and --tls-key.');
  const signingKey = process.env.SIGNING_KEY;
  if (!signingKey === !args.public) throw new Error('Set SIGNING_KEY, or pass --public to let anyone ask for any size. Not both.');

  const megabytes = number('cache-size');
  const images = await createImageServer({
    root: args.root,
    s3: args['s3-bucket'] && {
      bucket: args['s3-bucket'], region: args['s3-region'], endpoint: args['s3-endpoint'],
      prefix: args['s3-prefix'], pathStyle: args['s3-path-style'],
    },
    signingKey, public: args.public, path: args.path, cache: args.cache,
    maxCacheBytes: megabytes && megabytes * 2 ** 20,
    widths: args.widths?.split(',').map(Number), maxAge: number('max-age'), threads: number('threads'), engine: args.engine,
    onError: error => console.error(`${new Date().toISOString()} ${error.name}: ${error.message}`),
  });

  const settings = { headersTimeout: 5_000, requestTimeout: 10_000, keepAliveTimeout: 60_000, maxHeaderSize: 16 * 2 ** 10 };
  const tls = args['tls-cert'] && { cert: await readFile(args['tls-cert']), key: await readFile(args['tls-key']) };
  const server = tls ? https.createServer({ ...settings, ...tls }, images.handler) : http.createServer(settings, images.handler);
  server.setTimeout(60_000); // for a client that stops reading

  const host = args.host ?? '127.0.0.1';
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(number('port') ?? Number(process.env.PORT || 8080), host, resolve);
  });
  const { address, port, family } = server.address();
  console.log(`Serving images on ${tls ? 'https' : 'http'}://${family === 'IPv6' ? `[${address}]` : address}:${port}${args.path ?? '/img'} with the ${images.engine} engine`);
  if (images.nativeError) console.log(`Not native, because ${images.nativeError.message}`);

  let stopping = false;
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.on(signal, () => {
      if (stopping) process.exit(1);
      stopping = true;
      setTimeout(() => process.exit(1), 30_000).unref();
      server.close(async () => {
        await images.close();
        process.exit();
      });
    });
  }

  function number(name) {
    if (args[name] === undefined) return;
    if (!/^\d+$/.test(args[name])) throw new Error(`--${name} must be a whole number`);
    return Number(args[name]);
  }
}
