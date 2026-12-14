# YetiPure 3-Minute Demo Recording Guide

## Recording setup

- Open the production app at [YetiPure](https://samuelcampozano.github.io/THE-YETI-app/) in a clean browser window.
- Use the [guided tour](https://samuelcampozano.github.io/THE-YETI-app/?tour=1) only if you need an on-screen prompt; dismiss it before recording the main flow.
- Set the browser to 1440 × 900 or 1280 × 800. Keep the cursor clear of text and pause briefly after each click so animations finish.
- Do not show account email addresses, wallet recovery material, or browser developer tools.
- Test the proof modal, ledger and export buttons before recording. Walrus and Sui use Testnet, so mention that the public network artifacts may expire or be reset.

## Timed shot list

| Time | Screen and action | Short narration |
| --- | --- | --- |
| 0:00–0:25 | Start at the live feed. Show the act count and switch ES to EN. | “YetiPure makes everyday care for Manta visible. People can browse the community feed in four languages.” |
| 0:25–0:55 | Open the coast map, tap a populated neighborhood, clear the filter, then point to the mission totals. | “The map connects each act to a neighborhood, and the mission strip summarizes the kinds of care people contribute.” |
| 0:55–1:40 | Open a card's proof details. Run **Verify Cryptographic Proof** and show all three results; open the Walrus and Suiscan links if time permits. | “The browser fetches the archived proof, recomputes its SHA-256 fingerprint, and checks the successful Sui transaction and emitted event.” |
| 1:40–2:20 | Open the On-Chain Ledger, show the live counters, switch to Open Impact Data, and download CSV or JSON. | “The ledger reads Testnet through GraphQL. The public dataset can be inspected or reused as a CSV or JSON export.” |
| 2:20–3:00 | Briefly show wallet linking and the YetiBadge in the profile, then return to the feed. | “Wallet linking checks address aliases on-network. YetiPure brings local actions, verifiable records, and the community together.” |

## Final preflight

- Confirm the feed shows ten Manta posts and the ledger reports ten anchored proofs.
- Open one post's proof modal and wait for the verifier receipt to finish before capturing it.
- Make sure the public dataset download starts and the file contains proof, Walrus, and Sui identifiers.
- Close wallet prompts before the final shot; do not submit a transaction while recording unless you intend to use Testnet gas.
- Keep the final frame on the live feed with the [guided tour link](https://samuelcampozano.github.io/THE-YETI-app/?tour=1) available in the description.
