# Kiosk: what it cannot promise

1. **The native addons have not been built with MSVC or run on a real OS.** The Windows sources were later compile-checked and linked under MinGW (one Winsock include bug fixed) and Electron was run on Linux through the system check, but nothing native has loaded on Windows or macOS. The Windows C++ and macOS Objective-C++ addons were written against the documented APIs but never built. The CPUID root-partition check is marked UNVERIFIED in `system_info.cc`.
2. **Electron has only run on Linux, without the native addon.** Window, focus, clipboard, capture and webview guards were checked for syntax and wired into IPC but have not driven a real window.
3. **Screen-capture blocking is best effort.** `setContentProtection` / `WDA_EXCLUDEFROMCAPTURE` hide the window from most software capture but not from a camera pointed at the screen or from hardware capture cards. The kiosk reports what it detects; it cannot prove absence.
4. **macOS assessment mode needs an Apple entitlement** (`com.apple.developer.automatic-assessment-configuration`). Without it the kiosk falls back to presentation options.
5. **The log key lives in the kiosk process.** A user with full control of the machine and a debugger could forge events with a valid HMAC. The chain makes forgery detectable only against what the server already holds, and the integrity and anti-debug guards raise the cost but do not remove it.
6. **Swahili strings are unreviewed** by a native speaker.
7. **A VM or remote desktop is judged by evidence score**, so a well-hidden VM can pass; false positives are limited by not flagging the Hyper-V root partition.
8. **Former pre-existing failures are fixed in K1d** (unclaimed B9-REG area, unlabelled controls, focus rings, QR innerHTML, `<main>` landmark, and the loading/announcement audits now recognise the G1 shell's central layer). See `docs/K1D-HANDOVER.md` for current counts.
