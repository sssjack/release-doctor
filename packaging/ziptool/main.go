// Create a reproducible ZIP of the static app, with forward slashes on every OS.
package main

import (
	"archive/zip"
	"io"
	"io/fs"
	"log"
	"os"
	"time"
)

func run() error {
	root := os.DirFS(os.Args[1])
	dst, err := os.Create(os.Args[2])
	if err != nil {
		return err
	}
	defer dst.Close()
	z := zip.NewWriter(dst)
	err = fs.WalkDir(root, ".", func(p string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() {
			return err
		}
		h := &zip.FileHeader{Name: p, Method: zip.Deflate}
		h.SetModTime(time.Date(2000, 1, 1, 0, 0, 0, 0, time.UTC))
		h.SetMode(0644)
		out, err := z.CreateHeader(h)
		if err != nil {
			return err
		}
		in, err := root.Open(p)
		if err != nil {
			return err
		}
		defer in.Close()
		_, err = io.Copy(out, in)
		return err
	})
	if err != nil {
		return err
	}
	return z.Close()
}
func main() {
	if err := run(); err != nil {
		log.Fatal(err)
	}
}
