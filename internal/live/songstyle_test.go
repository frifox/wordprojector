package live

import (
	"fmt"
	"path/filepath"
	"testing"

	"wordprojector/internal/db"
	"wordprojector/internal/songs"
	"wordprojector/internal/theme"
)

// A song's own options replace the theme's on its slides; the others still come from the theme.
func TestSongSlideUsesSongStyle(t *testing.T) {
	e := &Engine{Theme: theme.Default()}
	e.curSong = songs.Song{ID: 3, Style: []byte(`{"textFont":{"pointSize":40},"infoColor":"#ff0000","screenUse":50}`)}
	e.state.Items = []Item{{Text: "Verse 1\nla"}}
	sl := e.songSlide(1)
	if sl.Song == nil {
		t.Fatalf("%+v", sl)
	}
	s := e.Theme.Song
	if sl.Song.Style.Font.PointSize != 40 || sl.Song.Style.Font.Family != s.TextFont.Family || sl.Song.InfoColor != "#ff0000" ||
		sl.Song.ScreenUse != 50 || sl.Song.EndingColor != s.EndingColor || sl.Background.Type != "color" {
		t.Fatalf("%+v", sl.Song)
	}
}

// The song's background options replace the theme's, with a picture from the song's own pool behind a see-through color.
func TestSongSlideBackground(t *testing.T) {
	d, err := db.Open(filepath.Join(t.TempDir(), "wordprojector.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	e := &Engine{Theme: theme.Default(), Songs: &songs.Repo{DB: d}}
	id, err := e.Songs.Insert(songs.Song{Number: 1, Title: "T"})
	if err != nil {
		t.Fatal(err)
	}
	img, err := e.Songs.AddImage(songs.MediaOwner{Song: id}, "a.jpg", []byte("jpeg"))
	if err != nil {
		t.Fatal(err)
	}
	song := songs.Song{ID: id, Style: []byte(fmt.Sprintf(`{"backgroundColor":"#112233","backgroundOpacity":40,"useBackground":true,"imageId":%d,"backgroundFit":2}`, img))}
	bg := e.songBackground(song)
	if bg.Color != "#112233" || bg.Clear != 60 || bg.Under == nil || bg.Under.URL != fmt.Sprintf("/api/song-images/%d", img) || bg.Under.Fit != "contain" {
		t.Fatalf("%+v %+v", bg, bg.Under)
	}
	// another song may not use it
	song.ID = id + 1
	if bg := e.songBackground(song); bg.Under != nil {
		t.Fatalf("%+v", bg.Under)
	}
	if bg := e.songBackground(songs.Song{ID: id}); bg.Color != e.Theme.BackgroundColor || bg.Clear != 0 {
		t.Fatalf("%+v", bg)
	}
}
