// בודק כל רכיב לבד דרך ה-Serial Monitor (115200). בלי Wi-Fi ובלי Firebase.
#include <Arduino.h>

#include "../src/config.h"
#include "../src/sensors.h"
#include "../src/valves.h"

static Valves valves;
static Ambient ambient;

static void menu() {
  Serial.println("\n=== AquaMind bring-up ===");
  Serial.println("i  I2C scan + light / air sensors");
  Serial.println("a  soil sensor A (dry in air = high mV, wet = low mV)");
  Serial.println("b  soil sensor B");
  Serial.println("f  float switch");
  Serial.println("t  buttons");
  Serial.println("1  open valve A for 2 s");
  Serial.println("2  open valve B for 2 s");
  Serial.println("5  open valve A for 5 s into a cup (measure ml)");
  Serial.println("m  open 12V mains valve for 2 s");
}
static void open(int pin, uint32_t ms) {
  Serial.printf("GPIO%d HIGH for %u ms\n", pin, (unsigned)ms);
  valves.set(pin, ms); delay(ms); valves.set(-1, 0);
  Serial.println("closed");
}
static void soil(int i) {
  for (int n = 0; n < 10; n++) { Serial.printf("soil %c: %.0f mV\n", 'A' + i, readSoil(i)); delay(500); }
}
void setup() {
  valves.begin();
  Serial.begin(115200);
  beginSoil();
  pinMode(PIN_FLOAT, INPUT_PULLUP);
  for (int p : PIN_BUTTON) pinMode(p, INPUT_PULLUP);
  ambient.begin();
  delay(500);
  menu();
}
void loop() {
  if (!Serial.available()) { delay(20); return; }
  switch (Serial.read()) {
    case 'i':
      for (int a = 1; a < 127; a++) if (Ambient::ping(a)) Serial.printf("I2C device at 0x%02X\n", a);
      ambient.scan(); delay(200); ambient.read();
      Serial.printf("light %.0f lux, air %.1f C, humidity %.0f%% (nan = not connected)\n", ambient.lux, ambient.temp, ambient.humidity);
      break;
    case 'a': soil(0); break;
    case 'b': soil(1); break;
    case 'f':
      for (int n = 0; n < 20; n++) {
        const bool closed = digitalRead(PIN_FLOAT) == LOW;
        Serial.printf("float %s -> %s\n", closed ? "closed" : "open", closed == FLOAT_CLOSED_MEANS_WATER ? "WATER" : "EMPTY");
        delay(500);
      }
      break;
    case 't': for (int n = 0; n < 20; n++) { Serial.printf("button A %d, B %d (0 = pressed)\n", digitalRead(PIN_BUTTON[0]), digitalRead(PIN_BUTTON[1])); delay(300); } break;
    case '1': open(PIN_VALVE[0], 2000); break;
    case '2': open(PIN_VALVE[1], 2000); break;
    case '5': open(PIN_VALVE[0], 5000); break;
    case 'm': open(PIN_MAINS, 2000); break;
    case '\n': case '\r': case ' ': return;
    default: break;
  }
  menu();
}
