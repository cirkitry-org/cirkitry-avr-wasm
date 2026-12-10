// Self-test for a finished build in ./dist: compile sketches with OUR WebAssembly compiler, then run
// the results on a simulated ATmega328P (avr8js) and check what the pins do. Exits non-zero on failure.
import { readFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { CPU, avrInstruction, AVRIOPort, portBConfig, AVRTimer, timer0Config, timer1Config, timer2Config, AVRUSART, usart0Config, PinState } from "avr8js";
import { createCompiler } from "../web/core.js";

const base = pathToFileURL(new URL("../dist/", import.meta.url).pathname).href;
const compiler = createCompiler({ base, load: async (u) => new Uint8Array(readFileSync(fileURLToPath(u))) });
let failed = 0;
const check = (name, ok, detail) => { console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  " + detail : ""}`); if (!ok) failed++; };

function run(hex, seconds, pinBit) {
  const prog = new Uint16Array(0x4000), bytes = new Uint8Array(prog.buffer);
  for (const l of hex.split(/\r?\n/)) { if (l[0] !== ":" || l.slice(7, 9) !== "00") continue; const n = parseInt(l.slice(1, 3), 16), a = parseInt(l.slice(3, 7), 16); for (let i = 0; i < n; i++) bytes[a + i] = parseInt(l.slice(9 + 2 * i, 11 + 2 * i), 16); }
  const cpu = new CPU(prog), pb = new AVRIOPort(cpu, portBConfig); new AVRTimer(cpu, timer0Config); new AVRTimer(cpu, timer1Config); new AVRTimer(cpu, timer2Config);
  const u = new AVRUSART(cpu, usart0Config, 16e6); let serial = ""; u.onByteTransmit = (b) => (serial += String.fromCharCode(b));
  const edges = []; let last = null;
  pb.addListener(() => { const s = pb.pinState(pinBit) === PinState.High; if (s !== last) { edges.push(cpu.cycles / 16e6); last = s; } });
  while (cpu.cycles < 16e6 * seconds) { avrInstruction(cpu); cpu.tick(); }
  return { edges, serial };
}

const blink = await compiler.compile(`void setup(){ pinMode(13, OUTPUT); Serial.begin(9600); }\nvoid loop(){ digitalWrite(13, HIGH); Serial.println("on"); delay(500); digitalWrite(13, LOW); delay(500); }`);
check("blink compiles", blink.ok, blink.ok ? `${blink.flash} bytes` : JSON.stringify(blink.errors));
if (!blink.ok && blink.log) console.log("---- tool log (last 40 lines) ----\n" + blink.log.trim().split("\n").slice(-40).join("\n") + "\n----");
if (blink.ok) {
  const r = run(blink.hex, 2.1, 5), gaps = r.edges.slice(2).map((t, i) => t - r.edges[i + 1]);
  check("blink toggles every 0.5 s", gaps.length >= 3 && gaps.every((g) => Math.abs(g - 0.5) < 0.01), gaps.map((g) => g.toFixed(3)).join(","));
  check("blink prints on serial", r.serial.startsWith("on\r\non"), JSON.stringify(r.serial.slice(0, 12)));
}
const helper = await compiler.compile(`void setup(){ pinMode(13, OUTPUT); }\nvoid loop(){ flash(3); delay(1000); }\nvoid flash(int n){ for(int i=0;i<n;i++){ digitalWrite(13,HIGH); delay(100); digitalWrite(13,LOW); delay(100);} }`);
check("function used before it is written", helper.ok, helper.ok ? "" : JSON.stringify(helper.errors));
const servo = await compiler.compile(`#include <Servo.h>\nServo s;\nvoid setup(){ s.attach(6); }\nvoid loop(){ s.write(90); delay(20); }`);
check("Servo library links", servo.ok, servo.ok ? "" : JSON.stringify(servo.errors));
const typo = await compiler.compile(`void setup(){ pinMode(13, OUTPUT) }\nvoid loop(){}`);
check("typo gives line 1 error", !typo.ok && typo.errors[0].line === 1 && /expected ';'/.test(typo.errors[0].text), JSON.stringify(typo.errors));
const noloop = await compiler.compile(`void setup(){}`);
check("missing loop() is explained", !noloop.ok && /setup\(\) and a loop\(\)/.test(noloop.errors[0].text));
process.exit(failed ? 1 : 0);
