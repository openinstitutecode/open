// ============================================================================================================================
// UNTESTED ON WINDOWS. Batch K1d compiled this file warning-free under MinGW (Linux cross-compiler) and linked it with only napi_* symbols unresolved.
// It has NOT been built with MSVC, NOT loaded into Node/Electron on Windows, and NOT exercised on a real machine. Expect to debug it. See
// kiosk/UNTESTED-WINDOWS.md for what is known to be unverified.
// ============================================================================================================================
// WH_KEYBOARD_LL hook running on its own thread with a message pump. Matching key combinations are swallowed before any application
// (including the shell) sees them, and reported to JavaScript through a thread-safe function.
// Cannot block: Ctrl+Alt+Del (secure attention sequence), which Windows handles below this layer. Documented in LIMITATIONS.
// 
#include <napi.h>
#include <windows.h>
#include <atomic>
#include <chrono>
#include <future>
#include <mutex>
#include <set>
#include <thread>
#include <string>
#include <vector>
#include "keymap.h"

namespace {

struct Rule { unsigned mods; int vk; std::string text; };
std::mutex g_mu;
std::vector<Rule> g_rules;
bool g_swallowSystem = true;
std::atomic<HHOOK> g_hook{nullptr};  // written by the hook thread, read by the hook procedure
std::atomic<DWORD> g_threadId{0};
std::thread g_thread;
Napi::ThreadSafeFunction g_tsfn;
std::atomic<bool> g_running{false};
std::atomic<bool> g_stop{false};  // set by StopHookThread; lets a thread that starts late see the request even if its queue did not exist yet

unsigned currentMods() {
  unsigned m = 0;
  if (GetAsyncKeyState(VK_CONTROL) & 0x8000) m |= measur::MOD_CTRL_;
  if (GetAsyncKeyState(VK_MENU) & 0x8000) m |= measur::MOD_ALT_;
  if (GetAsyncKeyState(VK_SHIFT) & 0x8000) m |= measur::MOD_SHIFT_;
  if ((GetAsyncKeyState(VK_LWIN) & 0x8000) || (GetAsyncKeyState(VK_RWIN) & 0x8000)) m |= measur::MOD_META_;
  return m;
}

LRESULT CALLBACK HookProc(int code, WPARAM wp, LPARAM lp) {
  if (code != HC_ACTION) return CallNextHookEx(g_hook, code, wp, lp);
  const KBDLLHOOKSTRUCT* k = reinterpret_cast<KBDLLHOOKSTRUCT*>(lp);
  if (k->flags & LLKHF_INJECTED) return CallNextHookEx(g_hook, code, wp, lp);  // synthetic input (our own refocus, assistive tools)
  bool down = (wp == WM_KEYDOWN || wp == WM_SYSKEYDOWN);
  bool up = (wp == WM_KEYUP || wp == WM_SYSKEYUP);
  unsigned mods = currentMods();
  bool isWin = (k->vkCode == VK_LWIN || k->vkCode == VK_RWIN);
  bool match = false;
  std::string text;
  {
    std::lock_guard<std::mutex> lock(g_mu);
    for (const Rule& r : g_rules) {
      if (r.vk != (int)k->vkCode) continue;
      // The Windows key pressed alone is swallowed as "Meta" so the Start menu cannot open on release.
      unsigned want = r.mods;
      unsigned have = mods;
      if (isWin) have &= ~measur::MOD_META_;
      if (want == have) { match = true; text = r.text; break; }
    }
    if (!match && g_swallowSystem && isWin) { match = true; text = "Meta"; }
  }
  if (!match) return CallNextHookEx(g_hook, code, wp, lp);
  if (down && g_tsfn) {
    auto* payload = new std::string(text);
    // The hook procedure must return within the system's low-level-hook time-out (about 300 ms) or Windows stops calling it, so this never blocks.
    if (g_tsfn.NonBlockingCall(payload, [](Napi::Env env, Napi::Function cb, std::string* t) {
          if (env != nullptr && cb != nullptr) {
            Napi::Object ev = Napi::Object::New(env);
            ev.Set("combo", Napi::String::New(env, *t));
            ev.Set("layer", Napi::String::New(env, "native"));
            cb.Call({ev});
          }
          delete t;  // also reached when the function is being torn down (env is null), so nothing leaks
        }) != napi_ok) {
      delete payload;  // queue closed or full: the key is still swallowed, only the report is lost
    }
  }
  (void)up;
  return 1;  // swallowed
}

// `started` is fulfilled exactly once, with true when the hook is live. The caller waits on it instead of polling, so a slow start can never
// be mistaken for a failed one (which used to leave a running hook thread that nobody could stop).
void HookThread(std::promise<bool> started) {
  g_threadId = GetCurrentThreadId();
  MSG msg;
  PeekMessageW(&msg, nullptr, WM_USER, WM_USER, PM_NOREMOVE);  // force a message queue before anyone posts WM_QUIT
  HHOOK hook = g_stop ? nullptr : SetWindowsHookExW(WH_KEYBOARD_LL, HookProc, GetModuleHandleW(nullptr), 0);
  g_hook = hook;
  g_running = (hook != nullptr);
  started.set_value(hook != nullptr);
  while (hook && !g_stop && GetMessageW(&msg, nullptr, 0, 0) > 0) {
    TranslateMessage(&msg);
    DispatchMessageW(&msg);
  }
  if (hook) UnhookWindowsHookEx(hook);
  g_hook = nullptr;
  g_running = false;
}

// Stops the hook thread (if any) and waits for it. Safe to call when nothing is running.
void StopHookThread() {
  if (g_thread.joinable()) {
    g_stop = true;
    DWORD id = g_threadId.load();
    if (id) PostThreadMessageW(id, WM_QUIT, 0, 0);
    g_thread.join();
  }
  g_threadId = 0;
  g_stop = false;
}

}  // namespace

Napi::Value InstallKeyboardHook(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 2 || !info[0].IsObject() || !info[1].IsFunction()) {
    Napi::TypeError::New(env, "installKeyboardHook(options, callback)").ThrowAsJavaScriptException();
    return env.Null();
  }
  Napi::Object opts = info[0].As<Napi::Object>();
  std::vector<Rule> rules;
  if (opts.Has("block") && opts.Get("block").IsArray()) {
    Napi::Array arr = opts.Get("block").As<Napi::Array>();
    for (uint32_t i = 0; i < arr.Length(); ++i) {
      std::string t = arr.Get(i).As<Napi::String>().Utf8Value();
      measur::Combo c = measur::parseCombo(t);
      if (!c.valid) continue;
      int vk = measur::vkFromName(c.key);
      if (!vk) continue;
      rules.push_back({c.mods, vk, t});
      if (c.key == "meta") { rules.push_back({c.mods, VK_RWIN, t}); }
    }
  }
  bool swallow = !opts.Has("swallowUnknownSystemKeys") || opts.Get("swallowUnknownSystemKeys").ToBoolean().Value();
  if (g_running) {
    std::lock_guard<std::mutex> lock(g_mu);
    g_rules = rules;
    g_swallowSystem = swallow;
    return Napi::Boolean::New(env, true);
  }
  {
    std::lock_guard<std::mutex> lock(g_mu);
    g_rules = rules;
    g_swallowSystem = swallow;
  }
  StopHookThread();  // a previous thread that ended on its own must be joined before a new one is created (assigning to a joinable thread terminates the process)
  g_tsfn = Napi::ThreadSafeFunction::New(env, info[1].As<Napi::Function>(), "measur-key-hook", 0, 1);
  g_tsfn.Unref(env);  // the hook must not keep Node's event loop alive on its own
  std::promise<bool> started;
  std::future<bool> live = started.get_future();
  g_thread = std::thread(HookThread, std::move(started));
  bool ok = false;
  if (live.wait_for(std::chrono::seconds(5)) == std::future_status::ready) ok = live.get();
  if (!ok) {
    StopHookThread();  // the thread either ended already (hook refused) or is told to quit; either way it is joined
    g_tsfn.Release();
    return Napi::Boolean::New(env, false);
  }
  return Napi::Boolean::New(env, true);
}

Napi::Value RemoveKeyboardHook(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (g_thread.joinable()) {
    StopHookThread();
    g_tsfn.Release();
  }
  return Napi::Boolean::New(env, true);
}
