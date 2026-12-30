#pragma once
#include <Arduino.h>

/** Firebase Realtime Database דרך REST. קורא את down, כותב ל-up. */
class Cloud {
 public:
  /** מחזיר false אם אין חיבור. לא חוסם את ההשקיה: רץ במשימה נפרדת. */
  bool getDown(String& json);
  bool patchUp(const String& json);

 private:
  bool login();
  int request(const char* method, const String& path, const String& body, String* out);
  String token_;
  uint32_t tokenAt_ = 0;
};
