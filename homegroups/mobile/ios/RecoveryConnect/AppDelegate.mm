#import "AppDelegate.h"
#import <Firebase.h>
#import <GoogleMaps/GoogleMaps.h>
#import <GoogleSignIn/GoogleSignIn.h>
#import <React/RCTBundleURLProvider.h>
#import <React/RCTLinkingManager.h>
#import <ReactAppDependencyProvider/RCTAppDependencyProvider.h>

/// The Google Sign-In OAuth callback scheme (Info.plist CFBundleURLTypes).
static NSString *const RecoveryConnectGoogleSignInScheme =
    @"com.googleusercontent.apps.421876308052-keo1nq0auqhvlcutg356nfrqs2p45ho8";

@implementation RecoveryConnectReactNativeDelegate

- (NSURL *)bundleURL
{
#if DEBUG
  // Debug builds load the JS from Metro.
  return [[RCTBundleURLProvider sharedSettings] jsBundleURLForBundleRoot:@"index"];
#else
  // Release loads the bundled JS (the "Bundle React Native code and images"
  // build phase writes main.jsbundle).
  return [[NSBundle mainBundle] URLForResource:@"main" withExtension:@"jsbundle"];
#endif
}

@end

@implementation AppDelegate

- (BOOL)application:(UIApplication *)application didFinishLaunchingWithOptions:(NSDictionary *)launchOptions
{
  [FIRApp configure];

  // Configure Google Maps
  [GMSServices provideAPIKey:@"AIzaSyBQ2B4VmJ8ukQAc_WL6KfZF6xa2KR-1NSU"];

  // React Native starts when the window scene connects (SceneDelegate): under
  // the UIScene lifecycle, which the iOS 27 SDK requires, a URL or universal
  // link that launched the app arrives in the scene's connection options, not
  // launchOptions.
  self.reactNativeDelegate = [RecoveryConnectReactNativeDelegate new];
  self.reactNativeDelegate.dependencyProvider = [RCTAppDependencyProvider new];
  self.reactNativeFactory = [[RCTReactNativeFactory alloc] initWithDelegate:self.reactNativeDelegate];
  return YES;
}

@end

/// Deep links: the Google Sign-In OAuth callback goes to Google Sign-In first;
/// every other URL (and a callback Google Sign-In does not claim) goes to React
/// Native's Linking.
static void RecoveryConnectForwardURLContexts(UIScene *scene, NSSet<UIOpenURLContext *> *URLContexts)
{
  NSMutableSet<UIOpenURLContext *> *forLinking = [NSMutableSet setWithCapacity:URLContexts.count];
  for (UIOpenURLContext *context in URLContexts) {
    NSURL *url = context.URL;
    if ([url.scheme isEqualToString:RecoveryConnectGoogleSignInScheme] &&
        [[GIDSignIn sharedInstance] handleURL:url]) {
      continue;
    }
    [forLinking addObject:context];
  }
  if (forLinking.count > 0) {
    [RCTLinkingManager scene:scene openURLContexts:forLinking];
  }
}

// Under the UIScene lifecycle UIKit delivers URLs and universal links to the
// scene delegate; the UIApplicationDelegate openURL/continueUserActivity
// methods are not called.
@implementation SceneDelegate

- (void)scene:(UIScene *)scene
    willConnectToSession:(UISceneSession *)session
                 options:(UISceneConnectionOptions *)connectionOptions
{
  if (![scene isKindOfClass:[UIWindowScene class]]) {
    return;
  }
  AppDelegate *appDelegate = (AppDelegate *)UIApplication.sharedApplication.delegate;

  if (!appDelegate.reactNativeStarted) {
    self.window = [[UIWindow alloc] initWithWindowScene:(UIWindowScene *)scene];
    // React Native and its libraries reach the window through the app delegate.
    appDelegate.window = self.window;
    // Creates the root view controller in the window and makes it key and
    // visible; the first URL or user activity in the connection options becomes
    // Linking.getInitialURL().
    [appDelegate.reactNativeFactory startReactNativeWithModuleName:@"RecoveryConnect"
                                                          inWindow:self.window
                                                 connectionOptions:connectionOptions];
    appDelegate.reactNativeStarted = YES;
    return;
  }

  // The scene was discarded and reconnected while the process (and React
  // Native) lived: move the existing root view controller to the new window,
  // detaching it from the old one first.
  UIWindow *oldWindow = appDelegate.window;
  UIViewController *rootViewController = oldWindow.rootViewController;
  if (rootViewController == nil) {
    NSLog(@"[SceneDelegate] React Native has no root view controller; the scene will show a blank window");
  }
  oldWindow.rootViewController = nil;

  self.window = [[UIWindow alloc] initWithWindowScene:(UIWindowScene *)scene];
  appDelegate.window = self.window;
  self.window.rootViewController = rootViewController;
  [self.window makeKeyAndVisible];

  // UIKit does not call scene:openURLContexts: / continueUserActivity: for
  // connection options, so forward them here.
  if (connectionOptions.URLContexts.count > 0) {
    RecoveryConnectForwardURLContexts(scene, connectionOptions.URLContexts);
  }
  for (NSUserActivity *activity in connectionOptions.userActivities) {
    [RCTLinkingManager scene:scene continueUserActivity:activity];
  }
}

- (void)scene:(UIScene *)scene openURLContexts:(NSSet<UIOpenURLContext *> *)URLContexts
{
  RecoveryConnectForwardURLContexts(scene, URLContexts);
}

// Universal links.
- (void)scene:(UIScene *)scene continueUserActivity:(NSUserActivity *)userActivity
{
  [RCTLinkingManager scene:scene continueUserActivity:userActivity];
}

@end
