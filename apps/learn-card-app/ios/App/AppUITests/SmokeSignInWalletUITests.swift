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
    private var pendingCheckpoint: (id: Checkpoint, kind: FailureClass) = (.appLaunched, .infra)
    private var smokeApp: XCUIApplication?
    private var recordedFailure = false
    private var mayCaptureFailureScreenshot = true

    func testDemoEmailSignInOpensCredentialDetails() {
        continueAfterFailure = false

        let app = XCUIApplication()
        smokeApp = app
        pendingCheckpoint = (.appLaunched, .test)
        app.launch()
        if app.state == .notRunning {
            pendingCheckpoint = (.appLaunched, .app)
            XCTFail("LearnCard stopped running after launch")
            return
        }
        reached(.appLaunched)

        pendingCheckpoint = (.webBundleLoaded, .test)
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
        guard waitForEmail(email, afterOptionalIntroIn: web) else { return }
        reached(.webBundleLoaded)

        pendingCheckpoint = (.demoSignIn, .test)
        // Keep failure screenshots out of sign-in fields and any unexpected OTP prompt.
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

        pendingCheckpoint = (.walletRendered, .test)
        let portfolioLabels = ["Portfolio", "Portafolio", "المحفظة"]
        let portfolio = web.buttons.matching(NSCompoundPredicate(orPredicateWithSubpredicates:
            portfolioLabels.map { name in
                NSPredicate(format: "label == %@ OR label BEGINSWITH %@ OR label BEGINSWITH %@",
                            name, "\(name) ", "\(name),")
            }
        )).firstMatch
        guard scrollAndTap(portfolio, named: "Portfolio", in: web, timeout: 35) else {
            XCTFail("The Portfolio category was not tappable")
            return
        }

        let search = web.buttons.matching(
            NSPredicate(format: "label IN %@", ["Search", "Buscar", "Rechercher", "بحث"])
        ).firstMatch
        XCTAssertTrue(search.waitForExistence(timeout: 30), "Portfolio search did not appear")
        reached(.walletRendered)

        pendingCheckpoint = (.credentialDetailsOpen, .test)
        search.tap()

        let searchField = web.textFields.matching(NSPredicate(
            format: "label IN %@ OR placeholderValue IN %@",
            argumentArray: [
                ["Search credentials...", "Buscar credenciales...", "Rechercher des titres...", "البحث في الشهادات..."],
                ["Browse earned...", "Explorar obtenidos...", "Parcourir les obtenus...", "تصفّح المكتسبة..."],
            ]
        )).firstMatch
        XCTAssertTrue(searchField.waitForExistence(timeout: 15), "Portfolio search field did not appear")
        searchField.tap()
        searchField.typeText(credentialTitle)

        let keyboard = app.keyboards.firstMatch
        if keyboard.exists {
            // Tapping the category heading keeps the search active while dismissing the keyboard.
            let portfolioHeading = web.staticTexts.matching(NSCompoundPredicate(orPredicateWithSubpredicates:
                portfolioLabels.map { NSPredicate(format: "label CONTAINS %@", $0) }
            )).firstMatch
            XCTAssertTrue(portfolioHeading.exists, "Portfolio heading was missing after entering the search")
            portfolioHeading.tap()
            XCTAssertTrue(keyboard.waitForNonExistence(timeout: 5), "Portfolio search keyboard did not dismiss")
        }

        // Some WKWebView versions expose the loaded card's accessible name in place of its DOM ID.
        let openCredential = web.buttons.matching(
            NSPredicate(
                format: "identifier BEGINSWITH %@ OR label == %@",
                credentialButtonIDPrefix, "\(credentialButtonLabel), \(credentialIssuer)"
            )
        ).firstMatch
        guard openCredential.waitForExistence(timeout: 90) else {
            XCTFail("Portfolio search did not find \(credentialTitle)")
            return
        }
        logHierarchy(of: openCredential, when: "found")
        guard scrollAndTap(openCredential, named: credentialTitle, in: web, timeout: 30) else {
            XCTFail("The Portfolio result \(credentialTitle) did not settle in the visible area")
            return
        }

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
        let contentLoaded = poll(timeout: 30) {
            guard title.exists, issuer.exists, web.exists else { return false }
            let viewport = web.frame
            return title.frame.intersects(viewport) && issuer.frame.intersects(viewport)
        }
        XCTAssertTrue(
            contentLoaded,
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
            print("LC_SMOKE_FAILURE \(pendingCheckpoint.id.rawValue) \(kind.rawValue)")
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

    private func waitForEmail(_ email: XCUIElement, afterOptionalIntroIn web: XCUIElement) -> Bool {
        let content = web.descendants(matching: .any)
        // WebKit may expose intro text without the corresponding DOM IDs.
        let prompt = content.matching(NSPredicate(
            format: "identifier == %@ OR label == %@",
            "intro-swipe-to-continue", "Swipe to continue"
        ))
        guard waitForIntroMarker(prompt, in: web, timeout: 90, orEmail: email) else {
            XCTFail("Neither the email field nor the first-launch intro appeared")
            return false
        }
        if email.exists { return true }

        // Capacitor reads the first preferred language. LearnCard mirrors the intro for Arabic.
        var swipeRight = Locale.preferredLanguages.first?.prefix(2) == "ar"
        func swipeForward() {
            // Drag across the slide below its artwork, clear of the system gesture edges.
            let left = web.coordinate(withNormalizedOffset: CGVector(dx: 0.18, dy: 0.68))
            let right = web.coordinate(withNormalizedOffset: CGVector(dx: 0.82, dy: 0.68))
            let (start, end) = swipeRight ? (left, right) : (right, left)
            start.press(forDuration: 0.03, thenDragTo: end)
        }

        print("[LC-2471] First-launch intro is visible")
        let boosts = content.matching(NSPredicate(
            format: "identifier == %@ OR label == %@",
            "intro-boosts-heading", "Earn & Send Boosts"
        ))
        let ownership = content.matching(NSPredicate(
            format: "identifier == %@ OR label BEGINSWITH %@",
            "intro-ownership-heading", "You Own Your"
        ))
        swipeForward()
        if !waitForIntroMarker(boosts, in: web, timeout: 5) {
            // A saved app language can differ from the device language. Retry once while
            // the prompt is stationary and neither later slide is entering the viewport.
            if waitForIntroMarker(prompt, in: web, timeout: 2),
               introMarkerFrame(ownership, in: web, centered: false) == nil,
               introMarkerFrame(boosts, in: web, centered: false) == nil {
                swipeRight.toggle()
                print("[LC-2471] Retrying the first intro swipe in the opposite direction")
                swipeForward()
            }
            guard waitForIntroMarker(boosts, in: web, timeout: 10) else {
                XCTFail("The first-launch intro did not advance to Earn & Send Boosts")
                return false
            }
        }

        swipeForward()
        guard waitForIntroMarker(ownership, in: web, timeout: 15) else {
            XCTFail("XCTest could not identify the first-launch ownership slide after swiping")
            return false
        }

        swipeForward()
        guard email.waitForExistence(timeout: 30) else {
            XCTFail("The email field did not appear after the first-launch intro")
            return false
        }
        print("[LC-2471] First-launch intro completed")
        return true
    }

    private func waitForIntroMarker(
        _ marker: XCUIElementQuery,
        in web: XCUIElement,
        timeout: TimeInterval,
        orEmail email: XCUIElement? = nil
    ) -> Bool {
        var previousFrame = CGRect.null
        return poll(timeout: timeout) {
            if email?.exists == true { return true }
            guard let visible = introMarkerFrame(marker, in: web), web.isHittable else {
                previousFrame = .null
                return false
            }
            // Wait for the slide to settle across two polls with the WebView ready for input.
            defer { previousFrame = visible }
            return visible == previousFrame
        }
    }

    private func introMarkerFrame(
        _ marker: XCUIElementQuery, in web: XCUIElement, centered: Bool = true
    ) -> CGRect? {
        let matches = marker.allElementsBoundByIndex
        guard !matches.isEmpty else { return nil }

        // WebKit can expose off-screen slides and multiple copies of the swipe prompt.
        let viewport = web.frame
        let center = viewport.insetBy(dx: viewport.width / 4, dy: 12)
        return matches.lazy.map { $0.frame }.first { frame in
            guard !frame.isEmpty else { return false }
            if !centered { return frame.intersects(viewport) }
            return center.contains(CGPoint(x: frame.midX, y: frame.midY))
        }
    }

    private func regionLabels(_ names: [String]) -> NSPredicate {
        // WebKit can append the accessibility role to the name, e.g. "All credentials, region".
        return NSCompoundPredicate(orPredicateWithSubpredicates: names.map { name in
            NSPredicate(format: "label == %@ OR label BEGINSWITH %@", name, "\(name),")
        })
    }

    /// Prints the element's ancestor path and frames to Automation Output (LC-2471 hit-point triage).
    private func logHierarchy(of element: XCUIElement, when moment: String) {
        // Device Farm exposes no xcresult, so stdout is the only place this can be read.
        print("[LC-2471] Capstone hierarchy (\(moment)) begin")
        print(element.debugDescription)
        print("[LC-2471] Capstone hierarchy (\(moment)) end")
    }

    private func scrollAndTap(
        _ button: XCUIElement,
        named name: String,
        in web: XCUIElement,
        timeout: TimeInterval
    ) -> Bool {
        print("[LC-2471] Waiting for \(name) in the WebView")
        let clock = ProcessInfo.processInfo
        var nextScrollAt = clock.systemUptime + 2
        var previousFrame = CGRect.zero
        return poll(timeout: timeout) {
            guard web.exists else {
                previousFrame = .zero
                return false
            }
            let viewport = web.frame
            let frame = button.exists ? button.frame : .zero
            let center = CGPoint(x: frame.midX, y: frame.midY)
            let safeViewport = viewport.insetBy(dx: 12, dy: 24)
            if !frame.isEmpty && safeViewport.contains(center) {
                defer { previousFrame = frame }
                guard frame == previousFrame, button.isEnabled else { return false }
                // WebKit can fail to supply a hit point for a visible accessibility element.
                let centerOffset = CGVector(dx: center.x - viewport.minX, dy: center.y - viewport.minY)
                print("[LC-2471] Tapping \(name) at the visible center \(center)")
                web.coordinate(withNormalizedOffset: .zero).withOffset(centerOffset).tap()
                return true
            }

            previousFrame = .zero
            guard !viewport.isEmpty, clock.systemUptime >= nextScrollAt else { return false }
            let start = web.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.65))
            let end = web.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.32))
            if !frame.isEmpty && center.y < viewport.midY {
                end.press(forDuration: 0.03, thenDragTo: start)
            } else {
                start.press(forDuration: 0.03, thenDragTo: end)
            }
            nextScrollAt = clock.systemUptime + 1
            return false
        }
    }

    /// Probe accessibility outside XCTWaiter so a waiter's deadline cannot interrupt a frame read.
    private func poll(timeout: TimeInterval, until ready: () -> Bool) -> Bool {
        let clock = ProcessInfo.processInfo
        let deadline = clock.systemUptime + timeout
        while clock.systemUptime < deadline {
            if ready() { return true }
            Thread.sleep(forTimeInterval: min(0.25, max(0, deadline - clock.systemUptime)))
        }
        return false
    }
}
