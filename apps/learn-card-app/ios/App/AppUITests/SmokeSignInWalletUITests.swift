import XCTest

final class SmokeSignInWalletUITests: XCTestCase {
    private let credentialTitle = "Capstone Project"
    private let credentialIssuer = "Hill Valley High School"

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

        let seeAll = web.buttons.matching(
            NSPredicate(
                format: "identifier == %@ OR label IN %@",
                argumentArray: [
                    "wallet-credentials-see-all",
                    ["See all", "Ver todo", "Voir tout", "عرض الكل"],
                ]
            )
        ).firstMatch
        XCTAssertTrue(scrollToTappable(seeAll, in: web), "See all credentials was not tappable")
        seeAll.tap()

        let allCredentials = web.otherElements.matching(
            NSPredicate(
                format: "identifier == %@ OR label IN %@",
                argumentArray: [
                    "wallet-all-credentials",
                    [
                        "All credentials", "Todas las credenciales",
                        "Tous les justificatifs", "جميع الشهادات",
                    ],
                ]
            )
        ).firstMatch
        XCTAssertTrue(allCredentials.waitForExistence(timeout: 30), "All credentials did not open")
        let openCredential = allCredentials.buttons.matching(
            NSPredicate(
                format: "label CONTAINS %@ AND label CONTAINS %@",
                credentialTitle, credentialIssuer
            )
        ).firstMatch
        XCTAssertTrue(
            scrollToTappable(openCredential, in: allCredentials),
            "The staging credential \(credentialTitle) did not become tappable"
        )
        openCredential.tap()

        let details = web.descendants(matching: .any).matching(
            NSPredicate(
                format: "identifier BEGINSWITH %@ OR label IN %@",
                argumentArray: [
                    "credential-preview-content-",
                    [
                        "Credential details", "Detalles de la credencial",
                        "Détails du justificatif", "تفاصيل بيانات الاعتماد",
                    ],
                ]
            )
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

    private func scrollToTappable(_ button: XCUIElement, in container: XCUIElement) -> Bool {
        let tappable = NSPredicate { _, _ in button.exists && button.isEnabled && button.isHittable }
        for _ in 0..<8 {
            let ready = XCTNSPredicateExpectation(predicate: tappable, object: nil)
            if XCTWaiter.wait(for: [ready], timeout: 3) == .completed { return true }
            container.swipeUp()
        }
        let ready = XCTNSPredicateExpectation(predicate: tappable, object: nil)
        return XCTWaiter.wait(for: [ready], timeout: 10) == .completed
    }
}
