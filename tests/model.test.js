import assert from "node:assert/strict";
import test from "node:test";
import { barWidth, projectGroups, safeLinearLink, sortedIssues, summarize, visibleIssues } from "../mods/linear-dashboard/model.js";

const tasks = [
  { key: "EX-1", priority: 0, due: "2026-12-03", labels: [], project: "Build", projectId: "x" },
  { key: "EX-2", priority: 1, due: null, labels: ["UI"], project: null },
  { key: "EX-3", priority: 2, due: "2026-12-01", labels: ["API", "UI"], project: "Build", projectId: "x" },
  { key: "EX-4", priority: 1, due: "2026-12-02", labels: ["Backend"], project: "Docs", projectId: "y" },
];
const keys = issues => issues.map(row => row.key);

test("priority, deadline and label orders handle missing values", () => {
  assert.deepEqual(keys(sortedIssues(tasks, "priority")), ["EX-4", "EX-2", "EX-3", "EX-1"]);
  assert.deepEqual(keys(sortedIssues(tasks, "deadline")), ["EX-3", "EX-4", "EX-1", "EX-2"]);
  assert.deepEqual(keys(sortedIssues(tasks, "label")), ["EX-3", "EX-4", "EX-2", "EX-1"]);
});

test("groups retain their names and keep the requested order within the project", () => {
  const groups = projectGroups(tasks, "label");
  assert.deepEqual(groups.map(group => group.name), ["Build", "Docs", "Senza progetto"]);
  assert.deepEqual(keys(groups[0].items), ["EX-3", "EX-1"]);
});

test("toolbar picks three assignments and the newest unread active mention", () => {
  const first = { at: "2026-11-25", id: "notification" };
  const mentions = [
    first, { at: "2026-11-26", readAt: "2026-11-26" },
    { at: "2026-11-27", archivedAt: "2026-11-27" },
    { at: "2026-11-28", snoozedUntil: "2026-12-01" },
    { at: "2026-11-24" },
  ];
  const out = summarize({ issues: tasks, mentions }, Date.parse("2026-11-29"));
  assert.deepEqual(keys(out.urgent), ["EX-4", "EX-2", "EX-3"]);
  assert.equal(out.latest, first);
  assert.equal(out.unread, 2);
});

test("the bar stays compact without an account and rejects untrusted links", () => {
  assert.ok(barWidth(1500, true) > barWidth(1500, false));
  assert.ok(barWidth(1500, true) > barWidth(850, true));
  assert.ok(safeLinearLink("https://linear.app/example/issue/EX-3"));
  assert.ok(!safeLinearLink("https://linear.app.example.test/issue"));
  assert.ok(!safeLinearLink("file:///Users/test"));
});

test("project exclusions affect issue groups and toolbar priorities without filtering mentions", () => {
  const hidden = new Set(["x", ""]);
  const mention = { at: "2026-11-28", id: "notification" };
  const assignments = visibleIssues(tasks, hidden);
  assert.deepEqual(keys(assignments), ["EX-4"]);
  assert.deepEqual(projectGroups(assignments, "priority").map(group => group.name), ["Docs"]);
  const summary = summarize({ issues: tasks, mentions: [mention] }, Date.parse("2026-11-29"), hidden);
  assert.deepEqual(keys(summary.urgent), ["EX-4"]);
  assert.equal(summary.latest, mention);
  assert.deepEqual(keys(visibleIssues(tasks, new Set())), ["EX-1", "EX-2", "EX-3", "EX-4"]);
});
