# Battle-Scar Card: Onboarding Discoverability & Cross-Platform Parity

- **Triggers**: onboarding, redeem ui, promo discovery, ios android parity, cross-platform, empty state, nhập mã, khác biệt ios android
- **Real Failure**: Team ships backend promo or core workflow, but iOS hides the action behind a nested settings sheet while Android surfaces it differently — driving 1-star *"where do I enter the code?"* or *"Android missing feature X"* tickets.
- **Constraints**:
  - Maintain a thin Platform Parity Matrix covering every user-visible entry point (Home CTA, Settings, Paywall, Deep Link) across iOS, Android, and Web before release.
  - Surface primary actions and promo/activation entry points cleanly within the core flow without violating store external-payment rules.
  - Verify empty, error, offline, and restored-purchase states explicitly on both platforms rather than copying Happy-Path assumptions from one OS.
- **Concrete Negative Test**: Run a UI/contract parity check ensuring both platform targets expose matching feature flags, deep-link handlers, and visible recovery copy when activation fails offline.
- **Freshness & Unknowns**: Platform UI guidelines and store review interpretations around external links or promo code entry vary by region and store release; check latest App Review / Play Policy notes at submission time.
