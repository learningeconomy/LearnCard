import XCTest

final class SmokeSignInWalletUITests: XCTestCase {
    private enum Checkpoint: String {
        case appLaunched = "app-launched"
        case webBundleLoaded = "web-bundle-loaded"
        case demoSignIn = "demo-sign-in"
        case walletRendered = "wallet-rendered"
        case credentialDetailsOpen = "credential-details-open"
    }

    private enum FailureClass: String {
        case app, test, infra
    }

    private let credentialTitle = "Capstone Project"
    private let credentialIssuer = "Hill Valley High School"
    private let credentialButtonIDPrefix = "wallet-open-capstone-project-"
    private let credentialButtonLabel = "Open Capstone Project"
    private var pendingCheckpoint: (id: Checkpoint, kind: FailureClass) = (.appLaunched, .app)
    private var smokeApp: XCUIApplication?
    private var recordedFailure = false
    private var mayCaptureFailureScreenshot = true

    func testDemoEmailSignInOpensCredentialDetails() {
        continueAfterFailure = false

        let app = XCUIApplication()
        smokeApp = app
        app.launch()
        reached(.appLaunched)

        pendingCheckpoint = (.webBundleLoaded, .app)
        let web = app.webViews.firstMatch
        XCTAssertTrue(web.waitForExistence(timeout: 90), "LearnCard WebView did not launch")

        // WKWebView can expose accessible names in place of DOM identifiers.
        let email = web.descendants(matching: .textField).matching(
            NSPredicate(
                format: "identifier == %@ OR label IN %@ OR placeholderValue IN %@",
                argumentArray: [
                    "login-email",
                    ["Email", "Correo electrónico", "E-mail", "البريد الإلكتروني"],
                    ["Email address", "Dirección de correo", "Adresse e-mail", "عنوان البريد الإلكتروني"],
                ]
            )
        ).firstMatch
        XCTAssertTrue(email.waitForExistence(timeout: 90), "Email field did not appear")
        reached(.webBundleLoaded)

        pendingCheckpoint = (.demoSignIn, .test)
        // Keep failure screenshots out of the sign-in fields and any unexpected OTP prompt.
        mayCaptureFailureScreenshot = false
        email.tap()
        email.typeText("demo@learningeconomy.io")

        let submit = web.descendants(matching: .button).matching(
            NSPredicate(
                format: "identifier == %@ OR label IN %@",
                argumentArray: [
                    "login-email-submit",
                    [
                        "Sign in with Email", "Iniciar sesión con correo",
                        "Se connecter par e-mail", "تسجيل الدخول بالبريد الإلكتروني",
                    ],
                ]
            )
        ).firstMatch
        XCTAssertTrue(submit.waitForExistence(timeout: 30), "Email sign-in button did not appear")
        submit.tap()

        let heading = web.descendants(matching: .any).matching(
            NSPredicate(
                format: "identifier == %@ OR label IN %@",
                argumentArray: [
                    "wallet-heading",
                    ["My Passport", "Passport", "Pasaporte", "Passeport", "جواز السفر"],
                ]
            )
        ).firstMatch
        XCTAssertTrue(heading.waitForExistence(timeout: 120), "Passport did not load after demo sign-in")
        mayCaptureFailureScreenshot = true
        reached(.demoSignIn)

        pendingCheckpoint = (.walletRendered, .app)
        let seeAll = web.buttons.matching(
            NSPredicate(
                format: "identifier == %@ OR label IN %@",
                argumentArray: [
                    "wallet-credentials-see-all",
                    ["See all", "Ver todo", "Voir tout", "عرض الكل"],
                ]
            )
        ).firstMatch
        XCTAssertTrue(
            scrollToTappable(seeAll, in: web, clippedTo: web, timeout: 35),
            "See all credentials was not tappable"
        )
        reached(.walletRendered)

        pendingCheckpoint = (.credentialDetailsOpen, .test)
        seeAll.tap()

        let allCredentials = web.otherElements.matching(
            NSCompoundPredicate(orPredicateWithSubpredicates: [
                NSPredicate(format: "identifier == %@", "wallet-all-credentials"),
                regionLabels([
                    "All credentials", "Todas las credenciales",
                    "Tous les justificatifs", "جميع الشهادات",
                ]),
            ])
        ).firstMatch
        XCTAssertTrue(allCredentials.waitForExistence(timeout: 30), "All credentials did not open")
        // Some WKWebView versions expose the explicit accessible name but omit the DOM ID.
        let openCredential = web.buttons.matching(
            NSPredicate(
                format: "identifier BEGINSWITH %@ OR label == %@ OR label BEGINSWITH %@",
                credentialButtonIDPrefix, credentialButtonLabel, "\(credentialButtonLabel), "
            )
        ).firstMatch
        guard scrollToTappable(openCredential, in: allCredentials, clippedTo: web, timeout: 120) else {
            XCTFail(openCredential.exists
                ? "The staging credential \(credentialTitle) appeared but was not tappable"
                : "The staging credential \(credentialTitle) was not found while scrolling All credentials")
            return
        }
        openCredential.tap()

        pendingCheckpoint = (.credentialDetailsOpen, .app)
        let details = web.descendants(matching: .any).matching(
            NSCompoundPredicate(orPredicateWithSubpredicates: [
                NSPredicate(format: "identifier BEGINSWITH %@", "credential-preview-content-"),
                regionLabels([
                    "Credential details", "Detalles de la credencial",
                    "Détails du justificatif", "تفاصيل بيانات الاعتماد",
                ]),
            ])
        ).firstMatch
        let title = details.descendants(matching: .any).matching(
            NSPredicate(format: "label == %@", credentialTitle)
        ).firstMatch
        let issuer = details.descendants(matching: .staticText).matching(
            NSPredicate(format: "label CONTAINS %@", credentialIssuer)
        ).firstMatch
        let contentLoaded = XCTNSPredicateExpectation(predicate: NSPredicate { _, _ in
            title.exists && title.frame.intersects(web.frame) &&
                issuer.exists && issuer.frame.intersects(web.frame)
        }, object: nil)
        XCTAssertEqual(
            XCTWaiter.wait(for: [contentLoaded], timeout: 30), .completed,
            "The details for \(credentialTitle) from \(credentialIssuer) did not appear"
        )
        reached(.credentialDetailsOpen)

        let screenshot = XCTAttachment(screenshot: app.screenshot())
        screenshot.name = "Credential details opened"
        screenshot.lifetime = .keepAlways
        add(screenshot)
    }

    override func record(_ issue: XCTIssue) {
        if !recordedFailure {
            recordedFailure = true
            let kind: FailureClass = issue.type == .system ? .infra : pendingCheckpoint.kind
            let marker = "LC_SMOKE_FAILURE \(pendingCheckpoint.id.rawValue) \(kind.rawValue)"
            print(marker)
            if mayCaptureFailureScreenshot, let app = smokeApp, app.state == .runningForeground {
                let screenshot = XCTAttachment(screenshot: app.screenshot())
                screenshot.name = "LC-Smoke-Failure"
                screenshot.lifetime = .keepAlways
                add(screenshot)
            }
        }
        super.record(issue)
    }

    private func reached(_ checkpoint: Checkpoint) {
        let marker = "LC_SMOKE_CHECKPOINT \(checkpoint.rawValue)"
        XCTContext.runActivity(named: marker) { _ in
            print(marker)
        }
    }

    private func regionLabels(_ names: [String]) -> NSPredicate {
        // WebKit can append the accessibility role to the name, e.g. "All credentials, region".
        return NSCompoundPredicate(orPredicateWithSubpredicates: names.map { name in
            NSPredicate(format: "label == %@ OR label BEGINSWITH %@", name, "\(name),")
        })
    }

    private func scrollToTappable(
        _ button: XCUIElement, in container: XCUIElement, clippedTo web: XCUIElement,
        timeout: TimeInterval
    ) -> Bool {
        let clock = ProcessInfo.processInfo
        let deadline = clock.systemUptime + timeout
        let tappable = NSPredicate { _, _ in button.exists && button.isEnabled && button.isHittable }
        while clock.systemUptime < deadline {
            let ready = XCTNSPredicateExpectation(predicate: tappable, object: nil)
            let wait = min(2, max(0, deadline - clock.systemUptime))
            if XCTWaiter.wait(for: [ready], timeout: wait) == .completed { return true }
            if clock.systemUptime >= deadline { break }

            let scrollFrame = container.frame
            let viewport = scrollFrame.intersection(web.frame)
            if viewport.isEmpty { continue }
            let exists = button.exists
            let frame = exists ? button.frame : .zero
            let center = CGPoint(x: frame.midX, y: frame.midY)
            // Give a visible loading card time to enable before scrolling again.
            if !frame.isEmpty && viewport.contains(center) && !button.isEnabled { continue }

            let origin = container.coordinate(withNormalizedOffset: .zero)
            let x = viewport.midX - scrollFrame.minX
            let top = viewport.minY - scrollFrame.minY
            let start = origin.withOffset(CGVector(dx: x, dy: top + viewport.height * 0.65))
            let end = origin.withOffset(CGVector(dx: x, dy: top + viewport.height * 0.32))
            // Keep adjacent viewports overlapping and let the list fetch more near the end.
            if !frame.isEmpty && center.y < viewport.midY {
                end.press(forDuration: 0.03, thenDragTo: start)
            } else {
                start.press(forDuration: 0.03, thenDragTo: end)
            }
        }
        return false
    }
}
