import XCTest

@MainActor final class TranscriptUITests: XCTestCase {
    override func setUpWithError() throws { continueAfterFailure = false }

    func testTranscriptOfferCanBeReviewedClaimedAndReopened() {
        let app = XCUIApplication()
        app.launchArguments = ["--demo", "--transcript-fixture", "--locale", "en"]
        app.launch(); app.openCollection(); app.buttons["nav-inbox"].tap()
        let offer = app.buttons["offer-detail-transcript"]
        XCTAssertTrue(offer.waitForExistence(timeout: 10)); offer.tap()
        let scroll = app.scrollViews["credential-detail-scroll"]
        XCTAssertTrue(scroll.waitForExistence(timeout: 5))
        reveal(scroll.descendants(matching: .any)["transcript-learner"].firstMatch, in: scroll)
        let course = scroll.staticTexts.matching(NSPredicate(format: "label == %@", "English Language Arts")).firstMatch
        reveal(course, in: scroll)
        let before = XCTAttachment(screenshot: app.screenshot()); before.name = "Unsigned transcript offer details"; before.lifetime = .keepAlways; add(before)
        let claim = app.buttons["claim"]
        for _ in 0..<7 where !claim.isHittable { app.swipeDown() }
        XCTAssertTrue(claim.isHittable); claim.tap()
        XCTAssertTrue(app.alerts["Done"].waitForExistence(timeout: 5)); app.alerts["Done"].buttons["Done"].tap()
        let skip = app.buttons["connection-prompt-skip"]
        if skip.waitForExistence(timeout: 5) { skip.tap() }
        app.buttons["nav-collection"].tap()
        let saved = app.buttons["credential-detail-transcript"]
        XCTAssertTrue(saved.waitForExistence(timeout: 10)); saved.tap()
        XCTAssertTrue(scroll.waitForExistence(timeout: 5))
        reveal(course, in: scroll)
        let after = XCTAttachment(screenshot: app.screenshot()); after.name = "Unsigned transcript saved in Passport"; after.lifetime = .keepAlways; add(after)
    }

    private func reveal(_ element: XCUIElement, in scroll: XCUIElement, line: UInt = #line) {
        // Short drags keep consecutive lazy rows in view between checks.
        let start = scroll.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.60))
        let end = scroll.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.43))
        for _ in 0..<8 {
            if element.exists && element.isHittable { return }
            start.press(forDuration: 0.1, thenDragTo: end)
        }
        XCTAssertTrue(element.isHittable, "Expected to see \(element)", line: line)
    }
}
