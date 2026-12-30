#include "cloud.h"

#include <ArduinoJson.h>
#include <HTTPClient.h>
#include <NetworkClientSecure.h>
#include <WiFi.h>

#include "secrets.h"

extern const uint8_t bundle_start[] asm("_binary_x509_crt_bundle_start");
extern const uint8_t bundle_end[] asm("_binary_x509_crt_bundle_end");

static NetworkClientSecure tls;
static HTTPClient http;

static void prepare() {
  static bool done = false;
  if (done) return;
  tls.setCACertBundle(bundle_start, bundle_end - bundle_start);  // מאמת את השרת, לא setInsecure
  http.setReuse(true);
  http.setTimeout(8000);
  done = true;
}

bool Cloud::login() {
  if (token_.length() && millis() - tokenAt_ < 50UL * 60000) return true;
  prepare();
  JsonDocument in;
  in["email"] = DEVICE_EMAIL; in["password"] = DEVICE_PASSWORD; in["returnSecureToken"] = true;
  String body; serializeJson(in, body);
  http.end(); tls.stop();
  if (!http.begin(tls, String("https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=") + FIREBASE_API_KEY)) return false;
  http.addHeader("Content-Type", "application/json");
  const int code = http.POST(body);
  const String reply = code > 0 ? http.getString() : String();
  http.end(); tls.stop();
  JsonDocument out;
  if (code != 200 || deserializeJson(out, reply)) { log_w("login failed: %d", code); return false; }
  token_ = out["idToken"].as<String>();
  tokenAt_ = millis();
  return token_.length() > 0;
}

int Cloud::request(const char* method, const String& path, const String& body, String* out) {
  if (WiFi.status() != WL_CONNECTED || !login()) return -1;
  if (!http.begin(tls, String(FIREBASE_DB_URL) + "/boards/" BOARD_ID + path + "&auth=" + token_)) return -1;
  http.addHeader("Content-Type", "application/json");
  const int code = http.sendRequest(method, body);
  if (out && code == 200) *out = http.getString();
  else if (code > 0) http.getString();
  http.end();
  if (code == 401) token_ = "";
  if (code < 0) tls.stop();
  return code;
}

bool Cloud::getDown(String& json) { return request("GET", "/down.json?timeout=5s", "", &json) == 200; }
bool Cloud::patchUp(const String& json) { const int c = request("PATCH", "/up.json?print=silent", json, nullptr); return c == 200 || c == 204; }
