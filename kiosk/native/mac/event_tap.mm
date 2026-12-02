// Session-level CGEventTap that swallows blocked shortcuts (Cmd+Tab, Cmd+Q, Ctrl+arrows, F3, ...). Needs the "Input Monitoring" or
// "Accessibility" permission; without it CGEventTapCreate returns NULL and installKeyboardHook returns false so the JavaScript layer
// knows the OS-level block is not active. NOT COMPILED OR RUN by the author.
#include <napi.h>
#import <ApplicationServices/ApplicationServices.h>
#import <Carbon/Carbon.h>
#include <mutex>
#include <thread>
#include <vector>
#include "keymap.h"

namespace {

struct Rule { unsigned mods; int code; std::string text; };
std::mutex g_mu;
std::vector<Rule> g_rules;
CFMachPortRef g_tap = nullptr;
CFRunLoopRef g_loop = nullptr;
std::thread g_thread;
Napi::ThreadSafeFunction g_tsfn;
volatile bool g_ready = false;

unsigned modsFromFlags(CGEventFlags f) {
  unsigned m = 0;
  if (f & kCGEventFlagMaskControl) m |= measur::MOD_CTRL_;
  if (f & kCGEventFlagMaskAlternate) m |= measur::MOD_ALT_;
  if (f & kCGEventFlagMaskShift) m |= measur::MOD_SHIFT_;
  if (f & kCGEventFlagMaskCommand) m |= measur::MOD_META_;
  return m;
}

CGEventRef Callback(CGEventTapProxy, CGEventType type, CGEventRef event, void*) {
  if (type == kCGEventTapDisabledByTimeout || type == kCGEventTapDisabledByUserInput) {
    if (g_tap) CGEventTapEnable(g_tap, true);  // the system disables a slow tap: switch it straight back on
    return event;
  }
  if (type != kCGEventKeyDown) return event;
  int code = (int)CGEventGetIntegerValueField(event, kCGKeyboardEventKeycode);
  unsigned mods = modsFromFlags(CGEventGetFlags(event));
  std::string hit;
  {
    std::lock_guard<std::mutex> lock(g_mu);
    for (const Rule& r : g_rules) if (r.code == code && r.mods == mods) { hit = r.text; break; }
  }
  if (hit.empty()) return event;
  if (g_tsfn) {
    auto* t = new std::string(hit);
    g_tsfn.NonBlockingCall(t, [](Napi::Env env, Napi::Function cb, std::string* s) {
      Napi::Object ev = Napi::Object::New(env);
      ev.Set("combo", Napi::String::New(env, *s));
      ev.Set("layer", Napi::String::New(env, "native"));
      cb.Call({ev});
      delete s;
    });
  }
  return nullptr;  // swallowed
}

void TapThread() {
  g_tap = CGEventTapCreate(kCGSessionEventTap, kCGHeadInsertEventTap, kCGEventTapOptionDefault, CGEventMaskBit(kCGEventKeyDown), Callback, nullptr);
  if (!g_tap) { g_ready = false; return; }
  CFRunLoopSourceRef src = CFMachPortCreateRunLoopSource(kCFAllocatorDefault, g_tap, 0);
  g_loop = CFRunLoopGetCurrent();
  CFRunLoopAddSource(g_loop, src, kCFRunLoopCommonModes);
  CGEventTapEnable(g_tap, true);
  g_ready = true;
  CFRunLoopRun();
  CGEventTapEnable(g_tap, false);
  CFRunLoopRemoveSource(g_loop, src, kCFRunLoopCommonModes);
  CFRelease(src);
  CFRelease(g_tap);
  g_tap = nullptr;
  g_loop = nullptr;
  g_ready = false;
}

}  // namespace

Napi::Value InstallKeyboardHook(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 2 || !info[0].IsObject() || !info[1].IsFunction()) { Napi::TypeError::New(env, "installKeyboardHook(options, callback)").ThrowAsJavaScriptException(); return env.Null(); }
  Napi::Object opts = info[0].As<Napi::Object>();
  std::vector<Rule> rules;
  if (opts.Has("block") && opts.Get("block").IsArray()) {
    Napi::Array arr = opts.Get("block").As<Napi::Array>();
    for (uint32_t i = 0; i < arr.Length(); ++i) {
      std::string t = arr.Get(i).As<Napi::String>().Utf8Value();
      measur::Combo c = measur::parseCombo(t);
      if (!c.valid) continue;
      int code = measur::keyCodeFromName(c.key);
      if (code >= 0) rules.push_back({c.mods, code, t});
    }
  }
  { std::lock_guard<std::mutex> lock(g_mu); g_rules = rules; }
  if (g_ready) return Napi::Boolean::New(env, true);  // already running: only the rule set changed
  g_tsfn = Napi::ThreadSafeFunction::New(env, info[1].As<Napi::Function>(), "measur-key-tap", 0, 1);
  g_thread = std::thread(TapThread);
  for (int i = 0; i < 50 && !g_ready; ++i) usleep(10000);
  if (!g_ready) {
    if (g_thread.joinable()) g_thread.join();
    g_tsfn.Release();
    return Napi::Boolean::New(env, false);
  }
  return Napi::Boolean::New(env, true);
}

Napi::Value RemoveKeyboardHook(const Napi::CallbackInfo& info) {
  if (g_loop) CFRunLoopStop(g_loop);
  if (g_thread.joinable()) { g_thread.join(); g_tsfn.Release(); }
  return Napi::Boolean::New(info.Env(), true);
}
