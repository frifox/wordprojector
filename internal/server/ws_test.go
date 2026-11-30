package server

import (
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/gorilla/websocket"

	"wordprojector/internal/db"
	"wordprojector/internal/live"
)

// A display page that reconnects is ready again, and the old connection closing afterwards does not undo that; only the
// loss of its last connection does. (A page counted as not ready makes every show wait out its time limit.)
func TestDisplayPageReconnect(t *testing.T) {
	d, err := db.Open(filepath.Join(t.TempDir(), "wordprojector.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	e, err := live.New(d)
	if err != nil {
		t.Fatal(err)
	}
	s := New(e, nil, t.TempDir())
	srv := httptest.NewServer(s)
	defer srv.Close()

	page := func() *websocket.Conn {
		c, _, err := websocket.DefaultDialer.Dial("ws"+strings.TrimPrefix(srv.URL, "http")+"/api/ws", nil)
		if err != nil {
			t.Fatal(err)
		}
		go func() { // the states the program sends
			for {
				if _, _, err := c.ReadMessage(); err != nil {
					return
				}
			}
		}()
		for _, m := range []map[string]any{{"type": "hello", "role": "projector", "disp": 1}, {"type": "ready", "disp": 1}} {
			if err := c.WriteJSON(m); err != nil {
				t.Fatal(err)
			}
		}
		return c
	}
	until := func(want bool, what string) {
		for end := time.Now().Add(3 * time.Second); e.IsPageReady(1) != want; time.Sleep(10 * time.Millisecond) {
			if time.Now().After(end) {
				t.Fatalf("%s: ready = %v, want %v", what, !want, want)
			}
		}
	}

	first := page()
	until(true, "first connection")
	second := page()
	time.Sleep(200 * time.Millisecond)
	first.Close()
	time.Sleep(300 * time.Millisecond)
	until(true, "the old connection closed after the page reconnected")
	second.Close()
	until(false, "the last connection closed")
	third := page()
	defer third.Close()
	until(true, "connected again")
}
