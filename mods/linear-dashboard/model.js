const deadline = issue => issue.due ?? "9999-99-99";
const importance = issue => issue.priority > 0 ? issue.priority : 5;
const labels = issue => [...issue.labels].sort((a, b) => a.localeCompare(b, "it"));
const urgent = (a, b) => importance(a) - importance(b) || deadline(a).localeCompare(deadline(b)) || a.key.localeCompare(b.key);

export function sortedIssues(issues, order) {
  return [...issues].sort((a, b) => {
    if (order === "deadline") return deadline(a).localeCompare(deadline(b)) || urgent(a, b);
    if (order === "label") {
      const first = labels(a)[0], second = labels(b)[0];
      return (first && second ? first.localeCompare(second, "it") : Number(!first) - Number(!second)) || urgent(a, b);
    }
    return urgent(a, b);
  });
}

export function visibleIssues(issues, hidden = new Set()) {
  return issues.filter(issue => !hidden.has(issue.projectId ?? ""));
}

export function projectGroups(issues, order) {
  const groups = new Map();
  for (const item of sortedIssues(issues, order)) {
    const id = item.projectId ?? "";
    if (!groups.has(id)) groups.set(id, { id, name: item.project ?? "Senza progetto", items: [] });
    groups.get(id).items.push(item);
  }
  return [...groups.values()].sort((a, b) => (Number(!a.id) - Number(!b.id)) || a.name.localeCompare(b.name, "it"));
}

export function isUnread(mention, now = Date.now()) {
  return !mention.readAt && !mention.archivedAt && !(Date.parse(mention.snoozedUntil ?? "") > now);
}

export function summarize(data, now = Date.now(), hidden) {
  const mentions = data?.mentions ?? [];
  const unread = mentions.filter(item => isUnread(item, now)).sort((a, b) => b.at.localeCompare(a.at));
  const urgent = sortedIssues(visibleIssues(data?.issues ?? [], hidden), "priority").slice(0, 3);
  return { urgent, latest: unread[0], unread: unread.length };
}

export function barWidth(windowWidth, connected) {
  if (!connected || windowWidth < 1000) return 119;
  if (windowWidth < 1350) return 335;
  if (windowWidth < 1750) return 515;
  return 750;
}

export function safeLinearLink(value) {
  return typeof value === "string" && /^https:\/\/(?:app\.)?linear\.app\//.test(value);
}
