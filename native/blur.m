// macOS background blur for a transparent window, the call iTerm2 and WezTerm use. The vibrancy materials that
// Electron offers hide what is behind the window almost completely, so they cannot be used for this.
// Both CGS functions are private: fine for a downloaded app, not for the App Store.
#import <Cocoa/Cocoa.h>
#include <node_api.h>

extern int32_t CGSMainConnectionID(void);
extern int32_t CGSSetWindowBackgroundBlurRadius(int32_t connection, uint32_t window, int32_t radius);

// Takes BrowserWindow.getNativeWindowHandle(), which holds the window's NSView, and a radius.
static napi_value set_blur(napi_env env, napi_callback_info info) {
  size_t argc = 2, length = 0;
  napi_value argv[2], result;
  void *handle = NULL;
  int32_t radius = 0, status = -1;
  napi_get_cb_info(env, info, &argc, argv, NULL, NULL);
  napi_get_buffer_info(env, argv[0], &handle, &length);
  napi_get_value_int32(env, argv[1], &radius);
  if (length == sizeof(NSView *)) {
    NSWindow *window = [*(NSView **)handle window];
    // The blur covers the whole rectangle of a fully clear window. An all but invisible background
    // colour makes it follow the rounded corners.
    [window setBackgroundColor:[NSColor colorWithWhite:1 alpha:0.001]];
    status = CGSSetWindowBackgroundBlurRadius(CGSMainConnectionID(), (uint32_t)[window windowNumber], radius);
  }
  napi_create_int32(env, status, &result);
  return result;
}

NAPI_MODULE_INIT() {
  napi_value fn;
  napi_create_function(env, "setBlur", NAPI_AUTO_LENGTH, set_blur, NULL, &fn);
  napi_set_named_property(env, exports, "setBlur", fn);
  return exports;
}
