# `polars` — Operational Manual & Folder Guide (Hướng Dẫn Vận Hành & Cấu Trúc Thư Mục)

> **Bilingual Summary (Tóm tắt song ngữ)**:
> - **EN**: High-performance DataFrame library for Python ETL, analytics, and pandas migration. It supports expression-based data manipulation with lazy query optimization, parallel execution, streaming out-of-core processing, Arrow interoperability, and optional GPU execution.
> - **VI**: Module kỹ năng `polars` thuộc hệ sinh thái **16-Repo Meta Arsenal** (Academic research, PRISMA literature reviews, BibTeX citation verification & Polars/statistical EDA). Tài liệu này hướng dẫn chi tiết cơ chế hoạt động, cấu trúc toàn bộ file trong thư mục `polars/`, cách gọi CLI/Script thực tế và quy trình vận hành chuẩn.

---

## 1. Overview & Purpose (Tổng quan & Cơ chế hoạt động)

- **Skill Identifier (Tên gọi)**: `db-polars-analytics` (`$HOME/.mykit/skills/db-polars-analytics`)
- **Source Repository (Nguồn gốc)**: K-Dense Scientific Agent Skills (`K-Dense-AI/claude-scientific-skills`) — vendored in `references/polars/SKILL.md`
- **Core Role (Vai trò cốt lõi)**: High-performance DataFrame library for Python ETL, analytics, and pandas migration. It supports expression-based data manipulation with lazy query optimization, parallel execution, streaming out-of-core processing, Arrow interoperability, and optional GPU execution.
- **Primary Spec (`SKILL.md`)**: `437 lines` (`12.8 KB`)

### Detailed Description (Mô tả chi tiết)

Polars is a columnar DataFrame library for Python and Rust with Arrow interoperability. Work with Polars' expression-based API, lazy evaluation framework, and high-performance data manipulation capabilities for efficient data processing, pandas migration, and data pipeline optimization.

Reviewed against the official stable documentation and native Polars 1.44.2. Local regression tests cover the corrected APIs and scientific failure cases; cloud, GPU, BigQuery, and remote database recipes are illustrative and require provider setup. Fragments using undefined columns, paths, or `...` require adaptation to the dataset.

Install the current stable Polars release verified during this refresh:

---

## 2. Folder Structure & Files (Cấu trúc toàn bộ thư mục)

```text
polars/
├── README.md (5.9 KB)
├── SKILL.md (12.8 KB)
  ├── references/best_practices.md (15.2 KB)
  ├── references/core_concepts.md (9.1 KB)
  ├── references/io_guide.md (15.5 KB)
  ├── references/operations.md (13.7 KB)
  ├── references/pandas_migration.md (13.5 KB)
  ├── references/review.md (5.1 KB)
  ├── references/transformations.md (14.1 KB)
```

| File / Relative Path | Size | Purpose (Công dụng chi tiết) |
|---|---|---|
| `README.md` | 5.9 KB | Operational manual & folder guide (Hướng dẫn vận hành & cấu trúc thư mục) |
| `SKILL.md` | 12.8 KB | Primary skill definition, activation rules & execution workflow (Tài liệu định nghĩa skill chính) |
| `references/best_practices.md` | 15.2 KB | Polars Best Practices and Performance Guide (Deep-dive reference playbooks, schemas & domain guides loaded on demand) |
| `references/core_concepts.md` | 9.1 KB | Polars Core Concepts (Deep-dive reference playbooks, schemas & domain guides loaded on demand) |
| `references/io_guide.md` | 15.5 KB | Polars Data I/O Guide (Deep-dive reference playbooks, schemas & domain guides loaded on demand) |
| `references/operations.md` | 13.7 KB | Polars Operations Reference (Deep-dive reference playbooks, schemas & domain guides loaded on demand) |
| `references/pandas_migration.md` | 13.5 KB | Pandas to Polars Migration Guide (Deep-dive reference playbooks, schemas & domain guides loaded on demand) |
| `references/review.md` | 5.1 KB | Polars review and execution scope (Deep-dive reference playbooks, schemas & domain guides loaded on demand) |
| `references/transformations.md` | 14.1 KB | Polars Data Transformations (Deep-dive reference playbooks, schemas & domain guides loaded on demand) |

---

## 3. How to Run — CLI Tools, Scripts & Commands (Cách chạy thực tế)

### 3.1 Skill Activation (Kích hoạt trong Antigravity / ClaudeKit)

```bash
# Inspect the modular skill spec directly:
cat "$HOME/.mykit/skills/db-polars-analytics/SKILL.md"
```

### 3.4 Extracted Command Examples from `SKILL.md` (Ví dụ lệnh thực tế)

```bash
uv pip install "polars==1.44.2"
```

```bash
uv pip install "polars[excel,database,fsspec,pandas,numpy]==1.44.2"
```

```python
import polars as pl

# Create DataFrame
df = pl.DataFrame({
    "name": ["Alice", "Bob", "Charlie"],
    "age": [25, 30, 35],
    "city": ["NY", "LA", "SF"]
})

# Select columns
df.select("name", "age")

# Filter rows
df.filter(pl.col("age") > 25)

# Add computed columns
df.with_columns(
    age_plus_10=pl.col("age") + 10
)
```

---

## 4. Workflow & Best Practices (Quy trình vận hành chuẩn)

### 4.1 Execution Outline from `SKILL.md` (Các bước quy trình chuẩn)

- **Polars**
  - **Overview**
  - **Quick Start**
    - **Installation and Basic Usage**
  - **Core Concepts**
    - **Expressions**
    - **Lazy vs Eager Evaluation**
  - **Common Operations**
    - **Select**
    - **Filter**
    - **With Columns**
    - **Group By and Aggregations**
  - **Aggregations and Window Functions**
    - **Aggregation Functions**
    - **Window Functions with `over()`**
  - **Data I/O**
    - **Supported Formats**
    - **Common I/O Operations**
  - **Transformations**
    - **Joins**

### 4.2 Key Operational Rules & Guardrails (Nguyên tắc thực thi cốt lõi)

- Use `pl.col("column_name")` to reference columns
- Chain methods to build complex transformations
- Expressions are lazy and only execute within contexts (select, with_columns, filter, group_by)
- Working with large datasets
- Complex query pipelines
- When only some columns/rows are needed
- Performance is critical
- Automatic query optimization
- Predicate pushdown
- Projection pushdown
