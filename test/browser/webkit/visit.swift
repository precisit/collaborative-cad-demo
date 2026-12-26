// One visit to a page in the WebKit of this Mac, the engine of its Safari, for first-visit.js. What the page says goes to the output,
// one JSON line each: { at: seconds, … }. The window exists for WebKit, but nobody sees it, and it never takes the focus.
//   visit <address> <seconds> <script for every frame> <JavaScript that is asked four times a second> [<store: a UUID>] [<picture.png>]
// Without a store the visit begins with nothing and leaves nothing. With one, the next visit with the same number finds what this one kept.
import AppKit
import WebKit

setvbuf(stdout, nil, _IOLBF, 0)
let a = CommandLine.arguments, began = Date()
func say(_ o: [String: Any]) {
  var o = o; o["at"] = (Date().timeIntervalSince(began) * 100).rounded() / 100
  if let d = try? JSONSerialization.data(withJSONObject: o, options: [.sortedKeys]), let s = String(data: d, encoding: .utf8) { print(s) }
}

final class Visit: NSObject, NSApplicationDelegate, WKNavigationDelegate, WKScriptMessageHandler {
  var web: WKWebView!, window: NSWindow!, last = "", over = false

  func applicationDidFinishLaunching(_ n: Notification) {
    let c = WKWebViewConfiguration()
    c.websiteDataStore = a.count > 5 && !a[5].isEmpty ? WKWebsiteDataStore(forIdentifier: UUID(uuidString: a[5])!) : .nonPersistent()
    c.userContentController.add(self, name: "said")
    c.userContentController.addUserScript(WKUserScript(source: a[3], injectionTime: .atDocumentStart, forMainFrameOnly: false))
    let r = NSRect(x: 40, y: 40, width: 1440, height: 860)
    web = WKWebView(frame: r, configuration: c); web.navigationDelegate = self
    window = NSWindow(contentRect: r, styleMask: [.borderless], backing: .buffered, defer: false)
    window.contentView = web; window.alphaValue = 0.004; window.ignoresMouseEvents = true; window.level = .floating
    window.collectionBehavior = [.canJoinAllSpaces, .stationary, .ignoresCycle]; window.orderFrontRegardless()
    web.load(URLRequest(url: URL(string: a[1])!))
    Timer.scheduledTimer(withTimeInterval: 0.25, repeats: true) { _ in self.look() }
    Timer.scheduledTimer(withTimeInterval: Double(a[2])!, repeats: false) { _ in self.end("time is up", 1) }
  }
  func look() {
    web.evaluateJavaScript(a[4]) { v, _ in
      guard let v = v as? [String: Any], !self.over else { return }
      let text = "\(v["text"] ?? "")"; if text != self.last { self.last = text; say(["page": text]) }
      if (v["done"] as? Bool) == true { self.over = true; DispatchQueue.main.asyncAfter(deadline: .now() + 2) { self.end("done", 0) } }
    }
  }
  func end(_ why: String, _ code: Int32) {
    over = true; say(["end": why]); guard a.count > 6 else { exit(code) }
    web.takeSnapshot(with: nil) { i, _ in
      if let t = i?.tiffRepresentation, let p = NSBitmapImageRep(data: t)?.representation(using: .png, properties: [:]) { try? p.write(to: URL(fileURLWithPath: a[6])) }
      exit(code)
    }
    DispatchQueue.main.asyncAfter(deadline: .now() + 8) { exit(code) }
  }
  func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage) { say(["said": m.body]) }
  func webView(_ w: WKWebView, didFailProvisionalNavigation n: WKNavigation!, withError e: Error) { say(["failed": e.localizedDescription]); end("no page", 2) }
  func webViewWebContentProcessDidTerminate(_ w: WKWebView) { say(["failed": "the page's process ended"]); end("crash", 3) }
}
let app = NSApplication.shared, visit = Visit(); app.setActivationPolicy(.accessory); app.delegate = visit; app.run()
