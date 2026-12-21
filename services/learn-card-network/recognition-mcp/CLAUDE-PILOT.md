# Recognition in Claude

Claude uses the same disposable pilot, tools, and review cards as the [ChatGPT pilot](./CHATGPT-PILOT.md). This page covers the steps that differ. Custom connectors are called from Anthropic's servers, so Claude needs a public HTTPS address even when you use the desktop app.

## Connect

1. Start the HTTPS tunnel and the fixture as described in [Start the pilot](./CHATGPT-PILOT.md#start-the-pilot). The fixture runs for up to an hour and stops as soon as the first badge is claimed. Do not use a Cloudflare quick tunnel (`trycloudflare.com`): Cloudflare blocks Claude's requests there.
2. In Claude, open **Customize → Connectors** and add a custom connector. On Team and Enterprise plans, an owner or an authorized admin adds it in the organization settings first.
3. Enter the tunnel origin with its trailing slash, such as `https://pilot.example.com/`. If Claude asks how to register, choose automatic registration (DCR).
4. Choose **Connect**, then enter the test organization code from `private-session.json`.

A new tunnel address needs a new connector. Remove the old one first.

## Run the demo

1. Start a new chat with the connector enabled. Paste a synthetic rubric with L3, L4, and L5 criteria and ask “Make a badge for each level in this rubric and show me the L4 design.”
2. After reviewing the designs, say “Looks good. Make those three badges available to award.” Claude can save and publish the approved designs using their IDs in the background.
3. Enroll the published L4 badge through `published-l4.json`, as in the [ChatGPT pilot](./CHATGPT-PILOT.md#run-the-demo). Then remove the connector from Claude and add it again with the same address. The first connection can only author badges, and disconnecting and reconnecting it keeps that access. Adding it again gives Claude access to nominations.
4. Ask Claude “Show me the Friday badge nominations” and supply the batch ID from `friday-batch.json` so the pilot can open the right review card. Select the nomination and choose **Review selected in LearnCard**. Claude may ask you to confirm the link.
5. Sign in as the test reviewer, check the evidence, and choose **Connect to chat**. Return to the card and choose **Approve selected**.
6. Open `/pilot/notifications/recipient` on the tunnel origin and claim the badge as the recipient.

Afterwards, stop the tunnel and remove the connector.

## If something looks wrong

- **The connector will not connect.** Check that the address matches `LEARNCARD_RECOGNITION_PILOT_URL` exactly, including the trailing slash.
- **Sign-in works, then Claude cannot finish connecting.** Open `requests.log` in the pilot directory. If nothing follows a successful `/token` request, the tunnel may be blocking Claude. Send a request to the tunnel with `curl -A Claude-User`. A `403` confirms it.
- **Claude answers in text without a card.** Ask it to call the tool by name. Cards belong to `preview_recognition_template`, `prepare_recognition_batch`, and `get_recognition_batch_status`.
- **A nomination tool reports missing access.** After enrolling the L4 badge, remove the connector and add it again. Disconnecting and reconnecting is not enough.
- **The card shows an old version.** Start a new chat after adding the connector again.
