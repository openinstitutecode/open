// ============================================================================================================================
// UNTESTED ON WINDOWS. Batch K1d compiled this file warning-free under MinGW (Linux cross-compiler) and linked it with only napi_* symbols unresolved.
// It has NOT been built with MSVC, NOT loaded into Node/Electron on Windows, and NOT exercised on a real machine. Expect to debug it. See
// kiosk/UNTESTED-WINDOWS.md for what is known to be unverified.
// ============================================================================================================================
// Process list, kill, module scan, debugger checks, code signature (embedded AND catalog), listening ports (IPv4 and IPv6) and elevation.
#include <napi.h>
#include <winsock2.h>   // AF_INET, ntohs: WIN32_LEAN_AND_MEAN removes it from windows.h; must precede windows.h
#include <ws2tcpip.h>
#include <windows.h>
#include <tlhelp32.h>
#include <psapi.h>
#include <softpub.h>
#include <wincrypt.h>
#include <bcrypt.h>
#include <wintrust.h>
#include <mscat.h>
#include <iphlpapi.h>
#include <algorithm>
#include <string>
#include <vector>

namespace {

std::string narrow(const std::wstring& w) {
  if (w.empty()) return {};
  int n = WideCharToMultiByte(CP_UTF8, 0, w.data(), (int)w.size(), nullptr, 0, nullptr, nullptr);
  std::string s(n, '\0');
  WideCharToMultiByte(CP_UTF8, 0, w.data(), (int)w.size(), s.data(), n, nullptr, nullptr);
  return s;
}
std::wstring widen(const std::string& s) {
  if (s.empty()) return {};
  int n = MultiByteToWideChar(CP_UTF8, 0, s.data(), (int)s.size(), nullptr, 0);
  std::wstring w(n, L'\0');
  MultiByteToWideChar(CP_UTF8, 0, s.data(), (int)s.size(), w.data(), n);
  return w;
}

std::wstring imagePath(DWORD pid) {
  HANDLE h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, FALSE, pid);
  if (!h) return L"";
  wchar_t buf[MAX_PATH * 2];
  DWORD n = (DWORD)(sizeof(buf) / sizeof(buf[0]));
  std::wstring out;
  if (QueryFullProcessImageNameW(h, 0, buf, &n)) out.assign(buf, n);
  CloseHandle(h);
  return out;
}

std::string ownerName(DWORD pid) {
  HANDLE p = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, FALSE, pid);
  if (!p) return "";
  HANDLE tok = nullptr;
  std::string out;
  if (OpenProcessToken(p, TOKEN_QUERY, &tok)) {
    DWORD len = 0;
    GetTokenInformation(tok, TokenUser, nullptr, 0, &len);
    std::vector<BYTE> buf(len);
    if (len && GetTokenInformation(tok, TokenUser, buf.data(), len, &len)) {
      wchar_t name[256], dom[256];
      DWORD nl = 256, dl = 256;
      SID_NAME_USE use;
      if (LookupAccountSidW(nullptr, reinterpret_cast<TOKEN_USER*>(buf.data())->User.Sid, name, &nl, dom, &dl, &use)) out = narrow(name);
    }
    CloseHandle(tok);
  }
  CloseHandle(p);
  return out;
}

struct Signature { bool valid = false; bool system = false; std::string signer; };

std::string signerOf(const std::wstring& path) {
  HCERTSTORE store = nullptr;
  HCRYPTMSG msg = nullptr;
  std::string out;
  if (CryptQueryObject(CERT_QUERY_OBJECT_FILE, path.c_str(), CERT_QUERY_CONTENT_FLAG_PKCS7_SIGNED | CERT_QUERY_CONTENT_FLAG_PKCS7_SIGNED_EMBED, CERT_QUERY_FORMAT_FLAG_BINARY, 0, nullptr, nullptr, nullptr, &store, &msg, nullptr)) {
    DWORD size = 0;
    if (CryptMsgGetParam(msg, CMSG_SIGNER_INFO_PARAM, 0, nullptr, &size)) {
      std::vector<BYTE> buf(size);
      if (CryptMsgGetParam(msg, CMSG_SIGNER_INFO_PARAM, 0, buf.data(), &size)) {
        auto* si = reinterpret_cast<CMSG_SIGNER_INFO*>(buf.data());
        CERT_INFO ci{};
        ci.Issuer = si->Issuer;
        ci.SerialNumber = si->SerialNumber;
        PCCERT_CONTEXT cert = CertFindCertificateInStore(store, X509_ASN_ENCODING | PKCS_7_ASN_ENCODING, 0, CERT_FIND_SUBJECT_CERT, &ci, nullptr);
        if (cert) {
          wchar_t name[256];
          if (CertGetNameStringW(cert, CERT_NAME_SIMPLE_DISPLAY_TYPE, 0, nullptr, name, 256)) out = narrow(name);
          CertFreeCertificateContext(cert);
        }
      }
    }
  }
  if (store) CertCloseStore(store, 0);
  if (msg) CryptMsgClose(msg);
  return out;
}

// Most files that ship with Windows (kernel32.dll, user32.dll, ...) carry NO embedded signature: Microsoft signs a catalog (.cat) that lists
// their hashes. WinVerifyTrust on the file alone reports TRUST_E_NOSIGNATURE for them, so the catalog has to be looked up and verified instead.
// Returns true and fills `catalogFile` when the file's hash is listed in an installed catalog; `member` is the tag WinVerifyTrust needs.
// The "2" variants (SHA-256 aware) are resolved at run time: they exist on Windows 8 and later, and older import libraries (including MinGW's)
// do not declare them. Without them the catalog fallback is simply skipped and only embedded signatures are recognised.
typedef BOOL(WINAPI* AcquireCtx2Fn)(HCATADMIN*, const GUID*, PCWSTR, PCCERT_STRONG_SIGN_PARA, DWORD);
typedef BOOL(WINAPI* CalcHash2Fn)(HCATADMIN, HANDLE, DWORD*, BYTE*, DWORD);

bool findCatalog(const std::wstring& path, std::wstring& catalogFile, std::wstring& member, std::vector<BYTE>& hash) {
  HANDLE f = CreateFileW(path.c_str(), GENERIC_READ, FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE, nullptr, OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, nullptr);
  if (f == INVALID_HANDLE_VALUE) return false;
  bool found = false;
  HCATADMIN admin = nullptr;
  HMODULE wt = GetModuleHandleW(L"wintrust.dll");
  if (!wt) wt = LoadLibraryW(L"wintrust.dll");
  auto acquire = wt ? reinterpret_cast<AcquireCtx2Fn>(reinterpret_cast<void*>(GetProcAddress(wt, "CryptCATAdminAcquireContext2"))) : nullptr;
  auto calc = wt ? reinterpret_cast<CalcHash2Fn>(reinterpret_cast<void*>(GetProcAddress(wt, "CryptCATAdminCalcHashFromFileHandle2"))) : nullptr;
  if (acquire && calc && acquire(&admin, nullptr, BCRYPT_SHA256_ALGORITHM, nullptr, 0)) {
    DWORD n = 0;
    calc(admin, f, &n, nullptr, 0);
    if (n > 0) {
      hash.assign(n, 0);
      if (calc(admin, f, &n, hash.data(), 0)) {
        HCATINFO cat = CryptCATAdminEnumCatalogFromHash(admin, hash.data(), n, 0, nullptr);
        if (cat) {
          CATALOG_INFO ci{};
          ci.cbStruct = sizeof(ci);
          if (CryptCATCatalogInfoFromContext(cat, &ci, 0)) {
            catalogFile = ci.wszCatalogFile;
            // The member tag is the hex of the hash, upper case.
            static const wchar_t* hex = L"0123456789ABCDEF";
            member.clear();
            for (DWORD i = 0; i < n; ++i) { member.push_back(hex[hash[i] >> 4]); member.push_back(hex[hash[i] & 15]); }
            found = true;
          }
          CryptCATAdminReleaseCatalogContext(admin, cat, 0);
        }
      }
    }
    CryptCATAdminReleaseContext(admin, 0);
  }
  CloseHandle(f);
  return found;
}

Signature checkSignature(const std::wstring& path) {
  Signature s;
  // 1. Embedded Authenticode signature (third-party DLLs, the kiosk's own binary).
  WINTRUST_FILE_INFO fi{};
  fi.cbStruct = sizeof(fi);
  fi.pcwszFilePath = path.c_str();
  WINTRUST_DATA wd{};
  wd.cbStruct = sizeof(wd);
  wd.dwUIChoice = WTD_UI_NONE;
  wd.fdwRevocationChecks = WTD_REVOKE_NONE;  // an offline exam machine must still pass; revocation is the server's concern
  wd.dwUnionChoice = WTD_CHOICE_FILE;
  wd.pFile = &fi;
  wd.dwStateAction = WTD_STATEACTION_VERIFY;
  wd.dwProvFlags = WTD_SAFER_FLAG;
  GUID action = WINTRUST_ACTION_GENERIC_VERIFY_V2;
  LONG rc = WinVerifyTrust(nullptr, &action, &wd);
  wd.dwStateAction = WTD_STATEACTION_CLOSE;
  WinVerifyTrust(nullptr, &action, &wd);
  std::wstring signedBy = path;  // the file whose PKCS#7 blob names the signer
  if (rc != ERROR_SUCCESS) {
    // 2. Catalog signature (operating-system files).
    std::wstring catFile, member;
    std::vector<BYTE> hash;
    if (findCatalog(path, catFile, member, hash)) {
      WINTRUST_CATALOG_INFO cat{};
      cat.cbStruct = sizeof(cat);
      cat.pcwszCatalogFilePath = catFile.c_str();
      cat.pcwszMemberTag = member.c_str();
      cat.pcwszMemberFilePath = path.c_str();
      cat.pbCalculatedFileHash = hash.data();
      cat.cbCalculatedFileHash = (DWORD)hash.size();
      WINTRUST_DATA cd{};
      cd.cbStruct = sizeof(cd);
      cd.dwUIChoice = WTD_UI_NONE;
      cd.fdwRevocationChecks = WTD_REVOKE_NONE;
      cd.dwUnionChoice = WTD_CHOICE_CATALOG;
      cd.pCatalog = &cat;
      cd.dwStateAction = WTD_STATEACTION_VERIFY;
      GUID drv = WINTRUST_ACTION_GENERIC_VERIFY_V2;
      rc = WinVerifyTrust(nullptr, &drv, &cd);
      cd.dwStateAction = WTD_STATEACTION_CLOSE;
      WinVerifyTrust(nullptr, &drv, &cd);
      if (rc == ERROR_SUCCESS) signedBy = catFile;
    }
  }
  s.valid = (rc == ERROR_SUCCESS);
  if (s.valid) {
    s.signer = signerOf(signedBy);
    s.system = s.signer.find("Microsoft") != std::string::npos;
  }
  return s;
}

}  // namespace

Napi::Value ListProcesses(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  Napi::Array out = Napi::Array::New(env);
  HANDLE snap = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
  if (snap == INVALID_HANDLE_VALUE) return out;
  PROCESSENTRY32W pe{sizeof(pe)};
  uint32_t i = 0;
  if (Process32FirstW(snap, &pe)) {
    do {
      Napi::Object o = Napi::Object::New(env);
      std::string name = narrow(pe.szExeFile);
      if (name.size() > 4 && _stricmp(name.c_str() + name.size() - 4, ".exe") == 0) name.resize(name.size() - 4);
      o.Set("name", name);
      o.Set("pid", (uint32_t)pe.th32ProcessID);
      o.Set("ppid", (uint32_t)pe.th32ParentProcessID);
      o.Set("path", narrow(imagePath(pe.th32ProcessID)));
      o.Set("user", ownerName(pe.th32ProcessID));
      out.Set(i++, o);
    } while (Process32NextW(snap, &pe));
  }
  CloseHandle(snap);
  return out;
}

Napi::Value KillProcess(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  if (info.Length() < 1 || !info[0].IsNumber()) return Napi::Boolean::New(env, false);
  DWORD pid = info[0].As<Napi::Number>().Uint32Value();
  if (pid == GetCurrentProcessId() || pid <= 4) return Napi::Boolean::New(env, false);  // never the kiosk itself or the system
  HANDLE h = OpenProcess(PROCESS_TERMINATE, FALSE, pid);
  if (!h) return Napi::Boolean::New(env, false);
  BOOL ok = TerminateProcess(h, 1);
  CloseHandle(h);
  return Napi::Boolean::New(env, ok == TRUE);
}

Napi::Value VerifyCodeSignature(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  Napi::Object o = Napi::Object::New(env);
  if (info.Length() < 1 || !info[0].IsString()) { o.Set("valid", false); return o; }
  Signature s = checkSignature(widen(info[0].As<Napi::String>().Utf8Value()));
  o.Set("valid", s.valid);
  o.Set("signer", s.signer);
  return o;
}

Napi::Value ListModules(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  Napi::Array out = Napi::Array::New(env);
  HMODULE mods[1024];
  DWORD needed = 0;
  if (!EnumProcessModules(GetCurrentProcess(), mods, sizeof(mods), &needed)) return out;
  uint32_t n = std::min<DWORD>(needed / sizeof(HMODULE), 1024);
  uint32_t outIndex = 0;  // a module whose name cannot be read is skipped, so the result stays dense (no holes in the JavaScript array)
  for (uint32_t i = 0; i < n; ++i) {
    wchar_t path[MAX_PATH * 2];
    DWORD len = GetModuleFileNameW(mods[i], path, MAX_PATH * 2);
    if (!len) continue;
    Signature s = checkSignature(std::wstring(path, len));
    Napi::Object o = Napi::Object::New(env);
    o.Set("path", narrow(std::wstring(path, len)));
    o.Set("signer", s.signer);
    o.Set("systemSigned", s.valid && s.system);
    o.Set("valid", s.valid);
    out.Set(outIndex++, o);
  }
  return out;
}

typedef LONG (NTAPI* NtQueryInformationProcessFn)(HANDLE, ULONG, PVOID, ULONG, PULONG);

Napi::Value DebuggerPresent(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  Napi::Object o = Napi::Object::New(env);
  std::string why;
  if (IsDebuggerPresent()) why = "IsDebuggerPresent";
  BOOL remote = FALSE;
  if (!why.size() && CheckRemoteDebuggerPresent(GetCurrentProcess(), &remote) && remote) why = "CheckRemoteDebuggerPresent";
  if (!why.size()) {
    static auto fn = (NtQueryInformationProcessFn)GetProcAddress(GetModuleHandleW(L"ntdll.dll"), "NtQueryInformationProcess");
    if (fn) {
      DWORD_PTR port = 0;
      if (fn(GetCurrentProcess(), 7 /* ProcessDebugPort */, &port, sizeof(port), nullptr) == 0 && port != 0) why = "ProcessDebugPort";
    }
  }
  o.Set("present", !why.empty());
  if (!why.empty()) o.Set("detail", "A debugger is attached (" + why + ")");
  return o;
}

// The table can grow between the size query and the read, so the read is retried with the size Windows reports.
template <typename Table>
bool readTcpTable(ULONG family, std::vector<BYTE>& buf) {
  DWORD size = 0;
  for (int attempt = 0; attempt < 5; ++attempt) {
    DWORD rc = GetExtendedTcpTable(buf.empty() ? nullptr : buf.data(), &size, FALSE, family, TCP_TABLE_OWNER_PID_LISTENER, 0);
    if (rc == NO_ERROR) return true;
    if (rc != ERROR_INSUFFICIENT_BUFFER) return false;
    buf.assign(size + 64, 0);  // a little head-room: new listeners can appear while we read
    size = (DWORD)buf.size();
  }
  return false;
}

Napi::Value ListListeners(const Napi::CallbackInfo& info) {
  Napi::Env env = info.Env();
  Napi::Array out = Napi::Array::New(env);
  uint32_t n = 0;
  std::vector<BYTE> b4;
  if (readTcpTable<MIB_TCPTABLE_OWNER_PID>(AF_INET, b4)) {
    auto* t = reinterpret_cast<MIB_TCPTABLE_OWNER_PID*>(b4.data());
    for (DWORD i = 0; i < t->dwNumEntries; ++i) {
      Napi::Object o = Napi::Object::New(env);
      o.Set("port", (uint32_t)ntohs((u_short)t->table[i].dwLocalPort));
      o.Set("pid", (uint32_t)t->table[i].dwOwningPid);
      o.Set("loopback", (t->table[i].dwLocalAddr & 0xFF) == 127);
      o.Set("family", 4);
      out.Set(n++, o);
    }
  }
  std::vector<BYTE> b6;  // IPv6 listeners (a remote-control tool can listen on [::] only)
  if (readTcpTable<MIB_TCP6TABLE_OWNER_PID>(AF_INET6, b6)) {
    auto* t = reinterpret_cast<MIB_TCP6TABLE_OWNER_PID*>(b6.data());
    for (DWORD i = 0; i < t->dwNumEntries; ++i) {
      const BYTE* a = t->table[i].ucLocalAddr;
      bool loop = true;
      for (int k = 0; k < 15; ++k) if (a[k] != 0) loop = false;
      loop = loop && a[15] == 1;  // ::1
      Napi::Object o = Napi::Object::New(env);
      o.Set("port", (uint32_t)ntohs((u_short)t->table[i].dwLocalPort));
      o.Set("pid", (uint32_t)t->table[i].dwOwningPid);
      o.Set("loopback", loop);
      o.Set("family", 6);
      out.Set(n++, o);
    }
  }
  return out;
}

Napi::Value IsAdmin(const Napi::CallbackInfo& info) {
  BOOL admin = FALSE;
  PSID group = nullptr;
  SID_IDENTIFIER_AUTHORITY nt = SECURITY_NT_AUTHORITY;
  if (AllocateAndInitializeSid(&nt, 2, SECURITY_BUILTIN_DOMAIN_RID, DOMAIN_ALIAS_RID_ADMINS, 0, 0, 0, 0, 0, 0, &group)) {
    CheckTokenMembership(nullptr, group, &admin);
    FreeSid(group);
  }
  return Napi::Boolean::New(info.Env(), admin == TRUE);
}
