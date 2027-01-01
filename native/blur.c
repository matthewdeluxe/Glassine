// macOS background blur for a transparent window, the call iTerm2 and WezTerm use. The vibrancy materials that
// Electron offers hide what is behind the window almost completely, so they cannot be used for this.
// Both CoreGraphics functions are private: fine for a downloaded app, not for the App Store.
#include <stdint.h>
#include <node_api.h>

extern int32_t CGSMainConnectionID(void);
extern int32_t CGSSetWindowBackgroundBlurRadius(int32_t connection, uint32_t window, int32_t radius);

static napi_value set_blur(napi_env env, napi_callback_info info) {
  size_t argc = 2;
  napi_value argv[2], result;
  uint32_t window = 0;
  int32_t radius = 0;
  napi_get_cb_info(env, info, &argc, argv, NULL, NULL);
  napi_get_value_uint32(env, argv[0], &window);
  napi_get_value_int32(env, argv[1], &radius);
  napi_create_int32(env, CGSSetWindowBackgroundBlurRadius(CGSMainConnectionID(), window, radius), &result);
  return result;
}

NAPI_MODULE_INIT() {
  napi_value fn;
  napi_create_function(env, "setBlur", NAPI_AUTO_LENGTH, set_blur, NULL, &fn);
  napi_set_named_property(env, exports, "setBlur", fn);
  return exports;
}
