// Package events keeps schedules saved as events, each with a name and a date.
package events

import (
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"strings"
	"time"

	"wordprojector/internal/db"
	"wordprojector/internal/schedule"
)

// Event is one saved schedule.
type Event struct {
	ID    int64           `json:"id"`
	Name  string          `json:"name"`
	Date  string          `json:"date"` // YYYY-MM-DD
	Items []schedule.Item `json:"items"`
}

// ErrNotFound: there is no event with the id asked for.
var ErrNotFound = errors.New("no such event")

// ErrInvalid: an event needs a name and a date.
var ErrInvalid = errors.New("an event needs a name and a date")

// Repo reads and writes the events of the database.
type Repo struct{ DB *db.DB }

func scan(row interface{ Scan(...any) error }) (Event, error) {
	var e Event
	var items string
	if err := row.Scan(&e.ID, &e.Name, &e.Date, &items); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			err = ErrNotFound
		}
		return e, err
	}
	if err := json.Unmarshal([]byte(items), &e.Items); err != nil {
		return e, fmt.Errorf("event %q: its items cannot be read: %w", e.Name, err)
	}
	if e.Items == nil {
		e.Items = []schedule.Item{}
	}
	return e, nil
}

// List returns the events, oldest date first, those of a day in the order the user gave them.
func (r *Repo) List() ([]Event, error) {
	rows, err := r.DB.Query("SELECT id, name, date, items FROM Events ORDER BY date, sorder, id")
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Event{}
	for rows.Next() {
		e, err := scan(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, e)
	}
	return out, rows.Err()
}

// Get returns one event.
func (r *Repo) Get(id int64) (Event, error) {
	return scan(r.DB.QueryRow("SELECT id, name, date, items FROM Events WHERE id = ?", id))
}

// Blobs returns the pictures kept with an event.
func (r *Repo) Blobs(id int64) (map[string][]byte, error) {
	rows, err := r.DB.Query("SELECT key, data FROM EventBlobs WHERE event_id = ?", id)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[string][]byte{}
	for rows.Next() {
		var k string
		var b []byte
		if err := rows.Scan(&k, &b); err != nil {
			return nil, err
		}
		out[k] = b
	}
	return out, rows.Err()
}

func remove(tx *sql.Tx, id int64) error {
	if _, err := tx.Exec("DELETE FROM EventBlobs WHERE event_id = ?", id); err != nil {
		return err
	}
	_, err := tx.Exec("DELETE FROM Events WHERE id = ?", id)
	return err
}

// Save writes an event: a new one (e.ID 0) or the changed one. Another with the same name and date is replaced. blobs,
// unless nil, replace the pictures kept with it. Returns its id.
func (r *Repo) Save(e Event, blobs map[string][]byte) (int64, error) {
	e.Name = strings.TrimSpace(e.Name)
	if _, err := time.Parse("2006-01-02", e.Date); err != nil || e.Name == "" {
		return 0, ErrInvalid
	}
	items := make([]schedule.Item, len(e.Items))
	for i, it := range e.Items {
		it.Scid, it.Missing = -1, false
		items[i] = it
	}
	data, err := json.Marshal(items)
	if err != nil {
		return 0, err
	}
	id := e.ID
	err = r.DB.Tx(func(tx *sql.Tx) error {
		order := int64(-1)
		if id != 0 {
			var date string
			var o int64
			if err := tx.QueryRow("SELECT date, sorder FROM Events WHERE id = ?", id).Scan(&date, &o); err != nil {
				if errors.Is(err, sql.ErrNoRows) {
					return ErrNotFound
				}
				return err
			}
			if date == e.Date {
				order = o // it keeps its place among the events of its day
			}
		}
		var other, otherOrder int64
		switch err := tx.QueryRow("SELECT id, sorder FROM Events WHERE name = ? AND date = ? AND id <> ?", e.Name, e.Date, id).Scan(&other, &otherOrder); {
		case err == nil:
			if order < 0 {
				order = otherOrder
			}
			if err := remove(tx, other); err != nil {
				return err
			}
		case !errors.Is(err, sql.ErrNoRows):
			return err
		}
		if order < 0 { // new, or moved to another day: it comes last
			if err := tx.QueryRow("SELECT COALESCE(MAX(sorder), 0) + 1 FROM Events WHERE date = ?", e.Date).Scan(&order); err != nil {
				return err
			}
		}
		if id == 0 {
			res, err := tx.Exec("INSERT INTO Events (name, date, sorder, items) VALUES (?,?,?,?)", e.Name, e.Date, order, string(data))
			if err != nil {
				return err
			}
			if id, err = res.LastInsertId(); err != nil {
				return err
			}
		} else if _, err := tx.Exec("UPDATE Events SET name = ?, date = ?, sorder = ?, items = ? WHERE id = ?", e.Name, e.Date, order, string(data), id); err != nil {
			return err
		}
		if blobs == nil {
			return nil
		}
		if _, err := tx.Exec("DELETE FROM EventBlobs WHERE event_id = ?", id); err != nil {
			return err
		}
		for k, b := range blobs {
			if _, err := tx.Exec("INSERT INTO EventBlobs (event_id, key, data) VALUES (?,?,?)", id, k, b); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		return 0, err
	}
	return id, nil
}

// Delete removes an event.
func (r *Repo) Delete(id int64) error {
	return r.DB.Tx(func(tx *sql.Tx) error { return remove(tx, id) })
}

// Reorder gives an event the place of another one of the same day.
func (r *Repo) Reorder(id, target int64) error {
	return r.DB.Tx(func(tx *sql.Tx) error {
		rows, err := tx.Query("SELECT id FROM Events WHERE date = (SELECT date FROM Events WHERE id = ?) ORDER BY sorder, id", id)
		if err != nil {
			return err
		}
		var ids []int64
		for rows.Next() {
			var v int64
			if err := rows.Scan(&v); err != nil {
				rows.Close()
				return err
			}
			ids = append(ids, v)
		}
		rows.Close()
		from, to := slices.Index(ids, id), slices.Index(ids, target)
		if from < 0 || to < 0 || from == to {
			return nil
		}
		ids = slices.Insert(slices.Delete(ids, from, from+1), to, id)
		for i, v := range ids {
			if _, err := tx.Exec("UPDATE Events SET sorder = ? WHERE id = ?", i+1, v); err != nil {
				return err
			}
		}
		return nil
	})
}
