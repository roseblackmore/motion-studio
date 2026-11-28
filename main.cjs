const { app, BrowserWindow, shell } = require("electron");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

if (!app.requestSingleInstanceLock()) app.quit();

app.whenReady().then(async () => {
  const { start } = await import(pathToFileURL(path.join(__dirname, "server.mjs")).href);
  const srv = await start({ dataDir: app.getPath("userData"), port: 0 });
  const win = new BrowserWindow({ width: 1440, height: 900, backgroundColor: "#101216", autoHideMenuBar: true, title: "Motion Studio" });
  win.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: "deny" }; });
  win.loadURL(`http://127.0.0.1:${srv.port}`);
  app.on("before-quit", () => srv.close());
});
app.on("window-all-closed", () => app.quit());
