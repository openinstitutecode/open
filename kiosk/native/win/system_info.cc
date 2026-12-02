// ============================================================================================================================
// UNTESTED ON WINDOWS. Batch K1d compiled this file warning-free under MinGW (Linux cross-compiler) and linked it with only napi_* symbols unresolved.
// It has NOT been built with MSVC, NOT loaded into Node/Electron on Windows, and NOT exercised on a real machine. Expect to debug it. See
// kiosk/UNTESTED-WINDOWS.md for what is known to be unverified.
// ============================================================================================================================
// Hypervisor and firmware evidence, USB enumeration and USB change notifications. 
// Root partition: CPUID 0x40000003 returns the partition privilege mask in EAX (bits 0-31) and EBX (bits 32-63). A root partition is the only
// one granted CpuManagement, which is bit 44 of the mask, i.e. EBX bit 12. This is the same test the Linux kernel uses (hv_root_partition =
// priv_high & HV_CPU_MANAGEMENT). The earlier code tested EBX bit 20 (mask bit 52), which is not a root-only privilege and could have made
// an ordinary Hyper-V guest look like a physical host. Still NOT confirmed on a real VBS machine; the JavaScript side treats null as "unknown".
#include <napi.h>
#include <windows.h>
#if defined(_M_X64) || defined(_M_IX86) || defined(__x86_64__) || defined(__i386__)
#define MEASUR_X86 1
#include <intrin.h>
#endif
#include <setupapi.h>
#include <initguid.h>
#include <usbiodef.h>
#include <dbt.h>
#include <atomic>
#include <chrono>
#include <future>
#include <thread>
#include <string>
#include <vector>
#include <cstring>

namespace {

struct Smbios { std::string sysVendor, sysProduct, biosVendor, biosVersion, boardVendor, boardProduct, serial; };

// Reads string number `index` (1-based) from the string table that follows a structure's formatted area. `end` bounds every read, so a
// malformed table from a broken firmware cannot run past the buffer.
std::string smbStr(const BYTE* formatted, BYTE formattedLen, int index, const BYTE* end) {
  if (index <= 0) return "";
  const char* s = reinterpret_cast<const char*>(formatted) + formattedLen;
  const char* limit = reinterpret_cast<const char*>(end);
  for (int i = 1; i < index; ++i) {
    while (s < limit && *s) ++s;
    if (s >= limit) return "";
    ++s;                       // step over the terminator
    if (s >= limit || !*s) return "";  // an empty string ends the table
  }
  const char* e = s;
  while (e < limit && *e) ++e;
  return std::string(s, e);
}

Smbios readSmbios() {
  Smbios out;
  UINT size = GetSystemFirmwareTable('RSMB', 0, nullptr, 0);
  if (size < 8) return out;
  std::vector<BYTE> buf(size);
  if (GetSystemFirmwareTable('RSMB', 0, buf.data(), size) != size) return out;
  const BYTE* p = buf.data() + 8;  // skip RawSMBIOSData header
  const BYTE* end = buf.data() + size;
  while (p + 4 <= end) {
    BYTE type = p[0], len = p[1];
    if (type == 127 || len < 4 || p + len > end) break;
    if (type == 0 && len >= 6) { out.biosVendor = smbStr(p, len, p[4], end); out.biosVersion = smbStr(p, len, p[5], end); }
    else if (type == 1 && len >= 8) { out.sysVendor = smbStr(p, len, p[4], end); out.sysProduct = smbStr(p, len, p[5], end); out.serial = smbStr(p, len, p[7], end); }
    else if (type == 2 && len >= 6) { out.boardVendor = smbStr(p, len, p[4], end); out.boardProduct = smbStr(p, len, p[5], end); }
    const BYTE* q = p + len;
    while (q + 1 < end && !(q[0] == 0 && q[1] == 0)) ++q;  // string table ends with a double NUL
    p = q + 2;
  }
  return out;
}

std::string narrow(const wchar_t* w) {
  if (!w || !*w) return {};
  int n = WideCharToMultiByte(CP_UTF8, 0, w, -1, nullptr, 0, nullptr, nullptr);
  std::string s(n > 0 ? n - 1 : 0, '\0');
  if (n > 1) WideCharToMultiByte(CP_UTF8, 0, w, -1, s.data(), n, nullptr, nullptr);
  return s;
}

// USB notifications -------------------------------------------------------
Napi::ThreadSafeFunction g_usbTsfn;
std::thread g_usbThread;
std::atomic<bool> g_usbRun{false};
std::atomic<DWORD> g_usbThreadId{0};
std::atomic<bool> g_usbStop{false};

LRESULT CALLBACK UsbWndProc(HWND h, UINT m, WPARAM w, LPARAM l) {
  if (m == WM_DEVICECHANGE && (w == DBT_DEVICEARRIVAL || w == DBT_DEVICEREMOVECOMPLETE) && g_usbRun) {
    bool arrived = (w == DBT_DEVICEARRIVAL);
    g_usbTsfn.NonBlockingCall([arrived](Napi::Env env, Napi::Function cb) {
      if (env == nullptr || cb == nullptr) return;
      Napi::Object ev = Napi::Object::New(env);
      ev.Set("arrived", arrived);
      cb.Call({ev});
    });
    return TRUE;
  }
  return DefWindowProcW(h, m, w, l);
}

// `started` receives true only when the window AND the device notification both exist. Without the notification the callback would never
// fire, and the caller must hear that so the JavaScript side keeps relying on polling.
void UsbThread(std::promise<bool> started) {
  g_usbThreadId = GetCurrentThreadId();
  MSG msg;
  PeekMessageW(&msg, nullptr, WM_USER, WM_USER, PM_NOREMOVE);
  WNDCLASSW wc{};
  wc.lpfnWndProc = UsbWndProc;
  wc.hInstance = GetModuleHandleW(nullptr);
  wc.lpszClassName = L"MeasurUsbWatch";
  RegisterClassW(&wc);  // fails harmlessly with ERROR_CLASS_ALREADY_EXISTS on a second watch after the first was cleaned up late
  HWND wnd = CreateWindowExW(0, wc.lpszClassName, L"", 0, 0, 0, 0, 0, HWND_MESSAGE, nullptr, wc.hInstance, nullptr);
  HDEVNOTIFY n = nullptr;
  if (wnd) {
    DEV_BROADCAST_DEVICEINTERFACE_W f{};
    f.dbcc_size = sizeof(f);
    f.dbcc_devicetype = DBT_DEVTYP_DEVICEINTERFACE;
    f.dbcc_classguid = GUID_DEVINTERFACE_USB_DEVICE;
    n = RegisterDeviceNotificationW(wnd, &f, DEVICE_NOTIFY_WINDOW_HANDLE);
  }
  started.set_value(wnd != nullptr && n != nullptr);
  while (wnd && n && !g_usbStop && GetMessageW(&msg, nullptr, 0, 0) > 0) { TranslateMessage(&msg); DispatchMessageW(&msg); }
  if (n) UnregisterDeviceNotification(n);
  if (wnd) DestroyWindow(wnd);
  UnregisterClassW(wc.lpszClassName, wc.hInstance);
}

void StopUsbThread() {
  if (g_usbThread.joinable()) {
    g_usbStop = true;
    DWORD id = g_usbThreadId.load();
    if (id) PostThreadMessageW(id, WM_QUIT, 0, 0);
    g_usbThread.join();
  }
  g_usbThreadId = 0;
  g_usbStop = false;
}

}  // namespace

Napi::Value VmSignals(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  Napi::Object o = Napi::Object::New(env);
#ifdef MEASUR_X86
  int r[4] = {0, 0, 0, 0};
  __cpuid(r, 1);
  bool hv = (r[2] & (1 << 31)) != 0;
  o.Set("hypervisorBit", hv);
  if (hv) {
    __cpuid(r, 0x40000000);
    char vendor[13] = {0};
    memcpy(vendor + 0, &r[1], 4); memcpy(vendor + 4, &r[2], 4); memcpy(vendor + 8, &r[3], 4);
    o.Set("hypervisorVendor", std::string(vendor));
    unsigned maxLeaf = (unsigned)r[0];
    if (std::string(vendor) == "Microsoft Hv" && maxLeaf >= 0x40000003) {
      __cpuid(r, 0x40000003);
      o.Set("rootPartition", (r[1] & (1 << 12)) != 0);  // EBX bit 12 = CpuManagement (mask bit 44): granted to the root partition only
    } else {
      o.Set("rootPartition", env.Null());
    }
  } else {
    o.Set("hypervisorVendor", env.Null());
    o.Set("rootPartition", false);
  }
#else
  // Windows on ARM: there is no CPUID. null means "unknown" to the JavaScript side, which then relies on SMBIOS, drivers and services.
  o.Set("hypervisorBit", env.Null());
  o.Set("hypervisorVendor", env.Null());
  o.Set("rootPartition", env.Null());
#endif
  o.Set("remoteSession", GetSystemMetrics(SM_REMOTESESSION) != 0);
  Smbios s = readSmbios();
  Napi::Object sm = Napi::Object::New(env);
  sm.Set("manufacturer", s.sysVendor); sm.Set("product", s.sysProduct); sm.Set("biosVendor", s.biosVendor); sm.Set("biosVersion", s.biosVersion);
  sm.Set("boardVendor", s.boardVendor); sm.Set("boardProduct", s.boardProduct); sm.Set("serial", s.serial);
  o.Set("smbios", sm);
  return o;
}

Napi::Value ListUsb(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  Napi::Array out = Napi::Array::New(env);
  HDEVINFO set = SetupDiGetClassDevsW(nullptr, L"USB", nullptr, DIGCF_PRESENT | DIGCF_ALLCLASSES);
  if (set == INVALID_HANDLE_VALUE) return out;
  SP_DEVINFO_DATA d{sizeof(d)};
  uint32_t n = 0;
  for (DWORD i = 0; SetupDiEnumDeviceInfo(set, i, &d); ++i) {
    wchar_t id[512] = L"", name[256] = L"", cls[128] = L"";
    SetupDiGetDeviceInstanceIdW(set, &d, id, 512, nullptr);
    SetupDiGetDeviceRegistryPropertyW(set, &d, SPDRP_FRIENDLYNAME, nullptr, reinterpret_cast<PBYTE>(name), sizeof(name), nullptr);
    if (!*name) SetupDiGetDeviceRegistryPropertyW(set, &d, SPDRP_DEVICEDESC, nullptr, reinterpret_cast<PBYTE>(name), sizeof(name), nullptr);
    SetupDiGetDeviceRegistryPropertyW(set, &d, SPDRP_CLASS, nullptr, reinterpret_cast<PBYTE>(cls), sizeof(cls), nullptr);
    unsigned vid = 0, pid = 0;
    const wchar_t* v = wcsstr(id, L"VID_");
    const wchar_t* p = wcsstr(id, L"PID_");
    bool hasIds = v && p && swscanf_s(v + 4, L"%4x", &vid) == 1 && swscanf_s(p + 4, L"%4x", &pid) == 1;
    Napi::Object o = Napi::Object::New(env);
    o.Set("id", narrow(id));
    o.Set("name", narrow(*name ? name : L"USB device"));
    o.Set("class", narrow(cls));
    if (hasIds) { o.Set("vendorId", vid); o.Set("productId", pid); } else { o.Set("vendorId", env.Null()); o.Set("productId", env.Null()); }
    out.Set(n++, o);
  }
  SetupDiDestroyDeviceInfoList(set);
  return out;
}

// watchUsb(callback) -> unwatch(). Throws when notifications cannot be registered, so the caller keeps polling instead of trusting a dead watcher.
// Only one watcher exists at a time: a second call returns a no-op unwatch and its callback is not used.
Napi::Value WatchUsb(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 1 || !info[0].IsFunction()) { Napi::TypeError::New(env, "watchUsb(callback)").ThrowAsJavaScriptException(); return env.Null(); }
  if (g_usbRun) return Napi::Function::New(env, [](const Napi::CallbackInfo& i) { return i.Env().Undefined(); });
  StopUsbThread();  // join a thread that ended on its own after an earlier failed start
  g_usbTsfn = Napi::ThreadSafeFunction::New(env, info[0].As<Napi::Function>(), "measur-usb", 0, 1);
  g_usbTsfn.Unref(env);
  g_usbRun = true;
  std::promise<bool> started;
  std::future<bool> ready = started.get_future();
  g_usbThread = std::thread(UsbThread, std::move(started));
  bool ok = false;
  if (ready.wait_for(std::chrono::seconds(5)) == std::future_status::ready) ok = ready.get();
  if (!ok) {
    g_usbRun = false;
    StopUsbThread();
    g_usbTsfn.Release();
    Napi::Error::New(env, "USB device notifications could not be registered").ThrowAsJavaScriptException();
    return env.Null();
  }
  return Napi::Function::New(env, [](const Napi::CallbackInfo& i) {
    if (g_usbRun) {
      g_usbRun = false;  // stop accepting events first so nothing is queued while the function is released
      StopUsbThread();
      g_usbTsfn.Release();
    }
    return i.Env().Undefined();
  });
}
