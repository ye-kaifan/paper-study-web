window.examples = {
  temperature(host) {
    const logits = [2.0, 1.0, 0.0];
    const labels = ['z₁ = 2.0', 'z₂ = 1.0', 'z₃ = 0.0'];
    const colors = ['var(--teal)', '#2c6291', '#a6741a'];
    const ln3 = Math.log(3);

    const wrap = document.createElement('div');
    wrap.style.cssText = 'margin:10px 0 4px;padding:12px 14px;border:1px solid var(--line);border-radius:10px;background:var(--soft)';

    const top = document.createElement('div');
    top.style.cssText = 'display:flex;justify-content:space-between;align-items:center;gap:8px;font-size:13px;font-weight:600';
    const title = document.createElement('span');
    title.textContent = '交互演示 · 调节温度 τ';
    const badge = document.createElement('span');
    badge.style.cssText = 'font-size:11.5px;padding:2px 8px;border-radius:999px;border:1px solid var(--line);font-weight:600';
    top.append(title, badge);

    const input = document.createElement('input');
    input.type = 'range';
    input.min = '0.10';
    input.max = '3.20';
    input.step = '0.05';
    input.value = '0.65';
    input.setAttribute('aria-label', '温度 τ');
    input.style.cssText = 'display:block;width:100%;accent-color:var(--teal);margin:10px 0 8px;cursor:pointer';

    const bars = document.createElement('div');
    bars.style.cssText = 'display:grid;gap:6px;margin:8px 0 10px';
    const fills = [];
    const pcts = [];
    labels.forEach((text, i) => {
      const row = document.createElement('div');
      row.style.cssText = 'display:grid;grid-template-columns:56px 1fr 48px;align-items:center;gap:8px;font-size:12px';
      const name = document.createElement('span');
      name.textContent = text;
      name.style.cssText = 'color:var(--muted);font-variant-numeric:tabular-nums';
      const track = document.createElement('div');
      track.style.cssText = 'height:8px;border-radius:999px;background:var(--line);overflow:hidden';
      const fill = document.createElement('div');
      fill.style.cssText = 'height:100%;border-radius:999px;transition:width .08s;background:' + colors[i];
      track.append(fill);
      const pct = document.createElement('span');
      pct.style.cssText = 'text-align:right;font-variant-numeric:tabular-nums';
      row.append(name, track, pct);
      bars.append(row);
      fills.push(fill);
      pcts.push(pct);
    });

    const output = document.createElement('output');
    output.style.cssText = 'display:block;font-size:12.5px;line-height:1.65;color:var(--ink);font-variant-numeric:tabular-nums';

    const update = () => {
      const tau = input.valueAsNumber;
      const m = 2.0;
      const exps = logits.map(z => Math.exp((z - m) / tau));
      const sum = exps.reduce((a, b) => a + b, 0);
      const probs = exps.map(e => e / sum);
      const softMax = m + tau * Math.log(sum);
      const entropy = -probs.reduce((a, p) => a + (p > 0 ? p * Math.log(p) : 0), 0);
      const grad = probs[0] * (1 - probs[0]) / tau;

      probs.forEach((p, i) => {
        fills[i].style.width = (p * 100).toFixed(1) + '%';
        pcts[i].textContent = (p * 100).toFixed(1) + '%';
      });

      if (tau < 0.35) {
        badge.textContent = '低温饱和区';
        badge.style.color = '#b84e2f';
      } else if (tau <= 1.35) {
        badge.textContent = '灵敏过渡区';
        badge.style.color = 'var(--teal)';
      } else {
        badge.textContent = '高温均匀区';
        badge.style.color = 'var(--muted)';
      }

      output.textContent =
        'τ = ' + tau.toFixed(2) +
        ' · 归一化熵 H/ln3 = ' + (entropy / ln3).toFixed(2) +
        ' · 光滑最大值 −F = ' + softMax.toFixed(2) +
        ' · 自灵敏度 ∂p₁/∂z₁ = ' + grad.toFixed(3);
    };

    input.oninput = update;
    wrap.append(top, input, bars, output);
    host.append(wrap);
    update();
  }
};
