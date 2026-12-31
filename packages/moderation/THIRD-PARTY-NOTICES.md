# Third-Party Notices

## Marqo's nsfw-image-detection-384 — Apache License 2.0

`model.bin` is made from this model by Marqo. It is a changed version: the weights are rounded, some are stored as cosine
waves, all are packed in a format of our own, and the biases were adjusted to make up for the rounding. The code that
runs it also merges parts of an image that look alike. So its scores differ a little from those of the original.
Marqo did not make, check or endorse this version.

- Source: <https://huggingface.co/Marqo/nsfw-image-detection-384>, `model.safetensors`, SHA-256
  `6bf2e0f64a1d20169736c2836e3a787b12379fdc08ba87f7d94a7a3d58eeefce`
- Licensed under the Apache License, Version 2.0 (see [LICENSE-APACHE](LICENSE-APACHE))

Marqo trained it from `vit_tiny_patch16_384.augreg_in21k_ft_in1k` by Google Research, from
[How to train your ViT?](https://arxiv.org/abs/2106.10270), in the form of
[timm](https://github.com/huggingface/pytorch-image-models) by Ross Wightman. Both are under the Apache License, Version 2.0.

## Methods

These papers' methods are used, and none of their code:

- [Token Merging: Your ViT But Faster](https://arxiv.org/abs/2210.09461), Bolya and others: merging parts that look alike.
- [GPTQ](https://arxiv.org/abs/2210.17323), Frantar and others: rounding the weights.

## Blood

`moderation.wasm` is built from `engine/` and the parts of Blood's standard library that it calls. Blood is MIT licensed
(see [LICENSE-blood](LICENSE-blood)). Those parts derive from the works below.

## musl — MIT License

The wasm binary32/binary64 fma and remainder algorithms in `compiler/llvm/runtime/wasm_math.blood`
are derived from musl's `fmaf.c` and `fmod.c`.

- Copyright © 2005-2020 Rich Felker, et al.
- Licensed under the MIT License (text below)
- Source: <https://musl.libc.org/>

## FDLIBM — LicenseRef-FDLIBM

The `erf` and `erfc` piecewise rational approximation coefficients in `std/math/special.blood`
(and the `expm1` / `log2` / `log10` constants carried through `musl` in `std/math/exp.blood`)
derive from Sun Microsystems' FDLIBM (`s_erf.c`, `s_expm1.c`).

- Licensed under `LicenseRef-FDLIBM` (Sun Microsystems permissive notice below)
- Source: <https://www.netlib.org/fdlibm/>

```text
Copyright (C) 1993 by Sun Microsystems, Inc. All rights reserved.

Developed at SunPro, a Sun Microsystems, Inc. business.
Permission to use, copy, modify, and distribute this software
is freely granted, provided that this notice is preserved.
```

## MIT License

The MIT License below applies to each component above marked "MIT License", with the copyright
holder and year named in that component's entry:

> Permission is hereby granted, free of charge, to any person obtaining a copy of this software
> and associated documentation files (the "Software"), to deal in the Software without
> restriction, including without limitation the rights to use, copy, modify, merge, publish,
> distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the
> Software is furnished to do so, subject to the following conditions:
>
> The above copyright notice and this permission notice shall be included in all copies or
> substantial portions of the Software.
>
> THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING
> BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND
> NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM,
> DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
> OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
