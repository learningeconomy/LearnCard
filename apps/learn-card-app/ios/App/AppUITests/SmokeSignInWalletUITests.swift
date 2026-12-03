import XCTest

final class SmokeSignInWalletUITests: XCTestCase {
    private let credentialTitle = "Capstone Project"
    private let credentialIssuer = "Hill Valley High School"
    private let credentialButtonIDPrefix = "wallet-open-capstone-project-"
    private let credentialButtonLabel = "Open Capstone Project"

    func testDemoEmailSignInOpensCredentialDetails() {
        continueAfterFailure = false

        let app = XCUIApplication()
        app.launch()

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

        let portfolioLabels = ["Portfolio", "Portafolio", "المحفظة"]
        let portfolio = web.buttons.matching(NSCompoundPredicate(orPredicateWithSubpredicates:
            portfolioLabels.map { name in
                NSPredicate(format: "label == %@ OR label BEGINSWITH %@ OR label BEGINSWITH %@",
                            name, "\(name) ", "\(name),")
            }
        )).firstMatch
        guard scrollAndTap(portfolio, in: web, timeout: 35) else {
            XCTFail("The Portfolio category was not tappable")
            return
        }

        let search = web.buttons.matching(
            NSPredicate(format: "label IN %@", ["Search", "Buscar", "Rechercher", "بحث"])
        ).firstMatch
        XCTAssertTrue(search.waitForExistence(timeout: 30), "Portfolio search did not appear")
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
        // XCTest can abort while asking WebKit for a hit point on this visible button.
        guard scrollAndTap(openCredential, in: web, timeout: 30, tapVisibleCenter: true) else {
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
        let contentLoaded = XCTNSPredicateExpectation(predicate: NSPredicate { _, _ in
            title.exists && title.frame.intersects(web.frame) &&
                issuer.exists && issuer.frame.intersects(web.frame)
        }, object: nil)
        XCTAssertEqual(
            XCTWaiter.wait(for: [contentLoaded], timeout: 30), .completed,
            "The details for \(credentialTitle) from \(credentialIssuer) did not appear"
        )

        let screenshot = XCTAttachment(screenshot: app.screenshot())
        screenshot.name = "Credential details opened"
        screenshot.lifetime = .keepAlways
        add(screenshot)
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
        in web: XCUIElement,
        timeout: TimeInterval,
        tapVisibleCenter: Bool = false
    ) -> Bool {
        let clock = ProcessInfo.processInfo
        let deadline = clock.systemUptime + timeout
        var previousFrame = CGRect.zero
        var centerOffset = CGVector.zero
        let readyForTap = NSPredicate { _, _ in
            guard button.exists && button.isEnabled && web.exists else {
                previousFrame = .zero
                return false
            }
            let frame = button.frame
            let viewport = web.frame
            let center = CGPoint(x: frame.midX, y: frame.midY)
            let visible = !frame.isEmpty && viewport.insetBy(dx: 12, dy: 24).contains(center)
            let stable = frame == previousFrame
            previousFrame = visible ? frame : .zero
            guard visible && stable else { return false }

            if tapVisibleCenter {
                centerOffset = CGVector(dx: center.x - viewport.minX, dy: center.y - viewport.minY)
                return true
            }
            return button.isHittable
        }
        while clock.systemUptime < deadline {
            let ready = XCTNSPredicateExpectation(predicate: readyForTap, object: nil)
            let wait = min(2, max(0, deadline - clock.systemUptime))
            if XCTWaiter.wait(for: [ready], timeout: wait) == .completed {
                if tapVisibleCenter {
                    logHierarchy(of: button, when: "before tap")
                    web.coordinate(withNormalizedOffset: .zero).withOffset(centerOffset).tap()
                } else {
                    button.tap()
                }
                return true
            }
            if clock.systemUptime >= deadline { break }

            if !web.exists { continue }
            let viewport = web.frame
            if viewport.isEmpty { continue }
            let frame = button.exists ? button.frame : .zero
            let center = CGPoint(x: frame.midX, y: frame.midY)
            // Leave a visible item in place while it finishes loading or settling.
            if !frame.isEmpty && viewport.insetBy(dx: 12, dy: 24).contains(center) { continue }

            previousFrame = .zero
            let start = web.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.65))
            let end = web.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.32))
            if !frame.isEmpty && center.y < viewport.midY {
                end.press(forDuration: 0.03, thenDragTo: start)
            } else {
                start.press(forDuration: 0.03, thenDragTo: end)
            }
        }
        return false
    }
}
