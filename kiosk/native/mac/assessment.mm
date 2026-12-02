// Presentation options, window level, capture state, and the AutomaticAssessmentConfiguration session (AEAssessmentSession).
// AEAssessmentSession needs the entitlement com.apple.developer.automatic-assessment-configuration, which Apple grants on request.
// Without it, begin fails and the JavaScript side reports "failed" (never pretends to be active). NOT COMPILED OR RUN by the author.
#include <napi.h>
#import <Cocoa/Cocoa.h>
#import <AutomaticAssessmentConfiguration/AutomaticAssessmentConfiguration.h>

namespace {
API_AVAILABLE(macos(12.0)) AEAssessmentSession* g_session = nil;
Napi::ThreadSafeFunction g_cb;
bool g_cbLive = false;

void emit(const char* type, NSString* reason) {
  if (!g_cbLive) return;
  std::string t = type, r = reason ? [reason UTF8String] : "";
  g_cb.NonBlockingCall([t, r](Napi::Env env, Napi::Function fn) {
    Napi::Object ev = Napi::Object::New(env);
    ev.Set("type", t);
    if (!r.empty()) ev.Set("reason", r);
    fn.Call({ev});
  });
}

NSWindow* windowFromHandle(const Napi::Value& v) {
  if (!v.IsBuffer()) return nil;
  Napi::Buffer<uint8_t> b = v.As<Napi::Buffer<uint8_t>>();
  if (b.Length() < sizeof(void*)) return nil;
  void* p = nullptr;
  memcpy(&p, b.Data(), sizeof(void*));
  NSView* view = (__bridge NSView*)p;  // Electron hands out the NSView pointer
  return [view window];
}
}  // namespace

API_AVAILABLE(macos(12.0))
@interface MeasurAssessmentDelegate : NSObject <AEAssessmentSessionDelegate>
@end
@implementation MeasurAssessmentDelegate
- (void)assessmentSessionDidBegin:(AEAssessmentSession*)s { emit("began", nil); }
- (void)assessmentSession:(AEAssessmentSession*)s failedToBeginWithError:(NSError*)e { emit("failed", e.localizedDescription); }
- (void)assessmentSession:(AEAssessmentSession*)s wasInterruptedWithError:(NSError*)e { emit("interrupted", e.localizedDescription); }
- (void)assessmentSessionDidEnd:(AEAssessmentSession*)s { emit("stopped", nil); }
@end

namespace { API_AVAILABLE(macos(12.0)) MeasurAssessmentDelegate* g_delegate = nil; }

Napi::Value SetPresentationOptions(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  NSApplicationPresentationOptions opts = info.Length() > 0 ? (NSApplicationPresentationOptions)info[0].ToNumber().Uint32Value() : 0;
  __block BOOL ok = YES;
  dispatch_sync(dispatch_get_main_queue(), ^{
    @try { [NSApp setPresentationOptions:opts]; } @catch (NSException* e) { ok = NO; }  // AppKit raises on an invalid combination
  });
  return Napi::Boolean::New(env, ok == YES);
}

Napi::Value SetTopmost(const Napi::CallbackInfo& info) {
  NSWindow* w = windowFromHandle(info[0]);
  if (!w) return Napi::Boolean::New(info.Env(), false);
  std::string level = info.Length() > 1 && info[1].IsString() ? info[1].As<Napi::String>().Utf8Value() : "screen-saver";
  NSInteger lv = NSScreenSaverWindowLevel;
  if (level == "floating") lv = NSFloatingWindowLevel; else if (level == "status") lv = NSStatusWindowLevel; else if (level == "pop-up-menu") lv = NSPopUpMenuWindowLevel;
  dispatch_sync(dispatch_get_main_queue(), ^{ [w setLevel:lv]; [w setCollectionBehavior:NSWindowCollectionBehaviorCanJoinAllSpaces | NSWindowCollectionBehaviorFullScreenAuxiliary]; });
  return Napi::Boolean::New(info.Env(), true);
}

Napi::Value CaptureProtectionState(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  Napi::Object o = Napi::Object::New(env);
  NSWindow* w = windowFromHandle(info[0]);
  if (!w) { o.Set("protected", env.Null()); return o; }
  o.Set("protected", [w sharingType] == NSWindowSharingNone);
  return o;
}

// startAssessment(options, callback). The callback receives { type: 'began' | 'failed' | 'interrupted' | 'stopped', reason? }.
Napi::Value StartAssessment(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 2 || !info[0].IsObject() || !info[1].IsFunction()) { Napi::TypeError::New(env, "startAssessment(options, callback)").ThrowAsJavaScriptException(); return env.Null(); }
  if (@available(macOS 12.0, *)) {
    Napi::Object o = info[0].As<Napi::Object>();
    auto flag = [&](const char* k) { return o.Has(k) && o.Get(k).ToBoolean().Value(); };
    if (g_cbLive) { g_cb.Release(); g_cbLive = false; }
    g_cb = Napi::ThreadSafeFunction::New(env, info[1].As<Napi::Function>(), "measur-assessment", 0, 1);
    g_cbLive = true;
    dispatch_async(dispatch_get_main_queue(), ^{
      AEAssessmentConfiguration* cfg = [[AEAssessmentConfiguration alloc] init];
      cfg.allowsAccessibilitySpeech = flag("allowsAccessibilitySpeech");
      cfg.allowsActivityContinuation = flag("allowsActivityContinuation");
      cfg.allowsKeyboardShortcuts = flag("allowsKeyboardShortcuts");
      cfg.allowsPasswordAutoFill = flag("allowsPasswordAutoFill");
      cfg.allowsSpellCheck = flag("allowsSpellCheck");
      cfg.allowsDictation = flag("allowsDictation");
      g_session = [[AEAssessmentSession alloc] initWithConfiguration:cfg];
      g_delegate = [[MeasurAssessmentDelegate alloc] init];
      g_session.delegate = g_delegate;
      [g_session begin];
    });
    return Napi::Boolean::New(env, true);
  }
  return Napi::Boolean::New(env, false);
}

Napi::Value EndAssessment(const Napi::CallbackInfo& info) {
  if (@available(macOS 12.0, *)) {
    dispatch_sync(dispatch_get_main_queue(), ^{ if (g_session) { [g_session end]; g_session = nil; g_delegate = nil; } });
  }
  if (g_cbLive) { g_cb.Release(); g_cbLive = false; }
  return Napi::Boolean::New(info.Env(), true);
}

Napi::Value FrontmostApp(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  NSRunningApplication* a = [[NSWorkspace sharedWorkspace] frontmostApplication];
  Napi::Object o = Napi::Object::New(env);
  if (!a) return env.Null();
  o.Set("name", std::string([a.localizedName UTF8String] ?: ""));
  o.Set("bundleId", std::string([a.bundleIdentifier UTF8String] ?: ""));
  o.Set("pid", (int)a.processIdentifier);
  return o;
}

Napi::Value ScreenRecordingActive(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  // Looks for windows owned by processes that macOS itself shows while sharing/recording (the screen-recording indicator, screencapture UI).
  // It cannot see every recorder; the JavaScript side combines this with the process scanner.
  CFArrayRef list = CGWindowListCopyWindowInfo(kCGWindowListOptionOnScreenOnly, kCGNullWindowID);
  Napi::Array out = Napi::Array::New(env);
  uint32_t n = 0;
  if (list) {
    for (CFIndex i = 0; i < CFArrayGetCount(list); ++i) {
      NSDictionary* d = (__bridge NSDictionary*)CFArrayGetValueAtIndex(list, i);
      NSString* owner = d[(id)kCGWindowOwnerName];
      NSString* name = d[(id)kCGWindowName];
      if ([owner isEqualToString:@"Control Center"] && [name isEqualToString:@"StatusIndicator"]) out.Set(n++, std::string("screen_recording_indicator"));
      if ([owner isEqualToString:@"screencaptureui"]) out.Set(n++, std::string("screencaptureui"));
    }
    CFRelease(list);
  }
  Napi::Object o = Napi::Object::New(env);
  o.Set("active", n > 0);
  o.Set("signals", out);
  if (n > 0) o.Set("by", out.Get((uint32_t)0));
  return o;
}
