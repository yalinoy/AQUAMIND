// לוגיקת ההשקיה של צמח אחד. בלי Arduino, כדי שאפשר יהיה לבדוק אותה במחשב.
// חייבת להתנהג בדיוק כמו src/sim/SimKit.ts באפליקציה. הבדיקה: firmware/test_host/run.sh
#pragma once
#include <cstdint>
#include <map>
#include <string>
#include <vector>

namespace kit {

constexpr double MAX_DOSE_SEC = 10;
constexpr double DAILY_LIMIT_SEC = 60;
constexpr int64_t COMMAND_TTL_MS = 30000;
constexpr int64_t SOAK_MS = 10 * 60000;
constexpr int64_t PAUSE_MS = 10 * 60000;
constexpr int MAX_NO_RISE = 2;
constexpr double MIN_RISE = 1;

enum class Actuator { Tank, Mains };
struct Calibration { double dry, wet; };
struct Profile { double minMoisture, maxMoisture, doseSec; };
struct Command {
  std::string id;
  std::string action;  // dose | stop | pause | resume
  Actuator actuator;
  double durationSec;
  int64_t issuedAt;
  bool measure;
};
struct Outcome { std::string status, reason; };
struct Event {
  std::string type;
  int64_t at = 0;
  int seq = 0;
  std::string actuator, reason;
  bool hasDose = false, automatic = false;
  int seconds = 0;
  bool hasLevel = false;
  double moisture = 0, threshold = 0;
};
struct DoseResult { int64_t at; std::string actuator; double seconds, rawBefore, rawAfter; };

class Channel;
/** שני הצמחים על אותו בקר חולקים מיכל, ורק ברז אחד פתוח בכל רגע. */
struct Board { Channel* open = nullptr; };

/** מה שחייב לשרוד איפוס, כדי שתקלה חוזרת לא תעקוף את התקרה היומית. */
struct Persistent { double usedSec = 0; int usedDay = -1; int noRise = 0; double openSec = 0; };

struct Input {
  int64_t now;      // מילישניות
  int day, hour;    // לפי שעון מקומי
  double raw;       // NAN כשאין קריאה
  bool tankEmpty;
};

const char* name(Actuator a);
bool validMoisture(double m);
double toPercent(double raw, const Calibration& c);

class Channel {
 public:
  Channel(Board& board, Profile p, Calibration c, bool hasMains);

  void tick(const Input& in, const std::vector<Command>& inbox);

  Profile profile;
  Calibration calibration;
  Persistent saved;

  /** אחרי איפוס באמצע השקיה, ספיגה או כיול: לא משקים אוטומטית עד שעובר זמן ספיגה מלא. */
  void holdAfterReset(int64_t now) { soaking_ = true; soak_ = {now + SOAK_MS, false, "tank", 0, 0}; }
  bool unsettled() const { return running_ || soaking_ || pausedUntil_; }

  bool isOpen() const { return running_; }
  Actuator openActuator() const { return run_.actuator; }
  int64_t endsAt() const { return run_.endsAt; }
  bool automatic() const { return run_.commandId.empty(); }
  int64_t pausedUntil() const { return pausedUntil_; }
  double moisture() const { return toPercent(raw_, calibration); }
  const std::string& why() const { return why_; }

  /** מה שמחכה להישלח לענן. מתרוקן רק אחרי שליחה מוצלחת. */
  std::vector<Event> events;
  std::vector<DoseResult> doses;
  std::map<std::string, Outcome> outcomes;

 private:
  struct Running { Actuator actuator; int64_t startedAt, endsAt; std::string commandId; bool measure; double moisture; };
  struct Soak { int64_t until; bool learn; std::string actuator; double seconds, rawBefore; };

  std::string blocked(Actuator a, double sec, bool measure) const;
  void handleDose(const Command& c);
  void stop(const Command& c, const std::vector<Command>& inbox);
  void pause(const Command& c);
  void settle();
  void autoWater();
  void dailyCheck();
  void start(Actuator a, double sec, const std::string& id, bool measure);
  void finish(const std::string& reason);
  void log(Event e);

  Board& board_;
  bool hasMains_;
  bool running_ = false;
  Running run_{};
  bool soaking_ = false;
  Soak soak_{};
  int64_t pausedUntil_ = 0;
  int64_t now_ = 0, lastTick_ = -1;
  int day_ = 0, hour_ = 0, checkedDay_ = -1;
  double raw_ = 0;
  bool tankEmpty_ = false, wasEmpty_ = false;
  std::string held_, why_ = "above_min";
  int seq_ = 0;
};

}  // namespace kit
