# Linear Dashboard for Herdr

See your Linear assignments and mentions inside [Herdr](https://herdr.dev). The dashboard groups open issues by project and sorts them by priority, label or due date. The **Menzioni** tab shows received mention notifications, including read and archived items when Linear returns them.

The optional top-bar block shows your three highest-priority assignments and your latest unread mention. Each entry opens the corresponding view in the dashboard. The interface is in Italian.

## Install

Requires Herdr Desktop and Python 3.

```sh
git clone https://github.com/Morduk95-Debug/herdr-linear.git
cd herdr-linear
python3 install.py
```

Open **Linear · Issue e menzioni** from Herdr's command palette.

## Connect Linear

1. Open [Linear account security](https://linear.app/settings/account/security) and create a personal API key with the **Read** permission. Team restrictions on that key also restrict the dashboard.
2. On macOS, choose **Salva nel Portachiavi** in Herdr and enter the key when the terminal asks for a password. For a terminal-only setup, run:

   ```sh
   security add-generic-password -U -a linear -s dev.herdr.linear-dashboard -w
   ```

3. Reopen the panel and press **Aggiorna**. On other platforms, launch Herdr with `LINEAR_API_KEY` set in its environment.

The mod sends read queries to Linear's first-party GraphQL endpoint. Issue and mention data are kept in memory. To mark a mention as read, open it in Linear.

## Add the bar to a layout

[Omarchy Workspace](https://github.com/Morduk95-Debug/herdr-omarchy-workspace) includes this block. Other layouts can add it to their top-bar row:

```json
{
  "id": "linear",
  "type": "block",
  "size": { "px": 0 },
  "window_drag": true,
  "content": {
    "mod": "linear-dashboard",
    "props": { "bar": true, "block": "linear" }
  }
}
```

The block measures the window and uses compact labels at narrower widths. Run `npm test` for sorting, notification and API-client tests.
