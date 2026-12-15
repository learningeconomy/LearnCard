# Sign in with ClassLink

LearnCard supports signing in with your district's ClassLink account. You can use your school login to open your account and request your state transcript.

## How it works

ClassLink profiles start private with a random public handle; your name is used only as an editable onboarding prefill in app memory, not stored in Firebase or sign-in records.

When you choose to sign in with ClassLink, LearnCard redirects you to your district's ClassLink login page. After you authenticate, ClassLink securely returns you to LearnCard. If you open LearnCard from the ClassLink Launchpad, you’ll see “Signing you in with ClassLink…” until your school account opens, even if someone else was signed in on the same device. LearnCard displays updated progress messages if the sign-in takes longer than expected. The previous account’s navigation and in-app messages stay hidden during the switch.

```mermaid
sequenceDiagram
    participant User
    participant App as LearnCard App
    participant CL as ClassLink

    User->>App: Click "Sign in with ClassLink"
    App->>CL: Redirect to ClassLink
    CL->>User: Prompt for district credentials
    User-->>CL: Enter credentials
    CL-->>App: Return securely to LearnCard
    App->>App: Sign in to your account
```

## Your account backup and PIN

Every ClassLink account is protected the same way, whatever your district has set up with LearnCard. During sign-up you create a 6-digit PIN. LearnCard keeps an encrypted backup of your account linked to your school email, so you can sign in on a new device with ClassLink and your PIN.

Your school email is used only for this backup, for example to send a code if you need to reset your PIN. It doesn't become a way to sign in, and it never connects your school account to another LearnCard account.

If your district hasn't given you an email, LearnCard asks you to add a passkey or save a recovery phrase instead, so you can always get back into your account.

## Keeping access after leaving school

Personal email sign-in is off by default. When enabled, each district can allow it for non-students only or include eligible students. Your district can also turn the prompt off.

If you see **Add a personal email**, enter an address you can keep after leaving school and verify it with the code LearnCard sends. Follow any prompts to update your account backup. You can then use your personal email to sign in to the same LearnCard account. If you skip this during onboarding, you can return to **School Connect** later while eligible.

## Requesting State Transcripts

Once signed in with a verified ClassLink account, you may be eligible to request your state transcript. If your district participates, LearnCard will automatically check your eligibility and let you request your transcript, which arrives in your account.

## Troubleshooting

- **No school email**: You can sign in with ClassLink even if your district hasn't given you an email address. LearnCard asks you to add a passkey or save a recovery phrase so you can get back into your account. If your district's email can't be used to sign in, you won't get sign-in codes there, but LearnCard may still send account backup codes to it (for example, to reset your PIN).
- **"You already have a LearnCard account with this email"**: Your school email already has its own LearnCard account. Sign in the way you usually do (for example with an email code), then open **School Connect** to connect your school account to it.
- **"Your school account is connected to a LearnCard account that now signs in another way"**: You recovered your account and it no longer uses a sign-in that ClassLink can open directly. Sign in the way you usually do, then open **School Connect** to reconnect your school account.
- **"This LearnCard account is already connected to a different school account"**: Each LearnCard account can be connected to one school account. Sign in with the school account that's already connected.
- **"School sign-in is temporarily unavailable"**: LearnCard couldn't reach ClassLink. Wait a few minutes and try again.
- **"Use a personal email, not your school email"**: The "Add a personal email" prompt needs an address you'll keep after leaving school, such as a personal Gmail or iCloud address.
- **"That sign-in link expired"**: The sign-in link was too old or was already used. Please try signing in again.
- **"ClassLink sign-in took too long"**: On the mobile app, the ClassLink sign-in window closes after 10 minutes. Please try signing in again. On iPhone and iPad, the app does not reuse your browser's ClassLink session, so you may need to enter your district login each time.
- **Shared Android devices**: On Android, ClassLink sign-in opens in a browser tab that shares the browser's ClassLink session. If the previous student is still signed in to ClassLink in the browser, you could land in their account. On a shared device, sign out of ClassLink in the browser when you finish, and check the name shown after you sign in.
