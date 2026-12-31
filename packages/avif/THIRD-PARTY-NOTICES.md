# Third-Party Notices

## dav1d and rav1d — BSD 2-Clause License

The tables in `engine/avif/tables.blood`, the inverse transforms in `engine/avif/inverse.blood`, and the context tables in
`levels.blood` and `transform.blood` are derived from rav1d 1.1.0, a port of dav1d.

- Copyright © 2018-2019, VideoLAN and dav1d authors
- Copyright © 2023-2024, VideoLAN, dav1d authors, and Internet Security Research Group
- Source: <https://github.com/memorysafety/rav1d>

## libaom — BSD 2-Clause License

The formula in `engine/avif/file.blood` that sets the deblocking filter from the step size is a changed form of libaom's.

- Copyright © 2016, Alliance for Open Media
- Source: <https://aomedia.googlesource.com/aom/>

## BSD 2-Clause License

It applies to both works above, with the copyright holders named there:

> All rights reserved.
>
> Redistribution and use in source and binary forms, with or without
> modification, are permitted provided that the following conditions are met:
>
> 1. Redistributions of source code must retain the above copyright notice, this
>    list of conditions and the following disclaimer.
>
> 2. Redistributions in binary form must reproduce the above copyright notice,
>    this list of conditions and the following disclaimer in the documentation
>    and/or other materials provided with the distribution.
>
> THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND
> ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED
> WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE
> DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT OWNER OR CONTRIBUTORS BE LIABLE FOR
> ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES
> (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES;
> LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND
> ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
> (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS
> SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.

## Blood

`avif.wasm` is built from `engine/` and the parts of Blood's standard library that it calls. Blood is MIT licensed
(see [LICENSE-blood](LICENSE-blood)). Those parts derive from the works below.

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
