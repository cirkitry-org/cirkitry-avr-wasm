# What's inside a build, and its licenses

| Part | From | License |
|---|---|---|
| `tools/cc1plus.*` | GNU GCC (version in `scripts/versions.sh`) | GPL-3.0-or-later |
| `tools/avr-as.*`, `avr-ld.*`, `avr-objcopy.*` | GNU binutils | GPL-3.0-or-later |
| GCC's own headers and `libgcc.a` in the packs | GNU GCC | GPL-3.0-or-later with the GCC Runtime Library Exception |
| `/avr/include`, `libc.a`, `libm.a`, `crtatmega328p.o`, `libatmega328p.a` | avr-libc | Modified BSD |
| `/arduino/*`, `libcore.a`, `libWire.a`, `libSPI.a`, `libSoftwareSerial.a` | ArduinoCore-avr | LGPL-2.1-or-later |
| `libServo.a` and its headers | arduino-libraries/Servo | LGPL-2.1-or-later |
| `compiler.js`, `core.js`, `worker.js`, the build scripts | cirKITry | MIT |

## Corresponding source (GPL-3.0 section 6)
Every build is made by `.github/workflows/build.yml` running `scripts/build.sh` on unmodified upstream
sources. `SOURCES.lock` in each build lists the exact files, their download URLs and SHA-256 hashes.
The scripts that turned them into these programs are in this repository at the same tag as the release.
Nothing is patched; the only changes are the configure options in `scripts/build.sh`.

Learners' sketches compiled with this toolchain are not covered by the GPL: the GCC Runtime Library
Exception allows linking libgcc into programs under any license.
