#!/usr/bin/env node
// Summarize run.mjs JSONL: per service/variant/mode, the cold first request
// (RIE init + first invoke, and client wall time) and the second request.
import { readFileSync } from 'node:fs';
const rows = process.argv.slice(2).flatMap(f =>
    readFileSync(f, 'utf8')
        .trim()
        .split('\n')
        .map(l => JSON.parse(l))
);
const stats = xs => {
    const s = [...xs].sort((a, b) => a - b);
    const med = s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
    return `${Math.round(med)} [${s[0]}–${s[s.length - 1]}]`;
};
const groups = new Map();
for (const r of rows) {
    const key = `${r.service} ${r.variant} ${r.mode}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(r);
}
console.log(
    '| service | variant | mode | n | errors | init ms | first invoke ms | init+first ms | first wall ms | second wall ms |'
);
console.log('|---|---|---|---|---|---|---|---|---|---|');
for (const [key, rs] of groups) {
    const init = rs.map(r => r.reports.find(p => p.phase === 'init')?.ms ?? 0);
    const inv = rs.map(r => r.reports.filter(p => p.phase === 'invoke')[0]?.ms ?? 0);
    const errors = rs.filter(r => r.first.status !== 200 || r.second.status !== 200).length;
    const [service, variant, mode] = key.split(' ');
    console.log(
        `| ${service} | ${variant} | ${mode} | ${rs.length} | ${errors} | ${stats(init)} | ${stats(inv)} | ${stats(init.map((x, i) => x + inv[i]))} | ${stats(rs.map(r => r.first.ms))} | ${stats(rs.map(r => r.second.ms))} |`
    );
}
