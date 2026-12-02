// ============================================================================================================================
// UNTESTED ON WINDOWS. Batch K1d compiled this file warning-free under MinGW (Linux cross-compiler) and linked it with only napi_* symbols unresolved.
// It has NOT been built with MSVC, NOT loaded into Node/Electron on Windows, and NOT exercised on a real machine. Expect to debug it. See
// kiosk/UNTESTED-WINDOWS.md for what is known to be unverified.
// ============================================================================================================================
// Taskbar, topmost level, gesture policy, display list and capture-affinity state. 
#include <napi.h>
#include <windows.h>
#include <shellapi.h>
#include <cstring>
#include <algorithm>
#include <string>
#include <vector>

namespace {

bool g_taskbarHidden = false;
// The work area is the part of the primary screen that maximised windows may use. Hiding the taskbar alone leaves it reserved, so a hidden bar
// would still leave a blank strip; and showing the bar again does not always make Explorer reclaim it. Both directions set it explicitly.
RECT g_savedWorkArea{0, 0, 0, 0};
bool g_haveSavedWorkArea = false;
bool g_edgeSwipeWritten = false;
DWORD g_edgeSwipePrevious = 0xFFFFFFFF;  // 0xFFFFFFFF means "value did not exist"

const wchar_t* kEdgeKey = L"Software\\Policies\\Microsoft\\Windows\\EdgeUI";
const wchar_t* kEdgeValue = L"AllowEdgeSwipe";

void showTaskbarWindows(bool show) {
  int cmd = show ? SW_SHOWNA : SW_HIDE;
  if (HWND tray = FindWindowW(L"Shell_TrayWnd", nullptr)) ShowWindow(tray, cmd);
  HWND sec = nullptr;
  while ((sec = FindWindowExW(nullptr, sec, L"Shell_SecondaryTrayWnd", nullptr)) != nullptr) ShowWindow(sec, cmd);
}

// Work area the screen has with the taskbar visible, computed from where the taskbar says it is. Works in a fresh process (the watchdog), where
// nothing was saved. An auto-hiding taskbar reserves nothing.
bool computeWorkAreaWithTaskbar(RECT& out) {
  RECT screen{0, 0, GetSystemMetrics(SM_CXSCREEN), GetSystemMetrics(SM_CYSCREEN)};
  out = screen;
  APPBARDATA abd{};
  abd.cbSize = sizeof(abd);
  if (SHAppBarMessage(ABM_GETSTATE, &abd) & ABS_AUTOHIDE) return true;
  abd.cbSize = sizeof(abd);
  if (!SHAppBarMessage(ABM_GETTASKBARPOS, &abd)) return false;
  switch (abd.uEdge) {
    case ABE_BOTTOM: out.bottom = std::min<LONG>(out.bottom, abd.rc.top); break;
    case ABE_TOP: out.top = std::max<LONG>(out.top, abd.rc.bottom); break;
    case ABE_LEFT: out.left = std::max<LONG>(out.left, abd.rc.right); break;
    case ABE_RIGHT: out.right = std::min<LONG>(out.right, abd.rc.left); break;
    default: return false;
  }
  return true;
}

HWND hwndFrom(const Napi::Value& v) {
  if (!v.IsBuffer()) return nullptr;
  Napi::Buffer<uint8_t> b = v.As<Napi::Buffer<uint8_t>>();
  if (b.Length() < sizeof(HWND)) return nullptr;
  HWND h = nullptr;
  memcpy(&h, b.Data(), sizeof(HWND));
  return h;
}

}  // namespace

Napi::Value SetTaskbarVisible(const Napi::CallbackInfo& info) {
  bool visible = info.Length() > 0 && info[0].ToBoolean().Value();
  bool ok = true;
  if (!visible) {
    if (!g_taskbarHidden) {  // remember the real work area once; a repeated hide must not overwrite it with the full-screen one
      g_haveSavedWorkArea = SystemParametersInfoW(SPI_GETWORKAREA, 0, &g_savedWorkArea, 0) != FALSE;
    }
    showTaskbarWindows(false);
    RECT full{0, 0, GetSystemMetrics(SM_CXSCREEN), GetSystemMetrics(SM_CYSCREEN)};
    ok = SystemParametersInfoW(SPI_SETWORKAREA, 0, &full, SPIF_SENDCHANGE) != FALSE;
    g_taskbarHidden = true;
  } else {
    showTaskbarWindows(true);
    RECT work{};
    bool have = false;
    if (g_haveSavedWorkArea) { work = g_savedWorkArea; have = true; }
    else have = computeWorkAreaWithTaskbar(work);  // fresh process, for example the watchdog after a crash
    if (have) ok = SystemParametersInfoW(SPI_SETWORKAREA, 0, &work, SPIF_SENDCHANGE) != FALSE;
    g_haveSavedWorkArea = false;
    g_taskbarHidden = false;
  }
  return Napi::Boolean::New(info.Env(), ok);
}

Napi::Value SetTopmost(const Napi::CallbackInfo& info) {
  HWND h = hwndFrom(info[0]);
  if (!h) return Napi::Boolean::New(info.Env(), false);
  std::string level = info.Length() > 1 && info[1].IsString() ? info[1].As<Napi::String>().Utf8Value() : "screen-saver";
  (void)level;  // Windows has a single TOPMOST band; the levels differ only on macOS
  BOOL ok = SetWindowPos(h, HWND_TOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_SHOWWINDOW);
  return Napi::Boolean::New(info.Env(), ok == TRUE);
}

// DEPRECATED ON WINDOWS: the JavaScript side now writes AllowEdgeSwipe through the journaled registry lock (crash-recovery.js), which records
// the previous value on disk so the watchdog can undo it after a crash. This function stays exported for compatibility and for verify-native.
// Edge swipes (Windows 10/11 touch) open the task view and widgets. The policy value is written under HKCU and the previous state is
// remembered in process so turning blocking off restores exactly what was there. The JavaScript recovery journal records the same fact so a
// crash can be undone by the watchdog.
Napi::Value SetGestureBlocking(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  bool on = info.Length() > 0 && info[0].ToBoolean().Value();
  HKEY key = nullptr;
  if (RegCreateKeyExW(HKEY_CURRENT_USER, kEdgeKey, 0, nullptr, 0, KEY_READ | KEY_WRITE, nullptr, &key, nullptr) != ERROR_SUCCESS) return Napi::Boolean::New(env, false);
  bool ok = true;
  if (on) {
    if (!g_edgeSwipeWritten) {
      DWORD size = sizeof(DWORD), prev = 0, type = 0;
      g_edgeSwipePrevious = (RegQueryValueExW(key, kEdgeValue, nullptr, &type, reinterpret_cast<BYTE*>(&prev), &size) == ERROR_SUCCESS && type == REG_DWORD) ? prev : 0xFFFFFFFF;
    }
    DWORD zero = 0;
    ok = RegSetValueExW(key, kEdgeValue, 0, REG_DWORD, reinterpret_cast<const BYTE*>(&zero), sizeof(zero)) == ERROR_SUCCESS;
    g_edgeSwipeWritten = ok;
  } else {
    if (g_edgeSwipePrevious == 0xFFFFFFFF) {
      LSTATUS s = RegDeleteValueW(key, kEdgeValue);
      ok = (s == ERROR_SUCCESS || s == ERROR_FILE_NOT_FOUND);
    } else {
      DWORD v = g_edgeSwipePrevious;
      ok = RegSetValueExW(key, kEdgeValue, 0, REG_DWORD, reinterpret_cast<const BYTE*>(&v), sizeof(v)) == ERROR_SUCCESS;
    }
    g_edgeSwipeWritten = false;
  }
  RegCloseKey(key);
  return Napi::Boolean::New(env, ok);
}

namespace {
struct MonitorRow { HMONITOR h; RECT rc; bool primary; };
BOOL CALLBACK EnumMon(HMONITOR m, HDC, LPRECT rc, LPARAM lp) {
  auto* v = reinterpret_cast<std::vector<MonitorRow>*>(lp);
  MONITORINFO mi{sizeof(mi)};
  GetMonitorInfoW(m, &mi);
  v->push_back({m, *rc, (mi.dwFlags & MONITORINFOF_PRIMARY) != 0});
  return TRUE;
}
// Detects a duplicated (mirrored) output: two active display paths that share one source id.
bool anyMirroredPaths() {
  UINT32 np = 0, nm = 0;
  if (GetDisplayConfigBufferSizes(QDC_ONLY_ACTIVE_PATHS, &np, &nm) != ERROR_SUCCESS || np == 0) return false;
  std::vector<DISPLAYCONFIG_PATH_INFO> paths(np);
  std::vector<DISPLAYCONFIG_MODE_INFO> modes(nm);
  if (QueryDisplayConfig(QDC_ONLY_ACTIVE_PATHS, &np, paths.data(), &nm, modes.data(), nullptr) != ERROR_SUCCESS) return false;
  for (UINT32 i = 0; i < np; ++i)
    for (UINT32 j = i + 1; j < np; ++j)
      if (paths[i].sourceInfo.id == paths[j].sourceInfo.id && paths[i].sourceInfo.adapterId.LowPart == paths[j].sourceInfo.adapterId.LowPart && paths[i].sourceInfo.adapterId.HighPart == paths[j].sourceInfo.adapterId.HighPart) return true;
  return false;
}
}  // namespace

Napi::Value Displays(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  std::vector<MonitorRow> rows;
  EnumDisplayMonitors(nullptr, nullptr, EnumMon, reinterpret_cast<LPARAM>(&rows));
  bool mirrored = anyMirroredPaths();
  UINT32 np = 0, nm = 0;
  GetDisplayConfigBufferSizes(QDC_ONLY_ACTIVE_PATHS, &np, &nm);
  Napi::Array out = Napi::Array::New(env);
  uint32_t idx = 0;
  for (const MonitorRow& r : rows) {
    Napi::Object o = Napi::Object::New(env);
    o.Set("id", Napi::String::New(env, "m" + std::to_string(idx)));
    Napi::Object b = Napi::Object::New(env);
    b.Set("x", r.rc.left); b.Set("y", r.rc.top); b.Set("width", r.rc.right - r.rc.left); b.Set("height", r.rc.bottom - r.rc.top);
    o.Set("bounds", b);
    o.Set("primary", r.primary);
    o.Set("mirrored", mirrored);
    out.Set(idx++, o);
  }
  // A cloned output yields fewer monitors than physical paths: pad the list so the JavaScript side counts the hidden screen too.
  for (UINT32 extra = (UINT32)rows.size(); extra < np; ++extra) {
    Napi::Object o = Napi::Object::New(env);
    o.Set("id", Napi::String::New(env, "path" + std::to_string(extra)));
    Napi::Object b = Napi::Object::New(env);
    b.Set("x", 0); b.Set("y", 0); b.Set("width", 0); b.Set("height", 0);
    o.Set("bounds", b);
    o.Set("primary", false);
    o.Set("mirrored", true);
    out.Set(idx++, o);
  }
  return out;
}

Napi::Value CaptureProtectionState(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  HWND h = hwndFrom(info[0]);
  Napi::Object o = Napi::Object::New(env);
  if (!h) { o.Set("protected", env.Null()); return o; }
  DWORD affinity = 0;
  if (!GetWindowDisplayAffinity(h, &affinity)) { o.Set("protected", env.Null()); return o; }
  o.Set("protected", affinity == WDA_MONITOR || affinity == WDA_EXCLUDEFROMCAPTURE);
  o.Set("affinity", (uint32_t)affinity);
  return o;
}
