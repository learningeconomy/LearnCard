package com.learncard.app;

import android.app.Instrumentation;
import android.content.Context;
import android.graphics.Bitmap;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.util.Log;
import android.view.PixelCopy;
import android.view.View;
import android.view.ViewTreeObserver;
import android.view.Window;
import android.webkit.WebView;
import android.widget.EditText;

import androidx.lifecycle.Lifecycle;
import androidx.test.core.app.ActivityScenario;
import androidx.test.espresso.web.sugar.Web;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import androidx.test.uiautomator.By;
import androidx.test.uiautomator.BySelector;
import androidx.test.uiautomator.UiDevice;
import androidx.test.uiautomator.UiObject2;
import androidx.test.uiautomator.Until;

import org.junit.Test;
import org.junit.runner.RunWith;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.regex.Pattern;

import static androidx.test.espresso.Espresso.onView;
import static androidx.test.espresso.action.ViewActions.swipeLeft;
import static androidx.test.espresso.action.ViewActions.swipeRight;
import static androidx.test.espresso.action.ViewActions.typeTextIntoFocusedView;
import static androidx.test.espresso.matcher.ViewMatchers.isAssignableFrom;
import static androidx.test.espresso.matcher.ViewMatchers.isDisplayed;
import static androidx.test.espresso.web.sugar.Web.onWebView;
import static androidx.test.espresso.web.webdriver.DriverAtoms.findElement;
import static androidx.test.espresso.web.webdriver.DriverAtoms.getText;
import static androidx.test.espresso.web.webdriver.DriverAtoms.webClick;
import static androidx.test.espresso.web.webdriver.DriverAtoms.webScrollIntoView;
import static androidx.test.espresso.web.webdriver.Locator.CSS_SELECTOR;
import static androidx.test.espresso.web.webdriver.Locator.ID;
import static org.hamcrest.Matchers.allOf;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertTrue;

@RunWith(AndroidJUnit4.class)
public class SmokeSignInWalletTest {
    private static final String CREDENTIAL_TITLE = "Capstone Project";
    private static final String CREDENTIAL_ISSUER = "Hill Valley High School";
    private static final String LOG_TAG = "LearnCardSmoke";
    private static final int INSTRUMENTATION_STATUS_IN_PROGRESS = 2;
    private static final String TEST_METHOD = "signsInWithDemoEmailAndOpensCredentialDetails";
    private static final BySelector LOGIN_EMAIL = By.res(
        Pattern.compile("(?:.*:id/)?login-email")
    ).clazz(EditText.class);
    private static final BySelector INTRO_PROMPT = By.res(
        Pattern.compile("(?:.*:id/)?intro-swipe-to-continue")
    );
    private static final String INTRO_PROMPT_TEXT = "Swipe to continue";
    private static final String INTRO_SLIDE_PROBE = """
        (() => {
            const slide = document.querySelector('.swiper-slide-active');
            const carousel = slide?.closest('.swiper');
            if (!carousel) return 0;
            const bounds = carousel.getBoundingClientRect();
            // Swiper mounts offscreen slides and updates the active class before the swipe settles.
            if (Math.abs(slide.getBoundingClientRect().left - bounds.left) > 2) return 0;
            const markers = ['#intro-swipe-to-continue', '#intro-boosts-heading', '#intro-ownership-heading'];
            const index = markers.findIndex(marker => {
                const element = slide.querySelector(marker);
                if (!element) return false;
                const rect = element.getBoundingClientRect();
                const x = rect.left + rect.width / 2;
                const y = rect.top + rect.height / 2;
                return rect.width > 0 && rect.height > 0
                    && x > Math.max(bounds.left, 0) && x < Math.min(bounds.right, window.innerWidth)
                    && y > Math.max(bounds.top, 0) && y < Math.min(bounds.bottom, window.innerHeight);
            }) + 1;
            return window.getComputedStyle(carousel).direction === 'rtl' ? -index : index;
        })()
        """;

    private enum LaunchScreen {
        SIGN_IN,
        INTRO_LTR,
        INTRO_RTL
    }

    private interface WebStep {
        void run(Web.WebInteraction<Void> web);
    }

    @Test
    public void signsInWithDemoEmailAndOpensCredentialDetails() {
        try (ActivityScenario<MainActivity> activity = launchApp()) {
            runSmoke(activity);
        }
    }

    private static ActivityScenario<MainActivity> launchApp() {
        try {
            ActivityScenario<MainActivity> activity = ActivityScenario.launch(MainActivity.class);
            if (activity.getState() == Lifecycle.State.DESTROYED) {
                throw new AssertionError("MainActivity exited during launch");
            }
            report("LC_SMOKE_CHECKPOINT app-launched");
            return activity;
        } catch (RuntimeException | AssertionError failure) {
            report("LC_SMOKE_FAILURE app-launched app");
            throw failure;
        }
    }

    private static void runSmoke(ActivityScenario<MainActivity> activity) {
        String checkpoint = "web-bundle-loaded";
        String failureClass = "infra";
        boolean authInProgress = false;
        try {
            UiDevice device = UiDevice.getInstance(InstrumentationRegistry.getInstrumentation());
            failureClass = "test";
            UiObject2 email = waitForSignIn(device, activity);
            report("LC_SMOKE_CHECKPOINT " + checkpoint);

            checkpoint = "demo-sign-in";
            authInProgress = true;
            // A native tap starts the WebView's input connection before Espresso types.
            email.click();
            onView(allOf(isAssignableFrom(WebView.class), isDisplayed()))
                .perform(typeTextIntoFocusedView("demo@learningeconomy.io"));
            until(30, web ->
                web.withElement(findElement(CSS_SELECTOR, "#login-email-submit:enabled"))
                    .perform(webClick())
            );
            until(120, web -> web.withElement(findElement(ID, "wallet-heading")));
            authInProgress = false;
            report("LC_SMOKE_CHECKPOINT " + checkpoint);

            checkpoint = "wallet-rendered";
            until(30, web -> scrollAndClick(
                web.withElement(findElement(ID, "wallet-credentials-see-all"))
            ));
            report("LC_SMOKE_CHECKPOINT " + checkpoint);

            checkpoint = "credential-details-open";
            openCredentialDetails();
            report("LC_SMOKE_CHECKPOINT " + checkpoint);
        } catch (RuntimeException | AssertionError failure) {
            report("LC_SMOKE_FAILURE " + checkpoint + " " + failureClass);
            // The auth flow can expose a code. Capture only before entry starts or after sign-in.
            if (!authInProgress) {
                saveFailureScreenshot(activity);
            } else {
                report("LC_SMOKE_SCREENSHOT suppressed_auth");
            }
            throw failure;
        }
    }

    private static UiObject2 waitForSignIn(UiDevice device, ActivityScenario<MainActivity> activity) {
        AtomicBoolean sawIntroPrompt = new AtomicBoolean();
        LaunchScreen screen = device.wait(current -> {
            if (current.hasObject(LOGIN_EMAIL)) return LaunchScreen.SIGN_IN;
            // The intro DOM can render while the native launch splash still covers the WebView.
            // Static WebView nodes can expose their text without exposing the DOM ID.
            boolean promptExposed = current.hasObject(INTRO_PROMPT)
                || current.hasObject(By.text(INTRO_PROMPT_TEXT))
                || current.hasObject(By.desc(INTRO_PROMPT_TEXT));
            if (!promptExposed) return null;
            sawIntroPrompt.set(true);
            return switch (visibleIntroSlide(activity)) {
                case 1 -> LaunchScreen.INTRO_LTR;
                case -1 -> LaunchScreen.INTRO_RTL;
                default -> null;
            };
        }, TimeUnit.SECONDS.toMillis(90));
        assertNotNull(
            sawIntroPrompt.get()
                ? "The intro prompt appeared, but the WebView did not confirm a settled first slide"
                : "Neither the sign-in email field nor the first intro prompt appeared",
            screen
        );

        if (screen != LaunchScreen.SIGN_IN) {
            boolean rtl = screen == LaunchScreen.INTRO_RTL;
            swipeIntroForward(rtl);
            waitForIntroSlide(device, activity, 2, "Earn & Send Boosts");
            swipeIntroForward(rtl);
            waitForIntroSlide(device, activity, 3, "You Own Your LearnCard");
            swipeIntroForward(rtl);
        }

        UiObject2 email = device.wait(Until.findObject(LOGIN_EMAIL), TimeUnit.SECONDS.toMillis(30));
        assertNotNull("The email field was not exposed by the Android WebView", email);
        return email;
    }

    private static void swipeIntroForward(boolean rtl) {
        onView(allOf(isAssignableFrom(WebView.class), isDisplayed()))
            .perform(rtl ? swipeRight() : swipeLeft());
    }

    private static void waitForIntroSlide(
        UiDevice device, ActivityScenario<MainActivity> activity, int slide, String heading
    ) {
        Boolean visible = device.wait(
            current -> Math.abs(visibleIntroSlide(activity)) == slide,
            TimeUnit.SECONDS.toMillis(10)
        );
        assertTrue("The intro did not advance to " + heading, Boolean.TRUE.equals(visible));
    }

    private static int visibleIntroSlide(ActivityScenario<MainActivity> activity) {
        CompletableFuture<String> result = new CompletableFuture<>();
        activity.onActivity(current ->
            current.getBridge().getWebView().evaluateJavascript(INTRO_SLIDE_PROBE, result::complete)
        );
        try {
            return Integer.parseInt(result.get(2, TimeUnit.SECONDS));
        } catch (TimeoutException | NumberFormatException ignored) {
            return 0;
        } catch (InterruptedException error) {
            Thread.currentThread().interrupt();
            throw new AssertionError("Interrupted while waiting for an intro slide", error);
        } catch (ExecutionException error) {
            throw new AssertionError("Could not read the displayed intro slide", error);
        }
    }

    private static void openCredentialDetails() {
        until(120, web -> {
            Web.WebInteraction<Void> cardButton;
            try {
                cardButton = web.withElement(findElement(
                    CSS_SELECTOR,
                    "#wallet-all-credentials button[id^='wallet-open-capstone-project-']:enabled"
                ));
            } catch (RuntimeException cardNotReady) {
                // Reaching the end of the list lets the modal load the next page, if any.
                web.withElement(findElement(ID, "wallet-credentials-end")).perform(webScrollIntoView());
                throw cardNotReady;
            }
            scrollAndClick(cardButton);
        });
        until(30, web -> {
            String details = web.withElement(findElement(
                CSS_SELECTOR,
                "[role='dialog'][aria-modal='true'] [id^='credential-preview-content-']"
            )).perform(getText()).get();
            if (details == null || !details.contains(CREDENTIAL_TITLE)
                || !details.contains(CREDENTIAL_ISSUER)) {
                throw new IllegalStateException(
                    "The details for " + CREDENTIAL_TITLE + " from " + CREDENTIAL_ISSUER + " did not load"
                );
            }
        });
    }

    private static void report(String marker) {
        Log.i(LOG_TAG, marker);
        try {
            Bundle status = new Bundle();
            status.putString(Instrumentation.REPORT_KEY_STREAMRESULT, "\n" + marker + "\n");
            InstrumentationRegistry.getInstrumentation().sendStatus(INSTRUMENTATION_STATUS_IN_PROGRESS, status);
        } catch (RuntimeException error) {
            Log.w(LOG_TAG, "Could not send the smoke marker to the instrumentation runner");
        }
    }

    private static void saveFailureScreenshot(ActivityScenario<MainActivity> activity) {
        CompletableFuture<Bitmap> capture = new CompletableFuture<>();
        try {
            // Capture only the app window, excluding system notifications and the keyboard.
            activity.onActivity(current -> captureWindowAfterDraw(current.getWindow(), capture));
            Bitmap screenshot = capture.get(5, TimeUnit.SECONDS);
            Context targetContext = InstrumentationRegistry.getInstrumentation().getTargetContext();
            // Device Farm collects Espresso screenshots from the app-private Spoon directory.
            File root = targetContext.getDir("spoon-screenshots", Context.MODE_PRIVATE);
            File directory = new File(new File(root, SmokeSignInWalletTest.class.getName()), TEST_METHOD);
            if (!directory.mkdirs() && !directory.isDirectory()) {
                throw new IOException("Could not create the smoke screenshot directory");
            }
            try (FileOutputStream output = new FileOutputStream(new File(directory, "LC-Smoke-Failure.png"))) {
                if (!screenshot.compress(Bitmap.CompressFormat.PNG, 100, output)) {
                    throw new IOException("Could not encode the smoke screenshot");
                }
            }
            report("LC_SMOKE_SCREENSHOT saved");
        } catch (InterruptedException error) {
            Thread.currentThread().interrupt();
            report("LC_SMOKE_SCREENSHOT capture_failed");
        } catch (Exception | AssertionError error) {
            Log.w(LOG_TAG, "Could not save the smoke failure screenshot");
            report("LC_SMOKE_SCREENSHOT capture_failed");
        } finally {
            if (!capture.cancel(false) && !capture.isCompletedExceptionally()) {
                capture.join().recycle();
            }
        }
    }

    private static void captureWindowAfterDraw(Window window, CompletableFuture<Bitmap> capture) {
        View decor = window.getDecorView();
        ViewTreeObserver observer = decor.getViewTreeObserver();
        Handler main = new Handler(Looper.getMainLooper());
        Runnable copy = () -> {
            if (capture.isDone()) {
                return;
            }
            try {
                captureWindow(window, decor, main, capture);
            } catch (RuntimeException | AssertionError error) {
                capture.completeExceptionally(error);
            }
        };

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && decor.isHardwareAccelerated()) {
            Runnable onCommit = () -> main.post(copy);
            observer.registerFrameCommitCallback(onCommit);
            capture.whenComplete((bitmap, error) -> main.post(() -> {
                if (observer.isAlive()) {
                    observer.unregisterFrameCommitCallback(onCommit);
                }
            }));
        } else {
            // On older API levels, post the copy so the main thread can finish drawing first.
            ViewTreeObserver.OnDrawListener onDraw = new ViewTreeObserver.OnDrawListener() {
                private boolean requested;

                @Override
                public void onDraw() {
                    if (!requested) {
                        requested = true;
                        main.post(copy);
                    }
                }
            };
            observer.addOnDrawListener(onDraw);
            capture.whenComplete((bitmap, error) -> main.post(() -> {
                if (observer.isAlive()) {
                    observer.removeOnDrawListener(onDraw);
                }
            }));
        }
        decor.invalidate();
    }

    private static void captureWindow(
        Window window, View decor, Handler main, CompletableFuture<Bitmap> capture
    ) {
        Bitmap screenshot = Bitmap.createBitmap(decor.getWidth(), decor.getHeight(), Bitmap.Config.ARGB_8888);
        try {
            PixelCopy.request(window, screenshot, result -> {
                if (result != PixelCopy.SUCCESS) {
                    screenshot.recycle();
                    capture.completeExceptionally(new IOException("PixelCopy failed with status " + result));
                } else if (!capture.complete(screenshot)) {
                    // The test timed out or was interrupted before the copy finished.
                    screenshot.recycle();
                }
            }, main);
        } catch (RuntimeException | AssertionError error) {
            screenshot.recycle();
            throw error;
        }
    }

    private static void scrollAndClick(Web.WebInteraction<Void> button) {
        if (!Boolean.TRUE.equals(button.perform(webScrollIntoView()).get())) {
            throw new IllegalStateException("The button could not be scrolled into view");
        }
        button.perform(webClick());
    }

    private static void until(long budgetSeconds, WebStep step) {
        long deadline = SystemClock.elapsedRealtime() + budgetSeconds * 1000L;
        RuntimeException last = null;
        while (SystemClock.elapsedRealtime() < deadline) {
            try {
                step.run(
                    onWebView(org.hamcrest.Matchers.instanceOf(WebView.class))
                        .forceJavascriptEnabled()
                        .withTimeout(5, TimeUnit.SECONDS)
                );
                return;
            } catch (RuntimeException error) {
                last = error;
                SystemClock.sleep(1000);
            }
        }
        if (last != null) {
            throw last;
        }
        throw new AssertionError("WebView step timed out after " + budgetSeconds + "s");
    }
}
