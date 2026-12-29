"""Generate the original two-page academic demo PDF in a new file. No external fonts or artwork."""
import argparse
import math
from pathlib import Path
import pymupdf as fitz

LOGITS = (2.0, 1.0, 0.0)


def softmax(tau, logits=LOGITS):
    m = max(logits)
    exps = [math.exp((z - m) / tau) for z in logits]
    total = sum(exps)
    probs = [e / total for e in exps]
    free_energy = -(m + tau * math.log(total))
    entropy = -sum(p * math.log(p) for p in probs if p > 0)
    grad = probs[0] * (1.0 - probs[0]) / tau
    return probs, free_energy, entropy, grad


def peak_sensitivity():
    best_tau, best_grad = 0.5, 0.0
    for step in range(50, 2000):
        tau = step / 1000.0
        _, _, _, grad = softmax(tau)
        if grad > best_grad:
            best_tau, best_grad = tau, grad
    return best_tau, best_grad


def rgb(value):
    return tuple(c / 255 for c in bytes.fromhex(value))


INK = rgb("142B35")
TEAL = rgb("0F6B62")
TEAL_SOFT = rgb("E8F3F1")
ACCENT = rgb("B84E2F")
BLUE = rgb("2C6291")
GOLD = rgb("A6741A")
GRAY = rgb("526873")
RULE = rgb("CADAD8")
PANEL_BG = rgb("F6FAF9")
WHITE = (1.0, 1.0, 1.0)

WIDTH, HEIGHT = 595, 842
LEFT, RIGHT = 50, 545
CONTENT_W = RIGHT - LEFT


def draw_text(page, x, y, value, size=10.5, face="helv", color=INK, anchor=0.0):
    length = fitz.get_text_length(value, fontname=face, fontsize=size)
    x -= anchor * length
    assert x >= 0 and x + length <= WIDTH, f"Text out of bounds: {value}"
    page.insert_text((x, y), value, fontsize=size, fontname=face, color=color)


def draw_para(page, x, y, lines, max_w, size=10.5, face="tiro", color=INK, leading=1.42):
    for line in lines:
        assert fitz.get_text_length(line, fontname=face, fontsize=size) <= max_w + 1, f"Line overflow: {line}"
        draw_text(page, x, y, line, size=size, face=face, color=color)
        y += size * leading
    return y


def draw_section(page, y, roman, title):
    draw_text(page, LEFT, y, roman, size=9.5, face="hebo", color=TEAL)
    offset = max(24, fitz.get_text_length(roman, fontname="hebo", fontsize=9.5) + 9)
    draw_text(page, LEFT + offset, y, title, size=13.5, face="hebo", color=INK)
    page.draw_line((LEFT, y + 6), (RIGHT, y + 6), color=RULE, width=0.6)
    return y + 23


def draw_equation(page, y, expr, number):
    page.draw_rect((LEFT, y - 19, RIGHT, y + 11), fill=TEAL_SOFT, color=None)
    draw_text(page, WIDTH / 2, y, expr, size=12.5, face="tiit", color=INK, anchor=0.5)
    draw_text(page, RIGHT - 10, y, f"({number})", size=10.0, face="tiro", color=TEAL, anchor=1.0)
    return y + 27


def new_sheet(doc, number):
    page = doc.new_page(width=WIDTH, height=HEIGHT)
    draw_text(page, LEFT, 38, "PAPER STUDY WEB   /   ORIGINAL DEMO NOTE", size=8.2, face="hebo", color=TEAL)
    draw_text(page, RIGHT, 38, "STATISTICAL PHYSICS & ML", size=8.2, face="hebo", color=GRAY, anchor=1.0)
    page.draw_line((LEFT, 48), (RIGHT, 48), color=RULE, width=0.75)
    page.draw_line((LEFT, 796), (RIGHT, 796), color=RULE, width=0.75)
    draw_text(page, LEFT, 814, "Temperature Scaling in Softmax Attention", size=8.5, face="helv", color=GRAY)
    draw_text(page, RIGHT, 814, f"{number:02d}  /  02", size=8.5, face="hebo", color=TEAL, anchor=1.0)
    return page


def draw_figure_1(page):
    # Frame: (50, 500, 545, 730) -> cropped as fig-1
    top, bottom = 500, 730
    page.draw_rect((LEFT, top, RIGHT, bottom), fill=PANEL_BG, color=RULE, width=0.75)

    # Panel A (left): Weights p_i(tau) & normalized entropy H / ln 3
    ax0, ax1 = 92, 278
    ay0, ay1 = 540, 690
    tau_min, tau_max = 0.08, 3.2
    sx_a = lambda t: ax0 + (t - tau_min) / (tau_max - tau_min) * (ax1 - ax0)
    sy_a = lambda v: ay1 - v * (ay1 - ay0)

    draw_text(page, LEFT + 14, top + 19, "(a)  ATTENTION WEIGHTS & ENTROPY", size=8.3, face="hebo", color=INK)
    # Soft band for sensitive transition regime (tau in [0.35, 1.35])
    page.draw_rect((sx_a(0.35), ay0, sx_a(1.35), ay1), fill=TEAL_SOFT, color=None)
    draw_text(page, (sx_a(0.35) + sx_a(1.35)) / 2, ay0 + 11, "Transition", size=7.2, face="helv", color=TEAL, anchor=0.5)

    for v in (0.0, 0.25, 0.5, 0.75, 1.0):
        page.draw_line((ax0, sy_a(v)), (ax1, sy_a(v)), color=RULE, width=0.5)
        draw_text(page, ax0 - 6, sy_a(v) + 2.5, f"{v:.2f}", size=7.5, face="helv", color=GRAY, anchor=1.0)
    for t in (0.5, 1.0, 1.5, 2.0, 2.5, 3.0):
        page.draw_line((sx_a(t), ay1), (sx_a(t), ay1 + 3), color=GRAY, width=0.6)
        draw_text(page, sx_a(t), ay1 + 12, f"{t:g}", size=7.5, face="helv", color=GRAY, anchor=0.5)
    page.draw_line((ax0, ay0), (ax0, ay1), color=GRAY, width=0.8)
    page.draw_line((ax0, ay1), (ax1, ay1), color=GRAY, width=0.8)
    draw_text(page, (ax0 + ax1) / 2, ay1 + 25, "Temperature  tau  (logits z = 2, 1, 0)", size=8.0, face="hebo", color=GRAY, anchor=0.5)

    taus = [tau_min + i * (tau_max - tau_min) / 140 for i in range(141)]
    ln3 = math.log(3.0)
    pts_p1, pts_p2, pts_p3, pts_h = [], [], [], []
    for t in taus:
        probs, _, ent, _ = softmax(t)
        x = sx_a(t)
        pts_p1.append((x, sy_a(probs[0])))
        pts_p2.append((x, sy_a(probs[1])))
        pts_p3.append((x, sy_a(probs[2])))
        pts_h.append((x, sy_a(ent / ln3)))

    page.draw_polyline(pts_p1, color=TEAL, width=2.0)
    page.draw_polyline(pts_p2, color=BLUE, width=1.6)
    page.draw_polyline(pts_p3, color=GOLD, width=1.4)
    page.draw_polyline(pts_h, color=ACCENT, width=1.6, dashes="[3 2] 0")

    # Direct curve labels near right end
    draw_text(page, sx_a(2.82), sy_a(softmax(2.82)[0][0]) - 6, "p1", size=8.0, face="hebo", color=TEAL)
    draw_text(page, sx_a(2.82), sy_a(softmax(2.82)[0][1]) - 5, "p2", size=8.0, face="hebo", color=BLUE)
    draw_text(page, sx_a(2.82), sy_a(softmax(2.82)[0][2]) + 10, "p3", size=8.0, face="hebo", color=GOLD)
    draw_text(page, sx_a(2.05), sy_a(softmax(2.05)[2] / ln3) - 6, "H / ln 3", size=8.0, face="hebo", color=ACCENT)

    # Panel B (right): Gradient sensitivity dp1/dz1 = p1(1-p1)/tau
    bx0, bx1 = 334, 526
    by0, by1 = 540, 690
    g_max = 0.32
    sx_b = lambda t: bx0 + (t - tau_min) / (tau_max - tau_min) * (bx1 - bx0)
    sy_b = lambda g: by1 - (g / g_max) * (by1 - by0)

    draw_text(page, 314, top + 19, "(b)  SELF-SENSITIVITY  dp1 / dz1", size=8.3, face="hebo", color=INK)
    page.draw_rect((sx_b(0.35), by0, sx_b(1.35), by1), fill=TEAL_SOFT, color=None)

    for g in (0.0, 0.08, 0.16, 0.24, 0.32):
        page.draw_line((bx0, sy_b(g)), (bx1, sy_b(g)), color=RULE, width=0.5)
        draw_text(page, bx0 - 6, sy_b(g) + 2.5, f"{g:.2f}", size=7.5, face="helv", color=GRAY, anchor=1.0)
    for t in (0.5, 1.0, 1.5, 2.0, 2.5, 3.0):
        page.draw_line((sx_b(t), by1), (sx_b(t), by1 + 3), color=GRAY, width=0.6)
        draw_text(page, sx_b(t), by1 + 12, f"{t:g}", size=7.5, face="helv", color=GRAY, anchor=0.5)
    page.draw_line((bx0, by0), (bx0, by1), color=GRAY, width=0.8)
    page.draw_line((bx0, by1), (bx1, by1), color=GRAY, width=0.8)
    draw_text(page, (bx0 + bx1) / 2, by1 + 25, "Temperature  tau", size=8.0, face="hebo", color=GRAY, anchor=0.5)

    pts_g = [(sx_b(t), sy_b(softmax(t)[3])) for t in taus]
    page.draw_polyline(pts_g, color=ACCENT, width=2.1)

    tau_star, grad_star = peak_sensitivity()
    px, py = sx_b(tau_star), sy_b(grad_star)
    page.draw_line((px, py), (px, by1), color=ACCENT, dashes="[2.5 2.5] 0", width=0.8)
    page.draw_circle((px, py), 3.3, color=ACCENT, fill=ACCENT)
    page.draw_line((px + 4, py - 2), (px + 22, py - 12), color=ACCENT, width=0.7)
    draw_text(page, px + 26, py - 12, f"Peak  tau* = {tau_star:.2f}", size=8.0, face="hebo", color=ACCENT)
    draw_text(page, px + 26, py - 1, f"dp1/dz1 = {grad_star:.2f}", size=7.6, face="helv", color=ACCENT)

    draw_text(page, (sx_b(0.35) + sx_b(1.35)) / 2, by0 + 11, "Transition", size=7.2, face="helv", color=TEAL, anchor=0.5)
    draw_text(page, sx_b(0.11), by0 + 12, "Low-tau", size=6.8, face="helv", color=GRAY)
    draw_text(page, sx_b(0.11), by0 + 21, "saturated", size=6.8, face="helv", color=GRAY)
    draw_text(page, sx_b(2.22), by1 - 14, "High-tau flattened", size=7.2, face="helv", color=GRAY)


def draw_table_1(page, top):
    # Frame: (50, top, 545, top + 128) -> cropped as table-I
    cols = [LEFT, 142, 244, 344, 434, RIGHT]
    headers = ["Regime", "Weights p_i", "Entropy H", "Gap -F - max z", "Peak grad scale"]
    rows = [
        ["Low (tau << D)", "One-hot (~1, 0, ...)", "~ 0  (collapsed)", "~ 0  (tight)", "O(e^(-D/tau)/tau) -> 0"],
        ["Transition (~D)", "Ranked & smooth", "Intermediate", "O(tau)  moderate", "O(1 / D)  maximal"],
        ["High (tau >> D)", "Uniform (~1/K)", "-> ln K  (max)", "-> tau ln K", "O(1 / (K tau)) -> 0"],
    ]
    row_h = 28
    head_h = 26
    total_h = head_h + len(rows) * row_h + 18

    page.draw_rect((LEFT, top, RIGHT, top + total_h), fill=WHITE, color=RULE, width=0.8)
    page.draw_rect((LEFT, top, RIGHT, top + head_h), fill=TEAL_SOFT, color=None)
    page.draw_line((LEFT, top + head_h), (RIGHT, top + head_h), color=TEAL, width=0.9)

    for i, title in enumerate(headers):
        draw_text(page, cols[i] + 7, top + 16.5, title, size=8.3, face="hebo", color=INK)

    y = top + head_h
    for r_idx, row in enumerate(rows):
        if r_idx == 1:
            page.draw_rect((LEFT + 0.5, y, RIGHT - 0.5, y + row_h), fill=PANEL_BG, color=None)
        for i, cell in enumerate(row):
            face = "hebo" if i == 0 else "helv"
            color = TEAL if (r_idx == 1 and i == 0) else INK
            draw_text(page, cols[i] + 7, y + 17.5, cell, size=8.2, face=face, color=color)
        y += row_h
        if r_idx < len(rows) - 1:
            page.draw_line((LEFT, y), (RIGHT, y), color=RULE, width=0.5)

    draw_text(page, LEFT + 7, y + 12.5,
              "Notation: D = z_(1) - z_(2) is the top-two logit gap; K is the number of tokens.",
              size=7.6, face="tiit", color=GRAY)
    return top + total_h


def create(path):
    doc = fitz.open()
    doc.set_metadata({
        "title": "Temperature Scaling in Softmax Attention: Free-Energy Bounds and Gradient Saturation",
        "author": "Paper Study Web contributors",
    })

    # --- Page 1 ---
    p1 = new_sheet(doc, 1)
    draw_text(p1, LEFT, 80, "Temperature Scaling in Softmax Attention:", size=19.5, face="tibo", color=INK)
    draw_text(p1, LEFT, 103, "Free-Energy Bounds and Gradient Saturation", size=19.5, face="tibo", color=INK)
    draw_text(p1, LEFT, 123, "Paper Study Web contributors   |   Original Demo Manuscript (v1, MIT License)", size=9.2, face="helv", color=GRAY)

    # Abstract box
    p1.draw_rect((LEFT, 136, RIGHT, 208), fill=PANEL_BG, color=RULE, width=0.7)
    draw_text(p1, LEFT + 10, 152, "ABSTRACT", size=8.3, face="hebo", color=TEAL)
    draw_para(p1, LEFT + 10, 166, [
        "Softmax attention assigns weights to candidate scores through a single scalar temperature tau. Viewed as a",
        "Boltzmann distribution, softmax minimizes an exact free energy that smoothly bounds the hard maximum.",
        "We derive the tight log-sum-exp sandwich bound, compute the exact Jacobian sensitivity, and show why",
        "both overly sharp (low-tau) and overly flat (high-tau) attention suffer from vanishing gradients.",
    ], CONTENT_W - 20, size=9.6, face="tiro", color=INK, leading=1.35)

    y = draw_section(p1, 232, "I.", "Free-Energy Formulation and Bounds")
    y = draw_para(p1, LEFT, y, [
        "Given a vector of K candidate logits z = (z1, ..., zK) and a temperature tau > 0, the scaled softmax",
        "attention distribution assigns probability weight pi(tau) to entry i according to the Boltzmann law [1]:",
    ], CONTENT_W, size=10.3)
    y = draw_equation(p1, y + 12, "p_i(tau) = exp(z_i / tau) / sum_j exp(z_j / tau) ,     i = 1, ..., K", "1")
    y = draw_para(p1, LEFT, y + 2, [
        "Define the associated free energy F_tau(z) = -tau ln sum_j exp(z_j / tau). Negating F_tau(z) produces",
        "the scaled log-sum-exp operator, which tightly sandwiches the hard maximum score max_i z_i:",
    ], CONTENT_W, size=10.3)
    y = draw_equation(p1, y + 12, "max_i z_i  <=  -F_tau(z)  <=  max_i z_i + tau ln K", "2")
    y = draw_para(p1, LEFT, y + 2, [
        "As tau approaches zero, the upper error tau ln K vanishes and -F_tau(z) recovers the hard maximum.",
        "At finite tau, the gap -F_tau(z) - max_i z_i measures how strongly competing scores share attention mass.",
    ], CONTENT_W, size=10.3)

    y = draw_section(p1, 476, "II.", "Attention Regimes and Sensitivity Geometry")
    draw_figure_1(p1)
    draw_para(p1, LEFT, 745, [
        "FIG. 1. Softmax attention geometry for logits z = (2, 1, 0) as a function of temperature tau. (a) Attention",
        "weights p1, p2, p3 and normalized Shannon entropy H(tau) / ln 3 across the low-, transition-, and high-tau",
        "regimes from Eq. (1) [1]. (b) Self-sensitivity dp1/dz1 from Eq. (3) peaks inside the transition band and",
        "collapses toward zero in both the saturated low-tau and flattened high-tau limits [3].",
    ], CONTENT_W, size=9.2, face="tiro", color=GRAY, leading=1.32)

    # --- Page 2 ---
    p2 = new_sheet(doc, 2)
    draw_para(p2, LEFT, 74, [
        "TABLE I. Quantitative summary of the three temperature regimes for K scores with top-two logit gap",
        "D = z_(1) - z_(2). Staying near tau ~ D preserves ranked selectivity without collapsing gradients [2].",
    ], CONTENT_W, size=9.3, face="tiro", color=GRAY, leading=1.35)
    t_bottom = draw_table_1(p2, 108)

    y = draw_section(p2, t_bottom + 28, "III.", "Exact Jacobian and the Saturation Trap")
    y = draw_para(p2, LEFT, y, [
        "Differentiating Eq. (1) with respect to the raw scores yields the exact softmax Jacobian, whose entries",
        "scale inversely with tau and quadratically with the mixing probabilities:",
    ], CONTENT_W, size=10.3)
    y = draw_equation(p2, y + 12, "dp_i / dz_j  =  (1 / tau) * p_i * (delta_ij - p_j)", "3")
    y = draw_para(p2, LEFT, y + 2, [
        "Because 1/tau grows as tau decreases while p1(1 - p1) decays exponentially as exp(-D / tau), the diagonal",
        "sensitivity dp1/dz1 is strictly non-monotonic. Its peak occurs when tau is comparable to the logit gap D.",
        "In scaled dot-product attention, dividing query-key inner products by sqrt(d_k) keeps typical gaps D of",
        "order unity so that gradients remain in the sensitive transition band rather than saturating [2].",
    ], CONTENT_W, size=10.3)
    y = draw_para(p2, LEFT, y + 6, [
        "In practice, subtracting m = max_j z_j before exponentiating leaves Eq. (1) and Eq. (3) unchanged while",
        "preventing floating-point overflow at small tau. Together, Eqs. (2)-(3) explain both numerical stability",
        "and why temperature tuning trades sharpness directly against optimization responsiveness.",
    ], CONTENT_W, size=10.3)

    y = draw_section(p2, y + 22, "APP.", "Appendix: Free-Energy-Entropy Identity")
    y = draw_para(p2, LEFT, y, [
        "Differentiating F_tau(z) = -tau ln Z with respect to tau, where Z = sum_j exp(z_j / tau), connects the",
        "temperature slope of the free energy directly to the Shannon entropy H(p_tau) = -sum_i p_i ln p_i:",
    ], CONTENT_W, size=10.3)
    y = draw_equation(p2, y + 12, "-dF_tau(z) / dtau  =  ln Z - (1 / tau) sum_i p_i z_i  =  H(p_tau) >= 0", "A.1")
    y = draw_para(p2, LEFT, y + 2, [
        "Since H(p_tau) >= 0, the soft maximum -F_tau(z) increases monotonically with tau. Its slope equals the",
        "exact uncertainty of the attention weights, linking thermodynamic free energy to attention dispersion [1].",
    ], CONTENT_W, size=10.3)

    p2.draw_line((LEFT, 682), (RIGHT, 682), color=RULE, width=0.75)
    draw_text(p2, LEFT, 700, "REFERENCES", size=9.2, face="hebo", color=TEAL)
    draw_para(p2, LEFT, 718, [
        "[1] E. T. Jaynes, Information Theory and Statistical Mechanics, Physical Review 106, 620-630 (1957).",
        "[2] A. Vaswani et al., Attention Is All You Need, Advances in Neural Information Processing Systems 30 (2017).",
        "[3] Paper Study Web contributors, Companion Figure & Verification Script, examples/make_demo.py (2026).",
    ], CONTENT_W, size=9.1, face="tiro", color=GRAY, leading=1.55)

    with path.open("xb") as out:
        out.write(doc.tobytes(garbage=4, deflate=True, no_new_id=True))
    doc.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    create(parser.parse_args().output)
