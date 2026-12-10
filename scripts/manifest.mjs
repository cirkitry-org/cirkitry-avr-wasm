// Prints dist/manifest.json: where the driver finds each program, pack and setting.
const lib = (name, include) => ({ name, include });
console.log(JSON.stringify({
  name: "cirkitry-avr-wasm",
  tools: {
    cc1plus: { js: "tools/cc1plus.mjs", wasm: "tools/cc1plus.wasm" },
    as: { js: "tools/avr-as.mjs", wasm: "tools/avr-as.wasm" },
    ld: { js: "tools/avr-ld.mjs", wasm: "tools/avr-ld.wasm" },
    objcopy: { js: "tools/avr-objcopy.mjs", wasm: "tools/avr-objcopy.wasm" },
  },
  packs: { headers: "headers.pack", libs: "libs.pack" },
  includeDirs: ["/gcc/include", "/gcc/include-fixed", "/avr/include"],
  coreDir: "/arduino/core",
  variantDir: "/arduino/variant",
  libraries: [
    lib("Servo", "/arduino/libraries/Servo"), lib("Wire", "/arduino/libraries/Wire"), lib("SPI", "/arduino/libraries/SPI"),
    lib("EEPROM", "/arduino/libraries/EEPROM"), lib("SoftwareSerial", "/arduino/libraries/SoftwareSerial"),
  ],
  defines: ["__AVR_ATmega328P__", "__AVR_DEVICE_NAME__=atmega328p", "F_CPU=16000000L", "ARDUINO=10819", "ARDUINO_AVR_UNO", "ARDUINO_ARCH_AVR"],
  cflags: ["-mmcu=avr5", "-mn-flash=1", "-mno-skip-bug", "-Os", "-std=gnu++11", "-w", "-fno-exceptions", "-fno-threadsafe-statics", "-fno-rtti", "-fno-enforce-eh-specs", "-fpermissive", "-ffunction-sections", "-fdata-sections"],
  asflags: ["-mmcu=avr5", "-mno-skip-bug"],
  ldflags: ["-mavr5", "-T", "/lib/ldscripts/avr5.xn", "-Tdata", "0x800100", "--gc-sections"],
  crt: "/lib/crtatmega328p.o",
  libDir: "/lib",
  linkLibs: ["core", "Servo", "Wire", "SPI", "SoftwareSerial", "gcc", "m", "c", "atmega328p"],
  flashLimit: 32256,
}, null, 2));
