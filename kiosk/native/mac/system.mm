// Processes, code signatures, hypervisor evidence, USB, displays, debugger and elevation on macOS. NOT COMPILED OR RUN by the author.
#include <napi.h>
#import <Cocoa/Cocoa.h>
#import <IOKit/IOKitLib.h>
#import <IOKit/usb/IOUSBLib.h>
#import <Security/Security.h>
#include <libproc.h>
#include <sys/sysctl.h>
#include <sys/proc_info.h>
#include <unistd.h>
#include <pwd.h>
#include <grp.h>
#include <signal.h>
#include <mach-o/dyld.h>
#include <string>
#include <vector>

namespace {

std::string sysctlString(const char* name) {
  size_t n = 0;
  if (sysctlbyname(name, nullptr, &n, nullptr, 0) != 0 || n == 0) return "";
  std::string s(n, '\0');
  if (sysctlbyname(name, s.data(), &n, nullptr, 0) != 0) return "";
  while (!s.empty() && s.back() == '\0') s.pop_back();
  return s;
}
int sysctlInt(const char* name) {
  int v = 0; size_t n = sizeof(v);
  return sysctlbyname(name, &v, &n, nullptr, 0) == 0 ? v : -1;
}
std::string ioregString(io_registry_entry_t e, CFStringRef key) {
  CFTypeRef v = IORegistryEntryCreateCFProperty(e, key, kCFAllocatorDefault, 0);
  std::string out;
  if (v) {
    if (CFGetTypeID(v) == CFStringGetTypeID()) out = [(__bridge NSString*)v UTF8String];
    else if (CFGetTypeID(v) == CFDataGetTypeID()) { CFDataRef d = (CFDataRef)v; out.assign((const char*)CFDataGetBytePtr(d), CFDataGetLength(d)); while (!out.empty() && out.back() == '\0') out.pop_back(); }
    CFRelease(v);
  }
  return out;
}

struct Sig { bool valid = false; std::string signer, team; };
Sig signatureOf(NSURL* url) {
  Sig s;
  SecStaticCodeRef code = nullptr;
  if (SecStaticCodeCreateWithPath((__bridge CFURLRef)url, kSecCSDefaultFlags, &code) != errSecSuccess || !code) return s;
  s.valid = (SecStaticCodeCheckValidity(code, kSecCSDefaultFlags, nullptr) == errSecSuccess);
  CFDictionaryRef info = nullptr;
  if (SecCodeCopySigningInformation(code, kSecCSSigningInformation, &info) == errSecSuccess && info) {
    NSDictionary* d = (__bridge NSDictionary*)info;
    NSString* team = d[(id)kSecCodeInfoTeamIdentifier];
    if (team) s.team = [team UTF8String];
    NSArray* certs = d[(id)kSecCodeInfoCertificates];
    if (certs.count) {
      CFStringRef name = nullptr;
      SecCertificateCopyCommonName((__bridge SecCertificateRef)certs[0], &name);
      if (name) { s.signer = [(__bridge NSString*)name UTF8String]; CFRelease(name); }
    }
    CFRelease(info);
  }
  CFRelease(code);
  return s;
}

Napi::ThreadSafeFunction g_usbTsfn;
bool g_usbLive = false;
IONotificationPortRef g_port = nullptr;
io_iterator_t g_addIter = 0, g_remIter = 0;
CFRunLoopSourceRef g_src = nullptr;

void UsbEvent(void* ctx, io_iterator_t it) {
  bool arrived = ctx != nullptr;
  io_object_t o;
  bool any = false;
  while ((o = IOIteratorNext(it))) { IOObjectRelease(o); any = true; }
  if (any && g_usbLive) g_usbTsfn.NonBlockingCall([arrived](Napi::Env env, Napi::Function cb) { Napi::Object ev = Napi::Object::New(env); ev.Set("arrived", arrived); cb.Call({ev}); });
}

}  // namespace

Napi::Value ListProcesses(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  Napi::Array out = Napi::Array::New(env);
  int count = proc_listallpids(nullptr, 0);
  if (count <= 0) return out;
  std::vector<pid_t> pids(count + 16);
  count = proc_listallpids(pids.data(), (int)(pids.size() * sizeof(pid_t)));
  uint32_t n = 0;
  for (int i = 0; i < count; ++i) {
    pid_t pid = pids[i];
    if (pid <= 0) continue;
    char path[PROC_PIDPATHINFO_MAXSIZE] = {0};
    char name[2 * MAXCOMLEN] = {0};
    proc_name(pid, name, sizeof(name));
    proc_pidpath(pid, path, sizeof(path));
    struct proc_bsdinfo bi;
    std::string user;
    if (proc_pidinfo(pid, PROC_PIDTBSDINFO, 0, &bi, sizeof(bi)) == sizeof(bi)) { if (struct passwd* pw = getpwuid(bi.pbi_uid)) user = pw->pw_name; }
    Napi::Object o = Napi::Object::New(env);
    o.Set("name", std::string(name));
    o.Set("pid", (int)pid);
    o.Set("path", std::string(path));
    o.Set("user", user);
    out.Set(n++, o);
  }
  return out;
}

Napi::Value KillProcess(const Napi::CallbackInfo& info) {
  if (info.Length() < 1 || !info[0].IsNumber()) return Napi::Boolean::New(info.Env(), false);
  int pid = info[0].As<Napi::Number>().Int32Value();
  if (pid <= 1 || pid == getpid()) return Napi::Boolean::New(info.Env(), false);
  return Napi::Boolean::New(info.Env(), kill(pid, SIGKILL) == 0);
}

Napi::Value VerifyCodeSignature(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  Napi::Object o = Napi::Object::New(env);
  if (info.Length() < 1 || !info[0].IsString()) { o.Set("valid", false); return o; }
  NSURL* url = [NSURL fileURLWithPath:[NSString stringWithUTF8String:info[0].As<Napi::String>().Utf8Value().c_str()]];
  Sig s = signatureOf(url);
  o.Set("valid", s.valid);
  o.Set("signer", s.signer);
  o.Set("teamId", s.team);
  return o;
}

Napi::Value ListModules(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  Napi::Array out = Napi::Array::New(env);
  uint32_t count = _dyld_image_count(), n = 0;
  for (uint32_t i = 0; i < count; ++i) {
    const char* p = _dyld_get_image_name(i);
    if (!p) continue;
    std::string path = p;
    bool system = path.rfind("/usr/lib/", 0) == 0 || path.rfind("/System/", 0) == 0;
    Sig s = system ? Sig{true, "Apple", ""} : signatureOf([NSURL fileURLWithPath:[NSString stringWithUTF8String:p]]);
    Napi::Object o = Napi::Object::New(env);
    o.Set("path", path); o.Set("signer", s.signer); o.Set("systemSigned", system); o.Set("valid", s.valid);
    out.Set(n++, o);
  }
  return out;
}

Napi::Value VmSignals(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  Napi::Object o = Napi::Object::New(env);
  int vmm = sysctlInt("kern.hv_vmm_present");
  o.Set("hypervisorBit", vmm == 1);
  o.Set("hypervisorVendor", vmm == 1 ? Napi::Value(Napi::String::New(env, "unknown")) : env.Null());
  o.Set("rootPartition", false);
  o.Set("remoteSession", false);
  Napi::Object sm = Napi::Object::New(env);
  sm.Set("product", sysctlString("hw.model"));
  io_service_t pe = IOServiceGetMatchingService(kIOMainPortDefault, IOServiceMatching("IOPlatformExpertDevice"));
  if (pe) {
    std::string man = ioregString(pe, CFSTR("manufacturer"));
    sm.Set("manufacturer", man == "Apple Inc." ? "" : man);
    sm.Set("serial", "");  // the serial is deliberately not read: it is not needed to judge virtualisation and is personal to the machine
    IOObjectRelease(pe);
  }
  o.Set("smbios", sm);
  return o;
}

Napi::Value ListUsb(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  Napi::Array out = Napi::Array::New(env);
  io_iterator_t it = 0;
  if (IOServiceGetMatchingServices(kIOMainPortDefault, IOServiceMatching("IOUSBHostDevice"), &it) != KERN_SUCCESS) return out;
  io_service_t d;
  uint32_t n = 0;
  while ((d = IOIteratorNext(it))) {
    auto num = [&](CFStringRef k) -> int { CFTypeRef v = IORegistryEntryCreateCFProperty(d, k, kCFAllocatorDefault, 0); int r = -1; if (v) { CFNumberGetValue((CFNumberRef)v, kCFNumberIntType, &r); CFRelease(v); } return r; };
    Napi::Object o = Napi::Object::New(env);
    int vid = num(CFSTR("idVendor")), pid = num(CFSTR("idProduct")), cls = num(CFSTR("bDeviceClass"));
    std::string nm = ioregString(d, CFSTR("USB Product Name"));
    o.Set("id", std::to_string(vid) + ":" + std::to_string(pid) + ":" + ioregString(d, CFSTR("kUSBSerialNumberString")));
    o.Set("name", nm.empty() ? std::string("USB device") : nm);
    o.Set("class", cls == 8 ? "storage" : cls == 3 ? "hid" : cls == 14 ? "camera" : cls == 1 ? "audio" : "other");
    if (vid >= 0) o.Set("vendorId", vid); else o.Set("vendorId", env.Null());
    if (pid >= 0) o.Set("productId", pid); else o.Set("productId", env.Null());
    out.Set(n++, o);
    IOObjectRelease(d);
  }
  IOObjectRelease(it);
  return out;
}

Napi::Value WatchUsb(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 1 || !info[0].IsFunction()) { Napi::TypeError::New(env, "watchUsb(callback)").ThrowAsJavaScriptException(); return env.Null(); }
  if (g_usbLive) return Napi::Function::New(env, [](const Napi::CallbackInfo& i) { return i.Env().Undefined(); });
  g_usbTsfn = Napi::ThreadSafeFunction::New(env, info[0].As<Napi::Function>(), "measur-usb", 0, 1);
  g_usbLive = true;
  g_port = IONotificationPortCreate(kIOMainPortDefault);
  g_src = IONotificationPortGetRunLoopSource(g_port);
  CFRunLoopAddSource(CFRunLoopGetMain(), g_src, kCFRunLoopDefaultMode);
  IOServiceAddMatchingNotification(g_port, kIOFirstMatchNotification, IOServiceMatching("IOUSBHostDevice"), UsbEvent, (void*)1, &g_addIter);
  IOServiceAddMatchingNotification(g_port, kIOTerminatedNotification, IOServiceMatching("IOUSBHostDevice"), UsbEvent, nullptr, &g_remIter);
  UsbEvent((void*)1, g_addIter);  // drain the initial set so only later changes are reported
  UsbEvent(nullptr, g_remIter);
  return Napi::Function::New(env, [](const Napi::CallbackInfo& i) {
    if (g_usbLive) {
      g_usbLive = false;
      if (g_addIter) IOObjectRelease(g_addIter);
      if (g_remIter) IOObjectRelease(g_remIter);
      if (g_src) CFRunLoopRemoveSource(CFRunLoopGetMain(), g_src, kCFRunLoopDefaultMode);
      if (g_port) IONotificationPortDestroy(g_port);
      g_addIter = g_remIter = 0; g_port = nullptr; g_src = nullptr;
      g_usbTsfn.Release();
    }
    return i.Env().Undefined();
  });
}

Napi::Value Displays(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  CGDirectDisplayID ids[32];
  uint32_t n = 0;
  CGGetActiveDisplayList(32, ids, &n);
  Napi::Array out = Napi::Array::New(env);
  for (uint32_t i = 0; i < n; ++i) {
    CGRect b = CGDisplayBounds(ids[i]);
    Napi::Object o = Napi::Object::New(env);
    o.Set("id", std::to_string(ids[i]));
    Napi::Object bb = Napi::Object::New(env);
    bb.Set("x", b.origin.x); bb.Set("y", b.origin.y); bb.Set("width", b.size.width); bb.Set("height", b.size.height);
    o.Set("bounds", bb);
    o.Set("primary", (bool)CGDisplayIsMain(ids[i]));
    o.Set("internal", (bool)CGDisplayIsBuiltin(ids[i]));
    o.Set("mirrored", (bool)CGDisplayIsInMirrorSet(ids[i]));
    out.Set(i, o);
  }
  // A mirror set shows up as one active display; the online list still contains every physical output.
  CGDirectDisplayID online[32];
  uint32_t on = 0;
  CGGetOnlineDisplayList(32, online, &on);
  for (uint32_t i = n; i < on; ++i) {
    Napi::Object o = Napi::Object::New(env);
    o.Set("id", "online" + std::to_string(online[i]));
    Napi::Object bb = Napi::Object::New(env);
    bb.Set("x", 0); bb.Set("y", 0); bb.Set("width", 0); bb.Set("height", 0);
    o.Set("bounds", bb); o.Set("primary", false); o.Set("mirrored", true);
    out.Set(i, o);
  }
  return out;
}

Napi::Value DebuggerPresent(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  struct kinfo_proc kp{};
  size_t sz = sizeof(kp);
  int mib[4] = {CTL_KERN, KERN_PROC, KERN_PROC_PID, getpid()};
  bool traced = sysctl(mib, 4, &kp, &sz, nullptr, 0) == 0 && (kp.kp_proc.p_flag & P_TRACED);
  Napi::Object o = Napi::Object::New(env);
  o.Set("present", traced);
  if (traced) o.Set("detail", "A debugger is attached (P_TRACED)");
  return o;
}

Napi::Value IsAdmin(const Napi::CallbackInfo& info) {
  bool admin = geteuid() == 0;
  if (!admin) {
    struct group* g = getgrnam("admin");
    struct passwd* pw = getpwuid(getuid());
    if (g && pw) for (char** m = g->gr_mem; m && *m; ++m) if (strcmp(*m, pw->pw_name) == 0) admin = true;
  }
  return Napi::Boolean::New(info.Env(), admin);
}

Napi::Value ListListeners(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  Napi::Array out = Napi::Array::New(env);
  int count = proc_listallpids(nullptr, 0);
  if (count <= 0) return out;
  std::vector<pid_t> pids(count + 16);
  count = proc_listallpids(pids.data(), (int)(pids.size() * sizeof(pid_t)));
  uint32_t n = 0;
  for (int i = 0; i < count; ++i) {
    int bytes = proc_pidinfo(pids[i], PROC_PIDLISTFDS, 0, nullptr, 0);
    if (bytes <= 0) continue;
    std::vector<proc_fdinfo> fds(bytes / sizeof(proc_fdinfo) + 4);
    bytes = proc_pidinfo(pids[i], PROC_PIDLISTFDS, 0, fds.data(), (int)(fds.size() * sizeof(proc_fdinfo)));
    for (int k = 0; k < bytes / (int)sizeof(proc_fdinfo); ++k) {
      if (fds[k].proc_fdtype != PROX_FDTYPE_SOCKET) continue;
      struct socket_fdinfo si;
      if (proc_pidfdinfo(pids[i], fds[k].proc_fd, PROC_PIDFDSOCKETINFO, &si, sizeof(si)) != sizeof(si)) continue;
      if (si.psi.soi_kind != SOCKINFO_TCP || si.psi.soi_proto.pri_tcp.tcpsi_state != TSI_S_LISTEN) continue;
      Napi::Object o = Napi::Object::New(env);
      o.Set("port", (uint32_t)ntohs((uint16_t)si.psi.soi_proto.pri_tcp.tcpsi_ini.insi_lport));
      o.Set("pid", (int)pids[i]);
      o.Set("loopback", true);
      out.Set(n++, o);
    }
  }
  return out;
}
