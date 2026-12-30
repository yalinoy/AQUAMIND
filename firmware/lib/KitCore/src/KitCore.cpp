#include "KitCore.h"

#include <algorithm>
#include <cmath>

namespace kit {

const char* name(Actuator a) { return a == Actuator::Tank ? "tank" : "mains"; }
bool validMoisture(double m) { return std::isfinite(m) && m >= 0 && m <= 100; }

double toPercent(double raw, const Calibration& c) {
  const double p = ((raw - c.dry) / (c.wet - c.dry)) * 100;
  if (p <= 0 && p >= -5) return 0;
  if (p > 100 && p <= 105) return 100;
  return p;
}

Channel::Channel(Board& board, Profile p, Calibration c, bool hasMains)
    : profile(p), calibration(c), board_(board), hasMains_(hasMains) {}

void Channel::tick(const Input& in, const std::vector<Command>& inbox) {
  now_ = in.now; day_ = in.day; hour_ = in.hour; raw_ = in.raw; tankEmpty_ = in.tankEmpty;
  if (lastTick_ < 0) { lastTick_ = now_; checkedDay_ = day_; }
  if (running_ && run_.actuator == Actuator::Tank) {
    const int64_t open = std::min(now_, run_.endsAt) - std::max(lastTick_, run_.startedAt);
    if (open > 0) saved.openSec += open / 1000.0;
  }
  if (day_ != saved.usedDay) { saved.usedDay = day_; saved.usedSec = 0; }
  if (pausedUntil_ && now_ >= pausedUntil_) pausedUntil_ = 0;

  // ההגנות קודמות לכול
  if (tankEmpty_ && !wasEmpty_) { Event e; e.type = "tank_empty"; log(e); }
  wasEmpty_ = tankEmpty_;
  if (running_ && run_.actuator == Actuator::Tank && tankEmpty_) finish("tank_empty");
  else if (running_ && now_ >= run_.endsAt) finish("");

  // עצירה והשהיה לפני מנות, כדי שפקודות שהגיעו יחד לא יפתחו ברז
  std::vector<Command> fresh;
  for (const auto& c : inbox) if (!outcomes.count(c.id)) fresh.push_back(c);
  for (const auto& c : fresh) if (c.action == "stop") stop(c, fresh);
  for (const auto& c : fresh) if (c.action == "pause" || c.action == "resume") pause(c);
  for (const auto& c : fresh) if (c.action == "dose" && !outcomes.count(c.id)) handleDose(c);

  settle();
  autoWater();
  dailyCheck();
  lastTick_ = now_;
}

std::string Channel::blocked(Actuator a, double sec, bool measure) const {
  if (a == Actuator::Mains && !hasMains_) return "no_mains";
  if (!std::isfinite(sec) || sec <= 0 || sec > MAX_DOSE_SEC) return "bad_duration";
  if (board_.open) return "busy";
  if (pausedUntil_) return "paused";
  if (!measure && !validMoisture(moisture())) return "sensor_fault";
  if (a == Actuator::Tank && tankEmpty_) return "tank_empty";
  if (saved.usedSec + sec > DAILY_LIMIT_SEC) return "daily_limit";
  return "";
}

void Channel::handleDose(const Command& c) {
  if (now_ - c.issuedAt > COMMAND_TTL_MS) { outcomes[c.id] = {"expired", "too_old"}; return; }
  const std::string reason = blocked(c.actuator, c.durationSec, c.measure);
  if (!reason.empty()) {
    outcomes[c.id] = {"rejected", reason};
    Event e; e.type = "rejected"; e.actuator = name(c.actuator); e.reason = reason; log(e);
    return;
  }
  start(c.actuator, c.durationSec, c.id, c.measure);
  outcomes[c.id] = {"accepted", ""};
}

void Channel::stop(const Command& c, const std::vector<Command>& inbox) {
  if (running_ && now_ - c.issuedAt <= COMMAND_TTL_MS) finish("stopped");
  for (const auto& d : inbox)
    if (d.action == "dose" && d.issuedAt <= c.issuedAt) outcomes[d.id] = {"done", "stopped"};
  outcomes[c.id] = {"done", ""};
}

void Channel::pause(const Command& c) {
  if (now_ - c.issuedAt > COMMAND_TTL_MS) { outcomes[c.id] = {"expired", "too_old"}; return; }
  if (c.action == "pause") {
    if (running_) finish("stopped");
    pausedUntil_ = now_ + PAUSE_MS;
  } else {
    pausedUntil_ = 0;
  }
  outcomes[c.id] = {"done", ""};
}

void Channel::settle() {
  if (!soaking_ || now_ < soak_.until) return;
  soaking_ = false;
  if (!soak_.learn || pausedUntil_ || !validMoisture(moisture())) return;
  if (moisture() - toPercent(soak_.rawBefore, calibration) < MIN_RISE) {
    saved.noRise++;
    Event e; e.type = "no_rise"; log(e);
    return;
  }
  saved.noRise = 0;
  doses.push_back({now_, soak_.actuator, soak_.seconds, soak_.rawBefore, raw_});
  if (doses.size() > 20) doses.erase(doses.begin());
}

void Channel::autoWater() {
  const double m = moisture();
  if (running_) { why_ = "watering"; return; }
  if (pausedUntil_) { why_ = "paused"; return; }
  if (soaking_) { why_ = "soaking"; return; }
  if (validMoisture(m) && m >= profile.minMoisture) { held_.clear(); why_ = "above_min"; return; }
  const std::string why = saved.noRise >= MAX_NO_RISE ? "no_rise" : blocked(Actuator::Tank, profile.doseSec, false);
  if (!why.empty()) {
    if (why != "busy") {
      if (held_ != why) {
        Event e; e.type = "held"; e.reason = why; e.hasLevel = true; e.moisture = m; e.threshold = profile.minMoisture; log(e);
      }
      held_ = why;
    }
    why_ = why;
    return;
  }
  held_.clear();
  start(Actuator::Tank, profile.doseSec, "", false);
  why_ = "watering";
}

void Channel::dailyCheck() {
  if (day_ == checkedDay_ || hour_ < 8) return;
  checkedDay_ = day_;
  Event e; e.type = "check"; e.hasLevel = true; e.moisture = moisture(); e.threshold = profile.minMoisture; log(e);
}

void Channel::start(Actuator a, double sec, const std::string& id, bool measure) {
  running_ = true;
  run_ = {a, now_, now_ + (int64_t)std::llround(sec * 1000), id, measure, moisture()};
  board_.open = this;
  // לומדים רק ממנה נקייה: לתוך העציץ, ולא בזמן שמנה קודמת עוד נספגת
  if (!measure) {
    soak_ = {run_.endsAt + SOAK_MS, !soaking_, name(a), sec, raw_};
    soaking_ = true;
  }
}

void Channel::finish(const std::string& reason) {
  const int seconds = (int)std::floor((std::min(now_, run_.endsAt) - run_.startedAt) / 1000.0 + 0.5);
  saved.usedSec += seconds;
  running_ = false;
  board_.open = nullptr;
  if (!reason.empty() && soaking_) soak_.learn = false;
  if (!run_.commandId.empty()) outcomes[run_.commandId] = {"done", reason};
  Event e;
  e.type = reason.empty() ? "dose_done" : "dose_stopped";
  e.actuator = name(run_.actuator); e.reason = reason;
  e.hasDose = true; e.automatic = run_.commandId.empty(); e.seconds = seconds;
  e.hasLevel = true; e.moisture = run_.moisture; e.threshold = profile.minMoisture;
  log(e);
}

void Channel::log(Event e) {
  e.at = now_;
  e.seq = ++seq_;
  events.push_back(e);
  if (events.size() > 50) events.erase(events.begin());
}

}  // namespace kit
