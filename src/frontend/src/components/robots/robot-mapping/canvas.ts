import { axes, distance, world, type Scene, type Layer, type Point } from "./scene";
export const defaults = {
  global: true,
  local: true,
  cloud: true,
  pose: true,
  markers: true,
  trail: false,
  opacity: 45,
};
export type Options = typeof defaults;

export function draw(canvas: HTMLCanvasElement, s: Scene, o: Options, cursor?: Point) {
  const ctx = canvas.getContext("2d")!;
  const w = canvas.clientWidth,
    h = canvas.clientHeight,
    dpr = window.devicePixelRatio;
  if (!w || !h) return;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = "#20272e";
  ctx.fillRect(0, 0, w, h);
  const v = s.view,
    p = s.pose();
  const maps = (["global", "local"] as const).filter((k) => o[k] && s.visibleMap(k, performance.now()));
  if (s.fit && maps.length) {
    const bounds = maps.map((k) => s.maps[k]!.g);
    const x = Math.min(...bounds.map((g) => g.origin[0])),
      y = Math.min(...bounds.map((g) => g.origin[1]));
    const X = Math.max(...bounds.map((g) => g.origin[0] + g.width * g.resolution)),
      Y = Math.max(...bounds.map((g) => g.origin[1] + g.height * g.resolution));
    v.x = (x + X) / 2;
    v.y = (y + Y) / 2;
    v.scale = 0.87 * Math.min(w / (X - x), h / (Y - y));
    v.angle = 0;
    s.fit = false;
  }
  if (s.follow && p) {
    v.x = p.x;
    v.y = p.y;
  }
  const scale = v.scale;
  const line = (a: Point, b: Point, color: string, width = 2) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = width / scale;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  };
  ctx.save();
  ctx.translate(w / 2, h / 2);
  ctx.rotate(v.angle);
  ctx.scale(scale, -scale);
  ctx.translate(-v.x, -v.y);
  const spacing = 10 ** Math.floor(Math.log10(110 / scale));
  const r = Math.hypot(w, h) / scale / 2;
  for (let i = -Math.ceil(r / spacing); i <= Math.ceil(r / spacing); i++) {
    const x = (i + Math.round(v.x / spacing)) * spacing;
    const y = (i + Math.round(v.y / spacing)) * spacing;
    line({ x, y: v.y - r }, { x, y: v.y + r }, "#303a43", 1);
    line({ x: v.x - r, y }, { x: v.x + r, y }, "#303a43", 1);
  }
  ctx.imageSmoothingEnabled = false;
  for (const k of maps) {
    const { image, g } = s.maps[k]!;
    const W = g.width * g.resolution,
      H = g.height * g.resolution;
    ctx.save();
    ctx.translate(g.origin[0], g.origin[1] + H);
    ctx.scale(1, -1);
    if (k === "local") ctx.globalAlpha = o.opacity / 100;
    ctx.drawImage(image, 0, 0, W, H);
    if (k === "local") {
      ctx.globalAlpha = 1;
      ctx.strokeStyle = "#08bdba";
      ctx.lineWidth = 2 / scale;
      ctx.setLineDash([6 / scale, 5 / scale]);
      ctx.strokeRect(0, 0, W, H);
    }
    ctx.restore();
  }
  if (o.trail && s.maps.global && s.visibleMap("global", performance.now())) {
    ctx.strokeStyle = "#8a3ffc";
    ctx.setLineDash([5 / scale, 4 / scale]);
    ctx.lineWidth = 2 / scale;
    ctx.beginPath();
    for (const a of s.maps.global.g.path) ctx.lineTo(a.x, a.y);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  if (o.cloud && s.laser) {
    ctx.fillStyle = "#fa4d56";
    const side = 3 / scale;
    for (const a of s.laser.points) ctx.fillRect(a.x - side / 2, a.y - side / 2, side, side);
  }
  if (o.markers)
    s.markers?.forEach((m) => {
      ctx.fillStyle = "#ffbd24";
      ctx.beginPath();
      ctx.arc(m.x, m.y, 5 / scale, 0, Math.PI * 2);
      ctx.fill();
      axes(m).forEach((a, i) => {
        const color = ["#da1e28", "#198038", "#0f62fe"][i];
        if (distance(m, a).length * scale < 1) {
          line({ x: m.x - 3 / scale, y: m.y }, { x: m.x + 3 / scale, y: m.y }, color);
          line({ x: m.x, y: m.y - 3 / scale }, { x: m.x, y: m.y + 3 / scale }, color);
        } else line(m, a, color, 3);
      });
    });
  if (o.pose && p) {
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(p.theta);
    ctx.scale(1 / scale, 1 / scale);
    ctx.fillStyle = "#0f62fe";
    ctx.strokeStyle = "#fff";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(18, 0);
    ctx.lineTo(-12, 12);
    ctx.lineTo(-6, 0);
    ctx.lineTo(-12, -12);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }
  if (cursor && s.measure.length < 2) {
    const r = 8 / scale;
    line({ x: cursor.x - r, y: cursor.y }, { x: cursor.x + r, y: cursor.y }, "#8a3ffc");
    line({ x: cursor.x, y: cursor.y - r }, { x: cursor.x, y: cursor.y + r }, "#8a3ffc");
  }
  const [a, b = cursor] = s.measure;
  if (a && b) {
    line(a, b, "#8a3ffc", 3);
    for (const p of [a, b]) {
      ctx.fillStyle = "#fff";
      ctx.strokeStyle = "#8a3ffc";
      ctx.beginPath();
      ctx.arc(p.x, p.y, 5 / scale, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }
  ctx.restore();
  ctx.font = "12px IBM Plex Mono, monospace";
  const bar = spacing * scale;
  ctx.fillStyle = "#161616df";
  ctx.fillRect(10, h - 50, Math.max(bar + 20, 75), 40);
  ctx.fillStyle = "#fff";
  ctx.fillText(String(spacing) + " m", 20, h - 32);
  ctx.fillRect(20, h - 23, bar, 2);
  ctx.save();
  ctx.translate(w - 48, h - 48);
  ctx.rotate(v.angle);
  ctx.fillStyle = "#ff8389";
  ctx.fillRect(0, -1, 24, 2);
  ctx.fillText("X", 27, 4);
  ctx.fillStyle = "#6fdc8c";
  ctx.fillRect(-1, -24, 2, 24);
  ctx.fillText("Y", -3, -28);
  ctx.restore();
}
export function pick(canvas: HTMLCanvasElement, s: Scene, x: number, y: number) {
  const r = canvas.getBoundingClientRect();
  return world({ x: x - r.left - r.width / 2, y: y - r.top - r.height / 2 }, s.view);
}
export const layerNames: Record<Layer, string> = {
  global: "Global map",
  local: "Local map",
  pose: "Robot pose",
  cloud: "Laser cloud",
  markers: "Marker poses",
};
