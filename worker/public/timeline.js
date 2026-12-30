// Shows each library's memory or speed at the moment under the mouse, a finger or the arrow keys on /compare's time series.
const box = document.querySelector('.timeline');
const runs = JSON.parse(document.getElementById('long-run')?.textContent ?? '[]');

if (box && runs.length) {
  const long = Number(box.dataset.long);
  const panels = [...box.querySelectorAll('figure')].map((figure) => {
    const plot = figure.querySelector('.plot'), line = document.createElement('i'), tip = document.createElement('div');
    line.className = 'cursor';
    tip.className = 'readout';
    line.hidden = tip.hidden = true;
    plot.append(line, tip);
    plot.tabIndex = 0;
    plot.setAttribute('role', 'group');
    plot.setAttribute('aria-label', `${figure.querySelector('b').textContent}. Use the left and right arrow keys to read values.`);
    return { figure, plot, line, tip };
  });
  let at = 0;

  function hide() { for (const { line, tip } of panels) line.hidden = tip.hidden = true; }

  function show(seconds, on) {
    at = Math.max(0, Math.min(long, seconds));
    for (const { figure, plot, line, tip } of panels) {
      const { key, unit } = figure.dataset;
      const x = at / long * plot.clientWidth;
      line.hidden = false;
      line.style.left = `${x}px`;
      tip.hidden = plot !== on;
      if (tip.hidden) continue;
      const time = document.createElement('b');
      time.textContent = `${Math.floor(at / 60)} min ${String(Math.floor(at % 60)).padStart(2, '0')} s`;
      tip.replaceChildren(time, ...runs.map((run) => {
        const row = document.createElement('span'), dot = document.createElement('i'), value = document.createElement('em');
        // A group's figure covers the time up to its point.
        const point = run[key].find(([end]) => end >= at);
        dot.className = run.name;
        value.textContent = point ? `${Math.round(point[1])} ${unit}` : 'finished';
        row.append(dot, run.title, value);
        return row;
      }));
      tip.style.left = `${x + 14 + tip.offsetWidth > plot.clientWidth ? Math.max(0, x - 14 - tip.offsetWidth) : x + 14}px`;
    }
  }

  for (const { plot } of panels) {
    const move = (e) => { const { left, width } = plot.getBoundingClientRect(); show((e.clientX - left) / width * long, plot); };
    plot.addEventListener('pointermove', move);
    plot.addEventListener('pointerdown', move);
    plot.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') hide(); });
    plot.addEventListener('blur', hide);
    plot.addEventListener('keydown', (e) => {
      const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
      if (step) { e.preventDefault(); show(at + step * long / 100, plot); }
      if (e.key === 'Escape') hide();
    });
  }
  document.addEventListener('pointerdown', (e) => { if (!e.target.closest?.('.plot')) hide(); });
}
