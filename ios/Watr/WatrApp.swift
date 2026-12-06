import SwiftUI

@main
struct WatrApp: App {
    @StateObject private var engine = PlayerEngine()
    var body: some Scene {
        WindowGroup {
            ContentView().environmentObject(engine)
                .preferredColorScheme(nil)
        }
    }
}
