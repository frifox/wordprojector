package theme

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"wordprojector/internal/db"
)

// A video can be a background of the idle screen: it is kept as a file with its extension, listed as a video, chosen like a
// picture, copied with its theme and removed with it.
func TestVideoBackgrounds(t *testing.T) {
	d, err := db.Open(filepath.Join(t.TempDir(), "wordprojector.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	dir := t.TempDir()
	r := &Repo{DB: d, Dir: dir}
	a, _ := r.Insert(Theme{Info: Info{Name: "A"}, BackgroundColor: "#000000"})
	src := filepath.Join(t.TempDir(), "loop.MKV")
	os.WriteFile(src, []byte("not really a video"), 0o644)

	pic, _ := r.AddImage(a, "passive", 1, "pic", []byte("1"))
	vid, err := r.AddVideo(a, "passive", 1, "loop.MKV", src)
	if err != nil {
		t.Fatal(err)
	}
	list, _ := r.Images(a, "passive", 1)
	if len(list) != 2 || list[0].Video || !list[1].Video || list[1].ID != vid {
		t.Fatalf("list = %+v", list)
	}
	if p, video := r.ImageFile(vid); !video || filepath.Base(p) != strings.TrimSpace(filepath.Base(p)) || filepath.Ext(p) != ".mkv" {
		t.Fatalf("file = %q %v", p, video)
	}
	if _, video := r.ImageFile(pic); video {
		t.Fatal("a picture is not a video")
	}

	// choosing the video: the theme says it has a picture, and that it is a video
	th, _ := r.Load(a)
	th.Passive = Passive{ImageID: vid, UseBackground: true, BackgroundFit: 1}
	if err := r.Update(th); err != nil {
		t.Fatal(err)
	}
	got, _ := r.Load(a)
	if got.Passive.ImageID != vid || !got.Passive.Video || !got.Passive.UseBackground || got.Passive.BackgroundFit != 1 {
		t.Fatalf("passive = %+v", got.Passive)
	}

	// a copy of the theme has its own copy of the video
	c, err := r.Duplicate(a, "C")
	if err != nil {
		t.Fatal(err)
	}
	cp, _ := r.Load(c)
	cl, _ := r.Images(c, "passive", 1)
	if len(cl) != 2 || !cp.Passive.Video || cp.Passive.ImageID == vid {
		t.Fatalf("copy: %+v %+v", cp.Passive, cl)
	}
	cpath, _ := r.ImageFile(cp.Passive.ImageID)
	if b, err := os.ReadFile(cpath); err != nil || string(b) != "not really a video" {
		t.Fatalf("copied file: %q %v", b, err)
	}

	// removing the video removes its file, and the picture takes over
	vpath, _ := r.ImageFile(vid)
	if err := r.RemoveImage(a, "passive", 1, vid); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(vpath); !os.IsNotExist(err) {
		t.Fatalf("the video file is still there: %v", err)
	}
	if got, _ := r.Load(a); got.Passive.Video || got.Passive.ImageID != pic {
		t.Fatalf("after removing: %+v", got.Passive)
	}

	// a theme file carries pictures only
	data, _, err := r.Export(c)
	if err != nil || strings.Contains(string(data), "loop") {
		t.Fatalf("export: %v", err)
	}

	if _, err := r.AddVideo(a, "passive", 1, "x.txt", filepath.Join(t.TempDir(), "x.txt")); err == nil {
		t.Fatal("a file that is not a video was accepted")
	}
}
