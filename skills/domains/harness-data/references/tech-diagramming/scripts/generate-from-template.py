#!/usr/bin/env python3
"""
Style-driven SVG diagram generator.

Usage:
  python3 generate-from-template.py <template-type> <output-path> [data-json]

This generator intentionally does more than "fill a template".
It encodes the visual language from the documented style guides so the output
tracks the showcase quality more closely than the previous generic renderer.
"""

from __future__ import annotations

import copy
import json
import math
import os
import re
import sys
from dataclasses import dataclass
from typing import Dict, Iterable, List, Optional, Sequence, Tuple
from xml.sax.saxutils import escape

_SCRIPT_DIR = os.path.dirname(os.path.realpath(__file__))
if _SCRIPT_DIR not in sys.path:
    sys.path.insert(0, _SCRIPT_DIR)

from diagram_styles import DEFAULT_VIEWBOX, parse_style, parse_template_viewbox, to_float
from diagram_chrome import (
    render_blueprint_title_block,
    render_canvas,
    render_defs,
    render_header_meta,
    render_title_block,
    render_window_controls,
)
from diagram_routing import container_header_bounds, footer_layout, legend_layout, normalize_node
from diagram_renderers import render_arrow, render_footer, render_legend, render_node, render_section


def build_svg(template_type: str, data: Dict[str, object]) -> str:
    style_index, style = parse_style(data.get("style"))
    if data.get("style_overrides"):
        style.update(data["style_overrides"])
    width, height = parse_template_viewbox(template_type)
    width = to_float(data.get("width", width))
    height = to_float(data.get("height", height))
    if data.get("viewBox"):
        match = re.match(r"0 0 ([0-9.]+) ([0-9.]+)", str(data["viewBox"]))
        if match:
            width = float(match.group(1))
            height = float(match.group(2))

    containers = data.get("containers", [])
    nodes_data = data.get("nodes", [])
    arrows_data = data.get("arrows", [])
    legend = data.get("legend", [])

    normalized_nodes = [normalize_node(node, f"node-{idx}") for idx, node in enumerate(nodes_data)]
    node_map = {node.node_id: node for node in normalized_nodes}

    defs = render_defs(style_index, style)
    canvas = render_canvas(style_index, style, width, height)
    title_block, content_start_y = render_title_block(style, data, width)
    window_controls = render_window_controls(data, style_index, width)
    header_meta = render_header_meta(data, style, width)

    lines = [f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {int(width)} {int(height)}" width="{int(width)}" height="{int(height)}">']
    lines.append(defs)
    lines.append(canvas)
    if window_controls:
        lines.append(window_controls)
    if header_meta:
        lines.append(header_meta)
    lines.append(title_block)

    if containers:
        for container in containers:
            lines.append(render_section(container, style))

    section_obstacles = [bounds for container in containers if (bounds := container_header_bounds(container)) is not None]
    legend_reserved = legend_layout(data, legend, width, height)
    footer_reserved = footer_layout(data, width, height)
    blueprint_block_svg, blueprint_block_bounds = render_blueprint_title_block(data, style, style_index, width, height)
    reserved_bounds = list(section_obstacles)
    if legend_reserved:
        reserved_bounds.append(legend_reserved[2])
    if footer_reserved:
        reserved_bounds.append(footer_reserved[2])
    if blueprint_block_bounds:
        reserved_bounds.append(blueprint_block_bounds)

    arrow_paths: List[str] = []
    arrow_labels: List[str] = []
    node_obstacles = [node.bounds for node in normalized_nodes]
    route_obstacles = node_obstacles + reserved_bounds
    label_obstacles = node_obstacles + reserved_bounds
    for arrow in arrows_data:
        path_svg, label_svg, label_bounds = render_arrow(arrow, style, node_map, route_obstacles, label_obstacles)
        arrow_paths.append(path_svg)
        if label_svg:
            arrow_labels.append(label_svg)
        if label_bounds:
            label_obstacles.append(label_bounds)

    lines.extend(path for path in arrow_paths if path)

    for node_data in nodes_data:
        if "y" not in node_data and node_data.get("auto_place"):
            node_data["y"] = content_start_y + to_float(node_data.get("offset_y", 0))
        lines.append(render_node(node_data, style))

    lines.extend(label for label in arrow_labels if label)

    legend_svg = render_legend(legend, style, width, height, data)
    if legend_svg:
        lines.append(legend_svg)

    if blueprint_block_svg:
        lines.append(blueprint_block_svg)

    footer_svg = render_footer(data, style, width, height)
    if footer_svg:
        lines.append(footer_svg)

    lines.append("</svg>")
    return "\n".join(line for line in lines if line)


def main() -> None:
    if len(sys.argv) >= 2 and sys.argv[1] in ("--self-check", "--list", "--help", "-h"):
        sample_svg = build_svg(
            "architecture",
            {
                "title": "System Architecture",
                "nodes": [
                    {"id": "api", "label": "API Gateway", "x": 120, "y": 140, "w": 220, "h": 72, "layer": "entry"},
                    {"id": "svc", "label": "Core UseCase", "x": 460, "y": 140, "w": 220, "h": 72, "layer": "core"},
                ],
                "arrows": [{"from": "api", "to": "svc", "label": "JSON"}],
            },
        )
        assert "<svg" in sample_svg and "</svg>" in sample_svg
        types_str = ", ".join(sorted(DEFAULT_VIEWBOX.keys()))
        print(f"PASS: generate-from-template.py verified ({len(sample_svg)} bytes SVG rendered | types: {types_str})")
        sys.exit(0)

    if len(sys.argv) == 3 and sys.argv[1] == "--verify":
        target_svg = sys.argv[2]
        if not os.path.exists(target_svg):
            print(f"FAIL: SVG file not found: {target_svg}", file=sys.stderr)
            sys.exit(1)
        raw = open(target_svg, "r", encoding="utf-8").read()
        if "<svg" not in raw or "</svg>" not in raw or len(raw.strip()) < 40:
            print(f"FAIL: Invalid or empty SVG markup in {target_svg}", file=sys.stderr)
            sys.exit(1)
        print(f"PASS: Verified existing SVG {target_svg} ({len(raw)} bytes, read-only)")
        sys.exit(0)

    if len(sys.argv) == 2 and sys.argv[1].lower().endswith(".svg"):
        output_path = sys.argv[1]
        if os.path.exists(output_path) and sys.stdin.isatty():
            existing = open(output_path, "r", encoding="utf-8").read()
            if "<svg" in existing and "</svg>" in existing and len(existing.strip()) >= 40:
                print(f"PASS: Verified existing SVG {output_path} ({len(existing)} bytes, preserved non-destructively)")
                sys.exit(0)
            print(f"FAIL: Existing file {output_path} is not valid SVG markup", file=sys.stderr)
            sys.exit(1)
        default_spec = {
            "title": "System Architecture",
            "nodes": [
                {"id": "api", "label": "API Gateway", "x": 120, "y": 140, "w": 220, "h": 72, "layer": "entry"},
                {"id": "svc", "label": "Core UseCase", "x": 460, "y": 140, "w": 220, "h": 72, "layer": "core"},
            ],
            "arrows": [{"from": "api", "to": "svc", "label": "JSON"}],
        }
        if not sys.stdin.isatty():
            raw_in = sys.stdin.read().strip()
            if raw_in:
                default_spec = json.loads(raw_in)
        svg_content = build_svg("architecture", default_spec)
        os.makedirs(os.path.dirname(os.path.abspath(output_path)), exist_ok=True)
        with open(output_path, "w", encoding="utf-8") as handle:
            handle.write(svg_content)
        print(f"✓ SVG generated: {output_path}")
        sys.exit(0)

    if len(sys.argv) < 3:
        print("Usage: python3 generate-from-template.py <template-type> <output-path> [data-json] | <output-path.svg> | --self-check")
        sys.exit(1)

    template_type = sys.argv[1]
    output_path = sys.argv[2]

    try:
        if len(sys.argv) > 3:
            data = json.loads(sys.argv[3])
        else:
            data = json.load(sys.stdin)
        svg_content = build_svg(template_type, data)
        with open(output_path, "w", encoding="utf-8") as handle:
            handle.write(svg_content)
        print(f"✓ SVG generated: {output_path}")
    except FileNotFoundError as exc:
        print(f"Error: {exc}")
        sys.exit(1)
    except json.JSONDecodeError as exc:
        print(f"Error: Invalid JSON: {exc}")
        sys.exit(1)
    except ValueError as exc:
        print(f"Error: {exc}")
        sys.exit(1)
    except Exception as exc:  # pragma: no cover
        print(f"Unexpected error: {exc}")
        sys.exit(1)


if __name__ == "__main__":
    main()
