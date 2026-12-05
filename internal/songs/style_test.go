package songs

import (
	"path/filepath"
	"testing"

	"wordprojector/internal/db"
)

func TestSongStyleStored(t *testing.T) {
	d, err := db.Open(filepath.Join(t.TempDir(), "wordprojector.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	r := &Repo{DB: d}
	id, err := r.Insert(Song{Number: 1, Title: "T", Style: []byte(`{"alignH":2}`)})
	if err != nil {
		t.Fatal(err)
	}
	// what the old private settings left in a row is not touched by saving the song
	if _, err := d.Exec("UPDATE Songs SET use_private = 1, color = 123 WHERE id = ?", id); err != nil {
		t.Fatal(err)
	}
	s, err := r.Song(id)
	if err != nil || string(s.Style) != `{"alignH":2}` {
		t.Fatalf("%s %v", s.Style, err)
	}
	for _, empty := range []string{`{}`, `null`, ``, `[1]`, `x`} {
		s.Style = []byte(empty)
		if err := r.Update(s); err != nil {
			t.Fatal(err)
		}
		if got, _ := r.Song(id); got.Style != nil {
			t.Fatalf("%q kept as %s", empty, got.Style)
		}
	}
	var private, color int
	if err := d.QueryRow("SELECT use_private, color FROM Songs WHERE id = ?", id).Scan(&private, &color); err != nil || private != 1 || color != 123 {
		t.Fatalf("old columns: %d %d %v", private, color, err)
	}
}
