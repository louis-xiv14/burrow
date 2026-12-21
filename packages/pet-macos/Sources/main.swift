// Burrow floating Hopper (macOS). A transparent panel shown in the corner while the Claude app is
// in front (configurable: "pet.showIn" in ~/.burrow/config.json), with the /pet page served by
// the local Burrow daemon. Clicks go through
// it everywhere except on the zones the page reports (Hopper, buttons, cards). It never takes
// focus away from the app you are in. No Dock icon, no menu, nothing to open.
import AppKit
import WebKit

struct BurrowConfig {
    let port: Int
    let token: String
    /// Apps in front of which Hopper shows (bundle ids or app names). Default: the Claude app only.
    let showIn: [String]
    let snow: String
    let scene: String
    let hotkeys: Bool
    /// Default: the Claude app and the apps people code with (terminals for Claude Code, Codex,
    /// Gemini…, and the editors Cursor, VS Code, Windsurf, Zed).
    static let codingApps = [
        "com.anthropic.claudefordesktop", "Claude",
        "com.apple.Terminal", "com.googlecode.iterm2", "com.mitchellh.ghostty", "dev.warp.Warp-Stable", "net.kovidgoyal.kitty", "org.alacritty", "com.github.wez.wezterm",
        "com.todesktop.230313mzl4w4u92", "Cursor", "com.microsoft.VSCode", "com.microsoft.VSCodeInsiders", "com.exafunction.windsurf", "Windsurf", "dev.zed.Zed", "com.openai.codex", "Codex",
    ]
    static func load() -> BurrowConfig? {
        let home = ProcessInfo.processInfo.environment["BURROW_HOME"] ?? (NSHomeDirectory() + "/.burrow")
        guard let data = FileManager.default.contents(atPath: home + "/config.json"),
              let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let token = json["token"] as? String else { return nil }
        let pet = json["pet"] as? [String: Any]
        let list = pet?["showIn"] as? [String] ?? []
        let showIn = list.isEmpty ? BurrowConfig.codingApps : list
        return BurrowConfig(port: json["port"] as? Int ?? 47823, token: token, showIn: showIn, snow: json["snow"] as? String ?? "auto",
                            scene: json["scene"] as? String ?? "auto", hotkeys: (json["pet"] as? [String: Any])?["hotkeys"] as? Bool ?? true)
    }
}

/// Accepts the first click without needing the window to be focused first.
final class PetWebView: WKWebView {
    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }
}

/// A panel that can receive clicks but never activates Burrow or steals the keyboard.
final class PetPanel: NSPanel {
    override var canBecomeKey: Bool { false }
    override var canBecomeMain: Bool { false }
}

final class Pet: NSObject, NSApplicationDelegate, WKScriptMessageHandler, WKNavigationDelegate {
    var panel: PetPanel!
    var web: PetWebView!
    let size = NSSize(width: 440, height: 320)
    /// Clickable zones in page coordinates (top-left origin, points).
    var zones: [NSRect] = []
    let snow = SnowController()
    var hotkeysOn = true
    var keyMonitor: Any?
    var tick = 0
    var tracker: Timer?

    func applicationDidFinishLaunching(_ note: Notification) {
        let cfg = WKWebViewConfiguration()
        cfg.userContentController.add(self, name: "burrow")
        cfg.websiteDataStore = .nonPersistent()
        cfg.mediaTypesRequiringUserActionForPlayback = []   // 8-bit sounds without a click first
        web = PetWebView(frame: NSRect(origin: .zero, size: size), configuration: cfg)
        web.navigationDelegate = self
        web.setValue(false, forKey: "drawsBackground")

        panel = PetPanel(contentRect: NSRect(origin: .zero, size: size),
                         styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
        panel.isOpaque = false
        panel.backgroundColor = .clear
        panel.hasShadow = false
        panel.level = .statusBar
        panel.ignoresMouseEvents = true
        panel.isReleasedWhenClosed = false
        panel.hidesOnDeactivate = false
        panel.becomesKeyOnlyIfNeeded = true
        panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .stationary, .ignoresCycle]
        panel.contentView = web
        place()
        NotificationCenter.default.addObserver(self, selector: #selector(place), name: NSApplication.didChangeScreenParametersNotification, object: nil)
        // Hopper only shows while the Claude app is the app in front; elsewhere he is hidden.
        NSWorkspace.shared.notificationCenter.addObserver(self, selector: #selector(frontChanged), name: NSWorkspace.didActivateApplicationNotification, object: nil)
        // Ctrl+Option+Y / Ctrl+Option+N answer a waiting permission request from any app
        // (a global key monitor; it needs the Accessibility permission Burrow already asks for).
        keyMonitor = NSEvent.addGlobalMonitorForEvents(matching: .keyDown) { [weak self] e in
            guard let self, self.hotkeysOn else { return }
            let mods = e.modifierFlags.intersection(.deviceIndependentFlagsMask)
            guard mods.contains(.control), mods.contains(.option), !mods.contains(.command) else { return }
            let key = e.charactersIgnoringModifiers?.lowercased() ?? ""
            let kind = key == "y" ? "allow" : key == "n" ? "deny" : key == "p" ? "pause" : ""
            guard !kind.isEmpty else { return }
            self.web.evaluateJavaScript("window.burrowHotkey && window.burrowHotkey('\(kind)')")
        }
        frontChanged()

        // Let clicks through unless the pointer is over a zone the page drew.
        tracker = Timer.scheduledTimer(withTimeInterval: 1.0 / 30.0, repeats: true) { [weak self] _ in
            guard let self else { return }
            self.track()
            self.snow.mouse()
            self.tick += 1
            if self.tick % 2 == 0 { self.snow.follow() }          // the window moved or was resized
            if self.tick % 18 == 0 { self.snow.refreshLedges() }  // boxes moved (a new message…)
        }
        load()
    }

    var showIn: [String] = BurrowConfig.codingApps

    @objc func frontChanged() {
        let app = NSWorkspace.shared.frontmostApplication
        let id = app?.bundleIdentifier ?? "", name = app?.localizedName ?? ""
        let show = showIn.contains(id) || showIn.contains(name)
        if show { place(); panel.orderFrontRegardless() } else { panel.orderOut(nil); panel.ignoresMouseEvents = true }
        snow.front(show: show, pid: app?.processIdentifier ?? 0)
        if show { panel.orderFrontRegardless() }   // Hopper stays above the snow
    }

    /// Bottom-right corner of the main screen, just above the Dock.
    @objc func place() {
        guard let screen = NSScreen.main else { return }
        let v = screen.visibleFrame
        panel.setFrameOrigin(NSPoint(x: v.maxX - size.width - 8, y: v.minY + 4))
    }

    func track() {
        guard panel.isVisible else { return }
        let p = NSEvent.mouseLocation, f = panel.frame
        guard f.contains(p) else { if !panel.ignoresMouseEvents { panel.ignoresMouseEvents = true }; return }
        let local = NSPoint(x: p.x - f.minX, y: f.height - (p.y - f.minY))   // page coordinates
        let over = zones.contains { $0.contains(local) }
        if panel.ignoresMouseEvents == over { panel.ignoresMouseEvents = !over }
    }

    func load() {
        guard let c = BurrowConfig.load(),
              let url = URL(string: "http://127.0.0.1:\(c.port)/pet#t=\(c.token)") else { return retry() }
        showIn = c.showIn
        snow.configure(port: c.port, setting: c.snow, scene: c.scene)
        hotkeysOn = c.hotkeys
        frontChanged()
        web.load(URLRequest(url: url))
    }

    /// The daemon may start a moment after login: try again quietly.
    func retry() { zones = []; DispatchQueue.main.asyncAfter(deadline: .now() + 5) { [weak self] in self?.load() } }
    func webView(_ w: WKWebView, didFailProvisionalNavigation n: WKNavigation!, withError e: Error) { retry() }
    func webView(_ w: WKWebView, didFail n: WKNavigation!, withError e: Error) { retry() }
    func webViewWebContentProcessDidTerminate(_ w: WKWebView) { zones = []; load() }

    // Pages opened from Hopper (dashboard, recap) go to the default browser, never inside the panel.
    func webView(_ w: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        if action.targetFrame == nil || (action.navigationType == .linkActivated) {
            if let url = action.request.url { NSWorkspace.shared.open(url) }
            return decisionHandler(.cancel)
        }
        decisionHandler(.allow)
    }

    func userContentController(_ ucc: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let body = message.body as? [String: Any], let type = body["type"] as? String else { return }
        switch type {
        case "hits":
            let rects = body["rects"] as? [[Double]] ?? []
            zones = rects.compactMap { $0.count == 4 ? NSRect(x: $0[0], y: $0[1], width: $0[2], height: $0[3]) : nil }
            track()
        case "log":
            NSLog("BurrowPet page: %@", String(describing: body["text"] ?? ""))
        default: break
        }
    }
}

let app = NSApplication.shared
let pet = Pet()
app.delegate = pet
app.setActivationPolicy(.accessory)
app.run()
