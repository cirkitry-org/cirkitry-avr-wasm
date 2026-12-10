# cirkitry-avr-wasm

The Arduino compiler used by the cirKITry Lab. It turns an Arduino sketch into a program for the
ATmega328P (Arduino Uno) **inside the learner's browser**, so there's no compile server to run or pay for.

It is the real GNU toolchain (GCC's `cc1plus`, binutils' `as`, `ld` and `objcopy`) built to WebAssembly
from official, unmodified sources, plus the Arduino core and a few libraries (Servo, Wire, SPI,
SoftwareSerial). Licenses: see [NOTICE.md](NOTICE.md).

## Use it
```js
import { compileSketch } from "./compiler.js";
const r = await compileSketch(code);
// { ok: true, hex, flash, ms }  or  { ok: false, errors: [{ line, col, text }] }
```
Serve the whole `dist/` folder (compiler.js, worker.js, core.js, manifest.json, *.pack, tools/).
First compile downloads the programs once (about 7 MB compressed) and later compiles take ~0.1 s.

## Build it
Runs on GitHub Actions: **Actions → Build compiler → Run workflow**, or push a tag like `v1.0.0` to also
publish a release. Locally (Linux): `scripts/build.sh` after activating emsdk. Versions: `scripts/versions.sh`.
The build ends with `scripts/selftest.mjs`, which compiles test sketches and runs them on a simulated
ATmega328P to check the pins really toggle on time.
