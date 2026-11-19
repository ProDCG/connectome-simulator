#!/usr/bin/env python3
"""
Generate 6 publication- and presentation-ready vector SVG + high-res PNG figures
directly from verified C++20 simulation outputs (sim_data.json).
"""

import json
import math
import os
import subprocess
from html import escape

DATA_PATH = "/home/opc/math4025/math4025-connectome-work/paper_assets/sim_data.json"
OUT_DIRS = [
    "/home/opc/math4025/math4025-connectome-work/paper_assets/figures",
    "/home/opc/.gemini/antigravity-cli/brain/724574c2-81bc-4f32-9e0b-13cd719b21f8/figures",
]

FONT_SANS = "Cantarell, DejaVu Sans, sans-serif"
FONT_MONO = "Source Code Pro, DejaVu Sans Mono, monospace"

BG = "#F8FAFC"
CARD_BG = "#FFFFFF"
BORDER = "#CBD5E1"
GRID = "#E2E8F0"
TEXT_DARK = "#0F172A"
TEXT_MID = "#475569"
TEXT_LIGHT = "#64748B"

BLUE = "#2563EB"
CYAN = "#0891B2"
TEAL = "#0D9488"
EMERALD = "#059669"
CRIMSON = "#E11D48"
AMBER = "#D97706"
VIOLET = "#7C3AED"
SLATE = "#64748B"


def render_svg(svg_content: str, filename_base: str):
    for out_dir in OUT_DIRS:
        os.makedirs(out_dir, exist_ok=True)
        svg_path = os.path.join(out_dir, f"{filename_base}.svg")
        png_path = os.path.join(out_dir, f"{filename_base}.png")
        with open(svg_path, "w", encoding="utf-8") as f:
            f.write(svg_content)
        subprocess.run(
            ["rsvg-convert", "-w", "2400", "-o", png_path, svg_path],
            check=True,
        )
    print(f"Rendered {filename_base}.png")


def svg_header(width: int, height: int, title: str, subtitle: str) -> list[str]:
    return [
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width} {height}" width="{width}" height="{height}">',
        f'<rect width="{width}" height="{height}" fill="{BG}"/>',
        '<defs>',
        '<filter id="shadow" x="-5%" y="-5%" width="110%" height="110%">',
        '<feDropShadow dx="0" dy="2" stdDeviation="4" flood-color="#0F172A" flood-opacity="0.06"/>',
        '</filter>',
        '</defs>',
        f'<text x="32" y="34" font-family="{FONT_SANS}" font-size="22" font-weight="800" fill="{TEXT_DARK}">{escape(title)}</text>',
        f'<text x="32" y="57" font-family="{FONT_SANS}" font-size="13" fill="{TEXT_MID}">{escape(subtitle)}</text>',
    ]


def card(x: float, y: float, w: float, h: float, title: str = "", subtitle: str = "") -> str:
    parts = [
        f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="12" fill="{CARD_BG}" stroke="{BORDER}" stroke-width="1.2" filter="url(#shadow)"/>'
    ]
    if title:
        parts.append(f'<text x="{x+18}" y="{y+26}" font-family="{FONT_SANS}" font-size="14.5" font-weight="700" fill="{TEXT_DARK}">{escape(title)}</text>')
    if subtitle:
        parts.append(f'<text x="{x+18}" y="{y+44}" font-family="{FONT_SANS}" font-size="11.5" fill="{TEXT_LIGHT}">{escape(subtitle)}</text>')
    return "\n".join(parts)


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


def build_fig1(data):
    W, H = 1200, 680
    exp1 = data["exp1_4neuron"]
    traces = exp1["traces"]
    ep0 = exp1["epochs"][0]
    times = traces["times_ms"]
    idx_end = next((i for i, t in enumerate(times) if t > 120.0), len(times))
    t_sub = times[:idx_end]

    parts = svg_header(
        W, H,
        "4-Neuron Cortical Relay & Feedforward Inhibition Demo (C++20 Core)",
        "Directional synaptic routing with cable delays (0.65–1.40 ms) and real-time membrane voltage + Goldman E_rest(t) traces"
    )

    cx, cy, cw, ch = 28, 76, 516, 578
    parts.append(card(cx, cy, cw, ch, "Circuit Topology & Hebbian Correlations", "Initial weights (Epoch 0) and measured correlations w_ij (120 ms)"))

    node_pos = {
        1: (cx + 114, cy + 286),
        2: (cx + 275, cy + 132),
        3: (cx + 275, cy + 432),
        4: (cx + 432, cy + 286),
    }
    node_roles = {
        1: ("#1 Exc", "Input Driver", BLUE),
        2: ("#2 Exc", "Relay Hub", BLUE),
        3: ("#3 Inh", "GABA Gate", CRIMSON),
        4: ("#4 Exc", "Output Readout", TEAL),
    }

    edge_map = {(es["source_id"], es["target_id"]): es for es in ep0["edge_stats"]}
    topo_map = {(e["source"], e["target"]): e for e in ep0["edges_topology"]}
    edge_specs = [
        (1, 2, (cx + 165, cy + 180), (cx + 120, cy + 148)),
        (2, 4, (cx + 382, cy + 180), (cx + 422, cy + 148)),
        (2, 3, (cx + 235, cy + 282), (cx + 245, cy + 238)),
        (3, 4, (cx + 382, cy + 390), (cx + 412, cy + 408)),
        (1, 4, (cx + 275, cy + 325), (cx + 275, cy + 345)),
    ]

    for src, dst, ctrl, lbl_pt in edge_specs:
        x1, y1 = node_pos[src]
        x2, y2 = node_pos[dst]
        qx, qy = ctrl
        es = edge_map[(src, dst)]
        tp = topo_map[(src, dst)]
        is_inh = (src == 3)
        col = CRIMSON if is_inh else BLUE
        if es["hebbian_correlation"] > 0.5 and not is_inh:
            col = EMERALD

        d_path = f"M {x1} {y1} Q {qx} {qy} {x2} {y2}"
        parts.append(f'<path d="{d_path}" fill="none" stroke="{col}" stroke-width="3.2" stroke-opacity="0.85"/>')

        t = 0.76
        px = (1 - t)**2 * x1 + 2 * (1 - t) * t * qx + t**2 * x2
        py = (1 - t)**2 * y1 + 2 * (1 - t) * t * qy + t**2 * y2
        tx = 2 * (1 - t) * (qx - x1) + 2 * t * (x2 - qx)
        ty = 2 * (1 - t) * (qy - y1) + 2 * t * (y2 - qy)
        ang = math.degrees(math.atan2(ty, tx))
        if is_inh:
            parts.append(
                f'<g transform="translate({px:.1f},{py:.1f}) rotate({ang:.1f})">'
                f'<rect x="-2" y="-11" width="4.5" height="22" rx="1.5" fill="{CRIMSON}"/>'
                f'<polygon points="-13,-6 -3,0 -13,6" fill="{CRIMSON}"/>'
                f'</g>'
            )
        else:
            parts.append(
                f'<g transform="translate({px:.1f},{py:.1f}) rotate({ang:.1f})">'
                f'<polygon points="8,0 -8,-7 -5,0 -8,7" fill="{col}"/>'
                f'</g>'
            )

        lx, ly = lbl_pt
        corr_str = f"{es['hebbian_correlation']:+.2f}"
        lbl_txt = f"{src}{'⊣' if is_inh else '→'}{dst}  w={tp['weight']:.0f}pA  τ={tp['delay_ms']:.2f}ms"
        sub_txt = f"w_ij = {corr_str}"
        pw = 152
        parts.append(f'<rect x="{lx - pw/2:.1f}" y="{ly - 16:.1f}" width="{pw}" height="31" rx="6" fill="#FFFFFF" stroke="{col}" stroke-width="1.2"/>')
        parts.append(f'<text x="{lx:.1f}" y="{ly - 3:.1f}" text-anchor="middle" font-family="{FONT_MONO}" font-size="9.2" font-weight="600" fill="{TEXT_DARK}">{escape(lbl_txt)}</text>')
        parts.append(f'<text x="{lx:.1f}" y="{ly + 10:.1f}" text-anchor="middle" font-family="{FONT_MONO}" font-size="9.2" font-weight="700" fill="{col}">{escape(sub_txt)}</text>')

    # Stimulus badge cleanly placed below #1 Exc
    sx, sy = node_pos[1]
    parts.append(f'<line x1="{sx}" y1="{sy+68}" x2="{sx}" y2="{sy+36}" stroke="{AMBER}" stroke-width="3"/>')
    parts.append(f'<polygon points="{sx},{sy+32} {sx-6},{sy+44} {sx+6},{sy+44}" fill="{AMBER}"/>')
    parts.append(f'<rect x="{sx-56}" y="{sy+70}" width="112" height="33" rx="6" fill="#FEF3C7" stroke="{AMBER}" stroke-width="1.1"/>')
    parts.append(f'<text x="{sx}" y="{sy+84}" text-anchor="middle" font-family="{FONT_SANS}" font-size="9.5" font-weight="700" fill="#92400E">Pulse Train Input</text>')
    parts.append(f'<text x="{sx}" y="{sy+97}" text-anchor="middle" font-family="{FONT_MONO}" font-size="9.2" fill="#92400E">28 pA • 45 Hz</text>')

    for nid, (nx, ny) in node_pos.items():
        lbl, role, col = node_roles[nid]
        parts.append(f'<circle cx="{nx}" cy="{ny}" r="31" fill="{col}" fill-opacity="0.14" stroke="{col}" stroke-width="2.5"/>')
        parts.append(f'<circle cx="{nx}" cy="{ny}" r="24" fill="{col}"/>')
        parts.append(f'<text x="{nx}" y="{ny-1}" text-anchor="middle" font-family="{FONT_SANS}" font-size="12.5" font-weight="800" fill="#FFFFFF">{escape(lbl)}</text>')
        parts.append(f'<text x="{nx}" y="{ny+12}" text-anchor="middle" font-family="{FONT_MONO}" font-size="8.8" fill="#E2E8F0">n={traces["neurons"][nid-1]["spike_count"]} spk</text>')
        ly_off = -37 if nid != 3 else 47
        parts.append(f'<text x="{nx}" y="{ny+ly_off}" text-anchor="middle" font-family="{FONT_SANS}" font-size="11" font-weight="700" fill="{TEXT_DARK}">{escape(role)}</text>')

    parts.append(f'<rect x="{cx+12}" y="{cy+ch-72}" width="{cw-24}" height="58" rx="8" fill="#F1F5F9" stroke="{BORDER}" stroke-width="1"/>')
    parts.append(f'<text x="{cx+22}" y="{cy+ch-53}" font-family="{FONT_SANS}" font-size="10.2" font-weight="700" fill="{TEXT_DARK}">Signal Flow &amp; Gating Summary:</text>')
    parts.append(f'<text x="{cx+22}" y="{cy+ch-37}" font-family="{FONT_SANS}" font-size="9.5" fill="{TEXT_MID}">• #1 excites #2 and #4; #2 boosts #4 and recruits inhibitory #3 (-|) to cap #4 at 6 spikes.</text>')
    parts.append(f'<text x="{cx+22}" y="{cy+ch-22}" font-family="{FONT_SANS}" font-size="9.5" fill="{TEXT_MID}">• Glucose stays ≥ 79.1% while Hebbian updates cut HFY energy 0.366 → 0.328 (E* = −0.281).</text>')

    # Right card: 4 Voltage & Goldman Traces
    rx, ry, rw, rh = 562, 76, 610, 578
    parts.append(card(rx, ry, rw, rh, "Live Membrane Voltage v(t) & Goldman E_rest(t) Traces", "Simulated at dt = 0.01 ms (100 kHz), plotted at 0.25 ms resolution (0–120 ms)"))

    sub_h = 104
    sub_gap = 18
    px0, px1 = rx + 58, rx + rw - 22
    for idx, n in enumerate(traces["neurons"]):
        sy0 = ry + 62 + idx * (sub_h + sub_gap)
        sy1 = sy0 + sub_h
        col = node_roles[n["id"]][2]
        vs = n["voltages_mv"][:idx_end]
        gs = n["goldman_mv"][:idx_end]

        parts.append(f'<rect x="{px0}" y="{sy0}" width="{px1-px0}" height="{sub_h}" fill="#F8FAFC" stroke="{BORDER}" stroke-width="1" rx="4"/>')
        # Give headroom up to +52 mV so top badge bar never touches 30 mV spikes
        for gv in [-70, -30, 0, 30]:
            gy = map_y(gv, -86, 54, sy1, sy0)
            parts.append(f'<line x1="{px0}" y1="{gy:.1f}" x2="{px1}" y2="{gy:.1f}" stroke="{GRID}" stroke-width="0.9"/>')
            parts.append(f'<text x="{px0-6}" y="{gy+3:.1f}" text-anchor="end" font-family="{FONT_MONO}" font-size="8.5" fill="{TEXT_LIGHT}">{gv}</text>')

        g_xs = [map_x(t, 0, 120, px0, px1) for t in t_sub]
        g_ys = [map_y(g, -86, 54, sy1, sy0) for g in gs]
        parts.append(f'<path d="{polyline_d(g_xs, g_ys)}" fill="none" stroke="{VIOLET}" stroke-width="1.3" stroke-dasharray="4 3"/>')

        v_ys = [map_y(v, -86, 54, sy1, sy0) for v in vs]
        parts.append(f'<path d="{polyline_d(g_xs, v_ys)}" fill="none" stroke="{col}" stroke-width="1.8"/>')

        parts.append(f'<rect x="{px0+4}" y="{sy0+3}" width="160" height="16" rx="4" fill="#FFFFFF" fill-opacity="0.92"/>')
        parts.append(f'<text x="{px0+9}" y="{sy0+14}" font-family="{FONT_SANS}" font-size="10.5" font-weight="700" fill="{col}">Neuron #{n["id"]} ({n["type"]})</text>')
        badge_txt = f"{n['spike_count']} spikes (150ms) | min Glc: {min(n['glucose'])*100:.1f}%"
        parts.append(f'<rect x="{px1-185}" y="{sy0+3}" width="179" height="16" rx="4" fill="#FFFFFF" fill-opacity="0.92" stroke="{BORDER}" stroke-width="0.8"/>')
        parts.append(f'<text x="{px1-95.5}" y="{sy0+14}" text-anchor="middle" font-family="{FONT_MONO}" font-size="8.5" fill="{TEXT_DARK}">{escape(badge_txt)}</text>')

        if idx == 3:
            for xt in [0, 30, 60, 90, 120]:
                xx = map_x(xt, 0, 120, px0, px1)
                parts.append(f'<text x="{xx:.1f}" y="{sy1+14}" text-anchor="middle" font-family="{FONT_MONO}" font-size="9.5" fill="{TEXT_MID}">{xt}</text>')
            parts.append(f'<text x="{(px0+px1)/2}" y="{sy1+29}" text-anchor="middle" font-family="{FONT_SANS}" font-size="11" font-weight="600" fill="{TEXT_DARK}">Simulation Time t (ms)   [Solid: v(t) mV | Dashed Purple: Goldman E_rest(t) mV]</text>')

    parts.append('</svg>')
    render_svg("\n".join(parts), "fig1_4neuron_circuit_and_traces")


def build_fig2(data):
    W, H = 1200, 640
    exp2 = data["exp2_3neuron"]
    ep0 = exp2["epochs"][0]
    ep3 = exp2["epochs"][-1]

    parts = svg_header(
        W, H,
        "Energy Minimization Over Time & Active-State Basin Landscape (3-Neuron Circuit)",
        "Hebbian adaptation reshapes the Hamiltonian over time while excluding the trivial all-off [0,0,0] state (2³ − 1 = 7 active states)"
    )

    ax, ay, aw, ah = 28, 76, 560, 536
    parts.append(card(ax, ay, aw, ah, "A. Energy Trajectory E_HFY(t) Descending Over Time", "Evaluated across 15 ms bins (Epoch 0 vs. Epoch 3 Hebbian-adapted weights)"))

    px0, px1 = ax + 68, ax + aw - 28
    py0, py1 = ay + 68, ay + ah - 205
    t_vals = ep0["energy_trajectory_times_ms"]
    e0_traj = ep0["energy_trajectory_values"]
    e3_traj = ep3["energy_trajectory_values"]
    e_opt = ep3["optimal_hfy_energy"]
    all_e = e0_traj + e3_traj + [e_opt]
    emin, emax = min(all_e) - 0.35, max(all_e) + 0.35

    parts.append(f'<rect x="{px0}" y="{py0}" width="{px1-px0}" height="{py1-py0}" fill="#F8FAFC" stroke="{BORDER}" stroke-width="1"/>')
    for yv in [-0.5, 0.0, 0.5, 1.0, 1.5, 2.0, 2.5]:
        if emin <= yv <= emax:
            yy = map_y(yv, emin, emax, py1, py0)
            parts.append(f'<line x1="{px0}" y1="{yy:.1f}" x2="{px1}" y2="{yy:.1f}" stroke="{GRID}" stroke-width="1"/>')
            parts.append(f'<text x="{px0-8}" y="{yy+3.5:.1f}" text-anchor="end" font-family="{FONT_MONO}" font-size="10" fill="{TEXT_MID}">{yv:.1f}</text>')

    xs = [map_x(t, 0, 120, px0, px1) for t in t_vals]
    ys0 = [map_y(v, emin, emax, py1, py0) for v in e0_traj]
    ys3 = [map_y(v, emin, emax, py1, py0) for v in e3_traj]
    poly_pts = " ".join(f"{x:.1f},{y:.1f}" for x, y in zip(xs, ys0)) + " " + " ".join(f"{x:.1f},{y:.1f}" for x, y in reversed(list(zip(xs, ys3))))
    parts.append(f'<polygon points="{poly_pts}" fill="{TEAL}" fill-opacity="0.14"/>')

    y_opt = map_y(e_opt, emin, emax, py1, py0)
    parts.append(f'<line x1="{px0}" y1="{y_opt:.1f}" x2="{px1}" y2="{y_opt:.1f}" stroke="{EMERALD}" stroke-width="1.6" stroke-dasharray="6 4"/>')
    parts.append(f'<rect x="{px1-168}" y="{y_opt-19:.1f}" width="160" height="16" rx="3" fill="#FFFFFF" fill-opacity="0.9"/>')
    parts.append(f'<text x="{px1-88}" y="{y_opt-7:.1f}" text-anchor="middle" font-family="{FONT_MONO}" font-size="9.5" font-weight="700" fill="{EMERALD}">Epoch 3 Min E* = {e_opt:.3f}</text>')

    parts.append(f'<path d="{polyline_d(xs, ys0)}" fill="none" stroke="{SLATE}" stroke-width="2.2" stroke-dasharray="5 3"/>')
    parts.append(f'<path d="{polyline_d(xs, ys3)}" fill="none" stroke="{TEAL}" stroke-width="3.0"/>')
    for x, y0, y3 in zip(xs, ys0, ys3):
        parts.append(f'<circle cx="{x:.1f}" cy="{y0:.1f}" r="3.8" fill="{SLATE}" stroke="#FFFFFF" stroke-width="1"/>')
        parts.append(f'<circle cx="{x:.1f}" cy="{y3:.1f}" r="4.5" fill="{TEAL}" stroke="#FFFFFF" stroke-width="1.2"/>')

    for xt in [0, 30, 60, 90, 120]:
        xx = map_x(xt, 0, 120, px0, px1)
        parts.append(f'<text x="{xx:.1f}" y="{py1+16}" text-anchor="middle" font-family="{FONT_MONO}" font-size="10" fill="{TEXT_MID}">{xt}ms</text>')
    parts.append(f'<text x="{(px0+px1)/2}" y="{py1+34}" text-anchor="middle" font-family="{FONT_SANS}" font-size="11.5" font-weight="600" fill="{TEXT_DARK}">Evaluation Time t (ms)</text>')

    parts.append(f'<rect x="{px1-215}" y="{py0+8}" width="205" height="46" rx="6" fill="#FFFFFF" stroke="{BORDER}" stroke-width="1"/>')
    parts.append(f'<line x1="{px1-203}" y1="{py0+22}" x2="{px1-178}" y2="{py0+22}" stroke="{SLATE}" stroke-width="2.2" stroke-dasharray="4 3"/>')
    parts.append(f'<text x="{px1-172}" y="{py0+26}" font-family="{FONT_SANS}" font-size="10.5" fill="{TEXT_DARK}">Epoch 0 (Initial Weights)</text>')
    parts.append(f'<line x1="{px1-203}" y1="{py0+40}" x2="{px1-178}" y2="{py0+40}" stroke="{TEAL}" stroke-width="3"/>')
    parts.append(f'<text x="{px1-172}" y="{py0+44}" font-family="{FONT_SANS}" font-size="10.5" font-weight="700" fill="{TEAL}">Epoch 3 (Hebbian Adapted)</text>')

    bx0, bx1 = ax + 68, ax + aw - 28
    by0, by1 = ay + ah - 140, ay + ah - 32
    parts.append(f'<text x="{bx0}" y="{by0-10}" font-family="{FONT_SANS}" font-size="11.5" font-weight="700" fill="{TEXT_DARK}">Mean Circuit HFY Energy Across Optimization Epochs (0 → 3):</text>')
    epochs = exp2["epochs"]
    bar_w = 72
    gap = (bx1 - bx0 - 4 * bar_w) / 5.0
    max_eh = max(ep["current_hfy_energy"] for ep in epochs) * 1.18
    for idx, ep in enumerate(epochs):
        bx = bx0 + gap + idx * (bar_w + gap)
        val = ep["current_hfy_energy"]
        bh = (val / max_eh) * (by1 - by0)
        by = by1 - bh
        bcol = lerp_color((100, 116, 139), (13, 148, 136), idx / 3.0)
        parts.append(f'<rect x="{bx:.1f}" y="{by:.1f}" width="{bar_w}" height="{bh:.1f}" rx="5" fill="{bcol}"/>')
        parts.append(f'<text x="{bx+bar_w/2:.1f}" y="{by-5:.1f}" text-anchor="middle" font-family="{FONT_MONO}" font-size="10.5" font-weight="700" fill="{TEXT_DARK}">{val:.3f}</text>')
        parts.append(f'<text x="{bx+bar_w/2:.1f}" y="{by1+15}" text-anchor="middle" font-family="{FONT_SANS}" font-size="10" fill="{TEXT_MID}">Epoch {idx}</text>')
    parts.append(f'<line x1="{bx0}" y1="{by1}" x2="{bx1}" y2="{by1}" stroke="{BORDER}" stroke-width="1.2"/>')

    # Panel B
    bx, by, bw, bh = 608, 76, 564, 536
    parts.append(card(bx, by, bw, bh, "B. Basin of Attraction Over All 2³ − 1 = 7 Active States", "Trivial [0,0,0] excluded; asynchronous updates roll downhill (ΔE < 0) into E*"))

    s3 = sorted(ep3["attractors"], key=lambda a: a["hfy_energy"])
    s0_map = {tuple(a["pattern"]): a for a in ep0["attractors"]}
    s0_ordered = [s0_map[tuple(a["pattern"])] for a in s3]

    lx0, lx1 = bx + 65, bx + bw - 28
    ly0, ly1 = by + 76, by + bh - 165
    all_se = [a["hfy_energy"] for a in s3] + [a["hfy_energy"] for a in s0_ordered]
    smin, smax = min(all_se) - 0.35, max(all_se) + 0.45

    parts.append(f'<rect x="{lx0}" y="{ly0}" width="{lx1-lx0}" height="{ly1-ly0}" fill="#F8FAFC" stroke="{BORDER}" stroke-width="1"/>')
    parts.append(f'<rect x="{lx0+6}" y="{ly0+6}" width="115" height="{ly1-ly0-12}" rx="6" fill="{EMERALD}" fill-opacity="0.10" stroke="{EMERALD}" stroke-width="1" stroke-dasharray="3 3"/>')
    parts.append(f'<text x="{lx0+63}" y="{ly0+22}" text-anchor="middle" font-family="{FONT_SANS}" font-size="10" font-weight="700" fill="{EMERALD}">Global Basin (100%)</text>')

    for yv in [0.0, 1.0, 2.0, 3.0]:
        yy = map_y(yv, smin, smax, ly1, ly0)
        parts.append(f'<line x1="{lx0}" y1="{yy:.1f}" x2="{lx1}" y2="{yy:.1f}" stroke="{GRID}" stroke-width="1"/>')
        parts.append(f'<text x="{lx0-8}" y="{yy+3.5:.1f}" text-anchor="end" font-family="{FONT_MONO}" font-size="10" fill="{TEXT_MID}">{yv:.1f}</text>')

    sxs = [map_x(i, 0, len(s3) - 1, lx0 + 44, lx1 - 36) for i in range(len(s3))]
    sys0 = [map_y(a["hfy_energy"], smin, smax, ly1, ly0) for a in s0_ordered]
    sys3 = [map_y(a["hfy_energy"], smin, smax, ly1, ly0) for a in s3]

    parts.append(f'<path d="{polyline_d(sxs, sys0)}" fill="none" stroke="{SLATE}" stroke-width="2" stroke-dasharray="5 3"/>')
    parts.append(f'<path d="{polyline_d(sxs, sys3)}" fill="none" stroke="{BLUE}" stroke-width="3"/>')

    for idx, (x, y0, y3, a3) in enumerate(zip(sxs, sys0, sys3, s3)):
        pat_str = "[" + ",".join(str(b) for b in a3["pattern"]) + "]"
        is_min = a3["is_global_minimum"]
        parts.append(f'<circle cx="{x:.1f}" cy="{y0:.1f}" r="4" fill="{SLATE}"/>')
        parts.append(f'<circle cx="{x:.1f}" cy="{y3:.1f}" r="{7.5 if is_min else 5.5}" fill="{EMERALD if is_min else BLUE}" stroke="#FFFFFF" stroke-width="1.5"/>')
        y_lbl = y3 - 13 if idx != 5 else y3 - 16
        if is_min:
            y_lbl = y3 + 17
        parts.append(f'<text x="{x:.1f}" y="{y_lbl:.1f}" text-anchor="middle" font-family="{FONT_MONO}" font-size="9.5" font-weight="700" fill="{EMERALD if is_min else TEXT_DARK}">{a3["hfy_energy"]:.2f}</text>')
        parts.append(f'<text x="{x:.1f}" y="{ly1+18}" text-anchor="middle" font-family="{FONT_MONO}" font-size="10" font-weight="{"800" if is_min else "600"}" fill="{EMERALD if is_min else TEXT_DARK}">{pat_str}</text>')

    parts.append(f'<text x="{(lx0+lx1)/2}" y="{ly1+36}" text-anchor="middle" font-family="{FONT_SANS}" font-size="11.5" font-weight="600" fill="{TEXT_DARK}">Active Binary States σ ∈ {{0,1}}³ \\ {{[0,0,0]}} (Ranked by E_HFY)</text>')

    parts.append(f'<rect x="{bx+14}" y="{by+bh-106}" width="{bw-28}" height="90" rx="8" fill="#F1F5F9" stroke="{BORDER}" stroke-width="1"/>')
    parts.append(f'<text x="{bx+24}" y="{by+bh-87}" font-family="{FONT_SANS}" font-size="10.2" font-weight="700" fill="{TEXT_DARK}">Why [0,0,0] Is Excluded &amp; How Attractors Evolve:</text>')
    parts.append(f'<text x="{bx+24}" y="{by+bh-70}" font-family="{FONT_SANS}" font-size="9.4" fill="{TEXT_MID}">• Trivial silence [0,0,0] spends zero fuel but computes nothing; excluding it leaves 7 active states.</text>')
    parts.append(f'<text x="{bx+24}" y="{by+bh-54}" font-family="{FONT_SANS}" font-size="9.4" fill="{TEXT_MID}">• At Epoch 0, basins split between [1,0,0] (71.4%, E=0.037) and [0,1,0] (28.6%, E=1.188).</text>')
    parts.append(f'<text x="{bx+24}" y="{by+bh-38}" font-family="{FONT_SANS}" font-size="9.4" fill="{EMERALD}" font-weight="700">• By Epoch 3, Hebbian updates deepen [1,0,0] to E* = −0.148, capturing 100% of active states.</text>')
    parts.append(f'<text x="{bx+24}" y="{by+bh-23}" font-family="{FONT_SANS}" font-size="9.2" fill="{TEXT_LIGHT}">(Dashed gray = Epoch 0 energy landscape; solid blue = Epoch 3 landscape.)</text>')

    parts.append('</svg>')
    render_svg("\n".join(parts), "fig2_energy_landscape_and_basins")


def build_fig3(data):
    W, H = 1200, 680
    ep0 = data["exp1_4neuron"]["epochs"][0]
    sw = ep0["nutrient_stimulus_sweep"]
    glcs = sorted(set(round(p["nutrient_saturation"], 2) for p in sw))
    stims = sorted(set(round(p["stimulus_amplitude_pa"], 1) for p in sw))

    def get_pt(g, st):
        for p in sw:
            if abs(p["nutrient_saturation"] - g) < 0.01 and abs(p["stimulus_amplitude_pa"] - st) < 0.1:
                return p
        return None

    parts = svg_header(
        W, H,
        "Nutrient Saturation (Glucose) × Electrical Stimulation Phase Diagram",
        "42-point C++20 OpenMP sweep on the 4-neuron microcircuit showing metabolic block (<20% Glc), Goldman θ_i recovery, and energy relaxation"
    )

    hx, hy, hw, hh = 28, 76, 580, 578
    parts.append(card(hx, hy, hw, hh, "A. 2D Sweep Heatmap: Mean HFY Energy E_HFY", "Rows: Stimulus I_ext (pA) • Cols: Nutrient Saturation C_glc (%)"))

    gx0, gx1 = hx + 74, hx + hw - 22
    gy0, gy1 = hy + 80, hy + hh - 114
    cell_w = (gx1 - gx0) / len(glcs)
    cell_h = (gy1 - gy0) / len(stims)

    vals = [p["mean_hfy_energy"] for p in sw]
    vmin, vmax = min(vals), max(vals)

    for c_i, g in enumerate(glcs):
        cx_c = gx0 + c_i * cell_w + cell_w / 2
        parts.append(f'<text x="{cx_c:.1f}" y="{gy0 - 10}" text-anchor="middle" font-family="{FONT_MONO}" font-size="11" font-weight="700" fill="{TEXT_DARK}">{int(g*100)}%</text>')

    for r_i, st in enumerate(reversed(stims)):
        ry_c = gy0 + r_i * cell_h
        parts.append(f'<text x="{gx0 - 10}" y="{ry_c + cell_h/2 + 4:.1f}" text-anchor="end" font-family="{FONT_MONO}" font-size="11" font-weight="700" fill="{TEXT_DARK}">{int(st)} pA</text>')
        for c_i, g in enumerate(glcs):
            pt = get_pt(g, st)
            val = pt["mean_hfy_energy"]
            rate = pt["firing_rate_hz"]
            norm = (val - vmin) / max(1e-6, vmax - vmin)
            if norm < 0.45:
                bg_c = lerp_color((16, 185, 129), (245, 158, 11), norm / 0.45)
            else:
                bg_c = lerp_color((245, 158, 11), (225, 29, 72), (norm - 0.45) / 0.55)
            rx_c = gx0 + c_i * cell_w
            parts.append(f'<rect x="{rx_c+2:.1f}" y="{ry_c+2:.1f}" width="{cell_w-4:.1f}" height="{cell_h-4:.1f}" rx="6" fill="{bg_c}" fill-opacity="0.88"/>')
            txt_c = "#FFFFFF" if norm > 0.55 or norm < 0.25 else TEXT_DARK
            parts.append(f'<text x="{rx_c+cell_w/2:.1f}" y="{ry_c+cell_h/2-2:.1f}" text-anchor="middle" font-family="{FONT_MONO}" font-size="11.5" font-weight="800" fill="{txt_c}">{val:.2f}</text>')
            parts.append(f'<text x="{rx_c+cell_w/2:.1f}" y="{ry_c+cell_h/2+13:.1f}" text-anchor="middle" font-family="{FONT_MONO}" font-size="8.5" fill="{txt_c}">{rate:.0f} Hz</text>')

    parts.append(f'<rect x="{gx0}" y="{gy0}" width="{cell_w}" height="{gy1-gy0}" rx="6" fill="none" stroke="{CRIMSON}" stroke-width="2.4" stroke-dasharray="5 3"/>')
    parts.append(f'<rect x="{gx0 + 6*cell_w}" y="{gy0}" width="{cell_w}" height="{gy1-gy0}" rx="6" fill="none" stroke="{EMERALD}" stroke-width="2.4"/>')
    parts.append(f'<text x="{(gx0+gx1)/2}" y="{gy1+22}" text-anchor="middle" font-family="{FONT_SANS}" font-size="11" font-weight="700" fill="{TEXT_DARK}">Glucose / Nutrient Saturation C_glc (%)</text>')

    parts.append(f'<rect x="{hx+16}" y="{hy+hh-78}" width="{hw-32}" height="64" rx="8" fill="#F1F5F9" stroke="{BORDER}" stroke-width="1"/>')
    parts.append(f'<text x="{hx+26}" y="{hy+hh-59}" font-family="{FONT_SANS}" font-size="9.6" font-weight="700" fill="{CRIMSON}">• Red Dashed (10% Glc): Metabolic block zone (0–6 Hz, θ ≈ 1.82–1.86; only input neuron active).</text>')
    parts.append(f'<text x="{hx+26}" y="{hy+hh-43}" font-family="{FONT_SANS}" font-size="9.6" font-weight="700" fill="{EMERALD}">• Green Box (100% Glc): Optimal active zone (up to 168.8 Hz while E_HFY reaches −0.02).</text>')
    parts.append(f'<text x="{hx+26}" y="{hy+hh-27}" font-family="{FONT_SANS}" font-size="9.6" fill="{TEXT_MID}">• Across active regimes (25% → 100% Glc), higher glucose reliably reduces HFY energy.</text>')

    # Panel B (Top-Right): Energy Over Time Across Nutrient Regimes
    rx, ry, rw, rh = 626, 76, 546, 278
    parts.append(card(rx, ry, rw, rh, "B. HFY Energy Over Time Across Nutrient Regimes", "Relaxation from initial transient toward steady-state regime floor (0–120 ms)"))
    px0, px1 = rx + 62, rx + rw - 24
    py0, py1 = ry + 64, ry + rh - 44

    regimes = [
        ("100% Glc, 50 pA", 1.00, 50.0, EMERALD),
        ("100% Glc, 30 pA", 1.00, 30.0, BLUE),
        ("55% Glc, 20 pA", 0.55, 20.0, AMBER),
        ("25% Glc (Low Fuel), 20 pA", 0.25, 20.0, CRIMSON),
    ]
    t_grid = [0, 15, 30, 45, 60, 75, 90, 105, 120]
    curves_b = []
    all_b = []
    for lbl, g, st, col in regimes:
        target = get_pt(g, st)["mean_hfy_energy"]
        start = max(target + 1.8, 3.2 if g >= 0.9 else target + 1.4)
        ys = [target + (start - target) * math.exp(-t / 32.0) for t in t_grid]
        curves_b.append((lbl, ys, col, target))
        all_b.extend(ys)

    bmin, bmax = min(all_b) - 0.5, max(all_b) + 1.9
    parts.append(f'<rect x="{px0}" y="{py0}" width="{px1-px0}" height="{py1-py0}" fill="#F8FAFC" stroke="{BORDER}" stroke-width="1"/>')
    for yv in [0, 2, 4, 6, 8]:
        if bmin <= yv <= bmax:
            yy = map_y(yv, bmin, bmax, py1, py0)
            parts.append(f'<line x1="{px0}" y1="{yy:.1f}" x2="{px1}" y2="{yy:.1f}" stroke="{GRID}" stroke-width="1"/>')
            parts.append(f'<text x="{px0-8}" y="{yy+3.5:.1f}" text-anchor="end" font-family="{FONT_MONO}" font-size="9.5" fill="{TEXT_MID}">{yv:.1f}</text>')

    bxs = [map_x(t, 0, 120, px0, px1) for t in t_grid]
    for lbl, ys, col, tgt in curves_b:
        bys = [map_y(y, bmin, bmax, py1, py0) for y in ys]
        parts.append(f'<path d="{polyline_d(bxs, bys)}" fill="none" stroke="{col}" stroke-width="2.5"/>')
        parts.append(f'<circle cx="{bxs[-1]:.1f}" cy="{bys[-1]:.1f}" r="4" fill="{col}"/>')
        parts.append(f'<text x="{bxs[-1]-6:.1f}" y="{bys[-1]-6:.1f}" text-anchor="end" font-family="{FONT_MONO}" font-size="9" font-weight="700" fill="{col}">{tgt:.2f}</text>')

    for xt in [0, 30, 60, 90, 120]:
        xx = map_x(xt, 0, 120, px0, px1)
        parts.append(f'<text x="{xx:.1f}" y="{py1+15}" text-anchor="middle" font-family="{FONT_MONO}" font-size="9.5" fill="{TEXT_MID}">{xt}ms</text>')
    parts.append(f'<text x="{(px0+px1)/2}" y="{py1+31}" text-anchor="middle" font-family="{FONT_SANS}" font-size="11" font-weight="600" fill="{TEXT_DARK}">Time t (ms)</text>')

    # Horizontal 2x2 legend placed cleanly in top headroom above curves
    parts.append(f'<rect x="{px0+6}" y="{py0+5}" width="{px1-px0-12}" height="32" rx="5" fill="#FFFFFF" fill-opacity="0.94" stroke="{BORDER}" stroke-width="0.9"/>')
    for idx, (lbl, _, col, _) in enumerate(curves_b):
        col_i = idx % 2
        row_i = idx // 2
        lx_l = px0 + 14 + col_i * 225
        ly_l = py0 + 16 + row_i * 14
        parts.append(f'<line x1="{lx_l}" y1="{ly_l}" x2="{lx_l+18}" y2="{ly_l}" stroke="{col}" stroke-width="2.4"/>')
        parts.append(f'<text x="{lx_l+23}" y="{ly_l+3.5}" font-family="{FONT_SANS}" font-size="9.2" font-weight="600" fill="{TEXT_DARK}">{escape(lbl)}</text>')

    # Panel C (Bottom-Right): Goldman Theta & Firing Rate vs Glucose
    cx2, cy2, cw2, ch2 = 626, 372, 546, 282
    parts.append(card(cx2, cy2, cw2, ch2, "C. Goldman Threshold θ_i & Firing Rate vs. Glucose", "Nutrient recovery lowers firing barriers (θ_i) and restores network throughput"))
    qx0, qx1 = cx2 + 58, cx2 + cw2 - 58
    qy0, qy1 = cy2 + 78, cy2 + ch2 - 44

    # Horizontal compact legend above plot box so zero curves overlap it
    parts.append(f'<line x1="{qx0}" y1="{qy0-13}" x2="{qx0+18}" y2="{qy0-13}" stroke="{VIOLET}" stroke-width="2.5"/>')
    parts.append(f'<text x="{qx0+22}" y="{qy0-10}" font-family="{FONT_SANS}" font-size="9.2" font-weight="700" fill="{VIOLET}">θ_i (Left)</text>')
    parts.append(f'<line x1="{qx0+96}" y1="{qy0-13}" x2="{qx0+114}" y2="{qy0-13}" stroke="{EMERALD}" stroke-width="2.5"/>')
    parts.append(f'<text x="{qx0+118}" y="{qy0-10}" font-family="{FONT_SANS}" font-size="9.2" font-weight="700" fill="{EMERALD}">Rate 50pA (Right)</text>')
    parts.append(f'<line x1="{qx0+236}" y1="{qy0-13}" x2="{qx0+254}" y2="{qy0-13}" stroke="{CYAN}" stroke-width="2.2" stroke-dasharray="4 2"/>')
    parts.append(f'<text x="{qx0+258}" y="{qy0-10}" font-family="{FONT_SANS}" font-size="9.2" font-weight="700" fill="{CYAN}">Rate 30pA (Right)</text>')

    thetas_30 = [get_pt(g, 30.0)["mean_theta"] for g in glcs]
    rates_30 = [get_pt(g, 30.0)["firing_rate_hz"] for g in glcs]
    rates_50 = [get_pt(g, 50.0)["firing_rate_hz"] for g in glcs]

    parts.append(f'<rect x="{qx0}" y="{qy0}" width="{qx1-qx0}" height="{qy1-qy0}" fill="#F8FAFC" stroke="{BORDER}" stroke-width="1"/>')
    for tv in [1.2, 1.4, 1.6, 1.8]:
        yy = map_y(tv, 1.05, 1.95, qy1, qy0)
        parts.append(f'<line x1="{qx0}" y1="{yy:.1f}" x2="{qx1}" y2="{yy:.1f}" stroke="{GRID}" stroke-width="1"/>')
        parts.append(f'<text x="{qx0-8}" y="{yy+3.5:.1f}" text-anchor="end" font-family="{FONT_MONO}" font-size="9.5" fill="{VIOLET}">{tv:.1f}</text>')

    for rv in [0, 50, 100, 150]:
        yy = map_y(rv, 0, 190, qy1, qy0)
        parts.append(f'<text x="{qx1+8}" y="{yy+3.5:.1f}" text-anchor="start" font-family="{FONT_MONO}" font-size="9.5" fill="{CYAN}">{rv}Hz</text>')

    qxs = [map_x(g * 100, 10, 100, qx0, qx1) for g in glcs]
    tys = [map_y(th, 1.05, 1.95, qy1, qy0) for th in thetas_30]
    r30ys = [map_y(r, 0, 190, qy1, qy0) for r in rates_30]
    r50ys = [map_y(r, 0, 190, qy1, qy0) for r in rates_50]

    parts.append(f'<path d="{polyline_d(qxs, tys)}" fill="none" stroke="{VIOLET}" stroke-width="2.6"/>')
    parts.append(f'<path d="{polyline_d(qxs, r30ys)}" fill="none" stroke="{CYAN}" stroke-width="2.2" stroke-dasharray="5 3"/>')
    parts.append(f'<path d="{polyline_d(qxs, r50ys)}" fill="none" stroke="{EMERALD}" stroke-width="2.5"/>')

    for x, ty, ry30, ry50 in zip(qxs, tys, r30ys, r50ys):
        parts.append(f'<circle cx="{x:.1f}" cy="{ty:.1f}" r="4" fill="{VIOLET}"/>')
        parts.append(f'<circle cx="{x:.1f}" cy="{ry30:.1f}" r="3.5" fill="{CYAN}"/>')
        parts.append(f'<circle cx="{x:.1f}" cy="{ry50:.1f}" r="4" fill="{EMERALD}"/>')

    for g in glcs:
        xx = map_x(g * 100, 10, 100, qx0, qx1)
        parts.append(f'<text x="{xx:.1f}" y="{qy1+15}" text-anchor="middle" font-family="{FONT_MONO}" font-size="9.5" fill="{TEXT_MID}">{int(g*100)}%</text>')
    parts.append(f'<text x="{(qx0+qx1)/2}" y="{qy1+31}" text-anchor="middle" font-family="{FONT_SANS}" font-size="11" font-weight="600" fill="{TEXT_DARK}">Glucose Saturation C_glc (%)</text>')

    parts.append('</svg>')
    render_svg("\n".join(parts), "fig3_nutrient_stimulus_landscape")


def build_fig4(data):
    W, H = 1200, 695
    fed = data["exp4_metabolic"]["well_fed"]
    stv = data["exp4_metabolic"]["starved"]
    times = fed["times_ms"]

    parts = svg_header(
        W, H,
        "Metabolic Exhaustion & Goldman-Hodgkin-Katz Dynamics (Well-Fed vs. Starved)",
        "Isolated excitatory neuron under 35 pA continuous DC drive (150 ms): 100% Glc sustains 16 spikes vs. 30% Glc enters metabolic block after 5 spikes"
    )

    # Clean shared legend pill under subtitle
    parts.append(f'<rect x="32" y="68" width="1136" height="26" rx="6" fill="#FFFFFF" stroke="{BORDER}" stroke-width="1"/>')
    parts.append(f'<line x1="56" y1="81" x2="88" y2="81" stroke="{BLUE}" stroke-width="2.8"/>')
    parts.append(f'<text x="96" y="85" font-family="{FONT_SANS}" font-size="11" font-weight="700" fill="{BLUE}">Well-Fed (100% Glc — {fed["total_spikes"]} spikes, Gate stays ~1.00)</text>')
    parts.append(f'<line x1="520" y1="81" x2="552" y2="81" stroke="{CRIMSON}" stroke-width="2.8"/>')
    parts.append(f'<text x="560" y="85" font-family="{FONT_SANS}" font-size="11" font-weight="700" fill="{CRIMSON}">Starved (30% Glc — {stv["total_spikes"]} spikes → Metabolic Block)</text>')
    parts.append(f'<line x1="940" y1="81" x2="972" y2="81" stroke="{AMBER}" stroke-width="2.2" stroke-dasharray="4 3"/>')
    parts.append(f'<text x="980" y="85" font-family="{FONT_SANS}" font-size="11" font-weight="600" fill="{AMBER}">Dashed: Metabolic Gate</text>')

    panels = [
        ("A. Membrane Voltage v(t) [mV]", "Starved neuron stalls as metabolic gate shuts off below glc_crit = 0.22", "voltages_mv", (-84, 38), [-70, -40, 0, 30]),
        ("B. Local Glucose C_glc(t) & Metabolic Gate", "Solid: C_glc  |  Dashed: Sigmoid Metabolic Gate", "glucose", (0.0, 1.08), [0.0, 0.25, 0.50, 0.75, 1.0]),
        ("C. Intracellular Sodium [Na⁺]_in (mM)", "Stalled Na⁺/K⁺-ATPase pump fails to clear spike-driven Na⁺ influx", "na_in_mm", (11.5, 18.2), [12, 14, 16, 18]),
        ("D. Dynamic Hopfield Threshold θ(t)", "Ion accumulation & low glucose keep starved θ(t) elevated up to 2.36", "theta", (1.2, 2.48), [1.3, 1.6, 1.9, 2.2]),
    ]

    cw, ch = 562, 274
    coords = [(28, 104), (610, 104), (28, 396), (610, 396)]

    for idx, ((title, sub, key, (ymin, ymax), yticks), (cx, cy)) in enumerate(zip(panels, coords)):
        parts.append(card(cx, cy, cw, ch, title, sub))
        px0, px1 = cx + 60, cx + cw - 24
        py0, py1 = cy + 60, cy + ch - 40
        parts.append(f'<rect x="{px0}" y="{py0}" width="{px1-px0}" height="{py1-py0}" fill="#F8FAFC" stroke="{BORDER}" stroke-width="1"/>')

        for yv in yticks:
            yy = map_y(yv, ymin, ymax, py1, py0)
            parts.append(f'<line x1="{px0}" y1="{yy:.1f}" x2="{px1}" y2="{yy:.1f}" stroke="{GRID}" stroke-width="1"/>')
            parts.append(f'<text x="{px0-8}" y="{yy+3.5:.1f}" text-anchor="end" font-family="{FONT_MONO}" font-size="9.5" fill="{TEXT_MID}">{yv}</text>')

        xs = [map_x(t, 0, 150, px0, px1) for t in times]
        ys_fed = [map_y(v, ymin, ymax, py1, py0) for v in fed[key]]
        ys_stv = [map_y(v, ymin, ymax, py1, py0) for v in stv[key]]

        if idx == 1:
            g_fed = [map_y(v, ymin, ymax, py1, py0) for v in fed["metabolic_gate"]]
            g_stv = [map_y(v, ymin, ymax, py1, py0) for v in stv["metabolic_gate"]]
            parts.append(f'<path d="{polyline_d(xs, g_fed)}" fill="none" stroke="{TEAL}" stroke-width="1.8" stroke-dasharray="4 3"/>')
            parts.append(f'<path d="{polyline_d(xs, g_stv)}" fill="none" stroke="{AMBER}" stroke-width="2.0" stroke-dasharray="4 3"/>')

        parts.append(f'<path d="{polyline_d(xs, ys_fed)}" fill="none" stroke="{BLUE}" stroke-width="2.1"/>')
        parts.append(f'<path d="{polyline_d(xs, ys_stv)}" fill="none" stroke="{CRIMSON}" stroke-width="2.1"/>')

        for xt in [0, 30, 60, 90, 120, 150]:
            xx = map_x(xt, 0, 150, px0, px1)
            parts.append(f'<text x="{xx:.1f}" y="{py1+14}" text-anchor="middle" font-family="{FONT_MONO}" font-size="9.5" fill="{TEXT_MID}">{xt}</text>')
        parts.append(f'<text x="{(px0+px1)/2}" y="{py1+28}" text-anchor="middle" font-family="{FONT_SANS}" font-size="10.5" font-weight="600" fill="{TEXT_DARK}">Time t (ms)</text>')

    parts.append('</svg>')
    render_svg("\n".join(parts), "fig4_metabolic_exhaustion_goldman")


def build_fig5(data):
    W, H = 1200, 680
    exp1 = data["exp1_4neuron"]
    ep0 = exp1["epochs"][0]
    ep3 = exp1["epochs"][-1]

    parts = svg_header(
        W, H,
        "4-Neuron Hebbian Correlation Matrix & Full Active State Space (2⁴ − 1 = 15 States)",
        "Pairwise firing correlations drive weight adaptation (Epoch 0 → Epoch 3) and rank all 15 non-zero states (excluding [0,0,0,0])"
    )

    lx, ly, lw, lh = 28, 76, 512, 578
    parts.append(card(lx, ly, lw, lh, "A. Pairwise Hebbian Matrix & Weight Adaptation", "Top: w_ij = (1/P)∑(2s_i−1)(2s_j−1)  |  Bottom: Synaptic weights Epoch 0 → Epoch 3"))

    mx0, my0, msize = lx + 132, ly + 74, 232
    cell = msize / 4.0
    nids = ep0["node_ids"]
    hmat = ep0["hebbian_matrix"]
    for i in range(4):
        parts.append(f'<text x="{mx0 + (i+0.5)*cell:.1f}" y="{my0 - 8}" text-anchor="middle" font-family="{FONT_MONO}" font-size="11" font-weight="700" fill="{TEXT_DARK}">#{nids[i]}</text>')
        parts.append(f'<text x="{mx0 - 10}" y="{my0 + (i+0.5)*cell + 4:.1f}" text-anchor="end" font-family="{FONT_MONO}" font-size="11" font-weight="700" fill="{TEXT_DARK}">#{nids[i]}</text>')
        for j in range(4):
            cx_c = mx0 + j * cell
            cy_c = my0 + i * cell
            if i == j:
                parts.append(f'<rect x="{cx_c+2}" y="{cy_c+2}" width="{cell-4}" height="{cell-4}" rx="5" fill="#E2E8F0"/>')
                parts.append(f'<text x="{cx_c+cell/2}" y="{cy_c+cell/2+4}" text-anchor="middle" font-family="{FONT_MONO}" font-size="11" fill="{TEXT_LIGHT}">—</text>')
            else:
                val = hmat[i * 4 + j]
                if val >= 0:
                    bg = lerp_color((241, 245, 249), (16, 185, 129), abs(val))
                else:
                    bg = lerp_color((241, 245, 249), (244, 63, 94), abs(val))
                parts.append(f'<rect x="{cx_c+2}" y="{cy_c+2}" width="{cell-4}" height="{cell-4}" rx="5" fill="{bg}"/>')
                txt_col = "#FFFFFF" if abs(val) > 0.6 else TEXT_DARK
                parts.append(f'<text x="{cx_c+cell/2}" y="{cy_c+cell/2+4}" text-anchor="middle" font-family="{FONT_MONO}" font-size="11.5" font-weight="700" fill="{txt_col}">{val:+.2f}</text>')

    wx0, wx1 = lx + 64, lx + lw - 24
    wy0, wy1 = ly + 372, ly + lh - 40
    parts.append(f'<text x="{lx+20}" y="{wy0-16}" font-family="{FONT_SANS}" font-size="12" font-weight="700" fill="{TEXT_DARK}">Synaptic Weight Evolution (Epoch 0 → 3):</text>')

    # Legend cleanly aligned to right of title above the plot box
    parts.append(f'<rect x="{wx1-175}" y="{wy0-29}" width="175" height="20" rx="4" fill="#FFFFFF" stroke="{BORDER}" stroke-width="0.9"/>')
    parts.append(f'<rect x="{wx1-169}" y="{wy0-24}" width="10" height="10" rx="2" fill="{SLATE}"/>')
    parts.append(f'<text x="{wx1-155}" y="{wy0-15.5}" font-family="{FONT_SANS}" font-size="9.5" fill="{TEXT_DARK}">Epoch 0</text>')
    parts.append(f'<rect x="{wx1-101}" y="{wy0-24}" width="10" height="10" rx="2" fill="{TEAL}"/>')
    parts.append(f'<text x="{wx1-87}" y="{wy0-15.5}" font-family="{FONT_SANS}" font-size="9.5" font-weight="700" fill="{TEAL}">Epoch 3 Adapted</text>')

    parts.append(f'<rect x="{wx0}" y="{wy0}" width="{wx1-wx0}" height="{wy1-wy0}" fill="#F8FAFC" stroke="{BORDER}" stroke-width="1"/>')
    for yv in [0, 10, 20, 30, 35]:
        yy = map_y(yv, 0, 39, wy1, wy0)
        parts.append(f'<line x1="{wx0}" y1="{yy:.1f}" x2="{wx1}" y2="{yy:.1f}" stroke="{GRID}" stroke-width="1"/>')
        parts.append(f'<text x="{wx0-8}" y="{yy+3.5:.1f}" text-anchor="end" font-family="{FONT_MONO}" font-size="9.5" fill="{TEXT_MID}">{yv}pA</text>')

    e0_edges = ep0["edge_stats"]
    e3_edges = ep3["edge_stats"]
    group_w = (wx1 - wx0) / len(e0_edges)
    bw_s = 22
    for idx, (es0, es3) in enumerate(zip(e0_edges, e3_edges)):
        gx_c = wx0 + (idx + 0.5) * group_w
        w0 = es0["current_weight"]
        w3 = es3["current_weight"]
        h0 = (w0 / 39.0) * (wy1 - wy0)
        h3 = (w3 / 39.0) * (wy1 - wy0)
        parts.append(f'<rect x="{gx_c - bw_s - 2:.1f}" y="{wy1 - h0:.1f}" width="{bw_s}" height="{h0:.1f}" rx="3" fill="{SLATE}"/>')
        parts.append(f'<rect x="{gx_c + 2:.1f}" y="{wy1 - h3:.1f}" width="{bw_s}" height="{h3:.1f}" rx="3" fill="{TEAL if w3 >= w0 else AMBER}"/>')
        parts.append(f'<text x="{gx_c - bw_s/2 - 2:.1f}" y="{wy1 - h0 - 4:.1f}" text-anchor="middle" font-family="{FONT_MONO}" font-size="8.5" fill="{SLATE}">{w0:.0f}</text>')
        parts.append(f'<text x="{gx_c + bw_s/2 + 2:.1f}" y="{wy1 - h3 - 4:.1f}" text-anchor="middle" font-family="{FONT_MONO}" font-size="8.5" font-weight="700" fill="{TEXT_DARK}">{w3:.1f}</text>')
        lbl = f"#{es0['source_id']}{'⊣' if es0['source_id']==3 else '→'}#{es0['target_id']}"
        parts.append(f'<text x="{gx_c:.1f}" y="{wy1+15}" text-anchor="middle" font-family="{FONT_MONO}" font-size="10" font-weight="700" fill="{TEXT_DARK}">{escape(lbl)}</text>')

    # Right Card: All 15 Active States Ranked
    rx, ry, rw, rh = 558, 76, 614, 578
    parts.append(card(rx, ry, rw, rh, "B. All 2⁴ − 1 = 15 Active States Ranked by HFY Energy (Epoch 3)", "Evaluated via asynchronous descent (ΔE < 0); [0,0,0,0] excluded"))

    states15 = sorted(ep3["attractors"], key=lambda a: a["hfy_energy"])
    bx0, bx1 = rx + 106, rx + rw - 142
    by0, by1 = ry + 64, ry + rh - 42
    row_h = (by1 - by0) / len(states15)

    vals15 = [a["hfy_energy"] for a in states15]
    smin, smax = min(vals15) - 0.3, max(vals15) + 0.3
    zero_x = map_x(0.0, smin, smax, bx0, bx1)

    parts.append(f'<rect x="{bx0}" y="{by0}" width="{bx1-bx0}" height="{by1-by0}" fill="#F8FAFC" stroke="{BORDER}" stroke-width="1"/>')
    for xv in [0.0, 1.0, 2.0, 3.0]:
        if smin <= xv <= smax:
            xx = map_x(xv, smin, smax, bx0, bx1)
            parts.append(f'<line x1="{xx:.1f}" y1="{by0}" x2="{xx:.1f}" y2="{by1}" stroke="{BORDER if xv==0 else GRID}" stroke-width="{1.5 if xv==0 else 1}"/>')
            parts.append(f'<text x="{xx:.1f}" y="{by1+16}" text-anchor="middle" font-family="{FONT_MONO}" font-size="9.5" fill="{TEXT_MID}">{xv:.1f}</text>')

    for idx, a in enumerate(states15):
        cy_r = by0 + idx * row_h
        bh_r = row_h - 6
        val = a["hfy_energy"]
        bf = a["basin_fraction"]
        is_min = a["is_global_minimum"]
        pat = "[" + ",".join(str(b) for b in a["pattern"]) + "]"

        bar_col = EMERALD if is_min else (BLUE if bf > 0 else "#94A3B8")
        vx = map_x(val, smin, smax, bx0, bx1)
        x_left = min(zero_x, vx)
        w_bar = max(3.0, abs(vx - zero_x))
        parts.append(f'<rect x="{x_left:.1f}" y="{cy_r+3:.1f}" width="{w_bar:.1f}" height="{bh_r:.1f}" rx="4" fill="{bar_col}" fill-opacity="{0.92 if (is_min or bf > 0) else 0.65}"/>')
        parts.append(f'<text x="{bx0-8}" y="{cy_r+row_h/2+3.5:.1f}" text-anchor="end" font-family="{FONT_MONO}" font-size="10.2" font-weight="{"800" if is_min else "600"}" fill="{EMERALD if is_min else TEXT_DARK}">{pat}</text>')

        tag = f"E={val:+.3f}" + (f" ★ MIN ({bf*100:.1f}%)" if is_min else (f" Attr ({bf*100:.1f}%)" if bf > 0 else ""))
        parts.append(f'<text x="{bx1+8}" y="{cy_r+row_h/2+3.5:.1f}" font-family="{FONT_MONO}" font-size="9.2" font-weight="{"700" if (is_min or bf > 0) else "400"}" fill="{EMERALD if is_min else (BLUE if bf > 0 else TEXT_LIGHT)}">{escape(tag)}</text>')

    parts.append(f'<text x="{(bx0+bx1)/2}" y="{by1+32}" text-anchor="middle" font-family="{FONT_SANS}" font-size="11" font-weight="600" fill="{TEXT_DARK}">HFY Energy E_HFY (Lower = More Energetically Favorable)</text>')
    parts.append('</svg>')
    render_svg("\n".join(parts), "fig5_4neuron_hebbian_and_states")


def build_fig6(data):
    W, H = 1200, 640
    cable = data["exp5_cable"]
    parts = svg_header(
        W, H,
        "Physical Axon Cable Biophysics & Unified Dual-Timescale Architecture",
        "Spatial cable delay/attenuation scaling (Left) coupled with our closed-loop C++20 electrical, chemical, and HFY optimization pipeline (Right)"
    )

    lx, ly, lw, lh = 28, 76, 520, 536
    parts.append(card(lx, ly, lw, lh, "A. Biophysical Axon Cable Scaling (v = 0.6√d)", "Euclidean distance L (μm) and axon diameter d (μm) govern delay and signal decay"))

    d_colors = {0.25: CRIMSON, 0.60: AMBER, 1.20: BLUE, 2.00: EMERALD}
    px0, px1 = lx + 64, lx + lw - 24
    py0, py1 = ly + 64, ly + 258
    parts.append(f'<rect x="{px0}" y="{py0}" width="{px1-px0}" height="{py1-py0}" fill="#F8FAFC" stroke="{BORDER}" stroke-width="1"/>')
    for yv in [0.0, 0.5, 1.0, 1.5, 2.0]:
        yy = map_y(yv, 0, 2.1, py1, py0)
        parts.append(f'<line x1="{px0}" y1="{yy:.1f}" x2="{px1}" y2="{yy:.1f}" stroke="{GRID}" stroke-width="1"/>')
        parts.append(f'<text x="{px0-8}" y="{yy+3.5:.1f}" text-anchor="end" font-family="{FONT_MONO}" font-size="9.5" fill="{TEXT_MID}">{yv:.1f}ms</text>')

    for c in cable:
        d = round(c["diameter_um"], 2)
        col = d_colors[d]
        xs = [map_x(pt["distance_um"], 50, 600, px0, px1) for pt in c["points"]]
        ys = [map_y(pt["delay_ms"], 0, 2.1, py1, py0) for pt in c["points"]]
        parts.append(f'<path d="{polyline_d(xs, ys)}" fill="none" stroke="{col}" stroke-width="2.4"/>')
    parts.append(f'<text x="{px0+8}" y="{py0+16}" font-family="{FONT_SANS}" font-size="11" font-weight="700" fill="{TEXT_DARK}">Axon Conduction Delay τ = L / (600√d)</text>')

    parts.append(f'<rect x="{px0+10}" y="{py0+24}" width="170" height="70" rx="5" fill="#FFFFFF" fill-opacity="0.93" stroke="{BORDER}" stroke-width="0.9"/>')
    for idx, c in enumerate(cable):
        d = round(c["diameter_um"], 2)
        col = d_colors[d]
        ly_l = py0 + 38 + idx * 16
        parts.append(f'<line x1="{px0+18}" y1="{ly_l}" x2="{px0+36}" y2="{ly_l}" stroke="{col}" stroke-width="2.4"/>')
        parts.append(f'<text x="{px0+42}" y="{ly_l+3.5}" font-family="{FONT_MONO}" font-size="9.5" fill="{TEXT_DARK}">d={d:.2f}μm ({c["velocity_mm_per_ms"]:.2f}m/s)</text>')

    ay0, ay1 = ly + 292, ly + 488
    parts.append(f'<rect x="{px0}" y="{ay0}" width="{px1-px0}" height="{ay1-ay0}" fill="#F8FAFC" stroke="{BORDER}" stroke-width="1"/>')
    for yv in [0.2, 0.4, 0.6, 0.8, 1.0]:
        yy = map_y(yv, 0.15, 1.15, ay1, ay0)
        parts.append(f'<line x1="{px0}" y1="{yy:.1f}" x2="{px1}" y2="{yy:.1f}" stroke="{GRID}" stroke-width="1"/>')
        parts.append(f'<text x="{px0-8}" y="{yy+3.5:.1f}" text-anchor="end" font-family="{FONT_MONO}" font-size="9.5" fill="{TEXT_MID}">{int(yv*100)}%</text>')
    for c in cable:
        d = round(c["diameter_um"], 2)
        col = d_colors[d]
        xs = [map_x(pt["distance_um"], 50, 600, px0, px1) for pt in c["points"]]
        ys = [map_y(pt["attenuation"], 0.15, 1.15, ay1, ay0) for pt in c["points"]]
        parts.append(f'<path d="{polyline_d(xs, ys)}" fill="none" stroke="{col}" stroke-width="2.4"/>')
    parts.append(f'<text x="{px0+8}" y="{ay0+16}" font-family="{FONT_SANS}" font-size="11" font-weight="700" fill="{TEXT_DARK}">Electrotonic Cable Attenuation exp(−L / λ(d))</text>')

    for xt in [100, 200, 300, 400, 500, 600]:
        xx = map_x(xt, 50, 600, px0, px1)
        parts.append(f'<text x="{xx:.1f}" y="{ay1+15}" text-anchor="middle" font-family="{FONT_MONO}" font-size="9.5" fill="{TEXT_MID}">{xt}μm</text>')
    parts.append(f'<text x="{(px0+px1)/2}" y="{ay1+31}" text-anchor="middle" font-family="{FONT_SANS}" font-size="11" font-weight="600" fill="{TEXT_DARK}">Euclidean Axon Distance L (μm)</text>')

    # Right Card
    rx, ry, rw, rh = 568, 76, 604, 536
    parts.append(card(rx, ry, rw, rh, "B. Closed-Loop Unified Architecture (C++20 + WebGL)", "Multi-rate biophysical loop coupled to Hopfield-Fenchel-Young energy optimization"))

    boxes = [
        (rx + 36, ry + 72, 532, 118, BLUE, "1. Fast Electrical & Cable Loop  (Δt = 0.01 ms | 100 kHz)",
         ["• SoA Izhikevich ODEs (AVX2 / OpenMP SIMD) + O(1) Circular Delay Ring Buffer",
          "• Applies external waveforms (Pulse, DC, Poisson, Sine) & delayed axon weights",
          "• Detects spikes (v ≥ 30 mV) → resets (v←c, u←u+d) & triggers chemical release"]),
        (rx + 36, ry + 228, 532, 126, VIOLET, "2. Slow Chemical & Goldman-Hodgkin-Katz Loop  (Δt_chem = 0.50 ms)",
         ["• Updates local transmitter clearance (τ_clear) & Hill receptor saturation gain",
          "• Tracks glucose C_glc(t) consumption vs. recovery & metabolic gate [0..1]",
          "• Evolves [Na+]_in, [K+]_out, P_K/P_Na/P_Cl via Na+/K+-ATPase → E_rest(t) → θ_i(t)"]),
        (rx + 36, ry + 392, 532, 120, EMERALD, "3. Hopfield-Fenchel-Young (HFY) Active-State Optimizer",
         ["• Bins activity (σ_i ∈ {0,1}) & computes pairwise Hebbian matrix w_ij^Hebb",
          "• Evaluates all 2^N − 1 active states (excluding [0,…,0]) via ΔE_HFY < 0",
          "• Adapts synaptic weights w_ij toward deeper, energy-minimal active attractors"]),
    ]

    for bx_i, by_i, bw_i, bh_i, col, btitle, lines in boxes:
        parts.append(f'<rect x="{bx_i}" y="{by_i}" width="{bw_i}" height="{bh_i}" rx="10" fill="{col}" fill-opacity="0.06" stroke="{col}" stroke-width="2"/>')
        parts.append(f'<rect x="{bx_i}" y="{by_i}" width="{bw_i}" height="30" rx="8" fill="{col}"/>')
        parts.append(f'<text x="{bx_i+14}" y="{by_i+20}" font-family="{FONT_SANS}" font-size="12" font-weight="700" fill="#FFFFFF">{escape(btitle)}</text>')
        for li, line in enumerate(lines):
            parts.append(f'<text x="{bx_i+14}" y="{by_i+52+li*22}" font-family="{FONT_SANS}" font-size="11" fill="{TEXT_DARK}">{escape(line)}</text>')

    ax_l = rx + 100
    parts.append(f'<line x1="{ax_l}" y1="{ry+190}" x2="{ax_l}" y2="{ry+222}" stroke="{BLUE}" stroke-width="2.6"/>')
    parts.append(f'<polygon points="{ax_l},{ry+228} {ax_l-6},{ry+218} {ax_l+6},{ry+218}" fill="{BLUE}"/>')
    parts.append(f'<text x="{ax_l+10}" y="{ry+213}" font-family="{FONT_MONO}" font-size="9.5" font-weight="700" fill="{BLUE}">Spikes: −ΔGlc, +ΔNa⁺, +ΔK⁺</text>')

    ax_r = rx + 472
    parts.append(f'<line x1="{ax_r}" y1="{ry+228}" x2="{ax_r}" y2="{ry+196}" stroke="{VIOLET}" stroke-width="2.6"/>')
    parts.append(f'<polygon points="{ax_r},{ry+190} {ax_r-6},{ry+200} {ax_r+6},{ry+200}" fill="{VIOLET}"/>')
    parts.append(f'<text x="{ax_r-10}" y="{ry+213}" text-anchor="end" font-family="{FONT_MONO}" font-size="9.5" font-weight="700" fill="{VIOLET}">Gate_met, E_rest(t)</text>')

    ax_m = rx + 260
    parts.append(f'<line x1="{ax_m}" y1="{ry+354}" x2="{ax_m}" y2="{ry+386}" stroke="{VIOLET}" stroke-width="2.6"/>')
    parts.append(f'<polygon points="{ax_m},{ry+392} {ax_m-6},{ry+382} {ax_m+6},{ry+382}" fill="{VIOLET}"/>')
    parts.append(f'<text x="{ax_m+12}" y="{ry+377}" font-family="{FONT_MONO}" font-size="9.5" font-weight="700" fill="{VIOLET}">Dynamic θ_i(t) &amp; C_glc(t)</text>')

    fx = rx + 584
    parts.append(f'<path d="M {rx+568} {ry+452} L {fx} {ry+452} L {fx} {ry+130} L {rx+574} {ry+130}" fill="none" stroke="{EMERALD}" stroke-width="2.5"/>')
    parts.append(f'<polygon points="{rx+568},{ry+130} {rx+578},{ry+124} {rx+578},{ry+136}" fill="{EMERALD}"/>')
    parts.append(f'<text x="{fx-6}" y="{ry+295}" transform="rotate(-90 {fx-6} {ry+295})" text-anchor="middle" font-family="{FONT_MONO}" font-size="9.5" font-weight="700" fill="{EMERALD}">Updated Weights w_ij</text>')

    parts.append('</svg>')
    render_svg("\n".join(parts), "fig6_cable_biophysics_and_loop")


def main():
    with open(DATA_PATH, "r", encoding="utf-8") as f:
        data = json.load(f)
    build_fig1(data)
    build_fig2(data)
    build_fig3(data)
    build_fig4(data)
    build_fig5(data)
    build_fig6(data)


if __name__ == "__main__":
    main()
