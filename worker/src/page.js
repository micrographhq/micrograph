import { shell } from './shell.js';

// Images in public/examples. prepare.mjs builds their WebP previews. The page shows a close-up from bubbles/,
// because a whole image is hard to make out at that size.
export const examples = [
  ['glasses', 'Woman in clear glasses, by Richard Jaimes'],
  ['redlight', 'Woman in fur coat under red light, by Freddie Addery'],
  ['lookout', 'Person in a ruin facing mountains, by Natalya Letunova'],
  ['railway', 'Railway track into a tunnel, by Florian Olivo'],
  ['pachinko', 'Red neon pachinko sign, by james chan'],
];

// Images in the IMAGES bucket on R2, shown when Cloudflare does the resizing. Their small copies come from /img/.
export const stored = [
  ['1', 'Lone tree on a misty hillside', '0.5,0.6'],
  ['2', 'Jetty under a neon sign that says Sweet escape', '0.5,0.5'],
  ['3', 'Neon signs over a street at night', '0.5,0.1'],
  ['4', 'Tunnel of purple neon triangles', '0.5,0.5'],
];

export function samplePaths(name, position) {
  const base = `/img/${name}.jpg?`;
  return [
    base + `width=224&height=224&position=${position}&format=jpeg`,
    base + 'width=160&height=120&format=webp',
    base + 'size=512&quality=80&format=jpeg',
  ];
}

const button = (name, title, bubble, preview) => `<button type="button" aria-pressed="false" data-name="${name}.jpg" data-preview="${preview}" title="${title}"><img src="${bubble}" loading="lazy" width="160" height="160" alt="${title}"></button>`;
const buttons = `<div class="near">
${examples.map(([name, title]) => button(name, title, `/examples/bubbles/${name}.jpg`, `/examples/${name}.webp`)).join('\n')}
</div>
<div class="far">
${stored.map(([name, title, position]) => {
  const [bubble, preview] = samplePaths(name, position);
  return button(name, title, bubble.replaceAll('&', '&amp;'), preview.replaceAll('&', '&amp;'));
}).join('\n')}
</div>`;

const css = `#top{position:relative;isolation:isolate;overflow:hidden;min-height:100svh;display:grid;place-items:center;padding:154px 7vw 96px;user-select:none}
#field{position:absolute;z-index:-1;inset:0;image-rendering:pixelated}
#panel{width:min(100%,352px);text-align:center;user-select:text}
.hint{font:12px/1.5 var(--display);letter-spacing:.06em;text-transform:uppercase;color:var(--muted)}
h1{margin:0;position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
p{margin:0;color:var(--soft)}
form{margin-top:10px}
label{display:block;font-weight:bold}
input,button{width:100%;min-height:44px;padding:10px}
#key{margin:8px 0;font-size:16px}#make{margin-bottom:20px}
/* The form is the inside of a cell. The image goes in the nucleus and the examples float round it, and cells.js draws
   their edges on the canvas (.live). Until then, or without it, they are plain rounds. */
#scope{position:relative;width:min(100%,340px);aspect-ratio:340/398;margin:0 auto}
#dish{display:grid;place-items:center;position:absolute;left:4.4%;top:0;width:91.2%;aspect-ratio:31/30;border-radius:50%}
#dish>*{grid-area:1/1}
#prompt{display:grid;justify-items:center;gap:6px;font-size:20px}
/* Sits on the nucleus's rim, up to the right. What the canvas draws behind it is covered up, but for its own edge. */
#clear{position:absolute;z-index:2;left:84.5%;top:8.2%;margin:-22px 0 0 -22px;width:44px;height:44px;min-height:0;padding:0;border-radius:50%;font:28px/1 var(--display);color:var(--accent)}
#scope:has(#out[hidden]) #clear{display:none}
.live #clear{background:none;border-color:transparent;box-shadow:none;transform:none}
.live #clear::before{content:"";position:absolute;z-index:-1;inset:5px;border-radius:50%;background:var(--bg)}
#clear:hover{color:var(--ink)}
#way{position:absolute;z-index:1;image-rendering:pixelated;pointer-events:none}
#plus{width:48px;margin-bottom:12px;font:30px/48px var(--display);color:var(--accent)}
#out{position:absolute;inset:0;width:100%;height:100%;border-radius:50%;object-fit:cover}
#dish:is(:hover,.over){background:var(--picked)}
#image{position:absolute;inset:0;height:100%;opacity:0;cursor:pointer}
#examples button{min-height:0;padding:0;overflow:hidden;position:absolute;aspect-ratio:1;border-radius:50%}
/* The samples hang in an arc below the nucleus, 25 degrees apart. The chosen one goes into the nucleus, and the others
   close the gap. */
#examples button{--at:calc(var(--place)*25deg + var(--shift,0deg));left:calc(50% + sin(var(--at))*60.6%);top:calc(37.7% + cos(var(--at))*51.3%);width:var(--size);margin:calc(var(--size)/-2) 0 0 calc(var(--size)/-2);transition:visibility 0s}
#examples div:has(button[aria-pressed=true]) button{--shift:12.5deg}
#examples div button[aria-pressed=true]~button{--shift:-12.5deg}
#examples button[aria-pressed=true]{visibility:hidden}
.live.live #examples button[aria-pressed=true]{transition-delay:.4s;pointer-events:none}
.live.live.live :is(#dish,#examples button){background:none;border-color:transparent;outline-color:transparent;box-shadow:none;transform:none}
.live.live #examples button{overflow:visible}
.live #examples img{position:absolute;inset:-15%;width:130%;height:130%}
.live #out{border-radius:0}
/* Samples are shaded in the cells' reds, and show their own colours when pointed at or chosen. */
#reds{position:absolute}
#examples img{filter:brightness(var(--light)) contrast(1.3) url(#red)}
#examples button:nth-of-type(1){--place:-2;--size:22.4%;--light:1.35}
#examples button:nth-of-type(2){--place:-1;--size:24.1%;--light:1}
#examples button:nth-of-type(3){--place:0;--size:21.8%;--light:1.4}
#examples button:nth-of-type(4){--place:1;--size:24.1%;--light:.88}
#examples button:nth-of-type(5){--place:2;--size:22.4%;--light:1.75}
#examples .far button:nth-of-type(1){--place:-1.5;--light:1.15}
#examples .far button:nth-of-type(2){--place:-.5;--light:1.6}
#examples .far button:nth-of-type(3){--place:.5;--light:1.8}
#examples .far button:nth-of-type(4){--place:1.5;--light:1.6}
#f:has([value=cloud]:checked,[value=cdn]:checked) .near,#f:has([value=local]:checked) .far{display:none}
#examples button:is(:focus-visible,[aria-pressed=true]) img{filter:none}
@media(hover:hover){#examples button:hover img{filter:none}}
:root:root:root #examples button:focus-visible{outline:2px solid var(--focus)}
#examples img{display:block;width:100%;height:100%;object-fit:cover}
:root:root #dish:has(#image:focus-visible){outline:2px solid var(--focus);outline-offset:4px}
@keyframes focus{from{filter:blur(16px) brightness(1.6)}60%{filter:blur(0)}78%{filter:blur(3px)}}
@media(prefers-reduced-motion:no-preference){
  #out{animation:focus .9s ease-out}
  #examples img,#examples button::after{transition:filter .25s,opacity .25s}
}
/* A sample's thumbnail stands in, out of focus, until the resized image arrives. */
.waiting #out{animation:none;filter:blur(9px)}
button:disabled{opacity:.55;cursor:wait}
/* Settings and timings are one line each until opened. */
details{font:16px/1.5 var(--display);color:var(--muted)}
summary{display:inline-block;padding:10px;cursor:pointer;list-style:none}
summary::-webkit-details-marker{display:none}
summary i{display:inline-block;width:1em;margin-left:.2em;font-size:26px;line-height:20px;vertical-align:-3px;font-style:normal;color:var(--accent)}
summary i::after{content:"+"}
[open]>summary i::after{content:"\\2212"}
summary:hover,[open]>summary{color:var(--ink)}
#options{margin-top:14px}
#options #mode{margin-top:0;gap:12px;flex-wrap:wrap}
#where{margin-top:8px;font-size:13px;color:var(--muted)}
/* A square that fills in when it is on. */
#early{position:relative;display:inline-flex;align-items:center;gap:10px;min-height:44px;padding:0 10px;font:15px/1.5 var(--display);color:var(--muted);cursor:pointer}
#early:is(:hover,:has(:checked)){color:var(--ink)}
#early:has(:focus-visible){outline:2px solid var(--focus)}
#warm{appearance:none;width:14px;min-height:0;height:14px;margin:0;padding:0;border:2px solid var(--accent);background:none;outline:none;cursor:pointer}
#warm:checked{background:var(--accent)}
#f:has([value=cloud]:checked,[value=cdn]:checked) #early{display:none}
#settings{display:grid;grid-template-columns:repeat(3,72px);justify-content:center;gap:0 26px;margin:12px 0 18px}
#settings label{font-weight:400;font-size:13px}
#settings :is(input,select){display:block;width:100%;min-height:36px;padding:4px 2px;border:0;border-bottom:2px solid var(--line);border-radius:0;background:none;color:var(--ink);font:16px/1.4 var(--display);text-align:center;text-align-last:center;appearance:textfield;cursor:text}
/* The arrow is drawn with gradients, as the security policy blocks inline images. */
#settings select{-webkit-appearance:none;appearance:none;padding-right:14px;cursor:pointer;white-space:nowrap;background:linear-gradient(45deg,transparent 50%,var(--accent) 50%) calc(100% - 5px) 55%/5px 5px no-repeat,linear-gradient(-45deg,transparent 50%,var(--accent) 50%) 100% 55%/5px 5px no-repeat}
#settings select::picker-icon{display:none}
#settings option{background:var(--bg);color:var(--ink)}
#settings input::-webkit-inner-spin-button{appearance:none}
#settings :is(input,select):focus{border-color:var(--accent);outline-offset:0}
.live#panel :is(#settings input,#key){border-color:transparent;background:none}
.live#panel #settings select{border-color:transparent}
/* The line under a field lights up instead. */
.live#panel #settings :is(input,select):focus-visible{outline:none;color:var(--accent-hover)}
#auth{margin:18px 0 0}
#again{width:auto;margin:8px auto 0;padding:10px 24px;font:15px/1.5 var(--display)}
#again:not([hidden]){display:block}
:is(#again,#make){border-radius:22px}
.live :is(#again,#make){background:none;border-color:transparent;box-shadow:none;transform:none}
/* Room for the result is made once, when an image is picked. */
#status.used{min-height:78px;margin-top:10px}
#steps{display:grid;grid-template-columns:1fr auto;width:min(100%,270px);margin:2px auto 8px;text-align:left;font-size:13px;line-height:1.9}
#steps dd{margin:0;text-align:right;font-variant-numeric:tabular-nums}
#sizes{display:block;font:24px/1.3 var(--display);color:var(--ink)}
#detail{font:16px/1.5 var(--display);color:var(--muted)}
@media(max-width:560px){
  #top{padding:132px 7vw 110px}
  #panel{width:min(100%,286px)}
  #scope{width:min(100%,264px)}
  /* Nobody can zoom in on a phone, so nothing is tiny. */
  .hint{font-size:14px;letter-spacing:0}
  #where,#settings label,#steps{font-size:15px}
  /* Kept clear of the membrane, which curves in below them. */
  #settings{grid-template-columns:repeat(3,62px);gap:0 14px;margin-bottom:44px}
  #panel:has(#status.used) #settings{margin-bottom:18px}
  #steps{width:min(100%,220px);margin-bottom:24px}
  /* Three samples are enough here, starting with the fastest. */
  #examples .near button:is(:nth-of-type(4),:nth-of-type(5)),#examples .far button:nth-of-type(4){display:none}
  #examples .near button:nth-of-type(1),#examples .far button:nth-of-type(1){--place:-1}
  #examples .near button:nth-of-type(2),#examples .far button:nth-of-type(2){--place:0}
  #examples .near button:nth-of-type(3),#examples .far button:nth-of-type(3){--place:1}
}
`;

// Worker test page for open and key-protected deployments.
export const page = (nonce, open) => shell({ nonce, here: '/', title: 'Micrograph', css, body: `<main>
<section id="top">
<canvas id="field" aria-hidden="true"></canvas>
<div id="panel">
<h1>Micrograph</h1>
<form id="f">
<div id="scope">
<label class="drop" id="dish">
<img id="out" alt="Resized image" hidden>
<span id="prompt">
<span id="plus" aria-hidden="true">+</span>
<span>Add an image</span>
<span class="hint">JPEG, WebP, PNG or GIF</span>
</span>
<input id="image" type="file" accept="image/jpeg,image/webp,image/png,image/gif" aria-label="Choose an image to resize">
</label>
<button type="button" id="clear" aria-label="Clear the image">×</button>
<svg id="reds" width="0" height="0" aria-hidden="true"><filter id="red" color-interpolation-filters="sRGB">
<feColorMatrix type="saturate" values="0"/>
<feComponentTransfer><feFuncR type="table" tableValues=".055 .478 1 1"/><feFuncG type="table" tableValues=".04 .094 .208 .55"/><feFuncB type="table" tableValues=".043 .133 .275 .53"/></feComponentTransfer>
</filter></svg>
<div id="examples" role="group" aria-label="Example images">
${buttons}
</div>
<canvas id="way" aria-hidden="true" hidden></canvas>
</div>
<details id="options" name="more">
<summary><span id="chosen">512 px JPEG, in browser</span><i aria-hidden="true"></i></summary>
<fieldset id="mode" aria-label="Resize">
<label><input type="radio" name="mode" value="local" checked>In browser</label>
<label><input type="radio" name="mode" value="cloud">Cloudflare</label>
<label><input type="radio" name="mode" value="cdn">CDN</label>
</fieldset>
<p id="where"></p>
<label id="early" title="Gets the engine up to speed when the page opens, so the first image is faster"><input type="checkbox" id="warm" checked>Start warm</label>
${open ? '' : `<div id="auth" hidden><label for="key">Key</label>
<input id="key" type="password" autocomplete="current-password" autocapitalize="off" spellcheck="false" disabled required>
<button type="button" id="make">Make and copy a new key</button></div>`}
<div id="settings">
<label>Format<select id="format" name="format"><option value="jpeg" selected>JPEG</option><option value="webp">WebP</option><option value="png">PNG</option></select></label>
<label title="Longest side, in pixels">Size<input id="edge" type="number" min="16" max="2000" value="512" required aria-label="Longest side, in pixels"></label>
<label>Quality<input id="quality" type="number" min="1" max="100" value="80" required></label>
</div>
</details>
<button type="button" id="again" hidden></button>
</form>
<div id="status" role="status"><b id="sizes"></b><span id="detail"></span>
<details id="timings" name="more" hidden><summary><span id="took"></span><i aria-hidden="true"></i></summary><dl id="steps"></dl></details>
</div>
</div>
</section>
</main>
<script type="module" nonce="${nonce}" src="/app.js"></script>
<script type="module" nonce="${nonce}" src="/cells.js"></script>
` });
