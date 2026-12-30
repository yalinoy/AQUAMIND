// משווה את החלטות קוד הבקר להחלטות הסימולטור, צעד אחר צעד.
#include <cmath>
#include <fstream>
#include <iostream>
#include <memory>
#include <sstream>

#include "KitCore.h"
using namespace kit;

int main(int argc, char** argv) {
  std::ifstream f(argc > 1 ? argv[1] : "trace.txt");
  std::string line;
  std::unique_ptr<Board> board;
  std::unique_ptr<Channel> ch[2];
  int lastSeq[2] = {0, 0};
  long steps = 0, bad = 0, lineNo = 0;
  auto fail = [&](const std::string& what, const std::string& want, const std::string& got) {
    if (++bad <= 10) std::cerr << "line " << lineNo << " " << what << ": simulator=" << want << " firmware=" << got << "\n";
  };
  while (std::getline(f, line)) {
    lineNo++;
    std::istringstream s(line);
    char k; s >> k;
    if (k == 'R') {
      double d0, d1; s >> d0 >> d1;
      ch[0].reset(); ch[1].reset();
      board = std::make_unique<Board>();
      ch[0] = std::make_unique<Channel>(*board, Profile{30, 60, d0}, Calibration{3150, 1000}, true);
      ch[1] = std::make_unique<Channel>(*board, Profile{30, 60, d1}, Calibration{3150, 1000}, false);
      lastSeq[0] = lastSeq[1] = 0;
      continue;
    }
    if (k != 'T') continue;
    int i, n, tank; Input in{};
    s >> i >> in.now >> in.day >> in.hour >> in.raw >> tank >> n;
    in.tankEmpty = tank;
    std::vector<Command> box; std::vector<Outcome> want;
    while (n--) {
      std::getline(f, line); lineNo++;
      std::istringstream c(line); char x; Command m; std::string act; int meas; Outcome o;
      c >> x >> m.id >> m.action >> act >> m.durationSec >> m.issuedAt >> meas >> o.status >> o.reason;
      m.actuator = act == "tank" ? Actuator::Tank : Actuator::Mains; m.measure = meas;
      if (o.reason == "-") o.reason = "";
      box.push_back(m); want.push_back(o);
    }
    std::getline(f, line); lineNo++;
    std::istringstream e(line); char x; std::string run, why, learned; int paused, ne; double open;
    e >> x >> run >> paused >> why >> open >> learned >> ne;
    Channel& c = *ch[i];
    const size_t nd = c.doses.size(); const int64_t ld = nd ? c.doses.back().at : -1;
    c.tick(in, box);
    steps++;
    const std::string gotRun = c.isOpen() ? name(c.openActuator()) : "none";
    if (gotRun != run) fail("valve", run, gotRun);
    if ((c.pausedUntil() != 0) != (paused == 1)) fail("paused", std::to_string(paused), std::to_string(c.pausedUntil()));
    if (c.why() != why) fail("why", why, c.why());
    if (std::fabs(c.saved.openSec - open) > 0.01) fail("openSec", std::to_string(open), std::to_string(c.saved.openSec));
    const bool gotLearn = !c.doses.empty() && c.doses.back().at != ld;
    if (gotLearn != (learned != "-")) fail("learned", learned, std::to_string(gotLearn));
    for (size_t j = 0; j < box.size(); j++) {
      const Outcome& o = c.outcomes[box[j].id];
      if (o.status != want[j].status || o.reason != want[j].reason) fail("command " + box[j].id, want[j].status + "/" + want[j].reason, o.status + "/" + o.reason);
    }
    std::string wantEv, gotEv, t;
    while (e >> t) wantEv += t + " ";
    for (const auto& v : c.events) if (v.seq > lastSeq[i]) { gotEv += v.type + "/" + (v.reason.empty() ? "-" : v.reason) + "/" + std::to_string(v.seconds) + " "; }
    if (!c.events.empty()) lastSeq[i] = c.events.back().seq;
    if (wantEv != gotEv) fail("events", wantEv, gotEv);
  }
  std::cout << steps << " steps compared, " << bad << " differences\n";
  return bad || steps == 0;
}
