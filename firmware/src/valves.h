#pragma once
#include <Arduino.h>
#include <driver/gpio.h>
#include <esp_timer.h>

#include "config.h"

/** ברז נסגר משני מקומות בלתי תלויים: הלוגיקה, וטיימר חומרה שפועל גם אם התוכנה נתקעה. */
class Valves {
 public:
  void begin() {
    // קובעים את הרמה הסגורה לפני שהפין הופך ליציאה, כדי שממסר הפוך לא יקפוץ בהפעלה
    for (int p : PINS) { gpio_set_level((gpio_num_t)p, level(p, false)); pinMode(p, OUTPUT); digitalWrite(p, level(p, false)); }
    esp_timer_create_args_t a = {};
    a.callback = [](void*) { closeAll(); };
    a.name = "valve_cutoff";
    ESP_ERROR_CHECK(esp_timer_create(&a, &cutoff_));
  }
  /** pin שלילי סוגר הכול. run מזהה את המנה, כדי ששתי מנות רצופות על אותו ברז יקבלו טיימר חדש. */
  void set(int pin, uint32_t ms, int64_t run = 0) {
    if (pin == open_ && run == run_) return;
    run_ = run;
    esp_timer_stop(cutoff_);
    closeAll();
    open_ = pin;
    if (pin < 0) return;
    // קודם הטיימר ורק אחר כך הברז
    if (esp_timer_start_once(cutoff_, (uint64_t)(ms + 500) * 1000) != ESP_OK) { open_ = -1; return; }
    digitalWrite(pin, level(pin, true));
  }

 private:
  static constexpr int PINS[3] = {PIN_VALVE[0], PIN_VALVE[1], PIN_MAINS};
  static void closeAll() { for (int p : PINS) digitalWrite(p, level(p, false)); }
  static int level(int pin, bool open) { return open != (pin == PIN_MAINS ? MAINS_ACTIVE_LOW : TANK_ACTIVE_LOW) ? HIGH : LOW; }
  esp_timer_handle_t cutoff_ = nullptr;
  int open_ = -1;
  int64_t run_ = 0;
};
