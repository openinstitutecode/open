// Shared by the Windows and macOS addons: turns the kiosk's combo strings ("Ctrl+Shift+Esc", "Meta+Tab", "F11") into a
// modifier mask plus a canonical key name. Platform code maps the key name to its own key codes.
// NOT COMPILED OR RUN by the author (no Windows/macOS toolchain in the build environment).
#pragma once
#include <string>
#include <vector>
#include <algorithm>
#include <cctype>

namespace measur {

enum Mod : unsigned { MOD_NONE_ = 0, MOD_CTRL_ = 1, MOD_ALT_ = 2, MOD_SHIFT_ = 4, MOD_META_ = 8 };

struct Combo {
  unsigned mods = 0;
  std::string key;  // canonical, lower case: "tab", "esc", "f4", "a", "printscreen"
  bool valid = false;
};

inline std::string lower(std::string s) {
  std::transform(s.begin(), s.end(), s.begin(), [](unsigned char c) { return (char)std::tolower(c); });
  return s;
}

inline Combo parseCombo(const std::string& text) {
  Combo c;
  size_t start = 0;
  std::vector<std::string> parts;
  while (start <= text.size()) {
    size_t plus = text.find('+', start);
    if (plus == std::string::npos) plus = text.size();
    // a trailing "+" key ("Ctrl++") shows up as an empty part followed by end of string
    parts.push_back(text.substr(start, plus - start));
    start = plus + 1;
  }
  if (parts.size() >= 2 && parts.back().empty()) { parts.pop_back(); parts.back() = "+"; }
  for (size_t i = 0; i < parts.size(); ++i) {
    std::string p = lower(parts[i]);
    if (p.empty()) continue;
    bool last = (i + 1 == parts.size());
    if (!last) {
      if (p == "ctrl" || p == "control") c.mods |= MOD_CTRL_;
      else if (p == "alt" || p == "option") c.mods |= MOD_ALT_;
      else if (p == "shift") c.mods |= MOD_SHIFT_;
      else if (p == "meta" || p == "win" || p == "cmd" || p == "command" || p == "super") c.mods |= MOD_META_;
      else return c;
    } else {
      if (p == "escape") p = "esc";
      if (p == "return") p = "enter";
      if (p == "del") p = "delete";
      if (p == "pgup") p = "pageup";
      if (p == "pgdn") p = "pagedown";
      c.key = p;
      c.valid = true;
    }
  }
  return c;
}

}  // namespace measur
