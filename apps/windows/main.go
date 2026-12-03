// PIXBN for Windows: a native window that shows the café's PIXBN (Microsoft WebView2, built into Windows 10/11).
// No browser, no address bar. The café address comes from the café's own website: the Download app page hands out
// this .exe with the address sealed inside it, so nobody has to type it and it is never shown.
package main

import (
	"encoding/base64"
	"encoding/json"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"strings"

	"github.com/jchv/go-webview2"
	"golang.org/x/sys/windows"
)

const marker = "\n--PIXBERRY-CONFIG--"

var key = []byte("pixberry-erp")

type config struct {
	URL  string `json:"u"`
	Name string `json:"n"`
}

// connect codes are base64url(xor(json)), the same format the website writes
func decode(code string) (config, bool) {
	var c config
	b, err := base64.RawURLEncoding.DecodeString(strings.TrimSpace(code))
	if err != nil {
		return c, false
	}
	for i := range b {
		b[i] ^= key[i%len(key)]
	}
	if json.Unmarshal(b, &c) != nil || !strings.HasPrefix(c.URL, "http") {
		return c, false
	}
	return c, true
}

// the café's details sealed at the end of this .exe by the website
func embedded() (config, bool) {
	exe, err := os.Executable()
	if err != nil {
		return config{}, false
	}
	f, err := os.Open(exe)
	if err != nil {
		return config{}, false
	}
	defer f.Close()
	st, _ := f.Stat()
	n := int64(4096)
	if st.Size() < n {
		n = st.Size()
	}
	buf := make([]byte, n)
	if _, err := f.ReadAt(buf, st.Size()-n); err != nil && err != io.EOF {
		return config{}, false
	}
	i := strings.LastIndex(string(buf), marker)
	if i < 0 {
		return config{}, false
	}
	return decode(strings.TrimSpace(string(buf[i+len(marker):])))
}

func appDir() string {
	d, _ := os.UserConfigDir()
	p := filepath.Join(d, "Pixberry") // folder name kept so PCs set up before the rename stay connected
	os.MkdirAll(p, 0o755)
	return p
}
func saved() (config, bool) {
	var c config
	b, err := os.ReadFile(filepath.Join(appDir(), "config.json"))
	if err != nil || json.Unmarshal(b, &c) != nil || c.URL == "" {
		return c, false
	}
	return c, true
}
func save(c config) {
	b, _ := json.Marshal(c)
	os.WriteFile(filepath.Join(appDir(), "config.json"), b, 0o600)
}

func start(c config) string {
	u := c.URL
	if !strings.HasSuffix(u, "/") {
		u += "/"
	}
	return u + "admin.php?app=1"
}

const setupHTML = `<!doctype html><meta charset="utf-8"><title>PIXBN</title>
<style>body{margin:0;font-family:Segoe UI,system-ui,sans-serif;background:#0b1b33;color:#fff;display:grid;place-items:center;height:100vh}
.c{background:#fff;color:#0b1b33;border-radius:18px;padding:28px;width:min(460px,90vw);box-shadow:0 20px 60px #0006}
h1{margin:0 0 6px;color:#2563eb}p{color:#4a5a77}input{width:100%;box-sizing:border-box;padding:12px;border:1px solid #c4d1e2;border-radius:10px;font-size:15px}
button{margin-top:14px;width:100%;padding:13px;border:0;border-radius:12px;background:#2563eb;color:#ffffff;font-size:16px;font-weight:700;cursor:pointer}#e{color:#c62a3a}</style>
<div class="c"><h1>Connect PIXBN</h1><p>In PIXBN on another device, open <b>Setup → Download app → Windows</b>, copy the <b>connect code</b> and paste it here.</p>
<input id="k" placeholder="Connect code" autofocus><p id="e"></p><button onclick="go()">Connect</button></div>
<script>async function go(){const r=await window.pbConnect(document.getElementById('k').value);if(r)document.getElementById('e').textContent=r}</script>`

func main() {
	// order alerts must play without a click first
	os.Setenv("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS", "--autoplay-policy=no-user-gesture-required")
	cfg, ok := embedded()
	if ok {
		save(cfg)
	} else {
		cfg, ok = saved()
	}
	title := "PIXBN"
	if cfg.Name != "" {
		title = cfg.Name + " · PIXBN"
	}
	data := filepath.Join(appDir(), "WebView")
	w := webview2.NewWithOptions(webview2.WebViewOptions{
		AutoFocus: true, DataPath: data,
		WindowOptions: webview2.WindowOptions{Title: title, Width: 1366, Height: 860, IconId: 1, Center: true},
	})
	if w == nil {
		windows.MessageBox(0, windows.StringToUTF16Ptr("PIXBN needs the Microsoft Edge WebView2 Runtime, which is missing on this PC.\n\nPress OK to open the free download from Microsoft, install it, then open PIXBN again."),
			windows.StringToUTF16Ptr("PIXBN"), windows.MB_OK|windows.MB_ICONINFORMATION)
		exec.Command("rundll32", "url.dll,FileProtocolHandler", "https://go.microsoft.com/fwlink/p/?LinkId=2124703").Start()
		return
	}
	defer w.Destroy()
	w.SetSize(1100, 700, webview2.HintMin)
	w.SetSize(1366, 860, webview2.HintNone)
	if ok {
		w.Navigate(start(cfg))
	} else {
		w.Bind("pbConnect", func(code string) string {
			c, good := decode(code)
			if !good {
				return "That code didn't work. Copy it again from Setup → Download app."
			}
			save(c)
			w.Dispatch(func() { w.SetTitle(c.Name + " · PIXBN"); w.Navigate(start(c)) })
			return ""
		})
		w.SetHtml(setupHTML)
	}
	w.Run()
}
