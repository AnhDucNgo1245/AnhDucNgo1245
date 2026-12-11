// Builds a cyberpunk stats card (stats + streak + top languages) from the GitHub GraphQL API.
// Usage: GITHUB_TOKEN=... node .github/scripts/stats.mjs <login> <out.svg>
import { writeFileSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";

const login = process.argv[2] || "AnhDucNgo1245";
const out = process.argv[3] || "dist/stats.svg";
const token = process.env.GITHUB_TOKEN;

const query = `query($login: String!) {
  user(login: $login) {
    createdAt
    followers { totalCount }
    contributionsCollection {
      totalCommitContributions
      restrictedContributionsCount
      totalPullRequestContributions
      totalIssueContributions
      contributionCalendar { totalContributions weeks { contributionDays { date contributionCount } } }
    }
    repositoriesContributedTo(first: 50, contributionTypes: [COMMIT, PULL_REQUEST], includeUserRepositories: false) {
      totalCount
      nodes { languages(first: 6, orderBy: {field: SIZE, direction: DESC}) { edges { size node { name color } } } }
    }
    repositories(first: 100, ownerAffiliations: OWNER, isFork: false) {
      totalCount
      nodes { stargazerCount languages(first: 8, orderBy: {field: SIZE, direction: DESC}) { edges { size node { name color } } } }
    }
  }
}`;

const res = await fetch("https://api.github.com/graphql", {
  method: "POST",
  headers: { Authorization: `bearer ${token}`, "Content-Type": "application/json", "User-Agent": "profile-stats" },
  body: JSON.stringify({ query, variables: { login } }),
});
const json = await res.json();
if (!json.data?.user) throw new Error(JSON.stringify(json.errors || json));
const u = json.data.user;
const cc = u.contributionsCollection;

/* streaks over the last year */
const days = cc.contributionCalendar.weeks.flatMap((w) => w.contributionDays);
let longest = 0, run = 0;
for (const d of days) {
  run = d.contributionCount > 0 ? run + 1 : 0;
  longest = Math.max(longest, run);
}
let current = 0;
for (let i = days.length - 1; i >= 0; i--) {
  if (days[i].contributionCount > 0) current++;
  else if (i === days.length - 1) continue; // today may still be empty
  else break;
}

/* languages: own repos + team repos contributed to (square-root weighted so one huge repo can't dominate) */
const langs = new Map();
const add = (edges) =>
  edges.forEach(({ size, node }) => {
    const l = langs.get(node.name) || { name: node.name, color: node.color || "#94a3b8", size: 0 };
    l.size += Math.sqrt(size);
    langs.set(node.name, l);
  });
u.repositories.nodes.forEach((r) => add(r.languages.edges));
u.repositoriesContributedTo.nodes.forEach((r) => add(r.languages.edges));
const SKIP = new Set(["Makefile", "Dockerfile", "Shell", "Batchfile", "Procfile"]);
const top = [...langs.values()].filter((l) => !SKIP.has(l.name)).sort((a, b) => b.size - a.size).slice(0, 6);
const total = top.reduce((s, l) => s + l.size, 0) || 1;

const commits = cc.totalCommitContributions + cc.restrictedContributionsCount;
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;");

const STATS = [
  ["CONTRIBUTIONS · 1Y", cc.contributionCalendar.totalContributions, "#22d3ee"],
  ["COMMITS · 1Y", commits, "#e879f9"],
  ["PULL REQUESTS · 1Y", cc.totalPullRequestContributions, "#facc15"],
  ["TEAM REPOS", u.repositoriesContributedTo.totalCount, "#a3e635"],
  ["PUBLIC REPOS", u.repositories.totalCount, "#38bdf8"],
  ["ACTIVE DAYS · 1Y", days.filter((d) => d.contributionCount > 0).length, "#fb7185"],
];

const W = 900, H = 300;
let y0 = 86;
const statRows = STATS.map(([label, val, c], i) => {
  const col = i % 2, row = Math.floor(i / 2);
  const x = 34 + col * 190, y = y0 + row * 62;
  return `<g transform="translate(${x} ${y})"><g class="fade" style="animation-delay:${i * 0.12}s">
    <rect width="176" height="52" fill="${c}" fill-opacity="0.06" stroke="${c}" stroke-opacity="0.35"/>
    <rect width="3" height="52" fill="${c}"/>
    <text x="14" y="20" class="lbl">${label}</text>
    <text x="14" y="42" class="num" fill="${c}">${Number(val).toLocaleString("en-US")}</text>
  </g></g>`;
}).join("");

const streakX = 420;
const streak = `<g transform="translate(${streakX} 86)">
  <rect width="150" height="176" fill="#e879f9" fill-opacity="0.05" stroke="#e879f9" stroke-opacity="0.35"/>
  <text x="75" y="26" class="lbl" text-anchor="middle">CURRENT STREAK</text>
  <circle cx="75" cy="78" r="38" fill="none" stroke="#e879f9" stroke-opacity="0.2" stroke-width="5"/>
  <circle cx="75" cy="78" r="38" fill="none" stroke="url(#neon)" stroke-width="5" stroke-linecap="round" stroke-dasharray="200 40" class="spin" filter="url(#glow)"/>
  <text x="75" y="88" class="big" text-anchor="middle" fill="#fff">${current}</text>
  <text x="75" y="136" class="lbl" text-anchor="middle">DAYS</text>
  <line x1="20" y1="148" x2="130" y2="148" stroke="#e879f9" stroke-opacity="0.25"/>
  <text x="75" y="166" class="lbl" text-anchor="middle">LONGEST · <tspan fill="#facc15">${longest} DAYS</tspan></text>
</g>`;

let acc = 0;
const barW = 270;
const bar = top.map((l) => {
  const w = (l.size / total) * barW;
  const s = `<rect x="${acc}" width="${Math.max(w - 2, 1).toFixed(1)}" height="10" fill="${l.color}"/>`;
  acc += w;
  return s;
}).join("");
const legend = top.map((l, i) => {
  const y = 44 + i * 22;
  return `<g transform="translate(0 ${y})"><g class="fade" style="animation-delay:${0.3 + i * 0.1}s">
    <rect width="9" height="9" y="-8" fill="${l.color}"/>
    <text x="16" y="0" class="lang">${esc(l.name)}</text>
    <text x="${barW}" y="0" class="pct" text-anchor="end">${((l.size / total) * 100).toFixed(1)}%</text>
  </g></g>`;
}).join("");
const langBlock = `<g transform="translate(596 86)">
  <text x="0" y="8" class="lbl">TOP LANGUAGES</text>
  <g transform="translate(0 18)">${bar}</g>
  ${legend}
</g>`;

const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="GitHub stats for ${esc(login)}">
<defs>
  <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#050e1a"/><stop offset="1" stop-color="#140b26"/></linearGradient>
  <linearGradient id="neon" x1="0" x2="1"><stop offset="0" stop-color="#22d3ee"/><stop offset="0.5" stop-color="#e879f9"/><stop offset="1" stop-color="#facc15"/></linearGradient>
  <pattern id="grid" width="30" height="30" patternUnits="userSpaceOnUse"><path d="M30 0H0V30" fill="none" stroke="#22d3ee" stroke-opacity="0.06"/></pattern>
  <filter id="glow" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="3" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
</defs>
<style>
  .t { font: 800 18px 'Segoe UI', Arial, sans-serif; letter-spacing: 3px; }
  .lbl { font: 600 10px Consolas, Menlo, 'Courier New', monospace; letter-spacing: 1.8px; fill: #94a3b8; }
  .num { font: 800 20px 'Segoe UI', Arial, sans-serif; }
  .big { font: 900 30px 'Segoe UI', Arial, sans-serif; }
  .lang { font: 600 12px 'Segoe UI', Arial, sans-serif; fill: #e2e8f0; }
  .pct { font: 600 11px Consolas, Menlo, monospace; fill: #94a3b8; }
  .fade { opacity: 0; animation: fade 0.6s ease-out forwards; }
  .spin { transform-origin: 75px 78px; animation: spin 6s linear infinite; }
  .run { stroke-dasharray: 40 860; animation: run 4s linear infinite; }
  @keyframes fade { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: none; } }
  @keyframes spin { to { transform: rotate(360deg); } }
  @keyframes run { from { stroke-dashoffset: 900; } to { stroke-dashoffset: 0; } }
</style>
<rect width="${W}" height="${H}" rx="12" fill="url(#bg)"/>
<rect width="${W}" height="${H}" rx="12" fill="url(#grid)"/>
<text x="34" y="48" class="t" fill="url(#neon)">SYSTEM_STATUS</text>
<text x="236" y="48" class="lbl">// ${esc(login)} · updated ${new Date().toISOString().slice(0, 10)}</text>
<line x1="34" y1="62" x2="${W - 34}" y2="62" stroke="#22d3ee" stroke-opacity="0.2"/>
<line x1="34" y1="62" x2="${W - 34}" y2="62" stroke="#e879f9" stroke-width="2" class="run"/>
${statRows}
${streak}
${langBlock}
<path d="M14 34 V14 H34" fill="none" stroke="#22d3ee" stroke-width="2"/>
<path d="M${W - 14} ${H - 34} V${H - 14} H${W - 34}" fill="none" stroke="#e879f9" stroke-width="2"/>
<rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" rx="12" fill="none" stroke="#22d3ee" stroke-opacity="0.3"/>
</svg>`;

mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, svg);
console.log(`wrote ${out}: ${cc.contributionCalendar.totalContributions} contributions, streak ${current}/${longest}, langs ${top.map((l) => l.name).join(", ")}`);
