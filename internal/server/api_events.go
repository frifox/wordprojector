package server

import (
	"errors"
	"net/http"
	"os"
	"slices"

	"wordprojector/internal/events"
	"wordprojector/internal/schedule"
)

// scheduleState is what the UI is told of the schedule: the items, those whose source is gone marked, the file and the
// open event.
func (s *Server) scheduleState() map[string]any {
	items, file, saved := s.Engine.Schedule.Snapshot()
	s.markMissing(items)
	id, dirty := s.Engine.Schedule.Event()
	var open any
	if id != 0 {
		if ev, err := s.events().Get(id); err == nil {
			open = map[string]any{"id": ev.ID, "name": ev.Name, "date": ev.Date, "dirty": dirty}
		}
	}
	return map[string]any{"items": items, "file": file, "saved": saved, "event": open}
}

func (s *Server) events() *events.Repo { return &events.Repo{DB: s.Engine.DB} }

// markMissing sets Missing on the items (a copy the caller owns).
func (s *Server) markMissing(items []schedule.Item) {
	for i := range items {
		items[i].Missing = s.missing(items[i])
	}
}

// missing reports that what an item was made from is no longer there. A query that fails says nothing about that.
func (s *Server) missing(it schedule.Item) bool {
	if it.FromFile {
		return false
	}
	e := s.Engine
	gone := func(query string, arg any) bool {
		var n int
		err := e.DB.QueryRow(query, arg).Scan(&n)
		return err == nil && n == 0
	}
	switch {
	case it.Type == "bible" && it.Bible != nil:
		id := e.OperatorBible()
		var n int
		if err := e.DB.QueryRow("SELECT count(*) FROM BibleVersions").Scan(&n); err != nil {
			return false
		}
		if n == 0 {
			return true
		}
		has, err := e.Bibles.Has(id, it.Bible.VerseIDs)
		return id > 0 && err == nil && !has
	case it.Type == "song" && it.Song != nil && it.Song.ID > 0:
		return gone("SELECT count(*) FROM Songs WHERE id = ?", it.Song.ID)
	case it.Type == "slideshow" && it.Slideshow != nil && it.Slideshow.ID > 0:
		return gone("SELECT count(*) FROM SlideShows WHERE id = ?", it.Slideshow.ID)
	case it.Type == "announce" && it.Announce != nil && it.Announce.ID > 0:
		return gone("SELECT count(*) FROM Announcements WHERE id = ?", it.Announce.ID)
	case it.Type == "media" && it.Media != nil:
		if _, err := os.Stat(it.Media.Path); errors.Is(err, os.ErrNotExist) {
			return true
		}
		return gone("SELECT count(*) FROM Media WHERE long_path = ?", it.Media.Path)
	}
	return false
}

// current brings the items of an event up to what the database holds now. What is gone keeps what was saved of it.
func (s *Server) current(items []schedule.Item) []schedule.Item {
	e := s.Engine
	out := slices.Clone(items)
	for i := range out {
		it := &out[i]
		if it.FromFile {
			continue
		}
		switch {
		case it.Type == "song" && it.Song != nil && it.Song.ID > 0:
			if sg, err := e.Songs.Song(it.Song.ID); err == nil {
				it.Song, it.Name = &sg, sg.Label()
			}
		case it.Type == "slideshow" && it.Slideshow != nil && it.Slideshow.ID > 0:
			if ss, err := e.Slides.Get(it.Slideshow.ID); err == nil {
				it.Slideshow, it.Name = &ss, ss.Name
			}
		case it.Type == "announce" && it.Announce != nil && it.Announce.ID > 0:
			if a, err := e.Ann.Get(it.Announce.ID); err == nil {
				it.Announce, it.Name = &a, a.Title
			}
		}
	}
	return out
}

func eventErr(w http.ResponseWriter, err error) {
	switch {
	case errors.Is(err, events.ErrNotFound):
		writeErr(w, 404, err)
	case errors.Is(err, events.ErrInvalid):
		writeErr(w, 400, err)
	default:
		writeErr(w, 500, err)
	}
}

// eventsChanged tells the clients, and the schedule's header with them.
func (s *Server) eventsChanged() {
	s.notify("events")
	s.broadcastSchedule()
}

func (s *Server) eventRoutes() {
	m, sch := s.mux, s.Engine.Schedule
	load := func(id int64) error {
		ev, err := s.events().Get(id)
		if err != nil {
			return err
		}
		blobs, err := s.events().Blobs(id)
		if err != nil {
			return err
		}
		sch.Load(id, s.current(ev.Items), blobs)
		return nil
	}
	m.HandleFunc("GET /api/events", func(w http.ResponseWriter, r *http.Request) {
		list, err := s.events().List()
		if err != nil {
			eventErr(w, err)
			return
		}
		for i := range list {
			s.markMissing(list[i].Items)
		}
		writeJSON(w, list)
	})
	// a new event: empty, or the schedule saved as one, which then is the open event
	m.HandleFunc("POST /api/events", func(w http.ResponseWriter, r *http.Request) {
		var in struct {
			Name         string `json:"name"`
			Date         string `json:"date"`
			FromSchedule bool   `json:"fromSchedule"`
		}
		if err := readJSON(r, &in); err != nil {
			writeErr(w, 400, err)
			return
		}
		ev := events.Event{Name: in.Name, Date: in.Date}
		var blobs map[string][]byte
		if in.FromSchedule {
			ev.Items, _, _ = sch.Snapshot()
			blobs = sch.BlobsOf(ev.Items)
		}
		id, err := s.events().Save(ev, blobs)
		if err != nil {
			eventErr(w, err)
			return
		}
		if in.FromSchedule {
			sch.Link(id)
		}
		s.eventsChanged()
		writeJSON(w, map[string]any{"id": id})
	})
	// changes name and date, and the items when given
	m.HandleFunc("PUT /api/events/{id}", func(w http.ResponseWriter, r *http.Request) {
		id, err := pathID(r, "id")
		if err != nil {
			writeErr(w, 400, err)
			return
		}
		var in struct {
			Name  string           `json:"name"`
			Date  string           `json:"date"`
			Items *[]schedule.Item `json:"items"`
		}
		if err := readJSON(r, &in); err != nil {
			writeErr(w, 400, err)
			return
		}
		ev, err := s.events().Get(id)
		if err != nil {
			eventErr(w, err)
			return
		}
		ev.Name, ev.Date = in.Name, in.Date
		if in.Items != nil {
			ev.Items = *in.Items
		}
		open, dirty := sch.Event()
		if _, err := s.events().Save(ev, nil); err != nil {
			eventErr(w, err)
			return
		}
		// the schedule of the open event follows its changed items, unless it holds changes of its own
		if in.Items != nil && open == id && !dirty {
			if err := load(id); err != nil {
				eventErr(w, err)
				return
			}
		}
		s.eventsChanged()
		ok(w)
	})
	m.HandleFunc("DELETE /api/events/{id}", func(w http.ResponseWriter, r *http.Request) {
		id, err := pathID(r, "id")
		if err != nil {
			writeErr(w, 400, err)
			return
		}
		if err := s.events().Delete(id); err != nil {
			eventErr(w, err)
			return
		}
		if open, _ := sch.Event(); open == id {
			sch.Link(0)
		}
		s.eventsChanged()
		ok(w)
	})
	m.HandleFunc("POST /api/events/order", func(w http.ResponseWriter, r *http.Request) {
		var in struct {
			ID     int64 `json:"id"`
			Target int64 `json:"target"`
		}
		if err := readJSON(r, &in); err != nil {
			writeErr(w, 400, err)
			return
		}
		if err := s.events().Reorder(in.ID, in.Target); err != nil {
			eventErr(w, err)
			return
		}
		s.notify("events")
		ok(w)
	})
	m.HandleFunc("POST /api/events/{id}/open", func(w http.ResponseWriter, r *http.Request) {
		id, err := pathID(r, "id")
		if err != nil {
			writeErr(w, 400, err)
			return
		}
		if err := load(id); err != nil {
			eventErr(w, err)
			return
		}
		s.broadcastSchedule()
		ok(w)
	})
	// writes the schedule into the open event
	m.HandleFunc("POST /api/events/save", func(w http.ResponseWriter, r *http.Request) {
		id, _ := sch.Event()
		ev, err := s.events().Get(id)
		if err != nil {
			eventErr(w, err)
			return
		}
		ev.Items, _, _ = sch.Snapshot()
		if _, err := s.events().Save(ev, sch.BlobsOf(ev.Items)); err != nil {
			eventErr(w, err)
			return
		}
		sch.Link(id)
		s.eventsChanged()
		ok(w)
	})
	// takes the open event out of the schedule, without saving it
	m.HandleFunc("POST /api/events/close", func(w http.ResponseWriter, r *http.Request) {
		sch.Close()
		s.broadcastSchedule()
		ok(w)
	})
}
