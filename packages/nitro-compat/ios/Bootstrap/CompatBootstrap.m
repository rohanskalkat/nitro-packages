#import "CompatBootstrap.h"

#import <Foundation/Foundation.h>
#import <TargetConditionals.h>
#import <objc/runtime.h>

void nitro_compat_ensure_bootstrap(void) {}

#if TARGET_OS_IOS || TARGET_OS_OSX
static void nitro_compat_invoke_bootstrap_selector(SEL selector, id argument) {
  Class bootstrapClass = NSClassFromString(@"NitroCompatBootstrap");
  if (bootstrapClass == Nil) {
    return;
  }
  [bootstrapClass class];
  Method method = class_getClassMethod(bootstrapClass, selector);
  if (method == NULL) {
    return;
  }
  IMP implementation = method_getImplementation(method);
  if (argument != nil) {
    ((void (*)(id, SEL, id))implementation)(bootstrapClass, selector, argument);
  } else {
    ((void (*)(id, SEL))implementation)(bootstrapClass, selector);
  }
}
#endif

#if TARGET_OS_IOS
#import <UIKit/UIKit.h>

@interface NitroCompatEarlyLoader : NSObject
@end

@implementation NitroCompatEarlyLoader

+ (void)load {
  [[NSNotificationCenter defaultCenter] addObserver:self
                                           selector:@selector(handleDidFinishLaunching:)
                                               name:UIApplicationDidFinishLaunchingNotification
                                             object:nil];
}

+ (void)handleDidFinishLaunching:(__unused NSNotification *)notification {
  [[NSNotificationCenter defaultCenter] removeObserver:self
                                                  name:UIApplicationDidFinishLaunchingNotification
                                                object:nil];
#pragma clang diagnostic push
#pragma clang diagnostic ignored "-Wundeclared-selector"
  nitro_compat_invoke_bootstrap_selector(@selector(install), nil);
#pragma clang diagnostic pop
}

@end

#elif TARGET_OS_OSX
#import <AppKit/AppKit.h>

@interface NitroCompatEarlyLoader : NSObject
@end

@implementation NitroCompatEarlyLoader

+ (void)load {
  NSNotificationCenter *center = [NSNotificationCenter defaultCenter];
  [center addObserver:self
             selector:@selector(handleWillFinishLaunching:)
                 name:NSApplicationWillFinishLaunchingNotification
               object:nil];
  [center addObserver:self
             selector:@selector(handleDidFinishLaunching:)
                 name:NSApplicationDidFinishLaunchingNotification
               object:nil];
}

+ (void)handleWillFinishLaunching:(__unused NSNotification *)notification {
  [[NSNotificationCenter defaultCenter] removeObserver:self
                                                  name:NSApplicationWillFinishLaunchingNotification
                                                object:nil];
#pragma clang diagnostic push
#pragma clang diagnostic ignored "-Wundeclared-selector"
  nitro_compat_invoke_bootstrap_selector(@selector(install), nil);
#pragma clang diagnostic pop
}

+ (void)handleDidFinishLaunching:(NSNotification *)notification {
  [[NSNotificationCenter defaultCenter] removeObserver:self
                                                  name:NSApplicationDidFinishLaunchingNotification
                                                object:nil];
#pragma clang diagnostic push
#pragma clang diagnostic ignored "-Wundeclared-selector"
  nitro_compat_invoke_bootstrap_selector(@selector(handleDidFinishLaunching:), notification);
#pragma clang diagnostic pop
}

@end
#endif
