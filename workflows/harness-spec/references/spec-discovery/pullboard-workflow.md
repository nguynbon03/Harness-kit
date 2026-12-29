# Pullboard Lane Ownership & Verification Reference (`pullboard-dev/pullboard`)

1. **Lane Ownership (`--owns`)**: Every worker subagent claims an explicit file/directory lane (`pullboard lane add <lane> --owns "<glob>"`) so parallel agents never overwrite each other's files.
2. **Hunter != Verifier Separation**: The agent that implements a work item (`pullboard claim` -> `pullboard submit`) MUST NEVER verify its own work. An independent `reality-checker` runs `pullboard verify` with concrete test/CLI evidence.
