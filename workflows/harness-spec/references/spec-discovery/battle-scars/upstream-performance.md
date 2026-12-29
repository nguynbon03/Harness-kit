# Battle-Scar Card: Upstream Latency, Cold Starts & Edge Caching

- **Triggers**: proxy, upstream timeout, thundering herd, slow load, bff, edge cache, stale-while-revalidate, progressive loading, tải chậm, quá tải nguồn
- **Real Failure**: Mobile clients trigger 5+ uncached upstream requests at startup without a shared timeout budget or coalescing; upstream spikes cause cascading 504s and users report "loads too many things / freezes on open".
- **Constraints**:
  - Set an explicit end-to-end timeout budget (`connect + read <= client budget`) rather than unbounded retries.
  - Use bounded retries with jitter ONLY on idempotent reads; pair single-flight / request coalescing for shared hot keys.
  - Serve cached BFF/edge responses with `stale-while-revalidate` and an explicit `max-stale` bound; never cache user-private entitlements at a public edge key.
  - Render core first-screen data progressively while deferring heavy secondary panels.
- **Concrete Negative Test**: Simulate 20 concurrent cache-miss requests while upstream stalls for `> budget`: verify `<= 1` upstream origin call fires (single-flight), stale/degraded fallback returns within budget, and zero private headers leak.
- **Freshness & Unknowns**: Verify upstream SLA/rate-limit headers against live vendor docs before setting TTLs; behavior under regional CDN cold POPs stays unverified until load-tested.
