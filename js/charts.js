(function (global) {
  function drawRoundedBar(ctx, x, y, w, h, r) {
    if (h <= 0) return;
    const rad = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x, y + h);
    ctx.lineTo(x, y + rad);
    ctx.quadraticCurveTo(x, y, x + rad, y);
    ctx.lineTo(x + w - rad, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
    ctx.lineTo(x + w, y + h);
    ctx.closePath();
    ctx.fill();
  }

  function renderWeeklyChart(canvas, weeklyData) {
    if (!canvas || !weeklyData || !weeklyData.length) return;
    const rect = canvas.getBoundingClientRect();
    const width = Math.max(320, rect.width || 600);
    const height = 240;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    canvas.width = width * dpr;
    canvas.height = height * dpr;
    const ctx = canvas.getContext('2d');
    ctx.scale(dpr, dpr);

    ctx.clearRect(0, 0, width, height);

    const padL = 36;
    const padR = 16;
    const padT = 18;
    const padB = 34;
    const chartW = width - padL - padR;
    const chartH = height - padT - padB;

    const maxVal = Math.max(
      60,
      ...weeklyData.map((d) => Math.max(d.focusMins, d.reclaimedMins))
    );
    const ceilMax = Math.ceil(maxVal / 30) * 30;

    // Horizontal grid lines
    ctx.font = '11px Inter, system-ui, sans-serif';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (let i = 0; i <= 3; i++) {
      const val = Math.round((ceilMax / 3) * i);
      const y = padT + chartH - (val / ceilMax) * chartH;
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(width - padR, y);
      ctx.stroke();

      ctx.fillStyle = '#64748b';
      ctx.fillText(`${val}m`, padL - 8, y);
    }

    const groupW = chartW / weeklyData.length;
    const barW = Math.min(18, Math.max(9, groupW * 0.24));
    const gap = 5;

    weeklyData.forEach((d, idx) => {
      const cx = padL + groupW * idx + groupW / 2;
      const focusH = (d.focusMins / ceilMax) * chartH;
      const recH = (d.reclaimedMins / ceilMax) * chartH;

      ctx.fillStyle = '#34d399';
      drawRoundedBar(ctx, cx - barW - gap / 2, padT + chartH - focusH, barW, focusH, 5);

      ctx.fillStyle = '#818cf8';
      drawRoundedBar(ctx, cx + gap / 2, padT + chartH - recH, barW, recH, 5);

      ctx.fillStyle = '#94a3b8';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(d.label, cx, padT + chartH + 10);
    });
  }

  global.LockItCharts = { renderWeeklyChart };
})(window);
