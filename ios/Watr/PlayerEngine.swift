import Foundation
import AVFoundation
import MediaPlayer

/// محرّك الصوت الأصلي على iOS: AVPlayer + معلومات شاشة القفل + أزرار السماعة.
final class PlayerEngine: ObservableObject {
    private var player = AVPlayer()
    private var queue: [[String: Any]] = []
    private var index = -1
    private var timer: Timer?
    private var sleepAt: Date?
    @Published var isPlaying = false

    init() {
        let session = AVAudioSession.sharedInstance()
        try? session.setCategory(.playback, mode: .default, options: [.allowAirPlay, .allowBluetooth])
        try? session.setActive(true)
        setupRemote()
        NotificationCenter.default.addObserver(forName: .AVPlayerItemDidPlayToEndTime, object: nil, queue: .main) { [weak self] _ in
            self?.next()
        }
    }

    func loadQueue(_ list: [[String: Any]], start: Int) {
        queue = list
        playIndex(start)
    }

    func playIndex(_ i: Int) {
        guard i >= 0 && i < queue.count else { return }
        index = i
        let item = queue[i]
        let path = (item["path"] as? String) ?? ""
        let url = path.isEmpty ? URL(string: (item["url"] as? String) ?? "") : URL(fileURLWithPath: path)
        guard let u = url else { return }
        player.replaceCurrentItem(with: AVPlayerItem(url: u))
        player.play()
        isPlaying = true
        updateNowPlaying(item)
        armSleep()
    }

    func play() { player.play(); isPlaying = true }
    func pause() { player.pause(); isPlaying = false }
    func stop() { player.pause(); player.replaceCurrentItem(with: nil); isPlaying = false }
    func next() { if index + 1 < queue.count { playIndex(index + 1) } else { pause() } }
    func prev() { if index > 0 { playIndex(index - 1) } else { player.seek(to: .zero) } }
    func seek(_ ms: Int) { player.seek(to: CMTime(seconds: Double(ms) / 1000.0, preferredTimescale: 600)) }
    func speed(_ x: Float) { player.rate = x }

    func state() -> [String: Any] {
        let pos = player.currentTime().seconds
        let dur = player.currentItem?.duration.seconds ?? 0
        return ["pos": Int((pos.isFinite ? pos : 0) * 1000),
                "dur": Int((dur.isFinite ? dur : 0) * 1000),
                "playing": player.rate > 0,
                "index": index]
    }

    func setSleep(minutes: Int) {
        sleepAt = minutes > 0 ? Date().addingTimeInterval(Double(minutes) * 60) : nil
        armSleep()
    }

    private func armSleep() {
        timer?.invalidate()
        guard let at = sleepAt else { return }
        timer = Timer.scheduledTimer(withTimeInterval: max(1, at.timeIntervalSinceNow), repeats: false) { [weak self] _ in
            self?.pause()
            self?.sleepAt = nil
        }
    }

    private func updateNowPlaying(_ item: [String: Any]) {
        var info: [String: Any] = [:]
        info[MPMediaItemPropertyTitle] = item["title"] as? String ?? "وتر"
        info[MPMediaItemPropertyArtist] = item["artist"] as? String ?? ""
        info[MPMediaItemPropertyAlbumTitle] = item["album"] as? String ?? ""
        let dur = player.currentItem?.duration.seconds ?? 0
        if dur.isFinite { info[MPMediaItemPropertyPlaybackDuration] = dur }
        MPNowPlayingInfoCenter.default().nowPlayingInfo = info
    }

    private func setupRemote() {
        let c = MPRemoteCommandCenter.shared()
        c.playCommand.addTarget { [weak self] _ in self?.play(); return .success }
        c.pauseCommand.addTarget { [weak self] _ in self?.pause(); return .success }
        c.nextTrackCommand.addTarget { [weak self] _ in self?.next(); return .success }
        c.previousTrackCommand.addTarget { [weak self] _ in self?.prev(); return .success }
        c.changePlaybackPositionCommand.addTarget { [weak self] e in
            if let ev = e as? MPChangePlaybackPositionCommandEvent { self?.seek(Int(ev.positionTime * 1000)) }
            return .success
        }
    }
}
