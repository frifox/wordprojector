package server

import (
	"net/http"
	"path/filepath"

	"wordprojector/internal/media"
	"wordprojector/internal/songs"
)

// songMediaRoutes serves the pool of background pictures and videos of each song. {owner} is a song id, or the draft
// name ("d-...") of a song that is not saved yet.
func (s *Server) songMediaRoutes() {
	m := s.mux
	// handle runs fn on the pool named in the address and answers with what the pool holds then
	handle := func(pattern string, fn func(r *http.Request, o songs.MediaOwner) (int, error)) {
		m.HandleFunc(pattern, func(w http.ResponseWriter, r *http.Request) {
			o, err := songs.ParseMediaOwner(r.PathValue("owner"))
			if err != nil {
				writeErr(w, 400, err)
				return
			}
			if code, err := fn(r, o); err != nil {
				writeErr(w, code, err)
				return
			}
			list, err := s.Engine.Songs.Media(o)
			if err != nil {
				writeErr(w, 500, err)
				return
			}
			writeJSON(w, list)
		})
	}
	handle("GET /api/song-media/{owner}", func(*http.Request, songs.MediaOwner) (int, error) { return 0, nil })
	handle("POST /api/song-media/{owner}", func(r *http.Request, o songs.MediaOwner) (int, error) {
		var in struct {
			Paths []string `json:"paths"`
		}
		_ = readJSON(r, &in)
		for _, p := range in.Paths {
			if media.IsVideo(p) { // a video is kept as it is and played in a loop
				if _, err := s.Engine.Songs.AddVideo(o, filepath.Base(p), p); err != nil {
					return 500, err
				}
				continue
			}
			b, err := loadBackground(p)
			if err != nil {
				return 400, err
			}
			if _, err := s.Engine.Songs.AddImage(o, filepath.Base(p), b); err != nil {
				return 500, err
			}
		}
		return 0, nil
	})
	handle("PUT /api/song-media/{owner}/{img}", func(r *http.Request, o songs.MediaOwner) (int, error) {
		img, _ := pathID(r, "img")
		var in struct {
			Name string `json:"name"`
		}
		_ = readJSON(r, &in)
		return 400, s.Engine.Songs.RenameMedia(o, img, in.Name)
	})
	handle("DELETE /api/song-media/{owner}/{img}", func(r *http.Request, o songs.MediaOwner) (int, error) {
		img, _ := pathID(r, "img")
		if err := s.Engine.Songs.RemoveMedia(o, img); err != nil {
			return 500, err
		}
		s.Engine.BumpBackgrounds()
		return 0, nil
	})
	// the pool of a song copied into another one: the answer says which entry became which
	m.HandleFunc("POST /api/song-media/{owner}/copy", func(w http.ResponseWriter, r *http.Request) {
		o, err := songs.ParseMediaOwner(r.PathValue("owner"))
		var in struct {
			From int64 `json:"from"`
		}
		if err == nil {
			err = readJSON(r, &in)
		}
		if err != nil {
			writeErr(w, 400, err)
			return
		}
		ids, err := s.Engine.Songs.CopyMedia(in.From, o)
		if err != nil {
			writeErr(w, 500, err)
			return
		}
		writeJSON(w, ids)
	})
	// a song that was never saved gives up its pool
	m.HandleFunc("DELETE /api/song-media/{owner}", func(w http.ResponseWriter, r *http.Request) {
		if err := s.Engine.Songs.DropDraft(r.PathValue("owner")); err != nil {
			writeErr(w, 500, err)
			return
		}
		ok(w)
	})
	m.HandleFunc("GET /api/song-images/{img}", func(w http.ResponseWriter, r *http.Request) {
		img, _ := pathID(r, "img")
		if p, video := s.Engine.Songs.MediaFile(img); video {
			serveVideo(w, r, p)
			return
		}
		b, err := s.Engine.Songs.MediaData(img)
		if err != nil || len(b) == 0 {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Cache-Control", "private, max-age=3600")
		serveImage(w, r, b)
	})
}
