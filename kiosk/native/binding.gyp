{
  "targets": [
    {
      "target_name": "measur_native",
      "cflags!": ["-fno-exceptions"],
      "cflags_cc!": ["-fno-exceptions"],
      "include_dirs": ["<!@(node -p \"require('node-addon-api').include\")"],
      "defines": ["NAPI_CPP_EXCEPTIONS", "NAPI_VERSION=8"],
      "conditions": [
        ["OS=='win'", {
          "sources": ["win/addon.cc", "win/keyboard_hook.cc", "win/system_ui.cc", "win/process.cc", "win/system_info.cc"],
          "libraries": ["user32.lib", "advapi32.lib", "shell32.lib", "wintrust.lib", "crypt32.lib", "psapi.lib", "setupapi.lib", "iphlpapi.lib", "ws2_32.lib"],
          "defines": ["UNICODE", "_UNICODE", "WIN32_LEAN_AND_MEAN", "NOMINMAX"],
          "msvs_settings": { "VCCLCompilerTool": { "ExceptionHandling": 1, "AdditionalOptions": ["/std:c++17", "/guard:cf"] }, "VCLinkerTool": { "AdditionalOptions": ["/DYNAMICBASE", "/NXCOMPAT", "/guard:cf"] } }
        }],
        ["OS=='mac'", {
          "sources": ["mac/addon.mm", "mac/event_tap.mm", "mac/assessment.mm", "mac/system.mm"],
          "xcode_settings": { "GCC_ENABLE_CPP_EXCEPTIONS": "YES", "CLANG_CXX_LANGUAGE_STANDARD": "c++17", "MACOSX_DEPLOYMENT_TARGET": "12.0", "OTHER_CFLAGS": ["-fobjc-arc"] },
          "link_settings": { "libraries": ["-framework Cocoa", "-framework ApplicationServices", "-framework Carbon", "-framework IOKit", "-framework Security", "-framework AutomaticAssessmentConfiguration"] }
        }]
      ]
    }
  ]
}
