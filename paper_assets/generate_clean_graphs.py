#!/usr/bin/env python3
"""
Generate 17 clean, standalone, clutter-free raw graphs (SVG + 1800px PNG)
directly from verified C++20 simulation data (sim_data.json).
"""

import json
import math
import os
import subprocess
from html import escape

DATA_PATH = "/home/opc/math4025/math4025-connectome-work/paper_assets/sim_data.json"
OUT_DIRS = [
    "/home/opc/math4025/math4025-connectome-work/paper_assets/graphs",
    "/home/opc/.gemini/antigravity-cli/brain/724574c2-81bc-4f32-9e0b-13cd719b21f8/graphs",
]

FONT_SANS = "DejaVu Sans, Cantarell, sans-serif"
FONT_MONO = "Source Code Pro, DejaVu Sans Mono, monospace"

WHITE = "#FFFFFF"
AXIS = "#334155"
GRID = "#E2E8F0"
TEXT_DARK = "#0F172A"
TEXT_MID = "#475569"

BLUE = "#2563EB"
CYAN = "#0891B2"
TEAL = "#0D9488"
EMERALD = "#059669"
CRIMSON = "#E11D48"
AMBER = "#D97706"
VIOLET = "#7C3AED"
SLATE = "#64748B"


def render_svg(svg_content: str, name: str):
    for out_dir in OUT_DIRS:
        os.makedirs(out_dir, exist_ok=True)
        svg_path = os.path.join(out_dir, f"{name}.svg")
        png_path = os.path.join(out_dir, f"{name}.png")
        with open(svg_path, "w", encoding="utf-8") as f:
            f.write(svg_content)
        subprocess.run(
            ["rsvg-convert", "-w", "1800", "-o", png_path, svg_path],
            check=True,
        )
    print(f"Rendered {name}.png")


def begin_svg(w: int, h: int, title: str = "") -> list[str]:
    parts = [
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" width="{w}" height="{h}">',
        f'<rect width="{w}" height="{h}" fill="{WHITE}"/>',
    ]
    if title:
        parts.append(
            f'<text x="{w/2:.1f}" y="30" text-anchor="middle" font-family="{FONT_SANS}" '
            f'font-size="16" font-weight="700" fill="{TEXT_DARK}">{escape(title)}</text>'
        )
    return parts


def map_x(val, vmin, vmax, x0, x1):
    if abs(vmax - vmin) < 1e-12:
        return 0.5 * (x0 + x1)
    return x0 + ((val - vmin) / (vmax - vmin)) * (x1 - x0)


def map_y(val, vmin, vmax, y_bottom, y_top):
    if abs(vmax - vmin) < 1e-12:
        return 0.5 * (y_bottom + y_top)
    return y_bottom - ((val - vmin) / (vmax - vmin)) * (y_bottom - y_top)


def polyline_d(xs, ys):
    return " ".join(f"{'M' if i == 0 else 'L'} {x:.2f} {y:.2f}" for i, (x, y) in enumerate(zip(xs, ys)))


def lerp_color(c1, c2, t):
    t = max(0.0, min(1.0, t))
    r = round(c1[0] + (c2[0] - c1[0]) * t)
    g = round(c1[1] + (c2[1] - c1[1]) * t)
    b = round(c1[2] + (c2[2] - c1[2]) * t)
    return f"rgb({r},{g},{b})"


def nice_ticks(vmin: float, vmax: float, target: int = 5):
    span = max(1e-6, vmax - vmin)
    raw_step = span / max(2, target)
    mag = 10.0 ** math.floor(math.log10(raw_step))
    norm = raw_step / mag
    if norm <= 1.2:
        step = 1.0 * mag
    elif norm <= 2.2:
        step = 2.0 * mag
    elif norm <= 5.5:
        step = 5.0 * mag
    else:
        step = 10.0 * mag

    start = math.ceil((vmin - 1e-9) / step) * step
    ticks = []
    cur = start
    while cur <= vmax + 1e-9:
        ticks.append(round(cur, 6))
        cur += step
    if not ticks:
        ticks = [round(vmin, 2), round(vmax, 2)]
    return ticks


def draw_axes_box(
    parts, x0, y0, x1, y1, xlabel="", ylabel="", xticks=None, yticks=None,
    xmin=0, xmax=1, ymin=0, ymax=1, yfmt=str, xfmt=str, zero_line=False
):
    if yticks:
        for yv in yticks:
            yy = map_y(yv, ymin, ymax, y1, y0)
            parts.append(f'<line x1="{x0}" y1="{yy:.1f}" x2="{x1}" y2="{yy:.1f}" stroke="{GRID}" stroke-width="1"/>')
            parts.append(f'<line x1="{x0-4}" y1="{yy:.1f}" x2="{x0}" y2="{yy:.1f}" stroke="{AXIS}" stroke-width="1.2"/>')
            parts.append(f'<text x="{x0-8}" y="{yy+4:.1f}" text-anchor="end" font-family="{FONT_MONO}" font-size="11" fill="{TEXT_MID}">{escape(yfmt(yv))}</text>')
    if zero_line and ymin < 0 < ymax:
        zy = map_y(0.0, ymin, ymax, y1, y0)
        parts.append(f'<line x1="{x0}" y1="{zy:.1f}" x2="{x1}" y2="{zy:.1f}" stroke="{SLATE}" stroke-width="1.2" stroke-dasharray="3 3"/>')
    if xticks:
        for xv in xticks:
            xx = map_x(xv, xmin, xmax, x0, x1)
            parts.append(f'<line x1="{xx:.1f}" y1="{y0}" x2="{xx:.1f}" y2="{y1}" stroke="{GRID}" stroke-width="1"/>')
            parts.append(f'<line x1="{xx:.1f}" y1="{y1}" x2="{xx:.1f}" y2="{y1+4}" stroke="{AXIS}" stroke-width="1.2"/>')
            parts.append(f'<text x="{xx:.1f}" y="{y1+18}" text-anchor="middle" font-family="{FONT_MONO}" font-size="11" fill="{TEXT_MID}">{escape(xfmt(xv))}</text>')

    parts.append(f'<rect x="{x0}" y="{y0}" width="{x1-x0}" height="{y1-y0}" fill="none" stroke="{AXIS}" stroke-width="1.4"/>')
    if xlabel:
        parts.append(f'<text x="{(x0+x1)/2:.1f}" y="{y1+40}" text-anchor="middle" font-family="{FONT_SANS}" font-size="13" font-weight="600" fill="{TEXT_DARK}">{escape(xlabel)}</text>')
    if ylabel:
        parts.append(f'<text x="22" y="{(y0+y1)/2:.1f}" transform="rotate(-90 22 {(y0+y1)/2:.1f})" text-anchor="middle" font-family="{FONT_SANS}" font-size="13" font-weight="600" fill="{TEXT_DARK}">{escape(ylabel)}</text>')


# 1. 4-Neuron Circuit Diagram
def graph_01(data):
    W, H = 700, 540
    parts = begin_svg(W, H, "4-Neuron Cortical Relay & Inhibitory Gate")
    ep0 = data["exp1_4neuron"]["epochs"][0]
    traces = data["exp1_4neuron"]["traces"]

    node_pos = {1: (145, 270), 2: (350, 120), 3: (350, 425), 4: (555, 270)}
    node_roles = {1: ("#1 Exc", BLUE), 2: ("#2 Exc", BLUE), 3: ("#3 Inh", CRIMSON), 4: ("#4 Exc", TEAL)}

    edge_map = {(es["source_id"], es["target_id"]): es for es in ep0["edge_stats"]}
    topo_map = {(e["source"], e["target"]): e for e in ep0["edges_topology"]}
    edge_specs = [
        (1, 2, (205, 165), (165, 148)),
        (2, 4, (495, 165), (535, 148)),
        (2, 3, (305, 270), (350, 214)),
        (3, 4, (495, 375), (535, 392)),
        (1, 4, (350, 315), (350, 336)),
    ]

    for src, dst, ctrl, lbl_pt in edge_specs:
        x1, y1 = node_pos[src]
        x2, y2 = node_pos[dst]
        qx, qy = ctrl
        es = edge_map[(src, dst)]
        tp = topo_map[(src, dst)]
        is_inh = (src == 3)
        col = CRIMSON if is_inh else (EMERALD if es["hebbian_correlation"] >= 0.5 else BLUE)
        parts.append(f'<path d="M {x1} {y1} Q {qx} {qy} {x2} {y2}" fill="none" stroke="{col}" stroke-width="3"/>')

        t = 0.77
        px = (1 - t)**2 * x1 + 2 * (1 - t) * t * qx + t**2 * x2
        py = (1 - t)**2 * y1 + 2 * (1 - t) * t * qy + t**2 * y2
        tx = 2 * (1 - t) * (qx - x1) + 2 * t * (x2 - qx)
        ty = 2 * (1 - t) * (qy - y1) + 2 * t * (y2 - qy)
        ang = math.degrees(math.atan2(ty, tx))
        if is_inh:
            parts.append(f'<g transform="translate({px:.1f},{py:.1f}) rotate({ang:.1f})"><rect x="-2" y="-11" width="4.5" height="22" rx="1" fill="{CRIMSON}"/></g>')
        else:
            parts.append(f'<g transform="translate({px:.1f},{py:.1f}) rotate({ang:.1f})"><polygon points="9,0 -8,-7 -5,0 -8,7" fill="{col}"/></g>')

        lx, ly = lbl_pt
        txt = f"{src}{'⊣' if is_inh else '→'}{dst}  w={tp['weight']:.0f}pA  τ={tp['delay_ms']:.2f}ms"
        parts.append(f'<rect x="{lx-84:.1f}" y="{ly-12:.1f}" width="168" height="22" rx="4" fill="{WHITE}" stroke="{col}" stroke-width="1.2"/>')
        parts.append(f'<text x="{lx:.1f}" y="{ly+3:.1f}" text-anchor="middle" font-family="{FONT_MONO}" font-size="10" font-weight="600" fill="{TEXT_DARK}">{escape(txt)}</text>')

    # Stimulus arrow into #1
    sx, sy = node_pos[1]
    parts.append(f'<line x1="{sx}" y1="{sy+74}" x2="{sx}" y2="{sy+38}" stroke="{AMBER}" stroke-width="3"/>')
    parts.append(f'<polygon points="{sx},{sy+33} {sx-6},{sy+45} {sx+6},{sy+45}" fill="{AMBER}"/>')
    parts.append(f'<text x="{sx}" y="{sy+90}" text-anchor="middle" font-family="{FONT_MONO}" font-size="11" font-weight="700" fill="{AMBER}">I_ext: 32 pA, 50 Hz</text>')

    for nid, (nx, ny) in node_pos.items():
        lbl, col = node_roles[nid]
        parts.append(f'<circle cx="{nx}" cy="{ny}" r="30" fill="{col}"/>')
        parts.append(f'<text x="{nx}" y="{ny-1}" text-anchor="middle" font-family="{FONT_SANS}" font-size="13.5" font-weight="700" fill="{WHITE}">{escape(lbl)}</text>')
        parts.append(f'<text x="{nx}" y="{ny+14}" text-anchor="middle" font-family="{FONT_MONO}" font-size="9.5" fill="#E2E8F0">{traces["neurons"][nid-1]["spike_count"]} spk</text>')

    parts.append('</svg>')
    render_svg("\n".join(parts), "graph_01_4neuron_circuit")


# 2. 4-Neuron Voltage & Goldman Traces
def graph_02(data):
    W, H = 760, 600
    parts = begin_svg(W, H, "4-Neuron Membrane Potential v(t) & Goldman E_rest(t)")
    traces = data["exp1_4neuron"]["traces"]
    times = traces["times_ms"]
    t_max = round(times[-1])
    colors = {1: BLUE, 2: BLUE, 3: CRIMSON, 4: TEAL}

    px0, px1 = 76, W - 26
    sub_h = 104
    gap = 18
    for idx, n in enumerate(traces["neurons"]):
        sy0 = 54 + idx * (sub_h + gap)
        sy1 = sy0 + sub_h
        col = colors[n["id"]]
        for gv in [-70, -30, 0, 30]:
            gy = map_y(gv, -86, 54, sy1, sy0)
            parts.append(f'<line x1="{px0}" y1="{gy:.1f}" x2="{px1}" y2="{gy:.1f}" stroke="{GRID}" stroke-width="1"/>')
            parts.append(f'<text x="{px0-8}" y="{gy+3.5:.1f}" text-anchor="end" font-family="{FONT_MONO}" font-size="9.5" fill="{TEXT_MID}">{gv}</text>')
        parts.append(f'<rect x="{px0}" y="{sy0}" width="{px1-px0}" height="{sub_h}" fill="none" stroke="{AXIS}" stroke-width="1.2"/>')

        xs = [map_x(t, 0, t_max, px0, px1) for t in times]
        g_ys = [map_y(g, -86, 54, sy1, sy0) for g in n["goldman_mv"]]
        v_ys = [map_y(v, -86, 54, sy1, sy0) for v in n["voltages_mv"]]
        parts.append(f'<path d="{polyline_d(xs, g_ys)}" fill="none" stroke="{VIOLET}" stroke-width="1.3" stroke-dasharray="4 3"/>')
        parts.append(f'<path d="{polyline_d(xs, v_ys)}" fill="none" stroke="{col}" stroke-width="1.8"/>')

        parts.append(f'<rect x="{px0+6}" y="{sy0+4}" width="180" height="16" fill="{WHITE}" fill-opacity="0.9"/>')
        parts.append(f'<text x="{px0+10}" y="{sy0+15}" font-family="{FONT_SANS}" font-size="11" font-weight="700" fill="{col}">Neuron #{n["id"]} ({n["type"]}, {n["spike_count"]} spk)</text>')

        if idx == 3:
            for xt in [0, 40, 80, 120, 160]:
                xx = map_x(xt, 0, t_max, px0, px1)
                parts.append(f'<text x="{xx:.1f}" y="{sy1+17}" text-anchor="middle" font-family="{FONT_MONO}" font-size="11" fill="{TEXT_MID}">{xt}</text>')
            parts.append(f'<text x="{(px0+px1)/2:.1f}" y="{sy1+40}" text-anchor="middle" font-family="{FONT_SANS}" font-size="13" font-weight="600" fill="{TEXT_DARK}">Time t (ms)</text>')

    parts.append(f'<text x="22" y="305" transform="rotate(-90 22 305)" text-anchor="middle" font-family="{FONT_SANS}" font-size="13" font-weight="600" fill="{TEXT_DARK}">Membrane Potential (mV)</text>')
    parts.append(f'<line x1="{px1-240}" y1="45" x2="{px1-215}" y2="45" stroke="{BLUE}" stroke-width="2"/>')
    parts.append(f'<text x="{px1-210}" y="49" font-family="{FONT_SANS}" font-size="10.5" fill="{TEXT_DARK}">v(t)</text>')
    parts.append(f'<line x1="{px1-165}" y1="45" x2="{px1-140}" y2="45" stroke="{VIOLET}" stroke-width="1.6" stroke-dasharray="4 3"/>')
    parts.append(f'<text x="{px1-135}" y="49" font-family="{FONT_SANS}" font-size="10.5" fill="{VIOLET}">Goldman E_rest(t)</text>')
    parts.append('</svg>')
    render_svg("\n".join(parts), "graph_02_4neuron_voltages")


# 3. HFY Energy Trajectory Over Time
def graph_03(data):
    W, H = 760, 500
    parts = begin_svg(W, H, "3-Neuron HFY Energy Trajectory E_HFY(t) Over Time")
    exp2 = data["exp2_3neuron"]
    ep0, ep3 = exp2["epochs"][0], exp2["epochs"][-1]
    t_vals = ep0["energy_trajectory_times_ms"]
    e0, e3 = ep0["energy_trajectory_values"], ep3["energy_trajectory_values"]
    e_opt = ep3["optimal_hfy_energy"]
    t_max = max(160.0, t_vals[-1] + 10.0)

    raw_min = min(e0 + e3 + [e_opt])
    raw_max = max(e0 + e3 + [e_opt])
    emin = raw_min - 0.35
    emax = raw_max + 0.35
    yticks = nice_ticks(raw_min - 0.15, raw_max + 0.15, target=5)

    x0, y0, x1, y1 = 82, 54, W - 64, H - 62
    draw_axes_box(parts, x0, y0, x1, y1, "Time t (ms)", "HFY Energy E_HFY",
                  xticks=[0, 40, 80, 120, 160], yticks=yticks,
                  xmin=0, xmax=t_max, ymin=emin, ymax=emax, yfmt=lambda v: f"{v:.1f}", zero_line=True)

    xs = [map_x(t, 0, t_max, x0, x1) for t in t_vals]
    ys0 = [map_y(v, emin, emax, y1, y0) for v in e0]
    ys3 = [map_y(v, emin, emax, y1, y0) for v in e3]

    y_opt = map_y(e_opt, emin, emax, y1, y0)
    parts.append(f'<line x1="{x0}" y1="{y_opt:.1f}" x2="{x1}" y2="{y_opt:.1f}" stroke="{EMERALD}" stroke-width="1.8" stroke-dasharray="6 4"/>')
    parts.append(f'<text x="{x0+12}" y="{y_opt+16:.1f}" text-anchor="start" font-family="{FONT_MONO}" font-size="11" font-weight="700" fill="{EMERALD}">Global Min E* = {e_opt:.3f} ([1,0,1])</text>')

    parts.append(f'<path d="{polyline_d(xs, ys0)}" fill="none" stroke="{SLATE}" stroke-width="2.4" stroke-dasharray="5 3"/>')
    parts.append(f'<path d="{polyline_d(xs, ys3)}" fill="none" stroke="{TEAL}" stroke-width="3.0"/>')
    for x, y_0, y_3 in zip(xs, ys0, ys3):
        parts.append(f'<circle cx="{x:.1f}" cy="{y_0:.1f}" r="4.2" fill="{SLATE}" stroke="{WHITE}" stroke-width="1"/>')
        parts.append(f'<circle cx="{x:.1f}" cy="{y_3:.1f}" r="4.8" fill="{TEAL}" stroke="{WHITE}" stroke-width="1.2"/>')

    parts.append(f'<rect x="{x1-268}" y="{y0+12}" width="256" height="50" rx="4" fill="{WHITE}" stroke="{GRID}" stroke-width="1"/>')
    parts.append(f'<line x1="{x1-254}" y1="{y0+27}" x2="{x1-226}" y2="{y0+27}" stroke="{SLATE}" stroke-width="2.4" stroke-dasharray="5 3"/>')
    parts.append(f'<text x="{x1-218}" y="{y0+31}" font-family="{FONT_SANS}" font-size="11.5" fill="{TEXT_DARK}">Epoch 0 (Initial Weights)</text>')
    parts.append(f'<line x1="{x1-254}" y1="{y0+47}" x2="{x1-226}" y2="{y0+47}" stroke="{TEAL}" stroke-width="3.0"/>')
    parts.append(f'<text x="{x1-218}" y="{y0+51}" font-family="{FONT_SANS}" font-size="11.5" font-weight="700" fill="{TEAL}">Epoch 3 (Hebbian Adapted)</text>')
    parts.append('</svg>')
    render_svg("\n".join(parts), "graph_03_energy_over_time")


# 4. Mean & Optimal Energy Convergence Across Epochs
def graph_04(data):
    W, H = 740, 480
    parts = begin_svg(W, H, "3-Neuron Mean & Optimal HFY Energy Across Epochs")
    epochs = data["exp2_3neuron"]["epochs"]
    means = [ep["current_hfy_energy"] for ep in epochs]
    opts = [ep["optimal_hfy_energy"] for ep in epochs]
    all_v = means + opts
    ymin, ymax = min(all_v) - 0.22, max(all_v) + 0.24
    yticks = nice_ticks(min(all_v) - 0.1, max(all_v) + 0.1, target=5)

    x0, y0, x1, y1 = 84, 62, W - 32, H - 62
    draw_axes_box(parts, x0, y0, x1, y1, "Hebbian Optimization Epoch", "HFY Energy E_HFY",
                  xticks=[0, 1, 2, 3], yticks=yticks,
                  xmin=-0.35, xmax=3.35, ymin=ymin, ymax=ymax,
                  xfmt=lambda v: f"Epoch {int(v)}", yfmt=lambda v: f"{v:.2f}", zero_line=True)

    xs = [map_x(i, -0.35, 3.35, x0, x1) for i in range(4)]
    ys_mean = [map_y(v, ymin, ymax, y1, y0) for v in means]
    ys_opt = [map_y(v, ymin, ymax, y1, y0) for v in opts]

    parts.append(f'<path d="{polyline_d(xs, ys_mean)}" fill="none" stroke="{BLUE}" stroke-width="3.0"/>')
    parts.append(f'<path d="{polyline_d(xs, ys_opt)}" fill="none" stroke="{EMERALD}" stroke-width="3.0" stroke-dasharray="6 3"/>')

    for i, (x, ym, yo, vm, vo) in enumerate(zip(xs, ys_mean, ys_opt, means, opts)):
        parts.append(f'<circle cx="{x:.1f}" cy="{ym:.1f}" r="6" fill="{BLUE}" stroke="{WHITE}" stroke-width="1.4"/>')
        parts.append(f'<text x="{x:.1f}" y="{ym-11:.1f}" text-anchor="middle" font-family="{FONT_MONO}" font-size="11.5" font-weight="700" fill="{BLUE}">{vm:+.4f}</text>')
        parts.append(f'<circle cx="{x:.1f}" cy="{yo:.1f}" r="6" fill="{EMERALD}" stroke="{WHITE}" stroke-width="1.4"/>')
        parts.append(f'<text x="{x:.1f}" y="{yo+19:.1f}" text-anchor="middle" font-family="{FONT_MONO}" font-size="11.5" font-weight="700" fill="{EMERALD}">{vo:+.4f}</text>')

    parts.append(f'<line x1="{x0+24}" y1="46" x2="{x0+52}" y2="46" stroke="{BLUE}" stroke-width="3.0"/>')
    parts.append(f'<text x="{x0+58}" y="50" font-family="{FONT_SANS}" font-size="11.5" font-weight="700" fill="{BLUE}">Mean Bin Energy (E_curr)</text>')
    parts.append(f'<line x1="{x0+260}" y1="46" x2="{x0+288}" y2="46" stroke="{EMERALD}" stroke-width="3.0" stroke-dasharray="6 3"/>')
    parts.append(f'<text x="{x0+294}" y="50" font-family="{FONT_SANS}" font-size="11.5" font-weight="700" fill="{EMERALD}">Global Minimum Attractor (E*)</text>')
    parts.append('</svg>')
    render_svg("\n".join(parts), "graph_04_epoch_convergence")


# 5. 3-Neuron Active-State Basin Landscape (2^3 - 1 = 7 States)
def graph_05(data):
    W, H = 760, 500
    parts = begin_svg(W, H, "Basin of Attraction Landscape (2³ − 1 = 7 Active States)")
    ep0, ep3 = data["exp2_3neuron"]["epochs"][0], data["exp2_3neuron"]["epochs"][-1]
    s3 = sorted(ep3["attractors"], key=lambda a: a["hfy_energy"])
    s0_map = {tuple(a["pattern"]): a for a in ep0["attractors"]}
    s0 = [s0_map[tuple(a["pattern"])] for a in s3]

    x0, y0, x1, y1 = 82, 54, W - 30, H - 70
    all_e = [a["hfy_energy"] for a in s3 + s0]
    ymin, ymax = min(all_e) - 0.55, max(all_e) + 0.55
    yticks = nice_ticks(min(all_e) - 0.2, max(all_e) + 0.2, target=5)
    draw_axes_box(parts, x0, y0, x1, y1, "Active Binary State σ ∈ {0,1}³ \\ {[0,0,0]}", "HFY Energy E_HFY",
                  yticks=yticks, ymin=ymin, ymax=ymax, yfmt=lambda v: f"{v:.1f}", zero_line=True)

    g_basin_pct = s3[0]["basin_fraction"] * 100.0
    parts.append(f'<rect x="{x0+8}" y="{y0+8}" width="128" height="{y1-y0-16}" rx="4" fill="{EMERALD}" fill-opacity="0.09" stroke="{EMERALD}" stroke-width="1.2" stroke-dasharray="4 3"/>')
    parts.append(f'<text x="{x0+72}" y="{y0+24}" text-anchor="middle" font-family="{FONT_SANS}" font-size="10.5" font-weight="700" fill="{EMERALD}">Global Basin ({g_basin_pct:.0f}%)</text>')

    xs = [map_x(i, 0, len(s3) - 1, x0 + 72, x1 - 46) for i in range(len(s3))]
    ys0 = [map_y(a["hfy_energy"], ymin, ymax, y1, y0) for a in s0]
    ys3 = [map_y(a["hfy_energy"], ymin, ymax, y1, y0) for a in s3]

    parts.append(f'<path d="{polyline_d(xs, ys0)}" fill="none" stroke="{SLATE}" stroke-width="2.2" stroke-dasharray="5 3"/>')
    parts.append(f'<path d="{polyline_d(xs, ys3)}" fill="none" stroke="{BLUE}" stroke-width="3.0"/>')

    for idx, (x, y_0, y_3, a3) in enumerate(zip(xs, ys0, ys3, s3)):
        pat = "[" + ",".join(str(b) for b in a3["pattern"]) + "]"
        is_min = a3["is_global_minimum"]
        parts.append(f'<circle cx="{x:.1f}" cy="{y_0:.1f}" r="4.2" fill="{SLATE}"/>')
        parts.append(f'<circle cx="{x:.1f}" cy="{y_3:.1f}" r="{7.5 if is_min else 5.5}" fill="{EMERALD if is_min else BLUE}" stroke="{WHITE}" stroke-width="1.4"/>')
        y_lbl = (y_3 + 19) if idx == 0 else (min(y_3, y_0) - 12)
        parts.append(f'<text x="{x:.1f}" y="{y_lbl:.1f}" text-anchor="middle" font-family="{FONT_MONO}" font-size="10.5" font-weight="700" fill="{EMERALD if is_min else TEXT_DARK}">{a3["hfy_energy"]:+.2f}</text>')
        parts.append(f'<text x="{x:.1f}" y="{y1+20}" text-anchor="middle" font-family="{FONT_MONO}" font-size="11" font-weight="{"700" if is_min else "500"}" fill="{EMERALD if is_min else TEXT_DARK}">{pat}</text>')

    parts.append(f'<rect x="{x0+152}" y="{y0+10}" width="170" height="44" rx="4" fill="{WHITE}" stroke="{GRID}" stroke-width="1"/>')
    parts.append(f'<line x1="{x0+162}" y1="{y0+24}" x2="{x0+186}" y2="{y0+24}" stroke="{SLATE}" stroke-width="2.2" stroke-dasharray="4 3"/>')
    parts.append(f'<text x="{x0+192}" y="{y0+28}" font-family="{FONT_SANS}" font-size="11" fill="{TEXT_DARK}">Epoch 0</text>')
    parts.append(f'<line x1="{x0+162}" y1="{y0+42}" x2="{x0+186}" y2="{y0+42}" stroke="{BLUE}" stroke-width="3.0"/>')
    parts.append(f'<text x="{x0+192}" y="{y0+46}" font-family="{FONT_SANS}" font-size="11" font-weight="700" fill="{BLUE}">Epoch 3</text>')
    parts.append('</svg>')
    render_svg("\n".join(parts), "graph_05_3neuron_basin_landscape")


# 6. Nutrient x Stimulus 2D Heatmap
def graph_06(data):
    W, H = 740, 540
    parts = begin_svg(W, H, "HFY Energy vs. Nutrient Saturation & Electrical Stimulus")
    sw = data["exp1_4neuron"]["epochs"][0]["nutrient_stimulus_sweep"]
    glcs = sorted(set(round(p["nutrient_saturation"], 2) for p in sw))
    stims = sorted(set(round(p["stimulus_amplitude_pa"], 1) for p in sw))

    def get_pt(g, st):
        return next(p for p in sw if abs(p["nutrient_saturation"] - g) < 0.01 and abs(p["stimulus_amplitude_pa"] - st) < 0.1)

    x0, y0, x1, y1 = 92, 68, W - 28, H - 62
    cw = (x1 - x0) / len(glcs)
    ch = (y1 - y0) / len(stims)
    vals = [p["mean_hfy_energy"] for p in sw]
    vmin, vmax = min(vals), max(vals)

    for ci, g in enumerate(glcs):
        parts.append(f'<text x="{x0 + (ci+0.5)*cw:.1f}" y="{y0-10}" text-anchor="middle" font-family="{FONT_MONO}" font-size="12" font-weight="700" fill="{TEXT_DARK}">{int(g*100)}%</text>')

    for ri, st in enumerate(reversed(stims)):
        cy = y0 + ri * ch
        parts.append(f'<text x="{x0-10}" y="{cy+ch/2+4:.1f}" text-anchor="end" font-family="{FONT_MONO}" font-size="12" font-weight="700" fill="{TEXT_DARK}">{int(st)} pA</text>')
        for ci, g in enumerate(glcs):
            pt = get_pt(g, st)
            val, rate = pt["mean_hfy_energy"], pt["firing_rate_hz"]
            norm = (val - vmin) / max(1e-6, vmax - vmin)
            bg = lerp_color((16, 185, 129), (245, 158, 11), norm / 0.45) if norm < 0.45 else lerp_color((245, 158, 11), (225, 29, 72), (norm - 0.45) / 0.55)
            cx = x0 + ci * cw
            parts.append(f'<rect x="{cx+2:.1f}" y="{cy+2:.1f}" width="{cw-4:.1f}" height="{ch-4:.1f}" rx="5" fill="{bg}" fill-opacity="0.9"/>')
            tc = WHITE if (norm > 0.52 or norm < 0.22) else TEXT_DARK
            parts.append(f'<text x="{cx+cw/2:.1f}" y="{cy+ch/2-2:.1f}" text-anchor="middle" font-family="{FONT_MONO}" font-size="12.5" font-weight="700" fill="{tc}">{val:+.2f}</text>')
            parts.append(f'<text x="{cx+cw/2:.1f}" y="{cy+ch/2+14:.1f}" text-anchor="middle" font-family="{FONT_MONO}" font-size="9.5" fill="{tc}">{rate:.0f} Hz</text>')

    parts.append(f'<text x="{(x0+x1)/2:.1f}" y="{y1+36}" text-anchor="middle" font-family="{FONT_SANS}" font-size="13" font-weight="600" fill="{TEXT_DARK}">Glucose / Nutrient Saturation C_glc (%)</text>')
    parts.append(f'<text x="24" y="{(y0+y1)/2:.1f}" transform="rotate(-90 24 {(y0+y1)/2:.1f})" text-anchor="middle" font-family="{FONT_SANS}" font-size="13" font-weight="600" fill="{TEXT_DARK}">External Stimulus I_ext (pA)</text>')
    parts.append('</svg>')
    render_svg("\n".join(parts), "graph_06_nutrient_stimulus_heatmap")


# 7. Real C++20 Energy Relaxation Over Time Across Nutrient Regimes
def graph_07(data):
    W, H = 760, 500
    parts = begin_svg(W, H, "4-Neuron HFY Energy Relaxation Over Time Across Nutrient Regimes")
    regimes = data["exp3_regimes"]
    palette = [EMERALD, BLUE, AMBER, CRIMSON]
    t_vals = regimes[0]["energy_trajectory_times_ms"]
    t_max = max(160.0, t_vals[-1] + 10.0)

    all_y = [v for r in regimes for v in r["energy_trajectory_values"]]
    ymin, ymax = min(all_y) - 0.6, max(all_y) + 1.4
    yticks = nice_ticks(min(all_y) - 0.2, max(all_y) + 0.5, target=6)

    x0, y0, x1, y1 = 82, 54, W - 64, H - 62
    draw_axes_box(parts, x0, y0, x1, y1, "Time t (ms)", "HFY Energy E_HFY",
                  xticks=[0, 40, 80, 120, 160], yticks=yticks,
                  xmin=0, xmax=t_max, ymin=ymin, ymax=ymax, yfmt=lambda v: f"{v:.1f}", zero_line=True)

    xs = [map_x(t, 0, t_max, x0, x1) for t in t_vals]
    for r, col in zip(regimes, palette):
        ys_raw = r["energy_trajectory_values"]
        cys = [map_y(y, ymin, ymax, y1, y0) for y in ys_raw]
        parts.append(f'<path d="{polyline_d(xs, cys)}" fill="none" stroke="{col}" stroke-width="2.8"/>')
        for cx, cy in zip(xs, cys):
            parts.append(f'<circle cx="{cx:.1f}" cy="{cy:.1f}" r="3.6" fill="{col}" stroke="{WHITE}" stroke-width="0.9"/>')
        parts.append(f'<text x="{xs[-1]+4:.1f}" y="{cys[-1]+4:.1f}" text-anchor="start" font-family="{FONT_MONO}" font-size="10.5" font-weight="700" fill="{col}">{ys_raw[-1]:+.2f}</text>')

    parts.append(f'<rect x="{x1-360}" y="{y0+10}" width="346" height="44" rx="4" fill="{WHITE}" stroke="{GRID}" stroke-width="1"/>')
    for idx, (r, col) in enumerate(zip(regimes, palette)):
        lx = x1 - 348 + (idx % 2) * 172
        ly = y0 + 25 + (idx // 2) * 18
        parts.append(f'<line x1="{lx}" y1="{ly}" x2="{lx+20}" y2="{ly}" stroke="{col}" stroke-width="2.8"/>')
        parts.append(f'<text x="{lx+26}" y="{ly+4}" font-family="{FONT_SANS}" font-size="11" font-weight="600" fill="{TEXT_DARK}">{escape(r["label"])}</text>')

    parts.append('</svg>')
    render_svg("\n".join(parts), "graph_07_energy_time_regimes")


# 8. Goldman Threshold & Firing Rate vs Glucose
def graph_08(data):
    W, H = 760, 500
    parts = begin_svg(W, H, "Goldman Threshold θ_i & Firing Rate vs. Glucose Saturation")
    sw = data["exp1_4neuron"]["epochs"][0]["nutrient_stimulus_sweep"]
    glcs = sorted(set(round(p["nutrient_saturation"], 2) for p in sw))
    def get_pt(g, st):
        return next(p for p in sw if abs(p["nutrient_saturation"] - g) < 0.01 and abs(p["stimulus_amplitude_pa"] - st) < 0.1)

    thetas = [get_pt(g, 30.0)["mean_theta"] for g in glcs]
    r30 = [get_pt(g, 30.0)["firing_rate_hz"] for g in glcs]
    r50 = [get_pt(g, 50.0)["firing_rate_hz"] for g in glcs]

    th_min, th_max = min(thetas) - 0.25, max(thetas) + 0.25
    th_ticks = nice_ticks(min(thetas) - 0.1, max(thetas) + 0.1, target=5)
    r_max = max(max(r50) * 1.12, 200.0)
    r_ticks = nice_ticks(0, r_max, target=5)

    x0, y0, x1, y1 = 82, 72, W - 78, H - 62
    for yv in th_ticks:
        yy = map_y(yv, th_min, th_max, y1, y0)
        parts.append(f'<line x1="{x0}" y1="{yy:.1f}" x2="{x1}" y2="{yy:.1f}" stroke="{GRID}" stroke-width="1"/>')
        parts.append(f'<text x="{x0-8}" y="{yy+4:.1f}" text-anchor="end" font-family="{FONT_MONO}" font-size="11" fill="{VIOLET}">{yv:.1f}</text>')
    for rv in r_ticks:
        if rv < 0 or rv > r_max:
            continue
        yy = map_y(rv, 0, r_max, y1, y0)
        parts.append(f'<text x="{x1+8}" y="{yy+4:.1f}" text-anchor="start" font-family="{FONT_MONO}" font-size="11" fill="{CYAN}">{int(rv)}</text>')
    for g in glcs:
        xx = map_x(g * 100, 10, 100, x0, x1)
        parts.append(f'<line x1="{xx:.1f}" y1="{y0}" x2="{xx:.1f}" y2="{y1}" stroke="{GRID}" stroke-width="1"/>')
        parts.append(f'<text x="{xx:.1f}" y="{y1+18}" text-anchor="middle" font-family="{FONT_MONO}" font-size="11" fill="{TEXT_MID}">{int(g*100)}%</text>')

    parts.append(f'<rect x="{x0}" y="{y0}" width="{x1-x0}" height="{y1-y0}" fill="none" stroke="{AXIS}" stroke-width="1.4"/>')
    parts.append(f'<text x="{(x0+x1)/2:.1f}" y="{y1+42}" text-anchor="middle" font-family="{FONT_SANS}" font-size="13" font-weight="600" fill="{TEXT_DARK}">Glucose Saturation C_glc (%)</text>')
    parts.append(f'<text x="24" y="{(y0+y1)/2:.1f}" transform="rotate(-90 24 {(y0+y1)/2:.1f})" text-anchor="middle" font-family="{FONT_SANS}" font-size="13" font-weight="600" fill="{VIOLET}">Mean Goldman Threshold θ_i</text>')
    parts.append(f'<text x="{W-20}" y="{(y0+y1)/2:.1f}" transform="rotate(-90 {W-20} {(y0+y1)/2:.1f})" text-anchor="middle" font-family="{FONT_SANS}" font-size="13" font-weight="600" fill="{EMERALD}">Mean Firing Rate (Hz)</text>')

    xs = [map_x(g * 100, 10, 100, x0, x1) for g in glcs]
    tys = [map_y(v, th_min, th_max, y1, y0) for v in thetas]
    r30ys = [map_y(v, 0, r_max, y1, y0) for v in r30]
    r50ys = [map_y(v, 0, r_max, y1, y0) for v in r50]

    parts.append(f'<path d="{polyline_d(xs, tys)}" fill="none" stroke="{VIOLET}" stroke-width="2.8"/>')
    parts.append(f'<path d="{polyline_d(xs, r30ys)}" fill="none" stroke="{CYAN}" stroke-width="2.4" stroke-dasharray="5 3"/>')
    parts.append(f'<path d="{polyline_d(xs, r50ys)}" fill="none" stroke="{EMERALD}" stroke-width="2.8"/>')
    for x, ty, ry30, ry50 in zip(xs, tys, r30ys, r50ys):
        parts.append(f'<circle cx="{x:.1f}" cy="{ty:.1f}" r="4.5" fill="{VIOLET}"/>')
        parts.append(f'<circle cx="{x:.1f}" cy="{ry30:.1f}" r="4" fill="{CYAN}"/>')
        parts.append(f'<circle cx="{x:.1f}" cy="{ry50:.1f}" r="4.5" fill="{EMERALD}"/>')

    parts.append(f'<line x1="{x0+20}" y1="54" x2="{x0+46}" y2="54" stroke="{VIOLET}" stroke-width="2.8"/>')
    parts.append(f'<text x="{x0+52}" y="58" font-family="{FONT_SANS}" font-size="11.5" font-weight="700" fill="{VIOLET}">Threshold θ_i (30 pA)</text>')
    parts.append(f'<line x1="{x0+220}" y1="54" x2="{x0+246}" y2="54" stroke="{EMERALD}" stroke-width="2.8"/>')
    parts.append(f'<text x="{x0+252}" y="58" font-family="{FONT_SANS}" font-size="11.5" font-weight="700" fill="{EMERALD}">Rate (50 pA)</text>')
    parts.append(f'<line x1="{x0+370}" y1="54" x2="{x0+396}" y2="54" stroke="{CYAN}" stroke-width="2.4" stroke-dasharray="5 3"/>')
    parts.append(f'<text x="{x0+402}" y="58" font-family="{FONT_SANS}" font-size="11.5" font-weight="700" fill="{CYAN}">Rate (30 pA)</text>')

    parts.append('</svg>')
    render_svg("\n".join(parts), "graph_08_theta_and_rate_vs_glucose")


# 9–12. Four Metabolic Exhaustion Plots
def draw_metabolic_single(data, key, title, ylabel, ymin, ymax, yticks, filename, include_gate=False):
    W, H = 760, 480
    fed, stv = data["exp4_metabolic"]["well_fed"], data["exp4_metabolic"]["starved"]
    times = fed["times_ms"]
    stv_pct = int(round(stv["glc_max"] * 100))
    parts = begin_svg(W, H, title)
    x0, y0, x1, y1 = 82, 68, W - 30, H - 62

    parts.append(f'<line x1="{x0+20}" y1="52" x2="{x0+46}" y2="52" stroke="{BLUE}" stroke-width="2.5"/>')
    parts.append(f'<text x="{x0+52}" y="56" font-family="{FONT_SANS}" font-size="11.5" font-weight="700" fill="{BLUE}">Well-Fed (100% Glc, {fed["total_spikes"]} spikes)</text>')
    parts.append(f'<line x1="{x0+285}" y1="52" x2="{x0+311}" y2="52" stroke="{CRIMSON}" stroke-width="2.5"/>')
    parts.append(f'<text x="{x0+317}" y="56" font-family="{FONT_SANS}" font-size="11.5" font-weight="700" fill="{CRIMSON}">Starved ({stv_pct}% Glc, {stv["total_spikes"]} spikes)</text>')
    if include_gate:
        parts.append(f'<line x1="{x0+535}" y1="52" x2="{x0+561}" y2="52" stroke="{AMBER}" stroke-width="2.2" stroke-dasharray="4 3"/>')
        parts.append(f'<text x="{x0+567}" y="56" font-family="{FONT_SANS}" font-size="11.5" font-weight="600" fill="{AMBER}">Gate</text>')

    draw_axes_box(parts, x0, y0, x1, y1, "Time t (ms)", ylabel,
                  xticks=[0, 30, 60, 90, 120, 150], yticks=yticks,
                  xmin=0, xmax=150, ymin=ymin, ymax=ymax)
    xs = [map_x(t, 0, 150, x0, x1) for t in times]
    if include_gate:
        g_fed = [map_y(v, ymin, ymax, y1, y0) for v in fed["metabolic_gate"]]
        g_stv = [map_y(v, ymin, ymax, y1, y0) for v in stv["metabolic_gate"]]
        parts.append(f'<path d="{polyline_d(xs, g_fed)}" fill="none" stroke="{TEAL}" stroke-width="1.9" stroke-dasharray="4 3"/>')
        parts.append(f'<path d="{polyline_d(xs, g_stv)}" fill="none" stroke="{AMBER}" stroke-width="2.1" stroke-dasharray="4 3"/>')
    parts.append(f'<path d="{polyline_d(xs, [map_y(v, ymin, ymax, y1, y0) for v in fed[key]])}" fill="none" stroke="{BLUE}" stroke-width="2.2"/>')
    parts.append(f'<path d="{polyline_d(xs, [map_y(v, ymin, ymax, y1, y0) for v in stv[key]])}" fill="none" stroke="{CRIMSON}" stroke-width="2.2"/>')
    parts.append('</svg>')
    render_svg("\n".join(parts), filename)


# 13. Hebbian Correlation Matrix
def graph_13(data):
    W, H = 560, 520
    parts = begin_svg(W, H, "4-Neuron Pairwise Hebbian Correlation Matrix (w_ij)")
    ep0 = data["exp1_4neuron"]["epochs"][0]
    nids = ep0["node_ids"]
    hmat = ep0["hebbian_matrix"]
    x0, y0 = 115, 78
    size = 360
    cell = size / 4.0

    for i in range(4):
        parts.append(f'<text x="{x0+(i+0.5)*cell:.1f}" y="{y0-12}" text-anchor="middle" font-family="{FONT_MONO}" font-size="13" font-weight="700" fill="{TEXT_DARK}">#{nids[i]}</text>')
        parts.append(f'<text x="{x0-14}" y="{y0+(i+0.5)*cell+5:.1f}" text-anchor="end" font-family="{FONT_MONO}" font-size="13" font-weight="700" fill="{TEXT_DARK}">#{nids[i]}</text>')
        for j in range(4):
            cx, cy = x0 + j * cell, y0 + i * cell
            if i == j:
                parts.append(f'<rect x="{cx+3}" y="{cy+3}" width="{cell-6}" height="{cell-6}" rx="6" fill="#E2E8F0"/>')
                parts.append(f'<text x="{cx+cell/2}" y="{cy+cell/2+5}" text-anchor="middle" font-family="{FONT_MONO}" font-size="14" fill="{TEXT_MID}">—</text>')
            else:
                val = hmat[i * 4 + j]
                bg = lerp_color((241, 245, 249), (16, 185, 129), abs(val)) if val >= 0 else lerp_color((241, 245, 249), (244, 63, 94), abs(val))
                parts.append(f'<rect x="{cx+3}" y="{cy+3}" width="{cell-6}" height="{cell-6}" rx="6" fill="{bg}"/>')
                tc = WHITE if abs(val) > 0.6 else TEXT_DARK
                parts.append(f'<text x="{cx+cell/2}" y="{cy+cell/2+5}" text-anchor="middle" font-family="{FONT_MONO}" font-size="14" font-weight="700" fill="{tc}">{val:+.2f}</text>')

    parts.append(f'<text x="{x0+size/2}" y="{y0+size+34}" text-anchor="middle" font-family="{FONT_SANS}" font-size="13" font-weight="600" fill="{TEXT_DARK}">Postsynaptic Neuron j</text>')
    parts.append(f'<text x="42" y="{y0+size/2}" transform="rotate(-90 42 {y0+size/2})" text-anchor="middle" font-family="{FONT_SANS}" font-size="13" font-weight="600" fill="{TEXT_DARK}">Presynaptic Neuron i</text>')
    parts.append('</svg>')
    render_svg("\n".join(parts), "graph_13_hebbian_matrix")


# 14. Synaptic Weight Adaptation Bar Chart
def graph_14(data):
    W, H = 740, 480
    parts = begin_svg(W, H, "Synaptic Weight Evolution (Epoch 0 → Epoch 3)")
    ep0, ep3 = data["exp1_4neuron"]["epochs"][0]["edge_stats"], data["exp1_4neuron"]["epochs"][-1]["edge_stats"]
    x0, y0, x1, y1 = 82, 68, W - 30, H - 56
    draw_axes_box(parts, x0, y0, x1, y1, "Synapse Edge", "Synaptic Weight (pA)",
                  yticks=[0, 10, 20, 30, 35], ymin=0, ymax=39)

    parts.append(f'<rect x="{x1-335}" y="44" width="12" height="12" rx="2" fill="{SLATE}"/>')
    parts.append(f'<text x="{x1-318}" y="54" font-family="{FONT_SANS}" font-size="11.5" fill="{TEXT_DARK}">Epoch 0</text>')
    parts.append(f'<rect x="{x1-245}" y="44" width="12" height="12" rx="2" fill="{TEAL}"/>')
    parts.append(f'<text x="{x1-228}" y="54" font-family="{FONT_SANS}" font-size="11.5" font-weight="700" fill="{TEAL}">Strengthened / Kept</text>')
    parts.append(f'<rect x="{x1-82}" y="44" width="12" height="12" rx="2" fill="{AMBER}"/>')
    parts.append(f'<text x="{x1-65}" y="54" font-family="{FONT_SANS}" font-size="11.5" font-weight="700" fill="{AMBER}">Trimmed</text>')

    gw = (x1 - x0) / len(ep0)
    bw = 32
    for idx, (es0, es3) in enumerate(zip(ep0, ep3)):
        cx = x0 + (idx + 0.5) * gw
        w0, w3 = es0["current_weight"], es3["current_weight"]
        h0, h3 = (w0 / 39.0) * (y1 - y0), (w3 / 39.0) * (y1 - y0)
        parts.append(f'<rect x="{cx-bw-3:.1f}" y="{y1-h0:.1f}" width="{bw}" height="{h0:.1f}" rx="3" fill="{SLATE}"/>')
        parts.append(f'<rect x="{cx+3:.1f}" y="{y1-h3:.1f}" width="{bw}" height="{h3:.1f}" rx="3" fill="{TEAL if w3 >= w0 else AMBER}"/>')
        parts.append(f'<text x="{cx-bw/2-3:.1f}" y="{y1-h0-5:.1f}" text-anchor="middle" font-family="{FONT_MONO}" font-size="10.5" fill="{SLATE}">{w0:.1f}</text>')
        parts.append(f'<text x="{cx+bw/2+3:.1f}" y="{y1-h3-5:.1f}" text-anchor="middle" font-family="{FONT_MONO}" font-size="10.5" font-weight="700" fill="{TEXT_DARK}">{w3:.1f}</text>')
        lbl = f"#{es0['source_id']}{'⊣' if es0['source_id']==3 else '→'}#{es0['target_id']}"
        parts.append(f'<text x="{cx:.1f}" y="{y1+18}" text-anchor="middle" font-family="{FONT_MONO}" font-size="12" font-weight="700" fill="{TEXT_DARK}">{escape(lbl)}</text>')

    parts.append('</svg>')
    render_svg("\n".join(parts), "graph_14_weight_adaptation")


# 15. All 2^4 - 1 = 15 Active States Ranked
def graph_15(data):
    W, H = 800, 580
    parts = begin_svg(W, H, "All 2⁴ − 1 = 15 Active States Ranked by HFY Energy (Epoch 3)")
    states15 = sorted(data["exp1_4neuron"]["epochs"][-1]["attractors"], key=lambda a: a["hfy_energy"])
    x0, y0, x1, y1 = 114, 54, W - 185, H - 56
    vals = [a["hfy_energy"] for a in states15]
    smin, smax = min(vals + [0.0]) - 0.35, max(vals + [0.0]) + 0.35
    xticks = nice_ticks(min(vals + [0.0]) - 0.1, max(vals + [0.0]) + 0.1, target=6)
    zero_x = map_x(0.0, smin, smax, x0, x1)
    row_h = (y1 - y0) / len(states15)

    for xv in xticks:
        xx = map_x(xv, smin, smax, x0, x1)
        is_z = abs(xv) < 1e-6
        parts.append(f'<line x1="{xx:.1f}" y1="{y0}" x2="{xx:.1f}" y2="{y1}" stroke="{AXIS if is_z else GRID}" stroke-width="{1.4 if is_z else 1}"/>')
        parts.append(f'<text x="{xx:.1f}" y="{y1+18}" text-anchor="middle" font-family="{FONT_MONO}" font-size="11" fill="{TEXT_MID}">{xv:.1f}</text>')
    parts.append(f'<rect x="{x0}" y="{y0}" width="{x1-x0}" height="{y1-y0}" fill="none" stroke="{AXIS}" stroke-width="1.4"/>')
    parts.append(f'<text x="{(x0+x1)/2:.1f}" y="{y1+40}" text-anchor="middle" font-family="{FONT_SANS}" font-size="13" font-weight="600" fill="{TEXT_DARK}">HFY Energy E_HFY</text>')

    for idx, a in enumerate(states15):
        cy = y0 + idx * row_h
        bh = row_h - 6
        val, bf, is_min = a["hfy_energy"], a["basin_fraction"], a["is_global_minimum"]
        pat = "[" + ",".join(str(b) for b in a["pattern"]) + "]"
        col = EMERALD if is_min else (BLUE if bf > 0 else "#94A3B8")
        vx = map_x(val, smin, smax, x0, x1)
        parts.append(f'<rect x="{min(zero_x, vx):.1f}" y="{cy+3:.1f}" width="{max(3.0, abs(vx-zero_x)):.1f}" height="{bh:.1f}" rx="3" fill="{col}" fill-opacity="{0.92 if (is_min or bf>0) else 0.7}"/>')
        parts.append(f'<text x="{x0-10}" y="{cy+row_h/2+4:.1f}" text-anchor="end" font-family="{FONT_MONO}" font-size="11" font-weight="{"700" if is_min else "500"}" fill="{EMERALD if is_min else TEXT_DARK}">{pat}</text>')
        tag = f"E={val:+.3f}" + (f" (Min, {bf*100:.1f}%)" if is_min else (f" (Attr, {bf*100:.1f}%)" if bf > 0 else ""))
        parts.append(f'<text x="{x1+10}" y="{cy+row_h/2+4:.1f}" font-family="{FONT_MONO}" font-size="10.5" font-weight="{"700" if (is_min or bf>0) else "400"}" fill="{EMERALD if is_min else (BLUE if bf>0 else TEXT_MID)}">{escape(tag)}</text>')

    parts.append('</svg>')
    render_svg("\n".join(parts), "graph_15_15states_ranked")


# 16 & 17. Axon Cable Delay & Attenuation
def draw_cable_plot(data, ykey, title, ylabel, ymin, ymax, yticks, yfmt, filename, legend_pos="top-left"):
    W, H = 740, 480
    cable = data["exp5_cable"]
    d_colors = {0.25: CRIMSON, 0.60: AMBER, 1.20: BLUE, 2.00: EMERALD}
    parts = begin_svg(W, H, title)
    x0, y0, x1, y1 = 82, 54, W - 30, H - 62
    draw_axes_box(parts, x0, y0, x1, y1, "Euclidean Axon Distance L (μm)", ylabel,
                  xticks=[100, 200, 300, 400, 500, 600], yticks=yticks,
                  xmin=50, xmax=600, ymin=ymin, ymax=ymax, yfmt=yfmt)

    for c in cable:
        d = round(c["diameter_um"], 2)
        col = d_colors[d]
        xs = [map_x(pt["distance_um"], 50, 600, x0, x1) for pt in c["points"]]
        ys = [map_y(pt[ykey], ymin, ymax, y1, y0) for pt in c["points"]]
        parts.append(f'<path d="{polyline_d(xs, ys)}" fill="none" stroke="{col}" stroke-width="2.8"/>')

    lx = x0 + 16
    ly = (y0 + 14) if legend_pos == "top-left" else (y1 - 92)
    parts.append(f'<rect x="{lx}" y="{ly}" width="215" height="78" rx="4" fill="{WHITE}" stroke="{GRID}" stroke-width="1"/>')
    for idx, c in enumerate(cable):
        d = round(c["diameter_um"], 2)
        col = d_colors[d]
        yy = ly + 17 + idx * 18
        parts.append(f'<line x1="{lx+10}" y1="{yy}" x2="{lx+34}" y2="{yy}" stroke="{col}" stroke-width="2.8"/>')
        parts.append(f'<text x="{lx+42}" y="{yy+4}" font-family="{FONT_MONO}" font-size="11" fill="{TEXT_DARK}">d={d:.2f}μm ({c["velocity_mm_per_ms"]:.2f}m/s)</text>')

    parts.append('</svg>')
    render_svg("\n".join(parts), filename)


def main():
    with open(DATA_PATH, "r", encoding="utf-8") as f:
        data = json.load(f)

    graph_01(data)
    graph_02(data)
    graph_03(data)
    graph_04(data)
    graph_05(data)
    graph_06(data)
    graph_07(data)
    graph_08(data)
    draw_metabolic_single(data, "voltages_mv", "Membrane Voltage v(t): Well-Fed vs. Starved", "Membrane Voltage v(t) [mV]", -84, 38, [-70, -40, 0, 30], "graph_09_metabolic_voltage")
    draw_metabolic_single(data, "glucose", "Local Glucose C_glc(t) & Metabolic Gate", "Normalized Level [0..1]", 0.0, 1.08, [0.0, 0.25, 0.50, 0.75, 1.0], "graph_10_metabolic_glucose_gate", include_gate=True)
    draw_metabolic_single(data, "na_in_mm", "Intracellular Sodium [Na⁺]_in: Well-Fed vs. Starved", "[Na⁺]_in (mM)", 11.5, 18.2, [12, 14, 16, 18], "graph_11_metabolic_sodium")

    fed_th = data["exp4_metabolic"]["well_fed"]["theta"]
    stv_th = data["exp4_metabolic"]["starved"]["theta"]
    th_min = min(fed_th + stv_th) - 0.20
    th_max = max(fed_th + stv_th) + 0.25
    th_ticks = nice_ticks(min(fed_th + stv_th) - 0.1, max(fed_th + stv_th) + 0.1, target=6)
    draw_metabolic_single(data, "theta", "Dynamic Hopfield Threshold θ(t): Well-Fed vs. Starved", "Dynamic Threshold θ(t)", th_min, th_max, th_ticks, "graph_12_metabolic_theta")

    graph_13(data)
    graph_14(data)
    graph_15(data)
    draw_cable_plot(data, "delay_ms", "Axon Conduction Delay τ vs. Distance L", "Conduction Delay τ (ms)", 0.0, 2.1, [0.0, 0.5, 1.0, 1.5, 2.0], lambda v: f"{v:.1f}", "graph_16_cable_delay", "top-left")
    draw_cable_plot(data, "attenuation", "Electrotonic Cable Attenuation vs. Distance L", "Signal Retained (%)", 0.2, 1.05, [0.2, 0.4, 0.6, 0.8, 1.0], lambda v: f"{int(v*100)}%", "graph_17_cable_attenuation", "bottom-left")


if __name__ == "__main__":
    main()
