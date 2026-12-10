# Exact versions of every source this compiler is built from. Change them here only.
# The build writes the SHA-256 of every downloaded file to dist/SOURCES.lock.
EMSDK_VERSION=3.1.74
BINUTILS_VERSION=2.43.1
GCC_VERSION=14.2.0
GMP_VERSION=6.3.0
MPFR_VERSION=4.2.1
MPC_VERSION=1.3.1
AVRLIBC_VERSION=2.2.1
ARDUINO_AVR_VERSION=1.8.6
SERVO_VERSION=1.2.2

GNU_MIRROR=https://ftpmirror.gnu.org
BINUTILS_URL=$GNU_MIRROR/binutils/binutils-$BINUTILS_VERSION.tar.xz
GCC_URL=$GNU_MIRROR/gcc/gcc-$GCC_VERSION/gcc-$GCC_VERSION.tar.xz
GMP_URL=$GNU_MIRROR/gmp/gmp-$GMP_VERSION.tar.xz
MPFR_URL=$GNU_MIRROR/mpfr/mpfr-$MPFR_VERSION.tar.xz
MPC_URL=$GNU_MIRROR/mpc/mpc-$MPC_VERSION.tar.gz
AVRLIBC_URL=https://github.com/avrdudes/avr-libc/releases/download/avr-libc-${AVRLIBC_VERSION//./_}-release/avr-libc-$AVRLIBC_VERSION.tar.bz2
ARDUINO_AVR_URL=https://github.com/arduino/ArduinoCore-avr/archive/refs/tags/$ARDUINO_AVR_VERSION.tar.gz
SERVO_URL=https://github.com/arduino-libraries/Servo/archive/refs/tags/$SERVO_VERSION.tar.gz

MCU=atmega328p
MULTILIB=avr5
