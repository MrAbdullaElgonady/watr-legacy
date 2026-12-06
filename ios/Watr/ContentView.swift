import SwiftUI
import WebKit

/// نفس واجهة وتر المشتركة (مجلد ui) جوّه WKWebView + جسر أصلي للصوت والملفات.
struct ContentView: View {
    @EnvironmentObject var engine: PlayerEngine
    var body: some View {
        WebView(engine: engine).ignoresSafeArea(.container, edges: .bottom)
    }
}

struct WebView: UIViewRepresentable {
    let engine: PlayerEngine

    func makeUIView(context: Context) -> WKWebView {
        let cfg = WKWebViewConfiguration()
        cfg.allowsInlineMediaPlayback = true
        cfg.mediaTypesRequiringUserActionForPlayback = []
        let bridge = Bridge(engine: engine)
        context.coordinator.bridge = bridge
        cfg.userContentController.add(bridge, name: "watr")
        let web = WKWebView(frame: .zero, configuration: cfg)
        web.isOpaque = false
        web.backgroundColor = UIColor(red: 0.95, green: 0.96, blue: 0.93, alpha: 1)
        web.scrollView.bounces = false
        bridge.web = web
        if let url = Bundle.main.url(forResource: "index", withExtension: "html", subdirectory: "ui") {
            web.loadFileURL(url, allowingReadAccessTo: url.deletingLastPathComponent())
        }
        return web
    }

    func updateUIView(_ uiView: WKWebView, context: Context) { }
    func makeCoordinator() -> Coordinator { Coordinator() }
    class Coordinator { var bridge: Bridge? }
}
