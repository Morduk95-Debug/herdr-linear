import { View, div, svg } from "gpui-kit";
import { Checkbox, h_flex, v_flex, Input, InputState, Link } from "gpui-base";
import { appHome, checking, closeOverlay, exec, openOverlay, props, run, setShared, shared, theme, window } from "herdr";
import { barWidth, isUnread, projectGroups, safeLinearLink, summarize, visibleIssues } from "./model.js";

const MOD = "linear-dashboard";
const REVISION = "linear-dashboard.revision";
const PROJECT_PREFS = "linear-dashboard.hidden-projects";
const INTERVAL = 120000;
const SECURITY = "https://linear.app/settings/account/security";
const PRIORITIES = ["Senza priorità", "Urgente", "Alta", "Media", "Bassa"];
const ERRORS = {
  setup: "Collega il tuo account Linear per vedere issue e menzioni.",
  keychain: "Il Portachiavi non ha restituito la chiave Linear.",
  auth: "Linear ha rifiutato la chiave. Verifica che sia attiva e abbia accesso in lettura.",
  network: "Linear non è raggiungibile. Aggiorna per riprovare.",
  tls: "La connessione HTTPS a Linear non ha superato la verifica del certificato.",
  rate: "Linear ha raggiunto il limite di richieste. Riprova tra poco.",
  query: "Linear non è riuscito a caricare questa vista.",
};

let data = null;
let error = null;
let checkedAt = 0;
let pendingUntil = 0;
let revision = 0;
let detailCache = new Map();

function symbol(name, size = 15) {
  return svg(`mods/${MOD}/icons/${name}.svg`).size(size).flex_none();
}

function accountKey() {
  return data?.account?.every(Boolean) ? data.account.join("/") : null;
}

function hiddenProjects() {
  const key = accountKey();
  const ids = key ? shared(PROJECT_PREFS)?.[key] : null;
  return new Set(Array.isArray(ids) ? ids : []);
}

function saveHiddenProjects(ids, cx) {
  const key = accountKey();
  if (!key) return;
  const prefs = { ...shared(PROJECT_PREFS) };
  if (ids.size) prefs[key] = [...ids];
  else delete prefs[key];
  setShared(PROJECT_PREFS, prefs);
  cx.notify();
}

function button(t, id, label, action, { icon, selected, tip, height = 28 } = {}) {
  const activate = (event, cx) => { cx.stop_propagation(); action(cx, event); };
  return h_flex().id(id).h(height).px(8).gap(6).items_center().flex_none()
    .tab_index(0).cursor_pointer().text_size(12).text_color(selected ? t.accent : t.muted)
    .bg(selected ? t.selected : t.chrome).hover(style => style.bg(t.hover).text_color(t.foreground))
    .on_mouse_down("left", (_event, cx) => cx.stop_propagation()).on_click(activate)
    .on_key_down((event, cx) => { if (["enter", "space"].includes(event.key)) activate(event, cx); })
    .when(Boolean(tip), el => el.tooltip(tip))
    .when(Boolean(icon), el => el.child(symbol(icon)))
    .when(Boolean(label), el => el.child(label));
}

function linearLink(t, url, label) {
  if (!safeLinearLink(url)) return null;
  return Link.new("linear-external").href(url).px(9).h(30).gap(6).flex().items_center().flex_none()
    .cursor_pointer().text_size(12).text_color(t.accent).bg(t.selected)
    .hover(style => style.bg(t.hover)).child(symbol("external", 13)).child(label);
}

function openPanel(tab = "issues", id) {
  openOverlay({ mod: MOD, kind: "dialog", width: 0.86, height: 0.86, props: { tab, id } });
}

function textLine(s) {
  return (s ?? "").replace(/!\[([^\]]*)\]\([^)]+\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").replace(/\s+/g, " ").trim();
}

function simpleDate(value) {
  if (!value) return "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return `${value.slice(8)}/${value.slice(5, 7)}`;
  const when = new Date(value);
  return Number.isNaN(when.getTime()) ? "" : `${when.getDate()}/${when.getMonth() + 1}`;
}

function priorityColor(t, value) {
  return value === 1 ? t.blocked : value === 2 ? t.working : value > 0 ? t.accent : t.dim;
}

async function cli(extra = []) {
  const script = `${appHome()}/mods/${MOD}/client.py`;
  const result = await exec("python3", ["-I", script, ...extra], { timeout: 65000 });
  if (result.code !== 0) return { error: "query" };
  return JSON.parse(result.stdout);
}

function refresh(cx, force = false) {
  const now = Date.now();
  if (now < pendingUntil || (!force && checkedAt && now - checkedAt < INTERVAL)) return;
  pendingUntil = now + 68000;
  cx.notify();
  cx.spawn(async cx => {
    try {
      const result = await cli();
      error = result.error ?? null;
      if (!error) {
        const sameAccount = data?.account?.join("/") === result.account?.join("/");
        if (result.mentions === null && sameAccount) result.mentions = data?.mentions;
        if (!sameAccount) detailCache = new Map();
        data = result;
        const recent = summarize(data).latest;
        if (recent?.documentId && !detailCache.has(recent.id)) {
          try {
            detailCache.set(recent.id, await cli(["document", recent.documentId, recent.commentId ?? ""]));
          } catch {}
        }
      } else if (["auth", "setup"].includes(error)) {
        data = null;
        detailCache = new Map();
      }
    } catch {
      error = "network";
    } finally {
      checkedAt = Date.now();
      pendingUntil = 0;
      setShared(REVISION, ++revision);
      cx.notify();
    }
  });
}

function barCell(t, id, color, label, summary, action, title) {
  const activate = (_event, cx) => { cx.stop_propagation(); action(); };
  return h_flex().id(id).min_w(0).flex_1().h(26).px(6).gap(5).items_center().tab_index(0)
    .text_size(11).cursor_pointer().tooltip(title).hover(style => style.bg(t.hover))
    .on_mouse_down("left", (_event, cx) => cx.stop_propagation())
    .on_click(activate)
    .on_key_down((event, cx) => { if (["enter", "space"].includes(event.key)) activate(event, cx); })
    .child(div().flex_none().font_semibold().text_color(color).child(label))
    .when(Boolean(summary), el => el.child(div().min_w(0).truncate().text_color(t.muted).child(summary)));
}

export default class LinearDashboard extends View {
  init(_props, cx) {
    const spec = props() ?? {};
    if (!spec.bar) {
      this.tab = spec.tab === "mentions" ? "mentions" : "issues";
      this.selected = spec.id ?? null;
      this.order = localStorage.getItem("order") ?? "priority";
      this.onlyUnread = false;
      this.showProjects = false;
      this.query = InputState.new({ placeholder: "Cerca nel pannello" });
      this.query.on("change", (_event, cx) => cx.notify());
    }
    if (checking()) return;
    refresh(cx, !spec.bar && error === "setup");
    cx.timer.every(20000, cx => {
      if (window()?.visible === false) return;
      refresh(cx);
    });
  }

  renderBar(t) {
    const actualWidth = globalThis.window?.viewport_size()?.width ?? 1400;
    const width = barWidth(actualWidth, Boolean(data));
    const block = props()?.block;
    if (block && this.lastWidth !== width && !checking()) {
      this.lastWidth = width;
      run("layout.resize", { id: block, px: width });
    }
    const { urgent, latest, unread } = summarize(data, Date.now(), hiddenProjects());
    const showSummary = actualWidth >= 1350;
    const latestTitle = (latest && detailCache.get(latest.id)?.title) || latest?.title;
    const subject = latest ? textLine(detailCache.get(latest.id)?.body || latest.body || latestTitle) : null;
    const root = h_flex().size_full().min_w(0).items_center().overflow_hidden().gap(3).px(2).bg(t.chrome)
      .child(button(t, "linear-open", "Linear", () => openPanel(), {
        icon: "linear", tip: error ? ERRORS[error] : "Apri issue e menzioni",
      }));
    if (!data || width < 200) {
      return root.when(unread > 0 && actualWidth < 1000, el => el.child(
        button(t, "linear-unread", `@${unread}`, () => openPanel("mentions", latest?.id), { tip: "Menzioni da leggere" })));
    }
    return root
      .children(urgent.map((item, index) => barCell(t, `linear-urgent-${index}`, priorityColor(t, item.priority), item.key,
        showSummary ? item.title : null, () => openPanel("issues", item.id),
        `${PRIORITIES[item.priority] ?? "Priorità"} · ${item.title}`)))
      .when(Boolean(latest), el => el.child(barCell(t, "linear-latest", t.accent, `@${unread}`,
        subject || latest.actor || "Menzione", () => openPanel("mentions", latest.id),
        [latest.actor, latestTitle, subject].filter(Boolean).join(" · "))))
      .when(!latest && actualWidth >= 1350, el => el.child(div().min_w(0).truncate().text_size(11).text_color(t.dim)
        .child(data.mentionError ? "Menzioni non disponibili" : "Nessuna menzione da leggere")));
  }

  selectMention(item, cx) {
    this.selected = item.id;
    if (item.documentId && !detailCache.has(item.id)) {
      cx.spawn(async cx => {
        try {
          const response = await cli(["document", item.documentId, item.commentId ?? ""]);
          if (!response.error) detailCache.set(item.id, response);
        } catch {}
        cx.notify();
      });
    }
    cx.notify();
  }

  showTab(tab, cx) {
    this.tab = tab;
    this.selected = null;
    this.onlyUnread = false;
    this.showProjects = false;
    this.query.set_value("");
    cx.notify();
  }

  projectPicker(t, projects, hidden) {
    const count = projects.filter(project => !hidden.has(project.id)).length;
    return v_flex().id("linear-project-picker").flex_none().px(12).pb(8)
      .bg(t.surface).border_b(1).border_color(t.border)
      .child(h_flex().h(36).items_center().gap(4)
        .child(div().flex_1().truncate().text_size(12).text_color(t.muted)
          .child(`${count} di ${projects.length} progetti visibili`))
        .child(button(t, "linear-projects-all", "Mostra tutti", cx => saveHiddenProjects(new Set(), cx)))
        .child(button(t, "linear-projects-none", "Nascondi tutti", cx =>
          saveHiddenProjects(new Set([...hidden, ...projects.map(project => project.id)]), cx))))
      .child(v_flex().id("linear-project-options").h(Math.min(180, projects.length * 30)).overflow_y_scrollbar()
        .children(projects.map(project => {
          const shown = !hidden.has(project.id);
          return Checkbox.new(`linear-project-${project.id || "unassigned"}`).checked(shown)
            .h(30).w_full().flex_none().flex().px(8).gap(9).items_center().cursor_pointer()
            .hover(style => style.bg(t.hover))
            .on_change((checked, cx) => {
              const next = hiddenProjects();
              if (checked) next.delete(project.id);
              else next.add(project.id);
              saveHiddenProjects(next, cx);
            })
            .child(div().size(15).flex_none().flex().items_center().justify_center().border(1)
              .border_color(shown ? t.accent : t.input).bg(shown ? t.selected : t.background)
              .when(shown, el => el.child(symbol("check", 12).text_color(t.accent))))
            .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.foreground).child(project.name))
            .child(div().text_size(11).text_color(t.muted).child(String(project.items.length)));
        })));
  }

  setup(t) {
    const mac = window()?.platform === "macos";
    return v_flex().flex_1().min_h(0).justify_center().items_center().gap(12).p(28)
      .child(div().text_size(17).font_semibold().text_color(t.foreground)
        .child(error === "setup" ? "Collega Linear" : "Linear"))
      .child(div().max_w(470).text_size(13).text_color(t.muted).child(
        error ? ERRORS[error] ?? ERRORS.query : "Caricamento delle issue e delle menzioni…"))
      .when(["setup", "auth", "keychain"].includes(error), el => el
        .child(div().max_w(470).text_size(12).text_color(t.muted)
          .child(mac ? "Crea una chiave API personale con permesso Read. Poi salvala nel Portachiavi."
            : "Imposta LINEAR_API_KEY nel tuo ambiente con una chiave personale di sola lettura."))
        .child(h_flex().gap(8).items_center()
          .child(linearLink(t, SECURITY, "Impostazioni Linear"))
          .when(mac, row => row.child(button(t, "linear-keychain", "Salva nel Portachiavi", () => {
            run("terminal.open", { name: "Chiave Linear", argv: [
              "/usr/bin/security", "add-generic-password", "-U", "-a", "linear",
              "-s", "dev.herdr.linear-dashboard", "-w",
            ] });
            if (props()?.overlay) closeOverlay(props().overlay);
          }, { selected: true })))))
      .when(Boolean(error), el => el.child(button(t, "linear-retry", "Aggiorna", cx => refresh(cx, true), { icon: "refresh" })));
  }

  issueRow(t, item) {
    const on = item.id === this.selected;
    const priority = PRIORITIES[item.priority] ?? PRIORITIES[0];
    const select = (_event, cx) => { this.selected = item.id; cx.notify(); };
    return h_flex().id(`issue-${item.id}`).h(38).flex_none().min_w(0).px(8).gap(8).items_center()
      .bg(on ? t.selected : t.chrome).hover(style => style.bg(t.hover)).cursor_pointer()
      .tooltip([item.title, priority, item.due, item.labels.join(", ")].filter(Boolean).join(" · "))
      .tab_index(0).on_click(select)
      .on_key_down((event, cx) => { if (["enter", "space"].includes(event.key)) select(event, cx); })
      .child(div().size(6).flex_none().bg(priorityColor(t, item.priority)))
      .child(div().flex_none().text_size(11).font_semibold().text_color(t.accent).child(item.key))
      .child(div().flex_1().min_w(0).truncate().text_size(12.5).text_color(t.foreground).child(item.title))
      .when(Boolean(item.due), el => el.child(div().text_size(11).text_color(t.muted).child(simpleDate(item.due))));
  }

  mentionRow(t, item) {
    const on = item.id === this.selected;
    const read = !isUnread(item);
    return v_flex().id(`mention-${item.id}`).h(54).flex_none().px(9).gap(3).justify_center()
      .bg(on ? t.selected : t.chrome).hover(style => style.bg(t.hover)).cursor_pointer()
      .tab_index(0).on_click((_event, cx) => this.selectMention(item, cx))
      .on_key_down((event, cx) => { if (["enter", "space"].includes(event.key)) this.selectMention(item, cx); })
      .child(h_flex().gap(7).items_center()
        .child(div().size(6).flex_none().bg(read ? t.border : t.accent))
        .child(div().flex_1().min_w(0).truncate().text_size(12.5).text_color(t.foreground)
          .when(!read, el => el.font_semibold()).child(item.title))
        .child(div().text_size(11).text_color(t.muted).child(simpleDate(item.at))))
      .child(div().ml(13).truncate().text_size(11).text_color(t.muted)
        .child([item.actor, textLine(item.body)].filter(Boolean).join(" · ")));
  }

  issueDetails(t, item) {
    return v_flex().gap(10).p(18).text_color(t.foreground)
      .child(div().font_semibold().text_size(12).text_color(t.accent).child(item.key))
      .child(div().text_size(18).font_semibold().child(item.title))
      .child(div().text_size(12).text_color(t.muted).child(
        [item.project ?? "Senza progetto", item.status, PRIORITIES[item.priority], item.due ? `Scadenza ${simpleDate(item.due)}` : null]
          .filter(Boolean).join(" · ")))
      .when(item.labels.length > 0, el => el.child(div().text_size(12).text_color(t.muted).child(item.labels.join(" · "))))
      .child(h_flex().mt(3).child(linearLink(t, item.url, "Apri issue in Linear")));
  }

  mentionDetails(t, item) {
    const details = detailCache.get(item.id) ?? {};
    const body = details.body || item.body;
    return v_flex().gap(10).p(18).text_color(t.foreground)
      .child(div().text_size(17).font_semibold().child(details.title || item.title))
      .child(div().text_size(12).text_color(t.muted).child(
        [item.actor, simpleDate(item.at), isUnread(item) ? "Da leggere" : null].filter(Boolean).join(" · ")))
      .when(Boolean(body), el => el.child(div().text_size(13).child(body)))
      .child(h_flex().mt(3).child(linearLink(t, details.url || item.url || data.inbox,
        details.url || item.url ? "Apri in Linear" : "Apri Inbox Linear")));
  }

  dashboard(t, assignments) {
    const q = this.query.value().trim().toLowerCase();
    const isIssues = this.tab === "issues";
    const issueResults = assignments.filter(row =>
      !q || [row.key, row.title, row.project, ...row.labels].filter(Boolean).join(" ").toLowerCase().includes(q));
    const allMentions = data.mentions ?? [];
    const mentionResults = allMentions.filter(item => (!this.onlyUnread || isUnread(item))
      && (!q || [item.title, item.actor, item.body].filter(Boolean).join(" ").toLowerCase().includes(q)))
      .sort((a, b) => b.at.localeCompare(a.at));
    const groups = projectGroups(issueResults, this.order);
    const pickedIssue = issueResults.find(item => item.id === this.selected);
    const pickedMention = mentionResults.find(item => item.id === this.selected);
    const detail = isIssues ? (pickedIssue ? this.issueDetails(t, pickedIssue) : null)
      : (pickedMention ? this.mentionDetails(t, pickedMention) : null);
    const content = v_flex().id("linear-scroll").flex_1().min_w(0).min_h(0).overflow_y_scrollbar().p(10)
      .children(isIssues ? groups.map(group => v_flex().gap(2).pb(12)
        .child(h_flex().h(30).items_center().px(8).gap(8)
          .child(div().font_semibold().text_size(12).text_color(t.foreground).child(group.name))
          .child(div().text_size(11).text_color(t.muted).child(String(group.items.length))))
        .children(group.items.map(item => this.issueRow(t, item))))
        : mentionResults.map(item => this.mentionRow(t, item)))
      .when(!(isIssues ? groups.length : mentionResults.length), el => el.child(div()
        .p(14).text_size(13).text_color(t.muted).child(isIssues ? (data.issues.length && !assignments.length
          ? "Mostra un progetto per vedere le sue issue." : "Nessuna issue assegnata corrispondente.")
          : data.mentionError ? ERRORS[data.mentionError] : "Nessuna menzione corrispondente.")));
    const stacked = (globalThis.window?.viewport_size()?.width ?? 1400) < 1000;
    return v_flex().flex_1().min_h(0)
      .child(h_flex().flex_none().gap(8).px(12).py(7).items_center().border_b(1).border_color(t.border)
        .child(h_flex().flex_1().min_w(0).gap(4)
          .when(isIssues, el => el.children([["priority", "Urgenza"], ["label", "Etichetta"], ["deadline", "Scadenza"]]
            .map(([key, name]) => button(t, `linear-sort-${key}`, name, cx => {
              this.order = key;
              localStorage.setItem("order", key);
              cx.notify();
            }, { selected: this.order === key }))))
          .when(!isIssues, el => el.child(button(t, "linear-filter-unread", "Solo da leggere", cx => {
            this.onlyUnread = !this.onlyUnread;
            cx.notify();
          }, { selected: this.onlyUnread }))))
        .child(Input.new(this.query).max_w(stacked ? 170 : 260).flex_1().h(30).px(8)
          .border(1).border_color(t.input).bg(t.background).text_color(t.foreground).text_size(12)))
      .when(Boolean(error), el => el.child(div().px(13).py(6).text_size(12).text_color(t.blocked)
        .child(`Ultimi dati disponibili · ${ERRORS[error] ?? ERRORS.query}`)))
      .child((stacked ? v_flex() : h_flex()).flex_1().min_h(0)
        .child(content)
        .when(Boolean(detail), el => el.child(v_flex().id("linear-detail").min_h(0).bg(t.surface).border_color(t.border)
          .when(stacked, style => style.h("42%").border_t(1))
          .when(!stacked, style => style.w("39%").min_w(265).border_l(1))
          .overflow_y_scrollbar().child(detail))));
  }

  render() {
    shared(REVISION);
    const t = theme();
    if (props()?.bar) return this.renderBar(t);
    const unread = summarize(data).unread;
    const hidden = hiddenProjects();
    const assignments = visibleIssues(data?.issues ?? [], hidden);
    const projects = projectGroups(data?.issues ?? [], "priority");
    const visibleProjects = projects.filter(project => !hidden.has(project.id)).length;
    return v_flex().id("linear-panel").size_full().min_h(0).bg(t.chrome).text_color(t.foreground)
      .child(h_flex().h(46).items_center().px(12).gap(8).flex_none().border_b(1).border_color(t.border)
        .child(symbol("linear", 17).text_color(t.accent))
        .child(div().text_size(15).font_semibold().child("Linear"))
        .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(t.muted)
          .child([data?.workspace, data?.viewer].filter(Boolean).join(" · ")))
        .child(button(t, "linear-refresh", "", cx => refresh(cx, true), { icon: "refresh", tip: "Aggiorna Linear" }))
        .when(Boolean(props()?.overlay), el => el.child(button(t, "linear-close", "", () => closeOverlay(props().overlay),
          { icon: "close", tip: "Chiudi pannello" }))))
      .when(Boolean(data), el => el.child(h_flex().h(38).items_center().gap(4).px(12).flex_none().border_b(1).border_color(t.border)
        .child(button(t, "linear-tab-issues", `Assegnate · ${assignments.length}`, cx => this.showTab("issues", cx),
          { selected: this.tab === "issues" }))
        .child(button(t, "linear-tab-mentions", `Menzioni${unread ? ` · ${unread}` : ""}`, cx => this.showTab("mentions", cx),
          { selected: this.tab === "mentions" }))
        .when(this.tab === "issues" && projects.length > 0, row => row
          .child(div().flex_1())
          .child(button(t, "linear-project-filter",
            visibleProjects === projects.length ? "Progetti" : `Progetti · ${visibleProjects}/${projects.length}`, cx => {
              this.showProjects = !this.showProjects;
              cx.notify();
            }, { selected: this.showProjects, tip: "Scegli i progetti da mostrare" })))))
      .when(Boolean(data) && this.tab === "issues" && this.showProjects && projects.length > 0,
        el => el.child(this.projectPicker(t, projects, hidden)))
      .child(data ? this.dashboard(t, assignments) : this.setup(t));
  }
}
