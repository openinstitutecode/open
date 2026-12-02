// macOS entry point: registers the functions in NATIVE_FUNCTIONS (src/main/native-bridge.js) that exist on this platform.
#include <napi.h>

Napi::Value InstallKeyboardHook(const Napi::CallbackInfo&);
Napi::Value RemoveKeyboardHook(const Napi::CallbackInfo&);
Napi::Value SetPresentationOptions(const Napi::CallbackInfo&);
Napi::Value SetTopmost(const Napi::CallbackInfo&);
Napi::Value CaptureProtectionState(const Napi::CallbackInfo&);
Napi::Value StartAssessment(const Napi::CallbackInfo&);
Napi::Value EndAssessment(const Napi::CallbackInfo&);
Napi::Value FrontmostApp(const Napi::CallbackInfo&);
Napi::Value ScreenRecordingActive(const Napi::CallbackInfo&);
Napi::Value ListProcesses(const Napi::CallbackInfo&);
Napi::Value KillProcess(const Napi::CallbackInfo&);
Napi::Value VerifyCodeSignature(const Napi::CallbackInfo&);
Napi::Value ListModules(const Napi::CallbackInfo&);
Napi::Value VmSignals(const Napi::CallbackInfo&);
Napi::Value ListUsb(const Napi::CallbackInfo&);
Napi::Value WatchUsb(const Napi::CallbackInfo&);
Napi::Value Displays(const Napi::CallbackInfo&);
Napi::Value DebuggerPresent(const Napi::CallbackInfo&);
Napi::Value IsAdmin(const Napi::CallbackInfo&);
Napi::Value ListListeners(const Napi::CallbackInfo&);

Napi::Object Init(Napi::Env env, Napi::Object exports) {
#define EXPORT(js, fn) exports.Set(js, Napi::Function::New(env, fn, js))
  EXPORT("installKeyboardHook", InstallKeyboardHook);
  EXPORT("removeKeyboardHook", RemoveKeyboardHook);
  EXPORT("setPresentationOptions", SetPresentationOptions);
  EXPORT("setTopmost", SetTopmost);
  EXPORT("captureProtectionState", CaptureProtectionState);
  EXPORT("startAssessment", StartAssessment);
  EXPORT("endAssessment", EndAssessment);
  EXPORT("frontmostApp", FrontmostApp);
  EXPORT("screenRecordingActive", ScreenRecordingActive);
  EXPORT("listProcesses", ListProcesses);
  EXPORT("killProcess", KillProcess);
  EXPORT("verifyCodeSignature", VerifyCodeSignature);
  EXPORT("listModules", ListModules);
  EXPORT("vmSignals", VmSignals);
  EXPORT("listUsb", ListUsb);
  EXPORT("watchUsb", WatchUsb);
  EXPORT("displays", Displays);
  EXPORT("debuggerPresent", DebuggerPresent);
  EXPORT("isAdmin", IsAdmin);
  EXPORT("listListeners", ListListeners);
#undef EXPORT
  return exports;
}

NODE_API_MODULE(measur_native, Init)
