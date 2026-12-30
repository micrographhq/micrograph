const menu = [['/', 'Demo'], ['/compare/', 'Compare'], ['/docs/', 'Docs']];

const homeJsonLd = JSON.stringify([
  {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name: 'Micrograph',
    url: 'https://micrograph.dev',
    description: 'Fast, low-memory JPEG, WebP and PNG thumbnails from JPEG, WebP, PNG and GIF as one WebAssembly file, written in Blood.',
  },
  {
    '@context': 'https://schema.org',
    '@type': 'SoftwareApplication',
    name: 'Micrograph',
    applicationCategory: 'DeveloperApplication',
    operatingSystem: 'Node.js, Browser, Cloudflare Workers, Linux',
    url: 'https://micrograph.dev',
    downloadUrl: 'https://www.npmjs.com/package/@micrograph/core',
    softwareVersion: '0.7.1',
    license: 'https://opensource.org/licenses/MIT',
    offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
    description: 'The native build is 5x faster than Sharp with MozJPEG and uses 85% less memory, at the same quality. Fast, low-memory JPEG, WebP and PNG thumbnails from JPEG, WebP, PNG and GIF as one WebAssembly file, written in Blood.',
  },
]);

// What every page shares: the look and the menu. `here` is the page's address,
// and `css` and `body` are its own.
export const shell = ({ nonce, here, title, css, body }) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1"><meta name="color-scheme" content="dark">
<title>${title}</title>
<meta name="description" content="Fast, low-memory JPEG, WebP and PNG thumbnails from JPEG, WebP, PNG and GIF as one WebAssembly file, written in Blood. Runs in Node, browsers, Cloudflare Workers, React, Vue and Vite.">
<link rel="canonical" href="https://micrograph.dev${here}">
<link rel="alternate" type="text/plain" href="/llms.txt" title="LLM documentation index">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Micrograph">
<meta property="og:title" content="${title}">
<meta property="og:description" content="The native build is 5x faster than Sharp with MozJPEG and uses 85% less memory, at the same quality. JPEG, WebP, PNG and GIF thumbnails in one WebAssembly file, powered by Blood.">
<meta property="og:url" content="https://micrograph.dev${here}">
<meta property="og:image" content="https://micrograph.dev/og-2048.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="Micrograph: 5x faster than Sharp with 85% less memory, at the same quality, powered by Blood">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${title}">
<meta name="twitter:description" content="The native build is 5x faster than Sharp with MozJPEG and uses 85% less memory, at the same quality. JPEG, WebP, PNG and GIF thumbnails in one WebAssembly file, powered by Blood.">
<meta name="twitter:image" content="https://micrograph.dev/og-2048.png">
<meta name="theme-color" content="#090909">
<script type="application/ld+json" nonce="${nonce}">${homeJsonLd}</script>
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
${here === '/' ? `<script nonce="${nonce}">
// Preload in the worker that will resize the images, so it owns the only Wasm fetch.
try {
  if (!navigator.connection?.saveData && localStorage.getItem('warm') !== 'off') {
    const early = window.micrographWorker = new Worker('/local.js', { type: 'module' });
    early.onerror = () => {
      early.terminate();
      delete window.micrographWorker;
    };
  }
} catch {} // Storage or workers may be blocked.
</script>` : ''}
<link rel="preload" href="/fonts/GeistPixel-Square.woff2" as="font" type="font/woff2" crossorigin>
<style nonce="${nonce}">
@font-face{font-family:"Geist Pixel";src:url("/fonts/GeistPixel-Square.woff2") format("woff2");font-display:swap}
:root{
  color-scheme:dark;--body:Arial,sans-serif;--display:"Geist Pixel",monospace;
  --bg:#090909;--ink:#f5f1eb;--soft:#b9b7b4;--muted:#aaa5a3;--focus:white;
  --field:#101010;--line:#494644;--drop:#100e0eee;--drop-line:#75615f;
  --accent:#ff3546;--accent-hover:#ff6270;--on-accent:#090909;
  --picked:#1d1012;--hover:#211013;--shadow:3px 3px #9e1425;--rest:#77716e;
}
*{box-sizing:border-box}
[hidden]{display:none!important}
/* Fingers scroll the page but don't zoom it. iPhones ignore the viewport's limit when pinched, but follow this. */
html{background:#090909;touch-action:pan-x pan-y;text-size-adjust:100%;-webkit-text-size-adjust:100%}
body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.5 var(--body)}
::selection{background:var(--accent);color:white}
input,button,.drop{font:inherit;color:inherit;background:var(--field);border:1px solid var(--line);border-radius:0}
button,.drop{cursor:pointer;font:15px/1.25 var(--display)}
:focus-visible{outline:2px solid var(--focus);outline-offset:4px}
/* A hard pixel shadow echoes the type without shifting the layout. */
button:enabled:is(:hover,:focus-visible){background:var(--hover);border-color:var(--accent);box-shadow:var(--shadow)}
@media(prefers-reduced-motion:no-preference){
  button{transition:transform 120ms steps(2),box-shadow 120ms steps(2)}
  button:enabled:is(:hover,:focus-visible){transform:translate(-2px,-2px)}
  button:enabled:active{transform:none;box-shadow:none}
}
.quiet{padding:10px 0;color:var(--soft);font:15px/1.5 var(--display);text-decoration-color:var(--accent);text-decoration-thickness:2px;text-underline-offset:5px}
.quiet:hover{color:var(--ink)}
@keyframes page-in{from{opacity:0;filter:blur(18px)}to{opacity:1;filter:blur(0)}}
@media(prefers-reduced-motion:no-preference){
  main{animation:page-in 280ms ease-out;transition:opacity 160ms ease-in,filter 160ms ease-in}
  html.leaving main{opacity:0;filter:blur(18px)}
}
#menu{position:absolute;z-index:1;top:24px;left:0;right:0;width:max-content;height:44px;margin:auto;display:flex;align-items:center;gap:24px;font:15px/28px var(--display)}
/* Cells go dark as they drift behind the words. engine/cells sees to that. */
#menu a{position:relative;padding:0 2px 4px;color:var(--soft);text-decoration:none}
#menu a::before{content:"";position:absolute;inset:-8px -10px} /* room for a finger */
#menu a:hover,#menu [aria-current]{color:var(--ink)}
#menu .ext{display:inline-block;margin-left:5px;vertical-align:1px;opacity:.7;transition:transform 120ms steps(2),opacity 120ms ease}
#menu a:hover .ext{opacity:1;transform:translate(1px,-1px)}
@media(scripting:none){#menu [aria-current]{box-shadow:0 2px var(--accent)}}
/* With .live, cells.js or smear.js draws the edges of buttons and the lines under links as parts of a cell. */
/* Choices are words, with a line under the chosen one. */
fieldset{display:flex;justify-content:center;gap:22px;margin:18px 0 0;padding:0;border:0}
fieldset label{position:relative;padding:10px 4px;font:15px/1.5 var(--display);color:var(--muted);cursor:pointer}
fieldset label:hover{color:var(--ink)}
fieldset label:has(:checked){color:var(--ink);box-shadow:inset 0 -2px var(--accent)}
.live fieldset label:has(:checked){box-shadow:none}
fieldset label:has(:focus-visible){outline:2px solid var(--focus);outline-offset:2px}
fieldset input{position:absolute;inset:0;min-height:0;height:100%;margin:0;opacity:0;cursor:pointer}
.live .quiet{text-decoration:none}
${css}</style></head><body>
<nav id="menu" aria-label="Pages">${menu.map(([to, name]) => `<a href="${to}"${to === here ? ' aria-current="page"' : ''}>${name}</a>`).join('')}<a href="https://github.com/micrographhq/micrograph">GitHub<svg class="ext" viewBox="0 0 5 5" width="10" height="10" shape-rendering="crispEdges" aria-hidden="true"><path d="M1 0h4v4h-1V1H1zM3 1h1v1H3zM2 2h1v1H2zM1 3h1v1H1zM0 4h1v1H0z" fill="currentColor"/></svg></a></nav>
${body}<script nonce="${nonce}">addEventListener('pageshow',()=>document.documentElement.classList.remove('leaving'));if(!matchMedia('(prefers-reduced-motion: reduce)').matches)addEventListener('click',e=>{if(e.defaultPrevented||e.button||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return;const a=e.target.closest('a[href]');if(!a||a.target||a.hasAttribute('download'))return;const u=new URL(a.href,location.href);if(u.origin!==location.origin||u.pathname===location.pathname&&u.search===location.search)return;e.preventDefault();document.documentElement.classList.add('leaving');setTimeout(()=>{location.href=a.href},160)});</script></body></html>`;
