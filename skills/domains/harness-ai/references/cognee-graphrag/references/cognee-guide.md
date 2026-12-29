---
name: cognee
description: topoteretes/cognee (v1.6.8) — Local Mac On-Demand GraphRAG & AI Memory Engine (~/.cognee-venv + ~/.local/bin/cognee-cli, 0MB idle RAM; remember, recall, improve, forget, code_search) with 23 native sub-skills.
---

# Cognee (`topoteretes/cognee` v1.6.8) — Local Mac On-Demand GraphRAG & AI Memory Engine

> **Architecture Policy (Locked)**:
> 1. **Hermes = Strictly VPS-Only**: Local `~/.hermes` bloat (`11 GB`) and background daemons on Mac have been removed (`8.9 MB` config only) because Hermes runs on the VPS.
> 2. **Cognee = Installed Locally on Mac (`~/.cognee-venv`, On-Demand `0 MB` Idle RAM)**: Because the VPS is already loaded with Hermes, **Cognee `v1.6.8` is installed directly on the Mac** inside an isolated Python 3.12 virtualenv (`$HOME/.cognee-venv`) and linked to `$HOME/.local/bin/cognee` and `$HOME/.local/bin/cognee-cli`. It runs strictly on-demand when invoked (no background daemon, `0 MB` RAM when idle).

## 1. Local Mac Installation Coordinates
- **Virtualenv**: `$HOME/.cognee-venv` (Python `3.12.11`, `167` packages installed via `uv`)
- **CLI Binaries**:
  - `$HOME/.local/bin/cognee` (`cognee 1.6.8`)
  - `$HOME/.local/bin/cognee-cli` (`cognee 1.6.8`)
- **Embedded Local Stores (Zero Docker Required)**:
  - **Relational DB**: `SQLite`
  - **Vector Store**: `LanceDB 0.39.0` + `FastEmbed 0.9.1` (`ONNXRuntime 1.31.1` ARM64)
  - **Graph DB**: `LadybugDB 0.22.3` (`real_ladybug`, successor to KuzuDB)

## 2. Core v1.6.8 API & CLI Reference (Always Use v1.x Primitives)

### Python SDK (`~/.cognee-venv/bin/python`)
```python
import asyncio
import cognee

async def main():
    # 1. Remember (replaces legacy add + cognify)
    await cognee.remember("Architecture decision: Hermes runs on VPS, Cognee runs locally on Mac.", dataset_name="project_memory")

    # 2. Improve (session enrichment, ontology linking, graph refinement)
    await cognee.improve(dataset_name="project_memory")

    # 3. Recall (auto-routed GraphRAG + Vector query)
    results = await cognee.recall("Where does Cognee run and where does Hermes run?")
    print(results)

    # 4. Forget (GDPR / clean deletion of dataset or specific data_id)
    # await cognee.forget(dataset="project_memory")

asyncio.run(main())
```

### CLI (`~/.local/bin/cognee-cli`)
```bash
# Check version
~/.local/bin/cognee-cli --version

# Run bundled offline GraphRAG demo (zero API key needed)
~/.local/bin/cognee-cli demo

# Remember -> Recall -> Improve -> Forget via CLI
~/.local/bin/cognee-cli remember "Cognee v1.6.8 runs on Mac in ~/.cognee-venv" -d mac_kb
~/.local/bin/cognee-cli recall "Where is Cognee installed?" -d mac_kb
~/.local/bin/cognee-cli improve -d mac_kb
```

## 3. Absorbed 23 Native Sub-Skills (`skills/<name>/SKILL.md`)
All 23 official skills from `topoteretes/cognee/.agents/skills/` are stored locally in `skills/domains/harness-ai/references/cognee-graphrag/`:
1. `cognee-cli` — CLI reference (`remember`, `recall`, `improve`, `forget`, `serve`, `demo`, `config`).
2. `cognee-community` — Community adapters (Neo4j, Qdrant, FalkorDB, Milvus, Chroma, PGVector).
3. `cognee-custom-graph-models` — Custom Pydantic `DataPoint` & `index_fields` ontology modeling.
4. `cognee-custom-pipelines` — Custom `@task` and `run_custom_pipeline` DAGs.
5. `cognee-docker` — Docker Compose deployment reference.
6. `cognee-forget` — Dataset / node deletion and graph compaction.
7. `cognee-improve-sessions` — Multi-turn session memory & `cognee.improve()` feedback weight tuning.
8. `cognee-ingestion` — Multi-modal ingestion (`38+` formats, `dlt` SQL sources, web scraping).
9. `cognee-install` — Environment variable & provider configuration (`LLM_API_KEY`, Ollama, OpenAI, Anthropic, Gemini).
10. `cognee-integrations` — LangGraph, CrewAI, Claude Agent SDK, OpenAI Agents SDK, LlamaIndex.
11. `cognee-migrations` — Upgrading from `0.x` (`add`/`cognify`/`search`/`memify`) to `1.x` (`remember`/`recall`/`improve`/`forget`).
12. `cognee-performance` — Batch sizing, concurrency limits, caching, and LanceDB/Ladybug tuning.
13. `cognee-permissions` — Multi-tenant RBAC, principals, and dataset isolation.
14. `cognee-recall` — `SearchType` selection (`GRAPH_COMPLETION`, `RAG_COMPLETION`, `CHUNKS`, `TRIPLET_COMPLETION`, `CODING_RULES`).
15. `cognee-server` — FastAPI REST server & MCP server modes.
16. `company-brain-company-qa` — Cross-department enterprise Q&A GraphRAG pattern.
17. `company-brain-follow-up-agent` — Automated meeting follow-up & action-item extraction.
18. `docstring-author` — Automated Python docstring generation with AST context.
19. `docstring-critic` — Docstring accuracy & drift verification.
20. `google-workspace-memory` — Gmail, Drive, Docs, and Calendar ingestion into Cognee.
21. `multiagent-memory-setup` — Shared vs. private memory namespaces across multi-agent swarms.
22. `personalized-email` — Style-preserving email drafting backed by episodic graph memory.
23. `self-hosted-companion` — Local Ollama + Local Embeddings air-gapped setup.
