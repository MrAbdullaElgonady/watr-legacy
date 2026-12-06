import Foundation
import WebKit

/// الجسر بين الواجهة المشتركة والمحرّك الأصلي — نفس أسماء دوال أندرويد عشان كود الواجهة يبقى واحد.
final class Bridge: NSObject, WKScriptMessageHandler {
    weak var web: WKWebView?
    let engine: PlayerEngine
    private let audioExt: Set<String> = ["mp3","m4a","aac","wav","ogg","oga","flac","opus","m4b"]
    private let videoExt: Set<String> = ["mp4","mkv","webm","mov","m4v","avi","ts","3gp"]

    init(engine: PlayerEngine) { self.engine = engine }

    func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage) {
        guard let body = m.body as? [String: Any], let fn = body["fn"] as? String else { return }
        let args = body["args"] as? [Any] ?? []
        var result: Any = NSNull()
        switch fn {
        case "scan": result = scan()
        case "browse": result = browse(args.first as? String ?? "")
        case "roots": result = roots()
        case "prefsGet": result = UserDefaults.standard.string(forKey: "watr.ui") ?? "{}"
        case "prefsSet": UserDefaults.standard.set(args.first as? String ?? "{}", forKey: "watr.ui")
        case "loadQueue":
            if let json = args.first as? String, let data = json.data(using: .utf8),
               let arr = try? JSONSerialization.jsonObject(with: data) as? [[String: Any]] {
                engine.loadQueue(arr, start: args.count > 1 ? (args[1] as? Int ?? 0) : 0)
            }
        case "play": engine.play()
        case "pause": engine.pause()
        case "stop": engine.stop()
        case "seek": engine.seek(args.first as? Int ?? 0)
        case "setSpeed": engine.speed(Float(args.first as? Double ?? 1))
        case "setSleepTimer": engine.setSleep(minutes: args.first as? Int ?? 0)
        case "state": result = json(engine.state())
        case "info": result = json(["version": "1.0", "pkg": "com.elgonady.watr", "platform": "ios"])
        case "permState": result = json(["media": true, "notif": true, "allFiles": true])
        case "haptic": UIImpactFeedbackGenerator(style: .medium).impactOccurred()
        default: break
        }
        if !(result is NSNull) { reply(result) }
    }

    private func reply(_ value: Any) {
        guard let s = value as? String ?? json(value) else { return }
        let safe = s.replacingOccurrences(of: "\\", with: "\\\\").replacingOccurrences(of: "'", with: "\\'")
        web?.evaluateJavaScript("window.WatrUI && WatrUI.onNative('\(safe)')", completionHandler: nil)
    }

    private func json(_ obj: Any) -> String {
        guard let d = try? JSONSerialization.data(withJSONObject: obj) else { return "{}" }
        return String(data: d, encoding: .utf8) ?? "{}"
    }

    private func kind(_ name: String) -> String {
        let e = (name as NSString).pathExtension.lowercased()
        if videoExt.contains(e) { return "video" }
        if audioExt.contains(e) { return "audio" }
        return ""
    }

    private func docs() -> URL {
        FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
    }

    private func entry(_ url: URL) -> [String: Any] {
        let attrs = (try? FileManager.default.attributesOfItem(atPath: url.path)) ?? [:]
        let size = (attrs[.size] as? NSNumber)?.intValue ?? 0
        let date = (attrs[.modificationDate] as? Date)?.timeIntervalSince1970 ?? 0
        return [
            "id": "i" + String(url.path.hashValue),
            "title": url.deletingPathExtension().lastPathComponent,
            "path": url.path,
            "folder": url.deletingLastPathComponent().lastPathComponent,
            "kind": kind(url.lastPathComponent),
            "ext": url.pathExtension.lowercased(),
            "size": size,
            "date": date * 1000,
            "dur": 0,
            "artist": "",
            "album": "",
            "url": url.absoluteString
        ]
    }

    private func scan() -> String {
        var out: [[String: Any]] = []
        if let en = FileManager.default.enumerator(at: docs(), includingPropertiesForKeys: nil, options: [.skipsHiddenFiles]) {
            for case let f as URL in en where !kind(f.lastPathComponent).isEmpty { out.append(entry(f)) }
        }
        return json(out)
    }

    private func browse(_ path: String) -> String {
        let dir = path.isEmpty ? docs() : URL(fileURLWithPath: path)
        var dirs: [[String: String]] = []
        var files: [[String: Any]] = []
        let list = (try? FileManager.default.contentsOfDirectory(at: dir, includingPropertiesForKeys: nil, options: [.skipsHiddenFiles])) ?? []
        for f in list {
            var isDir: ObjCBool = false
            FileManager.default.fileExists(atPath: f.path, isDirectory: &isDir)
            if isDir.boolValue { dirs.append(["name": f.lastPathComponent, "path": f.path]) }
            else if !kind(f.lastPathComponent).isEmpty { files.append(entry(f)) }
        }
        return json(["path": dir.path, "parent": dir.deletingLastPathComponent().path, "dirs": dirs, "files": files])
    }

    private func roots() -> String { json([["name": "مجلد وتر", "path": docs().path]]) }
}
