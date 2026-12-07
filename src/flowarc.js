export function startFlowArc(canvas, options = {}) {
  if (!canvas) return null;
  const ctx = canvas.getContext("2d", { alpha: false });
  if (!ctx) return null;

  const opts = {
    speed: options.speed ?? 1,
    spacing: options.spacing ?? 5,
    dotSize: options.dotSize ?? 6,
    archHeight: options.archHeight ?? 0.7,
    thickness: options.thickness ?? 1,
    brightness: options.brightness ?? 1
  };
  let width = 1;
  let height = 1;
  let time = 0;
  let raf = 0;
  let stopped = false;
  let paused = false;

  const resize = () => {
    width = Math.max(1, canvas.clientWidth || canvas.width);
    height = Math.max(1, canvas.clientHeight || canvas.height);
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  };

  const render = () => {
    ctx.fillStyle = "#030303";
    ctx.fillRect(0, 0, width, height);
    time += 0.015 * opts.speed;

    const centerX = width / 2;
    const archPeakY = height * 0.35;
    const archWidth = width * 1.5;
    const archHeight = height * opts.archHeight;
    ctx.globalCompositeOperation = "lighter";

    for (let x = 0; x < width; x += opts.spacing) {
      const normX = (x - centerX) / (archWidth / 2);
      const curveY = archPeakY + normX * normX * archHeight;
      for (let y = 0; y < height; y += opts.spacing) {
        const distanceToCurve = Math.abs(y - curveY);
        const thickness = (140 + (1 - Math.abs(normX)) * 80) * opts.thickness;
        if (distanceToCurve >= thickness) continue;
        let intensity = 1 - distanceToCurve / thickness;
        const waveX = Math.sin(x * 0.015 + time);
        const waveY = Math.cos(y * 0.02 + time);
        intensity = intensity * 0.7 + waveX * waveY * 0.3 * intensity;
        intensity *= Math.max(0, 1 - Math.pow(Math.abs(normX), 2.5));
        if (intensity <= 0.02) continue;

        let r = Math.min(255, 60 * intensity + 100 * Math.pow(intensity, 3));
        let g = Math.min(255, 20 * intensity + 60 * Math.pow(intensity, 4));
        let b = Math.min(255, 120 * intensity + 135 * Math.pow(intensity, 2));
        if (intensity > 0.7) {
          const boost = (intensity - 0.7) * 3.3;
          r = Math.min(255, r + 150 * boost);
          g = Math.min(255, g + 150 * boost);
          b = Math.min(255, b + 150 * boost);
        }
        ctx.fillStyle = `rgb(${Math.floor(r * opts.brightness)}, ${Math.floor(g * opts.brightness)}, ${Math.floor(b * opts.brightness)})`;
        ctx.fillRect(x, y, opts.dotSize * intensity, opts.dotSize * intensity);
      }
    }
    ctx.globalCompositeOperation = "source-over";
  };

  const tick = () => {
    if (stopped) return;
    if (paused) return;
    render();
    raf = requestAnimationFrame(tick);
  };

  const onResize = () => {
    resize();
    render();
  };

  resize();
  window.addEventListener("resize", onResize);
  raf = requestAnimationFrame(tick);

  return {
    stop() {
      stopped = true;
      paused = false;
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", onResize);
    },
    setActive(active) {
      if (stopped) return;
      if (active && paused) {
        paused = false;
        raf = requestAnimationFrame(tick);
      } else if (!active && !paused) {
        paused = true;
        cancelAnimationFrame(raf);
      }
    }
  };
}
