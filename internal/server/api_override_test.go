package server

import (
	"testing"

	"wordprojector/internal/schedule"
	"wordprojector/internal/songs"
)

func TestScheduleOverrideKept(t *testing.T) {
	s := schedule.New()
	s.Add(schedule.Item{Type: "song", Name: "a", Song: &songs.Song{ID: 7}})
	s.Link(1)
	if !s.SetOverride(0, []byte(`{"showKey":false}`)) {
		t.Fatal("not set")
	}
	if _, dirty := s.Event(); !dirty {
		t.Fatal("the open event must count as changed")
	}
	if !s.SetOverride(0, []byte(`null`)) {
		t.Fatal("not cleared")
	}
	if _, dirty := s.Event(); dirty {
		t.Fatal("back to what is saved is not a change")
	}
}
