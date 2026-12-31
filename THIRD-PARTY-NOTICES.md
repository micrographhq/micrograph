# Third-Party Notices

`micrograph.wasm` is built from `engine/` and the parts of Blood's own `pkg/image` and standard library that it calls.
Blood is MIT licensed (see [LICENSE-blood](LICENSE-blood)). Those parts derive from the works below. File names
are Blood's unless they start with `engine/`.

## Zstandard — BSD License

The 4 KiB backward-DP match planner in `std/compress/deflate/encode/dp.blood` (`plan_longest`) and
`std/compress/deflate/encode/dispatch.blood` (`deflate_planned`) is re-implemented in Blood from
Meta's Zstandard optimal parser.

- Copyright (c) Meta Platforms, Inc. and affiliates. All rights reserved.
- Licensed under the BSD License (text below), selected from upstream's dual license.
- Source: <https://github.com/facebook/zstd>

## libdeflate — MIT License

The dual-link lazy match search in `std/compress/deflate/encode/mid.blood` (`lazy_probe` and its surrounding
probe, scoring, and two-byte skip logic) is re-implemented in Blood from libdeflate's
`deflate_compress.c`.

- Copyright 2016 Eric Biggers
- Copyright 2024 Google LLC
- Licensed under the MIT License (text below)
- Source: <https://github.com/ebiggers/libdeflate>

## musl — MIT License

The wasm binary32/binary64 fma and remainder algorithms in `compiler/llvm/runtime/wasm_math.blood`
are derived from musl's `fmaf.c` and `fmod.c`.

- Copyright © 2005-2020 Rich Felker, et al.
- Licensed under the MIT License (text below)
- Source: <https://musl.libc.org/>

## FDLIBM — LicenseRef-FDLIBM

Portions of the following standard-library math files derive from Sun Microsystems' FDLIBM:

- `std/math/special.blood`: `erf` and `erfc` piecewise rational approximation coefficients
  (`s_erf.c`).
- `std/math/exp.blood`: `expm1` range-reduction and kernel constants (`s_expm1.c`), plus `log2` and
  `log10` split constants carried through `musl`.
- `std/math/trig.blood`: `kernel_tan64` degree-27 minimax polynomial coefficients, `pi/4`
  reflection, and reciprocal split (`k_tan.c`), plus the `2/pi` reduction-table bits matching
  `e_rem_pio2.c` in `two_over_pi_times32` and `TWO_OVER_PI64`.
- `std/math/atan.blood`: 4-interval reduction, `(hi, lo)` anchor splits, and polynomial
  coefficients shared by `atan` and `atan2` (`s_atan.c`), plus the `asin_rational64` rational
  approximation coefficients shared by `asin` and `acos` (`e_asin.c`, `e_acos.c`).

License and source:

- Licensed under `LicenseRef-FDLIBM` (Sun Microsystems permissive notices below)
- Source: <https://www.netlib.org/fdlibm/>

1993 notice (SunPro):

```text
Copyright (C) 1993 by Sun Microsystems, Inc. All rights reserved.

Developed at SunPro, a Sun Microsystems, Inc. business.
Permission to use, copy, modify, and distribute this software
is freely granted, provided that this notice is preserved.
```

1993 notice (SunSoft, carried by FDLIBM 5.3 `s_atan.c`, `e_asin.c`, `e_acos.c`, `e_rem_pio2.c`):

```text
Copyright (C) 1993 by Sun Microsystems, Inc. All rights reserved.

Developed at SunSoft, a Sun Microsystems, Inc. business.
Permission to use, copy, modify, and distribute this
software is freely granted, provided that this notice
is preserved.
```

Notice carried by `k_tan.c` (2004 revision):

```text
Copyright 2004 Sun Microsystems, Inc.  All Rights Reserved.

Permission to use, copy, modify, and distribute this
software is freely granted, provided that this notice
is preserved.
```

## OpenCV face cascade — Intel License Agreement

`engine/thumb/faces_table.blood` is `haarcascade_frontalface_alt2.xml` from OpenCV 4.10, by Rainer Lienhart, in a
smaller form that `engine/thumb/faces.py` writes.

- Copyright (C) 2000, Intel Corporation, all rights reserved.
- Source: <https://github.com/opencv/opencv/tree/4.10.0/data/haarcascades>

```text
Intel License Agreement
For Open Source Computer Vision Library

Copyright (C) 2000, Intel Corporation, all rights reserved.
 Third party copyrights are property of their respective owners.

 Redistribution and use in source and binary forms, with or without modification,
 are permitted provided that the following conditions are met:

   * Redistribution's of source code must retain the above copyright notice,
     this list of conditions and the following disclaimer.

   * Redistribution's in binary form must reproduce the above copyright notice,
     this list of conditions and the following disclaimer in the documentation
     and/or other materials provided with the distribution.

   * The name of Intel Corporation may not be used to endorse or promote products
     derived from this software without specific prior written permission.

 This software is provided by the copyright holders and contributors "as is" and
 any express or implied warranties, including, but not limited to, the implied
 warranties of merchantability and fitness for a particular purpose are disclaimed.
 In no event shall the Intel Corporation or contributors be liable for any direct,
 indirect, incidental, special, exemplary, or consequential damages
 (including, but not limited to, procurement of substitute goods or services;
 loss of use, data, or profits; or business interruption) however caused
 and on any theory of liability, whether in contract, strict liability,
 or tort (including negligence or otherwise) arising in any way out of
 the use of this software, even if advised of the possibility of such damage.
```

## image-rs — MIT License or Apache License 2.0

The VP8 loop filters, YUV-to-RGB coefficients, and point upsampling in `pkg/image/` follow
image-rs 0.24.8.

- Copyright (c) PistonDevelopers and image-rs contributors
- Licensed under the MIT License (text below) or the Apache License, Version 2.0. Used here under the MIT License.
- Source: <https://github.com/image-rs/image>

## jpegli — BSD 3-Clause License

The JPEG quantization tables in `engine/image/jpeg/encode.blood` are rounded from those jpegli writes.

- Copyright (c) the JPEG XL Project Authors
- Licensed under the BSD 3-Clause License (text below)
- Source: <https://github.com/google/jpegli>

## ssimulacra2 — BSD 2-Clause License

Copyright (c) 2022-2022, the rav1e contributors

The quality measure in `bench/ssimulacra2.mjs` follows this crate and uses its constants. It is not in the published packages.

- Source: <https://github.com/rust-av/ssimulacra2>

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

## BSD License (Zstandard)

The BSD License below applies to the Zstandard component listed above:

```text
BSD License

For Zstandard software

Copyright (c) Meta Platforms, Inc. and affiliates. All rights reserved.

Redistribution and use in source and binary forms, with or without modification,
are permitted provided that the following conditions are met:

 * Redistributions of source code must retain the above copyright notice, this
   list of conditions and the following disclaimer.

 * Redistributions in binary form must reproduce the above copyright notice,
   this list of conditions and the following disclaimer in the documentation
   and/or other materials provided with the distribution.

 * Neither the name Facebook, nor Meta, nor the names of its contributors may
   be used to endorse or promote products derived from this software without
   specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND
ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE FOR
ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES
(INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES;
LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON
ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS
SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
```

## BSD 3-Clause License (jpegli)

```text
Copyright (c) the JPEG XL Project Authors.
All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

1. Redistributions of source code must retain the above copyright notice, this
   list of conditions and the following disclaimer.

2. Redistributions in binary form must reproduce the above copyright notice,
   this list of conditions and the following disclaimer in the documentation
   and/or other materials provided with the distribution.

3. Neither the name of the copyright holder nor the names of its
   contributors may be used to endorse or promote products derived from
   this software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS"
AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE
IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE
FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL
DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR
SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER
CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY,
OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
```

## BSD 2-Clause License (ssimulacra2)

```text
BSD 2-Clause License

Copyright (c) 2022-2022, the rav1e contributors
All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are met:

- Redistributions of source code must retain the above copyright notice, this
  list of conditions and the following disclaimer.

- Redistributions in binary form must reproduce the above copyright notice,
  this list of conditions and the following disclaimer in the documentation
  and/or other materials provided with the distribution.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS"
AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE
IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE
FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL
DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR
SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER
CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY,
OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
```
