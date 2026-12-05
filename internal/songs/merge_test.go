package songs

import (
	"encoding/json"
	"reflect"
	"testing"
)

func TestMergeStyle(t *testing.T) {
	same := func(got []byte, want string) {
		t.Helper()
		var a, b any
		_ = json.Unmarshal(got, &a)
		_ = json.Unmarshal([]byte(want), &b)
		if !reflect.DeepEqual(a, b) {
			t.Fatalf("got %s, want %s", got, want)
		}
	}
	base := []byte(`{"textColor":"#111111","textFont":{"bold":true,"size":20},"showKey":true}`)
	same(MergeStyle(base, nil), string(base))
	same(MergeStyle(nil, []byte(`{"showKey":false}`)), `{"showKey":false}`)
	same(MergeStyle(base, []byte(`{"textColor":"#222222","textFont":{"size":40}}`)),
		`{"textColor":"#222222","textFont":{"bold":true,"size":40},"showKey":true}`)
}
