package slides

import (
	"os"
	"path/filepath"
	"testing"

	"wordprojector/internal/db"
)

// A video is a slide like a picture: a copy of the file is kept (or the file is linked), the pictures of the slide are a frame
// of it, and removing the slide show takes the copy away but never the original.
func TestVideoSlides(t *testing.T) {
	d, err := db.Open(filepath.Join(t.TempDir(), "wordprojector.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	store := t.TempDir()
	r := &Repo{DB: d, Dir: store}
	vids := t.TempDir()
	copied, linked := filepath.Join(vids, "copy.MKV"), filepath.Join(vids, "link.mp4")
	os.WriteFile(copied, []byte("matroska bytes"), 0o644)
	os.WriteFile(linked, []byte("mp4 bytes"), 0o644)
	poster := Prepare(VideoPoster(), DefaultSettings())

	id, err := r.Save(ShowWithSlides{Show: Show{Name: "V"}, Slides: []Slide{
		{Name: "copy.MKV", Path: copied, Temp: "a", Video: true},
		{Name: "link.mp4", Path: linked, Temp: "b", Video: true, Linked: true},
	}}, map[string]*Images{"a": poster, "b": poster})
	if err != nil {
		t.Fatal(err)
	}
	show, err := r.Get(id)
	if err != nil || len(show.Slides) != 2 {
		t.Fatalf("get: %v %+v", err, show.Slides)
	}
	cp, lk := show.Slides[0], show.Slides[1]
	if !cp.Video || !lk.Video || cp.Width != 0 || lk.Width != 0 {
		t.Fatalf("slides: %+v %+v", cp, lk)
	}
	// the copy is in the folder of the show, the linked one is read where it lies
	cpath, ok := r.VideoFile(cp.ID)
	if !ok || filepath.Dir(cpath) != store || filepath.Ext(cpath) != ".mkv" {
		t.Fatalf("copy: %q %v", cpath, ok)
	}
	if b, _ := os.ReadFile(cpath); string(b) != "matroska bytes" {
		t.Fatalf("the copy holds %q", b)
	}
	if lpath, ok := r.VideoFile(lk.ID); !ok || lpath != linked {
		t.Fatalf("linked: %q %v", lpath, ok)
	}
	// both have their frame for the lists, also the linked one in "full"
	for _, sl := range show.Slides {
		for _, size := range []string{"full", "small", "prev"} {
			if b, err := r.Image(sl.ID, size); err != nil || len(b) == 0 {
				t.Fatalf("%s %s: %v", sl.Name, size, err)
			}
		}
	}
	// a picture is not a video
	if _, ok := r.VideoFile(0); ok {
		t.Fatal("slide 0 has a video")
	}

	if err := r.Delete(id); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(cpath); !os.IsNotExist(err) {
		t.Fatalf("the copy is still there: %v", err)
	}
	for _, p := range []string{copied, linked} {
		if _, err := os.Stat(p); err != nil {
			t.Fatalf("the original %s is gone: %v", p, err)
		}
	}
}

// A slide removed from a show (for undo) comes back from a copy of its video, which is used up by saving.
func TestVideoSlideComesBackFromItsStash(t *testing.T) {
	d, _ := db.Open(filepath.Join(t.TempDir(), "wordprojector.sqlite"))
	r := &Repo{DB: d, Dir: t.TempDir()}
	stash := filepath.Join(t.TempDir(), "stash.mp4")
	os.WriteFile(stash, []byte("kept"), 0o644)
	poster := Prepare(VideoPoster(), DefaultSettings())
	poster.VideoSrc, poster.VideoMoved = stash, true
	id, err := r.Save(ShowWithSlides{Show: Show{Name: "S"}, Slides: []Slide{{Name: "v.mp4", Path: "/gone/v.mp4", Temp: "x", Video: true}}}, map[string]*Images{"x": poster})
	if err != nil {
		t.Fatal(err)
	}
	show, _ := r.Get(id)
	p, ok := r.VideoFile(show.Slides[0].ID)
	if !ok {
		t.Fatal("no video file")
	}
	if b, _ := os.ReadFile(p); string(b) != "kept" {
		t.Fatalf("restored %q", b)
	}
	if _, err := os.Stat(stash); !os.IsNotExist(err) {
		t.Fatal("the stash copy was not used up")
	}
}
