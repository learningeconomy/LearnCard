# Referral invitations

When an organization refers you to a partner, an invitation appears in Alerts. It names the referring organization and the partner. Choose **View Details** to review its purpose, requested data, and the organizations that would receive it.

**Accept & Connect** opens data review. Choose which data to provide and confirm the receiving organizations before connecting. Required parent approval follows the existing account permission flow.

**Decline** asks for confirmation and records your decision. **Not Now** closes details, and the close button dismisses the alert. Both leave the invitation pending. Find dismissed invitations in **Privacy & Data → Pending invitations**.

After connecting, Privacy & Data shows the receiving organizations and lets you update permissions or stop sharing. Stopping access prevents future sharing; organizations may retain copies already received.

While the app is active, it automatically adds credentials that the partner is already allowed to write to your account. Suggested credentials wait for you to accept them. Adding a credential does not automatically share it: the app shares it only under your current permissions. With ongoing sharing and all credentials selected for its category, the app shares new outcomes when it next synchronizes. If you share only selected credentials, select the new outcome before sharing it. Sharing stops when access expires or you stop it. One-time access does not enable ongoing sharing, and updates can wait until you reopen the app.

Choosing all credentials in a category includes credentials from any source in that category. Select individual credentials when you want to limit that access.

This experience appears when your app's tenant configuration and rollout flag enable referral invitations. Existing consent links and AI requests retain their existing flows.

```mermaid
flowchart TD
    A[Invitation in Alerts] --> B[View Details]
    A --> C[Accept & Connect]
    B --> C
    C --> D[Review data and receiving organizations]
    D --> E[Confirm permission]
    B --> F[Decline confirmation]
    A --> G[Dismiss alert]
    G --> H[Privacy & Data: Pending invitations]
    H --> B
    E --> I[Privacy & Data: Manage access]
```
