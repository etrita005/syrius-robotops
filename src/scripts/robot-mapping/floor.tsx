import React from "react";

type Box = [number, number, number, number];
const blocks: Box[] = [
  [80, 72, 792, 6],
  [78, 73, 6, 395],
  [81, 466, 90, 6],
  [168, 466, 6, 58],
  [170, 520, 535, 6],
  [702, 493, 6, 32],
  [702, 491, 176, 6],
  [875, 328, 6, 166],
  [872, 74, 6, 188],
  [841, 260, 37, 5],
  [842, 324, 39, 5],
  [82, 180, 58, 5],
  [184, 180, 61, 5],
  [242, 75, 5, 110],
  [82, 334, 68, 5],
  [207, 334, 38, 5],
  [240, 334, 5, 54],
  [240, 431, 5, 90],
  [82, 379, 32, 20],
  [99, 414, 38, 32],
  [144, 414, 28, 32],
  [202, 89, 22, 48],
  [99, 98, 58, 18],
  [98, 127, 20, 24],
  [754, 75, 5, 108],
  [754, 182, 42, 5],
  [834, 182, 42, 5],
  [795, 88, 45, 22],
  [810, 119, 30, 30],
  [802, 366, 50, 35],
  [802, 409, 50, 29],
  [790, 450, 62, 25],
  [758, 328, 32, 5],
  [758, 328, 5, 86],
  [262, 83, 67, 16],
  [668, 83, 61, 16],
  [575, 485, 56, 33],
  [644, 485, 47, 33],
];
for (const x of [288, 399, 510, 621]) {
  for (const y of [138, 359]) {
    for (let i = 0; i < 4; i++) blocks.push([x, y + 26 * i, 49, 22]);
  }
}
for (const x of [183, 308, 660, 788]) {
  for (const y of [267, 326]) blocks.push([x, y, 10, 10]);
}

// A deterministic simulated scan. Stop each ray at the first wall or rack.
function laserReturns() {
  let d = "";
  for (let i = 0; i < 420; i++) {
    const angle = (i * Math.PI) / 210;
    const dx = Math.cos(angle);
    const dy = Math.sin(angle);
    let range = 205;
    for (const [x, y, w, h] of blocks) {
      const a = (x - 543) / dx,
        b = (x + w - 543) / dx;
      const c = (y - 308) / dy,
        e = (y + h - 308) / dy;
      const near = Math.max(Math.min(a, b), Math.min(c, e));
      if (near > 0 && near <= Math.min(Math.max(a, b), Math.max(c, e))) {
        range = Math.min(range, near);
      }
    }
    if (range >= 205 || i % 6 === 0) continue;
    const r = range - 3 + Math.sin(i * 2.4) * 1.8;
    d += `M${(543 + dx * r).toFixed(1)} ${(308 + dy * r).toFixed(1)}h.1`;
  }
  return d;
}

function scanNoise() {
  let d = "";
  for (const [x, y, w, h] of blocks) {
    for (let i = 0; i < w + h; i++) {
      const t = Math.sin(i * 72.3 + y) * 2.2 + Math.cos(i * x) * 1.5;
      const px = i < w ? x + i : x + (i % 2 ? w : 0) + t;
      const py = i < w ? y + (i % 2 ? h : 0) + t : y + i - w;
      d += `M${px.toFixed(1)} ${py.toFixed(1)}h1.2`;
    }
  }
  return d;
}

const noise = scanNoise();
const hits = laserReturns();
const markers = [
  [211, 264, 0],
  [365, 172, 90],
  [481, 216, 0],
  [582, 342, -90],
  [705, 219, 180],
  [354, 425, 0],
];

export function Floor({ mode }: { mode: "live" | "measure" | "frozen" | "png" }) {
  const png = mode === "png";
  const obstacles = png ? "preview-walls" : "live-walls";
  const dynamic = mode === "live" || mode === "measure";
  const angle = mode === "measure" ? 10 : 0;
  const wall = png ? "#080808" : "#202b37";
  return (
    <svg className="floor" viewBox="0 0 960 600" xmlns="http://www.w3.org/2000/svg">
      <defs>
        {!png && (
          <>
            <pattern id="grid" width="25" height="25" patternUnits="userSpaceOnUse">
              <path d="M25 0H0V25" stroke="#b4cde6" opacity=".16" fill="none" />
            </pattern>
            <pattern id="major" width="100" height="100" patternUnits="userSpaceOnUse">
              <rect width="100" height="100" fill="url(#grid)" />
              <path d="M100 0H0V100" stroke="#b4cde6" opacity=".2" fill="none" />
            </pattern>
            <clipPath id="local">
              <rect x="343" y="108" width="400" height="400" />
            </clipPath>
          </>
        )}
        <g id={obstacles}>
          {blocks.map(([x, y, w, h], i) => (
            <rect
              key={i}
              x={x}
              y={y}
              width={w}
              height={h}
              fill={Math.min(w, h) < 8 ? wall : png ? "#969696" : "#77818d"}
              stroke={wall}
              strokeWidth="2.6"
            />
          ))}
          <path d={noise} stroke={wall} strokeWidth="1.6" opacity=".68" />
        </g>
      </defs>
      <g transform={angle ? `rotate(${angle} 480 300)` : undefined}>
        <rect x="-2000" y="-2000" width="4960" height="4600" fill={png ? "#969696" : "url(#major)"} />
        <path
          d="M80 75H875V262L913 280L914 306L878 328V494H705V523H171V469H81Z"
          fill={png ? "white" : "#e6eaf0"}
        />
        <use href={`#${obstacles}`} />
        {!png && (
          <>
            <g clipPath="url(#local)">
              <path
                d="M331 326L357 205L379 171L366 103H570L593 143L631 101H742L692 214L768 273V385L704 433L677 397L605 512H448L411 468L374 500L345 411Z"
                fill="#30d5cf"
                opacity=".22"
              />
              <use href={`#${obstacles}`} />
            </g>
            <rect
              x="343"
              y="108"
              width="400"
              height="400"
              stroke="#007d79"
              strokeWidth="1.8"
              fill="none"
              strokeDasharray="7 5"
            />
            <path d="M343 108h95v23h-95Z" fill="#006b68" />
            <text x="354" y="124" fontSize="13" fill="white">
              Local map
            </text>
            <path d="M0 0H960V600H0Z" fill="url(#grid)" opacity=".46" />
          </>
        )}
        {mode === "measure" && (
          <path
            d="M189 309Q233 298 263 308L359 310Q370 310 370 332L371 446Q371 482 407 482H459Q485 482 485 450L481 279Q481 258 501 272L543 308"
            stroke="#6929c4"
            fill="none"
            strokeWidth="3"
            strokeDasharray="6 4"
          />
        )}
        {dynamic && (
          <>
            <path d={hits} stroke="white" strokeWidth="5.4" strokeLinecap="round" />
            <path d={hits} stroke="#ed4205" strokeWidth="3.9" strokeLinecap="round" />
            {markers.map(([x, y, angle]) => (
              <g key={x} transform={`translate(${x} ${y}) rotate(${angle})`}>
                <circle r="11" fill="white" stroke="#647481" strokeWidth=".7" />
                <path d="M0 0H17" stroke="#da1e28" strokeWidth="3" />
                <path d="M0 0V-17" stroke="#198038" strokeWidth="3" />
                <path d="M-4 0H4M0-4V4" stroke="#0043ce" strokeWidth="3" />
              </g>
            ))}
            <g transform="translate(543 308) rotate(-32)">
              <circle r="29" fill="#0f62fe" opacity=".16" />
              <circle r="20" fill="white" stroke="#0043ce" strokeWidth="2" />
              <circle r="17" fill="#0f62fe" />
              <path d="M-10 -10L14 0L-10 10L-5 0Z" fill="white" />
            </g>
          </>
        )}
        {mode === "measure" && (
          <g>
            <path d="M346 348L466 258" stroke="#1c2431" strokeWidth="5" />
            <path d="M346 348L466 258" stroke="#fddc69" strokeWidth="3" />
            {[
              [346, 348],
              [466, 258],
            ].map(([x, y], i) => (
              <g key={x}>
                <circle cx={x} cy={y} r="6" fill="#fddc69" stroke="#161616" strokeWidth="2" />
                <text x={x - 22} y={y + 5} fill="#161616" fontWeight="600" fontSize="16">
                  {i ? "B" : "A"}
                </text>
              </g>
            ))}
            <rect x="366" y="284" width="80" height="29" fill="#161616" />
            <text x="406" y="304" fill="#fddc69" textAnchor="middle" fontSize="15" fontWeight="600">
              6.00 m
            </text>
          </g>
        )}
      </g>
      {!png && (
        <g fill="white" fontSize="13">
          <g transform={angle ? `rotate(${angle} 36 555)` : undefined}>
            <path d="M36 555H69M36 555V522" fill="none" stroke="#e0e0e0" strokeWidth="1.6" />
            <text x="75" y="560">
              X
            </text>
            <text x="32" y="516">
              Y
            </text>
          </g>
          <path d="M851 548V556H901V548" fill="none" stroke="white" strokeWidth="2" />
          <text x="864" y="544">
            2 m
          </text>
        </g>
      )}
    </svg>
  );
}
