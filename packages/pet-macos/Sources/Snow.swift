// Burrow winter night (macOS): a transparent pane laid exactly over the window of the app in front
// (Claude, a terminal running Claude Code or Codex, Cursor, VS Code…), showing the /snow page.
// It follows the window, lets every click through, sends the mouse position so the cursor blows
// the snow, and, with the Accessibility permission, reads where the window's visible boxes are
// (only their frames and style names, never their text) so snow can settle on them.
import AppKit
import WebKit
import ApplicationServices

final class SnowController: NSObject, WKNavigationDelegate {
    let panel: NSPanel
    let web: WKWebView
    var port = 47823
    var enabled = false
    var appPid: pid_t = 0
    var active = false                  // a listed app is in front
    var winFrame = CGRect.zero          // the followed window, top-left screen coordinates
    var ledges: [[Double]] = []
    var holes: [[Double]] = []   // frames of what is on screen: the city is drawn around them
    var lastMouse = NSPoint(x: -1, y: -1)
    var axBusy = false
    var askedPermission = false
    var manualAXSet = Set<pid_t>()
    var monitor: Any?
    var refreshSoon: DispatchWorkItem?

    override init() {
        let cfg = WKWebViewConfiguration()
        cfg.websiteDataStore = .nonPersistent()
        web = WKWebView(frame: .zero, configuration: cfg)
        web.setValue(false, forKey: "drawsBackground")
        panel = NSPanel(contentRect: .zero, styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
        super.init()
        web.navigationDelegate = self
        panel.isOpaque = false
        panel.backgroundColor = .clear
        panel.hasShadow = false
        panel.level = .floating
        panel.ignoresMouseEvents = true
        panel.isReleasedWhenClosed = false
        panel.hidesOnDeactivate = false
        panel.collectionBehavior = [.canJoinAllSpaces, .fullScreenAuxiliary, .ignoresCycle]
        panel.contentView = web
    }

    /// The setting: "on", "off", or "auto" (December to February).
    static func wanted(_ setting: String) -> Bool {
        if setting == "on" { return true }
        if setting == "off" { return false }
        let m = Calendar.current.component(.month, from: Date())
        return m == 12 || m == 1 || m == 2
    }

    var scene = "auto"
    func configure(port: Int, setting: String, scene: String = "auto") {
        self.port = port
        enabled = SnowController.wanted(setting)
        let sceneChanged = scene != self.scene
        self.scene = scene
        let q = scene.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? "auto"
        if enabled && (web.url == nil || sceneChanged), let url = URL(string: "http://127.0.0.1:\(port)/snow?scene=\(q)") { web.load(URLRequest(url: url)) }
        if !enabled { active = false; panel.orderOut(nil) }
        if enabled && monitor == nil {
            // Scrolling, clicking and typing change the layout: knock the snow off at once and
            // read the boxes again right after, so it never floats where a box used to be.
            monitor = NSEvent.addGlobalMonitorForEvents(matching: [.scrollWheel, .leftMouseUp, .keyDown]) { [weak self] e in
                guard let self, self.panel.isVisible else { return }
                if e.type == .scrollWheel {
                    guard self.panel.frame.contains(NSEvent.mouseLocation), abs(e.scrollingDeltaY) + abs(e.scrollingDeltaX) > 0.5 else { return }
                    self.web.evaluateJavaScript("window.snow && window.snow.scrolled()")
                    self.scheduleRefresh(after: 0.18)
                } else {
                    self.scheduleRefresh(after: 0.3)
                }
            }
        }
    }

    func scheduleRefresh(after s: Double) {
        refreshSoon?.cancel()
        let item = DispatchWorkItem { [weak self] in self?.refreshLedges(force: true) }
        refreshSoon = item
        DispatchQueue.main.asyncAfter(deadline: .now() + s, execute: item)
    }

    func webView(_ w: WKWebView, didFailProvisionalNavigation n: WKNavigation!, withError e: Error) {
        DispatchQueue.main.asyncAfter(deadline: .now() + 5) { [weak self] in
            guard let self, self.enabled, let url = URL(string: "http://127.0.0.1:\(self.port)/snow?scene=\(self.scene)") else { return }
            self.web.load(URLRequest(url: url))
        }
    }
    func webView(_ w: WKWebView, didFinish n: WKNavigation!) { pushGeometry() }

    /// Called when the app in front changes: show over a listed app, hide otherwise.
    func front(show: Bool, pid: pid_t) {
        active = enabled && show
        guard active else { panel.orderOut(nil); return }
        if pid != appPid {
            // Another app: its snow starts fresh.
            appPid = pid
            ledges = []
            winFrame = .zero
            web.evaluateJavaScript("window.snow && window.snow.clear()")
        }
        if !askedPermission {
            askedPermission = true
            let opts = [kAXTrustedCheckOptionPrompt.takeUnretainedValue() as String: true] as CFDictionary
            _ = AXIsProcessTrustedWithOptions(opts)
        }
        follow()
        refreshLedges(force: true)
    }

    /// The window being used: the focused one (Accessibility), else the app's biggest on screen.
    func appWindow() -> CGRect? {
        if AXIsProcessTrusted() {
            let app = AXUIElementCreateApplication(appPid)
            AXUIElementSetMessagingTimeout(app, 0.1)
            if let w = SnowController.attr(app, kAXFocusedWindowAttribute), let r = SnowController.frame(w as! AXUIElement),
               r.width > 200, r.height > 150 { return r }
        }
        guard let list = CGWindowListCopyWindowInfo([.optionOnScreenOnly, .excludeDesktopElements], kCGNullWindowID) as? [[String: Any]] else { return nil }
        var best: CGRect?
        for w in list where (w[kCGWindowOwnerPID as String] as? pid_t) == appPid && (w[kCGWindowLayer as String] as? Int) == 0 {
            guard let b = w[kCGWindowBounds as String] as? [String: CGFloat] else { continue }
            let r = CGRect(x: b["X"] ?? 0, y: b["Y"] ?? 0, width: b["Width"] ?? 0, height: b["Height"] ?? 0)
            if r.width > 200, r.height > 150, r.width * r.height > (best.map { $0.width * $0.height } ?? 0) { best = r }
        }
        return best
    }

    /// Keeps the pane on the window. Called many times a second (cheap).
    func follow() {
        guard active, appPid != 0 else { return }
        guard let r = appWindow() else { panel.orderOut(nil); return }   // minimized or on another Space
        if r != winFrame {
            let moved = winFrame != .zero && r.size != winFrame.size
            winFrame = r
            let top = NSScreen.screens.first?.frame.maxY ?? 0
            panel.setFrame(NSRect(x: r.minX, y: top - r.maxY, width: r.width, height: r.height), display: true)
            if moved { holes = []; web.evaluateJavaScript("window.snow && window.snow.scrolled()"); scheduleRefresh(after: 0.25) }
            pushGeometry()
        }
        if !panel.isVisible { panel.orderFrontRegardless() }
    }

    func pushGeometry() {
        guard let data = try? JSONSerialization.data(withJSONObject: ["w": winFrame.width, "h": winFrame.height, "ledges": ledges, "holes": holes]),
              let json = String(data: data, encoding: .utf8) else { return }
        web.evaluateJavaScript("window.snow && window.snow.geometry(\(json))")
    }

    func mouse() {
        guard enabled, panel.isVisible else { return }
        let p = NSEvent.mouseLocation
        if p == lastMouse { return }
        lastMouse = p
        let f = panel.frame
        guard f.insetBy(dx: -60, dy: -60).contains(p) else { return }
        web.evaluateJavaScript("window.snow && window.snow.cursor(\(p.x - f.minX), \(f.maxY - p.y))")
    }

    /// Reads the visible boxes of the window (Accessibility) and turns their top edges into ledges.
    func refreshLedges(force: Bool = false) {
        if FileManager.default.fileExists(atPath: SnowController.debugFlag) {
            let line = "status: enabled=\(enabled) active=\(active) visible=\(panel.isVisible) busy=\(axBusy) pid=\(appPid) window=\(winFrame) trusted=\(AXIsProcessTrusted())\n"
            try? line.write(toFile: SnowController.debugFlag + "-status.txt", atomically: true, encoding: .utf8)
        }
        guard enabled, panel.isVisible, !axBusy, appPid != 0, winFrame != .zero, AXIsProcessTrusted() else { return }
        axBusy = true
        let pid = appPid, win = winFrame
        let firstTime = !manualAXSet.contains(pid)
        manualAXSet.insert(pid)
        DispatchQueue.global(qos: .userInitiated).async { [weak self] in
            let found = SnowController.scan(pid: pid, window: win, enableTree: firstTime)
            DispatchQueue.main.async {
                guard let self else { return }
                self.axBusy = false
                guard pid == self.appPid, win == self.winFrame else { return }   // stale: the window moved meanwhile
                self.ledges = found.ledges
                self.holes = found.holes
                self.pushGeometry()
            }
        }
    }

    static func attr(_ el: AXUIElement, _ name: String) -> CFTypeRef? {
        var v: CFTypeRef?
        return AXUIElementCopyAttributeValue(el, name as CFString, &v) == .success ? v : nil
    }

    static func frame(_ el: AXUIElement) -> CGRect? {
        guard let p = attr(el, kAXPositionAttribute), let s = attr(el, kAXSizeAttribute),
              CFGetTypeID(p) == AXValueGetTypeID(), CFGetTypeID(s) == AXValueGetTypeID() else { return nil }
        var pt = CGPoint.zero, sz = CGSize.zero
        AXValueGetValue(p as! AXValue, .cgPoint, &pt)
        AXValueGetValue(s as! AXValue, .cgSize, &sz)
        return CGRect(origin: pt, size: sz)
    }

    /// A web element that draws a visible box: a background, a border, rounded corners or a shadow.
    static func looksLikeABox(_ classes: [String]) -> Bool {
        for c in classes {
            let k = c.split(separator: ":").last.map(String.init) ?? c
            if k.hasPrefix("bg-"), !k.hasPrefix("bg-transparent"), !k.hasPrefix("bg-none"), !k.hasPrefix("bg-clip"), !k.hasPrefix("bg-gradient") { return true }
            if k == "border" || k.hasPrefix("border-t") || (k.hasPrefix("border-") && k.count > 7 && !k.hasPrefix("border-0") && !k.hasPrefix("border-none") && !k.hasPrefix("border-transparent")) { return true }
            if k.hasPrefix("rounded-") && !k.hasPrefix("rounded-none") { return true }
            if k.hasPrefix("shadow") && k != "shadow-none" { return true }
            if k.contains("card") || k.contains("composer") || k.contains("monaco-editor") || k.contains("tab ") { return true }
        }
        return false
    }

    /// Create ~/.burrow/snow-debug to get the boxes found written to ~/.burrow/snow-debug.txt.
    static let debugFlag = (ProcessInfo.processInfo.environment["BURROW_HOME"] ?? (NSHomeDirectory() + "/.burrow")) + "/snow-debug"

    static func scan(pid: pid_t, window: CGRect, enableTree: Bool) -> (ledges: [[Double]], holes: [[Double]]) {
        let app = AXUIElementCreateApplication(pid)
        AXUIElementSetMessagingTimeout(app, 0.25)
        // Electron apps (Claude Desktop, Cursor, VS Code) only build their accessibility tree when asked.
        if enableTree { AXUIElementSetAttributeValue(app, "AXManualAccessibility" as CFString, kCFBooleanTrue) }
        guard let w = attr(app, kAXFocusedWindowAttribute) ?? attr(app, kAXMainWindowAttribute) else {
            if FileManager.default.fileExists(atPath: debugFlag) { try? "no focused window from Accessibility\n".write(toFile: debugFlag + ".txt", atomically: true, encoding: .utf8) }
            return ([], [])
        }
        // Each node carries the visible area of its scrolling parents, so hidden boxes get no snow.
        let debug = FileManager.default.fileExists(atPath: debugFlag)
        var debugRows: [String] = []
        var queue: [(AXUIElement, Int, CGRect)] = [(w as! AXUIElement, 0, window)]
        var rects: [CGRect] = []
        var holes: [CGRect] = []
        let content: Set<String> = ["AXStaticText", "AXTextArea", "AXTextField", "AXImage", "AXButton", "AXLink", "AXHeading",
                                     "AXCheckBox", "AXPopUpButton", "AXMenuButton", "AXRadioButton", "AXComboBox", "AXSlider", "AXCell", "AXTab"]
        var visited = 0
        while !queue.isEmpty && visited < 3000 {
            let (el, depth, clip) = queue.removeFirst()
            visited += 1
            let role = attr(el, kAXRoleAttribute) as? String ?? ""
            var childClip = clip
            if let r = frame(el) {
                if role == "AXScrollArea" || role == "AXWebArea" { childClip = clip.intersection(r) }
                // everything readable or clickable on screen is kept clear of the city
                let seen = r.intersection(clip)
                if content.contains(role), !seen.isNull, seen.width >= 3, seen.height >= 3, holes.count < 900,
                   !(seen.width > window.width * 0.97 && seen.height > window.height * 0.9) { holes.append(seen) }
                let top = r.minY
                let visible = top >= clip.minY + 2 && top <= clip.maxY - 6 && r.maxX > clip.minX && r.minX < clip.maxX
                if visible, r.width >= 60, r.height >= 18, r.height < window.height * 0.9 {
                    var keep = false
                    if let classes = attr(el, "AXDOMClassList") as? [String] {
                        // Web apps (Claude, Cursor, VS Code): boxes with a background, border, rounded
                        // corners or a shadow (the message bar's frame), and the sidebar's entries.
                        // The text field inside a box is skipped: its top edge is inside the box.
                        if role == "AXTextArea" || role == "AXTextField" || role == "AXStaticText" { keep = false }
                        else if looksLikeABox(classes) { keep = true }
                        else if (role == "AXLink" || role == "AXButton") && r.width >= 120 && r.height <= 64 { keep = true }
                        if debug, debugRows.count < 400 { debugRows.append("\(role) \(Int(r.minX - window.minX)),\(Int(r.minY - window.minY)) \(Int(r.width))x\(Int(r.height)) keep=\(keep) \(classes.prefix(6).joined(separator: " "))") }
                    }
                    else if role == "AXTextArea" || role == "AXTextField" || role == "AXComboBox" { keep = true }
                    else if role == "AXButton" || role == "AXTabGroup" || role == "AXToolbar" { keep = r.width >= 100 }
                    if keep {
                        let x0 = max(r.minX, clip.minX), x1 = min(r.maxX, clip.maxX)
                        if x1 - x0 >= 40 { rects.append(CGRect(x: x0, y: top, width: x1 - x0, height: r.height)) }
                        let seen = r.intersection(clip)
                        if !seen.isNull, holes.count < 900 { holes.append(seen) }
                    }
                }
                if childClip.isEmpty { continue }   // nothing below is on screen
            }
            if depth < 45, let kids = attr(el, kAXChildrenAttribute) as? [AXUIElement] {
                for k in kids { queue.append((k, depth + 1, childClip)) }
            }
        }
        // One ledge per top edge: a narrower box sitting on the same line as a wider one adds nothing.
        rects.sort { $0.width > $1.width }
        var kept: [CGRect] = []
        for r in rects {
            let dup = kept.contains { abs($0.minY - r.minY) < 5 && $0.minX - 6 <= r.minX && $0.maxX + 6 >= r.maxX }
            if !dup { kept.append(r) }
            if kept.count >= 120 { break }
        }
        if debug {
            let text = "trusted=\(AXIsProcessTrusted()) visited=\(visited) ledges=\(kept.count) holes=\(holes.count)\n" + debugRows.joined(separator: "\n")
            try? text.write(toFile: debugFlag.replacingOccurrences(of: "snow-debug", with: "snow-debug.txt"), atomically: true, encoding: .utf8)
        }
        return (kept.map { [Double($0.minX - window.minX), Double($0.minY - window.minY), Double($0.width)] },
                holes.map { [Double($0.minX - window.minX), Double($0.minY - window.minY), Double($0.width), Double($0.height)] })
    }
}
