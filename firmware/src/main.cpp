// הבקר של AquaMind. שתי משימות נפרדות:
//   control: חיישנים, החלטות וברזים. לא תלויה ברשת
//   network: Wi-Fi ו-Firebase. מותר לה להיתקע
#include <Arduino.h>
#include <ArduinoJson.h>
#include <Preferences.h>
#include <WiFi.h>
#include <esp_task_wdt.h>

#include <KitCore.h>
#include <cmath>
#include <map>

#include "cloud.h"
#include "config.h"
#include "secrets.h"
#include "sensors.h"
#include "valves.h"

using namespace kit;
static const char* const CH[2] = {"a", "b"};

static Board board;
static Channel* channel[2];
static Valves valves;
static Float tank;
static Ambient ambient;
static Preferences nvs;

static SemaphoreHandle_t lock;               // שומר על כל מה שמשותף לשתי המשימות
static std::vector<Command> inbox[2];
static double raw[2] = {NAN, NAN};
static bool tankEmpty = true;
static uint8_t sensorsSeen = 0;
static uint32_t boots = 0;
static int64_t clockOffset = 0;              // הלוגיקה רצה על הזמן מאז ההפעלה, שלא קופץ. מוסיפים רק בדיווח לענן
static bool clockSet = false;

static int64_t uptimeMs() { return esp_timer_get_time() / 1000; }
static int64_t wall(int64_t t) { return t + clockOffset; }

static void syncClock() {
  timeval tv; gettimeofday(&tv, nullptr);
  if (tv.tv_sec < 1700000000) return;
  clockOffset = (int64_t)tv.tv_sec * 1000 + tv.tv_usec / 1000 - uptimeMs();
  clockSet = true;
}

// ---- שמירה שעומדת באיפוס ----
static void saveState(int i, double extraSec) {
  const Persistent& s = channel[i]->saved;
  struct { double used, open; int32_t day, noRise; uint8_t unsettled; } d = {s.usedSec + extraSec, s.openSec, s.usedDay, s.noRise, channel[i]->unsettled()};
  nvs.putBytes(i ? "state_b" : "state_a", &d, sizeof d);
}
static void loadState(int i) {
  struct { double used, open; int32_t day, noRise; uint8_t unsettled; } d;
  if (nvs.getBytes(i ? "state_b" : "state_a", &d, sizeof d) == sizeof d) {
    channel[i]->saved = {d.used, d.day, d.noRise, d.open};
    if (d.unsettled) channel[i]->holdAfterReset(uptimeMs());
  }
  struct { Profile p; Calibration c; } cfg;
  if (nvs.getBytes(i ? "cfg_b" : "cfg_a", &cfg, sizeof cfg) == sizeof cfg) { channel[i]->profile = cfg.p; channel[i]->calibration = cfg.c; }
}
static void saveConfig(int i) {
  struct { Profile p; Calibration c; } cfg = {channel[i]->profile, channel[i]->calibration};
  nvs.putBytes(i ? "cfg_b" : "cfg_a", &cfg, sizeof cfg);
}

// ---- control ----
static void control(void*) {
  esp_task_wdt_add(nullptr);
  uint32_t sampledAt = 0, ambientAt = 0;
  bool first = true, wasDown[2] = {false, false};
  uint32_t downAt[2] = {0, 0};
  int buttonSeq = 0;
  for (;;) {
    esp_task_wdt_reset();
    const bool fast = channel[0]->pausedUntil() || (PLANTS > 1 && channel[1]->pausedUntil());
    if (first || (!board.open && millis() - sampledAt >= (fast ? SAMPLE_FAST_MS : SAMPLE_MS))) {
      double v[2] = {NAN, NAN};
      for (int i = 0; i < PLANTS; i++) v[i] = readSoil(i);
      sampledAt = millis();
      xSemaphoreTake(lock, portMAX_DELAY);
      for (int i = 0; i < PLANTS; i++) raw[i] = v[i];
      xSemaphoreGive(lock);
      first = false;
    }
    if (!board.open && millis() - ambientAt >= SAMPLE_MS) {
      ambientAt = millis();
      ambient.scan();
      ambient.read();
      if ((sensorsSeen | ambient.found) != sensorsSeen) { sensorsSeen |= ambient.found; nvs.putUChar("sensors", sensorsSeen); }
    }

    xSemaphoreTake(lock, portMAX_DELAY);
    syncClock();
    tankEmpty = tank.empty();
    Input in{};
    in.now = uptimeMs();
    in.tankEmpty = tankEmpty;
    int open = -1; uint32_t openMs = 0; int64_t runId = 0;
    for (int i = 0; i < PLANTS; i++) {
      Channel& c = *channel[i];
      if (clockSet) {
        const time_t t = wall(in.now) / 1000; tm l; localtime_r(&t, &l);
        in.day = (l.tm_year + 1900) * 400 + l.tm_mon * 31 + l.tm_mday; in.hour = l.tm_hour;
      } else {
        // בלי שעה לא מאפסים את התקרה היומית, חוץ מפעם ב-24 שעות של פעולה רצופה
        static int base[2] = {-1, -1};
        if (base[i] < 0) base[i] = std::max(0, c.saved.usedDay);
        in.day = base[i] + (int)(uptimeMs() / 86400000); in.hour = 0;
      }
      in.raw = raw[i];

      const bool down = digitalRead(PIN_BUTTON[i]) == LOW;
      if (down && !wasDown[i]) downAt[i] = millis();
      if (!down && wasDown[i] && millis() - downAt[i] > 50)
        inbox[i].push_back({"btn-" + std::to_string(++buttonSeq), "dose", Actuator::Tank, c.profile.doseSec, in.now, false});
      wasDown[i] = down;

      const bool was = c.isOpen(), wasUnsettled = c.unsettled();
      const int wasNoRise = c.saved.noRise; const int64_t wasEnd = was ? c.endsAt() : 0;
      c.tick(in, inbox[i]);
      inbox[i].clear();
      if (c.isOpen() && (!was || c.endsAt() != wasEnd)) saveState(i, (c.endsAt() - in.now) / 1000.0);  // מחייבים מראש, למקרה של איפוס באמצע
      else if (c.isOpen() != was || c.unsettled() != wasUnsettled || c.saved.noRise != wasNoRise) saveState(i, 0);
      if (c.isOpen()) {
        open = c.openActuator() == Actuator::Mains ? PIN_MAINS : PIN_VALVE[i];
        runId = wall(c.endsAt());
        openMs = (uint32_t)std::max<int64_t>(0, c.endsAt() - in.now);
      }
    }
    valves.set(open, openMs, runId);
    xSemaphoreGive(lock);
    vTaskDelay(pdMS_TO_TICKS(100));
  }
}

// ---- network ----
static double number(JsonVariantConst v) { return v.is<double>() ? v.as<double>() : NAN; }

static void applyDown(const String& json) {
  JsonDocument doc;
  if (deserializeJson(doc, json)) return;
  xSemaphoreTake(lock, portMAX_DELAY);
  for (int i = 0; i < PLANTS; i++) {
    JsonObjectConst d = doc[CH[i]];
    Channel& c = *channel[i];
    bool changed = false;
    const double lo = number(d["profile"]["minMoisture"]), hi = number(d["profile"]["maxMoisture"]), sec = number(d["profile"]["doseSec"]);
    if (lo >= 5 && hi <= 95 && hi - lo >= 5 && sec >= 1 && sec <= MAX_DOSE_SEC &&
        (lo != c.profile.minMoisture || hi != c.profile.maxMoisture || sec != c.profile.doseSec)) { c.profile = {lo, hi, sec}; changed = true; }
    const double dry = number(d["calibration"]["dry"]), wet = number(d["calibration"]["wet"]);
    if (std::fabs(dry - wet) >= 100 && (dry != c.calibration.dry || wet != c.calibration.wet)) { c.calibration = {dry, wet}; changed = true; }
    if (changed) saveConfig(i);
    if (clockSet) {  // בלי שעה אי אפשר לדעת אם פקודה ישנה
      for (JsonPairConst kv : d["commands"].as<JsonObjectConst>()) {
        const std::string id = kv.key().c_str();
        JsonObjectConst m = kv.value();
        if (c.outcomes.count(id)) continue;
        bool queued = false;
        for (const auto& q : inbox[i]) queued |= q.id == id;
        if (queued) continue;
        // פקודה מלפני ההפעלה האחרונה אולי כבר בוצעה, ופקודה "מהעתיד" תוכל לרוץ פעמיים. שתיהן נדחות
        const std::string action = m["action"] | "";
        const int64_t up = uptimeMs();
        int64_t issued = (m["issuedAt"] | (int64_t)0) - clockOffset;
        if (action == "stop" && issued > up) issued = up;
        else if (issued < 0 || issued > up + 5000) issued = up - COMMAND_TTL_MS - 1;
        inbox[i].push_back({id, action, strcmp(m["actuator"] | "tank", "mains") ? Actuator::Tank : Actuator::Mains,
                                         m["durationSec"] | 0.0, issued, m["measure"] | false});
      }
    }
  }
  xSemaphoreGive(lock);
}

struct Sent { int seq[2] = {0, 0}; int64_t doseAt[2] = {0, 0}; std::vector<std::string> ids[2]; };
static std::map<std::string, uint32_t> uploaded[2];  // מתי דיווחנו על כל פקודה
static uint32_t historyAt = 0;

static String buildUp(Sent& sent, bool history) {
  JsonDocument doc;
  xSemaphoreTake(lock, portMAX_DELAY);
  const int64_t now = wall(uptimeMs());
  doc["lastSeen"][".sv"] = "timestamp";
  JsonObject have = doc["sensors"].to<JsonObject>();
  have["light"] = (sensorsSeen & Ambient::LIGHT) != 0;
  have["air"] = (sensorsSeen & Ambient::AIR) != 0;
  auto put = [](JsonObject o, const char* k, double v, int digits) { if (std::isfinite(v)) o[k] = serialized(String(v, digits)); };
  JsonObject amb = doc["ambient"].to<JsonObject>();
  put(amb, "light", ambient.lux, 0); put(amb, "airTemp", ambient.temp, 1); put(amb, "airHumidity", ambient.humidity, 0);
  doc["tankEmpty"] = tankEmpty;
  doc["mains"] = HAS_MAINS;
  for (int i = 0; i < PLANTS; i++) {
    const Channel& c = *channel[i];
    const String p = String(CH[i]) + "/";
    JsonObject l = doc[p + "latest"].to<JsonObject>();
    l["at"] = now; put(l, "raw", raw[i], 0); put(l, "moisture", c.moisture(), 1);
    JsonObject s = doc[p + "state"].to<JsonObject>();
    if (c.isOpen()) { s["running"]["actuator"] = name(c.openActuator()); s["running"]["endsAt"] = wall(c.endsAt()); s["running"]["auto"] = c.automatic(); }
    if (c.pausedUntil()) s["pausedUntil"] = wall(c.pausedUntil());
    s["openSec"] = c.saved.openSec;
    s["decision"]["why"] = c.why(); put(s["decision"], "moisture", c.moisture(), 1); s["decision"]["threshold"] = c.profile.minMoisture;
    for (const Event& e : c.events) {
      JsonObject o = doc[p + "events/" + boots + "_" + e.seq].to<JsonObject>();
      o["type"] = e.type; o["at"] = wall(e.at);
      if (!e.actuator.empty()) o["actuator"] = e.actuator;
      if (!e.reason.empty()) o["reason"] = e.reason;
      if (e.hasDose) { o["seconds"] = e.seconds; o["auto"] = e.automatic; }
      if (e.hasLevel) { put(o, "moisture", e.moisture, 1); o["threshold"] = e.threshold; }
      sent.seq[i] = e.seq;
    }
    for (const DoseResult& d : c.doses) {
      sent.doseAt[i] = d.at;
      JsonObject o = doc[p + "doses/" + String((long long)wall(d.at))].to<JsonObject>();
      o["at"] = wall(d.at); o["actuator"] = d.actuator; o["seconds"] = d.seconds; o["rawBefore"] = d.rawBefore; o["rawAfter"] = d.rawAfter;
    }
    for (const auto& kv : c.outcomes) {
      if (kv.first.rfind("btn-", 0) == 0) continue;
      const auto it = uploaded[i].find(kv.first);
      if (it != uploaded[i].end() && kv.second.status != "done") continue;
      if (it != uploaded[i].end() && it->second & 1) continue;  // הסטטוס הסופי כבר נשלח
      JsonObject o = doc[p + "results/" + kv.first.c_str()].to<JsonObject>();
      o["status"] = kv.second.status;
      if (!kv.second.reason.empty()) o["reason"] = kv.second.reason;
      sent.ids[i].push_back(kv.first);
    }
    if (history && std::isfinite(raw[i]) && !c.pausedUntil()) {
      JsonObject h = doc[p + "history/" + String((long long)(now / 1000))].to<JsonObject>();
      h["at"] = now; h["raw"] = raw[i];
    }
  }
  xSemaphoreGive(lock);
  String out; serializeJson(doc, out);
  return out;
}

/** מוחקים רק מה שהגיע לענן. מה שלא נשלח נשאר ויישלח כשהחיבור יחזור. */
static void confirmUp(const Sent& sent) {
  xSemaphoreTake(lock, portMAX_DELAY);
  const uint32_t t = millis();
  for (int i = 0; i < PLANTS; i++) {
    Channel& c = *channel[i];
    c.events.erase(std::remove_if(c.events.begin(), c.events.end(), [&](const Event& e) { return e.seq <= sent.seq[i]; }), c.events.end());
    c.doses.erase(std::remove_if(c.doses.begin(), c.doses.end(), [&](const DoseResult& d) { return d.at <= sent.doseAt[i]; }), c.doses.end());
    for (const auto& id : sent.ids[i]) {
      const auto o = c.outcomes.find(id);
      uploaded[i][id] = o != c.outcomes.end() && o->second.status != "accepted" ? (t | 1) : (t & ~1u);
    }
    // שוכחים פקודה רק דקה אחרי שדווחה כגמורה. עד אז היא כבר ישנה מכדי להתבצע שוב
    for (auto it = uploaded[i].begin(); it != uploaded[i].end();) {
      if ((it->second & 1) && (int32_t)(t - it->second) > 60000) { c.outcomes.erase(it->first); it = uploaded[i].erase(it); } else ++it;
    }
  }
  xSemaphoreGive(lock);
}

static String signature() {  // משתנה כשיש משהו שכדאי לדווח עליו מיד
  String s;
  xSemaphoreTake(lock, portMAX_DELAY);
  for (int i = 0; i < PLANTS; i++) {
    const Channel& c = *channel[i];
    s += c.why().c_str(); s += c.isOpen(); s += c.pausedUntil() != 0; s += (int)c.outcomes.size(); s += ','; s += (int)c.events.size(); s += ';';
    for (const auto& kv : c.outcomes) s += kv.second.status[0];
  }
  s += tankEmpty;
  xSemaphoreGive(lock);
  return s;
}

static void network(void*) {
  Cloud cloud;
  WiFi.mode(WIFI_STA);
  WiFi.setAutoReconnect(true);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  configTzTime(TZ_ISRAEL, "pool.ntp.org", "time.google.com");
  uint32_t reportedAt = 0, retriedAt = 0;
  String last;
  for (;;) {
    if (WiFi.status() != WL_CONNECTED) {
      if (millis() - retriedAt > 30000) { retriedAt = millis(); WiFi.disconnect(); WiFi.begin(WIFI_SSID, WIFI_PASSWORD); }
      vTaskDelay(pdMS_TO_TICKS(500));
      continue;
    }
    String down;
    if (cloud.getDown(down)) applyDown(down);
    vTaskDelay(pdMS_TO_TICKS(250));  // נותנים ל-control להגיב לפני הדיווח
    const String sig = signature();
    const bool fast = channel[0]->pausedUntil() || channel[PLANTS - 1]->pausedUntil();
    if (clockSet && (sig != last || fast || millis() - reportedAt >= REPORT_MS)) {
      Sent sent;
      const bool history = (!historyAt || millis() - historyAt >= 3600000);
      if (cloud.patchUp(buildUp(sent, history))) {
        confirmUp(sent);
        last = signature(); reportedAt = millis();
        if (history) historyAt = millis() | 1;
      }
    }
    vTaskDelay(pdMS_TO_TICKS(fast ? 500 : POLL_MS));
  }
}

void setup() {
  valves.begin();  // לפני הכול
  Serial.begin(115200);
  beginSoil();
  tank.begin();
  for (int p : PIN_BUTTON) pinMode(p, INPUT_PULLUP);
  ambient.begin();
  nvs.begin("aquamind", false);
  boots = nvs.getUInt("boots", 0) + 1;
  nvs.putUInt("boots", boots);
  sensorsSeen = nvs.getUChar("sensors", 0) | ambient.found;
  lock = xSemaphoreCreateMutex();
  for (int i = 0; i < PLANTS; i++) {
    channel[i] = new Channel(board, {30, 60, 5}, {SOIL_DRY_MV, SOIL_WET_MV}, HAS_MAINS && i == 0);
    loadState(i);
  }
  const esp_task_wdt_config_t wdt = {.timeout_ms = 10000, .idle_core_mask = 0, .trigger_panic = true};
  if (esp_task_wdt_reconfigure(&wdt) != ESP_OK) esp_task_wdt_init(&wdt);
  xTaskCreatePinnedToCore(control, "control", 8192, nullptr, 5, nullptr, 1);
  xTaskCreatePinnedToCore(network, "network", 16384, nullptr, 1, nullptr, 0);
}
void loop() { vTaskDelay(pdMS_TO_TICKS(1000)); }
