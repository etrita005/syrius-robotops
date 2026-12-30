import * as THREE from "three";
import type { NavigationMapProps, NavigationPoint } from "../../hooks/useNavigationControl";

type XY = { x: number; y: number };
interface Label extends XY {
  anchor: XY;
  width: number;
  points: NavigationPoint[];
}

const height = 44;
const coords = (p: NavigationPoint) => `${p.x.toFixed(2)}, ${p.y.toFixed(2)}`;

export function projectPoint(p: XY, camera: THREE.Camera, w: number, h: number): XY {
  const ndc = new THREE.Vector3(p.x, p.y, 0).project(camera);
  return { x: ((1 + ndc.x) * w) / 2, y: ((1 - ndc.y) * h) / 2 };
}

// Labels move independently of the geometry. Exact overlaps always require a choice.
export function placeLabels(nav: NavigationMapProps, camera: THREE.Camera, w: number, h: number): Label[] {
  const checked = new Set(nav.checkedIds);
  const priority = (p: NavigationPoint) =>
    p.id === nav.targetId ? 3 : p.id === nav.focusedId ? 2 : checked.has(p.id) ? 1 : 0;
  const labels: Label[] = [];
  const top = h > 200 ? 62 : 0;
  const bottom = Math.max(top, h - height - (h > 200 ? 42 : 0));
  for (const p of [...nav.points].sort((a, b) => priority(b) - priority(a))) {
    const anchor = projectPoint(p, camera, w, h);
    const { x, y } = anchor;
    if (x < 0 || x > w || y < 0 || y > h) continue;
    let nearest: Label | undefined;
    let distance = Infinity;
    for (const label of labels) {
      const d = Math.hypot(label.anchor.x - x, label.anchor.y - y);
      if (d < distance) {
        distance = d;
        nearest = label;
      }
    }
    const width = Math.min(
      w,
      230,
      Math.max(100, coords(p).length * 7 + 16, p.name.length * 10 + 16 + (p.id === nav.targetId ? 50 : 0)),
    );
    const right = x + 16;
    const left = x - width - 16;
    const clampX = (n: number) => Math.max(0, Math.min(w - width, n));
    const clampY = (n: number) => Math.max(top, Math.min(bottom, n));
    const options = [
      [right, y - height / 2],
      [left, y - height / 2],
      [x - width / 2, y - height - 16],
      [x - width / 2, y + 16],
      [right, y - height - 28],
      [left, y - height - 28],
      [right, y + 28],
      [left, y + 28],
    ];
    const spot =
      distance > 10 &&
      options
        .map(([a, b]) => ({ x: clampX(a), y: clampY(b) }))
        .find(
          (s) =>
            (x < s.x - 10 || x > s.x + width + 10 || y < s.y - 10 || y > s.y + height + 10) &&
            !labels.some((l) => s.x < l.x + l.width + 4 && s.x + width + 4 > l.x && Math.abs(l.y - s.y) < height + 4),
        );
    if (!spot && nearest) nearest.points.push(p);
    else labels.push({ ...(spot || { x: clampX(right), y: clampY(y) }), anchor, width, points: [p] });
  }
  return labels;
}

function createDots(nav: NavigationMapProps, ratio: number) {
  const geometry = new THREE.BufferGeometry();
  const checked = new Set(nav.checkedIds);
  geometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(
      nav.points.flatMap((p) => [p.x, p.y, 0]),
      3,
    ),
  );
  geometry.setAttribute(
    "flags",
    new THREE.Float32BufferAttribute(
      nav.points.flatMap((p) => [
        Number(checked.has(p.id)),
        Number(p.id === nav.focusedId),
        Number(p.id === nav.targetId),
      ]),
      3,
    ),
  );
  const dots = new THREE.Points(
    geometry,
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { diameter: { value: 26 * ratio } },
      vertexShader: `attribute vec3 flags;
      varying vec3 state;
      uniform float diameter;
      void main() {
        state = flags;
        gl_PointSize = diameter;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
      fragmentShader: `varying vec3 state;
      void main() {
        float r = length(gl_PointCoord - 0.5) * 26.0;
        vec3 blue = vec3(0.06, 0.38, 1.0);
        vec3 color = vec3(1.0);
        if (r < 5.0) color = mix(vec3(0.09), blue, state.x);
        else if (r > 6.5) {
          if (state.z > 0.5 && (r < 8.5 || (r > 10.0 && r < 12.0))) color = vec3(0.54, 0.25, 0.99);
          else if (state.y > 0.5 && r < 8.0) color = blue;
          else discard;
        }
        gl_FragColor = vec4(color, 1.0);
      }`,
    }),
  );
  dots.renderOrder = 80;
  return dots;
}

export class NavigationPointsLayer {
  private readonly root = document.createElement("div");
  private dots?: ReturnType<typeof createDots>;
  private nav?: NavigationMapProps;
  private frame = "";
  private expanded?: string;
  private labels: Label[] = [];

  constructor(
    private scene: THREE.Scene,
    private host: HTMLElement,
    private ratio: number,
  ) {
    this.root.className = "navigation-map";
    this.root.dataset.testid = "navigation-map-layer";
  }

  get hasPoints(): boolean {
    return !!this.dots;
  }

  update(nav?: NavigationMapProps) {
    if (!nav?.version || !nav.points.length) {
      this.clear();
      return;
    }
    const prev = this.nav;
    this.nav = nav;
    if (prev?.version !== nav.version) {
      this.expanded = undefined;
      this.root.replaceChildren();
    }
    if (
      prev?.points !== nav.points ||
      prev.version !== nav.version ||
      prev.focusedId !== nav.focusedId ||
      prev.targetId !== nav.targetId ||
      prev.checkedIds !== nav.checkedIds
    ) {
      this.releaseDots();
      this.dots = createDots(nav, this.ratio);
      this.scene.add(this.dots);
      this.frame = "";
    }
    if (prev?.disabled !== nav.disabled || prev?.active !== nav.active || prev?.disabledReason !== nav.disabledReason)
      this.frame = "";
    if (!this.root.parentNode) this.host.appendChild(this.root);
  }

  toggleCluster(id?: string) {
    this.expanded = this.expanded === id ? undefined : id;
    this.frame = "";
  }

  render(camera: THREE.Camera, robot?: XY, marker?: XY) {
    if (!this.nav) return;
    const w = this.host.clientWidth;
    const h = this.host.clientHeight;
    const frame = [
      w,
      h,
      ...camera.matrixWorldInverse.elements,
      ...camera.projectionMatrix.elements,
      robot?.x,
      robot?.y,
      marker?.x,
      marker?.y,
    ].join();
    if (frame === this.frame) return;
    this.frame = frame;
    for (const [key, point] of Object.entries({ robot, marker })) {
      const pos = point && projectPoint(point, camera, w, h);
      for (const axis of ["x", "y"] as const) {
        if (pos) this.root.setAttribute(`data-${key}-${axis}`, String(pos[axis]));
        else this.root.removeAttribute(`data-${key}-${axis}`);
      }
    }
    this.labels = placeLabels(this.nav, camera, w, h);
    const old = new Map(Array.from(this.root.children, (el) => [el.getAttribute("data-id"), el as HTMLElement]));
    for (const label of this.labels) {
      const { points, anchor, width, x, y } = label;
      const id = points[0].id;
      const box = old.get(id) ?? document.createElement("div");
      old.delete(id);
      box.dataset.id = id;
      box.dataset.testid = `navigation-map-label-${id}`;
      box.dataset.anchorX = String(anchor.x);
      box.dataset.anchorY = String(anchor.y);
      const expanded = points.length > 1 && this.expanded === id;
      box.className = `nav-label${expanded ? " expanded" : ""}`;
      const boxWidth = expanded ? Math.min(w, Math.max(width, 218)) : width;
      box.style.width = `${boxWidth}px`;
      box.style.transform = `translate(${x}px,${y}px)`;
      const dx = anchor.x - x - width / 2;
      const dy = anchor.y - y - height / 2;
      box.style.setProperty("--leader", `${Math.max(0, Math.hypot(dx, dy) - 7)}px`);
      box.style.setProperty("--angle", `${Math.atan2(dy, dx)}rad`);
      const key = JSON.stringify([
        points.map((p) => p.id),
        expanded,
        this.nav.version,
        this.nav.disabled,
        this.nav.active,
        this.nav.targetId,
        this.nav.disabledReason,
      ]);
      if (box.dataset.content !== key) {
        box.dataset.content = key;
        box.replaceChildren();
        const cluster = points.length > 1;
        if (cluster) box.append(this.row(points[0], this.nav, points.length));
        if (expanded || !cluster) {
          for (const p of points) box.append(this.row(p, this.nav));
        }
      }
      // Preserve keyboard focus when a different list row becomes highlighted.
      for (const row of box.children) {
        row.classList.toggle(
          "focused",
          row.getAttribute("data-point") === this.nav.focusedId && this.nav.focusedId !== null,
        );
      }
      if (!box.parentNode) this.root.appendChild(box);
      if (expanded) {
        box.style.maxHeight = `${Math.min(264, h - 104)}px`;
        const top = Math.max(62, Math.min(y, h - 42 - box.offsetHeight));
        box.style.transform = `translate(${Math.min(w - boxWidth, x)}px,${top}px)`;
      } else box.style.maxHeight = "";
    }
    for (const el of old.values()) el.remove();
  }

  private row(p: NavigationPoint, nav: NavigationMapProps, count?: number) {
    const row = document.createElement("div");
    row.className = "nav-label-row";
    row.dataset.point = p.id;
    row.classList.toggle("target", p.id === nav.targetId);
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.version = nav.version;
    button.dataset.testid = count ? "navigation-map-cluster" : `navigation-map-name-${p.id}`;
    if (count) {
      button.dataset.cluster = p.id;
      button.setAttribute("aria-expanded", String(this.expanded === p.id));
      button.textContent = `${count} points`;
    } else {
      button.dataset.point = p.id;
      button.textContent = p.name;
      button.setAttribute("aria-disabled", String(nav.disabled));
      button.tabIndex = nav.disabled ? -1 : 0;
    }
    button.title = count ? "Choose a point" : nav.disabled ? `${p.name}: ${nav.disabledReason}` : `Select ${p.name}`;
    const xy = document.createElement("span");
    if (!count) xy.dataset.testid = `navigation-map-coords-${p.id}`;
    xy.textContent = coords(p);
    row.append(button, xy);
    return row;
  }

  // Freeze the visible text and leader positions before the WebGL image loads asynchronously.
  snapshot() {
    if (!this.nav) return;
    const bounds = this.root.getBoundingClientRect();
    const labels = this.labels;
    const rows = Array.from(this.root.querySelectorAll<HTMLElement>(".nav-label-row")).flatMap((row) => {
      const rect = row.getBoundingClientRect();
      const clip = row.parentElement!.getBoundingClientRect();
      if (rect.bottom <= clip.top || rect.top >= clip.bottom) return [];
      const css = getComputedStyle(row);
      return [
        {
          x: rect.x - bounds.x,
          y: rect.y - bounds.y,
          width: rect.width,
          background: css.backgroundColor,
          border: css.borderColor,
          color: css.color,
          name: row.firstElementChild!.textContent,
          xy: row.lastElementChild!.textContent,
          target: row.classList.contains("target"),
        },
      ];
    });
    return (ctx: CanvasRenderingContext2D) => {
      ctx.save();
      ctx.scale(ctx.canvas.width / bounds.width, ctx.canvas.height / bounds.height);
      ctx.lineWidth = 1;
      ctx.strokeStyle = "#8d8d8d";
      for (const { anchor, x, y, width } of labels) {
        ctx.beginPath();
        ctx.moveTo(anchor.x, anchor.y);
        ctx.lineTo(x + width / 2, y + height / 2);
        ctx.stroke();
      }
      for (const row of rows) {
        const { x, y, width } = row;
        ctx.fillStyle = row.background;
        ctx.fillRect(x, y, width, height);
        ctx.strokeStyle = row.border;
        ctx.strokeRect(x, y, width, height);
        ctx.fillStyle = row.color;
        ctx.font = "13px IBM Plex Sans, sans-serif";
        ctx.fillText(row.name + (row.target ? "  Target" : ""), x + 7, y + 17, width - 14);
        ctx.font = "11px monospace";
        ctx.fillText(row.xy ?? "", x + 7, y + 35, width - 14);
      }
      ctx.restore();
    };
  }

  private releaseDots() {
    if (!this.dots) return;
    this.scene.remove(this.dots);
    this.dots.geometry.dispose();
    this.dots.material.dispose();
    this.dots = undefined;
  }

  clear() {
    this.releaseDots();
    this.root.remove();
    this.root.replaceChildren();
    this.nav = undefined;
    this.expanded = undefined;
    this.frame = "";
    this.labels = [];
  }
}
