---
name: harness:ai
description: Use when building MCP servers, CodeMode MCP, Context Engineering, AI Multimodal, Google ADK, Cognee GraphRAG, Autoresearch, Graphify AST, or Repomix (AI, MCP, agent, RAG, graphify).
user-invocable: true
argument-hint: "<MCP server, AI agent, RAG, or autoresearch task>"
---

# `/harness:ai` — AI Agents, MCP Servers, GraphRAG & Autoresearch

Invoke for building MCP servers, optimizing context engineering, GraphRAG memory, multimodal AI, AST code graphs, or autonomous research loops.

## Verbatim Sub-Skills & Playbooks
- **MCP Servers & CodeMode**: [`references/mcp-builder/SKILL.md`](references/mcp-builder/SKILL.md) | [`references/use-mcp/SKILL.md`](references/use-mcp/SKILL.md) | [`references/codemode-mcp/SKILL.md`](references/codemode-mcp/SKILL.md)
- **Context, Reasoning & Agents**: [`references/context-engineering/SKILL.md`](references/context-engineering/SKILL.md) | [`references/sequential-thinking/SKILL.md`](references/sequential-thinking/SKILL.md) | [`references/google-adk-python/SKILL.md`](references/google-adk-python/SKILL.md) | [`references/agentize/SKILL.md`](references/agentize/SKILL.md) | [`references/llms/SKILL.md`](references/llms/SKILL.md)
- **Multimodal & GraphRAG**: [`references/ai-multimodal/SKILL.md`](references/ai-multimodal/SKILL.md) | [`references/ai-artist/SKILL.md`](references/ai-artist/SKILL.md) | [`references/cognee-graphrag/SKILL.md`](references/cognee-graphrag/SKILL.md)
- **Autoresearch & Codebase Graphs**: [`references/autoresearch/program.md`](references/autoresearch/program.md) | [`references/ck-autoresearch/SKILL.md`](references/ck-autoresearch/SKILL.md) | [`references/ck-graphify/SKILL.md`](references/ck-graphify/SKILL.md) | [`references/repomix/SKILL.md`](references/repomix/SKILL.md) | [`references/gkg/SKILL.md`](references/gkg/SKILL.md) | `gitnexus` CLI (`gitnexus analyze` call-graph & impact tracing)
- **Prompt Compression, Evals & LLM Pipelines (`oh-my-pi`, `harness2`, `affaan-m/ECC`)**: `skills/core/writing-for-agents/references/omp-prompt-engineering/` | `workflows/harness-retro/references/harness2-refinement.md` | [`references/ecc-ai/eval-harness/SKILL.md`](references/ecc-ai/eval-harness/SKILL.md) | [`references/ecc-ai/prompt-caching-strategy/SKILL.md`](references/ecc-ai/prompt-caching-strategy/SKILL.md) | [`references/ecc-ai/iterative-retrieval/SKILL.md`](references/ecc-ai/iterative-retrieval/SKILL.md) | [`references/ecc-ai/agent-architecture-audit/SKILL.md`](references/ecc-ai/agent-architecture-audit/SKILL.md) | `references/ecc-ai/{cost-aware-llm-pipeline,regex-vs-llm-structured-text,recursive-decision-ledger,pytorch-patterns}/SKILL.md` | [`references/ecc-ai/rag-pipeline-reviewer.md`](references/ecc-ai/rag-pipeline-reviewer.md) | [`references/ecc-ai/mle-reviewer.md`](references/ecc-ai/mle-reviewer.md)
- **Executable Scripts & Gates**: `references/codemode-mcp/scripts/{codemode-mcp-gate,vault-exec}.mjs`, `references/cognee-graphrag/scripts/cognee-check.mjs`, `references/context-engineering/scripts/{context_analyzer,compression_evaluator}.py`, `references/llms/scripts/generate-llms-txt.py`, `references/repomix/scripts/repomix_batch.py`, `references/ai-artist/scripts/{search,generate}.py`

## Done means
- Dispatch right specialist (`backend-architect`/`researcher`/`media-producer`), run matching gates/scripts, and verify deterministic `exit 0`.
