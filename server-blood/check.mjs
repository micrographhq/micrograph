// Checks out/micrograph-server-blood over real sockets: HTTP and HTTPS, signatures, options, files and pictures.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { createHash, createHmac } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { load } from '../micrograph.mjs';
import { signedUrls } from '../responsive/sign.mjs';

const KEY = '0123456789abcdef0123456789abcdef';
const work = mkdtempSync(join(tmpdir(), 'micrograph-blood-'));
const root = join(work, 'images');
const running = [];
const stores = [];
let port = 18080 + (process.pid % 1000) * 8;

async function start(binary, args, key, origin = ['--root', root], env = {}) {
  const p = port++;
  const child = spawn(binary, [...args, ...origin, '--port', String(p)], { env: { PATH: process.env.PATH, ...(key && { SIGNING_KEY: key }), ...env } });
  const server = { child, port: p, log: '', ended: new Promise((done) => child.on('exit', (code, signal) => done(code ?? signal))) };
  child.stderr.on('data', (data) => { server.log += data; });
  running.push(server);
  for (let i = 0; i < 100; i++) {
    const open = await new Promise((done) => {
      const socket = connect(p, '127.0.0.1', () => { socket.destroy(); done(true); }).on('error', () => done(false));
    });
    if (open) return server;
    await new Promise((done) => setTimeout(done, 50));
  }
  throw new Error('did not start: ' + server.log);
}

function get(server, path, { method = 'GET', headers = {}, ca } = {}) {
  return new Promise((done, fail) => {
    const options = { host: '127.0.0.1', port: server.port, path, method, headers, ...(ca && { ca, servername: 'localhost' }) };
    (ca ? https : http).request(options, (response) => {
      const parts = [];
      response.on('data', (part) => parts.push(part)).on('error', fail);
      response.on('end', () => done({ status: response.statusCode, headers: response.headers, body: Buffer.concat(parts) }));
    }).on('error', fail).end();
  });
}

// A bucket called `pictures` that checks every signature itself, from Amazon's description of Signature Version 4.
const SECRET = 'test-only-secret', TOKEN = 'test-session';
const hash = (text) => createHash('sha256').update(text).digest('hex');
const mac = (secret, text) => createHmac('sha256', secret).update(text).digest();
function signedRight(request) {
  const match = /^AWS4-HMAC-SHA256 Credential=example\/(\d{8})\/auto\/s3\/aws4_request, SignedHeaders=([a-z0-9;-]+), Signature=([0-9a-f]{64})$/.exec(request.headers.authorization);
  if (!match || request.headers['x-amz-security-token'] !== TOKEN) return false;
  const [, day, names, signature] = match, time = request.headers['x-amz-date'];
  if (!['host', 'x-amz-content-sha256', 'x-amz-date', 'x-amz-security-token'].every((name) => names.split(';').includes(name))) return false;
  if (!time.startsWith(day) || Math.abs(Date.now() - Date.parse(time.replace(/(....)(..)(..)T(..)(..)(..)Z/, '$1-$2-$3T$4:$5:$6Z'))) > 60_000) return false;
  const [path, query = ''] = request.url.split('?');
  const canonical = [request.method, path, query, ...names.split(';').map((name) => `${name}:${request.headers[name]}`), '', names, request.headers['x-amz-content-sha256']].join('\n');
  const key = [day, 'auto', 's3', 'aws4_request'].reduce(mac, 'AWS4' + SECRET);
  return mac(key, ['AWS4-HMAC-SHA256', time, `${day}/auto/s3/aws4_request`, hash(canonical)].join('\n')).toString('hex') === signature;
}
const store = { calls: 0, unsigned: 0, failures: 0 };
function bucket(request, response) {
  store.calls++;
  if (!signedRight(request)) { store.unsigned++; response.writeHead(403).end(); return; }
  const key = decodeURIComponent(request.url.split('?')[0]).replace('/pictures/originals/', '');
  if (key === 'denied.jpg') response.writeHead(403).end('private details');
  else if (key === 'moved.jpg') response.writeHead(307, { location: '/pictures/originals/glasses.jpg' }).end();
  else if (key === 'broken.jpg') response.writeHead(500).end();
  else if (key === 'flaky.jpg' && store.failures++ % 2 === 0) response.writeHead(503).end();
  else if (key === 'dropped.jpg') { response.writeHead(200, { 'content-length': 5000 }); response.write('half'); setTimeout(() => response.destroy(), 20); }
  else if (key === 'large.jpg') response.writeHead(200, { 'content-length': (25 << 20) + 1 }).flushHeaders();
  else if (key === 'endless.jpg') { response.writeHead(200); const more = () => { while (!response.destroyed && response.write(Buffer.alloc(1 << 20))); }; response.on('drain', more); more(); }
  else {
    const base = resolve(root) + sep;
    const file = resolve(root, key === 'flaky.jpg' ? 'glasses.jpg' : key);
    if (!file.startsWith(base)) { response.writeHead(403).end(); return; }
    if (existsSync(file)) response.writeHead(200).end(readFileSync(file)); else response.writeHead(404).end();
  }
}

try {
  mkdirSync(join(root, 'odd'), { recursive: true });
  const fixtures = ['scans-progressive.jpg', 'interlaced.gif', 'turn6.webp', 'coded.jpg'];
  for (const name of fixtures) copyFileSync(join('test/fixtures', name), join(root, name));
  copyFileSync('worker/public/examples/glasses.jpg', join(root, 'glasses.jpg'));
  copyFileSync('test/fixtures/coded.jpg', join(root, 'odd', 'tea & 咖啡.jpg'));
  writeFileSync(join(root, 'notes.txt'), 'not an image');
  writeFileSync(join(root, 'empty.jpg'), '');
  writeFileSync(join(root, 'cut.jpg'), readFileSync(join(root, 'glasses.jpg')).subarray(0, 700));
  writeFileSync(join(root, 'large.jpg'), Buffer.alloc((25 << 20) + 1));
  copyFileSync('test/fixtures/coded.jpg', join(work, 'secret.jpg'));
  symlinkSync(join(work, 'secret.jpg'), join(root, 'out.jpg'));
  symlinkSync('glasses.jpg', join(root, 'in.jpg'));
  execFileSync('mkfifo', [join(root, 'pipe.jpg')]);

  const blood = await start('out/micrograph-server-blood', ['--public']);
  const engine = await load(readFileSync('micrograph.wasm'));
  let checks = 0;

  async function check(path, status, options) {
    const answer = await get(blood, path, options);
    assert.equal(answer.status, status, path);
    assert.equal(answer.headers['x-content-type-options'], 'nosniff', path);
    const { searchParams } = new URL(path, 'http://localhost');
    const kept = searchParams.has('v') ? 'public, max-age=31536000, immutable' : 'public, max-age=86400';
    assert.equal(answer.headers['cache-control'], status === 200 ? kept : 'no-store', path);
    if (status === 200) {
      const format = searchParams.get('format') ?? 'jpeg';
      assert.equal(answer.headers.vary, format === 'auto' ? 'Accept' : undefined, path);
      if (format !== 'auto') assert.equal(answer.headers['content-type'], 'image/' + format, path);
      if (options?.method !== 'HEAD') assert.equal(Number(answer.headers['content-length']), answer.body.length, path);
    }
    if (status === 405) assert.equal(answer.headers.allow, 'GET, HEAD', path);
    checks++;
    return answer;
  }

  for (const name of [...fixtures, 'glasses.jpg']) {
    for (const format of ['jpeg', 'webp', 'png']) {
      const { body } = await check(`/img/${name}?size=320&format=${format}`, 200);
      assert.ok(body.equals(engine.thumbnail(readFileSync(join(root, name)), { size: 320, format })), name + ' as ' + format);
    }
  }

  const accepted = ['', 'width=300', 'height=200', 'width=300&height=200', 'width=300&height=200&fit=inside', 'width=300&height=200&fit=cover',
    'width=300&height=200&position=smart', 'width=300&height=200&position=top-left', 'width=300&height=200&position=bottom',
    'width=300&height=200&position=0.25,0.8', 'width=1&height=99999', 'width=-5', 'size=99999999999999999999', 'size=-99999999999999999999',
    'size=%2B300', 'quality=0', 'quality=101&size=200', 'quality=35&size=200', 'size=400&dpr=2', 'width=1500&dpr=4', 'size=101&dpr=1.5', 'dpr=0&size=200',
    'width=2000&height=1500&position=smart', 'size=200&v=one+two', 'format=auto&size=200', '&size=200', 'size=200&',
    'crop=0,0,1,1&enlarge=0', 'crop=0.2,0.1,0.4,0.4&size=200&enlarge=true'];
  for (const query of accepted) await check('/img/glasses.jpg?' + query, 200);
  const refused = ['size=', 'size=1.5', 'size=a', 'size=200&size=200', 'size=200&width=200', 'color=red', 'format=gif', 'fit=cover', 'fit=fill', 'position=top',
    'width=300&height=200&position=2,0', 'width=300&height=200&position=middle', 'width=300&height=200&fit=inside&position=top',
    'dpr=NaN', 'dpr=Inf', 'dpr=1e999', 'dpr=x', 'v=', 's=abc',
    'crop=0,0,1', 'crop=0,0,1,1,1', 'crop=0.7,0,0.4,1', 'crop=-0.1,0,0.5,1', 'crop=0,0,0,1', 'crop=0,0,x,1', 'width=300&height=200&crop=0,0,1,1&position=smart', 'enlarge=yes'];
  for (const query of refused) await check('/img/glasses.jpg?' + query, 400);

  const crop = { left: 0.2, top: 0.1, width: 0.4, height: 0.4 };
  const part = await check('/img/scans-progressive.jpg?crop=0.2,0.1,0.4,0.4&width=400&height=400&enlarge=1', 200);
  assert.ok(part.body.equals(engine.thumbnail(readFileSync(join(root, 'scans-progressive.jpg')), { crop, width: 400, height: 400, enlarge: true })));

  // Blood's HTTP package refuses some of these itself, with 400.
  for (const path of ['/img/glasses.jpg?size=%zz', '/img/glasses.jpg%00', '/img/../secret.jpg', '/img/%2e%2e/secret.jpg', '/img/%2e%2e%2fsecret.jpg', '/img/..%5csecret.jpg',
    '/img/odd/%2e%2e/%2e%2e/secret.jpg', '/img//glasses.jpg', '/img/odd%2ftea.jpg', '/img/./glasses.jpg']) {
    const { status } = await get(blood, path);
    assert.ok(status === 400 || status === 404, path + ' gave ' + status);
    checks++;
  }

  for (const [accept, format] of [['image/webp', 'webp'], ['image/avif, IMAGE/WEBP;q=0.8, */*', 'webp'], ['image/webp;q=0', 'jpeg'], ['image/webp; q=0.0, */*', 'jpeg'], ['*/*', 'jpeg'], ['image/webp;q=bad', 'jpeg']]) {
    const { headers } = await check('/img/glasses.jpg?size=200&format=auto', 200, { headers: { accept } });
    assert.equal(headers['content-type'], 'image/' + format, accept);
  }
  // Conditions and ranges are for the original, so they must not change the answer.
  await check('/img/glasses.jpg?size=200', 200, { headers: { range: 'bytes=0-9', 'if-none-match': '*' } });

  await check('/img/odd/tea%20%26%20%E5%92%96%E5%95%A1.jpg?size=200', 200);
  await check('/img/in.jpg?size=200', 200);
  for (const path of ['/', '/img', '/img/', '/img/odd', '/img/none.jpg', '/img/out.jpg', '/img/pipe.jpg', '/img/glasses.jpg/']) await check(path, 404);
  for (const name of ['notes.txt', 'empty.jpg', 'cut.jpg']) await check('/img/' + name, 422);
  await check('/img/large.jpg', 413);
  for (const method of ['POST', 'DELETE']) await check('/img/glasses.jpg', 405, { method });
  const head = await check('/img/glasses.jpg?size=200', 200, { method: 'HEAD' });
  assert.equal(head.body.length, 0);

  // Signatures, over HTTPS with a certificate made here.
  execFileSync('openssl', ['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:P-256', '-nodes', '-days', '2', '-subj', '/CN=localhost',
    '-addext', 'subjectAltName=DNS:localhost', '-addext', 'basicConstraints=critical,CA:FALSE', '-keyout', join(work, 'key.pem'), '-out', join(work, 'cert.pem')], { stdio: 'pipe' });
  const ca = readFileSync(join(work, 'cert.pem'));
  const secure = await start('out/micrograph-server-blood', ['--tls-cert', join(work, 'cert.pem'), '--tls-key', join(work, 'key.pem')], KEY);
  const sign = signedUrls({ endpoint: 'https://localhost/img', signingKey: KEY });
  const signed = (options) => sign(options).slice('https://localhost'.length);
  const path = signed({ src: 'odd/tea & 咖啡.jpg', width: 320, height: 180, position: 'top-left', format: 'webp' });
  const plain = await get(blood, path.split('&s=')[0]);
  const good = await get(secure, path, { ca });
  assert.equal(good.status, 200, path);
  assert.ok(good.body.equals(plain.body));
  for (const bad of [path.split('&s=')[0], path + 'x', path + '&v=1', path.replace('320', '321'), path.replace('tea', 'coffee'),
    path.slice(0, -1) + (path.endsWith('A') ? 'B' : 'A'), '/img/glasses.jpg', '/img/glasses.jpg?s=' + 'A'.repeat(43)]) {
    assert.equal((await get(secure, bad, { ca })).status, 403, bad);
    checks++;
  }
  const many = await Promise.all(Array.from({ length: 40 }, () => get(secure, signed({ src: 'glasses.jpg', width: 900 }), { ca })));
  assert.ok(many.every((answer) => answer.status === 200 && answer.body.equals(many[0].body)));

  // Refuses to start without a clear choice about signing.
  for (const [args, key] of [[[], undefined], [[], 'short'], [['--public'], KEY]]) {
    const child = spawn('out/micrograph-server-blood', ['--root', root, '--port', String(port++), ...args], { env: key ? { SIGNING_KEY: key } : {} });
    assert.equal(await new Promise((done) => child.on('exit', done)), 2);
  }
  // The same from a bucket, over HTTP and then HTTPS.
  const credentials = { AWS_ACCESS_KEY_ID: 'example', AWS_SECRET_ACCESS_KEY: SECRET, AWS_SESSION_TOKEN: TOKEN };
  const s3 = (endpoint) => ['--s3-bucket', 'pictures', '--s3-region', 'auto', '--s3-prefix', 'originals/', '--s3-path-style', '--s3-endpoint', endpoint];
  const listen = async (server) => { await new Promise((done) => server.listen(0, '127.0.0.1', done)); stores.push(server); return server.address().port; };
  const plainStore = await listen(http.createServer(bucket));
  const cloud = await start('out/micrograph-server-blood', ['--public'], null, s3('http://127.0.0.1:' + plainStore), credentials);
  for (const [path, status, tries] of [['/img/glasses.jpg?size=300&format=webp', 200, 1], ['/img/odd/tea%20%26%20%E5%92%96%E5%95%A1.jpg?size=200', 200, 1], ['/img/flaky.jpg?size=300', 200, 2],
    ['/img/none.jpg', 404, 1], ['/img/denied.jpg', 502, 1], ['/img/moved.jpg', 502, 1], ['/img/broken.jpg', 502, 2], ['/img/dropped.jpg', 502], ['/img/large.jpg', 413, 1], ['/img/endless.jpg', 413, 1],
    ['/img/notes.txt', 422, 1], ['/img/empty.jpg', 422, 1], ['/img/glasses.jpg?size=x', 400, 0], ['/img/%2e%2e/secret.jpg', null, 0]]) {
    const before = store.calls;
    const answer = await get(cloud, path);
    if (status) assert.equal(answer.status, status, 'S3: ' + path); else assert.ok(answer.status === 400 || answer.status === 404);
    if (tries !== undefined) assert.equal(store.calls - before, tries, 'requests to the store for ' + path);
    assert.ok(!answer.body.includes('private'));
    if (status === 200) assert.ok(answer.body.equals((await get(blood, path.replace('flaky', 'glasses'))).body), path);
    checks++;
  }
  const secureStore = await listen(https.createServer({ cert: ca, key: readFileSync(join(work, 'key.pem')) }, bucket));
  const overTls = await start('out/micrograph-server-blood', ['--public'], null, s3('https://localhost:' + secureStore), { ...credentials, SSL_CERT_FILE: join(work, 'cert.pem') });
  const fetched = await Promise.all(Array.from({ length: 20 }, () => get(overTls, '/img/glasses.jpg?size=300')));
  for (const { status, body } of fetched) assert.ok(status === 200 && body.equals(fetched[0].body), 'S3 over HTTPS gave ' + status);
  const distrustful = await start('out/micrograph-server-blood', ['--public'], null, s3('https://localhost:' + secureStore), credentials);
  assert.equal((await get(distrustful, '/img/glasses.jpg')).status, 502, 'an unknown certificate');
  assert.equal(store.unsigned, 0);
  checks += 3;

  // A stop signal lets a request that has started finish.
  const last = get(blood, '/img/glasses.jpg?size=2000&format=png');
  await new Promise((done) => setTimeout(done, 30));
  blood.child.kill('SIGTERM');
  assert.equal((await last).status, 200);
  assert.equal(await blood.ended, 0, blood.log);
  console.log(`${checks} answers are right`);
} finally {
  for (const { child } of running) child.kill('SIGKILL');
  for (const server of stores) { server.close(); server.closeAllConnections(); }
  rmSync(work, { recursive: true, force: true });
}
