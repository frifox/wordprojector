package server

import (
	"encoding/json"
	"net/http/httptest"
	"path/filepath"
	"strconv"
	"strings"
	"testing"

	"wordprojector/internal/db"
	"wordprojector/internal/events"
	"wordprojector/internal/live"
)

type testSchedule struct {
	Items []struct {
		Name    string `json:"name"`
		Missing bool   `json:"missing"`
	} `json:"items"`
	Event *struct {
		ID    int64  `json:"id"`
		Name  string `json:"name"`
		Dirty bool   `json:"dirty"`
	} `json:"event"`
}

// A schedule is saved as an event and opened again; items follow edits of what they refer to, and are marked when it
// is deleted, keeping their name.
func TestEvents(t *testing.T) {
	d, err := db.Open(filepath.Join(t.TempDir(), "wordprojector.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	e, err := live.New(d)
	if err != nil {
		t.Fatal(err)
	}
	s := New(e, nil, t.TempDir())
	request := func(method, path, body string) *httptest.ResponseRecorder {
		rec := httptest.NewRecorder()
		s.mux.ServeHTTP(rec, httptest.NewRequest(method, path, strings.NewReader(body)))
		return rec
	}
	call := func(method, path, body string) []byte {
		rec := request(method, path, body)
		if rec.Code >= 400 {
			t.Fatalf("%s %s: %d %s", method, path, rec.Code, rec.Body.String())
		}
		return rec.Body.Bytes()
	}
	state := func() (out testSchedule) {
		if err := json.Unmarshal(call("GET", "/api/schedule", ""), &out); err != nil {
			t.Fatal(err)
		}
		return out
	}
	names := func() string {
		var out []string
		for _, it := range state().Items {
			n := it.Name
			if it.Missing {
				n += "!"
			}
			out = append(out, n)
		}
		return strings.Join(out, ",")
	}
	add := func(title string) int64 {
		var r struct{ ID int64 }
		json.Unmarshal(call("POST", "/api/announcements", `{"title":"`+title+`","text":"t"}`), &r)
		call("POST", "/api/schedule/add", `{"type":"announce","announce":{"id":`+strconv.FormatInt(r.ID, 10)+`}}`)
		return r.ID
	}
	a, _ := add("A"), add("B")

	var made struct{ ID int64 }
	json.Unmarshal(call("POST", "/api/events", `{"name":"Sunday","date":"2026-12-06","fromSchedule":true}`), &made)
	ev := "/api/events/" + strconv.FormatInt(made.ID, 10)
	if st := state(); st.Event == nil || st.Event.ID != made.ID || st.Event.Dirty {
		t.Fatalf("after saving as an event: %+v", st.Event)
	}
	call("POST", "/api/schedule/move", `{"From":0,"To":1}`)
	if !state().Event.Dirty {
		t.Fatal("moving an item is a change of the event")
	}
	call("POST", "/api/events/save", "")
	if state().Event.Dirty || names() != "B,A" {
		t.Fatalf("after save: %s", names())
	}
	call("POST", "/api/events/close", "")
	if st := state(); st.Event != nil || len(st.Items) != 0 {
		t.Fatalf("after close: %+v", st)
	}

	// an edit of the source shows when the event is opened, and is not a change of it
	call("PUT", "/api/announcements/"+strconv.FormatInt(a, 10), `{"title":"A2","text":"t"}`)
	call("POST", ev+"/open", "")
	if names() != "B,A2" || state().Event.Dirty {
		t.Fatalf("opened: %s", names())
	}
	// deleted: marked at once, in the schedule and in the list of events, under the name it had
	call("DELETE", "/api/announcements/"+strconv.FormatInt(a, 10), "")
	if names() != "B,A2!" || state().Event.Dirty {
		t.Fatalf("after delete: %s", names())
	}
	var list []struct {
		Name  string
		Items []struct {
			Name    string
			Missing bool
		}
	}
	json.Unmarshal(call("GET", "/api/events", ""), &list)
	if len(list) != 1 || !list[0].Items[1].Missing || list[0].Items[0].Missing || list[0].Items[1].Name != "A" {
		t.Fatalf("list: %+v", list)
	}
	call("POST", ev+"/open", "")
	if names() != "B,A!" {
		t.Fatalf("opened again, the missing item keeps what was saved of it: %s", names())
	}

	// items changed in the event manager show in the open schedule
	call("PUT", ev, `{"name":"Sunday morning","date":"2026-12-06","items":[{"type":"announce","name":"Z","announce":{"title":"Z","text":"z"}}]}`)
	if st := state(); names() != "Z" || st.Event.Name != "Sunday morning" || st.Event.Dirty {
		t.Fatalf("after items were changed: %s %+v", names(), st.Event)
	}
	// ... unless the schedule holds changes of its own
	call("POST", "/api/schedule/add", `{"type":"announce","announce":{"title":"Y","text":"y"}}`)
	call("PUT", ev, `{"name":"Sunday morning","date":"2026-12-06","items":[]}`)
	if names() != "Z,Y" || !state().Event.Dirty {
		t.Fatalf("own changes are kept: %s", names())
	}

	// another event of the same name and date is replaced; bad input is refused
	call("POST", "/api/events", `{"name":"Sunday morning","date":"2026-12-06"}`)
	json.Unmarshal(call("GET", "/api/events", ""), &list)
	if len(list) != 1 || state().Event != nil || names() != "Z,Y" {
		t.Fatalf("replaced: %+v %s", list, names())
	}
	if rec := request("POST", "/api/events", `{"name":" ","date":"2026-12-06"}`); rec.Code != 400 {
		t.Fatalf("empty name: %d", rec.Code)
	}
}

// The events of a day keep the order they are given, and the pictures of items from a schedule file stay with them.
func TestEventOrderAndPictures(t *testing.T) {
	d, err := db.Open(filepath.Join(t.TempDir(), "wordprojector.sqlite"))
	if err != nil {
		t.Fatal(err)
	}
	e, err := live.New(d)
	if err != nil {
		t.Fatal(err)
	}
	s := New(e, nil, t.TempDir())
	r := s.events()
	save := func(name string) int64 {
		id, err := r.Save(eventOf(name), map[string][]byte{"k:full": []byte(name)})
		if err != nil {
			t.Fatal(err)
		}
		return id
	}
	a, b, c := save("a"), save("b"), save("c")
	if err := r.Reorder(c, a); err != nil {
		t.Fatal(err)
	}
	ev := eventOf("b")
	ev.ID = b
	if _, err := r.Save(ev, nil); err != nil { // saving keeps its place, and without pictures given, those it has
		t.Fatal(err)
	}
	list, err := r.List()
	if err != nil {
		t.Fatal(err)
	}
	got := ""
	for _, x := range list {
		got += x.Name
	}
	if got != "cab" {
		t.Fatalf("order: %s", got)
	}
	if blobs, _ := r.Blobs(b); string(blobs["k:full"]) != "b" {
		t.Fatalf("pictures: %v", blobs)
	}
	if err := r.Delete(c); err != nil {
		t.Fatal(err)
	}
	if blobs, _ := r.Blobs(c); len(blobs) != 0 {
		t.Fatal("pictures of a deleted event remain")
	}
}

func eventOf(name string) events.Event { return events.Event{Name: name, Date: "2026-12-06"} }
