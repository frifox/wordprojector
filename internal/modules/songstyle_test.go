package modules

import (
	"fmt"
	"path/filepath"
	"strings"
	"testing"

	"wordprojector/internal/db"
	"wordprojector/internal/songs"
)

// A song's own style and background picture survive exporting its songbook and importing it again.
func TestSongbookKeepsSongStyle(t *testing.T) {
	d, err := db.Open(filepath.Join(t.TempDir(), "wordprojector.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	repo := &songs.Repo{DB: d}
	book, err := repo.AddSongbook("Book", "")
	if err != nil {
		t.Fatal(err)
	}
	repo.Dir = t.TempDir()
	own, err := repo.Insert(songs.Song{SongbookID: book, Number: 1, Title: "Own"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := repo.Insert(songs.Song{SongbookID: book, Number: 2, Title: "Plain"}); err != nil {
		t.Fatal(err)
	}
	// the pool was filled while the song was new
	img, err := repo.AddImage(songs.MediaOwner{Draft: "d-1"}, "a.jpg", []byte("jpeg"))
	if err != nil {
		t.Fatal(err)
	}
	if err := repo.AdoptDraft("d-1", own); err != nil {
		t.Fatal(err)
	}
	s, _ := repo.Song(own)
	s.Style = []byte(fmt.Sprintf(`{"showKey":false,"textFont":{"pointSize":40},"useBackground":true,"imageId":%d}`, img))
	if err := repo.Update(s); err != nil {
		t.Fatal(err)
	}
	im := &Importer{DB: d, Songs: repo}
	out := filepath.Join(t.TempDir(), "out.sps")
	if _, err := im.ExportSongbook(out, book, nil); err != nil {
		t.Fatal(err)
	}
	id, err := im.ImportSongbook(out, nil)
	if err != nil {
		t.Fatal(err)
	}
	list, err := repo.SongsOfBook(id)
	if err != nil || len(list) != 2 || list[1].Style != nil {
		t.Fatalf("%d %v", len(list), err)
	}
	copied := songs.ImageID(list[0].Style)
	if copied == 0 || copied == img || !strings.Contains(string(list[0].Style), `"pointSize":40`) {
		t.Fatalf("%s", list[0].Style)
	}
	if _, ok := repo.SongMedia(list[0].ID, copied); !ok {
		t.Fatal("the picture did not come with the song")
	}
	if data, err := repo.MediaData(copied); err != nil || string(data) != "jpeg" {
		t.Fatalf("%q %v", data, err)
	}
	// deleting a songbook takes its pools along, and no others
	if err := repo.DeleteSongbook(id); err != nil {
		t.Fatal(err)
	}
	if _, err := repo.MediaData(copied); err == nil {
		t.Fatal("the picture of a deleted song is still there")
	}
	if data, err := repo.MediaData(img); err != nil || string(data) != "jpeg" {
		t.Fatalf("%q %v", data, err)
	}
}
