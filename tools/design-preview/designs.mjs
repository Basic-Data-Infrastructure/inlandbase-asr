// Puts the design PRs on the assembled site: a section per label on the index, and routes per
// built design in staticwebapp.config.json. Reads build.sh's results on stdin:
//   [{ number, title, url, headRefOid, label, status: "ok" | "failed" }]
//
// Usage: node designs.mjs <site dir> < results.json
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const PORTALS = ["participant", "admin"];
const GROUPS = [
  { label: "design-review", heading: "In review", lead: "New designs, waiting for the product owner." },
  { label: "design-approved", heading: "Approved", lead: "Approved by the product owner, waiting for the backend." },
];

const siteDir = process.argv[2];
const designs = JSON.parse(readFileSync(0, "utf8") || "[]");

// PR titles are written by whoever opened the PR: never put one in the page unescaped.
const escapeHtml = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

function card(d) {
  const meta = `<a href="${escapeHtml(d.url)}">#${d.number}</a> at <code>${escapeHtml(d.headRefOid.slice(0, 9))}</code>`;
  if (d.status !== "ok") {
    return `    <div class="card failed">
      <div class="name">${escapeHtml(d.title)}</div>
      <div class="meta">${meta}. This design did not build; see the PR's latest design-preview-publish run.</div>
    </div>`;
  }
  const links = PORTALS.map((p) => `<a href="/designs/${d.number}/${p}/">${p === "admin" ? "Admin" : "Participant"} portal</a>`);
  return `    <div class="card">
      <div class="name">${escapeHtml(d.title)}</div>
      <div class="meta">${links.join(" · ")} · ${meta}</div>
    </div>`;
}

function section(group) {
  const members = designs.filter((d) => d.label === group.label);
  const body = members.length ? members.map(card).join("\n") : `    <p class="meta">None at the moment.</p>`;
  return `    <h2>${group.heading}</h2>
    <p class="lead">${group.lead}</p>
${body}`;
}

const indexPath = join(siteDir, "index.html");
const index = readFileSync(indexPath, "utf8");
if (!index.includes("<!-- designs -->")) throw new Error(`no <!-- designs --> placeholder in ${indexPath}`);
writeFileSync(indexPath, index.replace("<!-- designs -->", GROUPS.map(section).join("\n")));

// Each build is a single-page app under its own base path, so each needs its own fallback to its
// index.html; Static Web Apps cannot take the prefix from a wildcard. The routes go before the
// catch-all, which has to stay last.
const configPath = join(siteDir, "staticwebapp.config.json");
const config = JSON.parse(readFileSync(configPath, "utf8"));
const designRoutes = designs
  .filter((d) => d.status === "ok")
  .flatMap((d) =>
    PORTALS.flatMap((p) => {
      const base = `/designs/${d.number}/${p}`;
      return [
        { route: `${base}/*.{js,css,svg,png,jpg,ico,eot,woff,woff2,ttf,pdf,json,map}`, allowedRoles: ["authenticated"] },
        { route: `${base}/*`, rewrite: `${base}/index.html`, allowedRoles: ["authenticated"] },
      ];
    }),
  );
const catchAll = config.routes.findIndex((r) => r.route === "/*");
if (catchAll < 0) throw new Error(`no "/*" route in ${configPath}`);
config.routes.splice(catchAll, 0, ...designRoutes);
writeFileSync(configPath, `${JSON.stringify(config, null, 2)}\n`);

console.log(`designs: ${designs.filter((d) => d.status === "ok").length} built, ${designs.filter((d) => d.status !== "ok").length} failed`);
