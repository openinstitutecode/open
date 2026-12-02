// ============================================================================================================================
// UNTESTED ON WINDOWS. Batch K1d compiled this file warning-free under MinGW (Linux cross-compiler) and linked it with only napi_* symbols unresolved.
// It has NOT been built with MSVC, NOT loaded into Node/Electron on Windows, and NOT exercised on a real machine. Expect to debug it. See
// kiosk/UNTESTED-WINDOWS.md for what is known to be unverified.
// ============================================================================================================================
// Windows entry point: registers every function listed in src/main/native-bridge.js (NATIVE_FUNCTIONS) that exists on this platform.
#include <napi.h>

Napi::Value InstallKeyboardHook(const Napi::CallbackInfo&);
Napi::Value RemoveKeyboardHook(const Napi::CallbackInfo&);
Napi::Value SetTaskbarVisible(const Napi::CallbackInfo&);
Napi::Value SetTopmost(const Napi::CallbackInfo&);
Napi::Value SetGestureBlocking(const Napi::CallbackInfo&);
Napi::Value Displays(const Napi::CallbackInfo&);
Napi::Value CaptureProtectionState(const Napi::CallbackInfo&);
Napi::Value ListProcesses(const Napi::CallbackInfo&);
Napi::Value KillProcess(const Napi::CallbackInfo&);
Napi::Value VerifyCodeSignature(const Napi::CallbackInfo&);
Napi::Value ListModules(const Napi::CallbackInfo&);
Napi::Value DebuggerPresent(const Napi::CallbackInfo&);
Napi::Value ListListeners(const Napi::CallbackInfo&);
Napi::Value IsAdmin(const Napi::CallbackInfo&);
Napi::Value VmSignals(const Napi::CallbackInfo&);
Napi::Value ListUsb(const Napi::CallbackInfo&);
Napi::Value WatchUsb(const Napi::CallbackInfo&);

Napi::Object Init(Napi::Env env, Napi::Object exports) {
#define EXPORT(js, fn) exports.Set(js, Napi::Function::New(env, fn, js))
  EXPORT("installKeyboardHook", InstallKeyboardHook);
  EXPORT("removeKeyboardHook", RemoveKeyboardHook);
  EXPORT("setTaskbarVisible", SetTaskbarVisible);
  EXPORT("setTopmost", SetTopmost);
  EXPORT("setGestureBlocking", SetGestureBlocking);
  EXPORT("displays", Displays);
  EXPORT("captureProtectionState", CaptureProtectionState);
  EXPORT("listProcesses", ListProcesses);
  EXPORT("killProcess", KillProcess);
  EXPORT("verifyCodeSignature", VerifyCodeSignature);
  EXPORT("listModules", ListModules);
  EXPORT("debuggerPresent", DebuggerPresent);
  EXPORT("listListeners", ListListeners);
  EXPORT("isAdmin", IsAdmin);
  EXPORT("vmSignals", VmSignals);
  EXPORT("listUsb", ListUsb);
  EXPORT("watchUsb", WatchUsb);
#undef EXPORT
  return exports;
}

NODE_API_MODULE(measur_native, Init)
