// Package media stores the media (audio/video) library: plain file references.
package media

import (
	"database/sql"
	"path/filepath"
	"strings"

	"wordprojector/internal/db"
)

// Item is one library entry.
type Item struct {
	Path string `json:"path"`
	Name string `json:"name"`
}

// AudioExt and VideoExt list the supported extensions (as in the original).
var AudioExt = []string{".mp3", ".aac", ".acc", ".ogg", ".oga", ".wma", ".wav", ".asf", ".mka", ".m4a", ".flac"}
var VideoExt = []string{".wmv", ".avi", ".mkv", ".flv", ".mp4", ".mpg", ".mpeg", ".mov", ".ogv", ".ts", ".webm", ".m4v",
	".asf", ".f4v", ".mpe", ".m2v", ".mts", ".m2ts", ".3gp", ".3g2", ".vob", ".divx", ".qt"}

// videoMime is what the browser is told a video file is. Whether it can play it is up to the computer: the web view
// of the window decodes the video, so what it plays is what this computer can play (Matroska files included, where its
// codecs are there).
var videoMime = map[string]string{
	".mp4": "video/mp4", ".m4v": "video/mp4", ".f4v": "video/mp4", ".mov": "video/quicktime", ".qt": "video/quicktime",
	".webm": "video/webm", ".mkv": "video/x-matroska", ".ogv": "video/ogg", ".avi": "video/x-msvideo",
	".wmv": "video/x-ms-wmv", ".asf": "video/x-ms-asf", ".flv": "video/x-flv", ".mpg": "video/mpeg", ".mpeg": "video/mpeg",
	".mpe": "video/mpeg", ".m2v": "video/mpeg", ".vob": "video/mpeg", ".ts": "video/mp2t", ".mts": "video/mp2t",
	".m2ts": "video/mp2t", ".3gp": "video/3gpp", ".3g2": "video/3gpp2", ".divx": "video/x-msvideo",
}

// IsVideo reports whether the path is a video file by its extension.
func IsVideo(path string) bool {
	_, ok := videoMime[strings.ToLower(filepath.Ext(path))]
	return ok
}

// VideoMime is the content type to serve a video file with.
func VideoMime(path string) string {
	if m, ok := videoMime[strings.ToLower(filepath.Ext(path))]; ok {
		return m
	}
	return "application/octet-stream"
}

// IsSupported reports whether a file extension is a known media type.
func IsSupported(path string) bool {
	ext := strings.ToLower(filepath.Ext(path))
	for _, e := range append(append([]string{}, AudioExt...), VideoExt...) {
		if e == ext {
			return true
		}
	}
	return false
}

type Repo struct{ DB *db.DB }

func (r *Repo) List() ([]Item, error) {
	rows, err := r.DB.Query("SELECT long_path, short_path FROM Media ORDER BY rowid")
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Item{}
	for rows.Next() {
		var p, n sql.NullString
		if err := rows.Scan(&p, &n); err != nil {
			return nil, err
		}
		out = append(out, Item{Path: p.String, Name: n.String})
	}
	return out, rows.Err()
}

func (r *Repo) Add(paths []string) error {
	return r.DB.Tx(func(tx *sql.Tx) error {
		for _, p := range paths {
			if _, err := tx.Exec("INSERT INTO Media (long_path, short_path) VALUES (?,?)", p, filepath.Base(p)); err != nil {
				return err
			}
		}
		return nil
	})
}

func (r *Repo) Remove(path string) error {
	return r.DB.Tx(func(tx *sql.Tx) error {
		_, err := tx.Exec("DELETE FROM Media WHERE long_path = ?", path)
		return err
	})
}
