#!/usr/bin/env bash
# Build the cirKITry in-browser Arduino compiler from official sources.
#   Stage 1  native AVR toolchain (binutils + gcc + avr-libc)  -> libc, libgcc, headers
#   Stage 2  Arduino core + libraries compiled with stage 1    -> libcore.a, libServo.a, ...
#   Stage 3  gmp/mpfr/mpc, binutils and cc1plus built to WebAssembly with Emscripten
#   Stage 4  package: tools/*.mjs + *.wasm, headers.pack, libs.pack, manifest.json, SOURCES.lock
# Usage: scripts/build.sh [stage...]   (default: all stages). Needs Linux, build-essential, texinfo,
# python3, node, curl, xz, bzip2 and an activated emsdk ($EMSDK set) for stage 3.
set -euo pipefail
HERE="$(cd "$(dirname "$0")/.." && pwd)"
source "$HERE/scripts/versions.sh"
WORK="${WORK:-$HERE/work}"; SRC="$WORK/src"; NATIVE="$WORK/native"; WASM="$WORK/wasm"; OUT="$HERE/dist"
JOBS="${JOBS:-$(nproc)}"
mkdir -p "$SRC" "$NATIVE" "$WASM" "$OUT"
log() { printf '\n=== %s\n' "$*"; }

fetch() { # url -> unpacked directory name printed
  local url="$1" f="$SRC/$(basename "$1")"
  [ -f "$f" ] || curl -fL --retry 3 -o "$f" "$url"
  echo "$(sha256sum "$f" | cut -d' ' -f1)  $(basename "$f")  $url" >> "$WORK/SOURCES.lock.tmp"
  tar -C "$SRC" -xf "$f"
}

stage_fetch() {
  log "Downloading sources"
  : > "$WORK/SOURCES.lock.tmp"
  for u in "$BINUTILS_URL" "$GCC_URL" "$GMP_URL" "$MPFR_URL" "$MPC_URL" "$AVRLIBC_URL" "$ARDUINO_AVR_URL" "$SERVO_URL"; do fetch "$u"; done
  sort -u "$WORK/SOURCES.lock.tmp" > "$OUT/SOURCES.lock"
}

stage_native() {
  log "Stage 1: native AVR toolchain"
  export PATH="$NATIVE/bin:$PATH"
  mkdir -p "$WORK/b-binutils" && cd "$WORK/b-binutils"
  "$SRC/binutils-$BINUTILS_VERSION/configure" --prefix="$NATIVE" --target=avr --disable-nls --disable-werror --disable-gdb --disable-sim
  make -j"$JOBS" && make install
  mkdir -p "$WORK/b-gcc" && cd "$WORK/b-gcc"
  ( cd "$SRC/gcc-$GCC_VERSION" && ln -sfn "../gmp-$GMP_VERSION" gmp && ln -sfn "../mpfr-$MPFR_VERSION" mpfr && ln -sfn "../mpc-$MPC_VERSION" mpc )
  "$SRC/gcc-$GCC_VERSION/configure" --prefix="$NATIVE" --target=avr --enable-languages=c,c++ --disable-nls --disable-libssp \
    --disable-libcc1 --disable-shared --disable-threads --with-dwarf2 --with-avrlibc --disable-werror
  make -j"$JOBS" all-gcc && make install-gcc
  mkdir -p "$WORK/b-avrlibc" && cd "$WORK/b-avrlibc"
  "$SRC/avr-libc-$AVRLIBC_VERSION/configure" --prefix="$NATIVE" --build="$("$SRC/avr-libc-$AVRLIBC_VERSION/config.guess")" --host=avr
  make -j"$JOBS" && make install
  cd "$WORK/b-gcc" && make -j"$JOBS" all-target-libgcc && make install-target-libgcc
  avr-gcc --version | head -1
}

stage_arduino() {
  log "Stage 2: Arduino core and libraries"
  export PATH="$NATIVE/bin:$PATH"
  local A="$SRC/ArduinoCore-avr-$ARDUINO_AVR_VERSION" B="$WORK/b-arduino"; rm -rf "$B"; mkdir -p "$B"
  local FLAGS="-mmcu=$MCU -DF_CPU=16000000L -DARDUINO=10819 -DARDUINO_AVR_UNO -DARDUINO_ARCH_AVR -Os -w -ffunction-sections -fdata-sections -fno-lto"
  local INC="-I$A/cores/arduino -I$A/variants/standard"
  build_lib() { # name, source dirs...
    local name="$1"; shift; local objs=()
    for dir in "$@"; do
      for f in $(find "$dir" -maxdepth 2 \( -name '*.c' -o -name '*.cpp' -o -name '*.S' \) | sort); do
        local o="$B/$name/$(basename "$f").o"; mkdir -p "$B/$name"
        case "$f" in
          *.cpp) avr-g++ $FLAGS -std=gnu++11 -fno-exceptions -fno-threadsafe-statics -fpermissive $INC $LIBINC -c "$f" -o "$o" ;;
          *.c)   avr-gcc $FLAGS -std=gnu11 $INC $LIBINC -c "$f" -o "$o" ;;
          *.S)   avr-gcc $FLAGS -x assembler-with-cpp $INC -c "$f" -o "$o" ;;
        esac
        objs+=("$o")
      done
    done
    avr-ar rcs "$B/lib$name.a" "${objs[@]}"
  }
  LIBINC="-I$A/libraries/Wire/src -I$A/libraries/SPI/src -I$A/libraries/EEPROM/src -I$A/libraries/SoftwareSerial/src -I$SRC/Servo-$SERVO_VERSION/src"
  build_lib core "$A/cores/arduino"
  build_lib Wire "$A/libraries/Wire/src" "$A/libraries/Wire/src/utility"
  build_lib SPI "$A/libraries/SPI/src"
  build_lib SoftwareSerial "$A/libraries/SoftwareSerial/src"
  build_lib Servo "$SRC/Servo-$SERVO_VERSION/src/avr"
  # The linker in the browser has no LTO plugin, so the core must hold real machine code with main() in it.
  avr-nm "$B/libcore.a" 2>/dev/null | grep -q " T main$" || { echo "libcore.a has no main() symbol (LTO objects?)" >&2; exit 1; }
  ls -la "$B"/*.a
}

stage_wasm() {
  log "Stage 3: WebAssembly builds"
  : "${EMSDK:?activate emsdk first (source emsdk_env.sh)}"
  # Emscripten's libc declares psignal(int, const char *) but does not implement it, so
  # libiberty builds its own copy, declared with a plain char *. Make the types match.
  for d in "$SRC/binutils-$BINUTILS_VERSION" "$SRC/gcc-$GCC_VERSION"; do
    sed -i 's/^psignal (int signo, char \*message)$/psignal (int signo, const char *message)/' "$d/libiberty/strsignal.c"
    grep -q '^psignal (int signo, const char \*message)$' "$d/libiberty/strsignal.c" || { echo "psignal patch did not apply in $d" >&2; exit 1; }
  done
  local EMFLAGS="-O2 -sMODULARIZE=1 -sEXPORT_ES6=1 -sEXPORTED_RUNTIME_METHODS=FS,callMain -sINVOKE_RUN=0 -sEXIT_RUNTIME=0 -sALLOW_MEMORY_GROWTH=1 -sENVIRONMENT=web,worker,node -sFORCE_FILESYSTEM=1"
  # gmp, mpfr, mpc for the WebAssembly host (cc1plus needs them)
  for p in "gmp-$GMP_VERSION:--disable-assembly --enable-cxx=no" "mpfr-$MPFR_VERSION:--with-gmp=$WASM" "mpc-$MPC_VERSION:--with-gmp=$WASM --with-mpfr=$WASM"; do
    local name="${p%%:*}" extra="${p#*:}"; mkdir -p "$WORK/w-$name" && cd "$WORK/w-$name"
    emconfigure "$SRC/$name/configure" --prefix="$WASM" --host=none --build="$(uname -m)-pc-linux-gnu" --disable-shared --enable-static $extra
    emmake make -j"$JOBS" && emmake make install
  done
  # binutils: as, ld, objcopy
  mkdir -p "$WORK/w-binutils" && cd "$WORK/w-binutils"
  emconfigure "$SRC/binutils-$BINUTILS_VERSION/configure" --host=wasm32-unknown-emscripten --build="$(uname -m)-pc-linux-gnu" --target=avr \
    --disable-nls --disable-werror --disable-gdb --disable-gdbserver --disable-sim --disable-gprof --disable-gprofng --disable-plugins --disable-shared --enable-static \
    --with-sysroot=/ LDFLAGS="$EMFLAGS -sSTACK_SIZE=2MB"
  emmake make -j"$JOBS" all-gas all-ld all-binutils
  mkdir -p "$OUT/tools"
  cp gas/as-new "$OUT/tools/avr-as.mjs" && cp gas/as-new.wasm "$OUT/tools/avr-as.wasm"
  cp ld/ld-new "$OUT/tools/avr-ld.mjs" && cp ld/ld-new.wasm "$OUT/tools/avr-ld.wasm"
  cp binutils/objcopy "$OUT/tools/avr-objcopy.mjs" && cp binutils/objcopy.wasm "$OUT/tools/avr-objcopy.wasm"
  # gcc: cc1plus only. Generator programs run on the build machine, so they use the native compiler.
  mkdir -p "$WORK/w-gcc" && cd "$WORK/w-gcc"
  ( cd "$SRC/gcc-$GCC_VERSION" && rm -f gmp mpfr mpc )
  CC_FOR_BUILD=gcc CXX_FOR_BUILD=g++ AR_FOR_BUILD=ar RANLIB_FOR_BUILD=ranlib emconfigure "$SRC/gcc-$GCC_VERSION/configure" --host=wasm32-unknown-emscripten --build="$(uname -m)-pc-linux-gnu" --target=avr \
    --enable-languages=c,c++ --disable-nls --disable-libssp --disable-libcc1 --disable-shared --disable-threads --disable-plugin --disable-lto \
    --with-gmp="$WASM" --with-mpfr="$WASM" --with-mpc="$WASM" --with-avrlibc --with-dwarf2 --disable-werror --without-zstd --without-isl \
    LDFLAGS="$EMFLAGS -sSTACK_SIZE=8MB -sINITIAL_MEMORY=64MB"
  # gcc's generator programs (genmodes, genmatch...) run on the build machine and link against
  # build-machine copies of libiberty and libcpp, which the top level only makes when asked.
  emmake make -j"$JOBS" all-build-libiberty all-build-libcpp
  # cc1plus also links libcody (C++ modules) and gcc's own zlib, built for the WebAssembly host.
  emmake make -j"$JOBS" all-libiberty all-libcpp all-libdecnumber all-libbacktrace all-libcody all-zlib configure-gcc
  # Calling make inside gcc/ skips the top level, so pass the build-machine compilers ourselves;
  # otherwise the generator programs (genchecksum, genmodes...) get built with em++.
  emmake make -j"$JOBS" -C gcc cc1plus CC_FOR_BUILD=gcc CXX_FOR_BUILD=g++
  cp gcc/cc1plus "$OUT/tools/cc1plus.mjs" && cp gcc/cc1plus.wasm "$OUT/tools/cc1plus.wasm"
  ls -la "$OUT/tools"
}

stage_package() {
  log "Stage 4: package"
  local A="$SRC/ArduinoCore-avr-$ARDUINO_AVR_VERSION" G="$NATIVE/lib/gcc/avr/$GCC_VERSION" L="$NATIVE/avr/lib/$MULTILIB" P="$WORK/pkg"
  rm -rf "$P" && mkdir -p "$P/avrinc" "$P/lib/ldscripts"
  cp -r "$NATIVE/avr/include/." "$P/avrinc/"
  find "$P/avrinc/avr" -name 'io*.h' ! -name 'io.h' ! -name 'iom328p.h' -delete   # keep only the Uno's chip headers
  cp "$L/crt$MCU.o" "$L/libc.a" "$L/libm.a" "$L/lib$MCU.a" "$G/$MULTILIB/libgcc.a" "$WORK/b-arduino/"*.a "$P/lib/"
  cp "$NATIVE/avr/lib/ldscripts/$MULTILIB.xn" "$P/lib/ldscripts/"
  node "$HERE/scripts/pack.mjs" "$OUT/headers.pack" /gcc/include="$G/include" /gcc/include-fixed="$G/include-fixed" /avr/include="$P/avrinc" \
    /arduino/core="$A/cores/arduino" /arduino/variant="$A/variants/standard" \
    /arduino/libraries/Wire="$A/libraries/Wire/src" /arduino/libraries/SPI="$A/libraries/SPI/src" /arduino/libraries/EEPROM="$A/libraries/EEPROM/src" \
    /arduino/libraries/SoftwareSerial="$A/libraries/SoftwareSerial/src" /arduino/libraries/Servo="$SRC/Servo-$SERVO_VERSION/src"
  node "$HERE/scripts/pack.mjs" "$OUT/libs.pack" /lib="$P/lib"
  node "$HERE/scripts/manifest.mjs" > "$OUT/manifest.json"
  cp "$HERE/web/compiler.js" "$HERE/web/worker.js" "$HERE/web/core.js" "$OUT/"
  cp "$HERE/LICENSE" "$HERE/LICENSE-GPL-3.0.txt" "$HERE/NOTICE.md" "$OUT/" 2>/dev/null || true
  node "$HERE/scripts/finish.mjs" "$OUT"   # strip debug info; split files over 20 MiB
  du -sh "$OUT"/*
}

stages=("$@"); [ ${#stages[@]} -eq 0 ] && stages=(fetch native arduino wasm package)
for s in "${stages[@]}"; do "stage_$s"; done
