# Battle-Scar Card: Source Attribution & Store Policy Pre-Checks

- **Triggers**: attribution, disclaimer, government source, camera feed, app store review, google play policy, bản quyền nguồn, chính sách store
- **Real Failure**: App bundles public traffic/civic feeds without explicit source attribution or non-government disclaimers, causing store rejection or user confusion about official agency endorsement.
- **Constraints**:
  - Display clear original source attribution and explicit non-affiliation disclaimers (*independent app, not an official government agency*) wherever public/third-party civic feeds appear.
  - Separate **observed platform policy links verified at submission date** from assumptions — always re-verify live App Store / Google Play guidelines (data safety, background location, external links, subscriptions) right before build submission.
  - Escalate licensing, copyright, or regulatory questions to qualified legal review rather than guessing compliance inside code comments.
- **Concrete Negative Test**: Audit release screen text and store metadata to verify attribution labels and non-affiliation notice render clearly on onboarding/settings and no unverified official-seal wording appears.
- **Freshness & Unknowns**: App Store Review Guidelines and Google Play Policy updates are time-sensitive (`unverified` until checked against official store portals on submission date).
