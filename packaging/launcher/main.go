// ReleaseDoctor Desktop serves only the embedded app, never the working directory.
// Build via npm run dist; the build copies the finished site into ./web first.
package main

import (
	"embed"
	"fmt"
	"io/fs"
	"log"
	"mime"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path"
	"runtime"
	"strings"
	"time"
)

//go:embed all:web
var bundle embed.FS

func main() {
	autoOpen := true
	if len(os.Args) == 2 && os.Args[1] == "--no-open" {
		autoOpen = false
	} else if len(os.Args) != 1 {
		fmt.Fprintln(os.Stderr, "Usage: ReleaseDoctor [--no-open]")
		os.Exit(2)
	}
	app, err := fs.Sub(bundle, "web")
	if err != nil {
		log.Fatal(err)
	}
	listener, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		log.Fatal(err)
	}
	addr := listener.Addr().String()
	url := "http://" + addr + "/"
	fmt.Println(url)
	fmt.Println("ReleaseDoctor runs only on this computer. Press Ctrl+C or close this window to quit.")
	mime.AddExtensionType(".mjs", "text/javascript; charset=utf-8")
	mime.AddExtensionType(".webmanifest", "application/manifest+json")
	serve := http.FileServer(http.FS(app))
	handler := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Host != addr {
			http.Error(w, "Invalid host", http.StatusBadRequest)
			return
		}
		if r.Method != http.MethodGet && r.Method != http.MethodHead {
			w.Header().Set("Allow", "GET, HEAD")
			http.Error(w, "Read-only", http.StatusMethodNotAllowed)
			return
		}
		clean := strings.TrimPrefix(path.Clean("/"+r.URL.Path), "/")
		if clean != "" {
			info, err := fs.Stat(app, clean)
			if err != nil || info.IsDir() {
				http.NotFound(w, r)
				return
			}
		}
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Referrer-Policy", "no-referrer")
		w.Header().Set("Cache-Control", "no-cache")
		serve.ServeHTTP(w, r)
	})
	if autoOpen {
		var opener *exec.Cmd
		switch runtime.GOOS {
		case "windows":
			opener = exec.Command("rundll32.exe", "url.dll,FileProtocolHandler", url)
		case "darwin":
			opener = exec.Command("open", url)
		default:
			opener = exec.Command("xdg-open", url)
		}
		if err := opener.Start(); err != nil {
			fmt.Println("Open the URL above in your browser.")
		} else {
			go opener.Wait()
		}
	}
	server := http.Server{Handler: handler, ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 10 * time.Second, WriteTimeout: 30 * time.Second, IdleTimeout: 30 * time.Second, MaxHeaderBytes: 16 * 1024}
	log.Fatal(server.Serve(listener))
}
