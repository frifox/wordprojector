package server

import (
	"encoding/json"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"wordprojector/internal/db"
	"wordprojector/internal/live"
	"wordprojector/internal/slides"
)

// Videos work as backgrounds of a theme and as slides of a slide show: they are added, served in ranges with their content type,
// taken from folders, and a removed slide comes back with its video.
func TestVideoFiles(t *testing.T) {
	d, err := db.Open(filepath.Join(t.TempDir(), "wordprojector.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	e, err := live.New(d)
	if err != nil {
		t.Fatal(err)
	}
	e.Slides.Dir, e.Themes.Dir = t.TempDir(), t.TempDir()
	s := New(e, nil, t.TempDir())
	call := func(method, path, body string) *httptest.ResponseRecorder {
		rec := httptest.NewRecorder()
		req := httptest.NewRequest(method, path, strings.NewReader(body))
		if method == "GET" {
			req.Header.Set("Range", "bytes=2-5")
		}
		s.mux.ServeHTTP(rec, req)
		if rec.Code >= 400 {
			t.Fatalf("%s %s: %d %s", method, path, rec.Code, rec.Body.String())
		}
		return rec
	}
	dir := t.TempDir()
	vid := filepath.Join(dir, "clip.MKV")
	os.WriteFile(vid, []byte("0123456789"), 0o644)
	os.WriteFile(filepath.Join(dir, "notes.txt"), []byte("x"), 0o644)

	// a theme background
	var imgs []struct {
		ID    int64 `json:"id"`
		Video bool  `json:"video"`
	}
	b, _ := json.Marshal(map[string]any{"paths": []string{vid}})
	json.Unmarshal(call("POST", "/api/themes/1/images/passive/1", string(b)).Body.Bytes(), &imgs)
	if len(imgs) != 1 || !imgs[0].Video {
		t.Fatalf("theme images: %+v", imgs)
	}
	rec := call("GET", "/api/theme-images/1", "")
	if rec.Code != 206 || rec.Header().Get("Content-Type") != "video/x-matroska" || rec.Body.String() != "2345" {
		t.Fatalf("theme video: %d %q %q", rec.Code, rec.Header().Get("Content-Type"), rec.Body.String())
	}

	// a folder with a video and something else: the video is a slide, with a plain picture until a frame comes
	var added []slides.Slide
	b, _ = json.Marshal(map[string]any{"path": dir, "link": false})
	json.Unmarshal(call("POST", "/api/slideshows/folder-images", string(b)).Body.Bytes(), &added)
	if len(added) != 1 || !added[0].Video || added[0].Temp == "" || added[0].Width != 0 {
		t.Fatalf("folder: %+v", added)
	}
	b, _ = json.Marshal(slides.ShowWithSlides{Show: slides.Show{Name: "V"}, Slides: added})
	var saved struct{ ID int64 }
	json.Unmarshal(call("POST", "/api/slideshows", string(b)).Body.Bytes(), &saved)
	show, err := e.Slides.Get(saved.ID)
	if err != nil || len(show.Slides) != 1 || !show.Slides[0].Video {
		t.Fatalf("saved: %v %+v", err, show.Slides)
	}
	sl := show.Slides[0]
	rec = call("GET", "/api/slides/"+itoa(sl.ID)+"/video", "")
	if rec.Code != 206 || rec.Header().Get("Content-Type") != "video/x-matroska" || rec.Body.String() != "2345" {
		t.Fatalf("slide video: %d %q %q", rec.Code, rec.Header().Get("Content-Type"), rec.Body.String())
	}
	if rec := call("GET", "/api/slides/"+itoa(sl.ID)+"/image?size=small", ""); rec.Body.Len() == 0 {
		t.Fatal("the slide has no picture for lists")
	}

	// removing the slide deletes its copy of the video; taking the removal back brings the video with it
	b, _ = json.Marshal(map[string]any{"show": saved.ID, "ids": []int64{sl.ID}})
	var stashed []slides.Slide
	json.Unmarshal(call("POST", "/api/slideshows/stash", string(b)).Body.Bytes(), &stashed)
	if len(stashed) != 1 || stashed[0].Temp == "" || !stashed[0].Video {
		t.Fatalf("stash: %+v", stashed)
	}
	b, _ = json.Marshal(slides.ShowWithSlides{Show: slides.Show{ID: saved.ID, Name: "V"}, Slides: nil})
	call("POST", "/api/slideshows", string(b))
	if _, ok := e.Slides.VideoFile(sl.ID); ok {
		t.Fatal("the copy of the video is still there after the slide was removed")
	}
	b, _ = json.Marshal(slides.ShowWithSlides{Show: slides.Show{ID: saved.ID, Name: "V"}, Slides: stashed})
	call("POST", "/api/slideshows", string(b))
	show, _ = e.Slides.Get(saved.ID)
	if len(show.Slides) != 1 {
		t.Fatalf("after undo: %+v", show.Slides)
	}
	rec = call("GET", "/api/slides/"+itoa(show.Slides[0].ID)+"/video", "")
	if rec.Body.String() != "2345" {
		t.Fatalf("restored video: %q", rec.Body.String())
	}

	// the page's frame of the video replaces the plain picture of a slide that is not saved yet
	if err := e.SetTempPoster(stashed[0].Temp, slides.EncodeJPEG(slides.VideoPoster())); err != nil {
		t.Fatal(err)
	}
}

