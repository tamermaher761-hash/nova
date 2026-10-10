import UIKit
import Capacitor

@UIApplicationMain
class AppDelegate: UIResponder, UIApplicationDelegate {

    var window: UIWindow?

    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        // Override point for customization after application launch.
        return true
    }

    func applicationWillResignActive(_ application: UIApplication) {
        // Sent when the application is about to move from active to inactive state. This can occur for certain types of temporary interruptions (such as an incoming phone call or SMS message) or when the user quits the application and it begins the transition to the background state.
        // Use this method to pause ongoing tasks, disable timers, and invalidate graphics rendering callbacks. Games should use this method to pause the game.
    }

    func applicationDidEnterBackground(_ application: UIApplication) {
        // Use this method to release shared resources, save user data, invalidate timers, and store enough application state information to restore your application to its current state in case it is terminated later.
        // If your application supports background execution, this method is called instead of applicationWillTerminate: when the user quits.
    }

    func applicationWillEnterForeground(_ application: UIApplication) {
        // Called as part of the transition from the background to the active state; here you can undo many of the changes made on entering the background.
    }

    func applicationDidBecomeActive(_ application: UIApplication) {
        // Restart any tasks that were paused (or not yet started) while the application was inactive. If the application was previously in the background, optionally refresh the user interface.
    }

    func applicationWillTerminate(_ application: UIApplication) {
        // Called when the application is about to terminate. Save data if appropriate. See also applicationDidEnterBackground:.
    }

    func application(_ app: UIApplication, open url: URL, options: [UIApplication.OpenURLOptionsKey: Any] = [:]) -> Bool {
        // Called when the app was launched with a url. Feel free to add additional processing here,
        // but if you want the App API to support tracking app url opens, make sure to keep this call
        return ApplicationDelegateProxy.shared.application(app, open: url, options: options)
    }

    func application(_ application: UIApplication, continue userActivity: NSUserActivity, restorationHandler: @escaping ([UIUserActivityRestoring]?) -> Void) -> Bool {
        // Called when the app was launched with an activity, including Universal Links.
        // Feel free to add additional processing here, but if you want the App API to support
        // tracking app url opens, make sure to keep this call
        return ApplicationDelegateProxy.shared.application(application, continue: userActivity, restorationHandler: restorationHandler)
    }

}

// ── NOVA's own motion plugin (iOS) ─────────────────────────────────────────────────────────────────────────────────────
// Kept in this file so the Xcode project needs no extra file references.

import CoreMotion

/// The web view controller that also registers the plugin below.
class NovaViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(NovaMotionPlugin())
    }
}

/// Step counts from the phone's motion coprocessor (CMPedometer). iOS keeps ~7 days of history, also while NOVA is closed,
/// so any time range can be asked for exactly.
@objc(NovaMotionPlugin)
public class NovaMotionPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "NovaMotionPlugin"
    public let jsName = "NovaMotion"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "askPermissions", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getStepsBetween", returnType: CAPPluginReturnPromise),
    ]
    private let pedometer = CMPedometer()

    /// Querying is what makes iOS show the motion permission prompt.
    @objc func askPermissions(_ call: CAPPluginCall) {
        guard CMPedometer.isStepCountingAvailable() else { return call.resolve(["granted": false]) }
        let now = Date()
        pedometer.queryPedometerData(from: now.addingTimeInterval(-60), to: now) { _, _ in
            call.resolve(["granted": CMPedometer.authorizationStatus() == .authorized])
        }
    }

    /// { steps, distance } between two times (ms since epoch).
    @objc func getStepsBetween(_ call: CAPPluginCall) {
        guard CMPedometer.isStepCountingAvailable() else { return call.reject("NO_SENSOR") }
        guard let from = call.getDouble("from"), let to = call.getDouble("to") else { return call.reject("BAD_ARGS") }
        pedometer.queryPedometerData(from: Date(timeIntervalSince1970: from / 1000), to: Date(timeIntervalSince1970: to / 1000)) { data, error in
            if let error = error { return call.reject("QUERY_FAILED", error.localizedDescription) }
            call.resolve(["steps": data?.numberOfSteps.intValue ?? 0, "distance": data?.distance?.doubleValue ?? 0])
        }
    }
}
