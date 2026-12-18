import XCTest

// A UI-testing bundle with no host app: drive the installed Safari, not WKWebView.
@MainActor
final class SafariTests: XCTestCase {
    private let safari = XCUIApplication(bundleIdentifier: "com.apple.mobilesafari")
    private let preview = URL(string: "http://127.0.0.1:48129/")!

    private func snapshot(_ name: String) {
        let image = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        image.name = name
        image.lifetime = .keepAlways
        add(image)
        print("PROBE: \(name)")
    }

    private func require(_ element: XCUIElement, _ label: String) {
        guard element.waitForExistence(timeout: 25) else {
            snapshot("missing-\(label)")
            XCTFail("Safari did not expose \(label)")
            return
        }
    }

    private func drag(_ name: String, right: Bool, inset: Bool = false, partial: Bool = false, margin: CGFloat = 1) {
        let width = safari.frame.width
        let start: CGFloat = inset ? 0.42 : margin / width
        let end: CGFloat = inset ? 0.74 : (partial ? 0.38 : 0.84)
        func point(_ fraction: CGFloat) -> XCUICoordinate {
            safari.coordinate(withNormalizedOffset: CGVector(dx: right ? fraction : 1 - fraction, dy: 0.56))
        }
        // Hold the page partway across the screen so it can be seen even when
        // Safari snaps back on release without committing a history change.
        print("PROBE: begin \(name)")
        point(start).press(forDuration: 0.04, thenDragTo: point(end),
                           withVelocity: XCUIGestureVelocity(rawValue: 420),
                           thenHoldForDuration: partial ? 2.5 : 0.2)
        Thread.sleep(forTimeInterval: 1.2)
        snapshot(name)
        if name.hasPrefix("reader-") || inset {
            let opened = safari.buttons["Close chapter navigator"].firstMatch.exists
            print("PROBE: \(name) drawer=\(opened)")
        }
    }

    private func start() {
        continueAfterFailure = false
        // On a fresh simulator, open(_:) can address Safari before it has a PID.
        // Start Safari before opening the first page, while there is no history to disturb.
        safari.launch()
        XCTAssertTrue(safari.wait(for: .runningForeground, timeout: 30), "Safari must launch before opening the first control URL")
        safari.open(preview.appendingPathComponent("A"))
        XCTAssertTrue(safari.wait(for: .runningForeground, timeout: 30))
        let link = safari.links["Show orange page"].firstMatch
        require(link, "blue control")
        // AX can expose a link before the first complete frame is recorded.
        // Let Safari paint the page it will use as the Back snapshot.
        Thread.sleep(forTimeInterval: 2)
        snapshot("blue")
    }

    private func openOrange() {
        safari.links["Show orange page"].firstMatch.tap()
        require(safari.links["Open reader"].firstMatch, "orange control")
        Thread.sleep(forTimeInterval: 3)
        snapshot("orange")
    }

    private func finish() {
        safari.open(preview.appendingPathComponent("done"))
        require(safari.links["End of capture"].firstMatch, "end marker")
        snapshot("green")
    }

    func testControl() {
        start()
        let blue = safari.links["Show orange page"].firstMatch
        let orange = safari.links["Open reader"].firstMatch
        openOrange()
        drag("partial-back", right: true, partial: true)
        require(orange, "orange after cancelled Back")
        // Separate the two edge drags by a clearly recorded stationary page.
        Thread.sleep(forTimeInterval: 3)
        drag("back", right: true)
        require(blue, "blue after Back")
        Thread.sleep(forTimeInterval: 2)
        drag("forward", right: false)
        require(orange, "orange after Forward")
        Thread.sleep(forTimeInterval: 2)
        finish()
        print("PROBE: completed Control")
    }

    func testReader() {
        start()
        openOrange()
        safari.links["Open reader"].firstMatch.tap()
        let toggle = safari.buttons["Toggle chapter navigator"].firstMatch
        let close = safari.buttons["Close chapter navigator"].firstMatch
        require(toggle, "navigator toggle")
        // The toggle can precede the loaded chapter iframe. Wait for the same
        // passive server observation the ordered evidence gate requires.
        let state = preview.appendingPathComponent("state")
        func awaitChapter(_ expected: String) {
            for _ in 0..<40 {
                var request = URLRequest(url: state, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 2)
                request.httpMethod = "GET"
                let result = XCTestExpectation(description: expected)
                let task = URLSession.shared.dataTask(with: request) { data, _, _ in
                    if data == Data(expected.utf8) { result.fulfill() }
                }
                task.resume()
                let ready = XCTWaiter.wait(for: [result], timeout: 0.5) == .completed
                task.cancel()
                if ready { return }
            }
            XCTFail("Missing observed chapter \(expected)")
        }
        awaitChapter("1-closed")
        toggle.tap()
        let chapter = safari.links["02 Birmingham"].firstMatch
        require(chapter, "chapter two link")
        chapter.tap()
        require(toggle, "chapter two reader")
        awaitChapter("2-closed")
        Thread.sleep(forTimeInterval: 2)
        snapshot("second-chapter")
        drag("inset-open", right: true, inset: true)
        if close.exists {
            drag("inset-close", right: false, inset: true)
            if close.exists { close.tap() }
        }
        // Same end point and hold on either side of the proposed cutoff.
        for margin: CGFloat in [19, 20, 24] {
            drag("reader-x\(Int(margin))", right: true, partial: true, margin: margin)
            if close.exists { close.tap() }
            awaitChapter("2-closed")
        }
        drag("reader-partial-back", right: true, partial: true)
        if close.exists { close.tap() }
        drag("reader-back", right: true)
        if close.exists {
            // The drawer won. Use Safari's own button to make Forward available.
            close.tap()
            let back = safari.buttons["Back"].firstMatch
            require(back, "browser Back")
            print("PROBE: explicit Back button")
            back.tap()
        }
        require(toggle, "first chapter reader")
        awaitChapter("1-closed")
        drag("reader-closed-partial-forward", right: false, partial: true)
        // Safari can commit even a short Forward. Observe the settled chapter
        // before restoring Forward history for the open-drawer trials.
        Thread.sleep(forTimeInterval: 2)
        let afterForward = try? String(contentsOf: state, encoding: .utf8)
        if afterForward == "2-closed" {
            print("PROBE: closed Forward committed; explicit Back button for setup")
            let back = safari.buttons["Back"].firstMatch
            require(back, "browser Back after Forward")
            back.tap()
        } else {
            XCTAssertEqual(afterForward, "1-closed", "Unknown closed Forward result")
            print("PROBE: closed Forward remained on chapter one")
        }
        awaitChapter("1-closed")
        toggle.tap()
        require(close, "navigator before Forward")
        drag("reader-partial-forward", right: false, partial: true)
        if !close.exists { toggle.tap() }
        require(close, "navigator for full Forward")
        drag("reader-forward", right: false)
        finish()
        print("PROBE: completed Reader")
    }
}
