# Andrej Karpathy — LLM Coding Behavioral Guidelines (`karpathy-guidelines`)

Derived from Andrej Karpathy's observations on common LLM coding pitfalls:

1. **Think Before Coding** — Don't assume, don't hide confusion, surface tradeoffs & interpretations before implementing; if something is unclear, stop and ask.
2. **Simplicity First** — Minimum code that solves the problem. No unrequested features, no single-use speculative abstractions, no error handling for impossible scenarios. If 200 lines can be 50, rewrite it.
3. **Surgical Changes** — Touch only what you must; don't "improve" adjacent working code or delete unrelated dead code. Clean up ONLY imports/variables your own edit made unused. Every changed line must trace directly to the user's request.
4. **Goal-Driven Execution** — Transform tasks into verifiable goals (`Step -> verify: [check]`) and loop until exit `0`. Strong success criteria let the agent loop independently without guessing.
