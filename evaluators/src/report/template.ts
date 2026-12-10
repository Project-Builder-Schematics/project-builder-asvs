// The page render.ts fills: {{name}} placeholders, inline CSS, nothing loaded from the network.
export const TEMPLATE = String.raw`<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:">
<title>{{title}}</title>
<style>
:root {
  --ink: #0A0A0C;
  --muted: #5B606B;
  --line: #E4E5E9;
  --surface: #F5F5F7;
  --bg: #FFFFFF;
  --violet: #7F56D9;
  --violet-tint: #F1ECFC;
  --violet-ink: #2C1C5F;
  --good: #15803D;
  --warn: #B45309;
  --bad: #B91C1C;
  --bar-good: #4ADE80;
  --bar-bad: #F87171;
  --bar-mut: #9AA0AB;
  --sans: Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif;
  --mono: "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
}
* { box-sizing: border-box; }
body { margin: 0; background: var(--bg); color: var(--ink); font-family: var(--sans); font-size: 16px; line-height: 1.45; }
main { max-width: 1100px; margin: 0 auto; padding: 48px 32px 96px; }
.eyebrow { margin: 0; font-family: var(--mono); font-size: 13px; letter-spacing: 2px; text-transform: uppercase; color: var(--muted); }
h1 { margin: 12px 0 0; font-size: 40px; line-height: 1.1; font-weight: 600; letter-spacing: -1.5px; }
h1 em { font-style: normal; color: var(--violet); }
h2 { margin: 0; font-size: 28px; font-weight: 600; letter-spacing: -0.8px; }
.meta { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 16px; margin-top: 32px; }
.card { background: var(--surface); border: 1px solid var(--line); border-radius: 16px; padding: 20px 24px; min-width: 0; }
.card .k { margin: 0; font-family: var(--mono); font-size: 12px; letter-spacing: 1.5px; text-transform: uppercase; color: var(--muted); }
.card .v { margin: 8px 0 0; font-size: 20px; font-weight: 600; overflow-wrap: anywhere; }
.heads { display: grid; grid-template-columns: 1fr 2fr; gap: 16px; margin-top: 16px; }
.big { margin: 8px 0 0; font-size: 56px; line-height: 1; font-weight: 600; letter-spacing: -2.5px; color: var(--violet); }
.big small { font-size: 24px; letter-spacing: -0.5px; color: var(--muted); font-weight: 400; }
.meter { height: 12px; margin-top: 16px; background: var(--line); border-radius: 6px; overflow: hidden; }
.meter span { display: block; height: 100%; background: var(--violet); }
.note { margin: 12px 0 0; color: var(--muted); font-size: 15px; }
table.totals { width: 100%; margin-top: 8px; border-collapse: collapse; }
table.totals th { text-align: left; font-family: var(--mono); font-size: 12px; font-weight: 400; letter-spacing: 1px; text-transform: uppercase; color: var(--muted); padding: 0 16px 8px 0; }
table.totals th.n, table.totals td.n { text-align: right; padding-right: 16px; font-variant-numeric: tabular-nums; }
table.totals td { border-top: 1px solid var(--line); padding: 8px 16px 8px 0; }
table.totals tr.sum td { font-weight: 600; }
.tag { font-family: var(--mono); font-size: 13px; letter-spacing: 1px; text-transform: uppercase; }
.tag.good { color: var(--good); } .tag.warn { color: var(--warn); } .tag.bad { color: var(--bad); } .tag.mut { color: var(--muted); }
.req { border-bottom: 1px solid var(--line); padding: 20px 0; }
.req .row { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; }
.req .id { font-weight: 600; font-size: 20px; letter-spacing: -0.4px; }
.req .chapter { color: var(--muted); font-size: 14px; }
.badge { display: inline-block; padding: 1px 10px; border-radius: 8px; font-family: var(--mono); font-size: 12px; letter-spacing: 0.5px; text-transform: uppercase; border: 1px solid var(--violet-ink); }
.badge.cli { background: var(--ink); color: var(--bg); border-color: var(--ink); }
.badge.llm { background: var(--violet-tint); color: var(--violet-ink); }
.badge.conf { border-color: var(--line); color: var(--muted); background: var(--bg); }
.req p.desc { margin: 8px 0 0; color: var(--muted); max-width: 90ch; }
ul.ev { margin: 12px 0 0; padding: 0; list-style: none; }
ul.ev li { margin-top: 6px; padding: 6px 12px; background: var(--surface); border-radius: 8px; font-size: 14px; overflow-wrap: anywhere; }
ul.ev code { font-family: var(--mono); font-size: 13px; color: var(--violet-ink); }
details { margin-top: 12px; }
summary { cursor: pointer; font-family: var(--mono); font-size: 13px; letter-spacing: 1px; text-transform: uppercase; color: var(--muted); }
details p { margin: 8px 0 0; max-width: 90ch; }
.summary { display: grid; grid-template-columns: repeat(4, 1fr); gap: 16px; margin-top: 32px; }
a.card.action { display: block; text-decoration: none; color: var(--ink); border-top: 4px solid var(--line); }
a.card.action:hover { border-color: var(--violet); }
a.card.action.fix { border-top-color: var(--bad); } a.card.action.confirm { border-top-color: var(--ink); }
a.card.action.investigate { border-top-color: var(--warn); } a.card.action.outside { border-top-color: var(--bar-mut); } a.card.action.unjudged { border-top-color: var(--line); }
a.card.action.fix .big { color: var(--bad); } a.card.action.empty .big { color: var(--muted); }
.legend { margin: 16px 0 0; color: var(--muted); font-size: 14px; max-width: 110ch; }
.legend b { color: var(--ink); font-weight: 600; }
section.action { margin-top: 56px; }
section.action header { display: flex; align-items: baseline; gap: 16px; border-bottom: 2px solid var(--ink); padding-bottom: 12px; }
section.action header .count { font-family: var(--mono); font-size: 16px; color: var(--muted); }
section.action > details > summary { list-style: none; text-transform: none; letter-spacing: normal; font-family: var(--sans); color: var(--ink); }
section.action > details > summary::-webkit-details-marker { display: none; }
section.action > details > summary h2::after { content: " +"; color: var(--muted); }
section.action > details[open] > summary h2::after { content: " -"; }
.callout { margin: 12px 0 0; padding: 10px 14px; background: var(--violet-tint); border-left: 3px solid var(--violet); border-radius: 8px; font-size: 14px; max-width: 110ch; }
.callout b { font-family: var(--mono); font-size: 12px; letter-spacing: 1px; text-transform: uppercase; color: var(--violet-ink); margin-right: 8px; }
p.zone, details.zone > summary { margin: 12px 0 0; font-family: var(--mono); font-size: 12px; letter-spacing: 1px; text-transform: uppercase; color: var(--muted); }
p.zone b, details.zone > summary b { color: var(--ink); margin-left: 6px; }
.about { margin-top: 72px; }
.about h2 { border-bottom: 2px solid var(--ink); padding-bottom: 12px; }
footer { margin-top: 64px; border-top: 1px solid var(--line); padding-top: 16px; font-family: var(--mono); font-size: 13px; color: var(--muted); }
@media (max-width: 900px) { .summary { grid-template-columns: repeat(2, 1fr); } }
@media (max-width: 720px) { .heads, .summary { grid-template-columns: 1fr; } h1 { font-size: 30px; } }
@media print { details { display: block; } details > * { display: block; } }
</style>
</head>
<body>
<main>
<p class="eyebrow">{{standard}} &middot; Level {{level}}</p>
<h1>Security requirements report: <em>{{targetName}}</em></h1>

<div class="summary" role="navigation" aria-label="Actions">{{summary}}</div>
<p class="legend"><b>How far to trust a verdict.</b> Source <b>CLI</b>: a deterministic evaluator; the same code always gives the same result. Source <b>LLM</b>: the agent's judgment from reading the code, with its confidence: <b>high</b> means it read the flow from entry point to sink, <b>medium</b> a targeted search, <b>low</b> an indication only. {{noAction}} requirements need no action and are collapsed at the end.</p>

{{sections}}

<section class="about">
<h2>About this evaluation</h2>
<div class="meta">
<div class="card"><p class="k">Standard</p><p class="v">{{standard}}</p></div>
<div class="card"><p class="k">Level</p><p class="v">L{{level}}</p></div>
<div class="card"><p class="k">Target</p><p class="v">{{target}}</p></div>
<div class="card"><p class="k">Scanned files</p><p class="v">{{scanned}}</p></div>
</div>
<div class="heads">
<div class="card">
<p class="k eyebrow">Covered by evaluators</p>
<p class="big">{{covered}}<small> / {{coverageTotal}}</small></p>
<div class="meter" role="img" aria-label="{{coveragePct}}% of requirements covered by evaluators"><span style="width:{{coveragePct}}%"></span></div>
<p class="note">{{coveragePct}}% of the requirements have an evaluator that checks them from code. The agent judges the rest.</p>
</div>
<div class="card">
<p class="k eyebrow">Verdicts by source</p>
{{totalsTable}}
</div>
</div>
</section>

<footer>Generated from {{sourceFile}}. This page loads nothing from the network.</footer>
</main>
</body>
</html>
`;
