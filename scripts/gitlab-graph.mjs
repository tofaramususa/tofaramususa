// Renders a GitLab contribution heatmap as SVG (light + dark) for the profile README.
// Data: GitLab's public calendar endpoint. No dependencies; needs Node 18+.
// Usage: node scripts/gitlab-graph.mjs [gitlab-username]

import { writeFile, mkdir } from "node:fs/promises";

const USER = process.argv[2] || process.env.GITLAB_USER || "tofara.mususa";
const OUT_DIR = new URL("../assets/", import.meta.url);

const res = await fetch(`https://gitlab.com/users/${encodeURIComponent(USER)}/calendar.json`, {
  headers: { Accept: "application/json", "User-Agent": "profile-graph" },
});
if (!res.ok) throw new Error(`GitLab calendar request failed: ${res.status}`);
const counts = await res.json(); // { "YYYY-MM-DD": n, ... }

// Grid: 53 weeks ending this week, Sunday-first columns, all in UTC.
const DAY = 86400000;
const now = new Date();
const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
const start = new Date(today.getTime() - (52 * 7 + today.getUTCDay()) * DAY);
const iso = (d) => d.toISOString().slice(0, 10);

const days = [];
for (let t = start.getTime(); t <= today.getTime(); t += DAY) {
  const d = new Date(t);
  days.push({ date: d, key: iso(d), n: counts[iso(d)] || 0 });
}
const total = days.reduce((s, d) => s + d.n, 0);

// Levels from quartiles of non-zero days, so the shading follows the data.
const nz = days.map((d) => d.n).filter(Boolean).sort((a, b) => a - b);
const q = (p) => nz[Math.min(nz.length - 1, Math.floor(p * nz.length))] || 1;
const cuts = [q(0.25), q(0.5), q(0.75)];
const level = (n) => (n === 0 ? 0 : n <= cuts[0] ? 1 : n <= cuts[1] ? 2 : n <= cuts[2] ? 3 : 4);

const THEMES = {
  // GitLab brand oranges; darker = more in light mode, brighter = more in dark mode.
  light: { text: "#57606a", empty: "#ebedf0", scale: ["#fdd8c2", "#fca26b", "#fc6d26", "#d13d16"] },
  dark: { text: "#8b949e", empty: "#161b22", scale: ["#4a2312", "#943d14", "#e2521c", "#fca326"] },
};

const CELL = 13, GAP = 3, STEP = CELL + GAP;
const LEFT = 34, TOP = 46;
const weeks = Math.ceil(days.length / 7);
const W = LEFT + weeks * STEP + 10;
const H = TOP + 7 * STEP + 34;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;");

function render(theme) {
  const t = THEMES[theme];
  const color = (l) => (l === 0 ? t.empty : t.scale[l - 1]);
  const out = [];
  out.push(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif" font-size="11">`,
    `<title>${total.toLocaleString("en-US")} contributions on GitLab in the last year</title>`,
    `<text x="${LEFT}" y="16" font-size="15" font-weight="600" fill="${t.text}">${total.toLocaleString("en-US")} contributions on GitLab in the last year</text>`
  );

  // Month labels at the first column whose week contains the 1st..7th of a month.
  let lastMonth = -1;
  for (let w = 0; w < weeks; w++) {
    const d = days[w * 7]?.date;
    if (!d) continue;
    const m = d.getUTCMonth();
    if (m !== lastMonth && d.getUTCDate() <= 7 && w < weeks - 2) {
      out.push(`<text x="${LEFT + w * STEP}" y="${TOP - 6}" fill="${t.text}">${MONTHS[m]}</text>`);
      lastMonth = m;
    } else if (lastMonth === -1) lastMonth = m;
  }
  [["Mon", 1], ["Wed", 3], ["Fri", 5]].forEach(([label, row]) =>
    out.push(`<text x="0" y="${TOP + row * STEP + 10}" fill="${t.text}">${label}</text>`)
  );

  days.forEach((d, i) => {
    const x = LEFT + Math.floor(i / 7) * STEP;
    const y = TOP + d.date.getUTCDay() * STEP;
    out.push(
      `<rect x="${x}" y="${y}" width="${CELL}" height="${CELL}" rx="2" fill="${color(level(d.n))}"><title>${esc(`${d.n} contribution${d.n === 1 ? "" : "s"} on ${d.key}`)}</title></rect>`
    );
  });

  // Legend, bottom right.
  const ly = TOP + 7 * STEP + 14;
  let lx = W - 10 - 5 * STEP - 34;
  out.push(`<text x="${lx - 30}" y="${ly + 10}" fill="${t.text}">Less</text>`);
  for (let l = 0; l <= 4; l++) out.push(`<rect x="${lx + l * STEP}" y="${ly}" width="${CELL}" height="${CELL}" rx="2" fill="${color(l)}"/>`);
  out.push(`<text x="${lx + 5 * STEP + 4}" y="${ly + 10}" fill="${t.text}">More</text>`);

  out.push(`</svg>`);
  return out.join("\n") + "\n";
}

await mkdir(OUT_DIR, { recursive: true });
for (const theme of Object.keys(THEMES)) {
  await writeFile(new URL(`gitlab-contributions-${theme}.svg`, OUT_DIR), render(theme));
}
console.log(`${USER}: ${total} contributions across ${days.filter((d) => d.n).length} days`);
