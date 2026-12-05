package songs

// Every song has its own pool of background pictures and videos, like the pool of a theme. The one it uses is named
// by "imageId" in its style. While a new song is being edited its pool belongs to a draft, which the song takes over
// when it is first saved.

import (
	"database/sql"
	"encoding/json"
	"errors"
	"io"
	"os"
	"path/filepath"
	"strconv"
	"strings"

	"wordprojector/internal/media"
)

// Media is one entry of a song's pool.
type Media struct {
	ID    int64  `json:"id"`
	Name  string `json:"name"`
	Video bool   `json:"video,omitempty"`
}

// MediaOwner says whose pool is meant: that of a saved song, or that of a draft.
type MediaOwner struct {
	Song  int64
	Draft string
}

// ParseMediaOwner reads an owner as the UI names it: a song id, or "d-..." for a draft.
func ParseMediaOwner(s string) (MediaOwner, error) {
	if strings.HasPrefix(s, "d-") && len(s) > 2 {
		return MediaOwner{Draft: s}, nil
	}
	if id, err := strconv.ParseInt(s, 10, 64); err == nil && id > 0 {
		return MediaOwner{Song: id}, nil
	}
	return MediaOwner{}, errors.New("unknown song")
}

// ImageID is the entry of the pool a style names (0: none).
func ImageID(style []byte) int64 {
	var s struct {
		ImageID int64 `json:"imageId"`
	}
	_ = json.Unmarshal(style, &s)
	return s.ImageID
}

// WithImageID is the style naming another entry of the pool (0: none).
func WithImageID(style []byte, id int64) json.RawMessage {
	var m map[string]json.RawMessage
	if json.Unmarshal(style, &m) != nil || m == nil {
		return CleanStyle(style)
	}
	if id > 0 {
		m["imageId"] = json.RawMessage(strconv.FormatInt(id, 10))
	} else {
		delete(m, "imageId")
	}
	b, err := json.Marshal(m)
	if err != nil {
		return CleanStyle(style)
	}
	return CleanStyle(b)
}

// a picture is <id>.jpg, a video keeps its own extension
func (r *Repo) mediaPath(file string) string { return filepath.Join(r.Dir, file) }

// Media lists a pool.
func (r *Repo) Media(o MediaOwner) ([]Media, error) {
	rows, err := r.DB.Query("SELECT id, COALESCE(name,''), COALESCE(file,'') FROM SongBackgrounds WHERE song_id = ? AND draft = ? ORDER BY id", o.Song, o.Draft)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Media{}
	for rows.Next() {
		var m Media
		var file string
		if err := rows.Scan(&m.ID, &m.Name, &file); err != nil {
			return nil, err
		}
		m.Video = media.IsVideo(file)
		out = append(out, m)
	}
	return out, rows.Err()
}

// SongMedia is the entry a saved song may use: it has to be in that song's pool.
func (r *Repo) SongMedia(songID, imgID int64) (Media, bool) {
	m := Media{ID: imgID}
	var file string
	if songID <= 0 || imgID <= 0 || r.DB.QueryRow("SELECT COALESCE(name,''), COALESCE(file,'') FROM SongBackgrounds WHERE id = ? AND song_id = ?", imgID, songID).Scan(&m.Name, &file) != nil {
		return Media{}, false
	}
	m.Video = media.IsVideo(file)
	return m, true
}

// MediaFile is the file of an entry and whether it is a video; "" when its picture is in the database.
func (r *Repo) MediaFile(imgID int64) (path string, video bool) {
	var file string
	if r.DB.QueryRow("SELECT COALESCE(file,'') FROM SongBackgrounds WHERE id = ?", imgID).Scan(&file) != nil || file == "" || r.Dir == "" {
		return "", false
	}
	return r.mediaPath(file), media.IsVideo(file)
}

// MediaData is the picture of an entry (not for videos).
func (r *Repo) MediaData(imgID int64) ([]byte, error) {
	var data []byte
	var file string
	if err := r.DB.QueryRow("SELECT data, COALESCE(file,'') FROM SongBackgrounds WHERE id = ?", imgID).Scan(&data, &file); err != nil {
		return nil, err
	}
	if media.IsVideo(file) {
		return nil, errors.New("this entry is a video")
	}
	if file != "" {
		return os.ReadFile(r.mediaPath(file))
	}
	return data, nil
}

// addMedia stores an entry inside a transaction; the bytes go to a file when Dir is set. ext is ".jpg" or that of a video.
func (r *Repo) addMedia(tx *sql.Tx, o MediaOwner, name, ext string, src io.Reader) (int64, error) {
	video := ext != ".jpg"
	if video && r.Dir == "" {
		return 0, errors.New("videos are kept as files, and no folder is set")
	}
	res, err := tx.Exec("INSERT INTO SongBackgrounds (song_id, draft, name) VALUES (?,?,?)", o.Song, o.Draft, name)
	if err != nil {
		return 0, err
	}
	id, err := res.LastInsertId()
	if err != nil {
		return 0, err
	}
	if r.Dir == "" {
		data, err := io.ReadAll(src)
		if err != nil {
			return 0, err
		}
		_, err = tx.Exec("UPDATE SongBackgrounds SET data = ? WHERE id = ?", data, id)
		return id, err
	}
	file := strconv.FormatInt(id, 10) + ext
	if err := os.MkdirAll(r.Dir, 0o755); err != nil {
		return 0, err
	}
	out, err := os.Create(r.mediaPath(file))
	if err != nil {
		return 0, err
	}
	_, err = io.Copy(out, src)
	if cerr := out.Close(); err == nil {
		err = cerr
	}
	if err == nil {
		_, err = tx.Exec("UPDATE SongBackgrounds SET file = ? WHERE id = ?", file, id)
	}
	if err != nil {
		_ = os.Remove(r.mediaPath(file))
		return 0, err
	}
	return id, nil
}

// AddImage adds a JPEG to a pool.
func (r *Repo) AddImage(o MediaOwner, name string, jpeg []byte) (id int64, err error) {
	err = r.DB.Tx(func(tx *sql.Tx) error {
		id, err = r.addMedia(tx, o, name, ".jpg", strings.NewReader(string(jpeg)))
		return err
	})
	return id, err
}

// AddImageTx is AddImage for a saved song inside a transaction (songbook import).
func (r *Repo) AddImageTx(tx *sql.Tx, songID int64, name string, jpeg []byte) (int64, error) {
	return r.addMedia(tx, MediaOwner{Song: songID}, name, ".jpg", strings.NewReader(string(jpeg)))
}

// AddVideo adds a copy of a video file to a pool.
func (r *Repo) AddVideo(o MediaOwner, name, src string) (id int64, err error) {
	ext := strings.ToLower(filepath.Ext(src))
	if !media.IsVideo("x" + ext) {
		return 0, errors.New("this is not a video file")
	}
	f, err := os.Open(src)
	if err != nil {
		return 0, err
	}
	defer f.Close()
	err = r.DB.Tx(func(tx *sql.Tx) error {
		id, err = r.addMedia(tx, o, name, ext, f)
		return err
	})
	return id, err
}

// RenameMedia changes the name shown for an entry.
func (r *Repo) RenameMedia(o MediaOwner, imgID int64, name string) error {
	name = strings.TrimSpace(name)
	if name == "" {
		return errors.New("the name can't be empty")
	}
	return r.DB.Tx(func(tx *sql.Tx) error {
		_, err := tx.Exec("UPDATE SongBackgrounds SET name = ? WHERE id = ? AND song_id = ? AND draft = ?", name, imgID, o.Song, o.Draft)
		return err
	})
}

// removeMedia deletes the entries matching a condition, and their files.
func (r *Repo) removeMedia(where string, args ...any) error {
	rows, err := r.DB.Query("SELECT COALESCE(file,'') FROM SongBackgrounds WHERE "+where, args...)
	if err != nil {
		return err
	}
	var files []string
	for rows.Next() {
		var f string
		if rows.Scan(&f) == nil && f != "" {
			files = append(files, f)
		}
	}
	rows.Close()
	if err := r.DB.Tx(func(tx *sql.Tx) error {
		_, err := tx.Exec("DELETE FROM SongBackgrounds WHERE "+where, args...)
		return err
	}); err != nil {
		return err
	}
	if r.Dir != "" {
		for _, f := range files {
			_ = os.Remove(r.mediaPath(f))
		}
	}
	return nil
}

// RemoveMedia deletes one entry of a pool.
func (r *Repo) RemoveMedia(o MediaOwner, imgID int64) error {
	return r.removeMedia("id = ? AND song_id = ? AND draft = ?", imgID, o.Song, o.Draft)
}

// DropDraft deletes the pool of a draft that was never saved.
func (r *Repo) DropDraft(draft string) error {
	if draft == "" {
		return nil
	}
	return r.removeMedia("song_id = 0 AND draft = ?", draft)
}

// AdoptDraft makes the pool of a draft the pool of a song.
func (r *Repo) AdoptDraft(draft string, songID int64) error {
	if draft == "" {
		return nil
	}
	return r.DB.Tx(func(tx *sql.Tx) error {
		_, err := tx.Exec("UPDATE SongBackgrounds SET song_id = ?, draft = '' WHERE song_id = 0 AND draft = ?", songID, draft)
		return err
	})
}

// CopyMedia copies the pool of a song into another pool and returns the new id of each entry.
func (r *Repo) CopyMedia(from int64, to MediaOwner) (map[int64]int64, error) {
	list, err := r.Media(MediaOwner{Song: from})
	if err != nil {
		return nil, err
	}
	ids := map[int64]int64{}
	for _, m := range list {
		var id int64
		if path, video := r.MediaFile(m.ID); video {
			id, err = r.AddVideo(to, m.Name, path)
		} else {
			var data []byte
			if data, err = r.MediaData(m.ID); err == nil {
				id, err = r.AddImage(to, m.Name, data)
			}
		}
		if err != nil {
			return ids, err
		}
		ids[m.ID] = id
	}
	return ids, nil
}
