// SSIMULACRA2, a measure of how different two images look: 100 is the same, 90 is hard to tell apart and 70 is
// high quality. Follows https://github.com/rust-av/ssimulacra2 0.5.1, whose constants these are (BSD-2-Clause,
// Copyright (c) 2022-2022, the rav1e contributors; see THIRD-PARTY-NOTICES.md).

/** Half of the symmetric blur that the reference computes recursively. */
const BLUR = [0.264621105, 0.212928592, 0.109335373, 0.0360111147, 0.00941436781];

/** For each channel and then each scale: the mean and the 4-norm of structure lost, edges added and edges lost. */
const WEIGHTS = [
  0, 0.0007376606707406586, 0, 0, 0.0007793481682867309, 0,
  0, 0.0004371155730107379, 0, 1.1041726426657346, 0.00066284834129271, 0.00015231632783718752,
  0, 0.0016406437456599754, 0, 1.8422455520539298, 11.441172603757666, 0,
  0.0007989109436015163, 0.000176816438078653, 0, 1.8787594979546387, 10.94906990605142, 0,
  0.0007289346991508072, 0.9677937080626833, 0, 0.00014003424285435884, 0.9981766977854967, 0.00031949755934435053,
  0.0004550992113792063, 0, 0, 0.0013648766163243398, 0, 0,
  0, 0, 0, 7.466890328078848, 0, 17.445833984131262,
  0.0006235601634041466, 0, 0, 6.683678146179332, 0.00037724407979611296, 1.027889937768264,
  225.20515300849274, 0, 0, 19.213238186143016, 0.0011401524586618361, 0.001237755635509985,
  176.39317598450694, 0, 0, 24.43300999870476, 0.28520802612117757, 0.0004485436923833408,
  0, 0, 0, 34.77906344483772, 44.835625328877896, 0,
  0, 0, 0, 0, 0, 0,
  0, 0.0008680556573291698, 0, 0, 0, 0,
  0, 0.0005313191874358747, 0, 0.00016533814161379112, 0, 0,
  0, 0, 0, 0.0004179171803251336, 0.0017290828234722833, 0,
  0.0020827005846636437, 0, 0, 8.826982764996862, 23.19243343998926, 0,
  95.1080498811086, 0.9863978034400682, 0.9834382792465353, 0.0012286405048278493, 171.2667255897307, 0.9807858872435379,
  0, 0, 0, 0.0005130064588990679, 0, 0.00010854057858411537,
];

const LINEAR = Float32Array.from({ length: 256 }, (_, v) => v <= 10.31475 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);
const BIAS = 0.0037930734, BIAS_ROOT = Math.cbrt(BIAS);

/** Linear RGB as three planes of a perceptual colour space, each within 0 to 1. */
function perceptual([red, green, blue]) {
  const planes = [red, green, blue].map(plane => new Float32Array(plane.length));
  for (let i = 0; i < red.length; i++) {
    const r = red[i], g = green[i], b = blue[i];
    const l = Math.cbrt(0.3 * r + 0.622 * g + 0.078 * b + BIAS) - BIAS_ROOT;
    const m = Math.cbrt(0.23 * r + 0.692 * g + 0.078 * b + BIAS) - BIAS_ROOT;
    const s = Math.cbrt(0.24342269 * r + 0.20476745 * g + 0.55180986 * b + BIAS) - BIAS_ROOT;
    planes[0][i] = (l - m) / 2 * 14 + 0.42;
    planes[1][i] = (l + m) / 2 + 0.01;
    planes[2][i] = s - (l + m) / 2 + 0.55;
  }
  return planes;
}

/** The product of two planes, blurred. What lies outside the image counts as 0. */
function blurred(a, b, width, height) {
  const across = new Float32Array(a.length), out = new Float32Array(a.length);
  const row = new Float32Array(width + 8);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) row[x + 4] = a[y * width + x] * (b ? b[y * width + x] : 1);
    for (let x = 0; x < width; x++) {
      let sum = row[x + 4] * BLUR[0];
      for (let n = 1; n < 5; n++) sum += (row[x + 4 - n] + row[x + 4 + n]) * BLUR[n];
      across[y * width + x] = sum;
    }
  }
  for (let y = 0; y < height; y++) {
    for (let n = Math.max(-4, -y); n <= 4 && y + n < height; n++) {
      const weight = BLUR[Math.abs(n)], from = (y + n) * width;
      for (let x = 0; x < width; x++) out[y * width + x] += across[from + x] * weight;
    }
  }
  return out;
}

/** The six errors of one channel at one scale, in the order of `WEIGHTS`. */
function errors(a, b, width, height) {
  const meanA = blurred(a, null, width, height), meanB = blurred(b, null, width, height);
  const aa = blurred(a, a, width, height), bb = blurred(b, b, width, height), ab = blurred(a, b, width, height);
  const sums = [0, 0, 0, 0, 0, 0];
  for (let i = 0; i < a.length; i++) {
    const p = meanA[i], q = meanB[i];
    const likeness = (1 - (p - q) ** 2) * (2 * (ab[i] - p * q) + 0.0009) / (aa[i] - p * p + bb[i] - q * q + 0.0009);
    const edge = (1 + Math.abs(b[i] - q)) / (1 + Math.abs(a[i] - p)) - 1;
    const lost = Math.max(1 - likeness, 0), added = Math.max(edge, 0), missing = Math.max(-edge, 0);
    sums[0] += lost; sums[1] += added; sums[2] += missing;
    sums[3] += lost ** 4; sums[4] += added ** 4; sums[5] += missing ** 4;
  }
  return sums.map((sum, i) => i < 3 ? sum / a.length : (sum / a.length) ** 0.25);
}

function halved(planes, width, height) {
  const w = Math.ceil(width / 2), h = Math.ceil(height / 2);
  return planes.map(plane => Float32Array.from({ length: w * h }, (_, i) => {
    const x = i % w * 2, y = Math.floor(i / w) * 2 * width;
    const right = Math.min(x + 1, width - 1), below = Math.min(y + width, (height - 1) * width);
    return (plane[y + x] + plane[y + right] + plane[below + x] + plane[below + right]) / 4;
  }));
}

/** Compares two images of packed 8-bit sRGB, at least 8 pixels each way. */
export function ssimulacra2(first, second, width, height) {
  let images = [first, second].map(rgb =>
    [0, 1, 2].map(c => Float32Array.from({ length: width * height }, (_, i) => LINEAR[rgb[i * 3 + c]])));
  const scales = [];
  for (let scale = 0; scale < 6 && width >= 8 && height >= 8; scale++) {
    if (scale > 0) {
      images = images.map(planes => halved(planes, width, height));
      width = Math.ceil(width / 2);
      height = Math.ceil(height / 2);
    }
    const [a, b] = images.map(perceptual);
    scales.push(a.map((plane, c) => errors(plane, b[c], width, height)));
  }
  const all = [0, 1, 2].flatMap(c => scales.flatMap(channels => channels[c]));
  const sum = all.reduce((total, error, i) => total + error * WEIGHTS[i], 0) * 0.9562382616834844;
  const bent = 2.326765642916932 * sum - 0.020884521182843837 * sum ** 2 + 6.248496625763138e-5 * sum ** 3;
  return bent > 0 ? 100 - 10 * bent ** 0.6276336467831387 : 100;
}
