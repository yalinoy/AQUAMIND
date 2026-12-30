#pragma once
#include <Arduino.h>
#include <Wire.h>

#include <algorithm>
#include <cmath>

#include "config.h"

/** חיישן התנגדותי: מתח רק בזמן המדידה, כדי שהאלקטרודות לא יחלידו. מחזיר מיליוולט או NAN. */
inline double readSoil(int i) {
  digitalWrite(PIN_SOIL_POWER[i], HIGH);
  delay(80);
  uint32_t v[15];
  for (auto& x : v) { x = analogReadMilliVolts(PIN_SOIL[i]); delay(2); }
  digitalWrite(PIN_SOIL_POWER[i], LOW);
  std::sort(v, v + 15);
  return v[7] < 50 ? NAN : (double)v[7];  // קרוב לאפס: קצר או מודול בלי מתח
}
inline void beginSoil() {
  analogSetAttenuation(ADC_11db);
  for (int i = 0; i < PLANTS; i++) { pinMode(PIN_SOIL_POWER[i], OUTPUT); digitalWrite(PIN_SOIL_POWER[i], LOW); }
}

/** מצוף עם סינון של 3 שניות, כי המים מתנדנדים. עד שהקריאה יציבה: ריק. */
class Float {
 public:
  void begin() { pinMode(PIN_FLOAT, INPUT_PULLUP); since_ = millis(); }
  bool empty() {
    const bool closed = digitalRead(PIN_FLOAT) == LOW;
    const bool raw = closed != FLOAT_CLOSED_MEANS_WATER;
    if (raw != last_) { last_ = raw; since_ = millis(); }
    if (millis() - since_ > 3000) stable_ = raw;
    return stable_;
  }
 private:
  bool last_ = true, stable_ = true;
  uint32_t since_ = 0;
};

/** מזהה לבד מה מחובר ל-I2C, כך שלא צריך לשנות קוד כשמוסיפים חיישן. */
class Ambient {
 public:
  enum : uint8_t { LIGHT = 1, AIR = 2 };
  double lux = NAN, temp = NAN, humidity = NAN;
  uint8_t found = 0;

  void begin() { Wire.begin(PIN_SDA, PIN_SCL, 100000); Wire.setTimeOut(50); scan(); }
  void scan() {
    for (uint8_t a : {0x23, 0x5C}) if (ping(a)) { light_ = a; found |= LIGHT; cmd(a, {0x01}); cmd(a, {0x10}); }
    for (uint8_t a : {0x44, 0x45}) if (ping(a)) { sht_ = a; found |= AIR; }
    if (!sht_ && ping(0x38)) { aht_ = 0x38; found |= AIR; cmd(0x38, {0xBE, 0x08, 0x00}); delay(10); }
  }
  void read() {
    lux = temp = humidity = NAN;
    uint8_t b[6];
    if (light_) {
      if (get(light_, b, 2)) lux = ((b[0] << 8) | b[1]) / 1.2;
      else cmd(light_, {0x10});  // נותק וחזר: להפעיל מדידה רציפה מחדש
    }
    if (sht_ && cmd(sht_, {0x24, 0x00})) {
      delay(20);
      if (get(sht_, b, 6) && crc(b) == b[2] && crc(b + 3) == b[5]) {
        temp = -45 + 175.0 * ((b[0] << 8) | b[1]) / 65535;
        humidity = 100.0 * ((b[3] << 8) | b[4]) / 65535;
      }
    } else if (aht_ && cmd(aht_, {0xAC, 0x33, 0x00})) {
      delay(85);
      if (get(aht_, b, 6) && !(b[0] & 0x80)) {
        humidity = 100.0 * (((uint32_t)b[1] << 12) | (b[2] << 4) | (b[3] >> 4)) / 1048576;
        temp = 200.0 * (((uint32_t)(b[3] & 0x0F) << 16) | (b[4] << 8) | b[5]) / 1048576 - 50;
      }
    }
  }
  static bool ping(uint8_t a) { Wire.beginTransmission(a); return Wire.endTransmission() == 0; }

 private:
  static bool cmd(uint8_t a, std::initializer_list<uint8_t> d) { Wire.beginTransmission(a); for (uint8_t x : d) Wire.write(x); return Wire.endTransmission() == 0; }
  static bool get(uint8_t a, uint8_t* b, uint8_t n) { if (Wire.requestFrom(a, n) != n) return false; for (uint8_t i = 0; i < n; i++) b[i] = Wire.read(); return true; }
  static uint8_t crc(const uint8_t* d) {
    uint8_t c = 0xFF;
    for (int i = 0; i < 2; i++) { c ^= d[i]; for (int j = 0; j < 8; j++) c = c & 0x80 ? (c << 1) ^ 0x31 : c << 1; }
    return c;
  }
  uint8_t light_ = 0, sht_ = 0, aht_ = 0;
};
