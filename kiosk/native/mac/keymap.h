// macOS virtual key codes (kVK_*) for the event tap. Values are the stable ANSI codes from Carbon's Events.h.
#pragma once
#include <string>
#include "../common/combo.h"

namespace measur {

inline int keyCodeFromName(const std::string& n) {
  struct E { const char* name; int code; };
  static const E t[] = {
    {"a",0},{"s",1},{"d",2},{"f",3},{"h",4},{"g",5},{"z",6},{"x",7},{"c",8},{"v",9},{"b",11},{"q",12},{"w",13},{"e",14},{"r",15},{"y",16},{"t",17},
    {"1",18},{"2",19},{"3",20},{"4",21},{"6",22},{"5",23},{"=",24},{"9",25},{"7",26},{"-",27},{"8",28},{"0",29},{"]",30},{"o",31},{"u",32},{"[",33},
    {"i",34},{"p",35},{"enter",36},{"l",37},{"j",38},{"'",39},{"k",40},{";",41},{"\\",42},{",",43},{"/",44},{"n",45},{"m",46},{".",47},{"tab",48},
    {"space",49},{"`",50},{"backspace",51},{"esc",53},{"f17",64},{"f18",79},{"f19",80},{"f20",90},{"f5",96},{"f6",97},{"f7",98},{"f3",99},{"f8",100},
    {"f9",101},{"f11",103},{"f13",105},{"f16",106},{"f14",107},{"f10",109},{"f12",111},{"f15",113},{"home",115},{"pageup",116},{"delete",117},
    {"f4",118},{"end",119},{"f2",120},{"pagedown",121},{"f1",122},{"left",123},{"right",124},{"down",125},{"up",126},
  };
  for (const E& e : t) if (n == e.name) return e.code;
  return -1;
}

inline std::string nameFromKeyCode(int code) {
  static const char* names[] = {"a","s","d","f","h","g","z","x","c","v","","b","q","w","e","r","y","t","1","2","3","4","6","5","=","9","7","-","8","0","]","o","u","[","i","p","enter","l","j","'","k",";","\\",",","/","n","m",".","tab","space","`","backspace","","esc"};
  if (code >= 0 && code <= 53 && names[code][0]) return names[code];
  switch (code) {
    case 96: return "f5"; case 97: return "f6"; case 98: return "f7"; case 99: return "f3"; case 100: return "f8"; case 101: return "f9";
    case 103: return "f11"; case 109: return "f10"; case 111: return "f12"; case 115: return "home"; case 116: return "pageup"; case 117: return "delete";
    case 118: return "f4"; case 119: return "end"; case 120: return "f2"; case 121: return "pagedown"; case 122: return "f1";
    case 123: return "left"; case 124: return "right"; case 125: return "down"; case 126: return "up";
  }
  return "";
}

inline std::string comboText(unsigned mods, const std::string& key) {
  std::string out;
  auto add = [&](const char* s) { if (!out.empty()) out += "+"; out += s; };
  if (mods & MOD_CTRL_) add("Ctrl");
  if (mods & MOD_ALT_) add("Alt");
  if (mods & MOD_SHIFT_) add("Shift");
  if (mods & MOD_META_) add("Meta");
  std::string k = key;
  if (k == "esc") k = "Esc"; else if (!k.empty()) k[0] = (char)toupper((unsigned char)k[0]);
  if (!out.empty()) out += "+";
  return out + k;
}

}  // namespace measur
