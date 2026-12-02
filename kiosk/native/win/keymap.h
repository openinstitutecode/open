// Virtual-key lookup for the Windows hook. Only keys that can appear in a shortcut block list are mapped.
#pragma once
#include <windows.h>
#include <string>
#include "../common/combo.h"

namespace measur {

inline int vkFromName(const std::string& n) {
  if (n.size() == 1) {
    char c = n[0];
    if (c >= 'a' && c <= 'z') return 'A' + (c - 'a');
    if (c >= '0' && c <= '9') return c;
    switch (c) {
      case ' ': return VK_SPACE; case '+': return VK_OEM_PLUS; case '-': return VK_OEM_MINUS; case ',': return VK_OEM_COMMA;
      case '.': return VK_OEM_PERIOD; case '/': return VK_OEM_2; case '`': return VK_OEM_3; case '[': return VK_OEM_4;
      case '\\': return VK_OEM_5; case ']': return VK_OEM_6; case '\'': return VK_OEM_7; case ';': return VK_OEM_1; case '=': return VK_OEM_PLUS;
    }
    return 0;
  }
  if (n.size() >= 2 && n[0] == 'f') {
    int num = atoi(n.c_str() + 1);
    if (num >= 1 && num <= 24) return VK_F1 + (num - 1);
  }
  struct E { const char* name; int vk; };
  static const E table[] = {
    {"tab", VK_TAB}, {"esc", VK_ESCAPE}, {"enter", VK_RETURN}, {"space", VK_SPACE}, {"delete", VK_DELETE}, {"backspace", VK_BACK},
    {"insert", VK_INSERT}, {"home", VK_HOME}, {"end", VK_END}, {"pageup", VK_PRIOR}, {"pagedown", VK_NEXT},
    {"left", VK_LEFT}, {"right", VK_RIGHT}, {"up", VK_UP}, {"down", VK_DOWN}, {"printscreen", VK_SNAPSHOT},
    {"contextmenu", VK_APPS}, {"menu", VK_APPS}, {"meta", VK_LWIN}, {"pause", VK_PAUSE}, {"scrolllock", VK_SCROLL},
  };
  for (const E& e : table) if (n == e.name) return e.vk;
  return 0;
}

inline std::string nameFromVk(int vk) {
  if (vk >= 'A' && vk <= 'Z') return std::string(1, (char)('a' + (vk - 'A')));
  if (vk >= '0' && vk <= '9') return std::string(1, (char)vk);
  if (vk >= VK_F1 && vk <= VK_F24) return "f" + std::to_string(vk - VK_F1 + 1);
  switch (vk) {
    case VK_TAB: return "tab"; case VK_ESCAPE: return "esc"; case VK_RETURN: return "enter"; case VK_SPACE: return "space";
    case VK_DELETE: return "delete"; case VK_BACK: return "backspace"; case VK_INSERT: return "insert"; case VK_HOME: return "home";
    case VK_END: return "end"; case VK_PRIOR: return "pageup"; case VK_NEXT: return "pagedown"; case VK_LEFT: return "left";
    case VK_RIGHT: return "right"; case VK_UP: return "up"; case VK_DOWN: return "down"; case VK_SNAPSHOT: return "printscreen";
    case VK_APPS: return "contextmenu"; case VK_LWIN: case VK_RWIN: return "meta";
  }
  return "";
}

// "Ctrl+Shift+Esc" style text for an event, in the same order the JavaScript side writes combos.
inline std::string comboText(unsigned mods, const std::string& key) {
  std::string out;
  auto add = [&](const char* s) { if (!out.empty()) out += "+"; out += s; };
  if (mods & MOD_CTRL_) add("Ctrl");
  if (mods & MOD_ALT_) add("Alt");
  if (mods & MOD_SHIFT_) add("Shift");
  if (mods & MOD_META_) add("Meta");
  std::string k = key;
  if (k == "esc") k = "Esc"; else if (!k.empty()) { k[0] = (char)toupper((unsigned char)k[0]); }
  if (!out.empty()) out += "+";
  return out + k;
}

}  // namespace measur
