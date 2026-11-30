import XCTest

final class SmokeSignInWalletUITests: XCTestCase {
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

        let card = web.descendants(matching: .any).matching(
            NSPredicate(
                format: "identifier == 'credential-card-0' OR label == 'Credential card'"
            )
        ).firstMatch

        let openCredential = card.buttons.firstMatch
        // Wait briefly for cards to load, then scroll even if WebKit has not exposed the card.
        _ = openCredential.waitForExistence(timeout: 10)
        for _ in 0..<8 {
            if openCredential.isHittable { break }
            web.swipeUp()
            if !openCredential.exists {
                _ = openCredential.waitForExistence(timeout: 2)
            }
        }
        XCTAssertTrue(openCredential.isHittable, "The credential card could not be scrolled into view")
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
        XCTAssertTrue(details.waitForExistence(timeout: 30), "Credential details did not open")
        XCTAssertTrue(details.frame.intersects(web.frame), "Credential details were offscreen")

        let screenshot = XCTAttachment(screenshot: app.screenshot())
        screenshot.name = "Credential details opened"
        screenshot.lifetime = .keepAlways
        add(screenshot)
    }
}
